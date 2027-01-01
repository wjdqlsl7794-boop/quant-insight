import {indexMonths,validateIndexMonths} from './public/index-strategies.js'
// Reviewed, public non-commercial feeds only. Never pass a credential or a user URL.
import {normalizePublic} from './open-feed.mjs'

const base='https://aikstockdata.com/data/public/'
export const url='https://aikstockdata.com/downloads/history'
export const license='https://aikstockdata.com/terms'
export const indexURL='https://aikstockdata.com/index-history'
const catalogURL=base+'index.json'
const bytes=2*1024*1024
const check=ok=>{if(!ok) throw Error('INVALID_MARKET_INPUT')}
const rawDay=date=>date.replaceAll('-','')
function iso(day) {
  check(typeof day==='string' && /^20\d{6}$/.test(day))
  const date=day.slice(0,4)+'-'+day.slice(4,6)+'-'+day.slice(6)
  check(new Date(date).toISOString().slice(0,10)===date)
  return date
}
async function read(fetchImpl,endpoint,signal,accept='application/json'){
  const r=await fetchImpl(endpoint,{headers:{Accept:accept},redirect:'error',credentials:'omit',
    signal:AbortSignal.any([signal,AbortSignal.timeout(5500)])})
  check(r.ok && !r.redirected && Number(r.headers?.get('content-length')??0)<bytes)
  const body=await r.text()
  check(body && Buffer.byteLength(body)<bytes)
  if(accept!=='application/json')return body
  const obj=JSON.parse(body)
  check(['aiksd-public-1.1','aiksd-public-1.2'].includes(obj?.license?.id))
  return obj
}
function csvRow(line){
  const fields=[]
  let field='',quoted=false
  for(let i=0;i<line.length;i++){
    const c=line[i]
    if(c==='"') {
      if(quoted && line[i+1]==='"'){field+='"';i++}
      else quoted=!quoted
    } else if(c===','&&!quoted){fields.push(field.trim());field=''}
    else field+=c
  }
  check(!quoted)
  fields.push(field.trim())
  return fields
}
// Aliases are the provider's Korean/FSC column names and documented English equivalents.
const headers={
  basDt:['basDt','기준일자','기준일','base_date_yyyymmdd','date'],
  srtnCd:['종목코드','srtnCd','code'],itmsNm:['종목명','itmsNm','name_ko'],
  mrktCtg:['mrktCtg','시장구분','시장','market'],clpr:['clpr','종가','close'],
  vs:['vs','대비','전일대비','등락','change'],fltRt:['fltRt','등락률','등락률(%)','change_pct'],
  trqu:['trqu','거래량','volume'],trPrc:['trPrc','거래대금','value_traded'],
  mrktTotAmt:['mrktTotAmt','시가총액','market_cap_krw']
}
export function archiveCSV(input,day,license,now) {
  const lines=input.replace(/^\uFEFF/,'').trim().split(/\r?\n/)
  check(lines.length<=10001)
  const labels=csvRow(lines.shift())
  const mapping=Object.entries(headers).map(([key,names])=>{
    const matches=labels.flatMap((label,i)=>names.includes(label)?[i]:[])
    check(matches.length===1)
    return [key,matches[0]]
  })
  const items=lines.map(line=>{
    const values=csvRow(line)
    check(values.length===labels.length)
    const row={}
    for(const [key,i] of mapping)row[key]=values[i]
    // Excel-friendly encodings of a six-character identifier, never a formula.
    const wrapped=/^(?:'([A-Z0-9]{6})|="([A-Z0-9]{6})")$/.exec(row.srtnCd)
    if(wrapped)row.srtnCd=wrapped[1]||wrapped[2]
    row.basDt=row.basDt.replaceAll('-','')
    return row
  })
  return normalizePublic({license,items,basDt:day},now)
}
export function indexSeries(data,today){
  const s=data.series?.['코스피']
  check(s?.rows?.length>1 && s.n===s.rows.length && s.first===s.rows[0][0] && s.last===s.rows.at(-1)[0])
  let prior=''
  return s.rows.map(([raw,value])=>{
    const date=iso(raw)
    check(date>prior && date<=today && Number.isFinite(value) && value>0)
    prior=date
    return {date,value}
  })
}
export function newExtremes(data,asOf){
  const {n_high:up,n_low:down}=data?.highs_lows_52w||{}
  const n=data?.market_breadth?.total
  if(data?.quote_as_of!==rawDay(asOf) || ![up,down,n].every(x=>Number.isSafeInteger(x)&&x>=0)
    || n<2000 || n>10000 || up>n || down>n) return null
  return {high52Count:up,low52Count:down,universe52:n,high52:up/n,low52:down/n}
}

const cacheBySource=new WeakMap()
const extremeCache=new WeakMap()
// Summary filenames denote publication dates, not trading dates. Keep
// only validated aggregates for the matching internal quote_as_of.
async function loadExtremes({archive,dates,fetchImpl,signal,now,today}){
  const listed=archive?.today_available_dates
  if(!Array.isArray(listed)||listed.length>366||archive.today_json_pattern!==base+'daily/today_{YYYYMMDD}.json')return new Map()
  const datesToRead=[...new Set(listed.filter(day=>typeof day==='string'&&/^20\d{6}$/.test(day)&&day<=rawDay(today)))].sort().slice(-12)
  const queue=datesToRead.slice().reverse()
  const cache=extremeCache.get(fetchImpl)??new Map()
  extremeCache.set(fetchImpl,cache)
  for(const d of cache.keys())if(!datesToRead.includes(d))cache.delete(d)
  const fresh=new Map()
  async function worker(){
    while(queue.length&&!signal.aborted){
      const day=queue.shift(),prior=cache.get(day)
      if(prior&&+now>=prior.at&&+now-prior.at<21600000){fresh.set(day,prior);continue}
      try{
        const published=iso(day),result=await read(fetchImpl,base+'daily/today_'+day+'.json',signal)
        const date=iso(result.quote_as_of),metrics=newExtremes(result,date)
        if(date>published||!metrics||!dates.includes(date))continue
        const entry={at:+now,date,metrics}
        cache.set(day,entry)
        fresh.set(day,entry)
      }catch{}
    }
  }
  await Promise.all([worker(),worker()])
  const out=new Map()
  for(const day of datesToRead){
    const entry=fresh.get(day)
    if(entry)out.set(entry.date,entry.metrics)
  }
  return out
}
async function archive({fetchImpl,signal,snapshot,now,today,pricesOnly=false}){
  const catalog=await read(fetchImpl,catalogURL,signal)
  const archive=catalog.daily_archive
  const days=archive?.quotes_available_dates??archive?.patterns?.find(x=>x.key==='quotes_csv')?.available_dates
  check(Array.isArray(days)&&days.length>0&&days.length<=366)
  const dates=days.map(iso).filter(d=>d<=today).sort().slice(-30)
  check(new Set(dates).size===dates.length)
  const cache=cacheBySource.get(fetchImpl)??new Map()
  cacheBySource.set(fetchImpl,cache)
  for(const d of cache.keys())if(!dates.includes(d))cache.delete(d)
  const queue=dates.filter(d=>snapshot?.asOf!==d).reverse()
  const values=new Map()
  // Start at the newest end so a slow provider does not starve the previous-day weights.
  async function worker(){
    while(queue.length&&!signal.aborted){
      const date=queue.shift()
      const cached=cache.get(date)
      if(cached && now.getTime()-cached.time<21600000 && now.getTime()>=cached.time) {
        values.set(date,cached.value)
        continue
      }
      const day=rawDay(date)
      for(let attempt=0;attempt<2&&!signal.aborted;attempt++){
        try{
          const csv=await read(fetchImpl,base+'daily/quotes_'+day+'.csv',signal,'text/csv')
          const value=archiveCSV(csv,day,catalog.license,now)
          values.set(date,value)
          cache.set(date,{value,time:now.getTime()})
          break
        }catch(error){if(error?.message==='INVALID_MARKET_INPUT'||error?.code==='UPSTREAM')break}
      }
    }
  }
  const [extremes]=await Promise.all([pricesOnly?new Map():loadExtremes({archive,dates,fetchImpl,signal,now,today}),...Array.from({length:4},worker)])
  return {dates,values,extremes,published:catalog.generated_at??null}
}

const bls='https://www.bls.gov/schedule/news_release/'
const fomc='https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm'
// Tentative two-day meeting end dates per the 2026-12-30 Fed release. No projection beyond it.
const upcomingFomc=['2027-01-27','2027-03-17','2027-04-28','2027-06-09','2027-07-28','2027-09-15','2027-10-27','2027-11-17','2028-01-26']
export function calendar(ics,now){
  const local=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York'}).format(now)
  const events=upcomingFomc.map(date=>({label:'FOMC 회의 종료 예정',date,url:fomc}))
  const topics=[[/^Employment Situation\b/i,'미국 고용동향','empsit'],[/^Consumer Price Index\b/i,'미국 소비자물가','cpi'],
    [/^Producer Price Index\b/i,'미국 생산자물가','ppi'],[/^Job Openings and Labor Turnover\b/i,'미국 구인·이직','jolts']]
  for(const item of ics.replace(/\r?\n[ \t]/g,'').split('BEGIN:VEVENT').slice(1)){
    const record=item.split('END:VEVENT')[0]
    if(/^STATUS:CANCELLED/m.test(record))continue
    const subject=record.match(/^SUMMARY:(.+)/m)?.[1]??''
    const topic=topics.find(([pattern])=>pattern.test(subject))
    const t=record.match(/^DTSTART(?:;TZID=(?:"?America\/New_York"?|US\/Eastern|US-Eastern|Eastern Standard Time))?:(\d{8})T(\d{6})(Z?)\s*$/m)
    if(topic&&t)try{
      const d=iso(t[1])
      const date=t[3]?new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York'}).format(
        new Date(d+'T'+t[2].match(/../g).join(':')+'Z')):d
      if(!events.some(e=>e.date===date&&e.label===topic[1]))events.push({label:topic[1],date,url:bls+topic[2]+'.htm'})
    }catch{ /* Drop malformed schedule rows. */ }
  }
  return events.filter(e=>e.date>=local&&Date.parse(e.date)-Date.parse(local)<90*86400000)
    .sort((a,b)=>a.date.localeCompare(b.date)).slice(0,5)
}
export async function publicHistory({fetchImpl,now,today,snapshot}){
  const signal=AbortSignal.timeout(20000)
  const [quotes,indices,summary,ics]=await Promise.all([
    archive({fetchImpl,signal,snapshot,now,today}).catch(()=>null),
    read(fetchImpl,base+'market_index_history.json',signal).then(d=>{
      const kospi=indexSeries(d,today)
      // A missing or damaged secondary board must not take down KOSPI.
      try{
        const months=indexMonths(d,today)
        if(months?.length&&validateIndexMonths(months))return {kospi,indexMonths:months}
      }catch{}
      return {kospi}
    }).catch(()=>({kospi:[]})),
    read(fetchImpl,base+'today.json',signal).catch(()=>null),
    read(fetchImpl,bls+'bls.ics',signal,'text/calendar').catch(()=>'')
  ])
  return {quotes,...indices,summary,events:calendar(ics,now)}
}

// Price-only, non-commercial observations. Validation is identical to the market
// panel. Reject incomplete windows rather than joining across missing sessions.
export async function equityWindow(fetchImpl=fetch,now=new Date()){
  const signal=AbortSignal.timeout(50000),today=new Date(+now+32400000).toISOString().slice(0,10)
  const [panel,index]=await Promise.all([archive({fetchImpl,signal,now,today,pricesOnly:true}),
    read(fetchImpl,base+'market_index_history.json',signal).then(d=>indexSeries(d,today))])
  const {dates,values}=panel
  const span=index.filter(i=>i.date>=dates[0]&&i.date<=dates.at(-1))
  check(dates.length>=2&&span.length===dates.length)
  const days=dates.map((date,i)=>{
    const entry=values.get(date)
    check(entry?.source==='AIK'&&entry.asOf===date&&span[i].date===date)
    check(!i||Date.parse(date)-Date.parse(dates[i-1])<=14*86400000)
    return {date,kospi:span[i].value,stocks:entry.stocks.map(({code,name,market,close,cap,value,rate})=>({code,name,market,close,cap,value,rate}))}
  })
  return {source:'한국주식데이터 · 금융위원회 공공데이터포털',license,url,asOf:dates.at(-1),checkedAt:now.toISOString(),days}
}
