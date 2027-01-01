// Schema 1 keeps V1 customs and ECOS histories independent. V2 uses exactly
// the ECOS specification, including on previously published snapshots.
export const KR_MODEL_ID='KR_PUBLIC_REGIME_V2'
const ids=['KR_CLI','KOSPI','ECOS_SEMI','CURVE_KR']
const serial=m=>Number(m.slice(0,4))*12+Number(m.slice(5,7))
const finite=Number.isFinite
const near=(a,b)=>finite(a)&&finite(b)&&Math.abs(a-b)<1e-9

export function koreaModel(macro){
  const model=macro?.krProxy
  if(model?.id!=='KR_ECOS_VALUE_INDEX_V1'||!Array.isArray(model.series)||
     !Array.isArray(model.inputs)||model.inputs.length!==4||ids.some((id,i)=>model.inputs[i]?.id!==id))return null
  for(const [i,r] of model.series.entries()){
    const previous=model.series[i-1]
    if(!/^20\d\d-(0[1-9]|1[012])$/.test(r?.month)||previous?.month>=r.month||
       !Array.isArray(r.z)||r.z.length!==4||!r.z.every(finite)||!near(r.level,r.z.reduce((a,b)=>a+b,0)/4)||
       !near(r.raw,r.level)||!r.z.every((v,j)=>near(v/4,r.contributions?.[j])))return null
    const delta=previous&&serial(previous.month)+1===serial(r.month)?r.level-previous.level:null
    const regime=!delta||!r.level?null:r.level>0?(delta>0?'Expansion':'Slowdown'):(delta>0?'Recovery':'Contraction')
    if((delta===null?r.delta!==null:!near(r.delta,delta))||r.regime!==regime)return null
  }
  return {...model,id:KR_MODEL_ID}
}

// Count only uninterrupted labelled months. Rank historical analogues by
// unweighted Euclidean distance in the two plotted coordinates, skipping
// the current episode. One nearest point from each previous episode.
export function episodes(rows){
  const last=rows?.at(-1),previous=[]
  if(!last?.regime||!finite(last.delta))return {duration:0,nearest:[]}
  let current=[]
  for(const row of rows){
    if(row.regime!==last.regime||!finite(row.delta))continue
    if(current.length&&serial(current.at(-1).month)+1!==serial(row.month)){
      previous.push(current)
      current=[]
    }
    current.push(row)
  }
  const score=r=>Math.hypot(r.level-last.level,r.delta-last.delta)
  const nearest=previous.map(group=>group.reduce((a,b)=>score(a)<score(b)?a:b))
    .sort((a,b)=>score(a)-score(b)).slice(0,3)
  return {duration:current.length,nearest}
}

// Correlation and agreement are restricted to shared, classified months.
// Transition mismatches count calendar months in exactly one transition set.
export function compareRegimes(publicRows,researchRows){
  const other=new Map(researchRows.map(r=>[r.month,r]))
  const pairs=publicRows.filter(p=>p.regime&&other.get(p.month)?.regime).map(p=>[p,other.get(p.month)])
  const n=pairs.length
  if(!n)return null
  const center=i=>pairs.reduce((sum,p)=>sum+p[i].level,0)/n
  const a=center(0),b=center(1)
  let xx=0,xy=0,yy=0,agree=0,transitions=0,adjacent=0
  for(const [i,[x,y]] of pairs.entries()){
    const prev=pairs[i-1]
    xx+=(x.level-a)**2
    xy+=(x.level-a)*(y.level-b)
    yy+=(y.level-b)**2
    if(x.regime===y.regime)agree++
    if(prev&&serial(x.month)===serial(prev[0].month)+1){
      adjacent++
      if((x.regime!==prev[0].regime)!==(y.regime!==prev[1].regime))transitions++
    }
  }
  return {n,correlation:xx*yy>0?xy/Math.sqrt(xx*yy):null,agreement:agree/n,transitions,adjacent}
}

// Condition on completed return months t+1. Compare strategies within the
// same family on their common observations, never across incompatible legs.
export function conditionalReturns(kr,rows,keys,relative=false){
  const labels=new Map(kr.map(p=>[serial(p.month)+1,p.regime]))
  const seen=new Set()
  const buckets={Recovery:[],Expansion:[],Slowdown:[],Contraction:[]}
  for(const row of rows){
    if(seen.has(row.month))throw Error('월별 기준 중복')
    seen.add(row.month)
    const group=labels.get(serial(row.month))
    if(!Object.hasOwn(buckets,group)||!keys.every(k=>finite(row[k])&&row[k]>-1)||(relative&&!finite(row.kospi)))continue
    buckets[group].push(row)
  }
  return Object.fromEntries(keys.map(k=>[k,Object.fromEntries(Object.entries(buckets).map(([phase,group])=>{
    const xs=group.map(row=>row[k]-(relative?row.kospi:0)),n=xs.length
    const mean=n?xs.reduce((s,v)=>s+v,0)/n:null
    const sd=n>1?Math.sqrt(xs.reduce((s,v)=>s+(v-mean)**2,0)/(n-1)):null
    return [phase,{n,mean,sd,hit:n?xs.filter(v=>v>0).length/n:null}]
  }))]))
}
