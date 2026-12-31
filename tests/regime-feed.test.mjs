import test from 'node:test'
import assert from 'node:assert/strict'
import {fetchRegime} from '../macro.mjs'
import {insightsStore} from '../insights.mjs'
import {app} from '../server.mjs'
import gateway from '../api/insights.js'

const env={FRED_API_KEY:'a'.repeat(32)}
const ids=['T10Y2Y','T5YIE','T10YIE','FII10']
const now=new Date('2026-12-31T15:00:00Z') // Jan 1 KST, still December in the US
const observations=[{date:'2015-01-01',value:'0'},{date:'2015-02-01',value:'.'},{date:'2026-11-01',value:'-0.31'}]
const points=[{month:'2015-01',value:0},{month:'2026-11',value:-0.31}]

test('Regime requests only four approved, completed US monthly series and preserves gaps',async()=>{
  const calls=[]
  const fetchImpl=async(url,options)=>{
    calls.push({url:new URL(url),options})
    return Response.json({count:observations.length,observations})
  }
  const result=await fetchRegime({env,fetchImpl,now})
  assert.equal(result.source,'FRED')
  assert.match(result.credit,/Federal Reserve Bank of St. Louis.+Board of Governors.+via FRED.+not endorsed/)
  assert.ok(!JSON.stringify(result).includes(env.FRED_API_KEY))
  assert.deepEqual(result.items,ids.map(id=>({id,url:'https://fred.stlouisfed.org/series/'+id,points})))
  assert.deepEqual(calls.map(({url})=>url.searchParams.get('series_id')),ids)
  for (const {url,options} of calls) {
    assert.equal(url.origin+url.pathname,'https://api.stlouisfed.org/fred/series/observations')
    for(const [key,value] of Object.entries({api_key:env.FRED_API_KEY,file_type:'json',
      frequency:url.searchParams.get('series_id')==='FII10'?null:'m',
      aggregation_method:url.searchParams.get('series_id')==='FII10'?null:'eop',observation_start:'2015-01-01',observation_end:'2026-11-30',sort_order:'asc'}))
      assert.equal(url.searchParams.get(key),value)
    assert.equal(options.redirect,'error')
    assert.equal(options.credentials,'omit')
    assert.equal(options.cache,'no-store')
    assert.ok(options.signal instanceof AbortSignal)
  }
  for(const [time,end] of [['2027-01-01T05:00:00Z','2026-12-31'],['2024-03-01T12:00:00Z','2024-02-29']]) {
    await fetchRegime({env,fetchImpl,now:new Date(time)})
    assert.equal(calls.at(-1).url.searchParams.get('observation_end'),end)
  }
})

test('Regime isolates and redacts upstream errors, never invokes another data source',async()=>{
  let n=0
  const fetchImpl=async url=>{
    n++
    switch(new URL(url).searchParams.get('series_id')) {
      case 'T10Y2Y': return Response.json({observations})
      case 'T5YIE': throw new Error(url)
      case 'T10YIE': return new Response(url,{status:429})
      case 'FII10': return Response.json({error_message:url},{status:400})
    }
  }
  const result=await fetchRegime({env,fetchImpl,now})
  assert.deepEqual(result.items.map(i=>i.error),[undefined,'UPSTREAM','LIMIT','AUTH'])
  assert.deepEqual(result.items.map(i=>i.points),[points,[],[],[]])
  assert.ok(!JSON.stringify(result).includes(env.FRED_API_KEY))
  for (const [key,error] of [['','KEY_REQUIRED'],['invalid','AUTH']]) {
    const response=await fetchRegime({env:{FRED_API_KEY:key},fetchImpl,now})
    assert.ok(response.items.every(i=>i.error===error && !i.points.length))
  }
  assert.equal(n,4)
})

test('Regime refuses duplicated, truncated, partial, malformed and empty monthly observations',async()=>{
  const first=observations[0]
  for (const payload of [
    {observations:[first,first]},{observations:[first],count:2},{observations:[]},
    ...['2014-12-01','2015-13-01','2026-10-28','2026-12-01'].map(date=>({observations:[{date,value:'1'}]})),
    ...[null,'','.','0x01','1.2%','Infinity','500'].map(value=>({observations:[{...first,value}]}))
  ]) {
    const result=await fetchRegime({env,now,fetchImpl:async()=>Response.json(payload)})
    assert.ok(result.items.every(i=>!i.points.length && ['INVALID','EMPTY'].includes(i.error)))
  }
})

test('Concurrent regime requests share work, never cache points and have an independent rolling budget',async()=>{
  let clock=+now,n=0
  const store=insightsStore({clock:()=>clock,load:{
    regime:async()=>({items:[{points}],n:++n}),fred:async()=>({source:'FRED'})
  }})
  const first=await Promise.all(Array.from({length:30},()=>store.get('regime')))
  assert.ok(first.every(r=>r.checkedAt===now.toISOString() && r.n===1))
  for(let i=2;i<=10;i++) assert.equal((await store.get('regime')).n,i)
  clock+=59999
  assert.deepEqual(await store.get('regime'),{error:'LIMIT'})
  assert.equal((await store.get('fred')).source,'FRED')
  clock++
  assert.equal((await store.get('regime')).n,11)
})

test('Regime is accessible using the existing no-store Render handler and GET-only Vercel relay',async t=>{
  const server=await app({env,insights:insightsStore({env,clock:()=>+now})})
  t.after(()=>server.emit('close'))
  const urls=[]
  t.mock.method(globalThis,'fetch',async url=>{
    urls.push(String(url))
    return Response.json({observations})
  })
  const headers={}
  const req={method:'GET',url:'/api/insights?source=regime&api_key=bad',headers:{cookie:'port_sid=private'},query:{source:'regime',api_key:'bad'}}
  let result
  await server.listeners('request')[0](req,{
    setHeader(k,v){headers[k.toLowerCase()]=v},
    writeHead(status){assert.equal(status,200)},
    end(body){result=JSON.parse(body)}
  })
  assert.equal(result.checkedAt,now.toISOString())
  assert.deepEqual(result.items.map(i=>i.id),ids)
  assert.ok(result.items.every(i=>i.points.length===2))
  assert.match(headers['cache-control'],/no-store/)
  assert.ok(urls.every(url=>!url.includes('bad')))
  const original=process.env.RENDER_ORIGIN
  t.after(()=>{if(original===undefined)delete process.env.RENDER_ORIGIN;else process.env.RENDER_ORIGIN=original})
  process.env.RENDER_ORIGIN='https://example.onrender.com'
  const res={setHeader(k,v){headers[k.toLowerCase()]=v},status(code){this.code=code;return this},json(){}}
  delete headers['cache-control']
  await gateway(req,res)
  assert.equal(res.code,200)
  assert.match(headers['cache-control'],/no-store/)
  assert.equal(urls.at(-1),'https://example.onrender.com/api/insights?source=regime')
  assert.ok(!globalThis.fetch.mock.calls.at(-1).arguments[1].headers.cookie)
  await gateway({...req,method:'POST'},res)
  assert.equal(res.code,405)
})
