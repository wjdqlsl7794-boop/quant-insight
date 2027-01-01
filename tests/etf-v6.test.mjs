import test from 'node:test'
import assert from 'node:assert/strict'
import {etfCatalog,etfsFor,etfDays,etfPath,etfMetrics,etfRegimes,etfCorrelation} from '../public/etf-v6.js'
import {etfFeed,normalizeETF} from '../etf-feed.mjs'
import {styleFeed} from '../style-feed.mjs'
import relay from '../api/etf.js'

const exact=(x,y)=>assert.ok(Number.isFinite(x)&&Math.abs(x-y)<1e-9)
const product=etfCatalog[0]
const mock=(p,basDt='20261229',clpr='100',nav='101',fltRt='1')=>({
  basDt,srtnCd:p.code,itmsNm:p.name,isinCd:'KR7'+p.code+'009',clpr,nav,fltRt,
  trqu:'30',trPrc:'3000',nPptTotAmt:'202000',bssIdxClpr:'513.45'})
const from='2026-01-01',through='2026-12-29'
const normalize=rows=>normalizeETF(rows,product,from,through)
const clock=()=>Date.parse('2026-12-30T06:00:00Z')
const env={DATA_GO_KR_KEY:'test%2Bfsc',KRX_API_KEY:'test-krx'}
const page=rows=>Response.json({response:{header:{resultCode:'00'},body:{totalCount:rows.length,items:{item:rows}}}})

test('manager records have unique codes and 12 strategy classes, without low-vol / low-beta substitution',()=>{
  assert.equal(new Set(etfCatalog.map(p=>p.code)).size,14)
  assert.equal(new Set(etfCatalog.map(p=>p.style)).size,12)
  assert.deepEqual(etfsFor('value').map(p=>p.code),['227570','275290'])
  assert.deepEqual(etfsFor('lowBeta'),[])
  assert.deepEqual(etfsFor('lowBeta','제약·의약품').map(p=>p.code),['143860'])
  assert.ok(etfCatalog.every(p=>p.source.startsWith('https://')&&Date.parse(p.listed)&&p.fee>0))
})
test('FSC rejects pre-listing, future, duplicate, illegible and unrelated ETF observations',()=>{
  const row=mock(product)
  for(const changes of [{basDt:'20150922'},{basDt:'20261230'},{basDt:'20260230'},{basDt:'20261227'},
    {clpr:null},{nav:'3.4*'},{srtnCd:'111111'},{isinCd:'KR7123456000'},{itmsNm:'unknown'}]){
    assert.throws(()=>normalizeETF([{...row,...changes}],product,'2010-01-01',through))
  }
  assert.throws(()=>normalize([row,row]))
  const noNav=normalize([{...row,nav:'',bssIdxClpr:'-'}])[0]
  assert.equal(noNav.nav,null)
  assert.equal(noNav.indexClose,null)
  assert.equal(noNav.aum,202000)
})
test('daily ETF price, NAV and KOSPI differences use matching dates. Price breaks and suspended quotes stop the path',()=>{
  const block=[mock(product,'20261228','100','98'),mock(product,'20261229','110','102','10')]
  const f={rows:normalize(block.toReversed())},dates=etfDays([f])
  const price=etfPath(f,dates,product.listed)
  const nav=etfPath(f,dates,product.listed,'nav')
  exact(price[0].r,.1);exact(nav[0].r,102/98-1)
  assert.equal(etfMetrics(price,1).excess,null)
  exact(etfMetrics(price,1,new Map([[dates[0],100],[dates[1],104]])).excess,.06)
  assert.equal(etfMetrics(price,1).sharpe,null)
  assert.equal(etfMetrics(price,2),null)
  assert.deepEqual(etfPath(f,dates,dates[1]),[])
  for(const changes of [{trqu:0},{fltRt:3},{nav:''}]){
    const bad={rows:normalize([block[0],{...block[1],...changes}])}
    assert.deepEqual(etfPath(bad,dates,product.listed,'nav'),[])
  }
})
test('research-only metrics compound and restrict risk, correlation and month-end regime windows',()=>{
  const dates=Array.from({length:131},(_,i)=>new Date(Date.UTC(2026,0,i+1)).toISOString().slice(0,10)).filter(d=>new Date(d).getUTCDay()%6)
  const path=dates.slice(1).map((date,i)=>({date,baseDate:dates[i],r:i%2?-.1:.1}))
  const recent=path.slice(0,60)
  const metrics=etfMetrics(recent,60,new Map(),0)
  exact(metrics.total,.99**30-1)
  exact(metrics.sharpe,0)
  exact(metrics.mdd,.99**30/1.1-1)
  exact(etfCorrelation(path,path),1)
  assert.equal(etfCorrelation(path.slice(1),path.slice(0,-1)),null)
  assert.equal(etfMetrics(recent,59,new Map(),0).sharpe,null)
  const phases=[{month:'2026-02',regime:'Recovery'},{month:'2026-05',regime:'Expansion'}]
  const result=etfRegimes(path,dates,phases)
  exact(result.Recovery.mean,.99**10-1)
  assert.equal(result.Expansion,undefined)
  assert.deepEqual(etfRegimes(path.filter(r=>r.date!=='2026-02-03'),dates,phases),{})
})
test('unconfigured or unauthorized public feed never falls through to KRX or reflects credentials',async()=>{
  let count=0
  const fetchImpl=async()=>{count++;return new Response('test+fsc',{status:401})}
  const noKey=await etfFeed({env:{KRX_API_KEY:'test-krx'},clock,fetchImpl}).get()
  assert.equal(count,0);assert.equal(noKey.error,'SETUP')
  const x=etfFeed({clock,env,fetchImpl})
  const denied=await x.get()
  assert.equal(denied.error,'AUTH');assert.equal(denied.funds.length,0)
  assert.ok(!JSON.stringify(denied).includes('test+fsc'))
  await x.get()
  assert.equal(count,1)
})
test('FSC fixed requests share refresh, overlap incremental windows, preserve validated data and clear after access denial',async()=>{
  let time=clock(),n=0,status=200
  const feed=etfFeed({env,clock:()=>time,fetchImpl:async(url,opts)=>{
    n++
    const u=new URL(url)
    assert.equal(u.origin,'https://apis.data.go.kr')
    assert.ok(u.pathname.endsWith('getETFPriceInfo_V3'))
    assert.equal(u.searchParams.get('serviceKey'),'test+fsc')
    assert.equal(opts.redirect,'error')
    assert.equal(opts.credentials,'omit')
    const item=etfCatalog.find(x=>x.code===u.searchParams.get('srtnCd'))
    assert.ok(item)
    if(status!==200)return new Response('',{status})
    if(n>14)assert.equal(u.searchParams.get('beginBasDt'),'20261215')
    return page([mock(item)])
  }})
  const [a,b]=await Promise.all([feed.get(),feed.get()])
  assert.equal(a.funds.length,14);assert.deepEqual(a,b);assert.equal(n,14)
  time+=3600001
  assert.equal((await feed.get()).funds.length,14)
  assert.equal(n,28)
  time+=3600001;status=503
  const c=await feed.get()
  assert.equal(c.status,'STALE')
  assert.deepEqual(c.funds,a.funds)
  time+=3600001;status=403
  assert.equal((await feed.get()).funds.length,0)
})
test('ETF public proxy never sends private cookies, parameters or POST bodies',async t=>{
  let calls=0
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(String(url).split('.com')[1],'/api/etf')
    assert.equal(options.headers.cookie,'')
    assert.equal(options.body,undefined)
    calls++
    return Response.json({source:'FSC',status:'UNAVAILABLE',funds:[]})
  })
  const res={setHeader(){},status(x){this.statusCode=x;return this},json(d){this.data=d}}
  await relay({method:'POST',headers:{}},res)
  assert.equal(res.statusCode,405)
  await relay({method:'GET',headers:{cookie:'port_sid=test'},query:{code:'001570'}},res)
  assert.equal(res.statusCode,200);assert.equal(calls,1)
})
test('private KRX separates NAV and market returns and reports AUM apart from market cap',async()=>{
  const feed=styleFeed({clock,env,fetchImpl:async url=>{
    const d=new URL(url).searchParams.get('basDd')
    return Response.json({OutBlock_1:[url.includes('etf_bydd')?
      {BAS_DD:d,ISU_CD:product.code,ISU_NM:product.name,TDD_CLSPRC:d==='20261229'?'120':'100',
        NAV:d==='20261229'?'105':'100',ACC_TRDVOL:'97',INVSTASST_NETASST_TOTAMT:'10000',MKTCAP:'9000',OBJ_STKPRC_IDX:'191.2'}:
      {BAS_DD:d,IDX_NM:'코스피',CLSPRC_IDX:'100'}]})
  }})
  const {snapshot}=await feed.get()
  const k=snapshot.items.find(x=>x.kind==='etf')
  exact(k.returns['1M'],.2);exact(k.navReturns['1M'],.05)
  exact(k.premium,120/105-1)
  assert.equal(k.volume,97);assert.equal(k.aum,10000);assert.equal(k.cap,9000);assert.equal(k.indexClose,191.2)
})

test('KRX diagnostics isolate rejected ETF fields and transport failures without raw data or relaxed validation',async()=>{
  const secret='private-provider-text'
  const row={BAS_DD:'20261229',ISU_NM:secret,ISU_CD:product.code,TDD_CLSPRC:'105'}
  const records=(...items)=>Response.json({OutBlock_1:items})
  for(const [stage,reject] of [
    ['NAV',()=>records({...row,NAV:secret})],
    ['RATE',()=>records({...row,FLUC_RT:'-100.1'})],
    ['CODE',()=>records({...row,ISU_CD:secret})],
    ['UNDERLYING',()=>records({...row,IDX_IND_NM:'<'+secret+'>'})],
    ['DATE',()=>records({...row,BAS_DD:'20261228'})],
    ['DUPLICATE',()=>records(row,row)],
    ['ROWS',()=>Response.json({respMsg:secret})],
    ['HTTP_5XX',()=>new Response(secret,{status:502})],
    ['LIMIT',()=>Response.json({respCode:'429',respMsg:secret})],
    ['JSON',()=>new Response(secret)],
    ['TIMEOUT',()=>{throw new DOMException(secret,'TimeoutError')}],
    ['REQUEST',()=>{throw Object.assign(new Error(env.KRX_API_KEY),{stage:secret})}],
  ]){
    const events=[]
    const feed=styleFeed({clock,env,log:(...args)=>events.push(args),fetchImpl:async url=>{
      if(url.includes('etf_bydd'))return reject()
      return records({BAS_DD:new URL(url).searchParams.get('basDd'),IDX_NM:'코스피',CLSPRC_IDX:'100'})
    }})
    const {snapshot}=await feed.get()
    assert.deepEqual(snapshot.errors,{ETF:'UPSTREAM'})
    assert.equal(snapshot.items.some(i=>i.kind==='etf'),false)
    assert.deepEqual(events[0],['style_diagnostic','ETF',stage])
    assert.equal(events.length,2)
    assert.equal(events[1][0],'style_snapshot')
    for(const value of [secret,env.KRX_API_KEY,product.code])assert.equal(JSON.stringify(events).includes(value),false)
  }
})

test('owner ETF feed quarantines invalid underlying labels by instrument and date without silently bridging gaps',async()=>{
  const hidden='reject-this-label'
  async function run(duplicate){
    const events=[]
    const feed=styleFeed({clock,env,log:(...args)=>events.push(args),fetchImpl:async url=>{
      const d=new URL(url).searchParams.get('basDd')
      const row={BAS_DD:d,ISU_NM:product.name,ISU_CD:product.code,TDD_CLSPRC:'125',NAV:'123',IDX_IND_NM:'코스피'}
      const bad={...row,ISU_CD:'112233',IDX_IND_NM:'<'+hidden+'>'}
      const gap={...row,ISU_CD:'223344',IDX_IND_NM:d==='20261229'?'코스피':env.KRX_API_KEY}
      return Response.json({OutBlock_1:url.includes('etf_bydd')?[bad,duplicate?bad:row,gap]:[{BAS_DD:d,IDX_NM:'코스피',CLSPRC_IDX:'100'}]})
    }})
    const {snapshot}=await feed.get()
    for (const s of [hidden,env.KRX_API_KEY,'112233']) assert.equal(JSON.stringify({events,snapshot}).includes(s),false)
    return {events,snapshot}
  }
  const {events,snapshot}=await run(false)
  assert.deepEqual(snapshot.errors,{})
  const funds=snapshot.items.filter(row=>row.kind==='etf')
  assert.deepEqual(funds.map(row=>row.code),[product.code,'223344'])
  assert.equal(funds[0].returns['1M'],0)
  assert.equal(funds[1].returns['1M'],null)
  assert.equal(funds[1].navReturns['1M'],null)
  assert.deepEqual(events.filter(e=>e[0]==='style_quarantine').map(e=>e.at(-1)),[1,2,2,2,2])
  assert.deepEqual(events.at(-1),['style_etf_coverage','2026-12-29','close=2','nav=2','priceFull=1','navFull=1'])
  const dup=await run(true)
  assert.deepEqual(dup.snapshot.errors,{ETF:'UPSTREAM'})
  assert.deepEqual(dup.events[0],['style_diagnostic','ETF','DUPLICATE'])
})
