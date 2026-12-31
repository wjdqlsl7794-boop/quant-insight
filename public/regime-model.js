// Monthly Model B. Inputs are already in index points, percent or percentage points.
import {KEYS, mergeInput} from './regime-input.js'

export const BLOCKS = [
  ['경기 활동', [0,1,2], 1], ['장단기금리차', [3], 1], ['이익 증가율', [4], 1],
  ['기대인플레이션', [5,6,7], 1], ['실질금리', [8], -1],
  ['신용 스프레드', [9], -1], ['금융 스트레스', [10], -1]
]
const mean = a => a.reduce((sum,x)=>sum+x,0)/a.length
function variance(a) {
  if (!a.length) return 0
  const mu=mean(a)
  return mean(a.map(x=>(x-mu)**2))
}
export function phase(level,delta) {
  // A tie has no documented directional classification.
  if (![level,delta].every(Number.isFinite) || !level || !delta) return null
  return level>0 ? (delta>0?'Expansion':'Slowdown') : (delta>0?'Recovery':'Contraction')
}

export function confidence(regime,cli,sp3m) {
  const phases=['Recovery','Expansion','Slowdown','Contraction']
  if (![regime,cli].every(p=>phases.includes(p)) || !Number.isFinite(sp3m)) return null
  const riskOn=p=>phases.indexOf(p)<2
  if (riskOn(regime)?sp3m < -3:sp3m > 3) return 'Low'
  if (regime===cli) return 'High'
  return riskOn(regime)===riskOn(cli)?'Medium-High':'Medium'
}

// Only H.15 native monthly yields matched the historical original.
// Fill the last required field of otherwise complete rows. Never extend the
// normalisation period using isolated new observations, or edit stored inputs.
export function withRealYield(rows,items=[]) {
  const points=items.find(item=>item.id==='FII10')?.points??[]
  const values=new Map(points.map(p=>[p.month,p.value]))
  const key=KEYS[8]
  return rows.map(row=>{
    const v=values.get(row.month)
    if (Number.isFinite(v) && row[key]==null && KEYS.every(k=>k===key || Number.isFinite(row[k])))
      return {...row,[key]:v}
    return {...row}
  })
}

export function kalman(signal) {
  if (!signal.length || !signal.every(Number.isFinite)) throw Error('관측값을 확인하세요.')
  const differences=signal.slice(1).map((v,i)=>v-signal[i])
  const R=Math.max(variance(differences),0.1*variance(signal),1e-6)
  const Q=Math.max(.05*R,1e-7)
  let level=signal[0], p=R
  // Update P on the first observation too. This changes the second gain.
  const levels=signal.map(observation=>{
    p+=Q
    const gain=p/(p+R)
    level+=gain*(observation-level)
    p*=(1-gain)
    return level
  })
  return {levels,R,Q}
}

function serial(m) {return +m.slice(0,4)*12 + Number(m.slice(5))}
export const complete = row => KEYS.every(key=>Number.isFinite(row[key]))

export function fitModel(input) {
  const rows=mergeInput([],input)
  const end=rows.findLastIndex(complete)
  // A missing leading or interior month would silently change filter history.
  if (end<1) return {series:[],pending:rows}
  for(let i=0;i<=end;i++) {
    if (!complete(rows[i])) throw Error(rows[i].month+' 지표가 누락되었습니다. 중간 결측은 보간하지 않습니다.')
    if (i && serial(rows[i].month)-serial(rows[i-1].month)!==1)
      throw Error(rows[i].month+' 직전 월이 없습니다. 월별 자료를 확인하세요.')
  }
  // Full vintage: the observed portions of trailing releases enter each
  // column's population mean and variance but do not issue a regime signal.
  const normal=KEYS.map(key=>{
    const values=rows.map(row=>row[key]).filter(Number.isFinite)
    const sd=Math.sqrt(variance(values))
    if (!Number.isFinite(sd) || !sd) throw Error(key+' 표준편차를 계산할 수 없습니다.')
    return {mu:mean(values),sd}
  })
  const series=rows.slice(0,end+1).map(row=>{
    const z=KEYS.map((k,i)=>(row[k]-normal[i].mu)/normal[i].sd)
    const blocks=BLOCKS.map(([,indices,sign])=>sign*mean(indices.map(i=>z[i])))
    return {month:row.month,blocks,raw:mean(blocks)}
  })
  const {levels,R,Q}=kalman(series.map(s=>s.raw))
  series.forEach((s,i)=>{
    const level=levels[i],delta=i?level-levels[i-1]:null
    Object.assign(s,{level,delta,regime:phase(level,delta)})
  })
  return {series,pending:rows.slice(end+1),R,Q}
}
