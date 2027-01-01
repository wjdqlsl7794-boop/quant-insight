import {test} from 'node:test'
import assert from 'node:assert/strict'
import {forwardKalman,fitPublicRegime,parseCustoms,parseCLI,collectMacro,archiveMacro,finalizeMacro,collectPulse} from '../public-macro.mjs'

const iso=(i,d=1)=>new Date(Date.UTC(2016,i,d)).toISOString().slice(0,10)
const month=i=>iso(i).slice(0,7)
const rows=(n,k=4)=>Array.from({length:n},(_,i)=>({month:month(i),values:Array.from({length:k},(_,j)=>j%2?i:i**2)}))
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-10)
test('KR population 36, equal weights, first delta unclassified',()=>{
  assert.equal(fitPublicRegime('kr',rows(35)).length,0)
  const r=fitPublicRegime('kr',rows(37))
  const linear=17.5/Math.sqrt((36**2-1)/12)
  const mu=35*71/6
  const square=(35**2-mu)/Math.sqrt(35*71*(3*35**2+3*35-1)/30-mu**2)
  near(r[0].z[1],linear)
  near(r[0].z[0],square)
  near(r[0].level,(linear+square)/2)
  near(r[0].contributions[1],linear/4)
  assert.equal(r[0].regime,null)
  assert.equal(r[1].regime,'Slowdown')
})
test('KR missing column / nonconsecutive months require new 36 month segment, zero sigma is not a signal',()=>{
  const x=rows(73)
  x[36].values[2]=null
  assert.deepEqual(fitPublicRegime('kr',x).map(p=>p.delta),[null,null])
  x.splice(36,1)
  assert.deepEqual(fitPublicRegime('kr',x).map(p=>p.delta),[null,null])
  for(const row of x) row.values[2]=4
  assert.deepEqual(fitPublicRegime('kr',x),[])
  assert.throws(()=>fitPublicRegime('kr',[x[0],x[0]]))
  assert.throws(()=>fitPublicRegime('kr',[{month:'2026-13',values:[1,2,3,4]}]))
})
test('zero momentum and zero level are unclassified',()=>{
  const x=rows(37).map((p,i)=>({...p,values:[i,-i,i,-i]}))
  const latest=fitPublicRegime('kr',x).at(-1)
  assert.equal(latest.level,0)
  assert.equal(latest.delta,0)
  assert.equal(latest.regime,null)
})
test('US weights and negative signs, extending observations cannot revise history',()=>{
  const earlier=fitPublicRegime('us',rows(70,6))
  assert.deepEqual(earlier,fitPublicRegime('us',rows(93,6)).slice(0,earlier.length))
  for(const p of earlier) {
    const [a,b,c,d,e,f]=p.z
    near(p.raw,((a+b)/2+c+d-e-f)*.2)
  }
})
test('causal Kalman Q, R, covariance and gain agree with independent three-step recursion',()=>{
  const s=forwardKalman([1,3,1,2])
  near(s[0].R,.000001)
  near(s[0].Q,.0000001)
  const p=1.1e-6*1e-6/(1.1e-6+1e-6)
  near(s[1].R,.1)
  const k=(p+.005)/(p+.005+.1)
  near(s[1].level,1+2*k)
  near(s[2].R,4)
  const g=(.1*k+.2)/(.1*k+.2+4)
  near(s[2].level,1+2*k-2*k*g)
  assert.throws(()=>forwardKalman([0,NaN]))
})
const cli='REF_AREA,FREQ,MEASURE,ADJUSTMENT,METHODOLOGY,TIME_PERIOD,OBS_VALUE\n'
test('Korean OECD CLI rejects a changed definition, duplicate, future observations',()=>{
  const row='KOR,M,LI,AA,H,2025-01,100'
  assert.deepEqual(parseCLI(cli+row,'2025-01'),[{date:'2025-01',value:100}])
  for(const bad of [row.replace('AA','N'),row.replace('KOR','USA'),row+'\n'+row,row.replace('2025','2026')])
    assert.throws(()=>parseCLI(cli+bad,'2025-01'))
})
test('KCS skips the two interim cutoffs, verifies leap day and never adds cumulative amounts',()=>{
  const item=n=>'<item><priodYear>2024</priodYear><priodMon>202402</priodMon><priodDt>01~'+n+'</priodDt><itemUsdAmt01>   3,404</itemUsdAmt01></item>'
  const body='<resultCode>00</resultCode>'+item(10)+item(20)+item(29)
  assert.deepEqual(parseCustoms(body,'2024-01','2024-02'),[{date:'2024-02',value:3404}])
  assert.throws(()=>parseCustoms(body+item(29),'2024-01','2024-02'))
  assert.throws(()=>parseCustoms(body.replace('01~29','01~28'),'2024-01','2024-02'))
})
const months=Array.from({length:68},(_,i)=>i)
const days=months.flatMap(i=>Array.from({length:12},(_,d)=>({date:iso(i,16+d),value:1200+i**2+d,i})))
const now=new Date('2021-09-09T11:23Z')
const env={ECOS_API_KEY:'unitTestEcos',FRED_API_KEY:'z'.repeat(32)}
function fixture({fault='',revision=0}={}) {
  return async raw=>{
    const u=new URL(raw)
    if(u.hostname==='sdmx.oecd.org') return new Response(cli+months.map(i=>'KOR,M,LI,AA,H,'+month(i)+','+(90+i*.1+(i===67?revision:0))).join('\n'))
    if(u.hostname!=='ecos.bok.or.kr') throw Error(raw)
    const [table,,start,end,code]=u.pathname.split('/').slice(-5)
    const semi=code==='3091AA',kospi=code==='0001000',cd=code==='010502000'
    const row=(semi?months.map(i=>({date:month(i),value:100+i**2,i})):days).map(({date,value,i})=>({
      STAT_CODE:table,ITEM_CODE1:code,ITEM_NAME1:semi?'반도체':kospi?'KOSPI지수':cd?'CD(91일)':'국고채(3년)',
      STAT_NAME:semi?'3.3.1.1.1. 수출금액지수':'일별',TIME:date.replaceAll('-',''),
      DATA_VALUE:semi||kospi?value:cd?2:2+i*.01,
      UNIT_NAME:semi?(fault==='unit'?'2015=100':'2020=100'):kospi?'1980.01.04=100 ':'연%'
    })).filter(r=>r.TIME>=start&&r.TIME<=end)
    if(cd&&fault==='monthEnd'&&end==='20210909')row.pop()
    return Response.json({StatisticSearch:{list_total_count:row.length,row}})
  }
}
test('ECOS pages span disjoint calendar ranges with bounded rows and one transient retry per series',async()=>{
  const fixtureRead=fixture(),windows=[],tries=[]
  const fetchImpl=async raw=>{
    const u=new URL(raw)
    if(u.hostname==='ecos.bok.or.kr'&&u.pathname.endsWith('/010200000')){
      const [limit,,,start,end]=u.pathname.split('/').slice(-6)
      tries.push([limit,start,end])
      if(tries.length===1)return new Response(null,{status:503})
      windows.push([start,end])
    }
    return fixtureRead(raw)
  }
  const result=await collectMacro({env,fetchImpl,now,kospi:days})
  assert.deepEqual(windows,[['20191001','20210909'],['20171001','20190930'],['20160101','20170930']])
  assert.deepEqual(tries[0],tries[1])
  assert.ok(tries.every(([limit])=>limit==='750'))
  assert.equal(result.providers.find(p=>p.id==='KTB3').coverage,days.length)
  assert.equal(result.krProxy.series.length,21)
  assert.equal(result.kr.coverage,3)
})
test('ECOS rejects partial pages, never retries throttling or reveals URLs and preserves prior signals',async()=>{
  const fixtureRead=fixture()
  const previous=await collectMacro({env,fetchImpl:fixtureRead,now,kospi:days})
  let throttled=0
  const fetchImpl=async raw=>{
    const u=new URL(raw)
    if(u.pathname.endsWith('/010502000')){
      throttled++
      return Response.json({RESULT:{CODE:'ERROR-602',MESSAGE:raw}})
    }
    if(u.pathname.endsWith('/010200000')&&u.pathname.includes('/20171001/')){
      const payload=await (await fixtureRead(raw)).json()
      payload.StatisticSearch.list_total_count++
      return Response.json(payload)
    }
    return fixtureRead(raw)
  }
  const result=await collectMacro({env,fetchImpl,now,kospi:days,previous})
  const cd=result.providers.find(p=>p.id==='CD91')
  assert.equal(cd.status,'LIMIT')
  assert.equal(cd.diagnostic,'ERROR-602')
  assert.equal(throttled,1)
  assert.equal(result.providers.find(p=>p.id==='KTB3').status,'INVALID')
  assert.ok(result.krProxy.retained&&result.krProxy.stale)
  assert.deepEqual(result.krProxy.series,previous.krProxy.series)
  assert.ok(!JSON.stringify(result).includes(env.ECOS_API_KEY))
})
test('isolated KCS outage never promotes ECOS proxy; separate 4-variable series, revision and immutable prior',async()=>{
  const a=await collectMacro({env,now,fetchImpl:fixture()})
  const b=finalizeMacro({macro:a,kospi:days})
  assert.equal(b.kr.coverage,3)
  assert.equal(b.kr.series.length,0)
  assert.equal(b.krProxy.coverage,4)
  assert.equal(b.krProxy.series.length,21)
  assert.equal(b.krProxy.series.at(-1).benchmark,days.at(-1).value)
  const revised=await collectMacro({env,now,fetchImpl:fixture({revision:1}),previous:b,kospi:days})
  assert.equal(revised.krProxy.revisions.length,1)
  assert.equal(b.krProxy.revisions.length,0)
  assert.ok(!JSON.stringify(b).includes(env.ECOS_API_KEY)&&!JSON.stringify(b).includes(env.FRED_API_KEY))
  const stale=await collectMacro({env,now,fetchImpl:fixture({fault:'unit'}),kospi:days,previous:revised})
  assert.equal(stale.krProxy.retained,true)
  assert.equal(stale.krProxy.stale,true)
  assert.deepEqual(stale.krProxy.series,revised.krProxy.series)
})
test('US archive excludes FRED raw values and CLI fallback, latest common EOM rejects mismatched rates',async()=>{
  const a=await collectMacro({env,now,fetchImpl:fixture({fault:'monthEnd'}),kospi:days})
  assert.equal(a.krProxy.observedMonth,month(66))
  const archived=archiveMacro({risk:[{source:'FRED',value:102}],kr:{inputs:[{url:'https://fred.stlouisfed.org/series/KORLOLITOAASTSAM',value:101}]}})
  assert.equal(archived.kr.inputs[0].value,null)
  assert.deepEqual(archived.risk,[])
  assert.equal(archiveMacro(null),null)
})
test('pulse uses live 18 month observations and isolates upstream failures',async()=>{
  let called=0
  const fetchImpl=async raw=>{
    const u=new URL(raw)
    if(u.searchParams.get('observation_start')==='2020-03-01')called++
    const id=u.searchParams.get('series_id')
    if(!['DGS2','DGS10'].includes(id))return new Response(null,{status:429})
    return Response.json({count:2,observations:[{date:'2021-08-01',value:1},{date:'2021-09-01',value:id==='DGS2'?2:3}]})
  }
  const result=await collectPulse({env,fetchImpl,now})
  assert.equal(called,10)
  assert.equal(result.length,3)
  assert.equal(result.find(p=>p.id==='CURVE_US').monthChange,1)
})

test('an unavailable archive edge falls back to the same public revision via GitHub without credentials',async()=>{
  const {remoteArchive,forLedger}=await import('../archive.mjs')
  const {initial}=await import('../public/initial-edition.js')
  const snap=JSON.parse(JSON.stringify(forLedger(initial)))
  const urls=[]
  const restored=await remoteArchive(async(url,options)=>{
    urls.push([new URL(url).hostname,options.credentials,options.headers.Accept])
    return urls.length===1?new Response('',{status:503}):Response.json(snap)
  },new Date(initial.checkedAt))
  assert.deepEqual(restored,snap)
  assert.deepEqual(urls,[['raw.githubusercontent.com','omit','application/json'],['api.github.com','omit','application/vnd.github.raw+json']])
})

test('a timed-out FRED history is retried once, with no retry for auth or quotas',async()=>{
  const calls={}
  const source=fixture()
  const macro=await collectMacro({env,now,kospi:days,fetchImpl:async raw=>{
    const id=new URL(raw).searchParams.get('series_id')
    if(!id)return source(raw)
    calls[id]=(calls[id]||0)+1
    if(id==='DFII5'){
      if(calls[id]===1)throw new DOMException('deadline','TimeoutError')
      return Response.json({count:1,observations:[{date:'2021-09-08',value:'1.23'}]})
    }
    return new Response(null,{status:id==='DGS5'?429:403})
  }})
  assert.equal(calls.DFII5,2)
  assert.equal(calls.DGS5,1)
  assert.equal(calls.DGS10,1)
  assert.equal(macro.providers.find(p=>p.id==='DFII5').status,'OK')
  assert.equal(macro.providers.find(p=>p.id==='DGS5').status,'LIMIT')
  assert.ok(!JSON.stringify(macro).includes(env.FRED_API_KEY))
})
