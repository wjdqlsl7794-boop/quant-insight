import test from 'node:test'
import assert from 'node:assert/strict'
import {benchmarkApi} from '../benchmark-status.mjs'
import {marketStore} from '../market-store.mjs'

const now = Date.parse('2027-01-01T11:00:00Z')
const sample = () => ({
  source: 'KRX', asOf: '2026-12-30', fetchedAt: '2027-01-01T10:00:00Z',
  stocks: [
    {market:'KOSPI', code:'0120G0', close:1234, cap:8901234},
    {market:'KOSPI', code:'000001', close:7777, cap:7800000},
    {market:'KOSDAQ', code:'031980', close:8000, cap:2400000}
  ]
})
const call = (fn, route='status', query='date=2026-12-30', method='GET') =>
  fn(method, '/api/benchmark/' + route, new URLSearchParams(query))

test('discloses only separately labeled source coverage, including alphanumeric KOSPI codes', () => {
  const fn = benchmarkApi(() => ({snapshot:sample()}), () => now)
  const {status, body} = call(fn)
  assert.equal(status,200)
  assert.equal(body.source_rows,2)
  assert.equal(body.trading_date,'2026-12-30')
  assert.equal(body.validation_status,'METHODOLOGY_MISMATCH')
  for (const key of ['universe_coverage','universe_count','total_market_cap_krw','weight_sum','snapshot_id','methodology_version']) assert.equal(body[key],null)
  for (const key of ['stocks', 'constituents', 'prices']) assert.equal(body[key],undefined)
  assert.doesNotMatch(JSON.stringify(body),/0120G0|8901234|7777/)
  assert.ok(body.blockers.includes('DISTRIBUTION_RIGHTS_UNVERIFIED'))
  for (const route of ['latest','constituents','snapshot']) {
    assert.equal(call(fn,route,route==='latest'?'':'date=2026-12-30').status,503)
  }
})

test('actual source date and stale/cold/malformed status survive exact-date queries', () => {
  let snapshot
  const fn = benchmarkApi(() => ({snapshot}), () => now)
  assert.equal(call(fn).body.validation_status,'BENCHMARK_UNAVAILABLE')
  snapshot=sample()
  assert.equal(call(fn,'status','date=2027-01-01').body.validation_status,'STALE_REFERENCE')
  snapshot={...snapshot,stocks:[...snapshot.stocks,snapshot.stocks[0]]}
  assert.ok(call(fn).body.blockers.includes('SOURCE_VALIDATION_FAILED'))
  snapshot={...sample(),fetchedAt:'2027-01-02T12:00:00Z'}
  assert.equal(call(fn).body.source_rows,null)
  snapshot={...sample(),source:'FSC'}
  assert.ok(!call(fn).body.blockers.includes('DISTRIBUTION_RIGHTS_UNVERIFIED'))
  assert.equal(call(fn).body.snapshot_id,null)
})

test('rejects wrong dates and methods, applies a bounded process-wide limit', () => {
  let millis = now
  const fn = benchmarkApi(() => ({}), () => millis)
  for (const q of ['date=2026-02-29','date=2026-04-31','date=','date=20261230','url=upstream','date=2026-12-30&date=2026-12-31']) assert.equal(call(fn,'status',q).status,400)
  assert.equal(call(fn,'snapshot','').status,400)
  assert.equal(call(fn,'status','','POST').status,405)
  assert.equal(call(fn,'missing','').status,404)
  for (let i=0;i<241;i++) call(fn,'health','')
  assert.equal(call(fn,'health','').status,429)
  millis+=60000
  assert.equal(call(fn,'health','').status,200)
})

test('reads reuse the existing private market cache and never trigger a provider call', async () => {
  let fetchCount=0
  const store=await marketStore({clock:()=>new Date(now),load:async()=>{fetchCount++;return sample()}})
  const fn=benchmarkApi(()=>store.peek(),()=>now)
  assert.equal(call(fn).body.source_rows,null)
  assert.equal(fetchCount,0)
  await store.get()
  assert.equal(fetchCount,1)
  assert.equal(call(fn).body.source_rows,2)
  assert.equal(call(fn).body.source_rows,2)
  assert.equal(fetchCount,1)
})
