import {test} from 'node:test'
import assert from 'node:assert/strict'
import {windowOf,forLedger,validateArchive,remoteArchive,validateMarket} from '../archive.mjs'
import {pipeline,stitchMarket,reconcile} from '../pipeline.mjs'
import {assertCoverage} from '../scripts/publish.mjs'
import {initial} from '../public/initial-edition.js'

const seed=forLedger(initial)
const time=new Date(seed.checkedAt)
const clone=structuredClone
const fail=async()=>{throw Error('unavailable')}
const defaults=()=>({restore:async()=>clone(seed),marketReader:async()=>clone(seed.market),
  macroReader:async()=>clone(seed.macro),clock:()=>time,feed:{get:fail},log:()=>{}})
test('KST window flips only at the configured publication and retry times, including year rollover',()=>{
  const schedule=[['06:59','2026-12-31T18:45'],['07:00','2027-01-01T07:00'],['15:44','2027-01-01T07:00'],
    ...['15:45','16:15','17:00','18:00','18:45'].map(t=>[t,'2027-01-01T'+t])]
  for(const [t,id] of schedule)assert.equal(windowOf(new Date('2027-01-01T'+t+':00+09:00')).id,id)
})
test('real initial aggregate is canonical and remains readable after one day without treating old prices as new',async()=>{
  const next=new Date(+time+86400000)
  assert.ok(validateArchive(seed,next))
  assert.deepEqual(JSON.parse(JSON.stringify(forLedger(seed))),JSON.parse(JSON.stringify(seed)))
  const restored=await remoteArchive(async()=>Response.json(seed),next)
  assert.equal(restored.market.metrics.n,restored.market.metrics.up+restored.market.metrics.down+restored.market.metrics.flat)
  assert.ok(restored.market.archive.received>=20)
  assert.ok(restored.macro.us.series.length>36)
  assert.equal(restored.market.asOf,seed.market.asOf)
})
test('concurrent callers share a live response, later calls only read the compacted archive',async()=>{
  let count=0
  const service=pipeline({...defaults(),restore:fail,macroReader:async()=>{
    count++
    const macro=clone(seed.macro)
    macro.risk=[{id:'DGS10',source:'FRED',value:1}]
    macro.us.inputs[0].value=999
    return macro
  }})
  const [a,b]=await Promise.all([service.get(),service.get()])
  assert.equal(count,1)
  assert.equal(a.run.id,b.run.id)
  assert.equal(a.macro.risk[0].value,1)
  assert.equal(b.macro.us.inputs[0].value,999)
  const later=await service.get()
  assert.equal(later.macro.risk.length,0)
  assert.equal(later.macro.us.inputs[0].value,null)
  assert.equal((await service.read()).macro.us.inputs[0].value,null)
  const ledger=forLedger(await service.get({archive:true}))
  assert.equal(ledger.macro.risk.length,0)
  assert.equal(ledger.macro.us.inputs[0].value,null)
  assert.equal(ledger.logs.length,1)
  assert.equal(count,1)
})
test('FRED-sourced Korean CLI is not cached if US model is missing',async()=>{
  const macro=clone(seed.macro)
  delete macro.us
  Object.assign(macro.kr.inputs[0],{url:'https://fred.stlouisfed.org/series/KORLOLITOAASTSAM',value:101})
  macro.risk=[{source:'FRED',value:1},{source:'한국은행 ECOS',value:2}]
  const service=pipeline({...defaults(),restore:fail,macroReader:async()=>macro})
  assert.equal((await service.get()).macro.kr.inputs[0].value,101)
  const stored=await service.read()
  assert.equal(stored.macro.kr.inputs[0].value,null)
  assert.deepEqual(stored.macro.risk,[{source:'한국은행 ECOS',value:2}])
})
test('publisher rejects a newer incomplete history, individual style, lost VW/EW or macro month',()=>{
  for(const remove of [
    x=>x.market.history.splice(1,1),x=>x.market.history.shift(),x=>x.market.history[3].vw=null,
    x=>x.market.styles.pop(),x=>x.market.styles[1].series.splice(1,1),x=>x.market.styles[0].series[1].ew=null,
    x=>x.macro.us.series.splice(5,1),x=>delete x.macro.us
  ]){
    const next=clone(seed)
    next.checkedAt=new Date(+time+1000).toISOString()
    remove(next)
    assert.throws(()=>assertCoverage(seed,next),/Incomplete/)
  }
  const corrected=clone(seed)
  corrected.macro.us.series[1].level+=.01
  assert.doesNotThrow(()=>assertCoverage(seed,corrected))
})
test('publisher accepts full 300/320 day rollover only at the beginning and never evicts model months',()=>{
  const rows=(n,offset)=>Array.from({length:n},(_,i)=>({date:new Date(Date.UTC(2024,0,i+offset+1)).toISOString().slice(0,10)}))
  const make=offset=>({...seed,market:{...seed.market,history:rows(300,offset),styles:[{id:'large',series:rows(320,offset)}]}})
  const old=make(0),next=make(2)
  assert.doesNotThrow(()=>assertCoverage(old,next))
  for(const series of [next.market.history,next.market.styles[0].series]){
    const previous=series.splice(30,1)[0]
    series.push({date:'2024-12-31'})
    assert.throws(()=>assertCoverage(old,next),/Incomplete/)
    series.pop()
    series.splice(30,0,previous)
  }
  const gap=clone(next)
  gap.macro.us.series.shift()
  assert.throws(()=>assertCoverage(old,gap),/Incomplete model/)
})
test('on restart a completed scheduled edition is reused, next window runs even within 65 seconds',async()=>{
  let now=time,count=0
  const service=pipeline({...defaults(),clock:()=>now,marketReader:async()=>{count++;return clone(seed.market)}})
  assert.equal((await service.get({archive:true})).run.id,seed.run.id)
  assert.equal(count,0)
  now=new Date(seed.run.day+'T15:44:59+09:00')
  await service.get()
  now=new Date(+now+1000)
  const archived=await service.get({archive:true})
  assert.equal(count,2)
  assert.equal(archived.run.slot,'closing')
  assert.ok(archived.market.brief.provisional)
  assert.equal(new Set(archived.logs.map(r=>r.id)).size,archived.logs.length)
})
test('failed providers preserve last market and monthly series with stale flags, missing archive never invents a model',async()=>{
  const future=new Date(+time+86400000)
  const service=pipeline({...defaults(),clock:()=>future,marketReader:fail,macroReader:fail})
  const saved=await service.get()
  assert.equal(saved.validation.market,'FALLBACK')
  assert.equal(saved.validation.us,'STALE')
  assert.equal(saved.market.asOf,seed.market.asOf)
  assert.deepEqual(saved.macro.us.series,seed.macro.us.series)
  const empty=await pipeline({...defaults(),restore:fail,macroReader:fail}).get()
  assert.equal(empty.validation.us,'WAITING')
  assert.equal(empty.macro.us,undefined)
  assert.equal(await pipeline({...defaults(),restore:fail,macroReader:fail,marketReader:fail}).get(),null)
})
test('partial updates cannot erase previously collected market, style or macro dates',()=>{
  const prior=clone(seed.market),next=clone(prior)
  next.history.splice(4,1)
  next.styles[0].series.splice(1,1)
  next.styles.pop()
  next.history.at(-1).vw=null
  const merged=stitchMarket(prior,next)
  assert.equal(merged.history.length,prior.history.length)
  assert.equal(merged.metrics.vw,prior.metrics.vw)
  assert.deepEqual(merged.styles,prior.styles)
  const macro=clone(seed.macro)
  macro.us.series.splice(3,1)
  reconcile(seed.macro,macro,time)
  assert.ok(macro.us.stale)
  assert.equal(macro.us.series.length,seed.macro.us.series.length)
})
test('duplicate dates, future observations, unsafe credentials and noncanonical remote payloads are rejected',async()=>{
  for(const change of [x=>x.market.history.push(x.market.metrics),x=>x.market.styles.push(x.market.styles[0]),
    x=>x.macro.us.series.push(x.macro.us.series[0]),x=>x.market.metrics.top10=2,
    x=>x.macro.providers.push({apiKey:'forbidden'}),x=>x.market.brief.cookie='hidden',
    x=>x.checkedAt=new Date(+time+300000).toISOString(),x=>x.market.styles[0].series[0].baseDate='2099-01-01']){
    const bad=clone(seed)
    change(bad)
    assert.equal(validateArchive(bad,time),false)
  }
  const leaked=clone(seed)
  leaked.macro.us.inputs[0].value=999
  assert.equal(await remoteArchive(async()=>Response.json(leaked),time),null)
  assert.equal(validateMarket(null,'2026-12-01'),false)
})

test('public comparisons retain matching relative returns without sending the index history or credentials',async t=>{
  const {app}=await import('../server.mjs')
  const snapshot=clone(seed)
  const a=snapshot.market.styles[0].series.at(-1)
  snapshot.market.kospi=[{date:'2001-01-03',value:987},{date:a.baseDate,value:2000},{date:a.date,value:2100}]
  const server=await app({env:{},research:{get:async()=>snapshot,read:async()=>snapshot}})
  t.after(()=>server.close())
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const base='http://127.0.0.1:'+server.address().port
  const current=await (await fetch(base+'/api/research')).json()
  assert.deepEqual(current.market.kospi,[{date:a.baseDate,value:100},{date:a.date,value:105}])
  const saved=await (await fetch(base+'/api/research?edition=1')).json()
  assert.equal('kospi' in saved.market,false)
  assert.equal(snapshot.market.kospi.length,3)
  assert.equal((await fetch(base+'/api/research',{method:'POST'})).status,405)
})
