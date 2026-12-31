import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { app } from '../server.mjs'
import proxy from '../api/styles.js'
import historyProxy from '../api/style-history.js'
import { styleFeed, styleHistory } from '../style-feed.mjs'
import { styleName } from '../public/style-names.js'

const env = { KRX_API_KEY: 'private-test-key' }
const clock = () => Date.parse('2026-04-01T00:00:00Z') // 09:00 KST
const paths = {
  '/svc/apis/idx/kospi_dd_trd': 'KOSPI',
  '/svc/apis/idx/kosdaq_dd_trd': 'KOSDAQ',
  '/svc/apis/idx/krx_dd_trd': 'KRX',
  '/svc/apis/etp/etf_bydd_trd': 'ETF',
}
const response = rows => Response.json({ OutBlock_1: rows })
const near = (a, b) => assert.ok(Number.isFinite(a) && Math.abs(a - b) < 1e-12, a + ' vs ' + b)

function fixture(day, market) {
  const current = day === '20260331'
  const common = { BAS_DD: day, FLUC_RT: '-.5', ACC_TRDVAL: '9,999', MKTCAP: '-' }
  if (market === 'ETF') return [
    { ...common, ISU_CD: '0138A0', ISU_NM: '퀄리티 ETF', TDD_CLSPRC: current ? '1,010' : '1,000',
      NAV: '1,000', IDX_IND_NM: '코스피 200 퀄리티' },
    ...(current ? [{ ...common, ISU_CD: '123456', ISU_NM: '신규', TDD_CLSPRC: '300', NAV: '-', FLUC_RT: '-' }] : []),
  ]
  const rows = [{ ...common, IDX_NM: market + ' 동일가중', CLSPRC_IDX: current ? '126.00' : '100' }]
  if (market === 'KOSPI') rows.push({
    ...common, IDX_NM: day === '20250331' ? 'KOSPI' : '코스피',
    CLSPRC_IDX: current ? '1,050.25' : '1,000', FLUC_RT: '+1.26',
  })
  return rows
}

function setup(change = () => null, time = clock, provider = styleFeed) {
  const calls = []
  const feed = provider({ env, clock: time, fetchImpl: async (endpoint, options) => {
    const url = new URL(endpoint), day = url.searchParams.get('basDd'), market = paths[url.pathname]
    calls.push({ day, market, url, options })
    const rows = fixture(day, market)
    return change({ day, market, rows }) ?? response(rows)
  } })
  return { feed, calls }
}

test('owner session snapshots use exact KST dates, KOSPI-relative decimals and private fixed KRX endpoints', async () => {
  const { feed, calls } = setup()
  const [{ snapshot, error }, concurrent] = await Promise.all([feed.get(), feed.get()])
  assert.equal(error, null)
  assert.equal(snapshot, concurrent.snapshot)
  assert.equal(snapshot, (await feed.get()).snapshot)
  assert.equal(calls.length, 20)
  for (const { url, market, options } of calls) {
    assert.ok(market)
    assert.equal(url.origin, 'https://data-dbg.krx.co.kr')
    assert.match(url.search, /^\?basDd=\d{8}$/)
    assert.equal(options.headers.AUTH_KEY, env.KRX_API_KEY)
    assert.equal(options.redirect, 'error')
    assert.equal(options.cache, 'no-store')
    assert.ok(options.signal instanceof AbortSignal)
  }
  assert.equal(snapshot.source, 'KRX')
  assert.equal(snapshot.asOf, '2026-03-31')
  assert.equal(snapshot.fetchedAt, '2026-04-01T00:00:00.000Z')
  assert.deepEqual(snapshot.bases, { '1M': '2026-02-27', '3M': '2025-12-31', '6M': '2025-09-30', '12M': '2025-03-31' })
  assert.deepEqual(snapshot.errors, {})
  assert.equal(snapshot.items.length, 6)
  const item = snapshot.items.find(i => i.market === 'KRX')
  assert.equal(item.kind, 'index')
  assert.equal(item.style, '동일가중')
  assert.equal(item.cap, null)
  assert.equal(item.value, 9999)
  assert.equal(item.benchmark, '코스피')
  near(item.rate, -.005)
  near(item.dailyExcess, -.0176)
  for (const term of Object.keys(snapshot.bases)) {
    near(item.returns[term], .26)
    near(item.excess[term], .20975)
  }
  const benchmark = snapshot.items.find(i => i.name === '코스피')
  near(benchmark.returns['12M'], .05025)
  near(benchmark.excess['12M'], 0)
  const etf = snapshot.items.find(i => i.code === '0138A0')
  assert.equal(etf.kind, 'etf')
  assert.equal(etf.nav, 1000)
  assert.equal(etf.underlying, '코스피 200 퀄리티')
  near(etf.premium, .01)
  near(etf.returns['1M'], .01)
  const newlyListed = snapshot.items.find(i => i.code === '123456')
  for (const value of [newlyListed.rate, newlyListed.dailyExcess, newlyListed.premium,
    ...Object.values(newlyListed.returns), ...Object.values(newlyListed.excess)]) assert.equal(value, null)
})

test('only the benchmark establishes holidays, unavailable prices stay missing', async () => {
  const { feed, calls } = setup(({ market, day }) => {
    if (market === 'KOSPI' && day === '20260227') return response([])
    if (market === 'ETF' && day === '20260226') return response([])
    if (market === 'KRX' && day === '20250930') return new Response('', { status: 502 })
  })
  const { snapshot } = await feed.get()
  assert.equal(snapshot.bases['1M'], '2026-02-26')
  assert.equal(calls.filter(c => c.day === '20260227').length, 1)
  assert.deepEqual(snapshot.errors, { ETF: 'EMPTY', KRX: 'UPSTREAM' })
  const etf = snapshot.items.find(i => i.code === '0138A0')
  assert.equal(etf.returns['1M'], null)
  near(etf.returns['6M'], .01)
  const krx = snapshot.items.find(i => i.market === 'KRX')
  assert.equal(krx.excess['6M'], null)
  near(krx.excess['1M'], .20975)
})

test('optional API denial is isolated and checked once per KST day', async () => {
  let time = clock()
  const { feed, calls } = setup(({ market }) => {
    if (market === 'ETF' && time === clock()) return Response.json({ respCode: '403', respMsg: env.KRX_API_KEY })
  }, () => time)
  for (let i = 0; i < 2; i++) {
    const result = await feed.get()
    assert.equal(result.snapshot.errors.ETF, 'AUTH')
    assert.ok(result.snapshot.items.every(item => item.kind === 'index'))
    assert.ok(!JSON.stringify(result).includes(env.KRX_API_KEY))
    time += 6 * 3_600_000
  }
  assert.equal(calls.filter(c => c.market === 'ETF').length, 1)
  time = clock() + 86_400_000
  assert.ok((await feed.get()).snapshot.items.some(item => item.kind === 'etf'))
  assert.equal(calls.filter(c => c.market === 'ETF').length, 6)
})

test('missing credentials, malformed snapshots and upstream exceptions fail closed without secrets', async () => {
  let attempted = false
  const noKey = styleFeed({ env: {}, clock, fetchImpl: async () => { attempted = true } })
  assert.deepEqual(await noKey.get(), { snapshot: undefined, error: 'SETUP' })
  assert.equal(attempted, false)
  for (const change of [
    ({ rows }) => { rows.push(rows[0]) },
    ({ rows }) => { rows[0].BAS_DD = '20260101' },
    ({ rows }) => { rows[0].IDX_NM = env.KRX_API_KEY },
    ({ rows }) => { rows[0].IDX_NM = '<script>' },
    ({ rows }) => { rows[0].CLSPRC_IDX = '1,2.34' },
    ({ rows }) => { rows[0].FLUC_RT = 'N/A' },
    ({ rows }) => { rows.pop() },
    () => { throw new Error(env.KRX_API_KEY) },
    () => new Response(env.KRX_API_KEY, { status: 500 }),
  ]) assert.deepEqual(await setup(change).feed.get(), { snapshot: undefined, error: 'UPSTREAM' })
})

test('temporary failure preserves the last snapshot but revoked KOSPI permission clears it', async () => {
  let time = clock(), status = 200
  const { feed } = setup(() => status === 200 ? null : new Response(null, { status }), () => time)
  const { snapshot } = await feed.get()
  time += 6 * 3_600_000
  status = 503
  assert.deepEqual(await feed.get(), { snapshot, error: 'UPSTREAM' })
  time += 30 * 60_000
  status = 401
  assert.deepEqual(await feed.get(), { snapshot: undefined, error: 'AUTH' })
})

test('request budget, backoff and closed-session search are bounded', async () => {
  let time = clock()
  const { feed, calls } = setup(() => response([]), () => time)
  for (let i = 0; i < 20; i++) {
    const before = calls.length
    assert.equal((await feed.get()).snapshot, undefined)
    const after = calls.length
    assert.ok(after - before <= 10)
    await feed.get()
    assert.equal(calls.length, after)
    time += 30 * 60_000
  }
  assert.equal(calls.length, 128)
})

test('name-based screening labels preserve unknowns and distinguish value-up', () => {
  assert.equal(styleName('KRX 300'), '시장대표')
  assert.equal(styleName('코리아 밸류업 지수'), '밸류업')
  assert.equal(styleName('코스피 200 저변동성'), '저변동성')
  assert.equal(styleName('KOSPI 200 Equal Weight'), '동일가중')
  assert.equal(styleName('미분류'), '기타')
})

for (const { path, provider, prop, relay } of [
  { path: '/api/styles', provider: styleFeed, prop: 'styles', relay: proxy },
  { path: '/api/style-history', provider: styleHistory, prop: 'history', relay: historyProxy },
]) {
  test(path + ' permits owner-triggered collection and blocks anonymous access to cached data', async t => {
    const { feed, calls } = setup(undefined, clock, provider)
    const password = 'test-only-owner-password'
    const server = await app({
      env: { ...env, PORT_PASSWORD: password, RENDER: 'true' }, [prop]: feed,
      load: async now => ({ asOf: '2026-03-31', source: 'KRX', fetchedAt: now.toISOString(), stocks: [{ close: 100 }] }),
    })
    t.after(() => server.emit('close'))
    async function request(method, url, cookie = '', body = '') {
      const req = Object.assign(Readable.from([Buffer.from(body)]), {
        method, url, headers: { cookie, 'content-type': 'application/json' }, socket: { remoteAddress: '127.0.0.1' },
      })
      const res = {
        headers: {},
        setHeader(name, value) { this.headers[name.toLowerCase()] = value },
        writeHead(status) { this.status = status },
        end(raw) { this.data = JSON.parse(raw) },
      }
      await server.listeners('request')[0](req, res)
      assert.equal(res.headers['cache-control'], 'private, no-store')
      for (const secret of [password, env.KRX_API_KEY]) assert.ok(!JSON.stringify(res).includes(secret))
      return res
    }
    for (const cookie of ['', 'port_sid=invalid']) {
      const reply = await request('GET', path, cookie)
      assert.equal(reply.status, 401)
      assert.deepEqual(reply.data, { error: 'LOGIN' })
    }
    const login = await request('POST', '/api/market', '', JSON.stringify({ password }))
    assert.equal(login.status, 200)
    const cookie = login.headers['set-cookie'].split(';')[0]
    for (const method of ['POST','DELETE']) assert.equal((await request(method, path, cookie)).status, 405)
    assert.equal(calls.length, 0)
    const reply = await request('GET', path, cookie)
    assert.equal(reply.status, 200)
    assert.equal(reply.data.source, 'KRX')
    assert.equal(reply.data.warning, null)
    if (provider === styleHistory) {
      assert.equal(reply.data.months.length, 12)
      assert.equal(calls.length, 36)
    } else {
      assert.equal(reply.data.items.length, 6)
      assert.equal(calls.length, 20)
    }
    assert.equal((await request('GET', path)).status, 401)
  })

  test(path + ' proxy accepts GET only, strips unrelated cookies and never forwards query overrides', async t => {
    const original = process.env.RENDER_ORIGIN
    t.after(() => {
      if (original === undefined) delete process.env.RENDER_ORIGIN
      else process.env.RENDER_ORIGIN = original
    })
    process.env.RENDER_ORIGIN = 'https://test-port.onrender.com'
    const calls = []
    t.mock.method(globalThis, 'fetch', async (url, options) => {
      calls.push({ url, options })
      return Response.json({ source: 'KRX' })
    })
    async function request(method) {
      const req = { method, headers: { cookie: 'a=private; port_sid=test; b=private' }, query: { source: 'arbitrary' } }
      const res = {
        headers: {},
        setHeader(name, value) { this.headers[name.toLowerCase()] = value },
        status(code) { this.code = code; return this },
        json(data) { this.data = data },
      }
      await relay(req, res)
      assert.equal(res.headers['cache-control'], 'private, no-store')
      return res
    }
    for (const method of ['POST','PUT','DELETE','HEAD']) assert.equal((await request(method)).code, 405)
    assert.equal(calls.length, 0)
    const reply = await request('GET')
    assert.equal(reply.code, 200)
    assert.deepEqual(reply.data, { source: 'KRX' })
    assert.equal(calls.length, 1)
    assert.equal(String(calls[0].url), 'https://test-port.onrender.com' + path)
    assert.equal(calls[0].options.headers.cookie, 'port_sid=test')
    assert.equal(calls[0].options.redirect, 'error')
    assert.equal(calls[0].options.method, 'GET')
  })
}

test('scheduled and owner reads share one update and log aggregates only',async()=>{
  const events=[]
  const feed=styleFeed({env,clock,log:(...args)=>events.push(args),fetchImpl:async endpoint=>{
    const url=new URL(endpoint),market=paths[url.pathname]
    if(market==='ETF')return new Response('do not log this body',{status:403})
    return response(fixture(url.searchParams.get('basDd'),market))
  }})
  const [warm,owner]=await Promise.all([feed.get(),feed.get()])
  assert.equal(warm.snapshot,owner.snapshot)
  await feed.get()
  assert.deepEqual(events,[['style_snapshot','2026-03-31','KOSPI=2','KOSDAQ=1','KRX=1','ETF=0-AUTH','full=4']])
})

test('monthly history progresses by 12 closed KST months, filters sectors, shares calls and bridges batches', async () => {
  let time = Date.parse('2026-12-31T14:59:59Z'), busy = 0, peak = 0
  const { feed, calls } = setup(async ({ day, market, rows }) => {
    peak = Math.max(peak, ++busy)
    await Promise.resolve()
    busy--
    if (market === 'KOSPI' && day === '20251231') return response([])
    rows.push({ ...rows[0], IDX_NM: '코스피 200 금융' })
    return response(rows)
  }, () => time, styleHistory)
  assert.equal(calls.length, 0)
  const [first, concurrent] = await Promise.all([feed.get(), feed.get()])
  assert.equal(first.error, null)
  assert.equal(first.snapshot.months, concurrent.snapshot.months)
  assert.equal(first.snapshot.complete, false)
  assert.equal(first.snapshot.loaded, 12)
  assert.equal(first.snapshot.total, 132)
  assert.equal(first.snapshot.start, '2015-12')
  assert.equal(first.snapshot.end, '2026-11')
  assert.equal(first.snapshot.months[0].asOf, '2025-12-30')
  assert.equal(first.snapshot.months[0].items[0].return, null)
  assert.equal(first.snapshot.retryAfterMs, 1500)
  assert.equal(calls.length, 37)
  for (const { day, market, url, options } of calls) {
    assert.ok(['KOSPI', 'KOSDAQ', 'KRX'].includes(market))
    assert.equal(url.origin, 'https://data-dbg.krx.co.kr')
    assert.equal(options.headers.AUTH_KEY, env.KRX_API_KEY)
    assert.equal(options.redirect, 'error')
    assert.ok(day < '20261201')
    if (day === '20251231') assert.equal(market, 'KOSPI')
  }
  // A caller cannot override the chosen markets, dates, cooldown or quota.
  await feed.get({ source: 'ETF', force: true, month: '1900-01' })
  assert.equal(calls.length, 37)
  assert.ok(peak <= 2)
  const march = first.snapshot.months.find(row => row.month === '2026-03')
  assert.equal(march.items.length, 4)
  const krx = march.items.find(i => i.market === 'KRX')
  near(krx.return, .26)
  near(krx.excess, .20975)
  assert.deepEqual(Object.keys(krx).sort(), ['close','code','excess','market','name','return','style'])
  // KST rolls into January. Only the new completed month and older gaps load.
  time += 2000
  let state = (await feed.get()).snapshot
  assert.equal(state.end, '2026-12')
  assert.equal(state.total, 133)
  assert.equal(state.loaded, 24)
  near(state.months.find(m => m.month === '2025-12').items[0].return, 0)
  for (let i = 0; i < 10; i++) {
    time += 1500
    state = (await feed.get()).snapshot
  }
  assert.equal(state.loaded, 133)
  assert.equal(state.complete, true)
  assert.equal(state.retryAfterMs, 0)
  assert.equal(state.months[0].month, '2015-12')
  assert.equal(state.months[0].items[0].excess, null)
  assert.equal(state.months.at(-1).month, '2026-12')
  assert.equal(calls.length, 133 * 3 + 1)
  assert.equal(new Set(calls.map(c => c.market + c.day)).size, calls.length)
  time += 60_000
  await feed.get()
  assert.equal(calls.length, 133 * 3 + 1)
})

test('monthly gaps do not create multi-month returns, retry repairs only missing series', async () => {
  let time = clock(), outage = true
  const { feed, calls } = setup(({ day, market }) => {
    if (outage && market === 'KRX' && day === '20260227') return response([])
  }, () => time, styleHistory)
  const first = await feed.get()
  assert.equal(first.error, 'EMPTY')
  assert.equal(first.snapshot.errors.KRX, 'EMPTY')
  assert.equal(first.snapshot.retryAfterMs, 60_000)
  const march = first.snapshot.months.at(-1)
  assert.equal(march.items.find(i => i.market === 'KRX').return, null)
  near(march.items.find(i => i.market === 'KOSDAQ').return, .26)
  time += 60_000
  outage = false
  const next = await feed.get()
  assert.equal(next.error, null)
  assert.equal(calls.filter(c => c.day === '20260227' && c.market === 'KOSPI').length, 1)
  assert.equal(calls.filter(c => c.day === '20260227' && c.market === 'KRX').length, 2)
  near(next.snapshot.months.at(-1).items.find(i => i.market === 'KRX').excess, .20975)
})

test('history rejects malformed or denied series and never leaks credentials or stale unauthorized results', async () => {
  let time = clock(), issue = null
  const { feed, calls } = setup(({ market, rows }) => {
    if (issue === 'error' && market === 'KOSPI') throw Error(env.KRX_API_KEY)
    if (issue === 'date' && market === 'KOSPI') rows[0].BAS_DD = '20140101'
    if (issue === market) return Response.json({ respCode: '401', respMsg: env.KRX_API_KEY })
  }, () => time, styleHistory)
  const first = await feed.get()
  for (issue of ['error', 'date']) {
    time += 60_000
    const stale = await feed.get()
    assert.equal(stale.error, 'UPSTREAM')
    assert.deepEqual(stale.snapshot.months, first.snapshot.months)
    assert.equal(stale.snapshot.fetchedAt, first.snapshot.fetchedAt)
    assert.ok(!JSON.stringify(stale).includes(env.KRX_API_KEY))
  }
  time += 60_000
  issue = 'KOSDAQ'
  const partial = await feed.get()
  assert.equal(partial.snapshot.errors.KOSDAQ, 'AUTH')
  assert.ok(partial.snapshot.months.every(m => m.items.every(i => i.market !== 'KOSDAQ')))
  assert.equal(calls.filter(c => c.market === 'KOSDAQ').length, 13)
  time += 60_000
  issue = 'KOSPI'
  assert.deepEqual(await feed.get(), { snapshot: undefined, error: 'AUTH' })
  assert.deepEqual(await feed.get(), { snapshot: undefined, error: 'AUTH' })
  assert.deepEqual(await styleHistory({ env: {} }).get(), { snapshot: undefined, error: 'SETUP' })
})

test('monthly feed stops at batch and day limits, including holidays and rate limits', async () => {
  let time = clock()
  const { feed, calls } = setup(() => response([]), () => time, styleHistory)
  for (let i = 0; i < 18; i++) {
    const before = calls.length
    const result = await feed.get()
    assert.equal(result.snapshot, undefined)
    assert.ok(calls.length - before <= 48)
    time += 60_000
  }
  assert.equal(calls.length, 600)
  assert.equal((await feed.get()).error, 'LIMIT')
  const capped = setup(() => new Response(null, { status: 429 }), () => time, styleHistory)
  assert.equal((await capped.feed.get()).error, 'LIMIT')
  time += 3_600_000
  await capped.feed.get()
  assert.equal(capped.calls.length, 1)
  time += 86_400_000
  await capped.feed.get()
  assert.equal(capped.calls.length, 2)
})

test('large synthetic 132-month history fits the private proxy and decodes losslessly', async () => {
  let now = Date.parse('2026-12-30T08:00:00Z')
  const { feed } = setup(({ day, market }) => {
    const rows = Array.from({ length: 80 }, (_, i) => ({
      BAS_DD: day, IDX_NM: market + ' 저변동성 ' + (i + 1),
      CLSPRC_IDX: String(2310.23 + (i * 712 + Number(day)) % 5427),
    }))
    if (market === 'KOSPI') rows.push({ BAS_DD: day, IDX_NM: '코스피', CLSPRC_IDX: String(1931.04 + Number(day) % 2029) })
    return response(rows)
  }, () => now, styleHistory)
  let snapshot
  for (let i = 0; i < 11; i++) {
    snapshot = (await feed.get()).snapshot
    assert.ok(Buffer.byteLength(JSON.stringify({ ...snapshot, warning: null })) < 4_500_000)
    now += 2000
  }
  assert.equal(snapshot.complete, true)
  assert.equal(snapshot.months.length, 132)
  assert.equal(snapshot.catalog.length, 241)
  assert.equal(snapshot.months[0].items[0][2], null)
  const decode = month => month.items.map(([i, close, value, excess]) =>
    ({ ...snapshot.catalog[i], close, return: value, excess }))
  const current = decode(snapshot.months.at(-1)), prior = decode(snapshot.months.at(-2))
  assert.equal(current.length, 241)
  const ref = current.find(item => item.name === '코스피')
  assert.equal(current[0].name, 'KOSPI 저변동성 1')
  near(current[0].return, current[0].close / prior[0].close - 1)
  near(current[0].excess, current[0].return - ref.return)
})

test('new KST day revalidates a complete archive and retries failed checks without discarding the last good data', async () => {
  let time = Date.parse('2016-02-01T00:00Z'), down = false
  const { feed, calls } = setup(() => down ? new Response(null, { status: 503 }) : null, () => time, styleHistory)
  const good = await feed.get()
  assert.equal(good.snapshot.complete, true)
  assert.equal(good.snapshot.total, 2)
  down = true
  time += 86_400_000
  const stale = await feed.get()
  assert.equal(stale.error, 'UPSTREAM')
  assert.deepEqual(stale.snapshot.months, good.snapshot.months)
  assert.equal(stale.snapshot.retryAfterMs, 60_000)
  down = false
  time += 60_000
  const recovered = await feed.get()
  assert.equal(calls.length, 10)
  assert.equal(recovered.error, null)
  assert.equal(recovered.snapshot.complete, true)
})
