import test from 'node:test'
import assert from 'node:assert/strict'
import {dailyLab,information,quintiles,legacyWindows,legacyPath,pathSeries} from '../public/factor-lab10.js'
import {buildTape} from '../public/stock-engine.js'
import {study} from '../public/study-snapshot.js'
import {initial} from '../public/initial-edition.js'

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-11,a+' vs '+b)
const sum=a=>a.reduce((s,v)=>s+v,0)
const compound=a=>a.reduce((s,v)=>s*(1+v),1)-1
// Deterministic unit fixture only. No generated observations in the web app.
function sample(n=100){
  const dates=[]
  for(let t=Date.UTC(2025,1,27);dates.length<31;t+=86400000){
    if([0,6].includes(new Date(t).getUTCDay()))continue
    dates.push(new Date(t).toISOString().slice(0,10))
  }
  return buildTape(dates.map((date,i)=>({
    date,kospi:2000+i,stocks:Array.from({length:n},(_,k)=>{
      const d=2*k-91,close=100000+i*d
      return {code:String(870000+k*10),market:'KOSPI',name:'unit'+k,type:'common',close,rate:d/(close-d)*100,cap:k===99?1e14:2e11,value:5e9,volume:1000}
    })
  })))
}
test('information coefficients use midranks, reject zero variance, small samples and mismatches',()=>{
  const x=[1,2,2,4,5],y=[1,2,3,4,5]
  near(information(x,y).rankIC,Math.sqrt(.95))
  near(information(x,x.map(a=>-a)).ic,-1)
  for(const z of [[],[1,2,3,4],[1,1,1,1,1],[1,2,3,NaN,5]])assert.deepEqual(information(x,z),{ic:null,rankIC:null})
})
test('signal, subsequent close and return dates are distinct. All quintiles and top sizes use historical signals',()=>{
  const tape=sample(),z=dailyLab(tape)
  const a=z.paths.LS.rows[0]
  assert.deepEqual([a.signal,a.fill,a.date],tape.slice(20,23).map(x=>x.date))
  assert.equal(z.icir,null)
  assert.equal(z.paths.LS.stats.cagr,null)
  const baskets=quintiles.flatMap(k=>z.paths[k].rows[0].positions)
  assert.equal(baskets.length,100)
  assert.equal(new Set(baskets.map(p=>p.code)).size,100)
  for(const n of [10,20,30,50])assert.equal(z.paths['T'+n].rows[0].positions.length,n)
  near(z.rankIC,1)
  const before=dailyLab(tape.slice(0,-1))
  assert.deepEqual(z.paths.LS.rows.slice(0,-1),before.paths.LS.rows)
  const changed=sample()
  for(const q of changed[22].stocks){
    q.rate=-q.rate
    q.close=Math.round(changed[21].byCode.get(q.code).close*(1+q.rate/100))
  }
  const after=dailyLab(changed,null,{to:changed[22].date})
  assert.deepEqual(a.positions.map(x=>x.code),after.paths.LS.rows[0].positions.map(x=>x.code))
  near(after.rankIC,-1)
})
test('spread compounded from signed contributions, calendar borrow, both sides of turnover and no lookahead',()=>{
  const tape=sample()
  const z=dailyLab(tape,null,{w:'cap10'}),q=z.paths.LS
  near(q.rows[0].turnover,2)
  for(const [i,x] of q.rows.entries()){
    near(x.gross,z.paths.Q1.rows[i].gross-z.paths.Q5.rows[i].gross)
    near(x.gross,sum(x.positions.map(p=>p.impact)))
    near(x.borrow,.03*(Date.parse(x.date)-Date.parse(x.fill))/86400000/365)
    near(x.r,x.gross-.0007*x.turnover-x.borrow)
    near(sum(x.positions.map(p=>Math.abs(p.weight))),2)
    assert.ok(x.largest<=.1+1e-12)
  }
  near(compound(q.rows.map(p=>p.gross)),q.stats.grossReturn)
  near(compound(q.rows.map(p=>p.r)),q.stats.total)
  assert.ok(q.stats.total<q.stats.grossReturn)
  assert.ok(Math.abs(q.stats.grossReturn-(z.paths.Q1.stats.grossReturn-z.paths.Q5.stats.grossReturn))>1e-8)
})
test('infeasible caps, missing or untradeable holdings, missing financials and selection dates fail closed',()=>{
  const tape=sample()
  const q=dailyLab(tape,null,{w:'cap5'})
  assert.equal(q.paths.T10.stats,null)
  near(q.paths.LS.rows[0].largest,.05)
  const c=q.paths.LS.rows[0].positions[0].code
  tape[22].byCode.get(c).corporateAction=true
  const stopped=dailyLab(tape)
  assert.equal(stopped.paths.LS.stats,null)
  assert.match(stopped.paths.LS.error,/기업행동/)
  assert.ok(stopped.signals[0].observed<stopped.signals[0].n)
  assert.throws(()=>dailyLab(tape,null,{factor:'lowBeta'}),/선정일/)
  assert.throws(()=>dailyLab(tape,null,{factor:'finance9'}),/공시/)
  assert.throws(()=>dailyLab(tape,null,{fee:-1}),/비용/)
  assert.throws(()=>dailyLab(tape,null,{from:tape[0].date}),/날짜/)
})
test('non-daily leg weights drift and rebalance on the first available signal of a new calendar period',()=>{
  const tape=sample()
  const monthly=dailyLab(tape,null,{cadence:'month'}).paths.LS.rows
  const quarterly=dailyLab(tape,null,{cadence:'quarter'}).paths.LS.rows
  const half=dailyLab(tape,null,{cadence:'half'}).paths.LS.rows
  for(const a of [monthly,quarterly]){
    assert.equal(a.filter(x=>x.rebalance).length,2)
    assert.equal(a.filter(x=>x.rebalance)[1].signal,'2025-04-01')
    for(const x of a)near(sum(x.positions.map(p=>Math.abs(p.weight))),2)
  }
  assert.equal(half.filter(x=>x.rebalance).length,1)
  assert.ok(half[1].turnover>0&&half[1].turnover<.01)
})
test('actual frozen archive never joins months across gaps. Rolling statistics only use contiguous history',()=>{
  const {windows,common}=legacyWindows(study)
  assert.ok(common.length>0)
  const w=windows.lowBeta[0]
  assert.ok(w.length>=12)
  const {rows,stats}=legacyPath(w,initial.market.indexMonths)
  near(stats.total,compound(w.map(r=>r.lowBeta-r.highBeta)))
  assert.equal(stats.costEffect,null)
  const pts=pathSeries(rows,true)
  assert.equal(pts[10].rolling,undefined)
  near(pts[11].rolling,compound(rows.slice(0,12).map(r=>r.r)))
  near(pts.at(-1).level,stats.total)
  assert.throws(()=>legacyPath([w[0],w[2]],initial.market.indexMonths),/비연속/)
  assert.throws(()=>legacyWindows({...study,rows:[w[0],w[0]]}),/중복/)
})


test('preference weighting keeps Q5 in the same direction as the short basket',()=>{
  const tape=sample()
  const z=dailyLab(tape,null,{w:'score',cadence:'week'})
  for(const [i,x] of z.paths.LS.rows.entries()){
    near(x.long,z.paths.Q1.rows[i].gross)
    near(-x.short,z.paths.Q5.rows[i].gross)
  }
})
