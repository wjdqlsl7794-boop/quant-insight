import assert from 'node:assert/strict'
import {test} from 'node:test'
import {benchmarkProvider} from '../benchmark-provider.mjs'
import {serviceEnvironments} from '../service-environment.mjs'

const token = 'example-internal-benchmark-token-for-tests'
const fscKey = 'test-finance-credential'
const date = '2026-12-29'
const route = '/api/benchmark/fsc-kospi-all'
const januarySecond = Date.parse('2027-01-02T12:00:00+09:00')
function data() {
  return Array.from({length:2104},(_,i)=>({
    basDt:'20261229',srtnCd:String(i+1).padStart(6,'0'),
    itmsNm:i===0?'우선주 사례':i===1?'리츠 사례':i===2?'예탁증권 사례':'종목'+i,
    mrktCtg:i<701?'KOSPI':i<2102?'KOSDAQ':'KONEX',
    clpr:'1000',lstgStCnt:'99999999999999',mrktTotAmt:'99999999999999000',
  }))
}
function scenario({rows=data(),alter,env={},now=januarySecond,status=200}={}) {
  const calls = []
  const settings = serviceEnvironments({BENCHMARK_SERVICE_TOKEN:token,FINANCE_API_KEY:fscKey,BENCHMARK_FSC_CONTROL_ONLY:'1',...env})
  let currentTime = now
  const guard = () => {throw new Error('Unexpected KRX or cache access')}
  const provider = benchmarkProvider({env:settings.benchmark,clock:()=>currentTime,fetchRows:guard,
    readCachedMarket:guard,readComparisonMarket:guard,fetchImpl:async (address,options)=>{
      const url = new URL(address)
      assert.equal(url.origin,'https://apis.data.go.kr')
      assert.equal(url.pathname,'/1160100/GetStockSecuritiesInfoService_V3/getStockPriceInfo_V3')
      assert.equal(url.searchParams.get('serviceKey'),fscKey)
      assert.equal(url.searchParams.get('numOfRows'),'1000')
      assert.equal(options.redirect,'error')
      assert.equal(options.headers.AUTH_KEY,undefined)
      const page = Number(url.searchParams.get('pageNo'))
      calls.push({page,day:url.searchParams.get('basDt')})
      const body = {pageNo:page,numOfRows:1000,totalCount:rows.length,items:{item:rows.slice((page-1)*1000,page*1000)}}
      const response = {header:{resultCode:'00',resultMsg:'NORMAL SERVICE'},body}
      alter?.(response,page)
      return new Response(JSON.stringify({response}),{status})
    }})
  return {calls,setTime:t=>{currentTime=t},call:(day=date,auth='Bearer '+token,method='GET',query=new URLSearchParams({date:day}))=>provider(method,route,query,auth)}
}
test('FSC only: all KOSPI types retained, non-KOSPI projected to identifiers, authoritative dates and exact KRW',async()=>{
  const s = scenario()
  const [r, concurrent] = await Promise.all([s.call(),s.call()])
  assert.deepEqual(concurrent,r)
  assert.deepEqual(await s.call(),r)
  assert.deepEqual(s.calls,[1,2,3].map(page=>({page,day:'20261229'})))
  assert.equal(r.status,200)
  assert.equal(r.body.benchmark_id,'FSC_KOSPI_ALL_LISTED_MARKET_CAP_V1')
  assert.equal(r.body.methodology,r.body.benchmark_id)
  assert.equal(r.body.trading_date,date)
  assert.equal(r.body.currency,'KRW')
  assert.equal(r.body.license,'KOGL_TYPE_1')
  assert.equal(r.body.receipt.received_rows,2104)
  assert.deepEqual(r.body.receipt.markets,{KOSPI:701,KOSDAQ:1401,KONEX:2})
  assert.equal(r.body.rows.length,701)
  assert.deepEqual(r.body.rows.slice(0,3).map(r=>r.name),['우선주 사례','리츠 사례','예탁증권 사례'])
  assert.equal(r.body.total_market_cap_krw,String(99999999999999000n*701n))
  assert.deepEqual(r.body.other_markets[0],{code:'000702',market:'KOSDAQ'})
  assert.deepEqual(r.body.other_markets.at(-1),{code:'002104',market:'KONEX'})
  assert.equal(JSON.stringify(r.body).includes(fscKey),false)
})
test('FSC endpoint validates method, token, date and query before contacting any provider',async()=>{
  const s = scenario()
  for(const [args,status] of [
    [[date,'bad'],401],[[date,'Bearer '+token,'HEAD'],405],[[date,'Bearer '+token,'POST'],405],
    [['2026-11-31'],400],[['2027-01-02'],409],[[date,'Bearer '+token,'GET',new URLSearchParams('date=2026-12-29&krx=1')],400],
  ]) assert.equal((await s.call(...args)).status,status)
  assert.equal(s.calls.length,0)
})
for(const [name,alter,reason] of [
  ['prior-day record',r=>r.body.items.item[0].basDt='20261228','FSC_RESPONSE_INVALID'],
  ['changed total',(r,p)=>{if(p===2)r.body.totalCount++},'FSC_RESPONSE_INVALID'],
  ['short intermediate page',(r,p)=>{if(p===2)r.body.items.item.pop()},'FSC_RESPONSE_INVALID'],
  ['wrong page number',(r,p)=>{if(p===2)r.body.pageNo=1},'FSC_RESPONSE_INVALID'],
  ['duplicate across markets/pages',(r,p)=>{if(p===2)r.body.items.item[0].srtnCd='000001'},'FSC_RESPONSE_INVALID'],
  ['unknown market',r=>r.body.items.item[0].mrktCtg='OTHER','FSC_RESPONSE_INVALID'],
  ['sentinel code',r=>r.body.items.item[0].srtnCd='000000','FSC_RESPONSE_INVALID'],
  ['unsafe numeric cap',r=>r.body.items.item[0].mrktTotAmt=Number.MAX_SAFE_INTEGER+1,'INVALID_KOSPI_VALUATION'],
  ['zero close',r=>r.body.items.item[0].clpr='0','INVALID_KOSPI_VALUATION'],
  ['missing listed shares',r=>delete r.body.items.item[0].lstgStCnt,'INVALID_KOSPI_VALUATION'],
  ['reflected service key',r=>r.body.items.item[0].itmsNm=fscKey,'FSC_RESPONSE_INVALID'],
  ['partial KOSPI population',r=>{for(const q of r.body.items.item)if(q.mrktCtg==='KOSPI')q.mrktCtg='KOSDAQ'},'PARTIAL_UNIVERSE'],
  ['auth failure in HTTP 200',r=>r.header.resultCode='30','FINANCE_API_AUTH_FAILED'],
  ['noncanonical success code on intermediate page',(r,p)=>{if(p===2)r.header.resultCode='0'},'FSC_RESPONSE_INVALID'],
]) test('FSC benchmark rejects '+name,async()=>{
  const s = scenario({alter})
  const result = await s.call()
  assert.ok(result.status>=400)
  assert.deepEqual(result.body,{reason})
})
test('empty result waits before publication and distinguishes continued absence after the expected time',async()=>{
  const s=scenario({rows:[]})
  const first=await s.call('2026-12-30')
  assert.equal(first.status,409)
  assert.equal(first.body.reason,'WAITING_FOR_PROVIDER_PUBLICATION')
  assert.equal(first.body.receipt.total_count,0)
  s.setTime(Date.parse('2027-01-04T13:15:00+09:00'))
  assert.equal((await s.call('2026-12-30')).body.reason,'PROVIDER_DATA_EMPTY')
})
test('missing Finance credential, upstream 403 and partial market coverage stay distinct',async()=>{
  assert.equal((await scenario({env:{FINANCE_API_KEY:''}}).call()).body.reason,'UNIVERSE_CONTROL_NOT_CONFIGURED')
  assert.equal((await scenario({status:403}).call()).body.reason,'FINANCE_API_AUTH_FAILED')
  assert.equal((await scenario({rows:data().slice(0,1199)}).call()).body.reason,'PARTIAL_UNIVERSE')
})

test('exact same-day publication requires the regular session close',async()=>{
  const s=scenario({now:Date.parse('2026-12-29T15:29:59+09:00')})
  assert.equal((await s.call()).body.reason,'SESSION_NOT_CLOSED')
  assert.equal((await s.call('2026-12-30')).body.reason,'SESSION_NOT_CLOSED')
  assert.equal(s.calls.length,0)
  s.setTime(Date.parse('2026-12-29T15:30:00+09:00'))
  assert.equal((await s.call()).status,200)
  s.setTime(Date.parse('2027-01-01T18:00:00+09:00'))
  assert.equal((await s.call('2027-01-01')).body.reason,'SESSION_NOT_CLOSED')
  assert.equal(s.calls.length,3)
})

test('authenticated price mismatch exposes only the first affected valuation with signed difference',async()=>{
  const s=scenario({alter:(r,p)=>{
    if (p===1) {
      r.body.items.item[0].mrktTotAmt='99999999999998999'
      r.body.items.item[1].mrktTotAmt='99999999999999002'
    }
  }})
  assert.equal((await s.call(date,'wrong-token')).status,401)
  assert.equal(s.calls.length,0)
  const result=await s.call()
  assert.equal(result.status,422)
  assert.deepEqual(result.body,{reason:'CAP_UNIT_OR_VALUE_CONFLICT',
    diagnostic:{code:'000001',trading_date:date,market_cap_krw:'99999999999998999',
      close_krw:'1000',listed_shares:'99999999999999',reported_minus_reconstructed_krw:'-1'}})
})
