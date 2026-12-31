import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { app } from '../server.mjs'
import proxy from '../api/styles.js'
import { styleFeed } from '../style-feed.mjs'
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

function setup(change = () => null, time = clock) {
  const calls = []
  const feed = styleFeed({ env, clock: time, fetchImpl: async (endpoint, options) => {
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

test('only the authenticated owner can trigger the style feed and read its private response', async t => {
  const { feed, calls } = setup()
  const password = 'test-only-owner-password'
  const server = await app({
    env: { ...env, PORT_PASSWORD: password, RENDER: 'true' }, styles: feed,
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
    const reply = await request('GET', '/api/styles', cookie)
    assert.equal(reply.status, 401)
    assert.deepEqual(reply.data, { error: 'LOGIN' })
  }
  const login = await request('POST', '/api/market', '', JSON.stringify({ password }))
  assert.equal(login.status, 200)
  const cookie = login.headers['set-cookie'].split(';')[0]
  for (const method of ['POST','DELETE']) assert.equal((await request(method, '/api/styles', cookie)).status, 405)
  assert.equal(calls.length, 0)
  const reply = await request('GET', '/api/styles', cookie)
  assert.equal(reply.status, 200)
  assert.equal(reply.data.source, 'KRX')
  assert.equal(reply.data.warning, null)
  assert.equal(reply.data.items.length, 6)
  assert.equal(calls.length, 20)
  assert.equal((await request('GET', '/api/styles')).status, 401)
})

test('style proxy accepts GET only, strips unrelated cookies and never forwards query overrides', async t => {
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
    await proxy(req, res)
    assert.equal(res.headers['cache-control'], 'private, no-store')
    return res
  }
  for (const method of ['POST','PUT','DELETE','HEAD']) assert.equal((await request(method)).code, 405)
  assert.equal(calls.length, 0)
  const reply = await request('GET')
  assert.equal(reply.code, 200)
  assert.deepEqual(reply.data, { source: 'KRX' })
  assert.equal(calls.length, 1)
  assert.equal(String(calls[0].url), 'https://test-port.onrender.com/api/styles')
  assert.equal(calls[0].options.headers.cookie, 'port_sid=test')
  assert.equal(calls[0].options.redirect, 'error')
  assert.equal(calls[0].options.method, 'GET')
})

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
