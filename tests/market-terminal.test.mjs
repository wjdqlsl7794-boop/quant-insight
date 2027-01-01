import {test} from 'node:test'
import assert from 'node:assert/strict'
import {marketSeries,makeBrief} from '../market-intelligence.mjs'
import {validateArchive,forLedger,publicationStatus} from '../archive.mjs'
import {stitchMarket} from '../pipeline.mjs'
import {assertCoverage} from '../scripts/publish.mjs'
import {initial} from '../public/initial-edition.js'

const today='2026-01-21'
const id=i=>['005930','000660'][i]||('S'+String(i).padStart(5,'0'))
const days=()=>Array.from({length:21},(_,i)=>({
  asOf:'2026-01-'+String(i+1).padStart(2,'0'),source:'AIK',
  stocks:Array.from({length:2100},(_,j)=>({
    code:id(j),market:j<800?'KOSPI':'KOSDAQ',name:'이름'+j,
    cap:2100-j,close:100000,rate:i===20&&j<5?10:0,value:i===20&&j===0?3e10:1e10
  }))
}))
const calc=snapshots=>marketSeries({snapshots,today,dates:snapshots.map(s=>s.asOf)})
const close=(x,y)=>assert.ok(Math.abs(x-y)<1e-12)
test('turnover concentration, semiconductor weight, individual and top-N contributions use distinct denominators',()=>{
  const input=days(),last=input.at(-1)
  last.stocks[0].cap*=2
  const result=calc(input),m=result.metrics
  const total=2100*2101/2
  close(m.turnoverTop10,12/2102)
  close(m.semiShare,(4200+2099)/(total+2100))
  close(m.contribution2,.1*(2100+2099)/total)
  close(m.contribution5,m.vw)
  close(m.exTop2,.1*(2098+2097+2096)/(total-4199))
  assert.equal(m.exTop5,0)
  assert.equal(result.leaders.length,4)
  close(result.leaders[0].impact,.1*2100/total)
  assert.deepEqual(result.surges,[{name:'이름0',multiple:3}])
  delete last.stocks[0].value
  last.stocks[0].code='999999'
  const missing=calc(input)
  assert.equal(missing.metrics.semiShare,null)
  assert.equal(missing.metrics.turnoverTop10,null)
})
test('display-only issuer highlights stay outside the published archive and no incomplete monthly index refresh replaces good returns',()=>{
  const x=structuredClone(initial)
  Object.assign(x.market,{leaders:[{name:'Private'}],surges:[{name:'Private'}],disclosures:[{url:'Private'}]})
  assert.ok(!JSON.stringify(forLedger(x)).includes('Private'))
  x.market.indexMonths=[{month:'2025-01',kospi:.05,kosdaq:.10,lowVol:null,momentum:null},{month:'2025-02',kospi:.02,kosdaq:-.05,lowVol:null,momentum:null}]
  const next=structuredClone(x)
  next.market.indexMonths.shift()
  assert.deepEqual(stitchMarket(x.market,next.market).indexMonths,x.market.indexMonths)
  assert.throws(()=>assertCoverage(x,next),/Incomplete monthly indices/)
  x.market.indexMonths[0].kospi=Infinity
  assert.equal(validateArchive(x,new Date(x.checkedAt)),false)
})
test('action history separates scheduled and manual evidence, drops unrelated fields, never forwards credentials and shares requests',async()=>{
  let requests=0
  const item={id:74,actor:'hidden',head_branch:'main',event:'schedule',created_at:initial.checkedAt,conclusion:'success'}
  const request=async(url,options)=>{
    requests++
    assert.equal(options.credentials,'omit')
    assert.equal(options.redirect,'error')
    assert.ok(!Object.hasOwn(options.headers,'Authorization'))
    if(url.includes('/actions/'))return Response.json({workflow_runs:[item,{...item,id:75,event:'workflow_dispatch',conclusion:'failure'},{...item,id:76,event:'pull_request'}]})
    return Response.json(initial)
  }
  const [a,b]=await Promise.all([publicationStatus(request),publicationStatus(request)])
  assert.deepEqual(a,b)
  assert.equal(requests,2)
  assert.deepEqual(a.runs.map(r=>[r.id,r.event,r.status]),[[74,'schedule','success'],[75,'workflow_dispatch','failure']])
  assert.equal(a.published.id,initial.run.id)
  assert.ok(!JSON.stringify(a).includes('hidden'))
  const offline=await publicationStatus(async()=>{throw Error('offline')})
  assert.deepEqual(offline,{runs:[],published:null})
})
test('public Korean brief uses only the verified ECOS specification, never aliases the customs model',()=>{
  const {market,macro}=structuredClone(initial)
  const now=new Date(initial.checkedAt)
  const run=()=>makeBrief({market,macro,now,slot:'morning'})
  if(macro.krProxy?.series.at(-1)?.regime)assert.match(run().domestic,/한국/)
  delete macro.krProxy
  assert.equal(run().domestic,null)
})
test('initial public market and source tables omit placeholder cells, including after filters',async t=>{
  const actions={}
  const root=()=>({innerHTML:'',addEventListener(name,callback){actions[name]=callback}})
  const elements={'#qpHome':root(),'#qpRegistry':root()}
  const props={location:{protocol:'https:',pathname:'/'},document:{querySelector:s=>elements[s],dispatchEvent:()=>{}}}
  for(const [k,v] of Object.entries(props)){
    const d=Object.getOwnPropertyDescriptor(globalThis,k)
    Object.defineProperty(globalThis,k,{value:v,configurable:true})
    t.after(()=>d?Object.defineProperty(globalThis,k,d):delete globalThis[k])
  }
  t.mock.method(globalThis,'fetch',async url=>Response.json(url.includes('runs')?{runs:[]}:initial))
  t.mock.method(globalThis,'setInterval',()=>{})
  await import('../public/intelligence.js')
  await new Promise(resolve=>setImmediate(resolve))
  for(const settings of [{weight:'ew'},{concentration:'top2'},{term:'1M'},{period:'5'},{breadth:'ad'}]){
    const [key,value]=Object.entries(settings)[0]
    actions.click({target:{closest:()=>({dataset:{switch:key,choice:value}})}})
    for(const {innerHTML:html} of Object.values(elements)){
      assert.ok(html.includes('<td>'))
      const cells=Array.from(html.matchAll(/<td>(.*?)<\/td>/g),m=>m[1].replace(/<[^>]+>/g,'').trim())
      assert.deepEqual(cells.filter(c=>!c||/^(?:-|—|–|N\/A|null|undefined|NaN|산출 대기)$/.test(c)),[])
    }
  }
})
test('52-week history reads only listed publication files and assigns counts to their internal trading dates',async()=>{
  const {publicHistory}=await import('../market-intel-feed.mjs')
  const license={id:'aiksd-public-1.2'},calls=[]
  const daily_archive={quotes_available_dates:['20260121'],today_available_dates:['20260120','20260121','20260122'],
    today_json_pattern:'https://aikstockdata.com/data/public/daily/today_{YYYYMMDD}.json'}
  const fetchImpl=async url=>{
    calls.push(url)
    if(url.endsWith('/index.json'))return Response.json({license,daily_archive})
    if(url.includes('/daily/today_'))return Response.json({license,quote_as_of:'20260121',
      highs_lows_52w:{n_high:url.includes('20260121')?15:88,n_low:10},market_breadth:{total:2700}})
    return new Response('offline',{status:503})
  }
  const result=await publicHistory({fetchImpl,now:new Date('2026-01-21T04:00:00Z'),today,snapshot:{asOf:today}})
  assert.equal(result.quotes.extremes.get(today).high52Count,15)
  assert.equal(result.quotes.extremes.size,1)
  assert.equal(calls.some(x=>x.includes('20260122')),false)
})
