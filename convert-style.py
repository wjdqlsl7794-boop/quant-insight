"""Offline RI_US → QuantPort. Requires openpyxl. Read cached values only."""
import argparse
import csv
from datetime import date
from decimal import Decimal
from math import isfinite
import os
from pathlib import Path
import sys
from zipfile import BadZipFile, ZipFile

from openpyxl import load_workbook


FUNDS = 'IVE IVW IVV IJH IWM MTUM VYM SPLV QUAL PKW GURU'.split()
SYMBOLS = ['@PKW' if fund == 'PKW' else 'U:' + fund for fund in FUNDS]


def numeric(value):
    return type(value) in (float, int) and isfinite(value)


def convert(sheet):
    rows = sheet.iter_rows(max_col=13, values_only=True)
    tickers, _, _, fields, _ = [next(rows) for _ in range(5)]
    if list(tickers[1:]) != SYMBOLS + ['S&P500']:
        raise ValueError('RI_US 1행의 ETF 및 S&P 500 열을 확인하세요.')
    if list(fields[1:]) != [f'PCH#({ticker},1M)' for ticker in SYMBOLS] + ['S&PCOMP']:
        raise ValueError('RI_US 4행의 월간 변동률(%) 및 가격지수 코드를 확인하세요.')

    output = []
    previous_month = previous_spx = None
    for i, (stamp, *returns, spx) in enumerate(rows, 6):
        if stamp is None and spx is None and not any(v is not None for v in returns):
            continue
        if not isinstance(stamp, date) or stamp.day != 1:
            raise ValueError(f'RI_US {i}행의 월초 기준일을 확인하세요.')
        month = 12 * stamp.year + stamp.month
        if previous_month is not None and month != previous_month + 1:
            raise ValueError(f'RI_US {i}행의 월 누락, 순서 또는 중복을 확인하세요.')
        if not numeric(spx) or spx <= 0:
            raise ValueError(f'RI_US {i}행의 S&P 500 가격지수를 확인하세요.')
        # Only exclude the early period before all funds have reported returns.
        if output or None not in returns:
            if any(not numeric(value) or value < -100 for value in returns):
                raise ValueError(f'RI_US {i}행의 ETF 수익률이 누락되었거나 유효하지 않습니다.')
            if previous_spx is not None:
                decimals = [Decimal(str(value)) / 100 for value in returns]
                output.append([stamp.strftime('%Y-%m'), *decimals, spx / previous_spx - 1])
        previous_month, previous_spx = month, spx
    if not output:
        raise ValueError('전월 지수와 ETF 수익률 11개가 모두 있는 관측월이 없습니다.')
    return output


def main():
    parser = argparse.ArgumentParser(description='RI_US 월초 관측값을 월 수익률 CSV로 변환합니다. Excel 재계산 후 저장하세요.')
    parser.add_argument('input', type=Path, metavar='INPUT.xlsx')
    parser.add_argument('output', type=Path, metavar='OUTPUT.csv')
    args = parser.parse_args()
    if args.output.suffix.lower() != '.csv' or any((p / '.git').exists() for p in args.output.resolve().parents):
        parser.error('Git 저장소 외부에 새 CSV 파일을 지정하세요.')
    with ZipFile(args.input) as archive:
        if sum(part.file_size for part in archive.infolist()) > 128 * 1024 * 1024:
            parser.error('엑셀 압축 해제 용량이 128 MiB를 초과합니다.')
    book = load_workbook(args.input, read_only=True, data_only=True, keep_links=False)
    try:
        rows = convert(book['RI_US'])
    finally:
        book.close()
    with os.fdopen(os.open(args.output, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600),
                   'w', newline='', encoding='utf-8') as file:
        writer = csv.writer(file)
        writer.writerow(['date', *FUNDS, 'SPX'])
        writer.writerows(rows)
    print(f'{rows[0][0]}-01 ~ {rows[-1][0]}-01 · 월초 관측 {len(rows)}개월 · ETF 11개 및 S&P 500 가격지수')


if __name__ == '__main__':
    try:
        main()
    except FileExistsError:
        sys.exit('같은 이름의 파일이 있습니다. 새 경로를 지정하세요.')
    except (OSError, BadZipFile, KeyError, ValueError, OverflowError, StopIteration, TypeError) as exc:
        sys.exit(f'변환 실패 · {exc}')
