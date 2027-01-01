import {buildConfirmation} from './confirmation-v5.mjs'
// Computed on a fixed, survival-biased sample. Only derived features leave SQLite.
const avg=a=>a.reduce((s,x)=>s+x,0)/a.length
const round=x=>Number.isFinite(x)?+x.toFixed(8):null
const ret=a=>a.every(Number.isFinite)?round(a.reduce((s,r)=>s*(1+r),1)-1):null
export function longSignals(prices,index){
  if(prices.length!==253||index.length!==253||prices.slice(1).some(p=>p?.boundary))return null
  const r=[],b=[]
  for(let i=1;i<=252;i++){
    const p=prices[i],q=prices[i-1]
    if(!p||!q||!(q.close>0&&p.close>0&&p.volume>0&&q.volume>0&&index[i]>0&&index[i-1]>0)){
      r.push(null);b.push(null);continue
    }
    const v=p.close/q.close-1
    if(Math.abs(v)>.305)return null
    r.push(v);b.push(index[i]/index[i-1]-1)
  }
  const a=r.filter(Number.isFinite),n=a.length
  if(n<200||n/252<.95||r.at(-1)===null)return null
  const market=b.filter(Number.isFinite),m=avg(market),u=avg(a)
  const den=market.reduce((s,x)=>s+(x-m)**2,0)
  const vol=k=>{
    const w=r.slice(-k).filter(Number.isFinite),mean=avg(w)
    return w.length>=k*.95?round(Math.sqrt(252*w.reduce((s,x)=>s+(x-mean)**2,0)/(w.length-1))):null
  }
  const lowVol=vol(252)
  if(!(den>1e-12&&lowVol>0))return null
  return {n,lowVol,lowBeta:round(a.reduce((s,x,i)=>s+(x-u)*(market[i]-m),0)/den),vol63:vol(63),vol126:vol(126),
    midTrend:ret(r.slice(-126,-21)),longTrend:ret(r.slice(0,-21)),quarter:ret(r.slice(-63))}
}
export function riskSnapshot(db,codes,selectedOn,depth=2){
  const days=db.prepare('SELECT day,kospi FROM trading_calendar ORDER BY day DESC LIMIT ?').all(252+depth).reverse()
  const byDate=Object.fromEntries(days.slice(252).map(d=>[d.day,{}]))
  const query=db.prepare('SELECT day,close,volume,boundary FROM daily_prices WHERE code=? AND day>=? ORDER BY day')
  if(days.length<253)throw Error('RISK_OBSERVATIONS')
  for(const code of codes){
    const series=new Map(query.all(code,days[0].day).map(d=>[d.day,d]))
    for(let i=252;i<days.length;i++){
      const window=days.slice(i-252,i+1)
      const row=longSignals(window.map(d=>series.get(d.day)),window.map(d=>d.kospi))
      if(row)byDate[days[i].day][code]=row
    }
  }
  return {asOf:days.at(-1).day,selectedOn,version:'QP_RISK_1',byDate,confirmation:buildConfirmation(db,codes)}
}
