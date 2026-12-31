// Public, non-commercial source only. This loader has no API keys or private fallback.
const URL_QUOTES = 'https://aikstockdata.com/data/public/quotes.json'
const MAX_BYTES = 4 * 1024 * 1024

function check(condition) {
  if (!condition) throw Object.assign(new Error('UPSTREAM'), {code:'UPSTREAM'})
}

function numeric(value, min = 0, decimal = false) {
  if (typeof value === 'string') {
    check(/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(value))
    value = Number(value.replaceAll(',', ''))
  }
  check((decimal ? Number.isFinite(value) : Number.isSafeInteger(value)) && value >= min)
  return value
}

export function normalizePublic(data, now = new Date()) {
  // Keep the allowlist explicit. Review terms before admitting another version.
  check(['aiksd-public-1.1','aiksd-public-1.2'].includes(data?.license?.id))
  const day = data.basDt ?? data.as_of
  check(typeof day === 'string' && /^20\d{6}$/.test(day))
  const asOf = day.slice(0,4) + '-' + day.slice(4,6) + '-' + day.slice(6)
  const stamp = Date.parse(asOf)
  check(Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0,10) === asOf)
  check(stamp <= now.getTime() + 9 * 3600000)
  check((data.as_of ?? day) === day && (data.as_of_iso ?? asOf) === asOf && (data.basDt_iso ?? asOf) === asOf)
  const rows = data.items ?? data.quotes ?? data.rows ?? data.data ?? Object.values(data).find(a=>Array.isArray(a) && a[0]?.clpr!=null)
  check(Array.isArray(rows) && rows.length <= 10000)
  const stocks = [], codes = new Set()
  const counts = {KOSPI:0, KOSDAQ:0}
  for (const row of rows) {
    check(row && typeof row === 'object')
    const code=row.종목코드 ?? row.srtnCd, name=row.종목명 ?? row.itmsNm, market=row.mrktCtg
    if (market === 'KONEX') continue
    check((market === 'KOSPI' || market === 'KOSDAQ') && row.basDt === day)
    check(typeof code === 'string' && /^[A-Z0-9]{6}$/.test(code) && !codes.has(code))
    check(typeof name === 'string' && name.trim() && name.length <= 200 && !/[<>\u0000-\u001f]/.test(name))
    codes.add(code)
    counts[market]++
    // A suspended listing can have zero volume and turnover. Never convert null to zero.
    stocks.push({
      code, name, market,
      close: numeric(row.clpr), change: numeric(row.vs, -Infinity),
      rate: numeric(row.fltRt, -100, true), volume: numeric(row.trqu),
      value: numeric(row.trPrc), cap: numeric(row.mrktTotAmt)
    })
  }
  check(counts.KOSPI >= 700 && counts.KOSDAQ >= 1300)
  return {source:'AIK', asOf, fetchedAt:now.toISOString(), stocks}
}

export function openFeed({fetchImpl = globalThis.fetch, clock = () => new Date()} = {}) {
  let snapshot = null, error = null, running, retryAt = -Infinity
  async function refresh() {
    let stage='FETCH'
    try {
      const response = await fetchImpl(URL_QUOTES, {
        headers:{Accept:'application/json'}, credentials:'omit', redirect:'error',
        signal:AbortSignal.timeout(12000)
      })
      stage='HTTP_' + Number(response.status)
      check(response.ok && !response.redirected)
      stage='FORMAT'
      check(Number(response.headers?.get('content-length') ?? 0) <= MAX_BYTES)
      const body = await response.text()
      check(body.length <= MAX_BYTES)
      const input=JSON.parse(body)
      stage='VALIDATE'
      const next = normalizePublic(input, clock())
      stage='DATE'
      check(!snapshot || next.asOf >= snapshot.asOf)
      snapshot = next
      error = null
      console.info('public_feed_updated',next.asOf,next.stocks.length)
    } catch {
      console.warn('public_feed_failed',stage)
      error = 'UPSTREAM'
    }
    retryAt = clock().getTime() + (error ? 2 : 30) * 60000
  }
  return {
    async get() {
      if (!running && clock().getTime() >= retryAt) {
        running = refresh().finally(() => { running = undefined })
      }
      if (running) await running
      return {snapshot, error}
    }
  }
}
