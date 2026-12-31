"""Export a private Korean regime workbook's returns locally. Requires openpyxl.

python3 convert-korean-styles.py source.xlsx ../work/kr.csv --through 2026-11
python3 convert-korean-styles.py source.xlsx ../work/dg.csv --through 2026-11 --dg

Specify the last confirmed full month. DG's one-month lookbacks are NOT
successive calendar-month returns. Never chain them or merge the benchmarks.
"""
import argparse
import csv
from datetime import date, datetime
from decimal import Decimal
import os
from pathlib import Path
import re
import sys
from zipfile import BadZipFile, ZipFile

from openpyxl import load_workbook


KR = 'WMS30 WMS40 IKS200 IKQ001 WSI0201 WSI0601 IKS225 IKS500 IKS001'.split()
DG = ['FI00.WLT.MMT', 'I.001']


def compact(value):
    return ''.join(str(value).split()).lower()


def parse_date(value):
    if isinstance(value, date):
        return value if type(value) is date else value.date()
    for fmt in ('%Y-%m-%d', '%m/%d/%y', '%m/%d/%Y'):
        try:
            return datetime.strptime(str(value), fmt).date()
        except ValueError:
            pass
    raise ValueError('월말 날짜를 확인하세요.')


def percent(cell):
    # The original fields are quoted in percentage points. Excel may already
    # have divided a native percentage-formatted number by 100.
    if type(cell.value) not in (int, float):
        raise ValueError('수익률 숫자를 확인하고 Excel에서 다시 계산한 뒤 저장하세요.')
    value = Decimal(str(cell.value))
    if '%' not in re.sub(r'"[^"]*"|\\.', '', cell.number_format or ''):
        value /= 100
    if not value.is_finite() or value < -1:
        raise ValueError('유효하지 않은 수익률입니다.')
    return value


def extract(sheet, dg, through):
    codes = DG if dg else KR
    code_header = '코드' if dg else 'code'
    kind = '1개월전대비수익률(%)' if dg else '월간수익률'
    rows = enumerate(sheet.iter_rows(max_col=32), 1)
    mapping = {}
    for _, row in rows:
        labels = [compact(c.value) for c in row]
        if code_header in labels and all(code.lower() in labels for code in codes):
            mapping = {code: [j for j, label in enumerate(labels) if label == code.lower()]
                       for code in codes}
            date_col = labels.index(code_header)
            break
    if not mapping:
        raise ValueError('원본 지수 코드와 순서를 확인하세요.')
    for _, row in rows:
        if all(compact(row[j].value) == kind for indices in mapping.values() for j in indices):
            break
    else:
        raise ValueError(f'{kind} 항목을 찾지 못했습니다.')

    output = []
    previous = None
    seen = set()
    for i, row in rows:
        if dg and compact(row[date_col].value) == '집계주기':
            continue
        if all(c.value is None for c in row):
            continue
        try:
            day = parse_date(row[date_col].value)
            if day.strftime('%Y-%m') > through:
                break
            month = day.year * 12 + day.month
            if previous is not None and month != previous + 1:
                raise ValueError('관측월 중복·누락 또는 역순입니다.')
            previous = month
            values = []
            for code, indices in mapping.items():
                cells = [row[j] for j in indices]
                if code == 'IKS500' and code not in seen and cells[0].value is None:
                    values.append(None)
                    continue
                number = percent(cells[0])
                if any(percent(c) != number for c in cells[1:]):
                    raise ValueError(f'{code} 중복 열의 값이 다릅니다.')
                seen.add(code)
                values.append(number)
            # Cross-check workbook excess returns. Active/passive are distinct
            # portfolio series and are never used as index returns.
            excess_date = max(max(cols) for cols in mapping.values()) + 2
            if parse_date(row[excess_date].value) != day:
                raise ValueError('초과수익률 날짜가 일치하지 않습니다.')
            for j, value in enumerate(values[:1 if dg else 7]):
                check = percent(row[excess_date + 1 + j])
                if abs(value - values[-1] - check) > Decimal('0.00015'):
                    raise ValueError(f'{codes[j]}의 초과수익률 검산에 실패했습니다.')
            output.append([day.isoformat(), *values])
        except ValueError as exc:
            raise ValueError(f'{sheet.title} {i}행 · {exc}') from exc
    if not output or output[-1][0][:7] != through:
        raise ValueError('요청한 마지막 기준월까지 원자료가 있는지 확인하세요.')
    return output


def main():
    parser = argparse.ArgumentParser(description='한국 주식 국면 원본에서 확정 월까지 별도 CSV로 추출합니다.')
    parser.add_argument('input', type=Path, metavar='INPUT.xlsx')
    parser.add_argument('output', type=Path, metavar='OUTPUT.csv')
    parser.add_argument('--through', required=True, metavar='YYYY-MM', help='마지막으로 확인한 완결 월')
    parser.add_argument('--dg', action='store_true', help='월간수익률 대신 DG의 1개월 전 대비 모멘텀과 코스피만 별도 추출')
    args = parser.parse_args()
    if not re.fullmatch(r'\d{4}-(?:0[1-9]|1[0-2])', args.through):
        parser.error('마지막 완결 월을 YYYY-MM 형식으로 지정하세요.')
    if args.output.suffix.lower() != '.csv' or any((p / '.git').exists() for p in args.output.resolve().parents):
        parser.error('Git 저장소 외부에 새 CSV 파일을 지정하세요.')
    with ZipFile(args.input) as archive:
        if sum(part.file_size for part in archive.infolist()) > 128 * 1024 * 1024:
            parser.error('엑셀 압축 해제 용량이 128 MiB를 초과합니다.')
    name = '스타일(ER, DG)' if args.dg else '스타일(ER)'
    book = load_workbook(args.input, read_only=True, data_only=True, keep_links=False)
    try:
        selected = [title for title in book.sheetnames if compact(title) == compact(name)]
        if len(selected) != 1:
            raise ValueError(f'{name} 시트를 확인하세요.')
        rows = extract(book[selected[0]], args.dg, args.through)
    finally:
        book.close()
    with os.fdopen(os.open(args.output, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600),
                   'w', newline='', encoding='utf-8') as file:
        writer = csv.writer(file)
        writer.writerow(['date', *(DG if args.dg else KR)])
        writer.writerows(rows)
    print(f'{name} · {rows[0][0]} ~ {rows[-1][0]} · {len(rows)}개월 · 결측 {sum(r.count(None) for r in rows)}건')


if __name__ == '__main__':
    try:
        main()
    except FileExistsError:
        sys.exit('기존 파일을 덮어쓸 수 없습니다. 새 경로를 지정하세요.')
    except (OSError, BadZipFile, KeyError, ValueError, OverflowError, TypeError) as exc:
        sys.exit(f'변환 실패 · {exc}')
