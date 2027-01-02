import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {runInNewContext} from 'node:vm'
import {randomUUID} from 'node:crypto'

// Exercise the shipped browser functions with a deterministic clock and DOM.
const source=await readFile(new URL('../public/app.js',import.meta.url),'utf8')
const section=(a,b)=>source.slice(source.indexOf(a),source.indexOf(b,source.indexOf(a)))
const code=[
  section('function render()','function reset()'),
  section('async function checkSession(','async function signout(')
].join('\n')
const login=()=>Response.json({error:'LOGIN'},{status:401})
const cold=()=>Response.json({error:'COLD'},{status:503})
const ok=()=>Response.json({authenticated:true,sessionTTL:60000})

function setup(...responses){
  let clock=100000
  const nodes=new Map(), methods=[], events=[], requests=[]
  const $=selector=>{
    if(!nodes.has(selector))nodes.set(selector,{
      close(){},remove(){},removeAttribute(){},replaceChildren(){},
      reset(){if(selector==='#login')$('#login input').value=''}
    })
    return nodes.get(selector)
  }
  const input=$('#login input')
  input.value=randomUUID()
  const context={
    $,document:{},admin:true,local:()=>true,authenticated:false,busy:false,issue:'LOADING',
    messages:{},readyUntil:0,loginRequest:null,ownerEpoch:0,expiryTimer:null,accessTimer:null,
    activeRequest:null,scopeLabel:{dataset:{}},demo:{},restore(){},reset(){context.render()},
    researchAccess(){events.push('research')},update(){events.push('market')},
    AbortController,AbortSignal,Date:{now:()=>clock},
    setTimeout(fn,ms){
      if(ms>=60000)return fn
      clock+=ms
      queueMicrotask(fn)
    },
    clearTimeout(){},
    fetch(url,options){
      methods.push(options.method)
      requests.push({url,cache:options.cache,credentials:options.credentials,hasBody:!!options.body})
      return responses.shift()?.()
    }
  }
  runInNewContext(code,context)
  return {context,methods,events,requests,$,input,run:context.checkSession}
}

test('admin permits submitting during startup and coalesces repeated submissions',async()=>{
  const gate=Promise.withResolvers()
  const {run,$,input,events,methods,context,requests}=setup(()=>gate.promise,ok)
  const checking=run()
  assert.equal($('#login').hidden,false)
  assert.equal($('#login button').disabled,false)
  await run(true)
  await run(true)
  assert.equal($('#login button').disabled,true)
  assert.deepEqual(methods,['GET'])
  gate.resolve(login())
  await checking
  assert.deepEqual(methods,['GET','POST'])
  assert.deepEqual(requests,[false,true].map(hasBody=>({
    url:'/api/market?view=session',cache:'no-store',credentials:'same-origin',hasBody
  })))
  assert.equal(input.value,'')
  assert.equal(context.authenticated,true)
  assert.equal($('#entryLogout').hidden,false)
  assert.deepEqual(events,['research','market'])
})

test('admin retries cold reads, then sends exactly one submitted request',async()=>{
  const {run,methods,context}=setup(cold,cold,login,ok)
  await run(true)
  assert.deepEqual(methods,['GET','GET','GET','POST'])
  assert.equal(context.authenticated,true)
})

test('admin checks session after a lost submission without resending it',async()=>{
  const {run,methods,context}=setup(login,()=>Promise.reject(new Error('interrupted')),ok)
  await run(true)
  assert.deepEqual(methods,['GET','POST','GET'])
  assert.equal(context.authenticated,true)
})

test('admin keeps the form usable after failed authentication',async()=>{
  const {run,methods,context,input,$,events}=setup(login,()=>Response.json({error:'PASSWORD'},{status:401}))
  await run(true)
  assert.deepEqual(methods,['GET','POST'])
  assert.equal(context.issue,'PASSWORD')
  assert.equal(input.value,'')
  assert.equal($('#login button').disabled,false)
  assert.equal($('#login').hidden,false)
  assert.deepEqual(events,[])
})

test('admin expiry hides owner controls and reopens the form',async()=>{
  const {run,context,$}=setup(ok)
  await run()
  assert.equal(context.authenticated,true)
  context.expiryTimer()
  assert.equal(context.authenticated,false)
  assert.equal($('#entryLogout').hidden,true)
  assert.equal($('#login').hidden,false)
})

test('admin ignores stale successful checks after clearing the session',async()=>{
  const gate=Promise.withResolvers()
  const {run,context,events}=setup(()=>gate.promise)
  const checking=run()
  context.clearOwner()
  gate.resolve(ok())
  await checking
  assert.equal(context.authenticated,false)
  assert.deepEqual(events,[])
})

test('admin bounds cold retries and keeps a retryable login form',async()=>{
  const {run,context,methods,$}=setup(...Array(30).fill(cold))
  await run(true)
  assert.equal(context.issue,'COLD')
  assert.ok(methods.length>1&&methods.length<30)
  assert.ok(methods.every(method=>method==='GET'))
  assert.equal($('#login').hidden,false)
  assert.equal($('#login button').disabled,false)
})
