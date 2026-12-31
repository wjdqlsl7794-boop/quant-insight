import assert from 'node:assert/strict'
import test from 'node:test'
import {KEYS,mergeInput,parseInput,template} from '../public/regime-input.js'

test('template includes all 11 inputs in model order and no observations',()=>{
  assert.equal(KEYS.length,11)
  assert.equal(template().trim(),'date,ISM_Manufacturing,ISM_Services,Consumer_Confidence,US_10Y_2Y_Spread,SP500_12MF_EPS_YoY,US_2Y_Breakeven,US_5Y_Breakeven,US_10Y_Breakeven,US_10Y_Real_Yield,BBB_Corporate_Spread,Global_Financial_Stress')
  assert.throws(()=>parseInput(template()),/지표/)
  const input=template()+'2020-02-29,50,51,90,-.1,37.5%,2,2.1,2.2,-1,1.7,-2e-1\n'
  assert.deepEqual(Object.values(parseInput(input)[0]),['2020-02',50,51,90,-.1,37.5,2,2.1,2.2,-1,1.7,-.2])
})

test('Excel TSV leading empty column, UTF-8 BOM, quotes, sparse cells and reverse order',()=>{
  const input='\uFEFF\t"ISM_Services"\tdate\tUS_10Y_Real_Yield\r\n'+
    '\t\t202004\t"0"\r\n\t"47.2"\t2020-03-31\t\r\n\t\t\t\r\n\t51\t2020-02\t-0.3%\r\n'
  assert.deepEqual(parseInput(input),[
    {month:'2020-02',ISM_Services:51,US_10Y_Real_Yield:-.3},
    {month:'2020-03',ISM_Services:47.2},
    {month:'2020-04',US_10Y_Real_Yield:0}
  ])
})

test('exact prior calendar month a year ago, derived yields, explicit values win, zero denominator skipped',()=>{
  const input='date,SP500_12MF_EPS,US_10Y_Yield,US_2Y_Yield,US_10Y_2Y_Spread,SP500_12MF_EPS_YoY\n'+
    '202102,110,2,1.5,,\n202103,115,3,4,0,0\n202104,120,3,4,,\n'+
    '202105,100,2,2,,\n202002,80,,,,\n202003,90,,,,\n202005,0,,,,'
  assert.deepEqual(parseInput(input),[
    {month:'2021-02',US_10Y_2Y_Spread:.5,SP500_12MF_EPS_YoY:37.5},
    {month:'2021-03',US_10Y_2Y_Spread:0,SP500_12MF_EPS_YoY:0},
    {month:'2021-04',US_10Y_2Y_Spread:-1},
    {month:'2021-05',US_10Y_2Y_Spread:0}
  ])
})

test('fail closed on invalid dates, duplicate months, unexpected headers, missing columns and bad numbers',()=>{
  const head='date,Consumer_Confidence\n'
  for (const value of ['NaN','-Infinity','0x11','2e333','-1e-999','5%','=1+2','"2','1,2'])
    assert.throws(()=>parseInput(head+'2020-01,'+value))
  for (const date of ['2021-02-29','2021-02-30','2020-13','200000','2020',''])
    assert.throws(()=>parseInput(head+date+',50'),/날짜/)
  assert.throws(()=>parseInput(head+'2020-02-01,50\n202002,51'),/중복/)
  for (const input of ['','date,date,ISM_Services','date,__proto__','ISM_Services','date',
    'date,ISM_Services,ISM_Services','date,ISM_Services\n202001','date,ISM_Services\n202001,'])
    assert.throws(()=>parseInput(input))
})

test('import revisions by cell without deleting history, mutating inputs or duplicating a month',()=>{
  const original=[{month:'2020-11',ISM_Services:50,US_2Y_Breakeven:2}]
  const incoming=parseInput('date,ISM_Services,US_2Y_Breakeven\n202011,48,\n202010,,1.9')
  const combined=mergeInput(original,incoming)
  assert.deepEqual(combined,[{month:'2020-10',US_2Y_Breakeven:1.9},
    {month:'2020-11',ISM_Services:48,US_2Y_Breakeven:2}])
  assert.deepEqual(mergeInput(combined,incoming),combined)
  assert.equal(original[0].ISM_Services,50)
  assert.throws(()=>mergeInput(combined,[...incoming,...incoming]),/중복/)
  for (const invalid of [{month:'2020-13',ISM_Services:1},{month:'2020-11',wrong:3},
    {month:'2020-11',ISM_Services:NaN},{month:'2020-11',ISM_Services:null},null])
    assert.throws(()=>mergeInput([invalid],incoming))
})
