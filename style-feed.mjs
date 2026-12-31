// Private KRX snapshots for the API holder. No public fallback, disk export,
// or arbitrary date/API parameters. HTTP reads require the owner session.
import { slot } from './market-store.mjs'
import { styleName } from './public/style-names.js'

const ENDPOINTS = {
  KOSPI: 'idx/kospi_dd_trd',
  KOSDAQ: 'idx/kosdaq_dd_trd',
  KRX: 'idx/krx_dd_trd',
  ETF: 'etp/etf_bydd_trd',
}
const TERMS = ['1M', '3M', '6M', '12M']
const DAY = 86_400_000
const KST = 9 * 3_600_000
const format = time => new Date(time).toISOString().slice(0, 10)
const fields = fn => Object.fromEntries(TERMS.map(term => [term, fn(term)]))
const difference = (a, b) => a == null || b == null ? null : a - b
const ratio = (a, b) => b > 0 ? a / b - 1 : null
const fail = code => { throw new Error(code) }
const reason = error => ['AUTH','EMPTY'].includes(error?.message) ? error.message : 'UPSTREAM'

// Clamp March 31 to February's last day before looking for an open session.
function minusMonths(day, term) {
  const date = new Date(day)
  const end = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - parseInt(term, 10) + 1, 0)
  return end - Math.max(0, new Date(end).getUTCDate() - date.getUTCDate()) * DAY
}

function num(input, min = 0) {
  if (input == null || input === '-' || input === '') return null
  if (!['string', 'number'].includes(typeof input)) fail('UPSTREAM')
  const raw = String(input).trim()
  if (!/^[+-]?(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?|\.\d+)$/.test(raw)) fail('UPSTREAM')
  const value = Number(raw.replaceAll(',', ''))
  if (value < min || value > Number.MAX_SAFE_INTEGER) fail('UPSTREAM')
  return value
}

function quotes(rows, market, day, key) {
  const etf = market === 'ETF'
  function label(value) {
    if (typeof value !== 'string' || !value.trim() || value.length > 200 ||
        /[<>\u0000-\u001f]/.test(value) || value.includes(key)) fail('UPSTREAM')
    return value.trim()
  }
  if (!Array.isArray(rows) || rows.length > 5000) fail('UPSTREAM')
  const byCode = new Map()
  let benchmark = null
  for (const row of rows) {
    if (row.BAS_DD !== day) fail('UPSTREAM')
    const name = label(etf ? row.ISU_NM : row.IDX_NM)
    const normalized = name.replaceAll(/\s/g, '').toUpperCase()
    const code = etf ? label(row.ISU_CD) : market + ':' + normalized
    if (etf && !/^(?:[0-9A-Z]{6}|KR[0-9A-Z]{10})$/.test(code)) fail('UPSTREAM')
    if (byCode.has(code)) fail('UPSTREAM')
    const close = num(etf ? row.TDD_CLSPRC : row.CLSPRC_IDX)
    // Missing prices are never converted to zeros or carried forward.
    if (!close) continue
    const rate = num(row.FLUC_RT, -100)
    const item = {
      kind: etf ? 'etf' : 'index', market, code, name, style: styleName(name),
      close, rate: rate === null ? null : rate / 100,
      cap: num(row.MKTCAP), value: num(row.ACC_TRDVAL),
    }
    if (etf) {
      item.nav = num(row.NAV)
      item.premium = ratio(close, item.nav)
      item.underlying = row.IDX_IND_NM && row.IDX_IND_NM !== '-' ? label(row.IDX_IND_NM) : null
    } else if (market === 'KOSPI' && /^(코스피|KOSPI)(지수)?$/.test(normalized)) {
      if (benchmark) fail('UPSTREAM')
      benchmark = item
    }
    byCode.set(code, item)
  }
  if (rows.length && (!byCode.size || (market === 'KOSPI' && !benchmark))) fail('UPSTREAM')
  return { byCode, benchmark }
}

function combine(latest, history, fetchedAt, errors) {
  const ref = latest.KOSPI.benchmark
  const bases = fields(term => history[term]?.asOf ?? null)
  const refReturns = fields(term => ratio(ref.close, history[term]?.KOSPI.benchmark.close))
  const items = []
  for (const market of Object.keys(ENDPOINTS)) {
    if (!latest[market]) continue
    for (const quote of latest[market].byCode.values()) {
      const returns = fields(term => {
        const old = history[term]?.[market]
        const base = quote === ref ? old?.benchmark : old?.byCode.get(quote.code)
        return ratio(quote.close, base?.close)
      })
      items.push({
        ...quote, benchmark: ref.name, dailyExcess: difference(quote.rate, ref.rate),
        returns, excess: fields(term => difference(returns[term], refReturns[term])),
      })
    }
  }
  return { source: 'KRX', asOf: latest.asOf, fetchedAt, bases, items, errors }
}

export function styleFeed({ env = process.env, fetchImpl = globalThis.fetch, clock = Date.now, log = () => {} } = {}) {
  const key = env.KRX_API_KEY?.trim()
  const denied = new Set()
  let snapshot, error = null, pending, attempted = -Infinity
  let budgetDay, used = 0

  async function collect(now) {
    const day = format(now + KST)
    if (budgetDay !== day) { budgetDay = day; used = 0; denied.clear() }
    let calls = 0
    const deadline = AbortSignal.timeout(55_000)
    async function read(market, asOf) {
      if (denied.has(market)) fail('AUTH')
      if (deadline.aborted || ++calls > 32 || ++used > 128) fail('UPSTREAM')
      const date = asOf.replaceAll('-', '')
      const url = 'https://data-dbg.krx.co.kr/svc/apis/' + ENDPOINTS[market] + '?basDd=' + date
      const response = await fetchImpl(url, {
        headers: { Accept: 'application/json', AUTH_KEY: key }, redirect: 'error',
        credentials: 'omit', cache: 'no-store',
        signal: AbortSignal.any([deadline, AbortSignal.timeout(10_000)]),
      })
      if ([401, 403].includes(response.status)) {
        denied.add(market)
        fail('AUTH')
      }
      if (!response.ok) fail('UPSTREAM')
      const data = await response.json()
      if (['401','403'].includes(String(data.respCode))) {
        denied.add(market)
        fail('AUTH')
      }
      return quotes(data.OutBlock_1, market, date, key)
    }

    // Only a successful empty KOSPI response means a non-session. Other
    // series must match its date even if their own history has a gap.
    async function session(start) {
      for (let d = start; d > start - 14 * DAY; d -= DAY) {
        if (new Date(d).getUTCDay() % 6 === 0) continue
        const asOf = format(d)
        const KOSPI = await read('KOSPI', asOf)
        if (KOSPI.benchmark) return { asOf, KOSPI }
      }
      fail('EMPTY')
    }

    const latest = await session(Date.parse(day) - DAY)
    const errors = {}, history = {}
    const others = ['KRX', 'KOSDAQ', 'ETF']
    async function fill(target, market) {
      try {
        const series = await read(market, target.asOf)
        if (!series.byCode.size) fail('EMPTY')
        target[market] = series
      } catch (e) {
        errors[market] = reason(e)
      }
    }
    await Promise.all(others.map(market => fill(latest, market)))
    for (const term of TERMS) {
      try {
        history[term] = await session(minusMonths(latest.asOf, term))
      } catch (e) {
        if (reason(e) === 'AUTH') throw e
        errors.KOSPI = reason(e)
        continue
      }
      await Promise.all(others.filter(market => latest[market] && !denied.has(market))
        .map(market => fill(history[term], market)))
    }
    for (const market of others) if (errors[market] === 'AUTH') delete latest[market]
    return combine(latest, history, new Date(now).toISOString(), errors)
  }

  async function update(now) {
    try {
      if (!key) { error = 'SETUP'; return }
      const next = await collect(now)
      if (snapshot && next.asOf < snapshot.asOf) fail('EMPTY')
      snapshot = next
      error = null
      // Only aggregate telemetry in operator logs. Never log provider payloads.
      const counts = Object.keys(ENDPOINTS).map(market => {
        const rows = next.items.filter(row => row.market === market)
        return market + '=' + rows.length + (next.errors[market] ? '-' + next.errors[market] : '')
      })
      const full = next.items.filter(row => TERMS.every(t => Number.isFinite(row.returns[t]))).length
      log('style_snapshot', next.asOf, ...counts, 'full=' + full)
    } catch (e) {
      error = reason(e)
      if (error === 'AUTH') snapshot = undefined
      log('style_failed', error)
    }
  }

  return {
    async get() {
      const now = Number(clock())
      // Follow existing Render KST slots. Coalesce concurrent owner sessions
      // and bound transient retries without caching anything on a public CDN.
      if (!pending && (attempted < slot(new Date(now)) ||
          (error && now - attempted >= 30 * 60_000))) {
        attempted = now
        pending = update(now).finally(() => { pending = null })
      }
      if (pending) await pending
      return { snapshot, error }
    },
  }
}
