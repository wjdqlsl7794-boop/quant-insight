import {summary,segments} from './episode-math.js'
export const features=['momentum','weak','midTrend','longTrend','lowVol','lowBeta']
export const terms=['1D','1W','1M','3M','6M','YTD','1Y']
const num=Number.isFinite
export function grade(s,active,minN=12,threshold=0){
  if(s.nExcess<minN||!num(s.excess)||!num(active))return '판단 보류'
  if(s.excess>threshold)return active>threshold?'과거 우수 · 현재 우수':'과거 우수 · 현재 부진'
  return active>threshold?'과거 부진 · 현재 우수':'과거 부진 · 현재 부진'
}
export function confirmation(sample,series,phase,{minN=12,threshold=0,asOf=sample.date}={}){
  const episodes=segments(series.filter(r=>r.month<asOf.slice(0,7))).filter(r=>r.regime===phase)
  const months=sample.months.filter(r=>r.month<asOf.slice(0,7))
  const bench=new Map(months.map(r=>[r.month,r.benchmark]))
  const rows=features.map(factor=>{
    const values=new Map(months.map(r=>[r.month,r[factor]]))
    const past=summary(episodes,{values},bench,new Map())
    const recent=asOf===sample.date?sample.current[factor]:{}
    const active=Object.fromEntries([...terms,'prior'].map(k=>[k,num(recent[k])&&num(sample.current.benchmark[k])?recent[k]-sample.current.benchmark[k]:null]))
    return {factor,past,active,recent,grade:grade(past,active['1M'],minN,threshold)}
  })
  for(const [key,get] of [['pastRank',s=>s.past.excess],['rank',s=>s.active['1M']],['prior',s=>s.active.prior]]){
    rows.filter(s=>num(get(s))).sort((a,b)=>get(b)-get(a)||a.factor.localeCompare(b.factor)).forEach((s,i)=>{s[key]=i+1})
  }
  for(const s of rows)s.shift=s.prior&&s.rank?s.prior-s.rank:null
  return rows.sort((a,b)=>(a.pastRank||99)-(b.pastRank||99))
}
