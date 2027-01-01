// Only dates, counts, fixed registry IDs and aggregate decimal returns may leave this module.
import {screenV6,factorsV6} from './screen-v6.js'
import {indexDesk,indexFamily} from './index-v6.js'
import {legWeights} from './basket-v8.js'
const finite=Number.isFinite
const complete=a=>a.length>0&&a.every(finite)
export const compound=a=>complete(a)?a.reduce((p,r)=>p*(1+r),1)-1:null
export const difference=(x,y)=>finite(x)&&finite(y)?x-y:null
export function drawdown(a){
  if(!complete(a))return null
  let level=1,peak=1,worst=0
  for(const r of a){level*=1+r;peak=Math.max(peak,level);worst=Math.min(worst,level/peak-1)}
  return worst
}
export function adjacent(q){
  return q.length===5&&complete(q)?q.slice(1).filter((v,i)=>q[i]>v).length:null
}
const sum=a=>a.reduce((x,y)=>x+y,0)
function returns(group,w){
  if(!group.rows.length||group.rows.some(x=>!finite(x.r)))return null
  const weights=legWeights(group.rows,w)
  return weights?sum(group.rows.map((r,i)=>weights[i]*r.r)):null
}
function quintiles(tape,financials,id,i){
  const x=screenV6(tape,{i,financials,factor:id})
  return {n:x.eligible,trade:x.coverage.trade,counts:x.groups.map(g=>g.rows.length),
    misses:x.groups.map(g=>g.rows.length-g.matched),
    vw:x.groups.map(g=>g.impact),ew:x.groups.map(g=>returns(g,'ew'))}
}
export function comparison(tape,financials){
  if(tape.length<23||!financials?.length)throw Error('공개 일봉 또는 재무 대조 자료 부족')
  const desk=indexDesk(tape,{financials}),last=tape.length-1
  const end=tape[last],prior=tape[last-1]
  const rows=factorsV6.map(id=>{
    const now=quintiles(tape,financials,id,last)
    const history=[]
    for(let i=22;i<last;i++){
      const {vw,ew}=quintiles(tape,financials,id,i)
      history.push({vw:[vw[0],vw[4]],ew:[ew[0],ew[4]]})
    }
    return {id,...now,history}
  })
  const indices=[]
  for(const {id} of indexFamily){
    const x=desk.run({id,w:'vw'})
    if(!x.level)continue
    const y=desk.run({id,w:'ew'})
    if(!y.level)continue
    indices.push({id,n:x.count,vw:x.rows.map(r=>r.r),ew:y.rows.map(r=>r.r)})
  }
  return {date:end.date,signal:prior.date,dates:tape.slice(22).map(x=>x.date),
    kospi:tape.slice(22).map((x,j)=>x.kospi>0&&tape[21+j].kospi>0?x.kospi/tape[21+j].kospi-1:null),rows,indices}
}

// The styles page starts a dedicated worker with its already validated public inputs.
// No network access is needed on the isolated factors page.
if(typeof DedicatedWorkerGlobalScope!=='undefined'&&self instanceof DedicatedWorkerGlobalScope){
  self.onmessage=async({data})=>{
    try{
      const {buildTape}=await import('./stock-engine.js')
      const {acceptRisk}=await import('./risk-v5.js')
      const {acceptSectors}=await import('./sector-map.js')
      if(data.risk)acceptRisk(data.risk)
      if(data.sectors&&!acceptSectors(data.sectors))throw Error('업종 기준일 확인 필요')
      self.postMessage(comparison(buildTape(data.days),data.filings))
    }catch{self.postMessage(null)}
  }
}
