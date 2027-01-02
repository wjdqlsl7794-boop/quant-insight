// Independent FSC population validation. The authenticated diagnostic exposes only
// dated aggregate counts. Codes stay in this bounded process cache for internal joins.
export function fscBenchmarkKey(env) {
  return env.FINANCE_API_KEY?.trim() || (env.BENCHMARK_FSC_CONTROL_ONLY === '1' ? env.BENCHMARK_FSC_CONTROL_KEY : env.DATA_GO_KR_KEY)?.trim()
}

export function fscControl({env,fetchControl,fetchImpl,clock,minimumCount}) {
  const cache = new Map(), running = new Map()
  let minute = -1, starts = 0
  const fail = (reason,status=503) => ({status,reason})
  async function load(date) {
    const key = fscBenchmarkKey(env)
    if (!key) return fail('UNIVERSE_CONTROL_NOT_CONFIGURED')
    let proof, rows, receipt
    const upstreamFailure = reason => ({...fail(reason),receipt})
    const day = date.replaceAll('-','')
    try {
      rows = await fetchControl(fetchImpl,key,day,['KOSPI'],receipt=>{proof=receipt},
        {codesOnly:true,observeResult:value=>{receipt=value},signal:AbortSignal.timeout(22000)})
    } catch (error) {
      if (error?.code === 'AUTH') return upstreamFailure('UNIVERSE_CONTROL_SOURCE_AUTH')
      if (['UPSTREAM','SCHEMA','FORMAT'].includes(error?.code)) return upstreamFailure('UNIVERSE_CONTROL_INVALID')
      return upstreamFailure('UNIVERSE_CONTROL_UNAVAILABLE')
    }
    const availability = proof?.marketRows && {
      requested_date:date, response_date:proof.total ? date : null, total:proof.total,
      received:proof.received_rows, unique:proof.unique, pages:proof.pages, markets:proof.marketRows,
    }
    if (Array.isArray(rows) && !rows.length) return {
      ...upstreamFailure(proof?.total > 0 ? 'UNIVERSE_CONTROL_KOSPI_EMPTY' : 'UNIVERSE_CONTROL_EMPTY'), availability,
    }
    if (!Array.isArray(rows) || proof?.source !== 'FSC_TOTAL_COUNT' || proof.day !== day ||
        !Number.isSafeInteger(proof.total) || !Number.isSafeInteger(proof.pages) || proof.pages < 1 ||
        proof.kospi !== rows.length || proof.total < rows.length || rows.length < minimumCount)
      return upstreamFailure('UNIVERSE_CONTROL_INVALID')
    const codes = new Set(rows.map(r=>r.code))
    if (codes.size !== rows.length || rows.some(r=>r.market!=='KOSPI' || !/^[0-9A-Z]{6}$/.test(r.code) || r.code==='000000'))
      return fail('UNIVERSE_CONTROL_MISMATCH')
    const observedAt = clock()
    return {status:200, codes, observedAt, availability, summary:{
      schema_version:2, diagnostic_type:'FSC_KOSPI_POPULATION', validation_status:'COMPLETE_DATED_POPULATION',
      source:'FSC',source_product:'getStockPriceInfo_V3',market:'KOSPI',requested_date:date,trading_date:date,
      observed_at:new Date(observedAt).toISOString(),kospi_code_count:codes.size,
      source_total_count:proof.total,pages_read:proof.pages,
      ...(receipt && {receipt:{...receipt,received_rows:proof.received_rows,
        kospi_rows_with_close_shares_cap:proof.kospi_rows_with_close_shares_cap}}),
    }}
  }
  return (date,minimumReceipt) => {
    const now = clock(), cached = cache.get(date)
    if (cached && now < cached.expires && (cached.result.status !== 200 || cached.result.observedAt >= minimumReceipt))
      return cached.result
    if (running.has(date)) return running.get(date)
    const slot = Math.floor(now/60000)
    if (slot !== minute) {minute=slot; starts=0}
    if (running.size >= 2 || starts >= 8) return fail('BENCHMARK_FETCH_LIMIT',429)
    starts++
    const job=load(date).then(result=>{
      cache.delete(date)
      cache.set(date,{result,expires:clock()+(result.status === 200 ? 600000 : 60000)})
      if(cache.size>16)cache.delete(cache.keys().next().value)
      return result
    }).finally(()=>running.delete(date))
    running.set(date,job)
    return job
  }
}
