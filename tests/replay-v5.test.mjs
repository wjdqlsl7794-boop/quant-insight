import test from 'node:test'
import assert from 'node:assert/strict'
import {replay} from '../public/replay-engine-v5.js'
import {buildTape} from '../public/stock-engine.js'

// Deterministic fixtures are confined to tests. No provider or account access.
const close=(i,j)=>100000+(j+1)*10*i
function observations(){
  const days=[]
  for(let day=0;days.length<30;day++){
    const when=new Date(Date.UTC(2026,9,1+day)),i=days.length
    if([0,6].includes(when.getUTCDay()))continue
    days.push({date:when.toISOString().slice(0,10),kospi:2000+i,
      stocks:Array.from({length:60},(_,j)=>({
        code:String((j+1)*10).padStart(6,'0'),name:'S'+j,market:'KOSPI',
        cap:2e11+j*1e9,value:3e9,volume:100,close:close(i,j),
        rate:100*(close(i,j)/close(i-1,j)-1)
      }))})
  }
  return days
}
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-11,`${x} vs ${y}`)
const aggregate=values=>values.reduce((a,b)=>a+b,0)
const opts={factor:'momentum',w:'ew',cut:'base'}
test('Replay freezes the signal before the fill and before day-one P&L',()=>{
  const d=observations(),plan=replay(buildTape(d),opts,{days:1})
  const row=plan.rows[0]
  assert.deepEqual([row.signal,row.fill,row.date],d.slice(-3).map(x=>x.date))
  const before=row.positions.map(p=>[p.code,p.weight,p.score])
  // Reordering future capitalizations must not change a signal-date VW allocation.
  const preset={...opts,w:'vw'}
  const weighted=replay(buildTape(d),preset,{days:1})
  d.at(-2).stocks[59].cap*=25
  d.at(-1).stocks[59].cap*=35
  const x=replay(buildTape(d),opts,{days:1})
  assert.deepEqual(before,x.rows[0].positions.map(p=>[p.code,p.weight,p.score]))
  assert.deepEqual(weighted,replay(buildTape(d),preset,{days:1}))
  assert.notDeepEqual(before,weighted.rows[0].positions.map(p=>[p.code,p.weight,p.score]))
})
test('A trailing append cannot affect a replay with a fixed end date',()=>{
  const d=observations(),settings={...opts,date:d[26].date}
  assert.deepEqual(replay(buildTape(d.slice(0,27)),settings,{days:3}),replay(buildTape(d),settings,{days:3}))
})
test('Signed Q1/Q5 contribution, initial turnover and calendar-day loan are separate',()=>{
  const d=observations(),t=buildTape(d)
  const monday=t.find((r,i)=>i>=22&&new Date(r.date).getUTCDay()===1)
  const r=replay(t,{...opts,date:monday.date},{days:1}).rows[0]
  assert.equal(r.positions.length,24)
  assert.equal(new Set(r.positions.map(p=>p.code)).size,24)
  near(aggregate(r.positions.filter(p=>p.weight>0).map(p=>p.weight)),1)
  near(aggregate(r.positions.filter(p=>p.weight<0).map(p=>p.weight)),-1)
  near(r.turnover,2)
  near(r.borrow,.03*3/365)
  near(r.expense,.0014+r.borrow)
  near(r.r,aggregate(r.positions.map(p=>p.impact))-r.expense)
  near(r.bm,0)
  assert.ok(r.positions.filter(p=>p.weight<0).every(p=>p.impact<0))
  assert.deepEqual(replay(t,{...opts,cut:'quintiles'}).rows,replay(t,opts).rows)
})
test('An actual ten-stock long-only strategy has exactly 100% exposure and a stock index baseline',()=>{
  const d=observations()
  const r=replay(buildTape(d),{...opts,cut:'long10'},{days:1})
  const row=r.rows[0]
  assert.equal(row.positions.length,10)
  near(row.turnover,1);near(row.borrow,0)
  for(const p of row.positions)near(p.weight,.1)
  near(row.bm,d.at(-1).kospi/d.at(-2).kospi-1)
  near(r.summary.excess,row.r-row.bm)
  assert.equal(r.summary.sharpe,null)
  assert.equal(r.summary.cagr,null)
})
test('5-session cadence carries drifted holdings through the cost-adjusted NAV without artificial turnover',()=>{
  const t=buildTape(observations()),{rows}=replay(t,opts,{days:8,cadence:5})
  assert.deepEqual(rows.map(r=>!!r.signal),[true,false,false,false,false,true,false,false])
  for(const i of [1,2,3,4,6,7]){
    const previous=rows[i-1].positions[0]
    near(rows[i].positions[0].weight,previous.weight*(1+previous.r)/(1+rows[i-1].r))
    near(rows[i].turnover,0)
    near(rows[i].expense,rows[i].borrow)
  }
  const baseline=replay(t,opts,{cost:0,slip:0,loan:0})
  near(baseline.summary.total,baseline.gross)
  assert.ok(replay(t,opts).summary.total<baseline.summary.total)
})
test('Unavailable fills, unresolved exits, delistings and breaks stop rather than impute a return',()=>{
  for(const trigger of [{value:0},{volume:0},{managed:true},{suspended:true},{delisted:true},{break:true},{corporateAction:true},{tradable:false},{rate:30.6},{market:"KOSDAQ"},{name:"renamed"}]){
    for(const i of [28,29]){
      const d=observations()
      Object.assign(d[i].stocks[59],trigger)
      assert.throws(()=>replay(buildTape(d),opts,{days:1}),/거래|체결/)
    }
  }
  const d=observations();d.at(-1).stocks.pop()
  assert.throws(()=>replay(buildTape(d),opts,{days:1}),/시세|거래/)
})
test('Impossible samples, dates and cost inputs cannot launch a replay',()=>{
  const t=buildTape(observations())
  for(const settings of [{days:0},{days:1.1},{days:252},{loan:-1},{slip:101},{cost:NaN},{cadence:2}]){
    assert.throws(()=>replay(t,opts,settings))
  }
  assert.throws(()=>replay(t,{...opts,date:'2001-01-05'}))
  assert.throws(()=>replay(t,{...opts,minCap:9e14}))
})
