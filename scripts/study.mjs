// Fixed contemporary cohort, no PIT or investment claims. Never use current
// outstanding shares to reconstruct historical market capitalization.
export const features=[['momentum','weak','m20',20],['midTrend','midWeak','m63',63],['longTrend','longWeak','m231',252],['lowVol','highVol','vol',20],['lowBeta','highBeta','beta',20]]
const avg=a=>a.reduce((x,y)=>x+y,0)/a.length
function compound(x){return x.reduce((n,v)=>n*(1+v),1)-1}
export function exposures(window,market){
  if(window.length<20||window.slice(-20).some(x=>!Number.isFinite(x)))return {}
  const v=window.slice(-20),b=market.slice(-20),mx=avg(v),mb=avg(b),vv=avg(b.map(x=>(x-mb)**2))
  const a={m20:compound(v),vol:-Math.sqrt(avg(v.map(x=>(x-mx)**2))),
    beta:vv>1e-14?-avg(v.map((x,i)=>(x-mx)*(b[i]-mb)))/vv:null}
  if(window.length>=63&&window.slice(-63).every(Number.isFinite))a.m63=compound(window.slice(-63))
  if(window.length>=252&&window.slice(-252,-21).every(Number.isFinite))a.m231=compound(window.slice(-252,-21))
  return a
}
export function portfolio(universe,key){
  const ranked=universe.filter(x=>Number.isFinite(x.signals[key])).sort((a,b)=>b.signals[key]-a.signals[key]||a.code.localeCompare(b.code))
  const size=Math.floor(ranked.length*.2)
  const leg=a=>size>=8&&a.every(x=>Number.isFinite(x.realized))?avg(a.map(x=>x.realized)):null
  if(!size||ranked.at(-1).signals[key]===ranked[0].signals[key])return [null,null,0]
  return [leg(ranked.slice(0,size)),leg(ranked.slice(-size)),size]
}
export function generateStudy(db,codes,selectedOn){
  const cal=db.prepare('select * from trading_calendar order by day').all()
  const at=new Map(cal.map((v,i)=>[v.day,i]))
  const monthly=cal.flatMap((x,i)=>cal[i+1]&&cal[i+1].day.slice(0,7)!==x.day.slice(0,7)?[i]:[])
  const bm=cal.map((x,i)=>i?x.kospi/cal[i-1].kospi-1:null)
  const read=db.prepare('select day,close,volume,boundary from daily_prices where code=? order by day')
  const tape=codes.map(code=>{
    const a=Array(cal.length).fill(null),volumes=new Map()
    let last
    for(const r of read.all(code)){
      const i=at.get(r.day)
      if(i===undefined)continue
      if(!r.boundary&&i>0&&last?.day===cal[i-1].day&&last.close>0&&r.close>0)a[i]=r.close/last.close-1
      volumes.set(i,r.volume);last=r
    }
    return {code,a,volumes}
  })
  const rows=[]
  for(let i=2;i<monthly.length;i++){
    const signal=monthly[i-2],entry=monthly[i-1],exit=monthly[i]
    const universe=tape.filter(x=>x.volumes.get(signal)>0).map(({code,a,volumes})=>{
      const observations=a.slice(entry+1,exit+1)
      return {code,signals:exposures(a.slice(1,signal+1),bm.slice(1,signal+1)),
        realized:observations.every(Number.isFinite)&&volumes.get(entry)>0&&volumes.get(exit)>0?compound(observations):null}
    })
    const row={month:cal[exit].day.slice(0,7),signal:cal[signal].day,entry:cal[entry].day,exit:cal[exit].day,
      n:universe.filter(x=>Number.isFinite(x.signals.m20)).length,sizes:{}}
    for(const [long,short,key] of features){
      const [l,s,k]=portfolio(universe,key)
      row[long]=l;row[short]=s;row.sizes[long]=k
    }
    if(row.n>=40)rows.push(row)
  }
  return {version:'KR_FIXED_EW_V1',universe:codes.length,selectedOn,from:rows[0]?.month,through:rows.at(-1)?.month,
    asOf:cal.at(-1)?.day,source:'한국주식데이터 · 금융위원회 공공데이터포털',rows}
}
