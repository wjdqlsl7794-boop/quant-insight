// The dashboard uses public-domain H.15 series. Regime inputs also cite
// the St. Louis Fed for its three Treasury spreads (citation required).
const FRED = 'https://fred.stlouisfed.org/'
const ECOS = 'https://ecos.bok.or.kr/'
const TREASURY = 'https://home.treasury.gov/resource-center/data-chart-center/interest-rates/'
const US = [
  {id:'DGS10', label:'미 국채 10년', field:'BC_10YEAR'},
  {id:'DGS2', label:'미 국채 2년', field:'BC_2YEAR'},
  {id:'DFF', label:'미 연방기금 실효금리'}
]
const KR = [
  {table:'722Y001', id:'0101000', label:'한국은행 기준금리'},
  {table:'817Y002', id:'010200000', label:'국고채 3년', digits:3},
  {table:'731Y001', id:'0000001', label:'원/달러 매매기준율', unit:'원'}
]
const MAX_BYTES = 512 * 1024
const iso = ms => new Date(ms).toISOString().slice(0,10)
const compact = date => date.replaceAll('-','')
function period(now) {
  const kst = now.getTime() + 9 * 3600000
  return {start:iso(kst - 30 * 86400000), end:iso(kst)}
}
function fail(code) { throw Object.assign(new Error(code), {code}) }

// Neither provider errors nor exception messages are safe to expose. Keys occur in URLs.
async function download(fetchImpl, url, accept='application/json') {
  let response, text
  try {
    response = await fetchImpl(url, {
      redirect:'error', credentials:'omit', cache:'no-store',
      signal:AbortSignal.timeout(6000), headers:{Accept:accept}
    })
  } catch { fail('UPSTREAM') }
  if (response.status===429) fail('LIMIT')
  if ([401,403].includes(response.status)) fail('AUTH')
  if (response.redirected || !response.ok) {
    if (response.status===400 && url.startsWith('https://api.stlouisfed.org/')) {
      try { text=await response.text() } catch { fail('UPSTREAM') }
      if (/api_key|api key/i.test(text)) fail('AUTH')
    }
    fail('UPSTREAM')
  }
  if (Number(response.headers?.get('content-length'))>MAX_BYTES) fail('INVALID')
  try { text=await response.text() } catch { fail('UPSTREAM') }
  if (!text || text.length>MAX_BYTES) fail('INVALID')
  if (accept!=='application/json') return text
  try { return JSON.parse(text) } catch { fail('INVALID') }
}

function latest({label, digits=2, unit='%'}, url, rows, {start,end}) {
  const points = new Map()
  for (const [date,raw] of rows) {
    if (typeof date!=='string' || !/^20\d\d-\d\d-\d\d$/.test(date) ||
        !Number.isFinite(Date.parse(date)) || iso(Date.parse(date))!==date || date>end) fail('INVALID')
    if (date<start || raw==null || raw==='.' || raw==='') continue
    if (!['number','string'].includes(typeof raw) ||
        !/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(String(raw))) fail('INVALID')
    const number=Number(String(raw).replaceAll(',',''))
    if (!Number.isFinite(number) || Math.abs(number)>1e6 || points.has(date)) fail('INVALID')
    points.set(date,number.toLocaleString('ko-KR',{minimumFractionDigits:digits,maximumFractionDigits:digits})+unit)
  }
  const [date,prior]=Array.from(points.keys()).sort().reverse()
  if (!date) fail('EMPTY')
  return {label, value:points.get(date), date, url, ...(prior && {prev:points.get(prior)})}
}

function result(source, mode, url, credit, items) {
  return {source,mode,url,credit,items,asOf:items.map(i=>i.date).sort().at(-1)}
}

async function fredCsv(fetchImpl, range, series) {
  // The download endpoint needs one start date per series. Mixed frequencies return ZIP.
  const ids=series.map(s=>s.id).join(',')
  const url=FRED+'graph/fredgraph.csv?id='+ids+'&cosd='+series.map(()=>range.start).join(',')
  const text=await download(fetchImpl,url,'text/csv')
  const [header,...rows]=text.trim().split(/\r?\n/).map(line=>line.split(',').map(v=>v.trim().replace(/^"|"$/g,'')))
  if (!['observation_date','DATE'].includes(header[0]) || rows.some(r=>r.length!==header.length)) fail('INVALID')
  return series.map(s=>{
    const col=header.indexOf(s.id)
    if (col<1) fail('INVALID')
    return latest(s,FRED+'series/'+s.id,rows.map(row=>[row[0],row[col]]),range)
  })
}

// Independent US Treasury feed when FRED's public download is unavailable.
// Treasury does not publish DFF. Do not present these rates as FRED observations.
async function treasuryFeed(fetchImpl, range) {
  const url=TREASURY+'TextView?type=daily_treasury_yield_curve'
  const month=compact(range.end).slice(0,6)
  const previous=compact(iso(Date.parse(range.end.slice(0,8)+'01')-86400000)).slice(0,6)
  const entries=[]
  for (const yyyymm of [month,previous]) {
    const xml=await download(fetchImpl,TREASURY+'pages/xml?data=daily_treasury_yield_curve&field_tdr_date_value_month='+yyyymm,'application/xml')
    if (!/<feed\b/.test(xml) || !xml.includes('</feed>')) fail('INVALID')
    entries.push(...xml.match(/<entry\b[^>]*>[\s\S]*?<\/entry>/g) ?? [])
    if (entries.length>=2) break
  }
  const items=US.filter(s=>s.field).map(s=>{
    const pattern=new RegExp('<d:'+s.field+'\\b[^>]*>([-.\\d]+)</d:'+s.field+'>')
    return latest(s,url,entries.map(entry=>[
      entry.match(/<d:NEW_DATE\b[^>]*>(\d{4}-\d{2}-\d{2})/)?.[1],
      entry.match(pattern)?.[1]
    ]),range)
  })
  return result('미국 재무부','feed',url,'U.S. Department of the Treasury · FRED 공개 다운로드 지연으로 국채 수익률만 표시',items)
}

export async function fetchFred({env={},fetchImpl=globalThis.fetch,now=new Date()}={}) {
  const key=env.FRED_API_KEY?.trim()
  const range=period(now)
  const credit='Board of Governors of the Federal Reserve System (US) via FRED, Federal Reserve Bank of St. Louis'
  if (!key) {
    let items
    try { items=await fredCsv(fetchImpl,range,US.slice(0,2)) }
    catch { return treasuryFeed(fetchImpl,range) }
    // DFF uses a seven-day calendar. Preserve verified yields if this download fails.
    await new Promise(resolve=>setTimeout(resolve,1000))
    try { items.push(...await fredCsv(fetchImpl,range,US.slice(2))) }
    catch { return result('FRED','feed',FRED,credit+' · 연방기금 실효금리 수신 지연',items) }
    return result('FRED','feed',FRED,credit,items)
  }
  if (!/^[a-z0-9]{32}$/.test(key)) fail('AUTH')
  const items=await Promise.all(US.map(async s=>{
    const query=new URLSearchParams({
      series_id:s.id, api_key:key, file_type:'json', sort_order:'desc',
      observation_start:range.start, observation_end:range.end, limit:'31'
    })
    const data=await download(fetchImpl,'https://api.stlouisfed.org/fred/series/observations?'+query)
    if (!Array.isArray(data?.observations)) fail('INVALID')
    return latest(s,FRED+'series/'+s.id,data.observations.map(row=>[row?.date,row?.value]),range)
  }))
  return result('FRED','api',FRED,credit+'. This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.',items)
}

const regimeIds=['T10Y2Y','T5YIE','T10YIE','FII10']
const regimeStart='2015-01-01'
const regimeCredit='Federal Reserve Bank of St. Louis (T10Y2Y, T5YIE, T10YIE) and Board of Governors of the Federal Reserve System (US) (FII10) via FRED. This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.'

function monthlyPoints(data,end) {
  const rows=data?.observations
  if (!Array.isArray(rows) || (data.count!=null && Number(data.count)!==rows.length)) fail('INVALID')
  const points=[]
  let prior=''
  for (const row of rows) {
    // FRED labels a monthly observation with the first of the month,
    // even when its value is the last available rate of that month.
    const date=row?.date
    if (typeof date!=='string' || !/^20\d\d-(0[1-9]|1[0-2])-01$/.test(date) ||
        date<regimeStart || date>end || date<=prior) fail('INVALID')
    prior=date
    if (row.value==='.') continue
    if (typeof row.value!=='string' || !/^[+-]?\d+(?:\.\d+)?$/.test(row.value) ||
        Math.abs(Number(row.value))>100) fail('INVALID')
    points.push({month:date.slice(0,7),value:Number(row.value)})
  }
  if (!points.length) fail('EMPTY')
  return points
}

// Only finished US months. Keep rate levels in percent and curve in percentage
// points. Do not fill gaps or replace a failed series with a different measure.
export async function fetchRegime({env={},fetchImpl=globalThis.fetch,now=new Date()}={}) {
  const key=env.FRED_API_KEY?.trim()
  const us=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'numeric'})
  const parts=Object.fromEntries(us.formatToParts(now).map(p=>[p.type,p.value]))
  const end=iso(Date.UTC(+parts.year,+parts.month-1,0))
  const items=await Promise.all(regimeIds.map(async id=>{
    const url=FRED+'series/'+id
    try {
      if (!key) fail('KEY_REQUIRED')
      if (!/^[a-z0-9]{32}$/.test(key)) fail('AUTH')
      const query=new URLSearchParams({
        api_key:key, series_id:id, file_type:'json',
        // H.15 real yield is the native monthly average, not the last daily observation.
        ...(id==='FII10'?{}:{frequency:'m',aggregation_method:'eop'}),
        observation_start:regimeStart, observation_end:end, sort_order:'asc', limit:'1000'
      })
      const data=await download(fetchImpl,'https://api.stlouisfed.org/fred/series/observations?'+query)
      return {id,url,points:monthlyPoints(data,end)}
    } catch (err) {
      const error=['AUTH','KEY_REQUIRED','INVALID','EMPTY','LIMIT'].includes(err?.code)?err.code:'UPSTREAM'
      return {id,url,points:[],error}
    }
  }))
  return {source:'FRED',credit:regimeCredit,items}
}

export async function fetchEcos({env={},fetchImpl=globalThis.fetch,now=new Date()}={}) {
  const key=env.ECOS_API_KEY?.trim() || env.BOK_API_KEY?.trim()
  if (!key) fail('KEY_REQUIRED')
  if (!/^[a-z0-9]+$/i.test(key) || /^sample$/i.test(key)) fail('AUTH')
  const range=period(now)
  const items=await Promise.all(KR.map(async s=>{
    const path=['StatisticSearch',key,'json','kr',1,100,s.table,'D',compact(range.start),compact(range.end),s.id]
    const data=await download(fetchImpl,ECOS+'api/'+path.join('/'))
    const code=data?.RESULT?.CODE
    if (code==='INFO-100') fail('AUTH')
    if (code==='INFO-200') fail('EMPTY')
    if (code && code!=='INFO-000') fail('UPSTREAM')
    const rows=data?.StatisticSearch?.row
    if (!Array.isArray(rows)) fail('INVALID')
    const values=rows.map(row=>{
      if (row?.STAT_CODE!==s.table || row.ITEM_CODE1!==s.id || !/^\d{8}$/.test(row.TIME)) fail('INVALID')
      return [String(row.TIME).replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3'),row.DATA_VALUE]
    })
    return latest(s,ECOS+'#/SearchStat',values,range)
  }))
  return result('ECOS','api',ECOS,'한국은행 경제통계시스템 ECOS',items)
}
