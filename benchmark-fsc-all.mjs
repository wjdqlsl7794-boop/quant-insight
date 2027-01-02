import {MIN_ROWS} from './feed.mjs'
import {fscBenchmarkKey} from './benchmark-control.mjs'

const methodology = 'FSC_KOSPI_ALL_LISTED_MARKET_CAP_V1'
const markets = ['KOSPI','KOSDAQ','KONEX']
const fail = (status,reason) => ({status,body:{reason}})
const compareCode = (a,b) => a.code < b.code ? -1 : a.code > b.code ? 1 : 0

function positiveInteger(value) {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return BigInt(value)
  if (typeof value === 'string' && /^[1-9][0-9]{0,29}$/.test(value)) return BigInt(value)
  return null
}

// Only the FSC stock-price product is used. All KOSPI issues remain in scope,
// including preferred shares and vehicles. Other markets provide membership proof only.
export function fscAllBenchmark({env,fetchControl,fetchImpl,clock}) {
  const cache = new Map(), running = new Map()
  let minute = -1, starts = 0
  async function load(date,expectedRelease) {
    const key = fscBenchmarkKey(env)
    if (!key) return fail(503,'UNIVERSE_CONTROL_NOT_CONFIGURED')
    const day = date.replaceAll('-','')
    let proof, receipt, table
    try {
      table = await fetchControl(fetchImpl,key,day,markets,value=>{proof=value},{
        benchmarkRows:true, observeResult:value=>{receipt=value}, signal:AbortSignal.timeout(22000),
      })
    } catch (error) {
      if (error?.code === 'AUTH') return fail(503,'FINANCE_API_AUTH_FAILED')
      if (error?.code === 'NETWORK' || /^HTTP_[0-9]{3}$/.test(error?.code)) return fail(503,'FSC_SOURCE_UNAVAILABLE')
      return fail(422,'FSC_RESPONSE_INVALID')
    }
    if (receipt?.http_status !== 200 || receipt.result_code !== '00' ||
        proof?.source !== 'FSC_TOTAL_COUNT' || proof.day !== day || !Array.isArray(table) ||
        !Number.isSafeInteger(proof.total) || table.length !== proof.total ||
        proof.received_rows !== table.length || proof.unique !== table.length ||
        proof.pages !== Math.max(1, Math.ceil(proof.total/1000))) return fail(422,'PARTIAL_UNIVERSE')
    if (proof.total === 0) {
      const pending = clock() < Date.parse(expectedRelease)
      return {status:409,body:{reason:pending?'WAITING_FOR_PROVIDER_PUBLICATION':'PROVIDER_DATA_EMPTY',
        requested_date:date,expected_fsc_release:expectedRelease,
        receipt:{http_status:200,result_code:'00',total_count:0,received_rows:0,unique_codes:0,pages:1,markets:proof.marketRows}}}
    }
    const counts = {KOSPI:0,KOSDAQ:0,KONEX:0}, rows = [], other = []
    let total = 0n, reconstructedTotal = 0n
    for (const item of table) {
      if (!Object.hasOwn(counts,item.market)) return fail(422,'FSC_RESPONSE_INVALID')
      counts[item.market]++
      if (item.market !== 'KOSPI') {
        other.push({code:item.code,market:item.market})
        continue
      }
      const close=positiveInteger(item.close), shares=positiveInteger(item.shares), cap=positiveInteger(item.cap)
      if (close === null || shares === null || cap === null) return fail(422,'INVALID_KOSPI_VALUATION')
      const reconstructed=close*shares
      if (cap !== reconstructed) return {status:422,body:{
        reason:'CAP_UNIT_OR_VALUE_CONFLICT',diagnostic:{code:item.code,trading_date:date,
          market_cap_krw:String(cap),close_krw:String(close),listed_shares:String(shares),
          reported_minus_reconstructed_krw:String(cap-reconstructed)},
      }}
      total += cap
      reconstructedTotal += reconstructed
      rows.push({code:item.code,name:item.name,market:'KOSPI',close_krw:String(close),
        listed_shares:String(shares),market_cap_krw:String(cap)})
    }
    if (markets.some(m=>counts[m] !== proof.marketRows?.[m]) || counts.KOSPI < MIN_ROWS.KOSPI ||
        counts.KOSDAQ < MIN_ROWS.KOSDAQ || counts.KOSPI !== proof.kospi) return fail(422,'PARTIAL_UNIVERSE')
    if (total !== reconstructedTotal) return fail(422,'CAP_UNIT_OR_VALUE_CONFLICT')
    return {status:200,body:{
      schema_version:1,benchmark_id:methodology,methodology,source:'FSC',currency:'KRW',
      trading_date:date,observed_at:new Date(clock()).toISOString(),license:'KOGL_TYPE_1',
      attribution:'금융위원회 | 주식시세정보',source_url:'https://www.data.go.kr/data/15094808/openapi.do',
      total_market_cap_krw:String(total),receipt:{http_status:200,result_code:'00',total_count:proof.total,
        received_rows:proof.received_rows,unique_codes:proof.unique,pages:proof.pages,markets:counts},
      rows:rows.sort(compareCode),other_markets:other.sort(compareCode),
    }}
  }
  return (date,expectedRelease) => {
    const now = clock(), entry = cache.get(date)
    if (entry && now < entry.expires) return entry.result
    if (running.has(date)) return running.get(date)
    const slot = Math.floor(now/60000)
    if (slot !== minute) {minute=slot; starts=0}
    if (running.size >= 2 || starts >= 8) return fail(429,'BENCHMARK_FETCH_LIMIT')
    starts++
    const job=load(date,expectedRelease).then(result=>{
      cache.delete(date)
      const ttl = result.status === 200 ? 600000 : 60000
      const expires = result.body.reason === 'WAITING_FOR_PROVIDER_PUBLICATION'
        ? Math.min(clock()+ttl,Date.parse(expectedRelease)) : clock()+ttl
      cache.set(date,{result,expires})
      if (cache.size>16) cache.delete(cache.keys().next().value)
      return result
    }).finally(()=>running.delete(date))
    running.set(date,job)
    return job
  }
}
