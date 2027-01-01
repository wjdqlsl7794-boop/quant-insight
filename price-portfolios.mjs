// Derived portfolios. Classify with lagged prices only; current returns and
// previous-close caps go directly to the shared coverage/weighting function.
export const extraDefinitions={
  weak:['단기 약세','직전 20거래일 복리수익률 하위 20%'],
  highVol:['고변동성','직전 20거래일 등락률 표준편차 상위 20%'],
  lowBeta:['저베타','직전 20거래일 동일가중 시장 대비 베타 하위 20%'],
  highBeta:['고베타','직전 20거래일 동일가중 시장 대비 베타 상위 20%'],
  liquid:['고유동성','직전 20거래일 평균 거래대금 회전율 상위 20%'],
  illiquid:['저유동성','직전 20거래일 평균 거래대금 회전율 하위 20%'],
  longTrend:['장기 모멘텀','직전 252거래일 중 가장 최근 21거래일 제외 복리수익률 상위 20%']
}
const sum=xs=>xs.reduce((a,x)=>a+x,0)
const mean=xs=>sum(xs)/xs.length
const compounded=xs=>xs.reduce((w,r)=>w*(1+r),1)-1
const tie=(a,b)=>b.cap-a.cap||a.code.localeCompare(b.code)
const finite=Number.isFinite

export function addPriceStyles(rows,window,add){
  if(window.length<20)return
  const history=window.slice(-20),qualified=[]
  for(const row of rows){
    const quotes=history.map(d=>d.byCode.get(row.code))
    if(!quotes.every(q=>q?.close>0&&finite(q.rate)))continue
    const returns=quotes.map(q=>q.rate/100)
    const avg=mean(returns)
    const turnover=quotes.every(q=>finite(q.value)&&q.value>=0&&q.cap>0)
      ?mean(quotes.map(q=>q.value/q.cap)):null
    qualified.push({...row,returns,turnover,trend:compounded(returns),variance:mean(returns.map(x=>(x-avg)**2))})
  }
  if(qualified.length<5)return
  // A common, lagged equal-weight panel, including each constituent. Do not
  // splice a KOSPI series or infer beta when the index has zero variance.
  const market=history.map((_,i)=>mean(qualified.map(row=>row.returns[i])))
  const avg=mean(market),deviations=market.map(v=>v-avg),ss=sum(deviations.map(v=>v*v))
  if(ss>1e-14)for(const row of qualified){
    const mu=mean(row.returns)
    row.beta=sum(row.returns.map((v,i)=>(v-mu)*deviations[i]))/ss
  }
  const tails=(field,low,high)=>{
    const ordered=qualified.filter(r=>finite(r[field])).sort((a,b)=>a[field]-b[field]||tie(a,b))
    const n=Math.floor(ordered.length/5)
    if(!n||ordered[0][field]===ordered.at(-1)[field])return
    if(low)add(low,ordered.slice(0,n))
    if(high)add(high,ordered.slice(-n))
  }
  // For weak / highVol, reversing the legacy tie order at the opposite tail
  // keeps the legs disjoint when multiple securities have the same score.
  for(const [id,field,direction] of [['weak','trend',-1],['highVol','variance',1]]){
    const ordered=qualified.slice().sort((a,b)=>direction*(a[field]-b[field])||tie(a,b))
    if(ordered[0][field]!==ordered.at(-1)[field])add(id,ordered.slice(-Math.floor(ordered.length/5)))
  }
  tails('beta','lowBeta','highBeta')
  tails('turnover','illiquid','liquid')
  if(window.length<252)return
  const long=window.slice(-252,-21),eligible=[]
  for(const row of qualified){
    const quotes=long.map(d=>d.byCode.get(row.code))
    if(!quotes.every(q=>q?.close>0&&finite(q.rate)))continue
    eligible.push({...row,score:compounded(quotes.map(q=>q.rate/100))})
  }
  eligible.sort((a,b)=>b.score-a.score||tie(a,b))
  if(eligible.length>=5&&eligible[0].score!==eligible.at(-1).score)add('longTrend',eligible.slice(0,Math.floor(eligible.length/5)))
}
