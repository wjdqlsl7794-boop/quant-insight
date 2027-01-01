// Only the provider's licensed public subtree. Never accept a caller-supplied URL.
import {setTimeout as pause} from 'node:timers/promises'
const base='https://aikstockdata.com/data/public/'
export const codeOK=code=>typeof code==='string'&&/^[0-9A-Z]{6}$/.test(code)
export const todayKst=(at=new Date())=>new Date(+at+32400000).toISOString().slice(0,10)
export const validDay=x=>typeof x==='string'&&/^20\d\d-\d\d-\d\d$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x
const requireOK=ok=>{if(!ok)throw Error('UNVERIFIED_PUBLIC_HISTORY')}
const iso=x=>{const d=String(x).replace(/^(\d{4})(\d\d)(\d\d)$/,'$1-$2-$3');requireOK(validDay(d));return d}
export async function download(path,fetchImpl=fetch,n=3){
  requireOK(/^(s\/[0-9A-Z]{6}_history|market_index_history|index|earnings|dart_receipt_times)\.json$/.test(path))
  for(let i=0;i<n;i++){
    let ms=500*2**i
    try{
      const r=await fetchImpl(base+path,{signal:AbortSignal.timeout(13000),redirect:'error',credentials:'omit',headers:{Accept:'application/json'}})
      if(r.status===429){
        const delay=Number(r.headers.get('retry-after'))
        if(delay>30)throw Error('PAUSE')
        ms=Math.max(2500,ms,(delay||0)*1000)
      }else if(r.ok){
        const s=await r.text()
        requireOK(s.length<8e6)
        const d=JSON.parse(s)
        requireOK(/^aiksd-public-1\.[12]$/.test(d?.license?.id))
        return d
      }else if(r.status<500)throw Error('NOT_AVAILABLE')
    }catch(e){
      if(['PAUSE','NOT_AVAILABLE','UNVERIFIED_PUBLIC_HISTORY'].includes(e.message))throw e
    }
    if(i+1<n)await pause(ms)
  }
  throw Error('UPSTREAM')
}
export function parseStock(d,code,limit=todayKst()){
  requireOK(codeOK(code)&&code===d.code&&/^aiksd-public-1\.[12]$/.test(d.license?.id)&&
    d.columns?.slice(0,3).join(',')==='date,close,volume'&&Array.isArray(d.rows)&&d.rows.length===d.count&&d.count>=1&&d.count<=10000)
  const splits=new Set([...(d.breaks||[]),...(d.base_changes||[])].map(b=>iso(b.date)))
  let prev='',last=null
  const series=d.rows.map(([day,close,volume])=>{
    const date=iso(day)
    requireOK(date>prev&&date<=limit&&[close,volume].every(v=>v===null||Number.isSafeInteger(v)&&v>=0))
    const gap=splits.has(date)||!!(last&&close&&Math.abs(close/last-1)>.305)
    prev=date;last=close
    return {date,close,volume,break:gap}
  })
  requireOK(series[0].date===iso(d.period.from)&&prev===iso(d.period.to)&&prev<=iso(d.as_of))
  return {code,series,asOf:prev,source:'한국주식데이터 · 금융위원회 공공데이터포털',url:base+'s/'+code+'_history.json',adjusted:false}
}
export async function stockHistory(code,fetchImpl=fetch){
  requireOK(codeOK(code))
  return parseStock(await download('s/'+code+'_history.json',fetchImpl),code)
}

// Receipt-based cumulative disclosures. No inference from guidance or revisions.
export function parseFilings(d,limit=todayKst()){
  requireOK(Array.isArray(d.items)&&d.items.length===d.count&&/^aiksd-public-1\.[12]$/.test(d.license?.id))
  const asOf=iso(d.max_rcept_dt||d.as_of)
  requireOK(asOf<=limit)
  const rows=[],seen=new Set()
  const ratio=(x,y)=>Number.isFinite(x)&&Number.isFinite(y)&&y>0?x/y:null
  const growth=x=>ratio(x?.당기,x?.전년)===null?null:x.당기/x.전년-1
  for(const r of d.items){
    if(r.kind!=='earnings_periodic'||r.is_subsidiary_filing!==false||r.parse_status!=='ok'||r.period_status||r.value_status||
      !/^20\d\d\.(03|06|09|12)$/.test(r.period)||!codeOK(r.code)||!/^\d{14}$/.test(r.rcept_no)||
      !['연결','별도'].includes(r.basis)||r.fin?.누적!==true||r.fin.기준!==r.basis)continue
    const filed=iso(r.rcept_dt),sales=r.fin.매출액,op=r.fin.영업이익
    if(filed>asOf||filed.slice(0,7)<=r.period.replace('.','-')||!Number.isFinite(sales?.당기)||sales.당기<=0)continue
    const id=r.rcept_no+':'+r.code
    if(seen.has(id))continue
    seen.add(id)
    rows.push({code:r.code,period:r.period,filed,receipt:r.rcept_no,basis:r.basis,revision:r.is_correction===true,
      growth:growth(sales),margin:ratio(op?.당기,sales.당기),opGrowth:growth(op)})
  }
  requireOK(rows.length>0)
  return {asOf,source:'한국주식데이터 · DART 정기보고서',url:base+'earnings.json',rows}
}
export async function filings(fetchImpl=fetch){return parseFilings(await download('earnings.json',fetchImpl))}
