// Optional offline audit. No network requests, copies or printed return series.
import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {makeBatch} from './public/factor-csv.js'
import {mergeFactors,records} from './public/factor-store.js'
import {FACTORS,analyze,compareMonthly} from './public/factor-stats.js'
const paths=process.argv.slice(2)
if (paths.length!==2) throw Error('node verify-factors.mjs daily.csv monthly.csv')
const common={}
for(const [i,frequency] of ['daily','monthly'].entries()) {
  const raw=new Blob([await readFile(paths[i])])
  const text=await raw.text(),batch=makeBatch(text,frequency,raw)
  const {data}=mergeFactors(null,batch)
  const repeat=mergeFactors(data,batch)
  assert.equal(repeat.stats.added+repeat.stats.revised,0)
  assert.equal(repeat.changedYears.size,0)
  const seen=new Set(),original=new Map()
  for(const l of text.trim().split(/\r?\n/).slice(1)){
    const [date,factor,weight,ret,freq]=l.split(',')
    assert.equal(freq,frequency)
    const key=[date,factor,weight].join('/')
    assert(!seen.has(key))
    seen.add(key)
    if(weight==='vw' && factor!=='RM')original.set([date,factor==='RMRF'?'MKT-RF':factor].join('/'),Number(ret))
  }
  const seenFacts=new Set()
  for(const f of records(data)){
    const key=[f.date,f.factor_code].join('/')
    assert(!seenFacts.has(key))
    seenFacts.add(key)
    assert.equal(f.return_unit,'decimal')
    assert.equal(f.frequency,frequency)
    assert(f.factor_return===original.get(key))
  }
  assert.equal(seenFacts.size,original.size)
  const rows=common[frequency]=data.rows.filter(v=>FACTORS.every(k=>Number.isFinite(v[k])))
  for(const window of ['1W','1M','3M','6M','YTD','1Y','ALL']) {
    const m=analyze(rows,frequency,window)
    if(frequency==='monthly' && window==='1W'){assert.equal(m.count,0);continue}
    assert.equal(m.count,m.chart.length)
    assert.equal(m.overview.length,6)
    assert(m.overview.every(v=>v.rank>=1 && v.returns[window]===m.chart.at(-1)[v.code]))
  }
  console.log({frequency,sourceRows:seen.size,verified:seenFacts.size,uniqueDates:data.rows.length,
    start:data.firstDate,end:data.asOf,commonStart:rows[0].date,commonCount:rows.length,repeatChanges:repeat.changedYears.size})
}
const {details,...audit}=compareMonthly(common.daily,common.monthly)
console.log(audit)
