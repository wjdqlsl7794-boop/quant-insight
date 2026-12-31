import test from 'node:test'
import assert from 'node:assert/strict'
import {insightsStore} from '../insights.mjs'
import {app} from '../server.mjs'
import insightsGateway from '../api/insights.js'

const start=Date.parse('2026-12-30T10:00:00Z')
const minute=60000
const packet=source=>({source,asOf:'2026-12-30',items:[{label:'항목',value:'1.00%',date:'2026-12-30'}]})
const fail=code=>{throw Object.assign(new Error('provider-error-with-secret'),{code})}

test('Concurrent checks share work per provider. Only DART and ECOS are warmed and cached',async()=>{
  const gate=Promise.withResolvers()
  let now=start
  const calls={dart:0,ecos:0,fred:0}
  const load={
    dart:async()=>{calls.dart++;await gate.promise;return packet('DART')},
    ecos:async()=>{calls.ecos++;return packet('ECOS')},
    fred:async()=>{calls.fred++;return packet('FRED')}
  }
  const store=insightsStore({clock:()=>now,load})
  const warm=store.warm()
  const dart=store.get('dart')
  assert.equal((await store.get('ecos')).source,'ECOS')
  assert.deepEqual(calls,{dart:1,ecos:1,fred:0})
  gate.resolve()
  await warm
  assert.equal((await dart).source,'DART')
  now=start+15*minute-1
  await store.warm()
  assert.deepEqual(calls,{dart:1,ecos:1,fred:0})
  now++
  await store.warm()
  assert.deepEqual(calls,{dart:2,ecos:1,fred:0})
  now=start+60*minute
  await store.warm()
  assert.deepEqual(calls,{dart:3,ecos:2,fred:0})
})

test('Warnings retain the last success timestamp and cannot extend the 24h display window',async()=>{
  let now=start, calls=0
  const store=insightsStore({clock:()=>now,load:{dart:async()=>++calls===1?packet('DART'):fail('LIMIT')}})
  const good=await store.get('dart')
  assert.equal(good.checkedAt,new Date(start).toISOString())
  now+=15*minute
  const stale={...good,warning:'LIMIT'}
  assert.deepEqual(await store.get('dart'),stale)
  now+=2*minute-1
  assert.deepEqual(await store.get('dart'),stale)
  assert.equal(calls,2)
  now++
  assert.deepEqual(await store.get('dart'),stale)
  assert.equal(calls,3)
  now=start+24*60*minute-1
  assert.deepEqual(await store.get('dart'),stale)
  now++
  assert.deepEqual(await store.get('dart'),{error:'LIMIT'})
})

test('A failure crossing the 24h boundary cannot revive expired data',async()=>{
  let now=start
  const store=insightsStore({clock:()=>now,load:{ecos:async()=>{
    if (now===start) return packet('ECOS')
    now+=2000
    fail('UPSTREAM')
  }}})
  await store.get('ecos')
  now=start+24*60*minute-1000
  assert.deepEqual(await store.get('ecos'),{error:'UPSTREAM'})
})

test('Revoked or missing credentials immediately hide previous results on update',async()=>{
  for (const code of ['AUTH','KEY_REQUIRED']) {
    let now=start
    const store=insightsStore({clock:()=>now,load:{ecos:async()=>now===start?packet('ECOS'):fail(code)}})
    assert.equal((await store.get('ecos')).source,'ECOS')
    now+=60*minute
    assert.deepEqual(await store.get('ecos'),{error:code})
  }
})

test('FRED deduplicates in-flight requests but never serves a stored observation, even on error',async()=>{
  let calls=0
  const store=insightsStore({clock:()=>start,load:{fred:async()=>++calls===1?packet('FRED'):fail('EMPTY')}})
  const results=await Promise.all(Array.from({length:30},()=>store.get('fred')))
  assert.equal(calls,1)
  assert.ok(results.every(r=>r.source==='FRED'))
  assert.deepEqual(await store.get('fred'),{error:'EMPTY'})
  assert.equal(calls,2)
})

test('FRED uses a rolling request limit without blocking other providers',async()=>{
  let now=start, calls=0
  const store=insightsStore({clock:()=>now,load:{
    fred:async()=>{calls++;return packet('FRED')},dart:async()=>packet('DART')
  }})
  for (let i=0;i<20;i++) assert.equal((await store.get('fred')).source,'FRED')
  now+=minute-1
  assert.deepEqual(await store.get('fred'),{error:'LIMIT'})
  assert.equal(calls,20)
  assert.equal((await store.get('dart')).source,'DART')
  now++
  assert.equal((await store.get('fred')).source,'FRED')
})

// Exercise the HTTP handler without listening on a socket or starting any collectors.
async function client(t,env,insights) {
  const server=await app({env,insights,load:async()=>fail('private-market')})
  t.after(()=>server.emit('close'))
  return async (url,method='GET')=>{
    const req={url,method,headers:{cookie:'port_sid=private-session'}}
    const reply={headers:{}}
    await server.listeners('request')[0](req,{
      setHeader(name,value){reply.headers[name.toLowerCase()]=value},
      writeHead(status,headers){reply.status=status;for(const [k,v] of Object.entries(headers))this.setHeader(k,v)},
      end(body){reply.body=reply.headers['content-type'].startsWith('application/json')?JSON.parse(body):body}
    })
    assert.match(reply.headers['cache-control'],/no-store/)
    assert.equal(reply.headers['set-cookie'],undefined)
    assert.doesNotMatch(JSON.stringify(reply),/private-session|server-secret|provider-error-with-secret/)
    return reply
  }
}

test('Render public API accepts only known sources and GET, redacts unknown failures and ignores client keys',async t=>{
  const env={DART_API_KEY:'server-secret'}
  let calls=0,received
  const insights=insightsStore({env,clock:()=>start,load:{
    dart:async opts=>{calls++;received=opts;return packet('DART')},
    ecos:async()=>fail('server-secret')
  }})
  const request=await client(t,env,insights)
  for (const s of ['','?source=__proto__','?source=constructor','?source=unlisted','?source=DART']) {
    const response=await request('/api/insights'+s)
    assert.equal(response.status,400)
    assert.deepEqual(response.body,{error:'SOURCE'})
  }
  for (const method of ['HEAD','POST','DELETE']) {
    assert.equal((await request('/api/insights?source=dart',method)).status,405)
  }
  assert.equal(calls,0)
  const good=await request('/api/insights?source=dart&api_key=client-key')
  assert.equal(good.status,200)
  assert.equal(good.body.source,'DART')
  assert.deepEqual(received,{env,now:new Date(start)})
  assert.deepEqual((await request('/api/insights?source=ecos')).body,{error:'UPSTREAM'})
  assert.equal((await request('/insights.mjs')).status,404)
  assert.equal((await request('/history.js','HEAD')).status,200)
  const page=await request('/data.html')
  assert.equal(page.status,200)
  assert.match(page.headers['content-type'],/^text\/html/)
  assert.ok(page.body.length>0)
})

test('Admin login cannot reuse a provider credential',async t=>{
  for (const name of ['DART_API_KEY','OPEN_DART_API_KEY','OPENDART_API_KEY','FRED_API_KEY','ECOS_API_KEY','BOK_API_KEY']) {
    const secret='long-server-secret-1234'
    const request=await client(t,{KRX_API_KEY:'test',PORT_PASSWORD:secret,[name]:secret})
    assert.deepEqual((await request('/api/market')).body,{error:'ACCESS_SETUP'})
  }
})

test('Vercel relay drops session, authorization, extra query parameters and upstream cookies',async t=>{
  const previous=process.env.RENDER_ORIGIN
  t.after(()=>{if(previous===undefined)delete process.env.RENDER_ORIGIN;else process.env.RENDER_ORIGIN=previous})
  process.env.RENDER_ORIGIN='https://test.onrender.com'
  const calls=[]
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    calls.push({url:String(url),options})
    return Response.json({ok:true},{headers:{'Set-Cookie':'port_sid=upstream'}})
  })
  const run=async(source,method='GET')=>{
    const req={method,query:{source,key:'client-key'},headers:{cookie:'port_sid=private-session',authorization:'Bearer private-token'}}
    const res={headers:{},setHeader(k,v){this.headers[k.toLowerCase()]=v},status(n){this.code=n;return this},json(data){this.data=data}}
    await insightsGateway(req,res)
    assert.match(res.headers['cache-control'],/no-store/)
    assert.equal(res.headers['set-cookie'],undefined)
    return res.code
  }
  assert.equal(await run('fred','POST'),405)
  for(const invalid of [undefined,'constructor','fred&key=x',['dart','ecos']]) assert.equal(await run(invalid),400)
  assert.equal(calls.length,0)
  for (const id of ['fred','ecos','dart']) {
    assert.equal(await run(id),200)
    const {url,options}=calls.at(-1)
    assert.equal(url,'https://test.onrender.com/api/insights?source='+id)
    assert.equal(options.redirect,'error')
    assert.equal(options.method,'GET')
    assert.ok(!options.headers.cookie)
    assert.doesNotMatch(JSON.stringify(options),/private-session|private-token|client-key/)
  }
})
