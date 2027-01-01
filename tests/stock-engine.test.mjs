import test from 'node:test'
import assert from 'node:assert/strict'
import {buildTape,scoreStocks,rankedLegs,stockBaskets,percentileMap,trailingReturn} from '../public/stock-engine.js'
import {marketSeries} from '../market-intelligence.mjs'

const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-12,x+' vs '+y)
const sum=a=>a.reduce((s,x)=>s+x,0)
function fixture(n=65,count=21){
  return Array.from({length:count},(_,t)=>({
    date:new Date(Date.UTC(2024,1,t+1)).toISOString().slice(0,10),kospi:100+t,
    stocks:Array.from({length:n},(_,j)=>({
      code:String(j+1).padStart(6,'0'),name:'종목'+j,market:j<Math.floor(.35*n)?'KOSPI':'KOSDAQ',
      close:10000+j+t,cap:1000000+(j+1)*10000+t*100,value:(j+1)*1000,
      rate:t<20?(1+Math.cos(t))*(j+1)/n:(j%2?1.1:-2)
    }))
  }))
}
test('stock windows disallow unordered days, duplicate codes, invalid rates and invalid signals',()=>{
  const days=fixture(8,3)
  assert.throws(()=>buildTape([days[1],days[0]]))
  assert.throws(()=>buildTape([days[0],days[0]]))
  const tape=buildTape(days)
  assert.throws(()=>scoreStocks(tape,-1))
  assert.throws(()=>scoreStocks(tape,3))
  assert.throws(()=>scoreStocks(tape,2,'invalid'))
  const bad=fixture(8,1)
  bad[0].stocks[0].rate=null
  assert.throws(()=>buildTape(bad))
  days[0].stocks.push(days[0].stocks[0])
  assert.throws(()=>buildTape(days))
})
test('signal scores use exactly 20 past daily rates and a matched equal-weight beta series',()=>{
  const tape=buildTape(fixture())
  const a=scoreStocks(tape,19)
  const row=a[0],rates=tape.slice(0,20).map(d=>d.byCode.get(row.code).rate/100)
  const mu=sum(rates)/20
  near(row.trend,rates.reduce((x,r)=>x*(1+r),1)-1)
  near(row.vol,Math.sqrt(sum(rates.map(r=>(r-mu)**2))/20))
  near(row.beta,65/33)
  near(row.turnover,sum(tape.slice(0,20).map(day=>65000/day.byCode.get(row.code).cap))/20)
  const subset=scoreStocks(tape,19,'KOSPI')
  assert.ok(subset.every(s=>s.market==='KOSPI'))
  near(subset[0].beta,2*subset.length/(subset.length+1))
  assert.ok(scoreStocks(tape,18).every(s=>s.trend===null&&s.beta===null))
  assert.equal(stockBaskets(tape,{i:19}),null)
  assert.equal(stockBaskets(tape,{i:20}).signal,tape[19].date)
  assert.equal(trailingReturn(tape,19,row.code,21),null)
  near(trailingReturn(tape,20,row.code,21),(1+row.trend)*.98-1)
})
test('no unobserved beta or turnover inferred when its inputs are missing or constant',()=>{
  const days=fixture()
  for(const d of days){
    for(const s of d.stocks)s.rate=0
    d.stocks[1].value=null
  }
  days[0].stocks.splice(0,1)
  const tape=buildTape(days)
  const scores=scoreStocks(tape,19)
  assert.equal(scores.find(s=>s.code==='000001').trend,null)
  assert.equal(scores.find(s=>s.code==='000002').turnover,null)
  assert.equal(scores[0].trend,0)
  assert.equal(scores[0].beta,null)
  assert.equal(rankedLegs(scores,'momentum'),null)
  assert.equal(stockBaskets(tape,{factor:'lowBeta'}),null)
  assert.ok(stockBaskets(tape,{factor:'small'}))
  near(percentileMap(scores,'trend').get(scores[0].code),.5)
})
test('full prior weights determine contribution, top ten are a subset and short sign is inverted',()=>{
  const days=fixture(),tape=buildTape(days)
  for(const w of ['vw','ew']){
    const x=stockBaskets(tape,{w})
    const [l,s]=[x.long.rows,x.short.rows]
    assert.equal(l.length,13)
    assert.equal(s.length,13)
    assert.equal(l[0].code,'000065')
    assert.equal(s[0].code,'000001')
    near(sum(l.map(r=>r.weight)),1)
    near(sum(s.map(r=>r.weight)),1)
    assert.ok(x.long.topWeight<1)
    const top=l.slice(0,10)
    near(x.long.topWeight,sum(top.map(r=>r.weight)))
    const independent=rows=>{
      const weights=rows.map(r=>w==='vw'?tape[19].byCode.get(r.code).cap:1)
      return sum(rows.map((r,j)=>weights[j]*tape[20].byCode.get(r.code).rate/100))/sum(weights)
    }
    near(x.long.impact,independent(l))
    near(x.short.impact,-independent(s))
    near(x.spread,independent(l)-independent(s))
    near(x.spread,-stockBaskets(tape,{w,factor:'weak'}).spread)
    near(s[0].impact,.02*s[0].weight)
    if(w==='ew')near(x.long.topWeight,10/13)
  }
  assert.equal(stockBaskets(tape,{cut:'10'}).long.rows.length,6)
  const before=stockBaskets(tape)
  days[20].stocks.reverse()
  days[20].stocks[0].cap=1
  days[20].stocks[0].rate=99
  const after=stockBaskets(buildTape(days))
  assert.notEqual(before.long.impact,after.long.impact)
  const list=x=>x.long.rows.map(s=>[s.code,s.score,s.weight])
  assert.deepEqual(list(before),list(after))
  days[20].stocks.shift()
  const lost=stockBaskets(buildTape(days))
  assert.deepEqual(list(after),list(lost))
  assert.equal(lost.long.rows[0].impact,null)
  assert.equal(lost.long.impact,null)
  assert.equal(lost.spread,null)
  assert.ok(lost.long.coverage<1)
})
test('all 11 style groups reconcile to V2 on a common date including cap ties and distinct short legs',()=>{
  const days=fixture(2003)
  for(const day of days){
    for(let k=0;k<day.stocks.length;k++){
      const s=day.stocks[k]
      if(k%11===1)s.rate=day.stocks[k-1].rate
      if(k%13===1)s.cap=day.stocks[k-1].cap
    }
  }
  const tape=buildTape(days)
  const result=marketSeries({snapshots:days.map(d=>({source:'AIK',asOf:d.date,stocks:d.stocks})),
    dates:days.map(d=>d.date),today:days.at(-1).date})
  const matches={small:'large',lowBeta:'highBeta',momentum:'weak',lowVol:'highVol',liquid:'illiquid'}
  for(const w of ['ew','vw']){
    const observed=id=>result.styles.find(s=>s.id===id).series.at(-1)[w]
    for(const [factor,opposite] of Object.entries(matches)){
      const x=stockBaskets(tape,{factor,w})
      const longSet=new Set(x.long.rows.map(r=>r.code))
      assert.ok(x.short.rows.every(r=>!longSet.has(r.code)))
      near(x.long.impact,observed(factor))
      near(-x.short.impact,observed(opposite))
      if(factor==='small'){
        const mid=x.scores.slice(x.short.rows.length,-x.long.rows.length)
        const den=sum(mid.map(r=>w==='ew'?1:r.cap))
        near(sum(mid.map(s=>(w==='ew'?1:s.cap)*tape.at(-1).byCode.get(s.code).rate/100))/den,observed('mid'))
      }
    }
  }
})
