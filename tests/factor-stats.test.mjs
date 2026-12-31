import test from 'node:test'
import assert from 'node:assert/strict'
import {analyze,compareMonthly,FACTORS} from '../public/factor-stats.js'

const row=(date,r=0,overrides={})=>({date,...Object.fromEntries(FACTORS.map(k=>[k,r])),...overrides})
const close=(value,expected)=>assert.ok(Number.isFinite(value) && Math.abs(value-expected)<1e-10, value+' vs '+expected)
const dates=(start,n,step=1)=>Array.from({length:n},(_,i)=>new Date(Date.parse(start)+step*i*86400000).toISOString().slice(0,10))

test('compounding, selected ranking, chart and drawdown include the first daily loss',()=>{
  const sample=[row('2025-12-31',.9),row('2026-01-02',-.1,{MOM:.04,SMB:0}),row('2026-01-05',.1,{MOM:-.01,SMB:0})]
  const result=analyze(sample,'daily','YTD')
  assert.deepEqual([result.asOf,result.start,result.count],['2026-01-05','2026-01-02',2])
  close(result.chart[0].HML,-.1)
  close(result.chart.at(-1).HML,-.01)
  close(result.overview[2].returns.YTD,-.01)
  close(result.heatmap[0].HML,-.01)
  close(result.stats[2].maxDrawdown,-.1)
  assert.equal(result.stats[2].hitRatio,.5)
  assert.equal(result.stats[1].hitRatio,0)
  assert.equal(result.stats[1].sharpe,null)
  assert.equal(result.stats[1].volatility,0)
  assert.equal(result.heatmap[0].date,'2026-01')
  assert.deepEqual(result.overview.map(r=>r.rank),[3,2,3,3,3,1])
  assert.deepEqual(FACTORS,['MKT-RF','SMB','HML','RMW','CMA','MOM'])
})

test('annualized geometric growth, sample volatility, zero-cost Sharpe and Pearson correlations',()=>{
  const monthly=[row('2026-01-31',.02,{HML:.03,MOM:.001}),row('2026-02-28',.04,{HML:.01,MOM:.001})]
  const base=analyze(monthly,'monthly','ALL')
  const withRF=analyze(monthly.map(r=>({...r,RF:.123})),'monthly','ALL')
  assert.deepEqual(base,withRF)
  close(base.stats[0].annualReturn,(1.02*1.04)**6-1)
  close(base.stats[0].volatility,Math.sqrt(.0002*12))
  close(base.stats[0].sharpe,((1.02*1.04)**6-1)/Math.sqrt(.0002*12))
  assert.equal(base.stats[0].maxDrawdown,0)
  close(base.correlation[0][0],1)
  close(base.correlation[0][1],1)
  close(base.correlation[2][0],-1)
  assert.equal(base.correlation[0][2],base.correlation[2][0])
  assert.equal(base.correlation[5][5],null)
  assert.equal(base.correlation[5][0],null)
  const daily=analyze([row('2026-01-02',.002),row('2026-01-05',.004)],'daily','ALL')
  // With no prior close the single observed 3-day spacing is used twice.
  close(daily.stats[0].annualReturn,(1.002*1.004)**(365.25/6)-1)
  close(daily.stats[0].volatility,Math.sqrt(.000002*365.25/3))
})

test('daily annualization uses the prior observation before the selected window',()=>{
  const sample=[row('2025-12-30',.1),row('2026-01-02',.002),row('2026-01-05',-.001),row('2026-01-06',.002)]
  const r=analyze(sample,'daily','YTD')
  const cagr=(1.002*.999*1.002)**(365.25/7)-1
  const vol=Math.sqrt(.000003)*Math.sqrt(3*365.25/7)
  assert.equal(r.count,3)
  close(r.stats[0].annualReturn,cagr)
  close(r.stats[0].volatility,vol)
  close(r.stats[0].sharpe,cagr/vol)
  const single=analyze(sample.slice(0,2),'daily','YTD')
  close(single.stats[0].annualReturn,1.002**(365.25/3)-1)
  assert.equal(single.stats[0].volatility,null)
  assert.equal(analyze(sample.slice(1,2),'daily','ALL').stats[0].annualReturn,null)
})

test('calendar monthly horizons require full coverage and respect leap boundaries',()=>{
  const monthly=Array.from({length:13},(_,i)=>row(new Date(Date.UTC(2023,i+2,0)).toISOString().slice(0,10),.01))
  const r=analyze(monthly,'monthly')
  assert.equal(r.count,12)
  assert.equal(r.start,'2023-03-31')
  assert.equal(r.asOf,'2024-02-29')
  assert.equal(r.overview[0].returns['1W'],null)
  for (const [k,n] of Object.entries({'1M':1,'3M':3,'6M':6,YTD:2,'1Y':12,ALL:13})) {
    close(r.overview[0].returns[k],1.01**n-1)
  }
  assert.equal(analyze(monthly,'monthly','1W').count,0)
  assert.equal(analyze(monthly.filter(r=>r.date!=='2023-12-31'),'monthly','3M').count,0)
  const daily=dates('2024-02-29',32).map(d=>row(d,.001))
  const march=analyze(daily,'daily','1M')
  assert.equal(march.count,31)
  assert.equal(march.start,'2024-03-01')
  close(march.overview[0].returns['1W'],1.001**7-1)
  assert.equal(march.overview[0].returns['3M'],null)
})

test('insufficient, zero and absent returns are distinguishable',()=>{
  const blank=analyze([],'daily')
  assert.deepEqual([blank.asOf,blank.start,blank.count],[null,null,0])
  assert.equal(blank.overview[0].latest,null)
  assert.ok(blank.overview.every(s=>s.rank===null))
  assert.equal(blank.stats[0].hitRatio,null)
  assert.equal(blank.stats[0].maxDrawdown,null)
  assert.deepEqual(blank.chart,[])
  const flat=analyze([row('2026-04-30',0)],'monthly','ALL')
  assert.equal(flat.overview[0].latest,0)
  assert.equal(flat.overview[0].returns.ALL,0)
  assert.equal(flat.overview[0].returns['6M'],null)
  assert.equal(flat.stats[0].annualReturn,0)
  assert.equal(flat.stats[0].volatility,null)
  assert.equal(flat.stats[0].sharpe,null)
  assert.equal(flat.stats[0].maxDrawdown,0)
  assert.equal(flat.stats[0].hitRatio,0)
  assert.ok(flat.correlation.flat().every(x=>x===null))
})

test('rejects date duplicates, wrong frequency, missing values, invalid dates, and undefined compounding',()=>{
  const d='2026-05-13'
  for (const invalid of [[row(d),row(d)],[row(d),row('2026-01-01')],[row('2026-02-29')],[row(d,0,{frequency:'monthly'})],
    [row(d,-1)],[row(d,-1.1)],[row(d,Infinity)],[row(d,NaN)],[row(d,0,{SMB:null})],[{date:d}]]) {
    assert.throws(()=>analyze(invalid,'daily'))
  }
  assert.throws(()=>analyze([row(d),row('2026-05-29')],'monthly'))
  assert.throws(()=>analyze([row(d,0,{frequency:'daily'})],'monthly'))
  assert.throws(()=>analyze([],'weekly'))
  assert.throws(()=>analyze([],'daily','5D'))
  assert.throws(()=>compareMonthly([],[],-1))
})

test('monthly reconciliation is diagnostic and ignores missing or mismatched daily cutoffs',()=>{
  const daily=dates('2026-06-01',30).filter(d=>![0,6].includes(new Date(d).getUTCDay())).map(d=>row(d,.001))
  const geometric=1.001**daily.length-1
  const monthly=[row('2026-06-30',geometric,{MOM:geometric+.0002,SMB:geometric+.0001}),row('2026-07-31',0)]
  const result=compareMonthly(daily,monthly)
  assert.deepEqual([result.months,result.comparisons,result.differences,result.skipped],[1,6,1,1])
  close(result.maxAbsDiff,.0002)
  const [gap]=result.details
  assert.equal(gap.date,'2026-06')
  assert.equal(gap.code,'MOM')
  close(gap.dailyCompound,geometric)
  close(gap.diff,-.0002)
  assert.equal(compareMonthly(daily,monthly,.0003).differences,0)
  assert.equal(monthly[0].MOM,geometric+.0002)
  for (const subset of [daily.slice(0,-1),[]]) {
    const partial=compareMonthly(subset,monthly)
    assert.equal(partial.comparisons,0)
    assert.equal(partial.maxAbsDiff,null)
  }
  assert.equal(compareMonthly(daily,[row('2026-06-29',0)]).comparisons,0)
})

test('uses trading month-end dates including Dec 30 and month-to-date through the same cutoff',()=>{
  const daily=[row('2026-12-01',.02),row('2026-12-30',-.01),row('2027-01-04',.01),row('2027-01-08',0)]
  const monthly=[row('2026-12-30',.0098),row('2027-01-08',.01)]
  const r=analyze(monthly,'monthly','ALL')
  assert.equal(r.start,'2026-12-30')
  assert.equal(r.asOf,'2027-01-08')
  close(r.overview[0].returns['1M'],.01)
  close(r.overview[0].returns.YTD,.01)
  const match=compareMonthly(daily,monthly)
  assert.deepEqual([match.months,match.comparisons,match.differences],[2,12,0])
  assert.equal(compareMonthly(daily.slice(0,-1),monthly).months,1)
  assert.equal(compareMonthly(daily,[row('2026-12-31',.0098)]).months,0)
})

test('undefined annualized returns and overflow cannot leak into the UI as infinities',()=>{
  const extreme=[row('2026-01-02',Number.MAX_VALUE),row('2026-01-05',100)]
  const r=analyze(extreme,'daily','ALL')
  assert.equal(r.overview[0].returns.ALL,null)
  assert.equal(r.stats[0].annualReturn,null)
  assert.equal(r.stats[0].sharpe,null)
  assert.equal(r.stats[0].volatility,null)
  assert.equal(r.chart.at(-1).HML,null)
  assert.equal(r.correlation[1][2],null)
  assert.throws(()=>compareMonthly(extreme,[row('2026-01-05',0)]))
})
