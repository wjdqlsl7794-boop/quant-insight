// Only filing metadata is published. No report bodies, applicants or provider-supplied URLs.
const API = 'https://opendart.fss.or.kr/api/list.json'
const FEED = 'https://aikstockdata.com/data/public/disclosures.json'
const VIEWER = 'https://dart.fss.or.kr/dsaf001/main.do?rcpNo='
const day = ms => new Date(ms + 9 * 3600000).toISOString().slice(0,10)
function fail(code) { throw Object.assign(new Error(code), {code}) }

async function read(url, fetchImpl, max) {
  // Never propagate a fetch error containing the OpenDART query string.
  let response, body
  try {
    response = await fetchImpl(url, {
      credentials:'omit', redirect:'error', signal:AbortSignal.timeout(12000),
      headers:{Accept:'application/json'}
    })
  } catch { fail('UPSTREAM') }
  if (response.status === 429) fail('LIMIT')
  if ([401,403].includes(response.status)) fail('AUTH')
  if (!response.ok || response.redirected) fail('UPSTREAM')
  if (Number(response.headers?.get('content-length')) > max) fail('INVALID')
  try {
    if (response.body?.getReader) {
      const reader=response.body.getReader()
      const parts=[]
      let size=0
      while (true) {
        const {done,value}=await reader.read()
        if (done) break
        size+=value.byteLength
        if (size>max) { await reader.cancel(); fail('INVALID') }
        parts.push(value)
      }
      body=Buffer.concat(parts).toString('utf8')
    } else body=await response.text()
    if (body.length>max) fail('INVALID')
    return JSON.parse(body)
  } catch { fail('INVALID') }
}

function date(raw, ceiling) {
  if (typeof raw!=='string' || !/^20\d{6}$/.test(raw)) fail('INVALID')
  const iso=raw.slice(0,4)+'-'+raw.slice(4,6)+'-'+raw.slice(6)
  const ms=Date.parse(iso)
  if (!Number.isFinite(ms) || day(ms)!==iso || iso>ceiling) fail('INVALID')
  return iso
}

function title(raw, key) {
  if (typeof raw!=='string' || !raw.trim() || raw.length>400 ||
      /[<>\u0000-\u001f\ufffd]/.test(raw) || (key && raw.includes(key))) fail('INVALID')
  return raw.trim()
}

export async function fetchDart({env={},fetchImpl=globalThis.fetch,now=new Date()}={}) {
  const key=[env.DART_API_KEY,env.OPEN_DART_API_KEY,env.OPENDART_API_KEY]
    .find(k=>typeof k==='string' && k.trim())?.trim()
  const today=day(now.getTime())
  const start=day(now.getTime()-6*86400000)
  let rows, ceiling=today
  if (key) {
    if (!/^[a-zA-Z0-9]{40}$/.test(key)) fail('AUTH')
    const query=new URLSearchParams({
      crtfc_key:key, bgn_de:start.replaceAll('-',''), end_de:today.replaceAll('-',''),
      sort:'date', sort_mth:'desc', page_no:'1', page_count:'100'
    })
    const data=await read(API+'?'+query,fetchImpl,1024*1024)
    if (['010','011','012','901'].includes(data?.status)) fail('AUTH')
    if (['020','021'].includes(data?.status)) fail('LIMIT')
    if (data?.status==='013') fail('EMPTY')
    if (data?.status!=='000') fail('UPSTREAM')
    rows=data.list
  } else {
    const data=await read(FEED,fetchImpl,32*1024*1024)
    if (data?.license?.id!=='aiksd-public-1.1') fail('INVALID')
    ceiling=date(data.as_of,today)
    if (data.as_of_iso && data.as_of_iso!==ceiling) fail('INVALID')
    rows=data.events
  }
  if (!Array.isArray(rows) || rows.length>30000) fail('INVALID')
  const seen=new Set(), filings=[]
  for (const row of rows) {
    if (!row || typeof row!=='object') fail('INVALID')
    if (key ? !['Y','K'].includes(row.corp_cls) : !['KOSPI','KOSDAQ'].includes(row.market)) continue
    const id=row.rcept_no
    if (typeof id!=='string' || !/^\d{14}$/.test(id)) fail('INVALID')
    if (seen.has(id)) continue
    const received=date(row.rcept_dt,ceiling)
    if (key && received<start) fail('INVALID')
    seen.add(id)
    const item={
      label:title(key?row.corp_name:row.name,key),
      value:title(key?row.report_nm:row.title,key),
      date:received, url:VIEWER+id
    }
    // AIK ranks by its own score. Use receipt date and known KST time instead.
    const time=!key && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(row.receipt_time)?row.receipt_time:''
    filings.push({stamp:received+time,item})
  }
  if (!filings.length) fail('EMPTY')
  filings.sort((a,b)=>b.stamp.localeCompare(a.stamp))
  const items=filings.slice(0,10).map(f=>f.item)
  return {
    source:'DART', mode:key?'api':'feed', asOf:items[0].date, items,
    url:key?'https://dart.fss.or.kr/':'https://aikstockdata.com/downloads/disclosures',
    credit:key?'금융감독원 OpenDART':'한국주식데이터(aikstockdata.com) · 금융감독원 DART 주요 공시'
  }
}
