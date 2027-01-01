import assert from 'node:assert/strict'
import test from 'node:test'
import {factorsV6,factorsV9} from '../public/screen-v6.js'
import {readRoute,saveRoute,routeLink,resetRoute} from '../public/route-v5.js'

const url=(path,p)=>new URL(routeLink(path,p),'https://quantport.vercel.app')
const signals=factorsV9.filter(x=>!factorsV6.includes(x))
test('V9 public board stock and sector drilldown retains the signal, date and basket weight only on supported surfaces',()=>{
  assert.equal(signals.length,8)
  for(const factor of signals) for(const w of ['cap10','cap5','ew','vw','score']){
    const p={factor,w,market:'ALL',date:'2026-12-29',sector:'금융·보험',scope:'sector',cut:'base',token:'never'}
    for(const dest of ['/stocks.html#v5-stock','/sectors.html']){
      const q=url(dest,p).searchParams
      assert.equal(q.get('factor'),factor)
      assert.equal(q.get('w'),w)
      assert.equal(q.get('date'),p.date)
      assert.equal(q.get('sector'),p.sector)
      assert.ok(!q.has('token'))
    }
    assert.equal(url('/backtest.html',p).searchParams.has('factor'),false)
    assert.equal(url('/backtest.html',{w,factor:'quality'}).searchParams.get('w'),w)
    assert.equal(url('/indices.html',p).searchParams.has('factor'),false)
  }
})
test('V9 local preferences never forward unsupported factors into legacy views',()=>{
  const store=new Map()
  globalThis.sessionStorage={getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)}
  try{
    globalThis.location=url('/stocks.html',{factor:'finance9',w:'cap5',sector:'금융·보험',scope:'sector'})
    saveRoute({})
    globalThis.location=new URL('https://quantport.vercel.app/sectors.html')
    assert.deepEqual(readRoute(),{factor:'finance9',w:'cap5',sector:'금융·보험',scope:'sector'})
    saveRoute({sectorW:'ew'})
    assert.equal(readRoute().sectorW,'ew')
    globalThis.location=new URL('https://quantport.vercel.app/')
    assert.equal(readRoute().w,undefined)
    assert.equal(readRoute().factor,undefined)
    resetRoute()
    assert.equal(readRoute().sector,undefined)
  }finally{delete globalThis.location;delete globalThis.sessionStorage}
})
