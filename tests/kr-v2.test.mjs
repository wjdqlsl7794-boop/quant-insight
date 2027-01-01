import {test} from 'node:test'
import assert from 'node:assert/strict'
import {koreaModel,compareRegimes,conditionalReturns,episodes} from '../public/kr-model.js'
import {fitPublicRegime,collectMacro,collectPulse} from '../public-macro.mjs'

const serial=(i,d=1)=>new Date(Date.UTC(2001,i,d)).toISOString().slice(0,10)
const month=i=>serial(i).slice(0,7)
const proxy=()=>({
  id:'KR_ECOS_VALUE_INDEX_V1',inputs:['KR_CLI','KOSPI','ECOS_SEMI','CURVE_KR'].map(id=>({id})),
  series:fitPublicRegime('krProxy',Array.from({length:80},(_,i)=>({month:month(i),values:[i,i**2,i%7,i%5]})))
})
test('Korea V2 reproduces archived ECOS returns exactly without modifying or joining legacy customs',()=>{
  const legacy=proxy()
  const selected=koreaModel({krProxy:legacy,kr:{id:'KR_PUBLIC_REGIME_V1'}})
  assert.equal(selected.id,'KR_PUBLIC_REGIME_V2')
  assert.deepEqual(selected.series,legacy.series)
  assert.equal(legacy.id,'KR_ECOS_VALUE_INDEX_V1')
  assert.equal(koreaModel({kr:legacy}),null)
  for(const corrupt of [x=>x.inputs[2].id='KCS_SEMI',x=>x.series[8].contributions[1]+=.1,
    x=>x.series[1].level+=.1,x=>x.series[4].delta+=.01,x=>x.series[7].regime=null,x=>x.series.splice(5,1)]){
    const copy=structuredClone(legacy)
    corrupt(copy)
    assert.equal(koreaModel({krProxy:copy}),null)
  }
})
test('contiguous duration and past analogues do not combine gaps or select adjacent months from one episode',()=>{
  const series=[0,1,3,4,6,7].map(i=>({month:month(i),level:i,delta:1,regime:'Expansion'}))
  assert.deepEqual(episodes(series),{duration:2,nearest:[series[3],series[1]]})
  const {n,correlation,agreement,transitions,adjacent}=compareRegimes(series,series)
  assert.deepEqual([n,correlation,agreement,transitions,adjacent],[6,1,1,0,3])
  assert.equal(compareRegimes(series,[]),null)
  const alt=series.map((r,i)=>i===2?{...r,regime:'Slowdown'}:r)
  assert.equal(compareRegimes(series,alt).transitions,1)
})
test('conditional index strategies use the next complete calendar month and common samples, zero returns are valid',()=>{
  const kr=[0,1,3,4].map(i=>({month:month(i),regime:'Recovery'}))
  const points=[.05,0,.02,.03,null,.04].map((x,i)=>({month:month(i),kospi:.01,a:x,b:i===2?null:.04}))
  const result=conditionalReturns(kr,points,['a','b'],true)
  assert.equal(result.a.Recovery.n,2)
  assert.equal(result.b.Recovery.n,2)
  assert.equal(result.a.Recovery.hit,.5)
  assert.ok(Math.abs(result.a.Recovery.mean-.01)<1e-8)
  assert.equal(result.a.Slowdown.n,0)
  assert.throws(()=>conditionalReturns(kr,[...points,points[0]],['a']))
})
test('weekly NFCI is not presented as a daily return and trading-week changes use five observations',async()=>{
  const series=await collectPulse({env:{FRED_API_KEY:'a'.repeat(32)},now:new Date('2026-12-31T16:00Z'),
    fetchImpl:async raw=>{
      const id=new URL(raw).searchParams.get('series_id')
      if(!['DGS10','NFCI'].includes(id))return new Response(null,{status:403})
      const observations=Array.from({length:6},(_,i)=>({date:serial(311,i+1),value:2+i}))
      return Response.json({observations,count:observations.length})
    }})
  const d=series.find(s=>s.id==='DGS10'),w=series.find(s=>s.id==='NFCI')
  assert.equal(d.weekChange,5)
  assert.equal(w.change,null)
  assert.equal(w.weekChange,1)
  assert.equal(w.weekChangePct,null)
  assert.equal(w.zWindow,52)
})
test('extended Korea prehistory remains validation only with no shared ECOS price and strategy directions use real 20-observation gaps',async()=>{
  const env={FRED_API_KEY:'a'.repeat(32),ECOS_API_KEY:'test'}
  const months=Array.from({length:312},(_,i)=>i)
  const q=(i,d)=>1000+i**2+d
  const dates=i=>Array.from({length:20},(_,j)=>serial(i,j+8))
  const kospi=months.slice(228).flatMap(i=>dates(i).map((date,j)=>({date,value:q(i,j)})))
  let fxStart
  const fetchImpl=async raw=>{
    const u=new URL(raw)
    if(u.hostname==='sdmx.oecd.org')return new Response('REF_AREA,FREQ,MEASURE,ADJUSTMENT,METHODOLOGY,TIME_PERIOD,OBS_VALUE\n'+months.map(i=>'KOR,M,LI,AA,H,'+month(i)+','+(91+i*.01)).join('\n'))
    if(u.hostname==='api.stlouisfed.org'){
      if(u.searchParams.get('series_id')!=='DEXKOUS')return new Response(null,{status:403})
      fxStart=u.searchParams.get('observation_start')
      const observations=months.slice(228).flatMap(i=>dates(i).map(date=>({date,value:1200-i})))
      return Response.json({observations,count:observations.length})
    }
    const [table,,start,end,code]=u.pathname.split('/').slice(-5)
    const semi=code==='3091AA',equity=code==='0001000',cd=code==='010502000'
    const row=months.flatMap(i=>(semi?[month(i)]:dates(i)).map((date,j)=>({
      TIME:date.replaceAll('-',''),STAT_CODE:table,ITEM_CODE1:code,STAT_NAME:semi?'수출금액지수':'금융 지표',
      ITEM_NAME1:semi?'반도체':equity?'KOSPI지수':cd?'CD(91일)':'국고채(3년)',
      UNIT_NAME:semi?'2020=100':equity?'1980.01.04=100':'연%',
      DATA_VALUE:semi?100+i:equity?q(i,j):cd?2:3+i*.01
    }))).filter(r=>r.TIME>=start&&r.TIME<=end)
    return Response.json({StatisticSearch:{row,list_total_count:row.length}})
  }
  const macro=await collectMacro({now:new Date('2027-01-02T05:00Z'),env,historyFrom:'2001-01',fetchImpl,kospi})
  assert.equal(fxStart,'2015-01-01')
  const model=koreaModel(macro)
  assert.equal(model.coverage,4)
  assert.equal(model.series.length,48)
  assert.equal(model.series[0].month,'2023-01')
  assert.equal(model.validationHistory.from,'2005-01')
  assert.equal(model.validationHistory.n,264)
  assert.equal(model.validationHistory.matched,84)
  assert.deepEqual(model.series.at(-1).signals,{ktb3:1,fx20:-1,semiYoY:-1})
  assert.ok(!JSON.stringify(macro).includes(env.FRED_API_KEY))
  let early=0
  const fresh=await collectMacro({now:new Date('2027-01-03T05:00Z'),env,historyFrom:'2001-01',kospi,
    previous:macro,fetchImpl:raw=>{
      if(raw.includes('/20151231/'))early++
      return fetchImpl(raw)
    }})
  assert.equal(early,0)
  assert.deepEqual(koreaModel(fresh).validationHistory,model.validationHistory)
  assert.deepEqual(koreaModel(fresh).series,model.series)
})
