// Private KRX snapshots for the API holder. No public fallback, disk export,
// or arbitrary date/API parameters. HTTP reads require the owner session.
import { slot } from './market-store.mjs'
import { styleName, styleGroup } from './public/style-names.js'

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
// Only locally assigned stages may reach telemetry. Never forward a provider's
// message, response, URL, security identifier or rejected value.
const stage = Symbol('krx.validation')
const fail = (code, field) => { throw Object.assign(new Error(code), { [stage]: field }) }
const reason = error => ['AUTH','EMPTY'].includes(error?.message) ? error.message : 'UPSTREAM'

// Clamp March 31 to February's last day before looking for an open session.
function minusMonths(day, term) {
  const date = new Date(day)
  const end = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - parseInt(term, 10) + 1, 0)
  return end - Math.max(0, new Date(end).getUTCDate() - date.getUTCDate()) * DAY
}

function num(input, min = 0, field = 'NUMBER') {
  if (input == null || input === '-' || input === '') return null
  if (!['string', 'number'].includes(typeof input)) fail('UPSTREAM', field)
  const raw = String(input).trim()
  if (!/^[+-]?(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?|\.\d+)$/.test(raw)) fail('UPSTREAM', field)
  const value = Number(raw.replaceAll(',', ''))
  if (value < min || value > Number.MAX_SAFE_INTEGER) fail('UPSTREAM', field)
  return value
}

function quotes(rows, market, day, key, historical = false) {
  const etf = market === 'ETF'
  function label(value, field = 'NAME') {
    if (typeof value !== 'string' || !value.trim() || value.length > 200 ||
        /[<>\u0000-\u001f]/.test(value) || value.includes(key)) fail('UPSTREAM', field)
    return value.trim()
  }
  if (!Array.isArray(rows) || rows.length > 5000) fail('UPSTREAM', 'ROWS')
  const byCode = new Map()
  const seen = new Set()
  let quarantined = 0
  let benchmark = null
  for (const row of rows) {
    if (row?.BAS_DD !== day) fail('UPSTREAM', 'DATE')
    const name = label(etf ? row.ISU_NM : row.IDX_NM)
    const normalized = name.replaceAll(/\s/g, '').toUpperCase()
    const code = etf ? label(row.ISU_CD, 'CODE') : market + ':' + normalized
    if (etf && !/^(?:[0-9A-Z]{6}|KR[0-9A-Z]{10})$/.test(code)) fail('UPSTREAM', 'CODE')
    if (seen.has(code)) fail('UPSTREAM', 'DUPLICATE')
    seen.add(code)
    const close = num(etf ? row.TDD_CLSPRC : row.CLSPRC_IDX, 0, 'CLOSE')
    // Missing prices are never converted to zeros or carried forward.
    if (!close) continue
    // Reject that instrument, never echo the rejected label or infer its style.
    // Strict date, duplicate, price and identity checks still apply to the feed.
    let underlying = null
    if (etf && row.IDX_IND_NM && row.IDX_IND_NM !== '-') {
      try { underlying = label(row.IDX_IND_NM, 'UNDERLYING') }
      catch (e) {
        if (e?.[stage] !== 'UNDERLYING') throw e
        quarantined++
        continue
      }
    }
    const item = {
      market, code, name, style: styleName(name, underlying), close,
    }
    if (!historical) {
      const rate = num(row.FLUC_RT, -100, 'RATE')
      item.kind = etf ? 'etf' : 'index'
      item.rate = rate === null ? null : rate / 100
      item.cap = num(row.MKTCAP, 0, 'CAP')
      item.value = num(row.ACC_TRDVAL, 0, 'VALUE')
    }
    if (etf) {
      item.nav = num(row.NAV, 0, 'NAV')
      // Optional new metadata must never drop an otherwise valid owner snapshot.
      for (const [field, source] of [['volume','ACC_TRDVOL'],['aum','INVSTASST_NETASST_TOTAMT'],['indexClose','OBJ_STKPRC_IDX']]) {
        try { item[field] = num(row[source]) } catch { item[field] = null }
      }
      item.premium = ratio(close, item.nav)
      item.underlying = underlying
    } else if (market === 'KOSPI' && /^(코스피|KOSPI)(지수)?$/.test(normalized)) {
      if (benchmark) fail('UPSTREAM')
      benchmark = item
    }
    byCode.set(code, item)
  }
  if (quarantined && !byCode.size) fail('UPSTREAM', 'UNDERLYING')
  if (rows.length && (!byCode.size || (market === 'KOSPI' && !benchmark))) fail('UPSTREAM', 'NO_CLOSE')
  return { byCode, benchmark, quarantined }
}

async function readQuotes(fetchImpl, key, market, asOf, deadline, historical = false) {
  const date = asOf.replaceAll('-', '')
  const url = 'https://data-dbg.krx.co.kr/svc/apis/' + ENDPOINTS[market] + '?basDd=' + date
  const response = await fetchImpl(url, {
    headers: { Accept: 'application/json', AUTH_KEY: key }, redirect: 'error',
    credentials: 'omit', cache: 'no-store',
    signal: AbortSignal.any([deadline, AbortSignal.timeout(10_000)]),
  })
  if ([401, 403].includes(response.status)) fail('AUTH')
  if (response.status === 429) fail('LIMIT', 'LIMIT')
  if (!response.ok) fail('UPSTREAM', response.status >= 500 ? 'HTTP_5XX' : 'HTTP_OTHER')
  let data
  try { data = await response.json() } catch { fail('UPSTREAM', 'JSON') }
  if (!data || typeof data !== 'object') fail('UPSTREAM', 'ENVELOPE')
  if (['401','403'].includes(String(data.respCode))) fail('AUTH')
  if (String(data.respCode) === '429') fail('LIMIT', 'LIMIT')
  return quotes(data.OutBlock_1, market, date, key, historical)
}

// Only a successful empty KOSPI response means a non-session. Other
// series must match its date even if their own history has a gap.
async function session(start, read) {
  for (let d = start; d > start - 14 * DAY; d -= DAY) {
    if (new Date(d).getUTCDay() % 6 === 0) continue
    const asOf = format(d)
    const KOSPI = await read('KOSPI', asOf)
    if (KOSPI.benchmark) return { asOf, KOSPI }
  }
  fail('EMPTY')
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
        ...(quote.kind === 'etf' ? {navReturns: fields(term => {
          const base = history[term]?.ETF?.byCode.get(quote.code)
          return quote.nav > 0 && base?.nav > 0 ? ratio(quote.nav, base.nav) : null
        })} : {}),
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
      try {
        if (deadline.aborted) fail('UPSTREAM', 'DEADLINE')
        if (++calls > 32 || ++used > 128) fail('UPSTREAM', 'BUDGET')
        const result = await readQuotes(fetchImpl, key, market, asOf, deadline)
        if (result.quarantined) log('style_quarantine', 'ETF', 'UNDERLYING', asOf, result.quarantined)
        return result
      } catch (e) {
        if (reason(e) === 'AUTH') denied.add(market)
        else if (market === 'ETF' && reason(e) === 'UPSTREAM') {
          const fallback = e?.name === 'TimeoutError' ? 'TIMEOUT' : 'REQUEST'
          log('style_diagnostic', market, e?.[stage] || fallback)
        }
        throw e
      }
    }

    const latest = await session(Date.parse(day) - DAY, read)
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
        history[term] = await session(minusMonths(latest.asOf, term), read)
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
      const funds = next.items.filter(row => row.kind === 'etf')
      if (funds.length) {
        const complete = key => funds.filter(row => TERMS.every(term => Number.isFinite(row[key][term]))).length
        log('style_etf_coverage', next.asOf, 'close=' + funds.length, 'nav=' + funds.filter(row => row.nav > 0).length,
          'priceFull=' + complete('returns'), 'navFull=' + complete('navReturns'))
      }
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

// Owner-initiated historical batches only. No timer, file, session token or
// arbitrary API/date selector. 2015-12 provides the base for January 2016.
const OTHER_INDICES = ['KOSDAQ','KRX']
const HISTORY_GROUPS = new Set(['규모','순수스타일','시장대표','전략'])
const MAX_CALLS_PER_DAY = 600
const MAX_CALLS_PER_BATCH = 48

function monthEnds(now) {
  const today = new Date(now + KST)
  const targets = []
  for (let i = today.getUTCMonth(); ; i--) {
    const end = Date.UTC(today.getUTCFullYear(), i, 0)
    if (end < Date.UTC(2015, 11, 1)) return targets
    targets.push({ month: format(end).slice(0, 7), end })
  }
}

function monthlyReturns(targets, cache) {
  const months = []
  for (let i = targets.length - 1; i >= 0; i--) {
    const { month } = targets[i]
    const current = cache.get(month)
    if (!current) continue
    // Never turn a gap into a one-month return, even across batch boundaries.
    const previous = cache.get(targets[i + 1]?.month)
    const ref = current.KOSPI.benchmark
    const referenceReturn = ratio(ref.close, previous?.KOSPI.benchmark.close)
    const items = []
    for (const market of ['KOSPI', ...OTHER_INDICES]) {
      if (!current[market]) continue
      for (const item of current[market].byCode.values()) {
        const base = item === ref ? previous?.KOSPI.benchmark : previous?.[market]?.byCode.get(item.code)
        const value = ratio(item.close, base?.close)
        items.push({ ...item, return: value, excess: difference(value, referenceReturn) })
      }
    }
    months.push({ month, asOf: current.asOf, benchmark: ref.name, items })
  }
  // Use one catalogue entry per historical name, keeping renames distinct.
  // Leave room for the response wrapper below Vercel's 4.5 MB relay limit.
  if (Buffer.byteLength(JSON.stringify(months)) < 3_500_000) return { months }
  const positions = new Map(), catalog = []
  for (const month of months) {
    month.items = month.items.map(({ close, return: value, excess, ...instrument }) => {
      const id = JSON.stringify(instrument)
      if (!positions.has(id)) {
        positions.set(id, catalog.length)
        catalog.push(instrument)
      }
      return [positions.get(id), close, value, excess]
    })
  }
  const packed = { catalog, months }
  return Buffer.byteLength(JSON.stringify(packed)) <= 4_300_000 ? packed : null
}

export function styleHistory({ env = process.env, clock = Date.now, fetchImpl = globalThis.fetch } = {}) {
  const key = env.KRX_API_KEY?.trim()
  const cache = new Map(), denied = new Set()
  let pending, snapshot, error = null, budgetDay, used = 0, nextAt = 0, recheck = false

  async function update(now, day) {
    const targets = monthEnds(now)
    if (!targets.length) { error = 'EMPTY'; return }
    const tomorrow = Date.parse(day) + DAY - KST
    if (day !== budgetDay) { budgetDay = day; used = 0; denied.clear(); recheck = true }
    const errors = Object.fromEntries([...denied].map(market => [market, 'AUTH']))
    const deadline = AbortSignal.timeout(55_000)
    let calls = 0, changed = false
    async function read(market, asOf) {
      if (used >= MAX_CALLS_PER_DAY) fail('LIMIT')
      if (calls >= MAX_CALLS_PER_BATCH) fail('BATCH')
      if (deadline.aborted) fail('UPSTREAM')
      calls++; used++
      const result = await readQuotes(fetchImpl, key, market, asOf, deadline, true)
      if (market !== 'KOSPI' && !result.byCode.size) fail('EMPTY')
      // Minimise retained data and the response relayed by Vercel.
      for (const [code, item] of result.byCode) {
        if (item !== result.benchmark && !HISTORY_GROUPS.has(styleGroup(item.style))) result.byCode.delete(code)
      }
      return result
    }
    function handle(market, e) {
      if (e?.message === 'BATCH') return
      if (e?.message === 'LIMIT') {
        used = MAX_CALLS_PER_DAY
        errors[market] = 'LIMIT'
        return
      }
      errors[market] = reason(e)
      if (errors[market] === 'AUTH') {
        denied.add(market)
        if (market === 'KOSPI') cache.clear()
        else for (const entry of cache.values()) delete entry[market]
      }
    }

    // Check the most recent completed month again on a new KST day, even
    // after backfill. Fetch older gaps only; the other series share KOSPI's date.
    const needsData = ({ month }) => (recheck && month === targets[0].month) || !cache.has(month) ||
      OTHER_INDICES.some(m => !denied.has(m) && !cache.get(month)[m])
    // Retry the newest gap, then keep moving into older months even when
    // an optional index family suffers repeated failures.
    const [first, ...gaps] = targets.filter(needsData)
    const batch = first ? [first, ...gaps.filter(t => !cache.has(t.month)),
      ...gaps.filter(t => cache.has(t.month))].slice(0, 12) : []
    for (const target of batch) {
      if (calls >= MAX_CALLS_PER_BATCH || used >= MAX_CALLS_PER_DAY || deadline.aborted) break
      const old = cache.get(target.month)
      const refresh = recheck && target === targets[0]
      let entry = old
      if (!entry || refresh) {
        try {
          const fresh = await session(target.end, read)
          if (old && old.asOf > fresh.asOf) fail('EMPTY')
          entry = old?.asOf === fresh.asOf ? { ...old, ...fresh } : fresh
          cache.set(target.month, entry)
          changed = true
        } catch (e) {
          handle('KOSPI', e)
          if (reason(e) === 'EMPTY') continue
          break
        }
      }
      await Promise.all(OTHER_INDICES.map(async market => {
        if (denied.has(market) || (!refresh && entry[market]) || errors[market] === 'UPSTREAM') return
        try {
          entry[market] = await read(market, entry.asOf)
          changed = true
        } catch (e) { handle(market, e) }
      }))
      if (refresh) recheck = Object.values(errors).some(code => code !== 'AUTH')
    }
    const remaining = targets.some(needsData)
    const codes = Object.values(errors)
    const complete = !remaining && !denied.size
    error = used >= MAX_CALLS_PER_DAY && remaining ? 'LIMIT' :
      codes.find(code => code !== 'AUTH') || (denied.has('KOSPI') ? 'AUTH' : null)
    const finished = Number(clock())
    if (error === 'LIMIT' || denied.has('KOSPI') || (!remaining && !error)) nextAt = tomorrow
    else nextAt = finished + (error ? 60_000 : 1_500)
    if (!cache.size) { snapshot = undefined; return }
    const payload = monthlyReturns(targets, cache)
    if (!payload) {
      if (denied.size) snapshot = undefined
      nextAt = tomorrow
      error = 'SIZE'
      return
    }
    snapshot = {
      source: 'KRX', start: '2015-12', end: targets[0].month,
      fetchedAt: changed || !snapshot ? new Date(finished).toISOString() : snapshot.fetchedAt,
      complete, loaded: payload.months.length, total: targets.length, errors, ...payload,
    }
  }

  return {
    async get() {
      if (!key) return { snapshot: undefined, error: 'SETUP' }
      const now = Number(clock()), day = format(now + KST)
      if (!pending && (budgetDay !== day || now >= nextAt)) {
        pending = update(now, day).finally(() => { pending = null })
      }
      if (pending) await pending
      const retryAfterMs = snapshot?.complete && !error ? 0 : Math.max(0, nextAt - Number(clock()))
      return { snapshot: snapshot && { ...snapshot, retryAfterMs }, error }
    },
  }
}
