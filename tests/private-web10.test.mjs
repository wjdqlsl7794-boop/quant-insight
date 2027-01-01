import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Readable} from 'node:stream'
import {createHash,randomBytes} from 'node:crypto'
import {tmpdir} from 'node:os'
import {mkdtemp,mkdir,realpath,rm,symlink,writeFile,readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {app} from '../server.mjs'
import {relay} from '../proxy.mjs'

const market='/api/market',research=market+'?view=research'
const password=randomBytes(24).toString('hex')
const env={PORT_PASSWORD:password,KRX_API_KEY:randomBytes(24).toString('hex'),RENDER:'true'}
const login={password},at=Date.parse('2025-03-01T00:00:00Z')
const raw='TEST_ONLY_UNRELEASED_RAW'
const scope='PRIVATE_WEB_ALLOWED'
async function client(t,overrides={}){
  let now=at
  const web=await app({env,sessionClock:()=>now,
    load:async date=>({source:'KRX',asOf:'2025-02-28',fetchedAt:date.toISOString(),stocks:[{name:raw}]}),
    publicFeed:{get:async()=>({snapshot:{source:'AIK',stocks:[]}})},...overrides})
  t.after(()=>web.emit('close'))
  const call=async(url,method='GET',cookie='',payload,headers={})=>{
    const req=Object.assign(Readable.from(payload?[Buffer.from(JSON.stringify(payload))]:[]),{
      url,method,socket:{remoteAddress:'127.0.0.1'},headers:{cookie,'content-type':'application/json',...headers}})
    const reply={headers:{}}
    await web.listeners('request')[0](req,{
      setHeader(k,v){reply.headers[k.toLowerCase()]=v},
      writeHead(code,fields){reply.code=code;for(const [k,v] of Object.entries(fields))this.setHeader(k,v)},
      end(body){reply.body=reply.headers['content-type'].includes('application/json')?JSON.parse(body):body.toString()}
    })
    assert.match(reply.headers['cache-control'],/no-store/)
    for(const secret of [password,env.KRX_API_KEY])assert.equal(JSON.stringify(reply).includes(secret),false)
    return reply
  }
  const enter=async(cookie='')=>(await call(market,'POST',cookie,login)).headers['set-cookie'].split(';')[0]
  return {call,enter,advance:ms=>{now+=ms}}
}

test('private view and direct files deny anonymous access, public routes and admin shell contain no private data',async t=>{
  const {call}=await client(t)
  const denied=await call(research)
  assert.equal(denied.code,401)
  assert.deepEqual(denied.body,{error:'LOGIN'})
  assert.equal(denied.headers['cdn-cache-control'],'no-store')
  assert.equal(denied.headers['vercel-cdn-cache-control'],'no-store')
  assert.equal(denied.headers.vary,'Cookie')
  for(const url of ['/private-web10.mjs','/private-web10/approvals.json','/data/private-web10/master.json','/master.xlsx','/db.sqlite']){
    assert.equal((await call(url)).code,404)
  }
  for(const url of ['/','/admin','/app.js','/api/public?view=research']){
    const r=await call(url)
    assert.equal(r.code,200)
    assert.ok(!JSON.stringify(r).includes(raw))
  }
  const ui=await readFile(new URL('../public/app.js',import.meta.url),'utf8')
  assert.match(ui,/\/api\/market\?view=research/)
  assert.match(ui,/pagehide/)
  assert.doesNotMatch(ui,/document\.cookie|private-web10|approvals\.json/)
})

test('owner view returns sanitized feed and policy only, forbids client-side grants and cross-origin reads',async t=>{
  const {call,enter}=await client(t)
  const cookie=await enter()
  const {body,code}=await call(research,'GET',cookie)
  assert.equal(code,200)
  assert.equal(body.feed.rows,1)
  assert.equal(body.sessionTTL,43200000)
  assert.equal(JSON.stringify(body).includes(raw),false)
  assert.deepEqual(body.access.find(x=>x.id==='master'),{id:'master',license:'LOCAL_ONLY',quality:'UNAVAILABLE'})
  assert.equal((await call(research+'&license='+scope,'GET',cookie)).code,400)
  assert.equal((await call(research+'&view=research','GET',cookie)).code,400)
  assert.equal((await call(research,'POST',cookie,{license:scope})).code,405)
  assert.equal((await call(research,'GET',cookie,null,{'sec-fetch-site':'same-site'})).code,403)
})

test('login is rotated, logout revokes the original session on all private APIs and expires after 12h',async t=>{
  const {call,enter,advance}=await client(t)
  const first=await enter(),second=await enter(first)
  assert.notEqual(first,second)
  assert.equal((await call(research,'GET',first)).code,401)
  assert.equal((await call(market,'DELETE',second)).code,200)
  const third=await enter()
  advance(43200000-1)
  assert.equal((await call(research,'GET',third)).body.sessionTTL,1)
  advance(1)
  for(const cookie of [second,third])for(const url of [market,research,'/api/styles','/api/style-history']){
    assert.equal((await call(url,'GET',cookie)).code,401)
  }
})

test('session revoked while awaiting a private provider cannot return a delayed snapshot',async t=>{
  const gate=Promise.withResolvers()
  const {call,enter}=await client(t,{styles:{get:()=>gate.promise}})
  const cookie=await enter()
  const response=call('/api/styles','GET',cookie)
  await call(market,'DELETE',cookie)
  gate.resolve({snapshot:{source:raw}})
  assert.deepEqual((await response).body,{error:'LOGIN'})
})

async function approvedFixture(t){
  const dir=await realpath(await mkdtemp(join(tmpdir(),'qp-admin-test-')))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const web=join(dir,'private-web10')
  await mkdir(web)
  const {call,enter,advance}=await client(t,{env:{...env,DATA_DIR:dir}})
  const cookie=await enter()
  const row={schema:'qp.aggregate.1',scope,quality:'PASS',start:'2025-01-01',end:'2025-02-01',
    calculatedAt:'2025-02-02T00:00:00Z',checkedAt:'2025-02-02T01:00:00Z',publishedAt:'2025-02-02T02:00:00Z',
    hidden:raw}
  const files=[
    {...row,id:'master',filename:'MasterDB_'+row.checkedAt.slice(0,10).replaceAll('-','')+'.xlsx',version:'test',receivedAt:'2025-02-02T00:00:00Z',
      loadedAt:'2025-02-02T00:30:00Z',sheets:[{name:'QA',rows:10,missing:0.1,added:3,revised:1,duplicates:0,start:row.start,end:row.end,raw}]},
    {...row,id:'factor',model:'TEST',quintiles:[3,2,2,2,2],signals:11,factors:4,backtested:1,errors:0},
    {...row,id:'revision',model:'TEST',sample:8,metric:'revision',value:0.01},
    {...row,id:'wiseindex',model:'TEST',sample:10,metric:'price_return',value:0.01,periods:{'1M':0.01,'1Y':null,extra:raw}}
  ]
  const grant={scope,audience:'admin',effectiveAt:'2025-02-01T00:00:00Z',expiresAt:'2025-03-01T01:00:00Z',permissions:{internalCloud:true,aggregates:true}}
  async function approve(extra={}){
    const grants=[]
    for(const f of files){
      const data=JSON.stringify(f)
      await writeFile(join(web,f.id+'.json'),data)
      grants.push({...grant,id:f.id,sha256:createHash('sha256').update(data).digest('hex'),...extra})
    }
    await writeFile(join(web,'approvals.json'),JSON.stringify({schema:'qp.approvals.1',grants}))
  }
  const get=async()=>{
    const {body,code}=await call(research,'GET',cookie)
    assert.equal(code,200)
    assert.equal(JSON.stringify(body).includes(raw),false)
    return Object.fromEntries(body.access.map(r=>[r.id,r]))
  }
  return {web,files,get,advance,approve,call}
}

test('admin-only approved files expose only typed aggregates within the exact entitlement window',async t=>{
  const {get,advance,approve,call}=await approvedFixture(t)
  await approve()
  assert.equal((await call(research)).code,401)
  const data=await get()
  assert.equal(data.master.sheets[0].rows,10)
  assert.deepEqual(data.factor.quintiles,[3,2,2,2,2])
  assert.equal(data.revision.value,.01)
  assert.deepEqual(data.wiseindex.periods,{'1M':.01,'1Y':null})
  assert.equal(data.fnindex.license,'LOCAL_ONLY')
  advance(3600000)
  assert.deepEqual((await get()).master,{id:'master',license:'RESTRICTED',quality:'UNAVAILABLE'})
})

test('scope, role, embargo, digest, QA, duplicate sheets, invalid quintiles and symlinks fail closed',async t=>{
  const {get,approve,files,web}=await approvedFixture(t)
  for(const bad of [{scope:'LOCAL_ONLY'},{scope:'LICENSE_PENDING'},{audience:'public'},{permissions:{internalCloud:false,aggregates:true}},
    {effectiveAt:'2025-03-02T00:00:00Z'},{sha256:'invalid'}]){
    await approve(bad)
    assert.equal((await get()).revision.value,undefined)
  }
  files[0].sheets.push(files[0].sheets[0])
  files[1].signals=10
  files[2].quality='WARNING'
  await approve()
  const blocked=await get()
  for(const id of ['master','factor','revision'])assert.deepEqual(blocked[id],{id,license:'RESTRICTED',quality:'QUARANTINED'})
  files[2].quality='PASS'
  await approve()
  const file=join(web,'revision.json')
  await writeFile(file,JSON.stringify({...files[2],value:0.5}))
  assert.equal((await get()).revision.quality,'QUARANTINED')
  await rm(file)
  await symlink(join(web,'master.json'),file)
  assert.equal((await get()).revision.quality,'QUARANTINED')
})

test('Vercel limits the research relay, strips unrelated cookies and rejects old Render market replies',async t=>{
  let upstream,reqCount=0
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    reqCount++
    assert.equal(url.pathname+url.search,research)
    assert.equal(opts.headers.cookie,'port_sid=unit-test')
    return Response.json(upstream)
  })
  const req={method:'GET',headers:{},query:{view:'research'}}
  const res={headers:{},setHeader(k,v){this.headers[k]=v},status(s){this.code=s;return this},json(data){this.body=data}}
  await relay(req,res,'market')
  assert.equal(res.code,401)
  assert.equal(reqCount,0)
  req.headers.cookie='port_sid=unit-test; other=sensitive'
  await relay({...req,query:{view:'research',file:'master'}},res,'market')
  assert.equal(res.code,400)
  assert.equal(reqCount,0)
  upstream={stocks:[raw]}
  await relay(req,res,'market')
  assert.equal(res.code,503)
  assert.equal(JSON.stringify(res).includes(raw),false)
  upstream={schema:'qp.admin.1',access:[]}
  await relay(req,res,'market')
  assert.equal(res.code,200)
  assert.equal(res.headers['CDN-Cache-Control'],'no-store')
  assert.equal(res.headers.Vary,'Cookie')
})
