// QuantPort's public price baskets. Source rates in percentage points;
// all computed returns, weights, turnover rates and contributions in decimals.
const finite=Number.isFinite
const sum=a=>a.reduce((s,x)=>s+x,0)
const mean=a=>sum(a)/a.length
const byCap=(a,b)=>b.cap-a.cap||a.code.localeCompare(b.code)
const compound=a=>a.reduce((s,x)=>s*(1+x),1)-1
const markets=['KOSPI','KOSDAQ']
function check(valid,message){if(!valid)throw Error(message)}

// The server admits one contiguous run of exchange sessions. Do not reorder,
// deduplicate or forward-fill an invalid or partial response in the client.
export function buildTape(days){
  check(Array.isArray(days)&&days.length,'확인된 거래일이 없습니다.')
  return days.map(({date,stocks,kospi},i)=>{
    check(/^20\d\d-\d\d-\d\d$/.test(date)&&finite(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date&&
      (!i||(date>days[i-1].date&&Date.parse(date)-Date.parse(days[i-1].date)<=14*86400000)),'거래일 순서와 연속성을 확인하세요.')
    check(Array.isArray(stocks)&&stocks.length,'일별 시세 누락')
    const byCode=new Map()
    for(const s of stocks){
      check(typeof s?.code==='string'&&/^[A-Z0-9]{6}$/.test(s.code)&&!byCode.has(s.code)&&markets.includes(s.market)&&
        typeof s.name==='string'&&s.name.trim()&&Number.isSafeInteger(s.close)&&s.close>=0&&Number.isSafeInteger(s.cap)&&s.cap>=0&&
        (s.value==null||Number.isSafeInteger(s.value)&&s.value>=0)&&finite(s.rate)&&s.rate>=-100&&s.rate<=300,'종목 중복 또는 잘못된 일별 시세')
      byCode.set(s.code,s)
    }
    return {date,stocks,byCode,kospi}
  })
}

// The signal date is inclusive. No lookup beyond i, including membership.
// Match the public V2 equal-weight common market used to estimate betas.
export function scoreStocks(tape,i,market='ALL'){
  check(Number.isInteger(i)&&i>=0&&i<tape.length,'신호일 선택 오류')
  check(market==='ALL'||markets.includes(market),'시장 선택 오류')
  const rows=tape[i].stocks.filter(s=>s.cap>0&&(market==='ALL'||s.market===market)).sort(byCap)
    .map(s=>({...s,trend:null,vol:null,variance:null,turnover:null,beta:null}))
  if(i<19)return rows
  const window=tape.slice(i-19,i+1)
  const common=[]
  for(const row of rows){
    const history=window.map(d=>d.byCode.get(row.code))
    if(!history.every(x=>x?.close>0&&finite(x.rate)))continue
    const ret=history.map(x=>x.rate/100),mu=mean(ret)
    row.trend=compound(ret)
    row.variance=mean(ret.map(x=>(x-mu)**2))
    row.vol=Math.sqrt(row.variance)
    if(history.every(x=>x.cap>0&&finite(x.value)&&x.value>=0))row.turnover=mean(history.map(x=>x.value/x.cap))
    common.push({row,ret,mu})
  }
  if(common.length<2)return rows
  const reference=window.map((_,j)=>mean(common.map(x=>x.ret[j])))
  const center=mean(reference),dev=reference.map(x=>x-center)
  const ss=sum(dev.map(x=>x*x))
  if(ss>1e-14)for(const {row,ret,mu} of common)row.beta=sum(ret.map((x,j)=>(x-mu)*dev[j]))/ss
  return rows
}

export const stockPairs={
  momentum:{name:'단기 모멘텀',long:'강세',short:'약세',key:'trend',metric:'20일 수익률',direction:-1},
  weak:{name:'단기 반전',long:'약세',short:'강세',key:'trend',metric:'20일 수익률',direction:-1,inverse:true},
  lowVol:{name:'저변동성',long:'저변동',short:'고변동',key:'vol',metric:'일 변동성',direction:1},
  lowBeta:{name:'저베타',long:'저베타',short:'고베타',key:'beta',metric:'20일 베타',direction:1},
  liquid:{name:'유동성',long:'고유동성',short:'저유동성',key:'turnover',metric:'평균 회전율',direction:1,inverse:true},
  small:{name:'규모',long:'소형',short:'대형',key:'cap',metric:'전일 시가총액',direction:-1,inverse:true}
}

// Selection preserves V2's exact ordering of ties on the opposite tail.
// A universe filter recalculates scores and quantiles within that market.
export function rankedLegs(scores,factor,cut='base'){
  check(Object.hasOwn(stockPairs,factor)&&['base','10'].includes(cut),'분류 방식 오류')
  const {key,direction,inverse}=stockPairs[factor]
  const list=scores.filter(r=>finite(r[key])).sort((a,b)=>direction*(a[key]-b[key])||byCap(a,b))
  const n=list.length
  if(!n||list[0][key]===list.at(-1)[key])return null
  const thirds=cut==='base'&&key==='cap'
  const k=Math.floor(n/(thirds?3:cut==='10'?10:5))
  if(k<1)return null
  const first=list.slice(0,k),last=list.slice(thirds?Math.floor(2*n/3):n-k).reverse()
  return {eligible:n,long:inverse?last:first,short:inverse?first:last}
}

export function trailingReturn(tape,i,code,n){
  if(!Number.isInteger(n)||n<1||i<n-1||i>=tape.length)return null
  const quotes=tape.slice(i-n+1,i+1).map(d=>d.byCode.get(code))
  return quotes.every(x=>x?.close>0&&finite(x.rate))?compound(quotes.map(x=>x.rate/100)):null
}

// Percentile ranks use the complete signal universe and midpoint for ties.
// All scores here are raw: a higher volatility rank means higher risk.
export function percentileMap(scores,key){
  const data=scores.filter(r=>finite(r[key])).sort((a,b)=>a[key]-b[key])
  const rank=new Map()
  for(let a=0,b=0;a<data.length;a=b){
    while(b<data.length&&data[b][key]===data[a][key])b++
    for(let j=a;j<b;j++)rank.set(data[j].code,(a+b)/2/data.length)
  }
  return rank
}

function leg(tape,i,basket,side,w,key){
  const sumCap=sum(basket.map(r=>r.cap))
  const rows=basket.map((s,j)=>{
    const today=tape[i].byCode.get(s.code)
    const weight=w==='vw'?s.cap/sumCap:1/basket.length
    const r=today?today.rate/100:null
    const impact=finite(r)?r*weight*(side==='long'?1:-1):null
    const month=trailingReturn(tape,i,s.code,21)
    return {...s,side,rank:j+1,score:s[key],weight,r,impact,month,today}
  })
  const matched=rows.filter(r=>finite(r.r))
  const coverage=sum(matched.map(r=>r.weight))
  // Missing quotes do not change the prior weights or create a zero return.
  const impact=matched.length===rows.length?sum(rows.map(r=>r.impact)):null
  return {side,rows,coverage,matched:matched.length,impact,topWeight:sum(rows.slice(0,10).map(r=>r.weight))}
}

export function stockBaskets(tape,{i=tape.length-1,market='ALL',factor='momentum',w='vw',cut='base'}={}){
  check(['vw','ew'].includes(w)&&Number.isInteger(i)&&i>0&&i<tape.length,'기준일 또는 가중 방식 오류')
  const scores=scoreStocks(tape,i-1,market)
  const groups=rankedLegs(scores,factor,cut)
  if(!groups)return null
  const pair=stockPairs[factor]
  const long=leg(tape,i,groups.long,'long',w,pair.key)
  const short=leg(tape,i,groups.short,'short',w,pair.key)
  return {date:tape[i].date,signal:tape[i-1].date,factor,pair,scores,eligible:groups.eligible,long,short,
    spread:finite(long.impact)&&finite(short.impact)?long.impact+short.impact:null}
}

// Current, previous and five-session-old baskets are formed independently.
// Comparison dates refer to the signal, not the following return date.
function priorGroups(tape,i,market,factor,cut){
  if(i<0)return null
  const groups=rankedLegs(scoreStocks(tape,i,market),factor,cut)
  return groups?{...groups,date:tape[i].date}:null
}
function compareLeg(previous,side,list){
  if(!previous)return null
  const old=previous[side]
  const priorRanks=new Map(old.map((s,j)=>[s.code,j+1]))
  const active=new Set(list.map(s=>s.code))
  const entered=list.filter(s=>!priorRanks.has(s.code))
  const left=old.flatMap((s,j)=>active.has(s.code)?[]:[{...s,rank:j+1}])
  return {priorRanks,entered,left,date:previous.date,priorN:old.length}
}
export function stockScreen(tape,filters={}){
  const {i=tape.length-1,market='ALL',factor='momentum',cut='base'}=filters
  const current=stockBaskets(tape,filters)
  if(!current)return null
  const signal=i-1
  const previous=priorGroups(tape,signal-1,market,factor,cut)
  const lastWeek=priorGroups(tape,signal-5,market,factor,cut)
  const p=percentileMap(current.scores,current.pair.key)
  const [prior,close]=[tape[signal].kospi,tape[i].kospi]
  current.benchmark=finite(close)&&close>0&&finite(prior)&&prior>0?close/prior-1:null
  for(const side of ['long','short']){
    const leg=current[side]
    leg.daily=compareLeg(previous,side,leg.rows)
    leg.weekly=compareLeg(lastWeek,side,leg.rows)
    const delta=(old,s)=>old?.priorRanks.has(s.code)?old.priorRanks.get(s.code)-s.rank:null
    for(const s of leg.rows){
      s.percentile=p.get(s.code)
      s.dailyShift=delta(leg.daily,s)
      s.weeklyShift=delta(leg.weekly,s)
      s.week=trailingReturn(tape,i,s.code,5)
      s.quarter=trailingReturn(tape,i,s.code,63)
      s.active=finite(current.benchmark)&&finite(s.r)?s.r-current.benchmark:null
    }
    const scoreTop=leg.rows.slice(0,10)
    leg.topImpact=scoreTop.every(r=>finite(r.impact))?sum(scoreTop.map(r=>r.impact)):null
    leg.topConcentration=sum(leg.rows.map(r=>r.weight).sort((a,b)=>b-a).slice(0,10))
    leg.effective=1/sum(leg.rows.map(r=>r.weight**2))
  }
  return current
}

// Exclusive return bins; exact zero and ±1%, ±3%, ±5% are intentional.
export function returnDistribution(stocks){
  const labels=['−5% 이하','−5 ~ −3','−3 ~ −1','−1 ~ 0','보합','0 ~ 1','1 ~ 3','3 ~ 5','+5% 이상']
  const bins=labels.map(label=>({label,n:0}))
  let total=0
  for(const stock of stocks){
    const r=stock.rate
    if(!finite(r))continue
    bins[r<=-5?0:r<=-3?1:r<=-1?2:r<0?3:r===0?4:r<1?5:r<3?6:r<5?7:8].n++
    total++
  }
  return {total,bins:bins.map(a=>({...a,ratio:total?a.n/total:null}))}
}

// Compare exact session closes, with an unchanged close excluded as a new extreme.
// An N-day high/low requires N prior valid closes and a trade today.
export function observedBreakouts(tape,i,n=20){
  if(!Number.isInteger(i)||!Number.isInteger(n)||n<1||i<n||i>=tape.length)return null
  const prior=tape.slice(i-n,i)
  let high=0,low=0,total=0
  for(const s of tape[i].stocks){
    if(!(s.value>0&&s.close>0))continue
    const history=prior.map(d=>d.byCode.get(s.code)?.close)
    if(!history.every(x=>finite(x)&&x>0))continue
    if(s.close>Math.max(...history))high++
    if(s.close<Math.min(...history))low++
    total++
  }
  return total?{high,low,total,highRate:high/total,lowRate:low/total}:null
}

export function marketDetail(tape,asOf,n){
  const i=tape.findIndex(d=>d.date===asOf)
  if(i<0||tape[i].stocks.length!==n)return null
  const distribution=returnDistribution(tape[i].stocks)
  const prior=i>0?returnDistribution(tape[i-1].stocks):null
  const breakout=observedBreakouts(tape,i),previous=observedBreakouts(tape,i-1)
  return {distribution,prior,breakout,previous,sessions:i+1,asOf}
}

// Supplement only. Do not contaminate portfolio formation or ranking with
// other vendors' retrospective prices or future corporate actions.
export function detailHistory(input,code,asOf){
  if(!input||input.code!==code||!/^[A-Z0-9]{6}$/.test(code)||!Array.isArray(input.series)||!input.series.length||
    !/^\d{4}-\d\d-\d\d$/.test(asOf))return null
  let points=[],prior=null
  for(const point of input.series){
    if(!/^\d{4}-\d\d-\d\d$/.test(point?.date)||!finite(Date.parse(point.date))||
      new Date(point.date).toISOString().slice(0,10)!==point.date||(prior&&point.date<=prior)) return null
    if(point.date>asOf)break
    if(point.break===true||prior&&Date.parse(point.date)-Date.parse(prior)>14*86400000)points=[]
    prior=point.date
    if(!(finite(point.close)&&point.close>0))points=[]
    else points.push({date:point.date,close:point.close})
  }
  if(points.at(-1)?.date!==asOf)return null
  const returns=[63,126,252].filter(n=>n<points.length)
    .map(n=>({n,start:points.at(-1-n).date,r:points.at(-1).close/points.at(-1-n).close-1}))
  const plot=points.slice(1).map(({date,close},j)=>({date,baseDate:points[j].date,values:[close/points[j].close-1]}))
  return {returns,plot,first:points[0].date,last:asOf,n:points.length}
}

// Supplemental only. A filing must have been public before the signal day.
// Never use latest restatements to fill earlier observation dates.
export function knownFiling(rows,code,signal){
  const isDate=d=>/^20\d\d-\d\d-\d\d$/.test(d)&&finite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d
  if(!Array.isArray(rows)||!isDate(signal)||!/^[A-Z0-9]{6}$/.test(code))return null
  return rows.filter(r=>r?.code===code&&isDate(r.filed)&&r.filed<signal&&
    /^20\d\d\.(0[1-9]|1[0-2])$/.test(r.period)&&r.period.replace('.','-')<=r.filed.slice(0,7)&&
    ['연결','별도'].includes(r.basis)&&/^\d{14}$/.test(r.receipt))
    .sort((a,b)=>b.period.localeCompare(a.period)||b.filed.localeCompare(a.filed)||
      String(b.receipt).localeCompare(String(a.receipt))||Number(b.basis==='연결')-Number(a.basis==='연결'))[0]??null
}
