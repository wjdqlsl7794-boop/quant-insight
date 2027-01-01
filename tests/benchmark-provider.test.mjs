import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readKrxRows} from '../feed.mjs'
import {buildBenchmark,benchmarkProvider} from '../benchmark-provider.mjs'

const date = '2026-12-30', epoch = Date.parse('2027-01-04T05:00:00Z')
function fixture() {
  const daily = [], master = []
  for (let i=1; i<=701; i++) {
    const code = i===701 ? '0120G0' : String(i).padStart(6,'0')
    const count = 10+i
    daily.push({BAS_DD:'20261230', ISU_CD:code, MKT_NM:'KOSPI', TDD_CLSPRC:'200', LIST_SHRS:String(count),
      MKTCAP:(count*200).toLocaleString('en-US'), ACC_TRDVOL:i===1 ? '0':'100'})
    master.push({ISU_SRT_CD:code, ISU_CD:'KR7'+code+'001', ISU_ABBRV:'종목'+i, MKT_TP_NM:'KOSPI', LIST_DD:'1990/12/01',
      SECUGRP_NM:'주권', KIND_STKCERT_TP_NM:'보통주', LIST_SHRS:String(count)})
  }
  master[20].LIST_DD = '20261230'
  master[99].KIND_STKCERT_TP_NM = '종류주권'
  master[10].SECUGRP_NM = '부동산투자회사'
  return {date,masterDate:date,daily,master,retrievedAt:new Date(epoch).toISOString()}
}

test('exact dated common stock weights, newly listed and suspended issues, explicit exclusions, stable ID', ()=>{
  const data = fixture()
  const result = buildBenchmark(data)
  assert.equal(result.source_row_count,701)
  assert.equal(result.master_row_count,701)
  assert.equal(result.universe_count,699)
  assert.equal(result.weight_sum,100)
  assert.equal(result.total_market_cap_krw,result.rows.reduce((s,r)=>s+r.market_cap_krw,0))
  assert.ok(result.rows.some(r=>r.code==='0120G0'))
  assert.ok(result.rows.some(r=>r.code==='000001' && r.market_cap_krw===2200))
  assert.ok(result.rows.some(r=>r.code==='000021'))
  assert.deepEqual(result.excluded,[{code:'000011',reason:'NON_EQUITY_GROUP'},{code:'000100',reason:'NON_COMMON_CLASS'}])
  assert.ok(Math.abs(result.rows.reduce((s,r)=>s+r.weight_pct,0)-100) < 1e-8)
  assert.equal(buildBenchmark({...data,daily:data.daily.reverse(),master:data.master.reverse()}).snapshot_id,result.snapshot_id)
  data.daily[0].TDD_CLSPRC = 400
  data.daily[0].MKTCAP = 400*Number(data.daily[0].LIST_SHRS)
  assert.notEqual(buildBenchmark(data).snapshot_id,result.snapshot_id)
})

for (const [name,modify,reason] of [
  ['empty master',f=>{f.master=[]},'SOURCE_DATE_UNAVAILABLE'],
  ['truncated source',f=>{f.daily.length=f.master.length=100},'INCOMPLETE_SOURCE_COVERAGE'],
  ['missing master code',f=>{f.master.pop()},'UNIVERSE_MISMATCH'],
  ['extra master and missing matching code',f=>{f.master[42].ISU_SRT_CD='900000'},'UNIVERSE_MISMATCH'],
  ['duplicate',f=>{f.daily[42].ISU_CD=f.daily[21].ISU_CD},'DUPLICATE_STOCK_CODE'],
  ['numeric code',f=>{f.daily[1].ISU_CD=2},'INVALID_STOCK_CODE'],
  ['date contaminated',f=>{f.daily[23].BAS_DD='20261229'},'SOURCE_DATE_MISMATCH'],
  ['master dated request different',f=>{f.masterDate='2026-12-31'},'SOURCE_DATE_MISMATCH'],
  ['master response date conflicting',f=>{f.master[0].BAS_DD='20261231'},'SOURCE_DATE_MISMATCH'],
  ['incorrect market',f=>{f.master[1].MKT_TP_NM='KOSDAQ'},'SOURCE_MARKET_MISMATCH'],
  ['future listing',f=>{f.master[1].LIST_DD='2027/01/01'},'INVALID_LISTING_DATE'],
  ['impossible listing',f=>{f.master[1].LIST_DD='20260230'},'INVALID_LISTING_DATE'],
  ['unknown class',f=>{f.master[1].KIND_STKCERT_TP_NM='unknown'},'UNCLASSIFIED_SECURITY'],
  ['unknown group',f=>{f.master[1].SECUGRP_NM='unknown'},'UNCLASSIFIED_SECURITY'],
  ['share conflict',f=>{f.master[1].LIST_SHRS='11'},'SHARE_COUNT_CONFLICT'],
  ['suspended without close',f=>{f.daily[0].TDD_CLSPRC='0'},'INVALID_REGULAR_CLOSE'],
  ['million won or unit mismatch',f=>{f.daily[1].MKTCAP=1},'CAP_UNIT_OR_VALUE_CONFLICT'],
  ['overlong name',f=>{f.master[1].ISU_ABBRV='A'.repeat(161)},'INVALID_ISSUE_NAME'],
  ['missing cap',f=>{delete f.daily[1].MKTCAP},'INVALID_MARKET_CAP'],
  ['out of safe numeric range',f=>{f.daily[1].MKTCAP='123456789123456789'},'INVALID_MARKET_CAP'],
]) {
  test('rejects '+name,()=>{
    const f = fixture()
    modify(f)
    assert.throws(()=>buildBenchmark(f),e=>e.benchmarkReason===reason)
  })
}

const token = 'q'.repeat(40), auth = 'Bearer '+token
function harness({env={},clock=()=>epoch,fetchRows,fetchControl,readCachedMarket=()=>({snapshot:{asOf:date}})}={}) {
  const f = fixture(), calls=[]
  const provider = benchmarkProvider({env:{KRX_API_KEY:'example-krx-key', DATA_GO_KR_KEY:'test-control-key', BENCHMARK_SERVICE_TOKEN:token,
    KRX_BENCHMARK_LICENSE_SCOPE:'OWNER_SNAPSHOT_TRANSFER_STORAGE_DISPLAY',...env},clock,readCachedMarket,
    fetchControl: async (fetch,key,day,markets,complete,options)=>{
      const items = fetchControl ? await fetchControl(fetch,key,day,markets,complete,options) : f.daily.map(r=>({code:r.ISU_CD}))
      complete({source:'FSC_TOTAL_COUNT',day,total:items.length,kospi:items.length,pages:1})
      return items.map(r=>({...r,market:'KOSPI'}))
    },
    fetchRows: fetchRows ?? (async(_,key,day,ep)=>{
      assert.equal(key,'example-krx-key')
      calls.push({day,ep})
      return ep==='stk_bydd_trd' ? f.daily : f.master
    })})
  return {f,calls,call:(route='snapshot',query='date='+date,credential=auth,method='GET')=>
    provider(method,'/api/benchmark/'+route,new URLSearchParams(query),credential)}
}

test('requires dedicated token and explicit use scope before any archive or source access',async()=>{
  const h=harness()
  assert.equal((await h.call('snapshot','date='+date,'')).status,401)
  assert.equal((await h.call('history','','Bearer PORT_PASSWORD')).status,401)
  assert.equal((await h.call('snapshot','date='+date,auth,'POST')).status,405)
  for(const env of [{BENCHMARK_SERVICE_TOKEN:''},{PORT_PASSWORD:token},{KRX_API_KEY:token}]) {
    const other=harness({env})
    assert.equal((await other.call()).body.reason,'BENCHMARK_AUTH_NOT_CONFIGURED')
    assert.equal(other.calls.length,0)
  }
  const scope=harness({env:{KRX_BENCHMARK_LICENSE_SCOPE:'OWNER_DERIVED_WEIGHTS'}})
  assert.equal((await scope.call()).status,403)
  assert.equal((await scope.call()).body.reason,'LICENSE_SCOPE_UNVERIFIED')
  assert.equal(scope.calls.length,0)
  assert.equal(h.calls.length,0)
  assert.equal(await h.call('health',''),null)
})

test('no earlier-day fallback, early live session, future, alias, duplicate, malformed date or arbitrary URL',async()=>{
  const h=harness({clock:()=>Date.parse('2026-12-30T06:59:59Z')})
  assert.equal((await h.call()).body.reason,'SESSION_NOT_CLOSED')
  assert.equal((await h.call('snapshot','date=2026-12-31')).body.reason,'SESSION_NOT_CLOSED')
  for(const query of ['', 'date=2026-02-29','date='+date+'&date='+date,'url=https://example.com','date=20261230'])
    assert.equal((await h.call('snapshot',query)).status,400)
  assert.equal(h.calls.length,0)
  assert.equal((await h.call('latest','date='+date)).status,400)
  const next=harness({readCachedMarket:()=>({snapshot:null})})
  assert.equal((await next.call('latest','')).body.reason,'LATEST_DATE_UNAVAILABLE')
  assert.equal((await next.call('snapshot','date=2026-12-29')).body.reason,'SOURCE_DATE_MISMATCH')
})

test('collapses concurrent dated reads, validates private summary, readback and process-scoped history',async()=>{
  const h=harness()
  const [a,b]=await Promise.all([h.call(),h.call('constituents')])
  assert.equal(a.status,200)
  assert.equal(a.body.snapshot_id,b.body.snapshot_id)
  assert.deepEqual(h.calls,[{day:'20261230',ep:'stk_bydd_trd'},{day:'20261230',ep:'stk_isu_base_info'}])
  const summary=(await h.call('validation')).body
  assert.equal(summary.rows,undefined)
  assert.equal(summary.excluded_count,2)
  assert.equal((await h.call('latest','')).body.snapshot_id,a.body.snapshot_id)
  const history=(await h.call('history','')).body
  assert.equal(history.scope,'PROCESS_CACHE')
  assert.equal(history.runs.length,1)
  assert.equal(history.runs[0].snapshot_id,a.body.snapshot_id)
  assert.equal(h.calls.length,2)
})

test('denied or delayed source is reported without key or raw response; short retry window',async()=>{
  let now=epoch,requests=0
  const h=harness({clock:()=>now, fetchRows:async()=>{
    requests++
    throw Object.assign(new Error('secret-reflected-response'),{code:'AUTH'})
  }})
  const failed=await h.call()
  assert.equal(failed.body.reason,'KRX_API_AUTH')
  assert.doesNotMatch(JSON.stringify(failed),/secret-reflected-response/)
  await h.call()
  assert.equal(requests,2)
  now+=60_001
  await h.call()
  assert.equal(requests,4)
})

test('refreshed same-day price conflicts are not silently overwritten',async()=>{
  let now=epoch
  const h=harness({clock:()=>now})
  assert.equal((await h.call()).status,200)
  h.f.daily[0].TDD_CLSPRC=250
  h.f.daily[0].MKTCAP=250*Number(h.f.daily[0].LIST_SHRS)
  now+=600_001
  assert.equal((await h.call()).body.reason,'SOURCE_REVISION_DETECTED')
})

test('same-day existing KRX market cache can independently reject a differing universe',async()=>{
  const h=harness({readCachedMarket:()=>({snapshot:{asOf:date,source:'KRX',stocks:[{market:'KOSPI',code:'000001'}]}})})
  assert.equal((await h.call()).body.reason,'CACHED_MARKET_COVERAGE_CONFLICT')
})

test('exact-day private collector rejects changed or paginated KRX response envelopes',async()=>{
  const feed=body=>async(url,options)=>{
    const u=new URL(url)
    assert.equal(u.origin,'https://data-dbg.krx.co.kr')
    assert.deepEqual([...u.searchParams],[['basDd','20261230']])
    assert.equal(options.redirect,'error')
    return new Response(JSON.stringify(body))
  }
  for (const data of [{OutBlock_1:[],nextCursor:'page2'}, {OutBlock_1:[],respCode:'429'}])
    await assert.rejects(readKrxRows(feed(data),'demo','20261230','stk_isu_base_info',{fullTable:true}),e=>e.code==='SCHEMA')
  assert.deepEqual(await readKrxRows(feed({OutBlock_1:[]}),'demo','20261230','stk_isu_base_info',{fullTable:true}),[])
})

test('trading closure and publication business day can differ; verify actual FSC delivery before accepting',async()=>{
  for (const t of ['2026-12-30T22:00:00+09:00','2026-12-31T07:59:59+09:00','2026-12-31T12:59:59+09:00']){
    const h=harness({clock:()=>Date.parse(t)})
    assert.equal((await h.call()).status,409)
    assert.equal(h.calls.length,0)
  }
  const at=()=>Date.parse('2026-12-31T13:00:00+09:00')
  assert.equal((await harness({clock:at}).call()).status,200)
  assert.equal((await harness({clock:at,fetchControl:async()=>[]}).call()).body.reason,'UNIVERSE_CONTROL_EMPTY')
})

test('regular T+1 without later price date uses FSC publication at 13:00 including date and total-count control',async()=>{
  const d='2026-12-29', f=fixture()
  const dated=async(_,k,day,ep)=>ep==='stk_bydd_trd'?f.daily.map(r=>({...r,BAS_DD:day})):f.master.map(r=>({...r,LIST_DD:'20100101'}))
  const opts={fetchRows:dated,readCachedMarket:()=>({snapshot:null})}
  for(const time of ['07:59:59','12:59:59']){
    const early=harness({...opts,clock:()=>Date.parse('2026-12-30T'+time+'+09:00')})
    assert.equal((await early.call('snapshot','date='+d)).status,409)
    assert.equal(early.calls.length,0)
  }
  const now=()=>Date.parse('2026-12-30T13:00:00+09:00')
  assert.equal((await harness({...opts,clock:now}).call('snapshot','date='+d)).status,200)
  const get=()=>({snapshot:{source:'FSC',asOf:d,fetchedAt:'2026-12-30T12:00:00+09:00',
    populationControl:{source:'FSC_TOTAL_COUNT',day:'20261229',total:2000,kospi:f.daily.length},
    stocks:f.daily.map(r=>({code:r.ISU_CD,market:'KOSPI'}))}})
  const stale=harness({...opts,clock:now,env:{DATA_GO_KR_KEY:''},readCachedMarket:get})
  assert.equal((await stale.call('snapshot','date='+d)).body.reason,'UNIVERSE_CONTROL_NOT_CONFIGURED')
})

test('after 08:00 an actually observed later session can establish the earlier KRX publication boundary',async()=>{
  const f=fixture(),now=()=>Date.parse('2026-12-30T10:00:00+09:00')
  const h=harness({clock:now,readCachedMarket:()=>({snapshot:{asOf:'2026-12-30',fetchedAt:new Date(now()).toISOString(),
    source:'KRX',stocks:f.daily.map(r=>({market:'KOSPI',code:r.ISU_CD,volume:300,close:100}))}}),
    fetchRows:async(_,k,day,ep)=>ep==='stk_bydd_trd'?f.daily.map(r=>({...r,BAS_DD:day})):f.master.map(r=>({...r,LIST_DD:'20100101'}))})
  assert.equal((await h.call('snapshot','date=2026-12-29')).status,200)
})

test('weekends are outside the earliest possible following-business-day release',async()=>{
  const friday='2026-12-18'
  for(const time of ['2026-12-19T14:00:00','2026-12-20T20:00:00','2026-12-21T07:59:59']){
    const h=harness({clock:()=>Date.parse(time+'+09:00')})
    assert.equal((await h.call('snapshot','date='+friday)).status,409)
    assert.equal(h.calls.length,0)
  }
})

test('matching partial large KRX tables need the external dated totalCount control and exact code set',async()=>{
  const population=fixture().daily.map(r=>({code:r.ISU_CD}))
  for (const input of [[...population,{code:'900000'}],[...population.slice(1),{code:'900000'}],[...population.slice(1),population[1]]]) {
    const h=harness({fetchControl:async()=>input})
    assert.equal((await h.call()).body.reason,'UNIVERSE_CONTROL_MISMATCH')
  }
  assert.equal((await harness({env:{DATA_GO_KR_KEY:''}}).call()).body.reason,'UNIVERSE_CONTROL_NOT_CONFIGURED')
  assert.equal((await harness({fetchControl:async()=>{throw Object.assign(new Error(),{code:'AUTH'})}}).call()).body.reason,'UNIVERSE_CONTROL_SOURCE_AUTH')
  assert.equal((await harness({fetchControl:async()=>[]}).call()).body.reason,'UNIVERSE_CONTROL_EMPTY')
  assert.equal((await harness({fetchControl:async()=>{throw Error('protected upstream failure')}}).call()).body.reason,'UNIVERSE_CONTROL_UNAVAILABLE')
})

test('reuses an existing same-date completed FSC population in QuantPort with no extra key or request',async()=>{
  const f=fixture()
  const h=harness({env:{DATA_GO_KR_KEY:''}, fetchControl:async()=>{throw Error('unexpected')},
    readCachedMarket:()=>({snapshot:{source:'FSC',asOf:date,fetchedAt:new Date(epoch).toISOString(),
      populationControl:{source:'FSC_TOTAL_COUNT',day:'20261230',total:2800,kospi:f.daily.length},
      stocks:f.daily.map(r=>({code:r.ISU_CD,market:'KOSPI'}))}})})
  assert.equal((await h.call()).status,200)
})

test('dated HEAD authenticates the service and use scope without touching the collector or market cache', async()=>{
  for(const [config,bearer,expected] of [[{},'',401],[{},'Bearer wrong',401],
    [{KRX_BENCHMARK_LICENSE_SCOPE:''},auth,403],[{BENCHMARK_SERVICE_TOKEN:''},auth,503],[{},auth,204]]){
    const h=harness({env:config,readCachedMarket:()=>{throw Error('unexpected cache read')}})
    const result=await h.call('snapshot','date='+date,bearer,'HEAD')
    assert.equal(result.status,expected)
    if (expected===204) assert.equal(result.body,null)
    assert.equal(h.calls.length,0)
  }
  const h=harness()
  assert.equal((await h.call('snapshot','date=2026-02-30',auth,'HEAD')).status,400)
  assert.equal((await h.call('snapshot','',auth,'HEAD')).status,400)
  assert.equal((await h.call('history','',auth,'HEAD')).status,405)
})

function diagnostic({change,env={},clock=()=>epoch,readComparisonMarket}={}) {
  let hits=0
  const runner=benchmarkProvider({env:{BENCHMARK_SERVICE_TOKEN:token,DATA_GO_KR_KEY:'public-product-key',...env},clock,readComparisonMarket,
    readCachedMarket:()=>{throw Error('unexpected KRX cache read')}, fetchRows:()=>{throw Error('unexpected KRX request')},
    fetchImpl:async(raw,options)=>{
      const u=new URL(raw),page=Number(u.searchParams.get('pageNo')),day=u.searchParams.get('basDt')
      assert.equal(u.origin,'https://apis.data.go.kr')
      assert.equal(u.searchParams.get('serviceKey'),'public-product-key')
      assert.equal(options.headers.AUTH_KEY,undefined)
      assert.ok(options.signal)
      hits++
      const start=page===1?1:1001,end=page===1?1000:1002
      const items=Array.from({length:end-start+1},(_,i)=>({basDt:day,srtnCd:String(start+i).padStart(6,'0'),
        mrktCtg:start+i<=701?'KOSPI':'KOSDAQ'}))
      const payload={response:{header:{resultCode:'00'},body:{pageNo:page,totalCount:'1002',items:{item:items}}}}
      change?.(payload,page)
      return Response.json(payload)
    }})
  return {hits:()=>hits, call:(credential=auth,day=date)=>runner('GET','/api/benchmark/control',new URLSearchParams({date:day}),credential)}
}
test('FSC-only bearer diagnostic verifies all pages and returns dated aggregate counts without KRX scope or cache',async()=>{
  const h=diagnostic()
  assert.equal((await h.call('')).status,401)
  assert.equal(h.hits(),0)
  const [a,b]=await Promise.all([h.call(),h.call()])
  assert.equal(a.status,200)
  assert.deepEqual(a,b)
  assert.deepEqual(a.body,{schema_version:2,diagnostic_type:'FSC_KOSPI_POPULATION',validation_status:'COMPLETE_DATED_POPULATION',
    source:'FSC',source_product:'getStockPriceInfo_V3',market:'KOSPI',requested_date:date,trading_date:date,
    observed_at:new Date(epoch).toISOString(),kospi_code_count:701,source_total_count:1002,pages_read:2,
    receipt:{http_status:200,result_code:'00',result_message:null,received_rows:1002,kospi_rows_with_close_shares_cap:0}})
  assert.equal((await h.call()).status,200)
  assert.equal(h.hits(),2)
  assert.equal((await h.call(auth,'2026-02-29')).status,400)
  const early=diagnostic({clock:()=>Date.parse('2026-12-31T11:00:00+09:00')})
  assert.equal((await early.call()).body.reason,'FSC_PUBLICATION_PENDING')
  assert.equal(early.hits(),0)
})
test('FSC-only control rejects duplicate codes across markets/pages, unknown market, wrong date and inconsistent totals',async()=>{
  for (const change of [(p,n)=>{if (n===2)p.response.body.items.item[0].srtnCd='000001'},
    (p,n)=>{if(n===1)p.response.body.items.item[0].basDt='20261229'},
    (p,n)=>{if(n===2)p.response.body.items.item[0].mrktCtg='UNKNOWN'},
    (p,n)=>{if(n===2)p.response.body.totalCount='1001'},
    (p,n)=>{if(n===2)p.response.body.pageNo=1}]){
    const h=diagnostic({change})
    const result=await h.call()
    assert.equal(result.status,503)
    assert.equal(result.body.reason,'UNIVERSE_CONTROL_INVALID')
    const previous=h.hits()
    await h.call()
    assert.equal(h.hits(),previous)
  }
})

test('optional market code comparison is dated, reports both differences and duplicates, and exports only counts',async()=>{
  const stocks=[{code:'000001',market:'KOSPI'},{code:'000001',market:'KOSPI'},{code:'123456',market:'KOSPI'}]
  const source=asOf=>()=>({source:'KRX',asOf,stocks})
  const yes=await diagnostic({readComparisonMarket:source(date)}).call()
  assert.deepEqual(yes.body.market_code_comparison,{krx_market_count:2,krx_duplicates:1,krx_only:1,fsc_only:700})
  assert.equal(JSON.stringify(yes.body).includes('123456'),false)
  const old=await diagnostic({readComparisonMarket:source('2026-12-24')}).call()
  assert.equal(old.body.market_code_comparison,undefined)
})

test('portal authentication errors stay distinct and reflected messages are withheld',async()=>{
  const h=diagnostic({change:doc=>{doc.response.header={resultCode:'30',resultMsg:'private response contents'}}})
  const result=await h.call()
  assert.equal(result.body.reason,'UNIVERSE_CONTROL_SOURCE_AUTH')
  assert.deepEqual(result.body.receipt,{http_status:200,result_code:'30',result_message:null})
})

test('empty total before expected release is a dated receipt and remains distinct from missing markets or credentials',async()=>{
  const at=Date.parse('2027-01-02T08:15:00+09:00')
  const rows=[]
  const runner=benchmarkProvider({env:{BENCHMARK_SERVICE_TOKEN:token,FINANCE_API_KEY:'example'},
    clock:()=>at,readCachedMarket:()=>({}),fetchImpl:async()=>Response.json({
      response:{header:{resultCode:'00',resultMsg:'NORMAL SERVICE.'},body:{totalCount:rows.length,pageNo:1,items:{item:rows}}}})})
  const run=(route='control',day=date,credential=auth)=>runner('GET','/api/benchmark/'+route,new URLSearchParams({date:day}),credential)
  assert.equal((await run('availability',date,'')).status,401)
  const empty=await run()
  assert.equal(empty.status,409)
  assert.equal(empty.body.reason,'WAITING_FOR_PROVIDER_PUBLICATION')
  assert.equal(empty.body.expected_fsc_release,'2027-01-04T13:00:00+09:00')
  assert.deepEqual(empty.body.availability,{requested_date:date,response_date:null,total:0,received:0,unique:0,pages:1,markets:{KOSPI:0,KOSDAQ:0,KONEX:0}})
  assert.equal((await run('availability')).body.krx,null)
  rows.push({basDt:'20261229',srtnCd:'123456',mrktCtg:'KOSDAQ'})
  const partial=await run('availability','2026-12-29')
  assert.equal(partial.body.fsc_status,'UNIVERSE_CONTROL_KOSPI_EMPTY')
  assert.equal(partial.body.fsc.total,1)
})
test('explicit KRX date diagnostics never return raw issues and cannot enable a licensed snapshot',async()=>{
  const h=harness({env:{KRX_BENCHMARK_LICENSE_SCOPE:''}})
  assert.equal((await h.call('availability','date='+date+'&krx=1','')).status,401)
  const r=await h.call('availability','date='+date+'&krx=1')
  assert.equal(r.body.krx.kospi.rows,701)
  assert.deepEqual(r.body.krx.kospi.response_dates,['20261230'])
  assert.equal(r.body.krx.master.source_class_counts.reit,1)
  assert.equal(r.body.krx.master.source_class_counts.preferred_other_class,1)
  assert.equal(r.body.krx.master.source_class_counts.ordinary,699)
  assert.equal(r.body.krx.code_comparison.daily_only,0)
  const serialized=JSON.stringify(r.body)
  assert.ok(!serialized.includes('0120G0')&&!serialized.includes('MKTCAP')&&!serialized.includes('종목1'))
  assert.equal((await h.call()).status,403)
})
