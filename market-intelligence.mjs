// AIK-derived, non-commercial analytics. No personal, vendor, KRX admin or row-level inputs in output.
import {extraDefinitions,addPriceStyles} from './price-portfolios.mjs'
import {koreaModel} from './public/kr-model.js'
import {publicHistory,newExtremes,url,license,indexURL} from './market-intel-feed.mjs'

const finite=Number.isFinite
const sum=rows=>rows.reduce((a,b)=>a+b,0)
const mean=rows=>sum(rows)/rows.length
const sd=rows=>{
  const mu=mean(rows)
  return Math.sqrt(mean(rows.map(x=>(x-mu)**2)))
}
const compound=rows=>rows.reduce((v,x)=>v*(1+x),1)-1
const pct=(v,d=2)=>finite(v)?(100*v).toFixed(d)+'%':'N/A'
const pp=v=>finite(v)?(v>0?'+':'')+(100*v).toFixed(2)+'%p':'N/A'
const byCap=(a,b)=>b.cap-a.cap||a.code.localeCompare(b.code)
const isoKST=now=>new Date(now.getTime()+32400000).toISOString().slice(0,10)
const days=(a,b)=>(Date.parse(a)-Date.parse(b))/86400000
const dateValid=d=>/^20\d\d-\d\d-\d\d$/.test(d)&&finite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d
const styleDefinitions={
  ...extraDefinitions,
  large:['대형주','전일 시가총액 상위 1/3'],mid:['중형주','전일 시가총액 중위 1/3'],small:['소형주','전일 시가총액 하위 1/3'],
  momentum:['모멘텀','전일까지 20거래일 복리수익률 상위 20%'],lowVol:['저변동성','전일까지 20거래일 등락률 표준편차 하위 20%'],
  market:['전체','전일 시가총액이 있는 코스피·코스닥 종목']
}

function valid(snapshot,today){
  if(snapshot?.source!=='AIK'||!dateValid(snapshot.asOf)||snapshot.asOf>today||!Array.isArray(snapshot.stocks))return false
  const seen=new Set()
  let ks=0,kq=0
  for(const s of snapshot.stocks){
    if(!s||!['KOSPI','KOSDAQ'].includes(s.market)||!/^[A-Z0-9]{6}$/.test(s.code)||seen.has(s.code)||
       !finite(s.rate)||s.rate< -100||s.rate>300||!Number.isSafeInteger(s.cap)||s.cap<0||
       !Number.isSafeInteger(s.close)||s.close<0)return false
    s.market==='KOSPI'?ks++:kq++
    seen.add(s.code)
  }
  return ks>=700&&kq>=1300
}
function summarize(stocks,date){
  const rates=stocks.map(s=>s.rate/100).sort((a,b)=>a-b)
  const n=rates.length, up=rates.filter(v=>v>0).length, down=rates.filter(v=>v<0).length
  const caps=stocks.filter(s=>s.cap>0).sort(byCap).map(s=>s.cap)
  const total=sum(caps)
  const share=k=>caps.length>=k&&total>0?sum(caps.slice(0,k))/total:null
  // Do not impute a missing constituent's weight or a missing turnover.
  const semis=stocks.filter(s=>s.code==='005930'||s.code==='000660')
  const turnover=stocks.map(s=>s.value)
  const totalTraded=turnover.every(x=>Number.isSafeInteger(x)&&x>=0)?sum(turnover):null
  const turnoverTop10=totalTraded>0?sum(turnover.sort((a,b)=>b-a).slice(0,10))/totalTraded:null
  const semiShare=semis.length===2&&semis.every(s=>s.cap>0)&&total?sum(semis.map(s=>s.cap))/total:null
  return {turnoverTop10,semiShare,date,n,up,down,flat:n-up-down,breadth:up/n,decline:down/n,
    median:(rates[Math.floor((n-1)/2)]+rates[Math.floor(n/2)])/2,dispersion:sd(rates),
    top2:share(2),top5:share(5),top10:share(10),ew:null,vw:null,allEW:mean(rates),
    matched:0,priorCapCoverage:null,contribution:null,exTop10:null,
    ma20:null,ma60:null,ma120:null,ma200:null,high52:null,low52:null,universe52:null,high52Count:null,low52Count:null}
}
function weighted(rows){
  const found=rows.filter(s=>finite(s.r))
  const weight=sum(found.map(s=>s.cap))
  const coverage=weight/sum(rows.map(s=>s.cap))
  if(!weight||coverage<.99||found.length<.99*rows.length)return null
  return {vw:sum(found.map(s=>s.cap*s.r))/weight,ew:mean(found.map(s=>s.r)),n:found.length,coverage}
}
// This descriptive average of standardized observations is not a fitted probability.
export function marketRisk(trailing){
  if(trailing.length!==20)return null
  const z=(field,direction=1)=>{
    const values=trailing.map(row=>row[field])
    if(!values.every(finite))return null
    const scale=sd(values)
    return scale>1e-12?direction*(values.at(-1)-mean(values))/scale:null
  }
  const parts={volatility:z('vol5'),dispersion:z('dispersion'),breadth:z('breadth',-1),concentration:z('top10')}
  return Object.values(parts).every(finite)?parts:null
}
function compare(today,prior,window,m,styles,focus){
  const rows=prior.stocks.filter(s=>s.cap>0).sort(byCap).map(s=>({
    code:s.code,cap:s.cap,r:today.byCode.has(s.code)?today.byCode.get(s.code).rate/100:null
  }))
  const add=(id,group)=>{
    const perf=weighted(group)
    if(perf)styles[id].set(today.date,{date:today.date,baseDate:prior.date,...perf})
    return perf
  }
  const market=add('market',rows)
  if(!market)return
  Object.assign(m,{vw:market.vw,ew:market.ew,matched:market.n,priorCapCoverage:market.coverage,baseDate:prior.date})
  const matched=rows.filter(s=>finite(s.r)), capital=sum(matched.map(s=>s.cap))
  for(const k of [2,5,10]){
    const top=rows.slice(0,k),rest=weighted(rows.slice(k))
    if(top.every(s=>finite(s.r))&&rest){
      m[k===10?'contribution':'contribution'+k]=sum(top.map(s=>s.cap*s.r))/capital
      m['exTop'+k]=rest.vw
    }
  }
  // Transient, derived rankings only. Never put issuer information in the ledger.
  if(focus){
    const ranked=matched.map(s=>({name:today.byCode.get(s.code).name,impact:s.cap*s.r/capital}))
      .filter(s=>s.name).sort((a,b)=>b.impact-a.impact)
    focus.leaders=[...ranked.filter(s=>s.impact>0).slice(0,4),...ranked.filter(s=>s.impact<0).slice(-4).reverse()]
    focus.surges=[]
    if(window.length>=20)for(const s of today.stocks){
      if(!s.name||!(s.value>=1e10))continue
      const series=window.slice(-20).map(d=>d.byCode.get(s.code)?.value)
      if(!series.every(x=>Number.isSafeInteger(x)&&x>0))continue
      const multiple=s.value/mean(series)
      if(multiple>=2)focus.surges.push({name:s.name,multiple})
    }
    focus.surges=focus.surges.sort((a,b)=>b.multiple-a.multiple).slice(0,6)
  }
  for(const [i,id] of ['large','mid','small'].entries()){
    add(id,rows.slice(Math.floor(i*rows.length/3),Math.floor((i+1)*rows.length/3)))
  }
  if(window.length<20)return
  addPriceStyles(rows,window,add)
  window=window.slice(-20)
  const ranked=[]
  for(const row of rows){
    const series=window.map(d=>d.byCode.get(row.code))
    if(series.some(s=>!s||!s.close))continue
    const rates=series.map(s=>s.rate/100)
    ranked.push({...row,trend:compound(rates),vol:sd(rates)})
  }
  const n=Math.floor(ranked.length/5)
  if(n>0){
    add('momentum',ranked.sort((a,b)=>b.trend-a.trend||byCap(a,b)).slice(0,n))
    add('lowVol',ranked.sort((a,b)=>a.vol-b.vol||byCap(a,b)).slice(0,n))
  }
}
function movingAverage(window,metric,k){
  let n=0,above=0
  for(const {code,close} of window.at(-1).stocks){
    const prices=window.map(d=>d.byCode.get(code)?.close)
    if(prices.some(p=>!(p>0)))continue
    n++
    if(close>mean(prices))above++
  }
  metric['ma'+k]=n?above/n:null
  metric['ma'+k+'N']=n
}
const indexBy=(rows,field)=>new Map(rows.map(r=>[r[field],r]))
// Calendar adjacency is required. Never bridge a missing CSV or apply today's market cap to yesterday.
export function marketSeries({snapshots,dates,kospi=[],summary,extremeHistory,previous,today}){
  const ordered=snapshots.filter(s=>valid(s,today)).sort((a,b)=>a.asOf.localeCompare(b.asOf))
  const asOf=ordered.at(-1)?.asOf
  if(!asOf||new Set(ordered.map(s=>s.asOf)).size!==ordered.length)return null
  const sessions=[...new Set([...dates,...ordered.map(s=>s.asOf),...kospi.map(p=>p.date)])]
    .filter(d=>d<=asOf).sort()
  const positions=new Map(sessions.map((d,i)=>[d,i]))
  const adjacent=(a,b)=>positions.has(a)&&positions.get(a)+1===positions.get(b)&&days(b,a)<=14
  const history=indexBy((previous?.history??[]).filter(m=>m.date<=asOf).map(m=>({...m})),'date')
  const styles=Object.fromEntries(Object.keys(styleDefinitions).map(id=>[id,
    indexBy((previous?.styles?.find(s=>s.id===id)?.series??[]).filter(p=>p.date<=asOf),'date')]))
  const focus={}
  let window=[]
  for(const s of ordered){
    const date=s.asOf,prior=window.at(-1)
    if(prior&&!adjacent(prior.date,date))window=[]
    const current={date,stocks:s.stocks,byCode:indexBy(s.stocks,'code')}
    const metric=summarize(current.stocks,date)
    const old=history.get(date)
    if(window.length){
      for(const id of Object.keys(styles)){
        if(window.length>=(id==='longTrend'?252:20)||['market','large','mid','small'].includes(id))styles[id].delete(date)
      }
      compare(current,prior,window.slice(-252),metric,styles,date===asOf?focus:null)
    }
    else if(old){
      for(const key of ['vw','ew','matched','priorCapCoverage','contribution','exTop10','baseDate','contribution2','contribution5','exTop2','exTop5'])
        if(old[key]!=null)metric[key]=old[key]
    }
    window.push(current)
    for(const n of [20,60,120,200]){
      if(window.length>=n)movingAverage(window.slice(-n),metric,n)
      else if(old?.['ma'+n]!=null){
        metric['ma'+n]=old['ma'+n]
        metric['ma'+n+'N']=old['ma'+n+'N']
      }
    }
    const extremes=newExtremes(summary,date)??extremeHistory?.get(date)
    if(extremes)Object.assign(metric,extremes)
    else if(old?.universe52)for(const k of ['high52','low52','high52Count','low52Count','universe52'])metric[k]=old[k]
    history.set(date,metric)
  }
  const series=[...history.values()].sort((a,b)=>a.date.localeCompare(b.date)).slice(-1250)
  let streak=0,ad=0,adSince
  for(const [i,m] of series.entries()){
    const prior=series[i-1]
    if(!prior||!adjacent(prior.date,m.date)){streak=0;ad=0;adSince=m.date}
    streak++
    ad+=m.up-m.down
    Object.assign(m,{ad,adSince,
      breadth5:streak>5?m.breadth-series[i-5].breadth:null,
      breadth21:streak>21?m.breadth-series[i-21].breadth:null,
      top10Change:streak>1&&finite(prior.top10)&&finite(m.top10)?m.top10-prior.top10:null,
      volatility:null,vol5:null,riskZ:null,riskComponents:null})
    const recent=streak>=5?series.slice(i-4,i+1).map(d=>d.vw):[]
    if(recent.length===5&&recent.every(finite))m.vol5=sd(recent)*Math.sqrt(252)
    const vw=streak>=20?series.slice(i-19,i+1).map(d=>d.vw):[]
    if(vw.length===20&&vw.every(finite))m.volatility=sd(vw)*Math.sqrt(252)
    if(streak>=20){
      m.riskComponents=marketRisk(series.slice(i-19,i+1))
      if(m.riskComponents)m.riskZ=mean(Object.values(m.riskComponents))
    }
  }
  return {...focus,asOf,metrics:series.at(-1),history:series,
    styles:Object.entries(styles).map(([id,points])=>({id,label:styleDefinitions[id][0],
      detail:styleDefinitions[id][1],series:[...points.values()].sort((a,b)=>a.date.localeCompare(b.date)).slice(-1250)}))}
}

export function makeBrief({market,macro,previous,now,slot}){
  const date=isoKST(now)
  const {metrics:m,asOf,events=[]}=market
  const provisional=slot==='closing'&&(!m||asOf!==date)
  const kr=koreaModel(macro||{})?.series?.at(-1)
  const phase={Recovery:'회복',Expansion:'확장',Slowdown:'후퇴',Contraction:'수축'}[kr?.regime]
  const domestic=phase&&kr.month<date.slice(0,7)?kr.month+' 한국 '+phase+' · 지수 '+kr.level.toFixed(3):null
  const info={slot,date,provisional,generatedAt:now.toISOString(),events,domestic}
  if(!m)return {...info,lines:['국내 확정 종가 수신 대기','시장 확산도 산출 보류','집중도 산출 보류'],
    risk:'자료 부족',changes:'이전 브리핑 없음',tactical:'시세 확인 전 판단 보류',rotation:'산출 보류'}
  const prior=previous?.metrics
  const lines=[
    '상승 '+pct(m.breadth,1)+' · 하락 '+pct(m.decline,1)+' · 등락률 중앙값 '+pct(m.median),
    finite(m.vw)?'시총가중 '+pct(m.vw)+' · 동일가중 '+pct(m.ew)+(finite(m.exTop10)?' · 상위 10종목 제외 '+pct(m.exTop10):'')
      :'전체 평균 등락률 '+pct(m.allEW)+' · 전일 시총 대조 대기',
    '시총 상위 10종목 비중 '+pct(m.top10,1)+(finite(m.top10Change)?' · 전일 대비 '+pp(m.top10Change):'')+
      (finite(m.contribution)?' · 수익 기여 '+pp(m.contribution):'')
  ]
  const changes=!prior?'이전 브리핑 없음':prior.date===asOf?
    (Math.abs(prior.breadth-m.breadth)>1e-10?'같은 기준일 정정 · 상승 비율 '+pp(m.breadth-prior.breadth):'직전 브리핑과 같은 종가 기준'):
    prior.date+' 대비 상승 비율 '+pp(m.breadth-prior.breadth)+
    (finite(prior.top10)&&finite(m.top10)?' · 상위 10종목 비중 '+pp(m.top10-prior.top10):'')
  const leader=market.styles.filter(s=>s.id!=='market'&&s.series.at(-1)?.date===asOf)
    .sort((a,b)=>b.series.at(-1).vw-a.series.at(-1).vw)[0]
  const rotation=leader?'시총가중 1일 1위 · '+leader.label+' '+pct(leader.series.at(-1).vw):'전일 시세 대조 대기'
  const us=macro?.us?.id==='US_PUBLIC_KALMAN_V1'?macro.us.series?.at(-1):null
  const conditions=us?.blocks?.[4]
  const finance=finite(conditions)&&dateValid(us.month+'-01')&&us.month<date.slice(0,7)
    ?' · 미국 금융여건(−NFCI) Z '+conditions.toFixed(2)+' ('+us.month+')':''
  const risk='종목 간 표준편차 '+pct(m.dispersion)+(finite(m.volatility)?' · 20일 연율변동성 '+pct(m.volatility,1):'')+
    (finite(m.riskZ)?' · 시장 위험 평균 Z '+m.riskZ.toFixed(2):'')+finance
  let tactical='등락률 중앙값과 상위 10종목 제외 성과의 방향을 함께 확인하세요.'
  if(market.stale||provisional)tactical=asOf+' 종가 기준입니다. 신규 종가 확인 전 당일 방향 판단을 보류합니다.'
  else if(finite(m.vw)&&finite(m.exTop10)){
    if(m.vw>0&&m.exTop10<=0)tactical='상위 10종목을 제외하면 상승이 사라집니다. 대형주 밖으로 매수세가 확산되는지 확인하세요.'
    else if(m.exTop10>0&&m.breadth>.5)tactical='상위 10종목 제외 수익률도 양수이고 절반 이상이 올랐습니다. 동일가중 성과의 지속성을 확인하세요.'
    else if(m.vw<0&&m.exTop10>=0)tactical='상위 10종목을 제외하면 하락이 사라집니다. 대형주 편중 위험을 점검하세요.'
    else if(m.exTop10<0&&m.decline>.5)tactical='상위 10종목 밖에서도 하락이 우세합니다. 종목 분산만으로 줄이기 어려운 시장 위험을 점검하세요.'
  }
  return {...info,lines,risk,changes,tactical,rotation}
}

export async function collectMarket({now=new Date(),fetchImpl=globalThis.fetch,previous,macro,slot='morning',snapshot}={}){
  const today=isoKST(now),checkedAt=now.toISOString()
  if(previous?.source!=='AIK'||previous.asOf>today||!previous?.metrics)previous=null
  if(!valid(snapshot,today))snapshot=null
  const {quotes,kospi:observations,indexMonths,summary,events}=await publicHistory({fetchImpl,now,today,snapshot})
  const dates=quotes?.dates??[]
  const inputs=quotes?.values??new Map()
  if(snapshot)inputs.set(snapshot.asOf,snapshot)
  const kospi=observations.length&&observations.at(-1).date>=(previous?.kospi?.at(-1)?.date??'')
    ?observations:previous?.kospi??[]
  const calculated=marketSeries({snapshots:[...inputs.values()],dates,kospi,summary,extremeHistory:quotes?.extremes,previous,today})
  const preserve=!!previous&&(!calculated||calculated.asOf<previous.asOf||
    (calculated.asOf===previous.asOf&&!finite(calculated.metrics.vw)&&finite(previous.metrics.vw)))
  const values=preserve?previous:calculated??{asOf:null,metrics:null,styles:[],history:[]}
  const asOf=values.asOf
  const stale=preserve||!asOf||days(today,asOf)>1||dates.at(-1)>asOf
  const status=preserve?'cached':!asOf?'unavailable':!quotes||!observations.length||inputs.size<dates.length||
    !finite(values.metrics.vw)?'partial':'ok'
  const disclosureThrough=summary?.disclosure_through_iso
  const disclosures=dateValid(disclosureThrough)&&disclosureThrough<=today&&Array.isArray(summary.top_disclosures)?
    summary.top_disclosures.filter(v=>typeof v?.name==='string'&&typeof v.label==='string'&&
      /^https:\/\/dart\.fss\.or\.kr\/dsaf001\/main\.do\?rcpNo=\d{14}$/.test(v.url))
      .slice(0,5).map(({name,label,url})=>({name:name.slice(0,80),label:label.slice(0,60),url})):[]
  const market={...values,...(indexMonths?.length?{indexMonths}:{}),disclosures,disclosureThrough:disclosures.length?disclosureThrough:null,source:'AIK',url,license,indexURL,checkedAt,stale,status,kospi,events,
    version:'KR_PUBLIC_MARKET_V2',lastSuccess:preserve?previous.lastSuccess:asOf?checkedAt:null,
    archive:{requested:dates.length,received:dates.filter(d=>inputs.has(d)).length,first:dates[0]??null,last:dates.at(-1)??null},
    credit:'한국주식데이터(aikstockdata.com) · 원천 금융감독원 DART 및 금융위원회 공공데이터포털 · 비영리 이용 · T+1 종가'}
  market.brief=makeBrief({market,macro,previous,now,slot})
  return market
}
