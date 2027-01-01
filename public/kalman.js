// The Korean public model supplies a validated, equally weighted sum of
// four contemporaneous rolling population Z-scores. Never fit it again here.
import {serial} from './index-strategies.js'
import {episodes} from './kr-model.js'

export const KR_KALMAN_ID='KR_PUBLIC_KALMAN_V1'
export const HALF_LIFE=2
export const TRAIN_MONTHS=24
export const sensitivitySteps=Object.freeze([1,2,3,6])
const finite=Number.isFinite
const contiguous=(a,b)=>!!a&&!!b&&serial(b.month)===serial(a.month)+1
const label=(x,d)=>!d||!x?null:x>0?(d>0?'Expansion':'Slowdown'):(d>0?'Recovery':'Contraction')
const mean=xs=>xs.length?xs.reduce((s,v)=>s+v,0)/xs.length:null

// Pre-specified effective memory in months, not selected on asset returns.
// Normalizing R to one sets the covariance scale. The stationary posterior
// variance P0 = K*R implies Q/R = K²/(1-K), where (1-K)^h = 1/2.
export function kalmanParameters(halfLife=HALF_LIFE){
  if(!sensitivitySteps.includes(halfLife))throw RangeError('반감기 범위 확인')
  const gain=1-Math.pow(.5,1/halfLife)
  return {halfLife,gain,R:1,Q:gain*gain/(1-gain),P0:gain}
}
export function kalmanSeries(rawRows,halfLife=HALF_LIFE){
  const {Q,R,P0}=kalmanParameters(halfLife)
  let previous
  return rawRows.map(row=>{
    if(typeof row?.month!=='string'||!/^(?:19|20)\d{2}-(0[1-9]|1[012])$/.test(row.month)||
      previous?.month>=row.month||!finite(row.level)||
      ('raw' in row&&row.raw!==row.level)||
      ('z' in row&&(!Array.isArray(row.z)||row.z.length!==4||!row.z.every(finite)||
        Math.abs(row.z.reduce((s,z)=>s+z,0)/4-row.level)>1e-9)))throw Error('한국 원지수의 월 순서·중복·입력 확인')
    const reset=!contiguous(previous,row)
    const prior=reset?null:previous.P+Q
    const gain=reset?null:prior/(prior+R)
    const P=reset?P0:(1-gain)*prior
    const level=reset?row.level:previous.level+gain*(row.level-previous.level)
    const delta=reset?null:level-previous.level
    previous={month:row.month,raw:row.level,level,delta,regime:label(level,delta),P,Q,R,gain}
    return previous
  })
}

// Only adjacent pairs with both labels known count as transitions.
export function transitionMatrix(rows){
  const keys=['Recovery','Expansion','Slowdown','Contraction']
  const counts=keys.map(()=>keys.map(()=>0))
  for(const [i,r] of rows.entries()){
    if(!contiguous(rows[i-1],r))continue
    const prev=keys.indexOf(rows[i-1].regime),next=keys.indexOf(r.regime)
    if(prev>=0&&next>=0)counts[prev][next]++
  }
  return keys.map((from,i)=>{
    const n=counts[i].reduce((s,c)=>s+c,0)
    return {from,n,cells:keys.map((to,j)=>({to,count:counts[i][j],share:n?counts[i][j]/n:null}))}
  })
}

export function regimeSummary(rows){
  const counts={Recovery:0,Expansion:0,Slowdown:0,Contraction:0}
  let n=0,segments=0,transitions=0,pairs=0
  for(const [i,row] of rows.entries()){
    if(!row.regime)continue
    n++
    counts[row.regime]++
    const prev=rows[i-1]
    const valid=contiguous(prev,row)&&prev.regime
    if(valid)pairs++
    if(!valid||prev.regime!==row.regime){
      segments++
      if(valid)transitions++
    }
  }
  return {counts,n,segments,pairs,transitions,perYear:pairs?12*transitions/pairs:null,
    average:segments?n/segments:null,...episodes(rows)}
}

// Align each raw transition with the first match *inside the same raw run*.
// Already in target, unmatched and right-censored spells are kept separate.
// This measures response relative to the raw signal, not official cycle dates.
export function transitionDelays(raw,filtered,turns=false){
  if(raw.length!==filtered.length||raw.some((r,i)=>r.month!==filtered[i].month))throw Error('비교 기준월 불일치')
  const key=r=>turns?(r?.delta?Math.sign(r.delta):null):r?.regime
  const events=[]
  for(let i=1;i<raw.length;i++){
    const target=key(raw[i]),prev=key(raw[i-1])
    if(!prev||!target||prev===target||!contiguous(raw[i-1],raw[i]))continue
    let j=i
    while(j<raw.length&&contiguous(raw[j-1],raw[j])&&key(raw[j])===target&&key(filtered[j])!==target)j++
    const matched=j<raw.length&&contiguous(raw[j-1],raw[j])&&key(raw[j])===target
    const already=matched&&j===i&&key(filtered[i-1])===target
    const status=already?'prior':matched?'matched':j===raw.length||!contiguous(raw[j-1],raw[j])||!key(raw[j])?'pending':'missed'
    events.push({month:raw[i].month,target,status,
      detected:status==='matched'?raw[j].month:null,delay:status==='matched'?j-i:null})
  }
  const delays=events.map(e=>e.delay).filter(finite)
  return {events,mean:mean(delays),n:delays.length}
}

// Sequential one-step forecasts of the revised raw index. At t, candidates
// see through t-1 only. No forward asset returns, smoothed states or vintage
// performance claims. Each contiguous segment has a distinct training period.
export function forecastStudy(raw,candidates=sensitivitySteps.map(h=>kalmanSeries(raw,h))){
  const rows=[]
  let start=0,sse,trained,window
  for(const [i,r] of raw.entries()){
    if(!contiguous(raw[i-1],r)){
      start=i
      sse=candidates.map(()=>0)
      window=[]
      continue
    }
    if(i-start>=TRAIN_MONTHS){
      const best=sse.indexOf(Math.min(...sse))
      if(i-start===TRAIN_MONTHS)trained=best
      // Same causal states as the expanding comparison. Only parameter
      // selection rolls, using the 23 errors within the last 24 observations.
      const loss=candidates.map((_,k)=>window.reduce((sum,r)=>sum+r[k],0))
      const rolling=loss.indexOf(Math.min(...loss))
      const prediction={raw:raw[i-1].level,fixed:candidates[sensitivitySteps.indexOf(HALF_LIFE)][i-1].level,
        initial:candidates[trained][i-1].level,expanding:candidates[best][i-1].level,
        rolling:candidates[rolling][i-1].level}
      rows.push({month:r.month,initialH:sensitivitySteps[trained],expandingH:sensitivitySteps[best],rollingH:sensitivitySteps[rolling],
        prediction,actual:r.level})
    }
    const error=candidates.map(series=>(r.level-series[i-1].level)**2)
    error.forEach((v,k)=>{sse[k]+=v})
    window.push(error)
    if(window.length>=TRAIN_MONTHS)window.shift()
  }
  const rmse=Object.fromEntries(['raw','fixed','initial','expanding','rolling'].map(k=>[
    k,rows.length?Math.sqrt(mean(rows.map(r=>(r.actual-r.prediction[k])**2))):null
  ]))
  const mae=Object.fromEntries(Object.keys(rmse).map(k=>[k,rows.length?mean(rows.map(r=>Math.abs(r.actual-r.prediction[k]))):null]))
  return {rows,rmse,mae}
}
export function kalmanDiagnostics(raw){
  const candidates=sensitivitySteps.map(h=>kalmanSeries(raw,h))
  const filtered=candidates[sensitivitySteps.indexOf(HALF_LIFE)]
  const common=filtered.filter((row,i)=>row.regime&&raw[i].regime)
  const matches=raw.filter((r,i)=>r.regime&&r.regime===filtered[i].regime)
  return {matrices:[transitionMatrix(raw),transitionMatrix(filtered)],filtered,matched:matches.length,common:common.length,baseline:regimeSummary(raw),state:regimeSummary(filtered),
    sensitivity:candidates.map((series,i)=>({...kalmanParameters(sensitivitySteps[i]),
      ...regimeSummary(series),last:series.at(-1)})),
    transitions:transitionDelays(raw,filtered),turns:transitionDelays(raw,filtered,true),
    study:forecastStudy(raw,candidates)}
}
