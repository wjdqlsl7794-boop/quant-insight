import {createHash, timingSafeEqual} from 'node:crypto'
import {readKrxRows, fromFsc, MIN_ROWS} from './feed.mjs'
import {fscControl} from './benchmark-control.mjs'
import {fscAllBenchmark} from './benchmark-fsc-all.mjs'
import {krxAvailability} from './benchmark-availability.mjs'
import {marketDay} from './public/calendar-engine.js'

const METHOD = 'KRX_COMMON_V1'
const LICENSE = 'OWNER_SNAPSHOT_TRANSFER_STORAGE_DISPLAY'
const NON_ORDINARY = new Set(['우선주', '종류주권', '종류주', '신형우선주', '구형우선주'])
const EXCLUDED_GROUPS = new Set([
  '부동산투자회사', '사회간접자본투융자회사', '선박투자회사', '투자회사', '투자유한회사', '기업인수목적회사',
  '수익증권', '주식예탁증권', '외국주권', '외국주식예탁증권', '외국주식', '상장지수펀드',
  'ETF', 'ETN', '신주인수권증권', '신주인수권증서',
])
const privateRoutes = new Set(['snapshot','constituents','latest','validation','history','control','availability','fsc-kospi-all'])
const dateRoutes = new Set(['snapshot','constituents','validation','control','availability','fsc-kospi-all'])
const codePattern = /^[0-9A-Z]{6}$/
const compareCode = (a,b) => a.code < b.code ? -1 : a.code > b.code ? 1 : 0

function invalid(reason) {
  throw Object.assign(new Error(reason), {benchmarkReason: reason})
}

function isoDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const ms = Date.parse(s + 'T00:00:00Z')
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0,10) === s
}

function listedDate(s) {
  const match = /^(\d{4})([-/]?)(\d{2})\2(\d{2})$/.exec(s ?? '')
  return match && [match[1], match[3], match[4]].join('-')
}

function positiveWonOrShares(raw, reason) {
  if (!['number','string'].includes(typeof raw) ||
      !/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(String(raw))) invalid(reason)
  const n = Number(String(raw).replaceAll(',',''))
  if (!Number.isSafeInteger(n) || n <= 0) invalid(reason)
  return n
}

function indexRows(rows, codeField) {
  if (!Array.isArray(rows) || !rows.length) invalid('SOURCE_DATE_UNAVAILABLE')
  const map = new Map()
  for (const r of rows) {
    const code = r?.[codeField]
    if (typeof code !== 'string' || (!codePattern.test(code) || code === '000000')) invalid('INVALID_STOCK_CODE')
    if (map.has(code)) invalid('DUPLICATE_STOCK_CODE')
    map.set(code,r)
  }
  return map
}

// The master response identifies the issue by ISU_SRT_CD. ISU_CD in that response is
// the ISIN. Unlike daily prices, the master API binds the date in basDd, not in each row.
export function buildBenchmark({date, daily, master, masterDate, retrievedAt}) {
  if (!isoDate(date) || date !== masterDate) invalid('SOURCE_DATE_MISMATCH')
  const instant = Date.parse(retrievedAt)
  if (!Number.isFinite(instant) || new Date(instant + 9*3600000).toISOString().slice(0,10) < date)
    invalid('INVALID_RETRIEVAL_TIME')
  const basDd = date.replaceAll('-','')
  const quotes = indexRows(daily,'ISU_CD')
  const issues = indexRows(master,'ISU_SRT_CD')
  if (quotes.size !== issues.size) invalid('UNIVERSE_MISMATCH')
  if (quotes.size < MIN_ROWS.KOSPI) invalid('INCOMPLETE_SOURCE_COVERAGE')
  const rows = [], excluded = []
  let total = 0
  for (const [code,price] of quotes) {
    const issue = issues.get(code)
    if (!issue) invalid('UNIVERSE_MISMATCH')
    if (price.BAS_DD !== basDd || (issue.BAS_DD != null && issue.BAS_DD !== basDd))
      invalid('SOURCE_DATE_MISMATCH')
    if (price.MKT_NM !== 'KOSPI' || !['KOSPI','유가증권','유가증권시장'].includes(issue.MKT_TP_NM))
      invalid('SOURCE_MARKET_MISMATCH')
    const listed = listedDate(issue.LIST_DD)
    if (!isoDate(listed) || listed > date) invalid('INVALID_LISTING_DATE')
    const group = issue.SECUGRP_NM, kind = issue.KIND_STKCERT_TP_NM
    if (group !== '주권' || kind !== '보통주') {
      const reason = EXCLUDED_GROUPS.has(group) ? 'NON_EQUITY_GROUP' :
        group === '주권' && NON_ORDINARY.has(kind) ? 'NON_COMMON_CLASS' : null
      if (!reason) invalid('UNCLASSIFIED_SECURITY')
      excluded.push({code,reason})
      continue
    }
    const rawName = issue.ISU_ABBRV ?? issue.ISU_NM
    const name = typeof rawName === 'string' ? rawName.trim() : ''
    if (!name || name.length > 160 || /[<>\u0000-\u001f]/.test(name)) invalid('INVALID_ISSUE_NAME')
    const shares = positiveWonOrShares(price.LIST_SHRS,'INVALID_SHARE_COUNT')
    if (shares !== positiveWonOrShares(issue.LIST_SHRS,'INVALID_SHARE_COUNT')) invalid('SHARE_COUNT_CONFLICT')
    const close = positiveWonOrShares(price.TDD_CLSPRC,'INVALID_REGULAR_CLOSE')
    const cap = positiveWonOrShares(price.MKTCAP,'INVALID_MARKET_CAP')
    if (BigInt(close) * BigInt(shares) !== BigInt(cap)) invalid('CAP_UNIT_OR_VALUE_CONFLICT')
    // Suspended issues remain eligible while KRX publishes a valid official cap/close.
    // There is no volume filter or reconstruction from a different date.
    total += cap
    if (!Number.isSafeInteger(total)) invalid('CAP_OUT_OF_RANGE')
    rows.push({code, name, market_cap_krw:cap})
  }
  if (!rows.length) invalid('EMPTY_ELIGIBLE_UNIVERSE')
  rows.sort(compareCode)
  excluded.sort(compareCode)
  let weightSum = 0
  for (const row of rows) {
    row.weight_pct = 100 * (row.market_cap_krw / total)
    weightSum += row.weight_pct
  }
  if (Math.abs(weightSum - 100) > 1e-8) invalid('WEIGHT_SUM_MISMATCH')
  const canonical = [METHOD,date,rows.map(r=>[r.code,r.market_cap_krw]),excluded.map(r=>[r.code,r.reason])]
  return {
    schema_version:2, benchmark_type:'KRX_KOSPI_COMMON_MARKET_CAP', methodology_version:METHOD,
    snapshot_id:createHash('sha256').update(JSON.stringify(canonical)).digest('hex'),
    source:'KRX', market:'KOSPI', currency:'KRW', weight_unit:'PERCENT',
    trading_date:date, requested_date:date, retrieved_at:retrievedAt,
    validation_status:'VALIDATED_SAME_DATE', universe_count:rows.length,
    source_row_count:quotes.size, master_row_count:issues.size,
    total_market_cap_krw:total, weight_sum:100, rows, excluded,
  }
}

const errorReply = (status,reason) => ({status,body:{schema_version:2,error:reason,reason}})

function checkAccess(env, auth, requireKrxScope) {
  const token = env.BENCHMARK_SERVICE_TOKEN
  if (typeof token !== 'string' || !/^[A-Za-z0-9._~+/-]{32,512}={0,2}$/.test(token) ||
      Object.entries(env).some(([name,value]) => /(?:KEY|PASSWORD|TOKEN|SECRET)$/.test(name) &&
        name !== 'BENCHMARK_SERVICE_TOKEN' && value === token))
    return errorReply(503,'BENCHMARK_AUTH_NOT_CONFIGURED')
  const expected = Buffer.from('Bearer ' + token)
  const actual = Buffer.from(typeof auth === 'string' ? auth : '')
  if (actual.length !== expected.length || !timingSafeEqual(actual,expected)) return errorReply(401,'UNAUTHORIZED')
  if (requireKrxScope && env.KRX_BENCHMARK_LICENSE_SCOPE !== LICENSE) return errorReply(403,'LICENSE_SCOPE_UNVERIFIED')
  return null
}

// Trading and publication calendars can differ, notably at year-end. The clock
// establishes only an earliest possible release. In the absence of a confirmed
// later exchange session, the official FSC T+1 afternoon delivery itself must
// corroborate the KRX tables, including its verified, complete population.
function earliestBusinessDay(date) {
  const day = new Date(date + 'T00:00:00Z')
  let next, session
  do {
    day.setUTCDate(day.getUTCDate()+1)
    next = day.toISOString().slice(0,10)
    session = marketDay(next,'KR')
  } while (session === '주말' || session === '신정 휴장')
  return {next,session}
}
// Expected FSC delivery is an estimate. An observed complete earlier delivery still wins.
function expectedFscRelease(date) {
  const cursor=new Date(date+'T00:00:00Z')
  let next, label
  do {
    cursor.setUTCDate(cursor.getUTCDate()+1)
    next=cursor.toISOString().slice(0,10)
    label=marketDay(next,'KR')
  } while (label==='주말' || label.endsWith('휴장'))
  return next+'T13:00:00+09:00'
}
function publicationWindow(date, now, snapshot) {
  const today = new Date(now + 9*3600000).toISOString().slice(0,10)
  if (date >= today) return {error:'SESSION_NOT_CLOSED'}
  const {next,session} = earliestBusinessDay(date)
  const morning = Date.parse(next + 'T08:00:00+09:00')
  if (now < morning) return {error:'KRX_PUBLICATION_PENDING'}
  const asOf = snapshot?.asOf
  const observed = isoDate(asOf) && asOf >= next && asOf <= today &&
    ['KRX','FSC'].includes(snapshot.source) && Date.parse(snapshot.fetchedAt) <= now &&
    Date.parse(snapshot.fetchedAt) >= Date.parse(asOf+'T08:00:00+09:00') &&
    Array.isArray(snapshot.stocks) && snapshot.stocks.length >= MIN_ROWS.KOSPI &&
    snapshot.stocks.some(r=>r.market === 'KOSPI' && r.volume > 0 && r.close > 0)
  if (observed || session.endsWith('개장')) return {minimumReceipt:morning}
  const fscRelease = Date.parse(next + 'T13:00:00+09:00')
  return now >= fscRelease ? {minimumReceipt:fscRelease} : {error:'PUBLICATION_DAY_UNVERIFIED'}
}

export function benchmarkProvider({env, readCachedMarket, readComparisonMarket, fetchRows=readKrxRows, fetchControl=fromFsc, fetchImpl=globalThis.fetch, clock=Date.now}) {
  // Bounded process cache. Durable history is read back by the Sites consumer from its DB.
  const cache = new Map(), failures = new Map(), running = new Map(), history = []
  const independentControl = fscControl({env,fetchControl,fetchImpl,clock,minimumCount:MIN_ROWS.KOSPI})
  const fscAll = fscAllBenchmark({env,fetchControl,fetchImpl,clock})
  const auditKrx=krxAvailability({env,fetchRows,fetchImpl,clock})
  let minute = -1, starts = 0
  async function collect(date, key, minimumReceipt) {
    const day = date.replaceAll('-','')
    const results = await Promise.allSettled([
      fetchRows(fetchImpl,key,day,'stk_bydd_trd',{fullTable:true}), fetchRows(fetchImpl,key,day,'stk_isu_base_info',{fullTable:true}),
    ])
    for (const r of results) {
      if (r.status !== 'fulfilled') {
        const code = r.reason?.code
        invalid(code === 'AUTH' ? 'KRX_API_AUTH' : 'KRX_SOURCE_UNAVAILABLE')
      }
    }
    const value = buildBenchmark({date, daily:results[0].value, master:results[1].value, masterDate:date, retrievedAt:new Date(clock()).toISOString()})
    if (value.rows.some(row=>row.name.includes(key))) invalid('INVALID_ISSUE_NAME')
    const independentRead = readCachedMarket()?.snapshot
    if (independentRead?.source === 'KRX' && independentRead.asOf === date) {
      const universe = new Set(independentRead.stocks.filter(r=>r.market==='KOSPI').map(r=>r.code))
      if (universe.size !== value.source_row_count || [...value.rows,...value.excluded].some(r=>!universe.has(r.code)))
        invalid('CACHED_MARKET_COVERAGE_CONFLICT')
    }
    // The two KRX responses can both look internally consistent when the same
    // issues are missing. FSC's separately delivered full paginated table has an
    // explicit totalCount. Use only its KOSPI codes as a population control.
    let population
    const proof = independentRead?.populationControl
    if (independentRead?.source === 'FSC' && independentRead.asOf === date &&
        proof?.source === 'FSC_TOTAL_COUNT' && proof.day === day &&
        Number.isSafeInteger(proof.total) && Number.isSafeInteger(proof.kospi) &&
        proof.total >= proof.kospi && proof.kospi >= MIN_ROWS.KOSPI &&
        Date.parse(independentRead.fetchedAt) <= clock() &&
        Date.parse(independentRead.fetchedAt) >= minimumReceipt &&
        Array.isArray(independentRead.stocks)) {
      // Snapshots from QuantPort's FSC collector are emitted only after its
      // dated page loop accounts for every upstream totalCount row.
      const control = independentRead.stocks.filter(r=>r.market === 'KOSPI')
      population = new Set(control.map(r=>r.code))
      if (control.length !== proof.kospi || population.size !== control.length) invalid('UNIVERSE_CONTROL_MISMATCH')
    } else {
      const result = await independentControl(date,minimumReceipt)
      if (result.status !== 200) invalid(result.reason)
      population = result.codes
    }
    if (population.size !== value.source_row_count ||
        [...value.rows,...value.excluded].some(r=>!population.has(r.code))) invalid('UNIVERSE_CONTROL_MISMATCH')
    value.license_scope = LICENSE
    return value
  }
  async function get(date) {
    const now = clock()
    const publication = publicationWindow(date,now,readCachedMarket()?.snapshot)
    if (publication.error) return errorReply(409,publication.error)
    const key = env.KRX_API_KEY?.trim()
    if (!key) return errorReply(503,'KRX_API_KEY_MISSING')
    const cached = cache.get(date)
    if (cached && now - cached.time < 10 * 60000) return {status:200,body:cached.value}
    if (running.has(date)) return running.get(date)
    const last = failures.get(date)
    if (last && now-last.time < 60000) return last.reply
    const slot = Math.floor(now/60000)
    if (slot !== minute) { minute = slot; starts = 0 }
    if (running.size >= 3 || starts >= 12) return errorReply(429,'BENCHMARK_FETCH_LIMIT')
    starts++
    const pending = collect(date,key,publication.minimumReceipt).then(value=>{
      if (cached && cached.value.snapshot_id !== value.snapshot_id) invalid('SOURCE_REVISION_DETECTED')
      cache.delete(date)
      cache.set(date,{value,time:now})
      if (cache.size > 16) cache.delete(cache.keys().next().value)
      failures.delete(date)
      return {status:200,body:value}
    }).catch(e=>{
      const reply = errorReply(503,e.benchmarkReason ?? 'KRX_SOURCE_UNAVAILABLE')
      failures.set(date,{time:now,reply})
      if (failures.size > 32) failures.delete(failures.keys().next().value)
      return reply
    }).then(reply=>{
      history.unshift({requested_date:date, checked_at:new Date(clock()).toISOString(),
        status:reply.body.validation_status ?? reply.body.reason, snapshot_id:reply.body.snapshot_id ?? null})
      history.length = Math.min(history.length,64)
      return reply
    }).finally(()=>running.delete(date))
    running.set(date,pending)
    return pending
  }
  return async (method, path, query, auth) => {
    const route = path.slice('/api/benchmark/'.length)
    if (!privateRoutes.has(route)) return null
    const probe = method === 'HEAD' && route === 'snapshot'
    if (method !== 'GET' && !probe) return errorReply(405,'METHOD')
    const denied = checkAccess(env,auth,!['control','availability','fsc-kospi-all'].includes(route))
    if (denied) return denied
    const dated = dateRoutes.has(route)
    const auditKrxRows=route==='availability' && query.getAll('krx').length===1 && query.get('krx')==='1'
    if (Array.from(query.keys()).some(k=>(k!=='date' || !dated) && !(k==='krx' && auditKrxRows)) || query.getAll('date').length !== Number(dated))
      return errorReply(400,'INVALID_QUERY')
    if (probe) return isoDate(query.get('date')) ? {status:204,body:null} : errorReply(400,'INVALID_QUERY')
    if (route === 'fsc-kospi-all') {
      const date = query.get('date')
      if (!isoDate(date)) return errorReply(400,'INVALID_QUERY')
      const kst = new Date(clock()+9*3600000).toISOString()
      const today = kst.slice(0,10)
      const session = marketDay(date,'KR')
      if (date > today || (date === today && (kst.slice(11,16) < '15:30' ||
          session === '주말' || session.endsWith('휴장')))) return errorReply(409,'SESSION_NOT_CLOSED')
      return await fscAll(date, expectedFscRelease(date))
    }
    if (route === 'control' || route === 'availability') {
      const date = query.get('date'), now = clock()
      if (!isoDate(date)) return errorReply(400,'INVALID_QUERY')
      const today = new Date(now + 9*3600000).toISOString().slice(0,10)
      if (date >= today) return errorReply(409,'SESSION_NOT_CLOSED')
      const floor = Date.parse(earliestBusinessDay(date).next+'T13:00:00+09:00')
      if (route==='control' && now < floor) return errorReply(409,'FSC_PUBLICATION_PENDING')
      if (route==='availability' && (now-Date.parse(date+'T00:00:00+09:00'))>45*86400000)
        return errorReply(400,'INVALID_QUERY')
      const result = await independentControl(date,floor)
      const expected=expectedFscRelease(date)
      const waiting=result.reason==='UNIVERSE_CONTROL_EMPTY' && result.availability?.total===0 && now<Date.parse(expected)
      if (route==='availability') {
        const {codes,...technical}=auditKrxRows?await auditKrx(date):{}
        if(codes?.size && result.codes && technical.kospi?.wrong_date===0 && technical.kospi?.missing_date===0 &&
          technical.kospi?.wrong_market===0 && technical.kospi?.invalid_code===0 && technical.kospi?.duplicates===0){
          const overlap=[...codes].filter(code=>result.codes.has(code)).length
          technical.fsc_comparison={krx_only:codes.size-overlap,fsc_only:result.codes.size-overlap}
        }
        const krx=auditKrxRows?technical:null
        return {status:200,body:{requested_date:date,checked_at:new Date(clock()).toISOString(),
          expected_fsc_release:expected,fsc_status:waiting?'WAITING_FOR_PROVIDER_PUBLICATION':result.reason??'COMPLETE',
          fsc_receipt:result.receipt??result.summary?.receipt,fsc:result.availability??null,krx}}
      }
      if (waiting) return {status:409,body:{reason:'WAITING_FOR_PROVIDER_PUBLICATION',receipt:result.receipt,
        availability:result.availability,expected_fsc_release:expected}}
      if (result.status !== 200) {
        const reply = errorReply(result.status,result.reason)
        if (result.receipt) reply.body.receipt = result.receipt
        return reply
      }
      const market = readComparisonMarket?.()
      // Reconcile only the already-served market feed. This route never retrieves a
      // new KRX table, transfers constituents, or opens the licensed snapshot route.
      if (market?.source !== 'KRX' || market.asOf !== date || !Array.isArray(market.stocks))
        return {status:200,body:result.summary}
      const codes = market.stocks.filter(row=>row.market==='KOSPI').map(row=>row.code)
      const unique = new Set(codes)
      if (!unique.size || codes.some(code=>typeof code!=='string' || !codePattern.test(code))) return {status:200,body:result.summary}
      const overlap = [...unique].filter(code=>result.codes.has(code)).length
      const comparison = {krx_market_count:unique.size,krx_duplicates:codes.length-unique.size,
        krx_only:unique.size-overlap,fsc_only:result.codes.size-overlap}
      return {status:200,body:{...result.summary,market_code_comparison:comparison}}
    }
    if (route === 'history') return {status:200,body:{schema_version:2,scope:'PROCESS_CACHE',runs:history.slice()}}
    // The legacy market feed only supplies a confirmed discovery date for /latest.
    // A dated request always uses the two exact-date KRX endpoints, including after cold start.
    const dates = [readCachedMarket()?.snapshot?.asOf,...cache.keys()].filter(isoDate)
    const date = dated ? query.get('date') : dates.sort().at(-1)
    if (!isoDate(date)) return errorReply(dated ? 400 : 503,dated ? 'INVALID_QUERY' : 'LATEST_DATE_UNAVAILABLE')
    const result = await get(date)
    if (result.status !== 200 || route !== 'validation') return result
    const {rows,excluded,...summary} = result.body
    return {status:200,body:{...summary,excluded_count:excluded.length}}
  }
}
