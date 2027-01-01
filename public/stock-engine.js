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
