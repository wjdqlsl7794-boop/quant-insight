import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {fileURLToPath} from 'node:url'
import {app} from '../server.mjs'
import {serviceEnvironments} from '../service-environment.mjs'

const token = 'fixture-benchmark-service-token-00001'
const restricted = 'fixture-population-credential'
const customs = 'fixture-separate-customs-key'
const date = '2020-01-02'
const controlPath = '/api/benchmark/control?date='+date

function fscFixture(day) {
  const rows=Array.from({length:701},(_,i)=>({basDt:day,srtnCd:String(i+1).padStart(6,'0'),mrktCtg:'KOSPI'}))
  return {response:{header:{resultCode:'00'},body:{pageNo:1,totalCount:rows.length,items:{item:rows}}}}
}

test('injected and legacy configurations retain their own bindings; the restricted secret never enters general providers',async t=>{
  const raw={BENCHMARK_FSC_CONTROL_ONLY:'1',DATA_GO_KR_KEY:restricted,CUSTOMS_API_KEY:customs,
    BENCHMARK_SERVICE_TOKEN:token,RENDER:'true'}
  const {general,benchmark}=serviceEnvironments(raw)
  assert.equal(general.DATA_GO_KR_KEY,undefined)
  assert.equal(general.BENCHMARK_FSC_CONTROL_KEY,undefined)
  assert.equal(general.CUSTOMS_API_KEY,customs)
  assert.equal(benchmark.BENCHMARK_FSC_CONTROL_KEY,restricted)
  assert.equal(raw.DATA_GO_KR_KEY,restricted)
  const legacy={DATA_GO_KR_KEY:restricted,CUSTOMS_API_KEY:customs}
  assert.strictEqual(serviceEnvironments(legacy).general,legacy)
  assert.strictEqual(serviceEnvironments(legacy).benchmark,legacy)
  const realFetch=globalThis.fetch, urls=[]
  t.mock.method(globalThis,'fetch',async url=>{
    const u=new URL(url)
    urls.push(u.pathname)
    assert.equal(u.searchParams.get('serviceKey'),restricted)
    assert.ok(u.pathname.endsWith('/getStockPriceInfo_V3'))
    return Response.json(fscFixture(u.searchParams.get('basDt')))
  })
  const server=await app({env:raw})
  await new Promise(done=>server.listen(0,'127.0.0.1',done))
  t.after(()=>new Promise(done=>server.close(done)))
  const get=(path,headers={})=>realFetch('http://127.0.0.1:'+server.address().port+path,{headers})
  assert.equal((await (await get('/api/refresh')).json()).error,'SETUP')
  assert.equal((await (await get('/api/etf')).json()).error,'SETUP')
  assert.equal((await get(controlPath)).status,401)
  assert.equal(urls.length,0)
  const response=await get(controlPath,{Authorization:'Bearer '+token})
  assert.equal(response.status,200)
  assert.equal((await response.json()).kospi_code_count,701)
  assert.equal(urls.length,1)
})

// Run the actual Render startup command with synthetic secrets and offline upstream
// responses. IPC reports booleans/counts only; no credential is printed.
test('node server.mjs removes the generic process alias before collection and keeps its benchmark control usable', {timeout:12000},async t=>{
  const preload=`
    import {Server} from 'node:http'
    const original=Server.prototype.listen
    let restrictedCalls=0,otherRestrictedCalls=0
    const fixture=${fscFixture.toString()}
    globalThis.fetch=async input=>{
      const url=new URL(input)
      if(url.searchParams.get('serviceKey')===${JSON.stringify(restricted)}){
        if(url.pathname.endsWith('/getStockPriceInfo_V3'))restrictedCalls++
        else otherRestrictedCalls++
        return Response.json(fixture(url.searchParams.get('basDt')))
      }
      return new Response('',{status:503})
    }
    Server.prototype.listen=function(...args){
      this.once('listening',()=>process.send({port:this.address().port,rawAliasPresent:!!(process.env.DATA_GO_KR_KEY||process.env.FINANCE_API_KEY),
        customsPreserved:process.env.CUSTOMS_API_KEY===${JSON.stringify(customs)}}))
      return original.apply(this,args)
    }
    process.on('message',()=>process.send({restrictedCalls,otherRestrictedCalls}))
  `
  const serverPath=fileURLToPath(new URL('../server.mjs',import.meta.url))
  const child=spawn(process.execPath,['--import','data:text/javascript;base64,'+Buffer.from(preload).toString('base64'),serverPath],
    {env:{PORT:'0',RENDER:'true',BENCHMARK_FSC_CONTROL_ONLY:'1',FINANCE_API_KEY:restricted,DATA_GO_KR_KEY:'unused-legacy-key',
      BENCHMARK_SERVICE_TOKEN:token,CUSTOMS_API_KEY:customs},stdio:['ignore','ignore','ignore','ipc']})
  t.after(()=>child.kill())
  const [ready]=await once(child,'message')
  assert.equal(ready.rawAliasPresent,false)
  assert.equal(ready.customsPreserved,true)
  const get=(path,headers={})=>fetch('http://127.0.0.1:'+ready.port+path,{headers})
  assert.equal((await (await get('/api/refresh')).json()).error,'SETUP')
  assert.equal((await (await get('/api/etf')).json()).error,'SETUP')
  const before=once(child,'message')
  child.send('inspect')
  assert.deepEqual((await before)[0],{restrictedCalls:0,otherRestrictedCalls:0})
  const result=await get(controlPath,{Authorization:'Bearer '+token})
  assert.equal(result.status,200)
  assert.equal((await result.json()).source_total_count,701)
  const after=once(child,'message')
  child.send('inspect')
  assert.deepEqual((await after)[0],{restrictedCalls:1,otherRestrictedCalls:0})
})

test('configured Finance alias precedes the legacy key, whitespace falls back, missing aliases stay unavailable',async()=>{
  for(const [finance,legacy,expected] of [[' new ','old','new'],['  ',' old ','old'],['new',undefined,'new'],[undefined,'old','old'],['','',undefined]]){
    const {benchmark,general}=serviceEnvironments({BENCHMARK_FSC_CONTROL_ONLY:'1',FINANCE_API_KEY:finance,DATA_GO_KR_KEY:legacy})
    assert.equal(benchmark.BENCHMARK_FSC_CONTROL_KEY,expected)
    assert.equal(general.FINANCE_API_KEY,undefined)
    assert.equal(general.DATA_GO_KR_KEY,undefined)
  }
})
