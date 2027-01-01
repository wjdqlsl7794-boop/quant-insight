import {riskBundle} from './risk-snapshot.js'
export const riskMap={...riskBundle.byDate}
export function validRisk(d){
  if(!d||d.version!=='QP_RISK_1'||d.selectedOn!==riskBundle.selectedOn||!d.byDate||typeof d.byDate!=='object')return false
  const c=d.confirmation
  const valid=x=>x===null||Number.isFinite(x)&&x>=-1&&x<=100
  if(c){
    const keys=['momentum','weak','midTrend','longTrend','lowVol','lowBeta','benchmark']
    if(c.version!=='QP_CONFIRM_EW_1'||c.date!==d.asOf||!Array.isArray(c.months)||c.months.length<80||c.months.length>1000||
      !c.months.every((r,i)=>/^20\d\d-(0[1-9]|1[012])$/.test(r?.month)&&r.month<d.asOf.slice(0,7)&&(!i||c.months[i-1].month<r.month)&&
        keys.every(k=>valid(r[k]))&&Number.isFinite(r.benchmark))||
      !keys.every(k=>['1D','1W','1M','3M','6M','YTD','1Y','prior'].every(t=>valid(c.current?.[k]?.[t]))))return false
  }
  const dates=Object.keys(d.byDate).sort()
  if(!dates.length||dates.length>12||dates.at(-1)!==d.asOf||d.asOf<riskBundle.asOf)return false
  const fields=['lowVol','lowBeta','vol63','vol126','longTrend','midTrend','quarter','n']
  return dates.every(date=>{
    if(!/^20\d\d-\d\d-\d\d$/.test(date)||!Number.isFinite(Date.parse(date)))return false
    const rows=Object.entries(d.byDate[date]||{})
    return rows.length>=100&&rows.length<=200&&rows.every(([code,r])=>/^[A-Z0-9]{6}$/.test(code)&&r&&Number.isInteger(r.n)&&
      r.n>=240&&r.n<=252&&Number.isFinite(r.lowVol)&&r.lowVol>0&&Number.isFinite(r.lowBeta)&&
      Object.keys(r).length===fields.length&&fields.every(k=>r[k]===null||Number.isFinite(r[k])))
  })
}
export function acceptRisk(d){if(validRisk(d))Object.assign(riskMap,d.byDate)}
