import test from 'node:test'
import assert from 'node:assert/strict'
import {app} from '../server.mjs'
import {koreaFactors,koreaSlot,createFactorJob} from '../factor-provider.mjs'

const licensed={...koreaFactors,mode:'licensed'}
const clock=()=>new Date('2026-06-07T00:00:00Z')
function blob(frequency) {
  const head=(frequency==='daily'?'date':'eom')+',factor,weight,ret,frequency'
  return new Blob([[head,...['RM','RF','RMRF','SMB','HML','RMW','CMA','MOM'].map(c=>'2026-06-05,'+c+',vw,0,'+frequency)].join('\n')])
}
test('Production has no active HTTP transport or publishing for factors',async t=>{
  assert.equal(koreaFactors.publish,false)
  assert.deepEqual(await createFactorJob({download:assert.fail}).check(),{status:'disabled'})
  const server=await app({env:{}})
  t.after(()=>server.emit('close'))
  async function get(url,method='GET'){
    const res={setHeader(){},writeHead(status){this.status=status},end(content){this.body=String(content)}}
    await server.listeners('request')[0]({url,method,headers:{}},res)
    return res
  }
  for(const path of ['factors.html','factors.css','factors.js','factor-stats.js','factor-csv.js','factor-store.js'])
    assert.equal((await get('/'+path)).status,200)
  assert.match((await get('/factors.html')).body,/connect-src 'none'/)
  assert.match((await get('/data.html')).body,/href="\/factors.html"/)
  assert.equal((await get('/api/insights?source=koreafactors')).status,400)
  for(const path of ['/api/factors','/factor-provider.mjs','/returns_daily.csv','/public/returns_monthly.csv'])
    assert.equal((await get(path)).status,404)
  assert.notEqual((await get('/factors.html','POST')).status,200)
})
test('Disabled scheduler plan rolls at 09:00 KST, retries failures, coalesces and records both frequencies',async()=>{
  assert.equal(koreaSlot(clock())-koreaSlot(new Date(+clock()-1)),86400000)
  const hits=[], committed=new Map(),logs=[]
  const repository={completed:(key,slot)=>committed.get(key)===slot,log:e=>logs.push(e),commit:(batch,slot)=>committed.set(batch.frequency,slot)}
  const job=createFactorJob({provider:licensed,repository,clock,wait:async()=>{},download:async(url,opts)=>{
    hits.push(url)
    assert.equal(opts.credentials,'omit')
    assert.equal(opts.redirect,'error')
    if(hits.length<3)throw Error('down')
    return blob(url===koreaFactors.daily?'daily':'monthly')
  }})
  const checks=await Promise.all([job.check(),job.check()])
  assert.deepEqual(checks[0],{daily:'updated',monthly:'updated'})
  assert.deepEqual(await job.check(),{daily:'current',monthly:'current'})
  assert.equal(hits.length,4)
  assert.equal(logs.length,2)
  assert.deepEqual([...committed.keys()],['daily','monthly'])
})
test('Unavailable file or invalid CSV never commits, nor displaces the last successful batch',async()=>{
  const logs=[]
  const job=createFactorJob({provider:licensed,clock,wait:async()=>{},repository:{
    completed:()=>false,log:e=>logs.push(e),commit:assert.fail
  },download:async url=>{
    if(url===koreaFactors.daily)throw Error('down')
    return new Blob(['invalid'])
  }})
  assert.deepEqual(await job.check(),{daily:'failed',monthly:'invalid'})
  assert.equal(logs.length,4)
})
