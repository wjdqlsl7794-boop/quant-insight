import test from 'node:test'
import assert from 'node:assert/strict'
import { parsePrices } from '../public/history.js'

test('Yahoo CSV uses Close, ignores calendar events, deduplicates and sorts trading days', () => {
  const csv = [
    '\uFEFFDate,Open,High,Low,Close*,Adj Close**,Volume',
    '"March 1, 2024",1000,1001,999,"1,000.25",980,"1,000,000"',
    'Mar 1 2024,0.25 Dividend',
    'Mar 1 2024,4:1 Stock Split',
    '2024-02-29,990,995,980,990,970,-',
    '29 Feb 2024,990,995,980,990,970,-',
    ''
  ].join('\r\n')
  assert.deepEqual(parsePrices(csv, 'yahoo'), [
    {date:'2024-02-29',close:990,volume:null},
    {date:'2024-03-01',close:1000.25,volume:1_000_000}
  ])
})

test('Naver pasted table reads 종가, excludes 전일비, understands Korean dates and quantities', () => {
  const tsv = [
    '날짜\t종가\t전일비\t시가\t고가\t저가\t거래량',
    '2025. 1. 3.\t72,000\t상승 2,000\t71,000\t72,500\t70,000\t1,234,567',
    '2025년 1월 2일 (목)\t70,000원\t보합\t70,000\t70,000\t70,000\t0주'
  ].join('\n')
  assert.deepEqual(parsePrices(tsv, 'naver'), [
    {date:'2025-01-02',close:70_000,volume:0},
    {date:'2025-01-03',close:72_000,volume:1_234_567}
  ])
})

test('supports reordered or reduced headers with optional volume', () => {
  assert.deepEqual(parsePrices('종가(원),일자\n72000,20250131','naver'), [
    {date:'2025-01-31',close:72_000,volume:null}
  ])
  assert.deepEqual(parsePrices('Adj Close\tClose\tDate\n40.50\t48.25\tSep 4, 2025','yahoo'), [
    {date:'2025-09-04',close:48.25,volume:null}
  ])
})

test('without headings only the selected standard seven-column layout is supported', () => {
  const yahoo = '2024-12-23,10,13,9,12,11,750'
  const naver = '2024.12.23\t12\t상승 2\t10\t13\t9\t750'
  const expected = [{date:'2024-12-23',close:12,volume:750}]
  assert.deepEqual(parsePrices(yahoo,'yahoo'),expected)
  assert.deepEqual(parsePrices(naver,'naver'),expected)
  assert.throws(()=>parsePrices(yahoo,'naver'))
  assert.throws(()=>parsePrices(naver,'yahoo'))
  assert.throws(()=>parsePrices('2024-12-23,10,12','yahoo'))
})

test('rejects missing close, ambiguous dates, invalid amounts and conflicting duplicates', () => {
  for (const csv of [
    '', 'Date,Close', 'Date,Adj Close\n2024-01-01,15',
    'Date,Close,Adj Close\n2024-01-01,-,15',
    'Date,Close,Close\n2024-01-01,10,15',
    'Date,Close\n2023-02-29,10', 'Date,Close\n05/04/2023,10',
    'Date,Close\n2023-02-28,1,000', 'Date,Close\n2023-02-28,"1,00"',
    'Date,Close\n2023-02-28,"10', 'Date,Close\n2023-02-28,0',
    'Date,Close,Volume\n2023-02-28,10,-1',
    'Date,Close,Volume\n2023-02-28,10,1.5',
    'Date,Close\n2024-02-29,10\n2024-02-29,11'
  ]) assert.throws(()=>parsePrices(csv,'yahoo'))
  assert.throws(()=>parsePrices('Date,Close\n2024-01-01,11','naver'))
  assert.throws(()=>parsePrices('Date,Close\n2024-01-01,11','other'))
})
