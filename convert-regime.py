"""Offline KIC workbook → QuantPort CSV. Recalculate and save in Excel first."""
import argparse
import csv
from datetime import date, datetime, timedelta
import math
import os
from pathlib import Path
import posixpath
import re
import sys
from xml.etree import ElementTree as ET
from zipfile import ZipFile, BadZipFile

KEYS = ('ISM_Manufacturing ISM_Services Consumer_Confidence US_10Y_2Y_Spread '
        'SP500_12MF_EPS_YoY US_2Y_Breakeven US_5Y_Breakeven US_10Y_Breakeven '
        'US_10Y_Real_Yield BBB_Corporate_Spread Global_Financial_Stress').split()
LONG, SHORT, EPS = 'US_10Y_Yield', 'US_2Y_Yield', 'SP500_12MF_EPS'
# Each group follows the Date cell. Bloomberg's optional suffixes vary by export.
GROUPS = {
    '경기변수1': (['NAPMPMI', 'NAPMNMI', 'CONCCONF'], KEYS[:3]),
    '경기변수2': (['USGG10YR', 'USGG2YR', '(%p)'], [LONG, SHORT, KEYS[3]]),
    '실적변수': (['BEst EPS', '(% YoY)'], [EPS, KEYS[4]]),
    '물가변수': (['USGGBE02', 'USGGBE05', 'USGGBE10'], KEYS[5:8]),
    '할인율변수': (['현재가'], [KEYS[8]]),
    '신용변수': (['현재가'], [KEYS[9]]),
    '금융스트레스변수': (['현재가'], [KEYS[10]]),
}


def month_of(text, epoch):
    if re.fullmatch(r'\d+(?:\.\d+)?', text):
        d = epoch + timedelta(days=int(float(text)))
        if epoch.year == 1899 and d < date(1900, 3, 1):
            raise ValueError('1900년 3월 이전 날짜는 지원하지 않습니다.')
        return d.isoformat()[:7]
    for fmt in ('%m/%d/%y', '%m/%d/%Y', '%Y-%m-%d', '%Y-%m', '%Y-%m-%dT%H:%M:%S'):
        try:
            return datetime.strptime(text, fmt).strftime('%Y-%m')
        except ValueError:
            pass
    raise ValueError('날짜 형식을 확인하세요.')


def number(text, scale):
    if not re.fullmatch(r'[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?', text):
        raise ValueError('숫자 또는 빈칸이 필요합니다. Excel에서 재계산 후 저장하세요.')
    value = float(text) * scale
    if not math.isfinite(value):
        raise ValueError('숫자 범위를 확인하세요.')
    return value


def read_book(book):
    # Read only local XML parts. Never execute formulas or follow external links.
    if sum(part.file_size for part in book.infolist()) > 128 * 1024 * 1024:
        raise ValueError('엑셀 압축 해제 용량이 128 MiB를 초과합니다.')

    def xml(path):
        return ET.fromstring(book.read(path))

    def rich_text(element):
        return ''.join(node.text or '' for node in element.iterfind('.//{*}t')).strip()

    strings = [rich_text(si) for si in xml('xl/sharedStrings.xml')] if 'xl/sharedStrings.xml' in book.namelist() else []
    pct = set()
    if 'xl/styles.xml' in book.namelist():
        styles = xml('xl/styles.xml')
        formats = {'9', '10'}
        for fmt in styles.findall('{*}numFmts/{*}numFmt'):
            if '%' in re.sub(r'"[^"]*"|\\.', '', fmt.get('formatCode', '')):
                formats.add(fmt.get('numFmtId'))
        pct = {i for i, xf in enumerate(styles.findall('{*}cellXfs/{*}xf')) if xf.get('numFmtId') in formats}

    workbook = xml('xl/workbook.xml')
    properties = workbook.find('{*}workbookPr')
    mac = properties is not None and properties.get('date1904') in ('1', 'true')
    epoch = date(1904, 1, 1) if mac else date(1899, 12, 30)
    rels = {r.get('Id'): posixpath.normpath(posixpath.join('xl', r.get('Target'))).lstrip('/')
            for r in xml('xl/_rels/workbook.xml.rels') if r.get('TargetMode') != 'External'}
    sheets = {}
    for sheet in workbook.findall('{*}sheets/{*}sheet'):
        name = sheet.get('name').replace(' ', '').lower()
        if name in sheets:
            raise ValueError(name + ' 시트가 중복됩니다.')
        rid = next(v for k, v in sheet.items() if k.endswith('}id'))
        sheets[name] = rels[rid]

    def cell_text(cell):
        kind = cell.get('t', 'n')
        if kind == 'inlineStr':
            return rich_text(cell)
        v = (cell.findtext('{*}v') or '').strip()
        if kind == 's':
            return strings[int(v)]
        if kind in ('e', 'b') or (not v and cell.find('{*}f') is not None):
            return '#ERROR'
        return v

    data = {}
    raw = next((n for n in ('raw_input_data', 'model_b_raw_input') if n in sheets), None)
    for sheet in ([raw] if raw else GROUPS):
        if sheet not in sheets:
            raise ValueError(sheet + ' 시트가 없습니다.')
        date_col, mapping, seen = None, {}, set()
        spread_col = None
        for row in xml(sheets[sheet]).iterfind('{*}sheetData/{*}row'):
            where = f"{sheet} {row.get('r')}행"
            cells = {}
            for c in row.findall('{*}c'):
                ref = re.fullmatch(r'([A-Z]+)\d+', c.get('r', ''))
                if not ref:
                    raise ValueError(where + ' · 셀 참조 오류')
                col = ref[1]
                if col in cells:
                    raise ValueError(where + ' · 중복 셀')
                cells[col] = (cell_text(c), int(c.get('s', '0')) in pct)
            if date_col is None:
                dates = [k for k, (v, _) in cells.items() if v.lower() == 'date']
                if not dates:
                    if sheet == '경기변수2' and cells.get('D', ('',))[0] == 'US 10Y-2Y':
                        spread_col = 'D'
                    continue
                if len(dates) != 1 or dates[0] not in ('A', 'B'):
                    raise ValueError(where + ' · Date 열이 불명확합니다.')
                date_col = dates[0]
                if raw:
                    mapping = {k: v for k, (v, _) in cells.items() if v in KEYS + [LONG, SHORT, EPS]}
                    if len(set(mapping.values())) != len(mapping) or not set(KEYS).issubset(mapping.values()):
                        raise ValueError(where + ' · 11개 지표 열 이름과 중복 여부를 확인하세요.')
                else:
                    headers, keys = GROUPS[sheet]
                    for j, (head, key) in enumerate(zip(headers, keys), 1):
                        col = chr(ord(date_col) + j)
                        label = cells.get(col, ('',))[0].lower().replace(' ', '')
                        if not label and key == KEYS[3] and col == spread_col:
                            mapping[col] = key
                            continue
                        if not label.startswith(head.lower().replace(' ', '')):
                            raise ValueError(f'{where} · {col}열에서 {head}을 찾을 수 없습니다.')
                        mapping[col] = key
                continue
            stamp = cells.get(date_col, ('',))[0]
            if not stamp and not any(cells.get(k, ('',))[0] for k in mapping):
                continue
            try:
                month = month_of(stamp, epoch)
                if month in seen:
                    raise ValueError(month + ' 기준월이 중복됩니다.')
                seen.add(month)
                values = data.setdefault(month, {})
                for col, key in mapping.items():
                    text, percent = cells.get(col, ('', False))
                    if not text or (text == '#ERROR' and key in KEYS[3:5]):
                        continue
                    values[key] = number(text, 100 if percent else 1)
                if spread_col and KEYS[3] in values and (LONG not in values or SHORT not in values or
                        not math.isclose(values[KEYS[3]], values[LONG]-values[SHORT], abs_tol=1e-6)):
                    raise ValueError('10년-2년 스프레드가 원금리와 불일치합니다.')
            except ValueError as exc:
                raise ValueError(f'{where} · {exc}') from exc
        if not seen:
            raise ValueError(sheet + ' 시트의 Date 열과 관측값을 확인하세요.')

    output = []
    for month, v in sorted(data.items()):
        if KEYS[3] not in v and LONG in v and SHORT in v:
            v[KEYS[3]] = v[LONG] - v[SHORT]
        base = data.get(str(int(month[:4]) - 1) + month[4:], {}).get(EPS)
        if KEYS[4] not in v and EPS in v and base:
            v[KEYS[4]] = (v[EPS] / base - 1) * 100
        if not all(map(math.isfinite, v.values())):
            raise ValueError(month + ' 계산값 범위를 확인하세요.')
        if any(k in v for k in KEYS):
            output.append([month] + [v.get(k) for k in KEYS])
    if not output:
        raise ValueError('출력할 월별 지표가 없습니다.')
    return output


def main():
    parser = argparse.ArgumentParser(description='Excel에서 수식을 재계산해 저장한 뒤 실행하세요. 저장된 값만 읽습니다.')
    parser.add_argument('input', type=Path, metavar='INPUT.xlsx')
    parser.add_argument('output', type=Path, metavar='OUTPUT.csv')
    args = parser.parse_args()
    if args.output.suffix.lower() != '.csv' or any((p / '.git').exists() for p in args.output.resolve().parents):
        parser.error('Git 저장소 외부에 새 CSV 파일을 지정하세요.')
    with ZipFile(args.input) as book:
        rows = read_book(book)
    with os.fdopen(os.open(args.output, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), 'w',
                   newline='', encoding='utf-8-sig') as file:
        writer = csv.writer(file)
        writer.writerow(['date'] + KEYS)
        writer.writerows(rows)
    complete = sum(None not in row for row in rows)
    print(f'{rows[0][0]} ~ {rows[-1][0]} · {len(rows)}개월 중 11개 지표 완비 {complete}개월')


if __name__ == '__main__':
    try:
        main()
    except FileExistsError:
        sys.exit('같은 이름의 파일이 있습니다. 새 경로를 지정하세요.')
    except (OSError, BadZipFile, ET.ParseError, KeyError, IndexError, ValueError,
            OverflowError, StopIteration, RuntimeError, TypeError) as exc:
        sys.exit(f'변환 실패 · {exc}')
