// Positive leg targets; sign enters P&L once, in the calling engine.
export const weighting = Object.freeze({vw:'순수 시총가중',ew:'동일가중',cap10:'시총가중 · 10% 상한',cap5:'시총가중 · 5% 상한',score:'선호점수 가중 · 연구'})
const sum=a=>a.reduce((total,x)=>total+x,0)
export const capFor=w=>w==='cap10'?.1:w==='cap5'?.05:1
export function legWeights(rows,w='vw',reverse=false){
  if(!Object.hasOwn(weighting,w))throw Error('비중 설정 오류')
  if(!rows.length)return []
  const limit=capFor(w)
  if(rows.length*limit<1-1e-12)return null
  const size=rows.map(r=>w==='score'?(Number.isFinite(r.score)?Math.exp(Math.max(-3,Math.min(3,reverse?-r.score:r.score))):null):w==='ew'?1:r.cap)
  if(!size.every(v=>Number.isFinite(v)&&v>0))return null
  const result=Array(size.length).fill(0)
  let free=size.map((_,i)=>i),budget=1
  while(free.length){
    const denom=sum(free.map(i=>size[i]))
    const over=free.filter(i=>size[i]/denom*budget>limit+1e-12)
    if(!over.length){for(const i of free)result[i]=size[i]/denom*budget;break}
    for(const i of over)result[i]=limit
    budget=1-sum(result)
    free=free.filter(i=>!result[i])
  }
  if(Math.abs(sum(result)-1)>1e-10||result.some(x=>!(x>0&&x<=limit+1e-10)))throw Error('비중 검증 실패')
  return result
}
export function concentrationOf(rows){
  if(!rows.length)return null
  const a=rows.map(x=>x.weight).sort((a,b)=>b-a)
  const sectors=new Map()
  for(const r of rows){
    const name=r.sector||'미분류'
    sectors.set(name,(sectors.get(name)||0)+r.weight)
  }
  const hhi=sum(a.map(v=>v*v))
  const [leader,share]=[...sectors].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'ko'))[0]
  return {peak:a[0],five:sum(a.slice(0,5)),ten:sum(a.slice(0,10)),hhi,effective:1/hhi,weight:sum(a),n:a.length,leader,share}
}
export const blockedWeight=(n,w)=>capFor(w)<1?
 '단일 종목 '+Math.round(100*capFor(w))+'% 상한은 방향별 최소 '+1/capFor(w)+'종목이 필요합니다. 선택군 '+n+'개로 배분 불가':
 '선호점수 미확인 · 가중 보류'

// A market index keeps its capitalization benchmark. Style defaults are a separate research scenario.
export const researchWeight=idx=>idx.factor==='all'?'vw':'cap10'
export function driftReport(path){
  const entry=path?.rows?.findLast(row=>row.rebalance),end=path?.rows?.at(-1)
  if(!path?.level||!entry||!end||!end.positions.length||!(end.r> -1))return null
  const before=[...end.positions].sort((a,b)=>b.weight-a.weight||a.code.localeCompare(b.code))[0]
  const target=entry.positions.find(x=>x.code===before.code)
  if(!target)throw Error('편입 원장 불일치')
  const close=before.weight*(1+before.r)/(1+end.r)
  return {code:before.code,name:before.name,formed:entry.fill,prior:end.fill,date:end.date,
    initial:target.weight,before:before.weight,close,drift:before.weight-target.weight,
    maxAtRebalance:Math.max(...entry.positions.map(x=>x.weight)),
    turnover:sum(path.rows.map(x=>x.turnover)),...concentrationOf(end.positions)}
}
