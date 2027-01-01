// The existing feed's row count describes exchange coverage. It is not an index divisor
// or an eligible constituent count. Never forward a private quote or a portfolio weight.
const routes = new Set(['health', 'status', 'latest', 'snapshot', 'constituents'])

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = Date.parse(value + 'T00:00:00Z')
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value
}

function sourceMetadata(snapshot, now) {
  if (!snapshot) return {failure: 'SOURCE_NOT_READY'}
  const {source, asOf, fetchedAt, stocks} = snapshot
  const timestamp = Date.parse(fetchedAt)
  if (!['KRX', 'FSC'].includes(source) || !validDate(asOf) ||
      !Number.isFinite(timestamp) || timestamp > now ||
      asOf > new Date(timestamp + 9 * 3600000).toISOString().slice(0, 10) ||
      !Array.isArray(stocks)) return {failure: 'SOURCE_VALIDATION_FAILED'}
  const codes = new Set()
  for (const stock of stocks) {
    if (stock?.market === 'KOSDAQ') continue
    if (stock?.market !== 'KOSPI' || typeof stock.code !== 'string' ||
        !/^[0-9A-Z]{6}$/.test(stock.code) || codes.has(stock.code) ||
        !Number.isSafeInteger(stock.cap) || stock.cap <= 0 ||
        !Number.isSafeInteger(stock.close) || stock.close <= 0) return {failure: 'SOURCE_VALIDATION_FAILED'}
    codes.add(stock.code)
  }
  if (!codes.size) return {failure: 'SOURCE_VALIDATION_FAILED'}
  return {source, trading_date: asOf, retrieved_at: new Date(timestamp).toISOString(), source_rows: codes.size}
}

export function benchmarkApi(readCachedMarket, clock = Date.now) {
  let lastSnapshot, metadata, requestMinute, requests = 0
  return (method, path, query) => {
    const route = path.slice('/api/benchmark/'.length)
    if (!routes.has(route)) return {status: 404, body: {error: 'NOT_FOUND'}}
    if (method !== 'GET') return {status: 405, body: {error: 'METHOD'}}
    const now = clock()
    const minute = Math.floor(now / 60000)
    if (requestMinute !== minute) {
      requestMinute = minute
      requests = 0
    }
    if (++requests > 240) return {status: 429, body: {error: 'LIMIT'}}
    const dated = ['status','snapshot','constituents'].includes(route)
    const date = query.get('date')
    if (Array.from(query.keys()).some(k => k !== 'date' || !dated) ||
        query.getAll('date').length > 1 || (date !== null && !validDate(date)) ||
        (['snapshot','constituents'].includes(route) && !date)) {
      return {status: 400, body: {error: 'INVALID_QUERY'}}
    }
    if (route === 'health') return {status: 200, body: {schema_version: 1, ok: true, read_only: true}}
    // This route only inspects memory. A cold start, upstream delay or client poll cannot
    // launch a collector, create a snapshot or contend with another application's ledger.
    const {snapshot, error} = readCachedMarket()
    if (!metadata || lastSnapshot !== snapshot) {
      metadata = sourceMetadata(snapshot, now)
      lastSnapshot = snapshot
    }
    const blockers = ['DURABLE_SNAPSHOT_STORE_UNAVAILABLE','ELIGIBLE_UNIVERSE_UNVERIFIED','EXCEL_EQUIVALENCE_UNVERIFIED']
    if (metadata.source !== 'FSC') blockers.unshift('DISTRIBUTION_RIGHTS_UNVERIFIED')
    let status = 'METHODOLOGY_MISMATCH'
    if (metadata.failure) {
      status = 'BENCHMARK_UNAVAILABLE'
      blockers.push(metadata.failure)
    } else if (date && date !== metadata.trading_date) {
      status = 'STALE_REFERENCE'
      blockers.push('SOURCE_DATE_MISMATCH')
    }
    if (error && !metadata.failure) blockers.push('SOURCE_REFRESH_FAILED')
    const body = {
      schema_version: 1, diagnostic_scope: 'QUANTPORT_MARKET_FEED', benchmark_type: 'KOSPI_MARKET_CAP_REFERENCE',
      requested_date: date, trading_date: metadata.trading_date ?? null,
      source: metadata.source ?? null, source_rows: metadata.source_rows ?? null,
      retrieved_at: metadata.retrieved_at ?? null, methodology_version: null,
      universe_count: null, universe_coverage: null, total_market_cap_krw: null,
      weight_sum: null, snapshot_id: null, validation_status: status, blockers
    }
    return {status: route === 'status' ? 200 : 503, body}
  }
}
