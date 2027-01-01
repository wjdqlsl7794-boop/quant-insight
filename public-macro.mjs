// Separate from Frozen Model B: only the 4-way classifier is shared.
import {phase} from './public/regime-model.js'
import {KR_MODEL_ID} from './public/kr-model.js'
const DAY=86400000
const mean=xs=>xs.reduce((a,b)=>a+b,0)/xs.length
function variance(xs) {
  const mu=mean(xs)
  return mean(xs.map(x=>(x-mu)**2))
}
function zscore(xs) {
  const std=Math.sqrt(variance(xs))
  return std>1e-10 ? (xs.at(-1)-mean(xs))/std : null
}
function requireValid(condition,code='INVALID') {
  if(!condition) throw Object.assign(new Error(code),{code})
}
const iso=at=>new Date(at).toISOString().slice(0,10)
const localDay=(now,timeZone)=>new Intl.DateTimeFormat('sv-SE',{timeZone}).format(now)
const monthOf=d=>d.slice(0,7)
const shift=(month,n)=>iso(Date.UTC(+month.slice(0,4),+month.slice(5,7)-1+n,1)).slice(0,7)
const lastDay=month=>iso(Date.parse(shift(month,1)+'-01')-DAY)
const byDate=(a,b)=>a.date.localeCompare(b.date)
const isMonth=m=>typeof m==='string' && /^20\d\d-(0[1-9]|1[012])$/.test(m)
const finite=Number.isFinite
const oecdPath='https://sdmx.oecd.org/public/rest/data/OECD.SDD.STES,DSD_STES@DF_CLI/KOR.M.LI...AA...H'
const fredPath='https://api.stlouisfed.org/fred/series/observations'
const fredURL=id=>'https://fred.stlouisfed.org/series/'+id
const ecosPath='https://ecos.bok.or.kr/api/StatisticSearch'
const ecosURL='https://ecos.bok.or.kr/'
const kcsPath='https://apis.data.go.kr/1220000/prlstMmUtPrviExpAcrs/getPrlstMmUtPrviExpAcrs'
const kcsURL='https://www.data.go.kr/data/15157908/openapi.do'
const aikURL='https://aikstockdata.com/index-history'
const KR=[
  ['KR_CLI','OECD 한국 CLI','pt',oecdPath],['KOSPI','코스피 월간 수익률','%',aikURL],
  ['KCS_SEMI','반도체 수출 전년비','%',kcsURL],['CURVE_KR','국고채 3년 − CD 91일','%p',ecosURL]
]
const US=[
  ['INDPRO','산업생산 전년비','%',fredURL('INDPRO')],['PAYEMS','비농업 고용 전년비','%',fredURL('PAYEMS')],
  ['CURVE_US','미 국채 10년 − 2년','%p',fredURL('DGS10')],['BEI5','미국 5년 기대인플레이션','%p',fredURL('DGS5')],
  ['DFII10','미국 10년 실질금리','%',fredURL('DFII10')],['NFCI','시카고 연은 금융여건','σ',fredURL('NFCI')]
]
const specs={
  kr:{id:'KR_PUBLIC_REGIME_V1',inputs:KR,blockLabels:['선행지수','주식시장','반도체 수출','장단기금리차']},
  krProxy:{id:'KR_ECOS_VALUE_INDEX_V1',
    inputs:[KR[0],KR[1],['ECOS_SEMI','반도체 수출금액지수 전년비','%',ecosURL],KR[3]],
    blockLabels:['선행지수','주식시장','반도체 수출금액지수','장단기금리차']},
  us:{id:'US_PUBLIC_KALMAN_V1',inputs:US,blockLabels:['실물 경기','수익률곡선','기대인플레이션','실질금리','금융 여건']}
}
// Re-estimate R and Q using only the history available at this step.
// A new contiguous run starts from x0 = y0, P0 = R0 including its first update.
export function forwardKalman(signal) {
  const history=[],differences=[]
  let level=signal[0],p
  return signal.map((raw,i)=>{
    requireValid(finite(raw))
    if(i) differences.push(raw-history.at(-1))
    history.push(raw)
    const R=Math.max(i?variance(differences):0,.1*variance(history),1e-6)
    const Q=Math.max(.05*R,1e-7)
    p=(p??R)+Q
    const gain=p/(p+R)
    level+=gain*(raw-level)
    p*=1-gain
    return {level,R,Q,gain}
  })
}
// Inputs are monthly *transforms*, in the order above. Missing months and
// zero-variance columns invalidate the window rather than changing the weights.
export function fitPublicRegime(region,rows) {
  requireValid(Object.hasOwn(specs,region))
  const series=[],window=[]
  let prior='',segment=[]
  function finish() {
    if(!segment.length) return
    const states=region==='us'?forwardKalman(segment.map(r=>r.raw)):null
    segment.forEach((row,i)=>{
      Object.assign(row,states?.[i]??{level:row.raw})
      row.delta=i?row.level-segment[i-1].level:null
      row.regime=phase(row.level,row.delta)
      series.push(row)
    })
    segment=[]
  }
  for(const row of rows) {
    requireValid(isMonth(row.month)&&row.month>prior&&row.values.length===specs[region].inputs.length)
    if(prior && row.month!==shift(prior,1)) {window.length=0;finish()}
    prior=row.month
    if(!row.values.every(finite)) {window.length=0;finish();continue}
    window.push(row.values)
    if(window.length>36) window.shift()
    if(window.length<36) continue
    const z=row.values.map((_,i)=>zscore(window.map(values=>values[i])))
    if(!z.every(finite)) {finish();continue}
    const blocks=region==='us'?[mean(z.slice(0,2)),z[2],z[3],-z[4],-z[5]]:[...z]
    const contributions=blocks.map(x=>x/blocks.length)
    const raw=mean(blocks)
    segment.push({month:row.month,raw,blocks,contributions,z,...(finite(row.benchmark)?{benchmark:row.benchmark}:{})})
  }
  finish()
  return series
}

const toMap=rows=>new Map(rows.map(r=>[r.date,r.value]))
function transform(rows,lag) {
  const data=toMap(rows)
  return rows.flatMap(({date,value})=>{
    const base=data.get(shift(date,-lag))
    return base>0?[{date,value:100*(value/base-1)}]:[]
  })
}
function difference(a,b) {
  const m=toMap(b)
  return a.filter(p=>m.has(p.date)).map(p=>({date:p.date,value:p.value-m.get(p.date)}))
}
function monthly(rows,cutoff,mode='last') {
  const groups=new Map()
  for(const p of rows) {
    const key=monthOf(p.date)
    if(key>cutoff) continue
    if(!groups.has(key)) groups.set(key,[])
    groups.get(key).push(p)
  }
  const out=[]
  for(const [date,group] of groups) {
    // Count every Friday in a weekly NFCI month. For market rates, require
    // real month-end observations and reject sparse partial months.
    const last=group.at(-1)
    if(mode==='week') {
      const expected=Array.from({length:+lastDay(date).slice(-2)},(_,i)=>date+'-'+String(i+1).padStart(2,'0'))
        .filter(d=>new Date(d).getUTCDay()===5)
      if(group.length!==expected.length||group.some((p,i)=>p.date!==expected[i])) continue
    } else if(group.length<10||Date.parse(lastDay(date))-Date.parse(last.date)>7*DAY) continue
    out.push({date,value:mode==='last'?last.value:mean(group.map(p=>p.value))})
  }
  return out
}
function spreadAtMonthEnd(a,b,cutoff) {
  const dates=rows=>new Map(rows.map(p=>[monthOf(p.date),p.date]))
  const x=dates(a),y=dates(b)
  return monthly(difference(a,b),cutoff).filter(p=>x.get(p.date)===y.get(p.date))
}
function makeRisk(id,label,unit,url,rows,today,source) {
  const weekly=id==='NFCI',window=weekly?52:252
  const last=rows.at(-1),prior=weekly?null:rows.at(-2),week=rows.at(weekly?-2:-6)
  if(!last) return null
  const {value,date}=last
  const month=shift(monthOf(date),-1)
  const target=month+'-'+String(Math.min(+date.slice(-2),+lastDay(month).slice(-2))).padStart(2,'0')
  const base=rows.findLast(p=>p.date<=target && Date.parse(target)-Date.parse(p.date)<=7*DAY)
  const rate=unit.startsWith('%')
  const pct=p=>!rate&&!weekly&&p?.value>0?100*(value/p.value-1):null
  return {id,label,unit,url,source,value,date,change:prior?value-prior.value:null,changePct:pct(prior),
    frequency:weekly?'W':'D',zWindow:window,
    weekChange:week?value-week.value:null,weekChangePct:pct(week),weekDate:week?.date??null,
    monthChange:base?value-base.value:null,monthChangePct:pct(base),monthDate:base?.date??null,
    changeUnit:rate?'%p':unit,z:rows.length>=window?zscore(rows.slice(-window).map(p=>p.value)):null,
    stale:Date.parse(today)-Date.parse(date)>(weekly?16:7)*DAY}
}
function validate(rows,start,end,low,high,monthly=false) {
  const seen=new Set(),out=[]
  for(const {date,value} of rows) {
    requireValid((monthly?isMonth(date):/^20\d\d-\d\d-\d\d$/.test(date)&&finite(Date.parse(date))&&iso(date)===date)
      &&date>=start&&date<=end&&!seen.has(date))
    seen.add(date)
    if(value==null || value==='.' || value==='') continue
    requireValid(['number','string'].includes(typeof value)&&/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(String(value)))
    const n=Number(String(value).replaceAll(',',''))
    requireValid(finite(n)&&n>=low&&n<=high)
    out.push({date,value:n})
  }
  requireValid(out.length,'EMPTY')
  return out.sort(byDate)
}
async function read(fetchImpl,url,accept='application/json',timeout=8500) {
  const response=await fetchImpl(url,{headers:{Accept:accept},redirect:'error',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(timeout)})
  requireValid(response.status!==429,'LIMIT')
  requireValid(![401,403].includes(response.status),'AUTH')
  if(!response.ok||response.redirected) throw Object.assign(new Error('UPSTREAM'),{code:'UPSTREAM',http:response.status})
  requireValid(Number(response.headers?.get('content-length')??0)<4500000)
  const body=await response.text()
  requireValid(body.length<4500000)
  if(accept!=='application/json') return body
  try {return JSON.parse(body)} catch {requireValid(false)}
}
const fred={
  INDPRO:['산업생산','M',1,1000],PAYEMS:['비농업 고용','M',1000,1000000],NFCI:['시카고 연은 금융여건','W',-20,20],
  DGS10:['미 국채 10년'],DGS2:['미 국채 2년'],DGS5:['미 국채 5년'],DFII5:['미 실질금리 5년'],DFII10:['미 실질금리 10년'],
  DTWEXBGS:['미 무역가중 달러','D',1,500],DCOILWTICO:['WTI 현물','D',-100,500],DCPF3M:['미 AA 금융 CP 3개월'],DTB3:['미 재정증권 3개월'],
  DEXKOUS:['원/달러 뉴욕 정오','D',1,10000]
}
const cliId='KORLOLITOAASTSAM'
const fredCSV='https://fred.stlouisfed.org/graph/fredgraph.csv'
const descriptor=id=>id===cliId?['OECD 한국 CLI','M',50,150]:fred[id]
function fredRows(id,observations,start,end) {
  const [,freq='D',low=-30,high=50]=descriptor(id)
  const rows=validate(observations,start,end,low,high)
  if(freq==='M') {
    requireValid(rows.every(p=>p.date.endsWith('-01')))
    return rows.map(p=>({date:monthOf(p.date),value:p.value}))
  }
  return rows
}
// Keyless official downloads are grouped by native frequency. Do not
// fall back on credential rejection or throttling. No disk or HTTP cache.
function publicDownload(fetchImpl,historyFrom='2016-01') {
  const pending=new Map()
  return async(id,end,pulse=false)=>{
    const [,frequency='D']=descriptor(id)
    const ids=id===cliId?[id]:Object.keys(fred).filter(key=>(fred[key][1]??'D')===frequency)
    const start=pulse?shift(monthOf(end),-18)+'-01':id===cliId?historyFrom+'-01':'2015-01-01'
    const url=fredCSV+'?id='+ids.join(',')+'&cosd='+ids.map(()=>start).join(',')
    if(!pending.has(url)) pending.set(url,read(fetchImpl,url,'text/csv').then(body=>
      body.trim().split(/\r?\n/).map(line=>line.split(',').map(v=>v.trim().replace(/^"|"$/g,'')))))
    const [fields,...lines]=await pending.get(url)
    const index=fields.indexOf(id)
    requireValid(index>0&&['DATE','observation_date'].includes(fields[0])&&lines.every(row=>row.length===fields.length))
    return fredRows(id,lines.filter(row=>row[0]<=end).map(row=>({date:row[0],value:row[index]})),start,end)
  }
}
async function loadFred(fetchImpl,env,id,end,pulse=false,historyFrom='2016-01') {
  const key=env.FRED_API_KEY?.trim()
  requireValid(key,'KEY_REQUIRED')
  requireValid(/^[a-z0-9]{32}$/.test(key),'AUTH')
  const start=pulse&&id==='NFCI'?shift(monthOf(end),-16)+'-01':pulse||['DTWEXBGS','DCOILWTICO','DCPF3M','DTB3'].includes(id)?shift(monthOf(end),-18)+'-01'
    :id===cliId?historyFrom+'-01':'2015-01-01'
  const url=fredPath+'?'+new URLSearchParams({series_id:id,api_key:key,file_type:'json',
    sort_order:'asc',observation_start:start,observation_end:end,limit:'10000'})
  let data
  try{data=await read(fetchImpl,url,'application/json',pulse?8500:13000)}
  catch(error){
    // Retry only the failed historical series. No fallback on a rejected key or rate limit.
    if(pulse||!(error?.name==='TimeoutError'||error?.name==='TypeError'||error?.http>=500))throw error
    await new Promise(resolve=>setTimeout(resolve,400))
    data=await read(fetchImpl,url,'application/json',16000)
  }
  requireValid(Array.isArray(data?.observations)&&data.observations.length===Number(data.count))
  return fredRows(id,data.observations,start,end)
}
const ecos={
  ECOS_SEMI:['403Y001','3091AA','반도체 수출금액지수',/^반도체$/,0.01,100000],
  KTB3:['817Y002','010200000','국고채 3년',/국고채.*3년/,-10,50],
  CD91:['817Y002','010502000','CD 91일',/CD.*91일/i,-10,50],
  KOSPI_ECOS:['802Y001','0001000','코스피',/^(?:코스피(?:지수)?|KOSPI(?:지수)?|종합주가지수)(?:\(.*\))?$/i,1,100000]
}
async function loadEcos(fetchImpl,env,id,end,historyFrom='2016-01') {
  const key=env.ECOS_API_KEY?.trim()||env.BOK_API_KEY?.trim()
  requireValid(key,'KEY_REQUIRED')
  requireValid(/^[a-z0-9]+$/i.test(key)&&!/^sample$/i.test(key),'AUTH')
  // Each daily window covers at most 24 calendar months. Query backward so
  // early January never starts with an empty holiday-only range.
  const isIndex=id==='ECOS_SEMI'
  const first=isIndex?historyFrom:historyFrom+'-01',parts=[]
  let retries=1
  for(let until=end;until>=first;) {
    const from=shift(monthOf(until),-23)+'-01'
    const start=isIndex||from<first?first:from
    try {
      parts.push(await ecosPage(fetchImpl,key,id,start,until))
    } catch(error) {
      // Never retry credentials, quotas, empty results or invalid payloads.
      const transient=error?.name==='TimeoutError'||error?.name==='TypeError'||error?.http>=500
      if(!transient||!retries) throw error
      retries--
      await new Promise(resolve=>setTimeout(resolve,250))
      parts.push(await ecosPage(fetchImpl,key,id,start,until))
    }
    if(start===first) break
    until=iso(Date.parse(start)-DAY)
  }
  return parts.reverse().flat()
}
async function ecosPage(fetchImpl,key,id,start,end) {
  const [table,code,,pattern,low,high]=ecos[id]
  const isIndex=id==='ECOS_SEMI'
  const path=[ecosPath,key,'json','kr',1,750,table,isIndex?'M':'D',start.replaceAll('-',''),end.replaceAll('-',''),code]
  const response=await read(fetchImpl,path.join('/'),'application/json',10500)
  const err=response?.RESULT?.CODE
  if(err&&err!=='INFO-000'){
    const status=({'INFO-100':'AUTH','INFO-200':'EMPTY','ERROR-602':'LIMIT'})[err]||'UPSTREAM'
    throw Object.assign(new Error(status),{code:status,serviceCode:err})
  }
  const rows=response?.StatisticSearch?.row
  requireValid(Array.isArray(rows)&&Number(response.StatisticSearch.list_total_count)===rows.length)
  return validate(rows.map(r=>{
    requireValid(r?.STAT_CODE===table&&r.ITEM_CODE1===code&&typeof r.UNIT_NAME==='string'&&
      typeof r.TIME==='string'&&pattern.test(String(r.ITEM_NAME1).replaceAll(/\s/g,'')))
    if(isIndex) {
      requireValid(/^\d{6}$/.test(r.TIME)&&String(r.STAT_NAME).includes('수출금액지수')&&r.UNIT_NAME.trim()==='2020=100')
      return {date:r.TIME.slice(0,4)+'-'+r.TIME.slice(4),value:r.DATA_VALUE}
    }
    requireValid(/^\d{8}$/.test(r.TIME))
    requireValid(id==='KOSPI_ECOS'?r.UNIT_NAME.trim()==='1980.01.04=100':r.UNIT_NAME.trim()==='연%')
    return {date:r.TIME.replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3'),value:r.DATA_VALUE}
  }),start,end,low,high,isIndex)
}
export function parseCLI(body,cutoff) {
  const lines=body.trim().split(/\r?\n/).map(line=>line.split(',').map(v=>v.trim().replace(/^"|"$/g,'')))
  const fields=lines.shift()
  const rows=lines.map(cells=>{
    requireValid(cells.length===fields.length)
    const x=Object.fromEntries(fields.map((key,i)=>[key,cells[i]]))
    requireValid(x.REF_AREA==='KOR'&&x.FREQ==='M'&&x.MEASURE==='LI'&&x.ADJUSTMENT==='AA'&&x.METHODOLOGY==='H')
    return {date:x.TIME_PERIOD,value:x.OBS_VALUE}
  })
  return validate(rows,'2001-01',cutoff,50,150,true)
}
export function parseCustoms(body,start,end) {
  const tag=(xml,key)=>xml.match(new RegExp('<'+key+'>([^<]*)</'+key+'>'))?.[1]?.trim()
  const result=tag(body,'resultCode')
  requireValid(result==='00'||result==='0000',['02','03','30','31','32'].includes(result)?'AUTH':'UPSTREAM')
  const rows=[]
  for(const [item] of body.matchAll(/<item>[\s\S]*?<\/item>/g)) {
    const year=tag(item,'priodYear'),month=tag(item,'priodMon')
    const ym=month?.replace(/[.\/-]/g,'')
    requireValid(/^20\d\d$/.test(year)&&/^([0-9]{1,2}|[0-9]{6})$/.test(ym)&&(!ym.startsWith('20')||ym.startsWith(year)))
    const date=year+'-'+ym.slice(-2).padStart(2,'0')
    requireValid(isMonth(date))
    const span=tag(item,'priodDt')
    if(['01~10','01~20'].includes(span)) continue
    requireValid(span==='01~'+lastDay(date).slice(-2))
    rows.push({date,value:tag(item,'itemUsdAmt01')})
  }
  return validate(rows,start,end,1,1e10,true)
}
async function loadCustoms(fetchImpl,env,cutoff) {
  const key=env.CUSTOMS_API_KEY?.trim()||env.DATA_GO_KR_KEY?.trim()
  requireValid(key,'KEY_REQUIRED')
  const rows=[]
  for(let start='2016-01';start<=cutoff;start=shift(start,108)) {
    const stop=shift(start,107)
    const end=stop<cutoff?stop:cutoff
    const query=new URLSearchParams({serviceKey:decodeURIComponent(key),strtYymm:start.replace('-',''),endYymm:end.replace('-','')})
    rows.push(...parseCustoms(await read(fetchImpl,kcsPath+'?'+query,'application/xml'),start,end))
  }
  return rows
}

function build(region,columns,benchmark,cutoff,at,previous) {
  const {id,blockLabels,inputs:definitions}=specs[region]
  const old=previous?.id===id?previous:null
  const maps=columns.map(toMap)
  const prices=toMap(benchmark)
  const months=[...new Set(columns.flatMap(c=>c.map(p=>p.date)))].sort()
  const rows=months.map(month=>({month,values:maps.map(m=>m.get(month)),benchmark:prices.get(month)}))
  const common=rows.filter(r=>r.values.every(finite))
  let series=fitPublicRegime(region,rows)
  const inputs=definitions.map(([key,label,unit,url],i)=>{
    const point=columns[i].at(-1)
    const prior=old?.inputs?.find(p=>p.id===key)
    return {id:key,label,unit,url,value:point?.value??null,date:point?.date??null,
      status:!point?'WAITING':point.date<shift(cutoff,-2)?'STALE':'OK',
      changed:!point||!prior?.date?null:prior.date!==point.date?true:!finite(prior.value)?null:point.value!==prior.value,
      count:columns[i].length,from:columns[i][0]?.date??null}
  })
  const coverage=inputs.filter(i=>i.status==='OK').length
  const oldSeries=old?.series??[]
  const candidateMonths=new Set(series.map(s=>s.month))
  const retained=oldSeries.some(p=>!candidateMonths.has(p.month))
  if(retained) series=oldSeries
  const last=series.at(-1)
  const priorMonths=new Map(oldSeries.map(r=>[r.month,r]))
  const changes=series.filter(r=>{
    const p=priorMonths.get(r.month)
    return p && (p.raw!==r.raw || p.level!==r.level || p.regime!==r.regime)
  }).map(r=>({month:r.month,from:priorMonths.get(r.month).regime,to:r.regime,
    before:priorMonths.get(r.month).level,after:r.level,checkedAt:at}))
  const unchanged=oldSeries.length===series.length && !changes.length && last?.month===oldSeries.at(-1)?.month
  return {id,inputs,blockLabels,coverage,total:inputs.length,series,computedAt:last?(unchanged?old.computedAt:at):null,
    observedMonth:last?.month??null,commonMonths:common.length,from:common[0]?.month??null,through:common.at(-1)?.month??null,
    lastCheckedAt:at,releasedAt:null,retained,stale:retained||!last||last.month<shift(cutoff,-2)||coverage<inputs.length,
    revisions:[...(old?.revisions??[]),...changes].slice(-500),vintage:'latest',window:36}
}

function meta(id,label,source,frequency,url,endpoint,license,auth,lag) {
  return {id,label,source,frequency,url,endpoint,license,auth,lag,permission:'attribution'}
}
const kospiMeta=()=>meta('KOSPI','코스피 종가','한국주식데이터','D',aikURL,
  'https://aikstockdata.com/data/public/market_index_history.json','AIKSD 공개 이용조건 · 비영리','none','T+1')
// Pre-2020 KOSPI in ECOS is for a separate internal validation run only.
// No ECOS index levels, returns, signals or scores go into the public series.
function historicalCoverage(context,prices,conflicts){
  const {krColumns,semiIndex,validationPrices,cutoff}=context
  const monthlyPrices=monthly(validationPrices,cutoff)
  const inputs=[krColumns[0],transform(monthlyPrices,1),semiIndex,krColumns[3]].map(toMap)
  const all=monthlyPrices.map(({date})=>({month:date,values:inputs.map(col=>col.get(date))}))
  const history=fitPublicRegime('krProxy',all).filter(r=>r.month>='2005-01')
  const overlap=toMap(monthlyPrices)
  const shared=prices.filter(r=>overlap.has(r.date))
  return {from:history[0]?.month??null,through:history.at(-1)?.month??null,
    n:history.length,common:all.filter(r=>r.values.every(finite)).length,
    overlap:shared.length+conflicts.length,matched:shared.filter(r=>Math.abs(overlap.get(r.date)-r.value)<.005).length}
}

function monthlyDirections(points){
  const map=toMap(points)
  return new Map(points.map(({date,value})=>{
    const prev=map.get(shift(date,-1))
    return [date,finite(prev)?Math.sign(value-prev):null]
  }))
}
function directions(context) {
  const {cutoff,semiIndex,yieldSeries,fxSeries}=context
  const semi=monthlyDirections(semiIndex),ktb=monthlyDirections(monthly(yieldSeries,cutoff))
  const fx=new Map(),completed=toMap(monthly(fxSeries,cutoff))
  for(let i=20;i<fxSeries.length;i++){
    const m=monthOf(fxSeries[i].date)
    if(completed.has(m)&&monthOf(fxSeries[i+1]?.date??'')!==m)
      fx.set(m,Math.sign(fxSeries[i].value-fxSeries[i-20].value))
  }
  return month=>({semiYoY:semi.get(month)??null,ktb3:ktb.get(month)??null,fx20:fx.get(month)??null})
}
const contexts=new WeakMap()
function addKorea(context,kospi) {
  const {today,cutoff,at,previous,krColumns,risk,semiIndex,cliFallback}=context
  let quotes=[]
  try {quotes=validate(kospi,'2000-01-01',today,1,100000)} catch { /* Only verified public AIK prices are eligible. */ }
  const eom=new Map(quotes.map(p=>[monthOf(p.date),p]))
  const verified=toMap(context.validationPrices)
  const eccDates=new Map(context.validationPrices.map(p=>[monthOf(p.date),p.date]))
  const conflicts=[]
  const prices=monthly(quotes,cutoff).filter(({date,value})=>{
    if(!eccDates.has(date)) return true
    const close=eom.get(date).date
    if(close===eccDates.get(date)&&Math.abs(verified.get(close)-value)<.005) return true
    conflicts.push(date)
    return false
  })
  const kr=build('kr',[krColumns[0],transform(prices,1),krColumns[2],krColumns[3]],prices,cutoff,at,previous?.kr)
  const krProxy=build('krProxy',[krColumns[0],transform(prices,1),semiIndex,krColumns[3]],prices,cutoff,at,previous?.krProxy)
  // Wire IDs stay compatible with previously signed-off archives. V2 is
  // calculated from exactly these four inputs. Only derivative signs leave
  // this scope, with no cross-vintage backfill after a failed data load.
  krProxy.publicModel=KR_MODEL_ID
  if(!krProxy.retained){
    const signal=directions(context)
    krProxy.series=krProxy.series.map(r=>({...r,signals:signal(r.month)}))
  }
  const counts=historicalCoverage(context,prices,conflicts)
  const past=previous?.krProxy?.validationHistory
  // Historic validation needs no more than one successful backfill per
  // release month. Always recheck the public overlap with this run's data.
  krProxy.validationHistory=context.reuseHistory
    ?{...past,overlap:counts.overlap,matched:counts.matched}
    :counts.n?{...counts,checkedMonth:cutoff}:past??counts
  if(cliFallback) for(const model of [kr,krProxy]) model.inputs[0].url=fredURL('KORLOLITOAASTSAM')
  const date=quotes.at(-1)?.date
  const status=!date?'EMPTY':Date.parse(today)-Date.parse(date)>7*DAY?'STALE':'OK'
  const providers=[...context.providers,{...kospiMeta(),asOf:date??null,status,conflicts,from:quotes[0]?.date??null,coverage:quotes.length,
    checkedAt:at,lastSuccessAt:date?at:previous?.providers?.find(p=>p.id==='KOSPI')?.lastSuccessAt??null}]
  const pulse=makeRisk('KOSPI','코스피','pt',aikURL,quotes,today,'한국주식데이터')
  const output={kr,krProxy,us:context.us,risk:pulse?[pulse,...risk]:[...risk],providers,checkedAt:at}
  contexts.set(output,context)
  return output
}
export function finalizeMacro({macro,kospi}) {
  const context=contexts.get(macro)
  return context&&kospi?.length?addKorea(context,kospi):macro
}
// Persist research results and availability metadata only. Never archive FRED
// data responses or levels. Preserve no process-level feed caches here.
export function archiveMacro(macro) {
  if(!macro) return macro
  const strip=model=>model&&({...model,inputs:(model.inputs??[]).map(input=>
    input.url?.startsWith('https://fred.stlouisfed.org/')?{...input,value:null}:input)})
  return {...macro,kr:strip(macro.kr),krProxy:strip(macro.krProxy),us:strip(macro.us),
    risk:(macro.risk??[]).filter(p=>p.source!=='FRED')}
}

export async function collectMacro({env=process.env,now=new Date(),fetchImpl=globalThis.fetch,previous=null,kospi=[],historyFrom='2016-01'}={}) {
  requireValid(historyFrom==='2001-01'||historyFrom==='2016-01')
  const at=now.toISOString(),today=localDay(now,'Asia/Seoul'),usDay=localDay(now,'America/New_York')
  const cutoff=shift(monthOf(today),-1),usCutoff=shift(monthOf(usDay),-1)
  const historical=previous?.krProxy?.validationHistory
  const reuseHistory=historical?.checkedMonth===cutoff&&historical?.n>=120
  const jobs=[],providers=[],data={}
  function job(info,run) {
    jobs.push(async()=>{
      let points=[],status='OK',diagnostic
      try {points=await run()} catch(err) {
        status=['KEY_REQUIRED','AUTH','INVALID','EMPTY','LIMIT'].includes(err?.code)?err.code:'UPSTREAM'
        // Only whitelisted status labels. Provider URLs and messages can contain keys.
        if(err?.name==='TimeoutError')diagnostic='TIMEOUT'
        else if(Number.isInteger(err?.http)&&err.http>=400&&err.http<=599) diagnostic='HTTP_'+err.http
        else if(typeof err?.serviceCode==='string'&&/^(INFO|ERROR)-[0-9]{3}$/.test(err.serviceCode))diagnostic=err.serviceCode
        else if(err?.name==='TypeError')diagnostic='REQUEST_FAILED'
      }
      const asOf=points.at(-1)?.date??null
      const prior=previous?.providers?.find(p=>p.id===info.id)
      if(asOf && (asOf.length===7?asOf<shift(cutoff,-2):Date.parse(today)-Date.parse(asOf)>(info.frequency==='W'?16:7)*DAY)) status='STALE'
      providers.push({...info,asOf,status,...(diagnostic?{diagnostic}:{}),coverage:points.length,from:points[0]?.date??null,
        checkedAt:at,lastSuccessAt:asOf?at:prior?.lastSuccessAt??null})
      data[info.id]=points
    })
  }
  const key=!!env.FRED_API_KEY?.trim()
  const get=key?(id,end)=>loadFred(fetchImpl,env,id,end,false,historyFrom):publicDownload(fetchImpl,historyFrom)
  for(const [id,[name,freq='D']] of Object.entries(fred)) {
    const license=id==='NFCI'?'Federal Reserve Bank of Chicago via FRED · 출처 필수':'Public Domain · 출처 표시'
    job(meta(id,name,'FRED',freq,fredURL(id),key?fredPath:fredCSV,license,key?'API key':'none','시리즈별 공표일'),
      ()=>get(id,usDay))
  }
  for(const [id,[table,code,name]] of Object.entries(ecos)) {
    const isIndex=id==='ECOS_SEMI'
    job({...meta(id,name+' · '+table+'/'+code,'ECOS',isIndex?'M':'D',ecosURL,ecosPath,'작성기관별 권리 적용','API key',isIndex?'월별 공표':'일별 공표'),
      permission:id==='KOSPI_ECOS'?'validation-only':'derived-only'},async()=>{
        if(isIndex)return loadEcos(fetchImpl,env,id,cutoff,historyFrom)
        const recent=await loadEcos(fetchImpl,env,id,today)
        if(historyFrom==='2016-01'||reuseHistory)return recent
        // Keep the production window independent of optional prehistory
        // errors. Never stitch a partial earlier range onto the recent one.
        try{return [...await loadEcos(fetchImpl,env,id,'2015-12-31',historyFrom),...recent]}
        catch{return recent}
      })
  }
  const query=oecdPath+'?startPeriod='+historyFrom+'&endPeriod='+cutoff+'&dimensionAtObservation=AllDimensions&format=csvfile'
  job(meta('KR_CLI','OECD 한국 CLI','OECD','M',oecdPath,oecdPath,'OECD Terms §3 · 출처 표시','none','월간 공표 · 개정 가능'),
    async()=>parseCLI(await read(fetchImpl,query,'text/csv'),cutoff))
  job(meta('KCS_SEMI','반도체 수출 · 성질별','관세청','M',kcsURL,kcsPath,'공공데이터포털 · 제한 없음','data.go.kr','익월 1일 잠정 공표, 정정 반영'),
    ()=>loadCustoms(fetchImpl,env,+today.slice(-2)>15?cutoff:shift(cutoff,-1)))
  // Bound simultaneous requests, isolate failures, never log upstream URLs.
  let next=0
  await Promise.all(Array.from({length:5},async()=>{while(next<jobs.length) await jobs[next++]()}))
  const cliFallback=!data.KR_CLI.length
  if(cliFallback) {
    job(meta(cliId,'한국 CLI · OECD via FRED','FRED','M',fredURL(cliId),key?fredPath:fredCSV,
      'OECD via FRED · 출처 필수',key?'API key':'none','월별 공표 · 개정 가능'),()=>get(cliId,usDay))
    await jobs.at(-1)()
    data.KR_CLI=data[cliId].filter(p=>p.date<=cutoff&&p.date>=historyFrom)
  }
  providers.sort((a,b)=>a.id.localeCompare(b.id))
  const krSpread=difference(data.KTB3,data.CD91)
  const completed=points=>points.filter(p=>p.date<=usCutoff)
  const us=build('us',[
    transform(completed(data.INDPRO),12),transform(completed(data.PAYEMS),12),
    spreadAtMonthEnd(data.DGS10,data.DGS2,usCutoff),spreadAtMonthEnd(data.DGS5,data.DFII5,usCutoff),
    monthly(data.DFII10,usCutoff),monthly(data.NFCI,usCutoff,'week')
  ],[],usCutoff,at,previous?.us)
  const krColumns=[data.KR_CLI,[],transform(data.KCS_SEMI,12),spreadAtMonthEnd(data.KTB3,data.CD91,cutoff)]
  const risk=[
    makeRisk('CURVE_KR','국고채 3년 − CD 91일','%p',ecosURL,krSpread,today,'한국은행 ECOS · 금융투자협회'),
    ...usRisk(data,usDay)
  ].filter(Boolean)
  return addKorea({today,cutoff,at,previous,us,risk,providers,krColumns,cliFallback,reuseHistory,validationPrices:data.KOSPI_ECOS,
    yieldSeries:data.KTB3,fxSeries:data.DEXKOUS.filter(p=>monthOf(p.date)<=usCutoff),semiIndex:transform(data.ECOS_SEMI,12)},await Promise.resolve(kospi).catch(()=>[]))
}

function usRisk(data,usDay) {
  const curve=difference(data.DGS10,data.DGS2),bei=difference(data.DGS5,data.DFII5)
  return [
    ...['DGS2','DGS10','DFII10','DTWEXBGS','DEXKOUS','DCOILWTICO'].map(id=>makeRisk(id,fred[id][0],
      ({DTWEXBGS:'pt',DEXKOUS:'원',DCOILWTICO:'$/bbl'})[id]??'%',fredURL(id),data[id],usDay,'FRED')),
    makeRisk('NFCI',fred.NFCI[0],'σ',fredURL('NFCI'),data.NFCI??[],usDay,'FRED'),
    makeRisk('CURVE_US','미 국채 10년 − 2년','%p',fredURL('DGS10'),curve,usDay,'FRED'),
    makeRisk('BEI5','미국 5년 BEI','%p',fredURL('DGS5'),bei,usDay,'FRED'),
    makeRisk('CP_SPREAD','AA 금융 CP − 미 단기채 3개월','%p',fredURL('DCPF3M'),difference(data.DCPF3M,data.DTB3),usDay,'FRED')
  ].filter(Boolean)
}

export async function collectPulse({env=process.env,now=new Date(),fetchImpl=globalThis.fetch}={}) {
  const day=localDay(now,'America/New_York')
  const get=env.FRED_API_KEY?.trim()?id=>loadFred(fetchImpl,env,id,day,true):publicDownload(fetchImpl)
  const ids=Object.keys(fred).filter(id=>(fred[id][1]??'D')==='D')
  ids.push('NFCI')
  const entries=await Promise.all(ids.map(async id=>[id,await get(id,day,true).catch(()=>[])]))
  return usRisk(Object.fromEntries(entries),day)
}
