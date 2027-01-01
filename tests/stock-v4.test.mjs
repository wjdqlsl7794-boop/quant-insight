import test from 'node:test'
import assert from 'node:assert/strict'
import {buildTape,stockScreen,marketDetail,observedBreakouts,returnDistribution,detailHistory,knownFiling} from '../public/stock-engine.js'

const iso=i=>new Date(Date.UTC(2025,0,i+1)).toISOString().slice(0,10)
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-11,x+' vs '+y)
function fixture(n=65){
  return Array.from({length:n},(_,i)=>({
    date:iso(i),kospi:100+i,
    stocks:Array.from({length:60},(_,j)=>({
      code:String(j+1).padStart(6,'0'),name:'종목'+j,market:j<20?'KOSPI':'KOSDAQ',
      close:100+i,rate:1,cap:1000+j,value:500
    }))
  }))
}

test('membership, percentile, returns and contribution use independent full frozen baskets',()=>{
  const days=fixture()
  days[63].stocks[21].cap=900
  days[64].stocks[59].cap=100
  const x=stockScreen(buildTape(days),{factor:'small',w:'ew'})
  const [first,second]=x.long.rows
  assert.equal(first.code,'000022')
  assert.equal(first.dailyShift,null)
  assert.equal(second.dailyShift,-1)
  assert.equal(second.weeklyShift,-1)
  assert.equal(x.long.daily.left[0].code,'000020')
  assert.equal(x.long.weekly.entered[0].code,first.code)
  assert.equal(x.long.weekly.date,iso(58))
  near(first.percentile,.5/60)
  near(first.week,1.01**5-1)
  near(first.quarter,1.01**63-1)
  near(first.active,.01-1/163)
  near(x.long.effective,20)
  near(x.short.topConcentration,.5)
  near(x.short.topImpact,-.005)
  near(x.long.impact,.01)
  near(x.spread,0)
  assert.equal(x.short.rows[0].code,'000060')
  const limited=stockScreen(buildTape(days),{i:2,factor:'small'})
  assert.equal(limited.long.weekly,null)
  assert.equal(limited.long.rows[0].week,null)
  assert.equal(limited.long.rows[0].quarter,null)
})
test('no missing reallocation and no inferred benchmark',()=>{
  const days=fixture()
  days.at(-1).stocks.shift()
  days.at(-1).kospi=null
  const x=stockScreen(buildTape(days),{factor:'small'})
  assert.equal(x.long.topImpact,null)
  assert.equal(x.long.impact,null)
  assert.equal(x.short.rows[0].active,null)
  assert.ok(x.short.topConcentration>.5)
})
test('signed bins include each exact breakpoint once, including true zero only',()=>{
  const dist=returnDistribution([-5,-3,-1,-.1,0,.1,1,3,5,null,NaN].map(rate=>({rate})))
  assert.equal(dist.total,9)
  assert.equal(dist.bins.length,9)
  for(const x of dist.bins){assert.equal(x.n,1);near(x.ratio,1/9)}
})
test('strict previous 20-session highs and lows reject stale, missing, flat and untraded issues',()=>{
  const days=fixture(22),rows=days.at(-1).stocks
  rows[0].value=0
  rows[1].close=100
  rows[2].close=120
  days[1].stocks[3].close=0
  const tape=buildTape(days)
  assert.equal(observedBreakouts(tape,19),null)
  assert.equal(marketDetail(tape,iso(25),60),null)
  assert.equal(marketDetail(tape,iso(21),59),null)
  const d=marketDetail(tape,iso(21),60)
  assert.deepEqual([d.breakout.high,d.breakout.low,d.breakout.total],[56,1,58])
  assert.equal(d.previous.high,59)
})
test('long history honors cutoff, discontinuities and exact matching code and date',()=>{
  const code='A00001',series=Array.from({length:300},(_,i)=>({date:iso(i),close:100+i}))
  const result=(i=280,c=code)=>detailHistory({code,series},c,iso(i))
  near(result().returns.at(-1).r,380/128-1)
  assert.equal(result().last,iso(280))
  assert.equal(result(301),null)
  assert.equal(result(280,'000001'),null)
  series[205].break=true
  assert.deepEqual(result().returns.map(x=>x.n),[63])
  series[217].close=0
  assert.deepEqual(result().returns,[])
  series[170].date=iso(169)
  assert.equal(result(),null)
})
test('issuer detail rejects day-of and future filings and applies earlier amendments only',()=>{
  const code='005930',r={code,period:'2025.03',filed:'2025-05-01',receipt:'20250501000001',basis:'연결'}
  const revision={...r,filed:'2025-05-02',revision:true,receipt:'20250502000001'}
  const earlier={...r,period:'2024.12',filed:'2025-05-03'}
  const rows=[earlier,r,revision,{...r,period:'2025.09'}]
  assert.equal(knownFiling(rows,code,'2025-05-01'),null)
  assert.equal(knownFiling(rows,code,'2025-05-02'),r)
  assert.equal(knownFiling(rows,code,'2025-05-04'),revision)
  assert.equal(knownFiling(rows,'111111','2025-05-05'),null)
})
