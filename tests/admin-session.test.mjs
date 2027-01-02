import test from 'node:test'
import assert from 'node:assert/strict'
import {Readable} from 'node:stream'
import {app} from '../server.mjs'
import marketApi from '../api/market.js'

const password='test-only-session-fixture'
const session='/api/market?view=session'
const market='/api/market'
const ttl=12*3600*1000

// Exercise both handlers together without credentials, external requests or a socket.
async function client(t,{env={},load,upstream}={}){
  const original=process.env.RENDER_ORIGIN
  process.env.RENDER_ORIGIN='https://test-only.onrender.com'
  t.after(()=>{
    if(original===undefined)delete process.env.RENDER_ORIGIN
    else process.env.RENDER_ORIGIN=original
  })
  let now=10000
  const server=await app({env:{PORT_PASSWORD:password,NODE_ENV:'production',...env},load,sessionClock:()=>now})
  t.after(()=>server.emit('close'))
  const render=async(url,{method,headers,body})=>{
    const req=Object.assign(Readable.from(body?[Buffer.from(body)]:[]),{
      url:url.pathname+url.search,method,socket:{remoteAddress:'127.0.0.1'},
      headers:Object.fromEntries(new Headers(headers))
    })
    const response=new Headers()
    let status,data
    await server.listeners('request')[0](req,{
      setHeader(k,v){response.set(k,v)},
      writeHead(code,fields){status=code;for(const [k,v] of Object.entries(fields))response.set(k,v)},
      end(raw){data=raw}
    })
    return new Response(data,{status,headers:response})
  }
  const fetcher=t.mock.method(globalThis,'fetch',upstream??render)
  const call=async(path=session,{method='GET',cookie='',body,headers={},direct=false}={})=>{
    const url=new URL(path,'https://unit.invalid')
    const h={'content-type':'application/json',cookie,...headers}
    if(direct)return render(url,{method,headers:h,body:JSON.stringify(body)})
    const res={headers:{},setHeader(k,v){this.headers[k]=v},status(s){this.statusCode=s;return this},json(v){this.body=v}}
    await marketApi({method,headers:h,query:Object.fromEntries(url.searchParams),body},res)
    assert.match(res.headers['Cache-Control'],/no-store/)
    assert.equal(res.headers['CDN-Cache-Control'],'no-store')
    assert.equal(res.headers['Vercel-CDN-Cache-Control'],'no-store')
    assert.equal(res.headers.Vary,'Cookie')
    assert.equal(JSON.stringify(res.body).includes(password),false)
    return res
  }
  return {call,fetcher,advance:ms=>{now+=ms}}
}

test('anonymous check reaches Render; login, rotation, expiry and logout work with no feed',async t=>{
  let loads=0
  const {call,advance,fetcher}=await client(t,{load:()=>{loads++}})
  const check=await call()
  assert.equal(check.statusCode,401)
  assert.deepEqual(check.body,{error:'LOGIN'})
  assert.equal(fetcher.mock.callCount(),1)
  assert.equal(fetcher.mock.calls[0].arguments[0].href,'https://test-only.onrender.com'+session)
  const login=async cookie=>{
    const result=await call(session,{method:'POST',cookie,body:{password}})
    assert.equal(result.statusCode,200)
    assert.deepEqual(result.body,{authenticated:true,sessionTTL:ttl})
    const header=result.headers['Set-Cookie']
    assert.match(header,/^port_sid=[a-f0-9]{64}; HttpOnly; SameSite=Strict; Path=\/; Max-Age=43200; Secure$/)
    return header.split(';')[0]
  }
  const first=await login('unrelated=test')
  assert.equal(fetcher.mock.calls[1].arguments[1].headers.cookie,'')
  const cookie=await login(first)
  assert.notEqual(cookie,first)
  assert.equal((await call(session,{cookie:first})).statusCode,401)
  advance(3500)
  const checkAgain=await call(session,{cookie:'other=test; '+cookie})
  assert.deepEqual(checkAgain.body,{authenticated:true,sessionTTL:ttl-3500})
  assert.equal(checkAgain.headers['Set-Cookie'],undefined)
  assert.equal(fetcher.mock.calls.at(-1).arguments[1].headers.cookie,cookie)
  assert.deepEqual((await call(market,{cookie})).body,{error:'SETUP'})
  const logout=await call(market,{method:'DELETE',cookie})
  assert.equal(logout.statusCode,200)
  assert.match(logout.headers['Set-Cookie'],/Max-Age=0/)
  assert.equal((await call(session,{cookie})).statusCode,401)
  const third=await login('')
  advance(ttl)
  assert.equal((await call(session,{cookie:third})).statusCode,401)
  assert.equal(loads,0)
})

test('approved research stays separately protected when there is no quote provider',async t=>{
  let loads=0
  const {call,advance}=await client(t,{load:()=>{loads++}})
  const research=market+'?view=research'
  assert.equal((await call(research)).statusCode,401)
  assert.equal((await call(research,{direct:true})).status,401)
  assert.equal((await call(research,{cookie:'port_sid=invalid'})).statusCode,401)
  const signIn=async()=>{
    const result=await call(session,{method:'POST',body:{password}})
    return result.headers['Set-Cookie'].split(';')[0]
  }
  const cookie=await signIn()
  const result=await call(research,{cookie})
  assert.equal(result.statusCode,200)
  assert.equal(result.body.schema,'qp.admin.1')
  assert.equal(result.body.sessionTTL,ttl)
  assert.equal(result.body.feed.quality,'UNAVAILABLE')
  assert.equal(result.body.feed.rows,undefined)
  assert.equal(result.body.access.some(x=>x.quality==='PASS'),false)
  assert.deepEqual(result.body.access.find(x=>x.id==='master'),{id:'master',license:'LOCAL_ONLY',quality:'UNAVAILABLE'})
  assert.equal((await call(research+'&grant=1',{direct:true,cookie})).status,400)
  assert.equal((await call(research,{cookie,method:'POST',direct:true})).status,405)
  assert.equal((await call(research,{cookie,headers:{'sec-fetch-site':'same-site'}})).statusCode,403)
  assert.equal((await call(market,{cookie})).statusCode,503)
  await call(market,{method:'DELETE',cookie})
  assert.equal((await call(research,{cookie})).statusCode,401)
  const fresh=await signIn()
  advance(ttl)
  assert.equal((await call(research,{cookie:fresh})).statusCode,401)
  assert.equal(loads,0)
})

test('session handler does not start or wait on a blocked market load', {timeout:2000},async t=>{
  let loads=0
  const gate=Promise.withResolvers()
  const {call}=await client(t,{env:{KRX_API_KEY:'fixture'},load:()=>{loads++;return gate.promise}})
  const login=await call(session,{method:'POST',body:{password}})
  assert.equal(login.statusCode,200)
  assert.equal(loads,0)
  const cookie=login.headers['Set-Cookie'].split(';')[0]
  const pending=call(market,{cookie})
  assert.equal(loads,1)
  assert.equal((await call(session,{cookie})).statusCode,200)
  assert.equal((await call(session,{method:'POST',cookie,body:{password}})).statusCode,200)
  gate.resolve({source:'KRX',asOf:'2026-12-30',fetchedAt:new Date().toISOString(),stocks:[{name:'fixture'}]})
  assert.equal((await pending).statusCode,401)
  assert.equal(loads,1)
})

test('session only accepts one view and password-only JSON on both handlers',async t=>{
  const {call}=await client(t)
  for(const direct of [false,true]){
    const status=async (path,opts)=>{
      const result=await call(path,{...opts,direct})
      return direct?result.status:result.statusCode
    }
    assert.equal(await status(session+'&refresh=1',{}),400)
    if(direct)assert.equal(await status(session+'&view=session',{}),400)
    assert.equal(await status(session,{method:'DELETE'}),405)
    for(const body of [{password,refresh:true},{refresh:true},{},{password:9},null])
      assert.equal(await status(session,{method:'POST',body}),400)
    assert.equal(await status(session,{method:'POST',body:{password},headers:{'sec-fetch-site':'cross-site'}}),403)
    assert.equal(await status(session,{method:'POST',body:{password},headers:{'content-type':'text/plain'}}),403)
    assert.equal(await status(session,{method:'POST',body:{password:'x'.repeat(1024)}}),413)
  }
})

test('the same session and legacy login rate limiter is enforced without replay',async t=>{
  const {call,fetcher}=await client(t,{env:{KRX_API_KEY:'fixture'}})
  for(let i=0;i<8;i++){
    const rejected=await call(i%2?session:market,{method:'POST',body:{password:'wrong'}})
    assert.equal(rejected.statusCode,401)
    assert.deepEqual(rejected.body,{error:'PASSWORD'})
    assert.equal(rejected.headers['Set-Cookie'],undefined)
  }
  const limited=await call(session,{method:'POST',body:{password}})
  assert.equal(limited.statusCode,429)
  assert.deepEqual(limited.body,{error:'LIMIT'})
  assert.equal(fetcher.mock.callCount(),9)
})

test('disabled login remains distinct from cold start',async t=>{
  const {call,fetcher}=await client(t,{env:{PORT_PASSWORD:''}})
  const r=await call()
  assert.equal(r.statusCode,503)
  assert.deepEqual(r.body,{error:'ACCESS_SETUP'})
  assert.equal(fetcher.mock.callCount(),1)
})

test('wake HTML, transport failure and transient JSON stay retriable on GET only',async t=>{
  t.mock.method(globalThis,'setTimeout',fn=>fn())
  let n=0
  const {call,fetcher}=await client(t,{upstream:()=>{
    if(++n===1)return new Response('<html>starting</html>')
    if(n===2)throw new Error('offline')
    if(n===3)return Response.json({error:'COLD'},{status:503})
    if(n===4)return Response.json({error:'LOGIN'},{status:401})
    if(n===5)return new Response('<html>starting</html>')
    if(n===6)throw new Error('offline')
    if(n===7)return Response.json({},{status:502})
    return Response.json({stocks:['private']},{headers:{'Set-Cookie':'port_sid=invalid'}})
  }})
  assert.equal((await call()).statusCode,401)
  assert.equal(fetcher.mock.callCount(),4)
  for(let i=5;i<=8;i++){
    const result=await call(session,{method:'POST',body:{password}})
    assert.equal(result.statusCode,503)
    assert.deepEqual(result.body,{error:'COLD'})
    assert.equal(result.headers['Set-Cookie'],undefined)
    assert.equal(fetcher.mock.callCount(),i)
  }
})
