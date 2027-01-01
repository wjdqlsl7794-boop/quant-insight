// Monthly, equally weighted history. This is a fixed-list experiment, not a PIT portfolio.
// A broken constituent invalidates its entire holding interval, never its formation rank.
import {longSignals} from './risk-v5.mjs'
const factors=['momentum','weak','midTrend','longTrend','lowVol','lowBeta']
const avg=a=>a.reduce((s,x)=>s+x,0)/a.length
const round=x=>Number.isFinite(x)?+x.toFixed(9):null
const dayMove=(p,q)=>p?.close>0&&q?.close>0&&p.volume>0&&q.volume>0&&!q.boundary&&Math.abs(q.close/p.close-1)<=.305?q.close/p.close-1:null
const week=(s,lo,hi)=>{
 const a=s.slice(lo+1,hi+1)
 return a.length===hi-lo&&a.every(Number.isFinite)?round(a.reduce((v,x)=>v*(1+x),1)-1):null
}
export function buildConfirmation(db,codes){
 const cal=db.prepare('select day,kospi from trading_calendar order by day').all()
 const read=db.prepare('select day,close,volume,boundary from daily_prices where code=? order by day')
 const universe=codes.filter(code=>code.endsWith('0')).map(code=>{
  const d=new Map(read.all(code).map(r=>[r.day,r]))
  return {code,quotes:cal.map(r=>d.get(r.day))}
 })
 const date=cal.at(-1).day,last=cal.length-1
 const months=[],daily=Object.fromEntries(factors.map(k=>[k,Array(cal.length).fill(null)]))
 const eom=cal.flatMap((r,i)=>cal[i+1]&&cal[i+1].day.slice(0,7)!==r.day.slice(0,7)?[i]:[])
 for(let n=0;n<eom.length;n++){
  const entry=eom[n],signal=entry-1,exit=eom[n+1]??last
  if(signal<21)continue
  const market=cal.slice(signal-252,signal+1).map(r=>r.kospi)
  const eligible=universe.flatMap(({code,quotes})=>{
   const slice=quotes.slice(signal-21,signal+1)
   if(slice.slice(1).some((p,j)=>dayMove(slice[j],p)===null)||slice.every(x=>x.close===slice[0].close))return []
   const momentum=slice.at(-1).close/slice[0].close-1
   const risk=signal>=252?longSignals(quotes.slice(signal-252,signal+1),market):null
   return [{code,quotes,momentum,weak:-momentum,midTrend:risk?.midTrend,longTrend:risk?.longTrend,
     lowVol:risk?-risk.lowVol:null,lowBeta:risk?-risk.lowBeta:null}]
  })
  const row={month:cal[exit].day.slice(0,7),benchmark:round(cal[exit].kospi/cal[entry].kospi-1)}
  for(const k of factors){
   const ordered=eligible.filter(s=>Number.isFinite(s[k])).sort((a,b)=>b[k]-a[k]||(k==='weak'?-1:1)*a.code.localeCompare(b.code))
   const target=ordered.slice(0,Math.floor(ordered.length/5))
   row[k]=null
   if(target.length<8||target.some(s=>s.quotes[entry]?.boundary||!s.quotes[entry]?.volume||!(s.quotes[entry]?.close>0)))continue
   let prev=1
   for(let j=entry+1;j<=exit;j++){
    if(target.some(({quotes:q})=>dayMove(q[j-1],q[j])===null)){prev=null;break}
    const wealth=avg(target.map(s=>s.quotes[j].close/s.quotes[entry].close))
    daily[k][j]=wealth/prev-1;prev=wealth
   }
   if(prev!==null)row[k]=round(prev-1)
  }
  if(exit!==last)months.push(row)
 }
 const windows={'1D':1,'1W':5,'1M':21,'3M':63,'6M':126,YTD:last-cal.findIndex(r=>r.day.slice(0,4)===date.slice(0,4))+1,'1Y':252}
 const current={}
 for(const k of [...factors,'benchmark']){
   const yieldOf=(n,j)=>j<n?null:k==='benchmark'?round(cal[j].kospi/cal[j-n].kospi-1):week(daily[k],j-n,j)
   current[k]=Object.fromEntries(Object.entries(windows).map(([t,n])=>[t,yieldOf(n,last)]))
   current[k].prior=yieldOf(21,last-5)
 }
 return {version:'QP_CONFIRM_EW_1',date,months,current}
}
