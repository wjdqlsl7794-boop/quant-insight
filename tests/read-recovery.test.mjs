import {test} from 'node:test'
import assert from 'node:assert/strict'
import {relay} from '../proxy.mjs'
import {app} from '../server.mjs'

function setup(t,fetcher){
  const waits=[]
  const old={RENDER_ORIGIN:process.env.RENDER_ORIGIN,CRON_SECRET:process.env.CRON_SECRET}
  process.env.RENDER_ORIGIN='https://test-only.onrender.com'
  delete process.env.CRON_SECRET
  t.after(()=>{for(const [k,v] of Object.entries(old))if(v===undefined)delete process.env[k];else process.env[k]=v})
  t.mock.method(globalThis,'setTimeout',(fn,delay)=>{waits.push(delay);fn()})
  const call=t.mock.method(globalThis,'fetch',fetcher)
  return async(op,method='GET')=>{
    const res={headers:{},setHeader(k,v){this.headers[k]=v},status(code){this.code=code;return this},json(data){this.body=data}}
    await relay({method,headers:{'content-type':'application/json'},query:{}},res,op)
    assert.match(res.headers['Cache-Control'],/no-store/)
    return {code:res.code,body:res.body,n:call.mock.callCount(),waits}
  }
}
for(const op of ['market','refresh','style-history','styles']){
  test(op+' retries platform wake page and timeout, then returns actual response',async t=>{
    let n=0
    const run=setup(t,()=>{
      if(++n===1)return new Response('<html>waiting</html>',{status:503})
      if(n===2)throw new DOMException('timeout','TimeoutError')
      if(n===3)return Response.json({error:'COLD'},{status:503})
      return op==='refresh'?Response.json({ok:true}):Response.json({error:'LOGIN'},{status:401})
    })
    const r=await run(op)
    assert.equal(r.code,op==='refresh'?200:401)
    assert.deepEqual(r.waits,[1000,2000,4000])
    assert.equal(r.n,4)
  })
}
for(const method of ['POST','DELETE'])
  test('never replay '+method,async t=>{
    const r=await setup(t,()=>{throw new Error('network')})('market',method)
    assert.deepEqual(r,{code:503,body:{error:'COLD'},n:1,waits:[]})
  })
for(const [code,error] of [[401,'LOGIN'],[403,'FORBIDDEN'],[429,'LIMIT'],[503,'ACCESS_SETUP'],[503,'AUTH'],[503,'UPSTREAM']])
  test('do not mask or replay '+error,async t=>{
    const r=await setup(t,()=>Response.json({error},{status:code}))('market')
    assert.deepEqual(r,{code,body:{error},n:1,waits:[]})
  })
test('stop after four cold responses and expose no HTML',async t=>{
  const r=await setup(t,()=>new Response('<html>waking</html>'))('refresh')
  assert.deepEqual(r,{code:503,body:{error:'COLD'},n:4,waits:[1000,2000,4000]})
})
test('deadline prevents attempts after a slow connection',async t=>{
  let now=0
  t.mock.method(Date,'now',()=>now)
  const r=await setup(t,()=>{now+=139999;throw new Error('network')})('market')
  assert.equal(r.n,1)
  assert.equal(r.code,503)
})
test('liveness is independent of private readiness, becomes ready after first validated read',async t=>{
  let calls=0
  const server=await app({env:{KRX_API_KEY:'fixture',PORT_PASSWORD:'local-unit-test'},load:async now=>{
    calls++
    return {source:'KRX',asOf:'2026-12-30',fetchedAt:now.toISOString(),stocks:[{name:'test-only'}]}
  }})
  t.after(()=>server.emit('close'))
  const get=async url=>{
    const reply={}
    await server.listeners('request')[0]({method:'GET',url,headers:{}},{setHeader(){},writeHead(n){reply.status=n},end(body){reply.body=JSON.parse(body)}})
    return reply
  }
  assert.equal((await get('/healthz')).status,200)
  assert.deepEqual(await get('/readyz'),{status:503,body:{ok:false,degraded:true}})
  assert.equal(calls,0)
  assert.equal((await get('/api/refresh')).status,200)
  assert.deepEqual(await get('/readyz'),{status:200,body:{ok:true,degraded:false}})
  assert.equal(calls,1)
})
