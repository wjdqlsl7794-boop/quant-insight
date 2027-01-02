// Public exchange events for quote validation, not a second price feed.
// Effective session only. Neither raw quotes nor historical membership are modified.
const refs=new Map([
  // DART 20261216901889, 20261228900790 and 20261228900791. KRX 20261228000525.
  ['2026-12-17/024850',['2026-12-16','KOSDAQ','HLB이노베이션',16480,'권리락','20261216901889']],
  ['2026-12-29/002240',['2026-12-28','KOSPI','고려제강',14940,'권배락','20261228000525']],
  ['2026-12-29/036810',['2026-12-28','KOSDAQ','에프에스티',29250,'배당락','20261228900790']],
  ['2026-12-29/094170',['2026-12-28','KOSDAQ','동운아나텍',18130,'배당락','20261228900791']]
])
// KRX suspension effective at 13:05. Earlier volume is not evidence of a closing fill.
export const haltedAtClose=(s,date)=>date==='2026-12-18' && s?.code==='000490' && s.market==='KOSPI' && s.name==='대동'
export function sessionBasis(s,p,date,prior){
  if(!(s?.close>0&&p?.close>0)||p.code!==s.code||p.market!==s.market||
    !Number.isFinite(s.rate)||s.break||s.corporateAction||haltedAtClose(s,date))return null
  const event=refs.get(date+'/'+s.code)
  let base=p.close
  if(event){
    const [before,market,name,price]=event
    if(prior!==before||market!==s.market||s.name!==name||p.name!==name)return null
    base=price
    // A disclosed reference must agree with the source to its 0.01 percentage point precision.
    if(Math.abs((s.close/base-1)*100-s.rate)>.005000001)return null
  }else if(s.name!==p.name){
    // KRX 20261216002583, same security, listed under the new name from Dec 21.
    if(!(s.code==='086450'&&s.market==='KOSDAQ'&&date==='2026-12-21'&&prior==='2026-12-18'&&
       p.name==='동국제약'&&s.name==='DK센텔리안'))return null
  }
  return Math.abs(s.close/base-1-s.rate/100)<=.005?base:null
}
export function referenceNote(code,date){
  const v=refs.get(date+'/'+code)
  return v?v[2]+' '+v[4]+' 기준가 '+v[3].toLocaleString('ko-KR')+'원 · '+(v[1]==='KOSPI'?'KRX ':'DART ')+v[5]:''
}
