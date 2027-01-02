// Public aggregate cache for the network-isolated factors page. Never serialize a
// response object, a stock-level row, portfolio data or any imported material.
import {koreaModel} from './kr-model.js'
import {kalmanSeries} from './kalman.js'

// The compact cache drops unclassified months, including the initial level.
// Filter a validated full release first and never splice cached phase labels.
export function styleRegimes(baseline,live){
  const seed=koreaModel(baseline)?.series??[]
  const next=koreaModel(live)?.series??[]
  const current=next.length&&(!seed.length||(next[0].month<=seed[0].month&&next.at(-1).month>=seed.at(-1).month))
  return kalmanSeries(current?next:seed).filter(r=>r.regime)
}
const cacheKey='quantport.public.style.summary.v1'
export const styleLabels={large:'대형주',mid:'중형주',small:'소형주',lowVol:'저변동성',momentum:'단기 강세',market:'시장 전체',
  weak:'단기 약세',highVol:'고변동성',lowBeta:'저베타',highBeta:'고베타',liquid:'고유동성',illiquid:'저유동성',longTrend:'장기 모멘텀'}
const ids=Object.keys(styleLabels)
const v2='KR_PUBLIC_REGIME_V2'
const v1='KR_PUBLIC_REGIME_V1'
export const phases={Recovery:'회복',Expansion:'확장',Slowdown:'후퇴',Contraction:'수축'}
const finite=Number.isFinite
const valid=n=>finite(n)&&n>-1
const val=n=>valid(n)?n:null
const dateOK=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s)&&finite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s
const serial=s=>Number(s.slice(0,4))*12+Number(s.slice(5,7))
const sum=values=>values.reduce((a,b)=>a+b,0)
const compound=values=>values.length&&values.every(valid)?Math.expm1(sum(values.map(Math.log1p))):null
export const terms=['1D','1W','1M','3M','6M','YTD','1Y']
const days={'1D':1,'1W':5,'1M':21,'3M':63,'6M':126,'1Y':252}

function cleanSeries(input){
  if(!Array.isArray(input))return []
  let last=''
  const out=[]
  for(const r of input){
    if(!dateOK(r?.date)||r.date<=last)return []
    out.push({date:r.date,baseDate:dateOK(r.baseDate)?r.baseDate:null,vw:val(r.vw),ew:val(r.ew),n:Number.isSafeInteger(r.n)&&r.n>0?r.n:null})
    last=r.date
  }
  return out
}
function publicOnly(data){
  const {market,macro}=data??{}
  const map=new Map()
  for(const s of Array.isArray(market?.styles)?market.styles:[]){
    if(!ids.includes(s?.id)||map.has(s.id))continue
    const series=cleanSeries(s.series)
    if(series.length)map.set(s.id,{id:s.id,series})
  }
  const series=[]
  const primary=koreaModel(macro)??macro?.kr
  const modelId=primary?.id===v2?v2:v1
  if([v1,v2].includes(primary?.id)&&Array.isArray(primary.series)){
    let last=''
    for(const r of primary.series){
      if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(r?.month)||r.month<=last)return {styles:[...map.values()],kr:[]}
      last=r.month
      if(Object.hasOwn(phases,r.regime)&&finite(r.level)&&finite(r.delta))series.push({month:r.month,regime:r.regime,level:r.level,delta:r.delta})
    }
  }
  return {styles:[...map.values()],kr:series,modelId}
}
export function rememberPublic(data,storage){
  try{
    const store=storage??localStorage
    const next=publicOnly(data)
    if(!next.styles.length&&!next.kr.length)return
    const previous=readPublic(store)
    for(const key of ['styles','kr']){
      const last=x=>key==='styles'?x.styles.map(s=>s.series.at(-1).date).sort().at(-1):x.kr.at(-1)?.month
      if(key==='kr'&&previous.modelId===v2&&next.modelId!==v2||
        (key!=='kr'||previous.modelId===next.modelId||!next.kr.length)&&(last(next)??'')<(last(previous)??'')){
        next[key]=previous[key]
        if(key==='kr')next.modelId=previous.modelId
      }
    }
    store.setItem(cacheKey,JSON.stringify(next))
  }catch{} // The analytics still run when storage is disabled.
}
export function readPublic(storage){
  try{
    const data=JSON.parse((storage??localStorage).getItem(cacheKey))
    return publicOnly({market:{styles:data.styles},macro:{kr:{id:data.modelId??v1,series:data.kr}}})
  }catch{return {styles:[],kr:[]}}
}

export function styleRows(styles,w){
  if(!['vw','ew'].includes(w))throw Error('가중 방식 오류')
  const {styles:checked}=publicOnly({market:{styles}})
  const dates=[...new Set(checked.flatMap(s=>s.series.map(r=>r.date)))].sort()
  return checked.map(s=>{
    const lookup=new Map(s.series.map(r=>[r.date,r]))
    const rows=dates.map((date,i)=>{
      const r=lookup.get(date),prior=dates[i-1]
      const gap=prior&&(r?.baseDate?r.baseDate!==prior:Date.parse(date)-Date.parse(prior)>10*86400000)
      return {date,baseDate:r?.baseDate??prior,r:gap?null:r?.[w]??null,n:r?.n??null}
    })
    return {id:s.id,label:styleLabels[s.id],rows}
  })
}
export function windowRows(rows,term){
  if(!rows.length)return []
  if(term==='ALL')return rows
  const year=rows.at(-1).date.slice(0,4)
  if(term==='YTD'){
    const start=rows.findIndex(row=>row.date.startsWith(year))
    const anchor=rows[start].baseDate??rows[start-1]?.date
    return anchor?.startsWith((Number(year)-1)+'-12')&&anchor.slice(8)>='20'?rows.slice(start):[]
  }
  return days[term]&&rows.length>=days[term]?rows.slice(-days[term]):[]
}
export function stylePerformance(styles,w,term,levels=[],relative=false){
  const index=new Map()
  for(const p of Array.isArray(levels)?levels:[]){
    if(dateOK(p?.date)&&finite(p.value)&&p.value>0)index.set(p.date,index.has(p.date)?null:p.value)
  }
  const metric=(rows,t)=>{
    const slice=windowRows(rows,t)
    const value=compound(slice.map(v=>v.r))
    if(!relative||value===null)return value
    const base=index.get(slice[0].baseDate),end=index.get(slice.at(-1).date)
    return base&&end?value-(end/base-1):null
  }
  const data=styleRows(styles,w).map(s=>({...s,values:Object.fromEntries(terms.map(t=>[t,metric(s.rows,t)])),prior:metric(s.rows.slice(0,-1),term)}))
  const rank=(r,read)=>!finite(read(r))||r.id==='market'?null:1+data.filter(s=>s.id!=='market'&&finite(read(s))&&read(s)>read(r)+1e-12).length
  for(const s of data){
    s.rank=rank(s,x=>x.values[term])
    const prior=rank(s,x=>x.prior)
    const samePeers=data.every(r=>r.id==='market'||finite(r.prior)===finite(r.values[term]))
    s.shift=s.rank&&prior&&samePeers?prior-s.rank:null
  }
  return data.sort((a,b)=>(a.rank??99)-(b.rank??99))
}

// Style spread ≠ published SMB. Rebalance the two sides daily and compound
// that day's spread. Do not subtract two terminal wealth values.
export function sizeSpread(styles,w){
  return priceSpread(styles,w,'small','large')
}
export function priceSpread(styles,w,longId,shortId){
  if(longId===shortId)return []
  const xs=styleRows(styles,w)
  const large=xs.find(s=>s.id===shortId),small=xs.find(s=>s.id===longId)
  if(!large||!small)return []
  return small.rows.map((r,i)=>{
    const other=large.rows[i],a=other.r
    if(!valid(a)||!valid(r.r)||r.baseDate!==other.baseDate)return {date:r.date,baseDate:r.baseDate,long:null,short:null,r:null}
    return {date:r.date,baseDate:r.baseDate,long:r.r,short:a,r:val(r.r-a)}
  })
}
export function spreadPerformance(rows){
  return terms.map(term=>{
    const sample=windowRows(rows,term)
    const ok=sample.every(r=>valid(r.r))
    return {term,...Object.fromEntries(['long','short','r'].map(k=>[k,ok?compound(sample.map(r=>r[k])):null]))}
  })
}
export function monthlyStyles(rows){
  const groups=new Map()
  for(const r of rows){
    const month=r.date.slice(0,7)
    if(!groups.has(month))groups.set(month,[])
    groups.get(month).push(r)
  }
  const out=[],months=[...groups.keys()]
  // Require observations in the adjacent months. This prevents treating an
  // initial stub or a not-yet-closed terminal month as a full return.
  for(const [i,m] of months.entries()){
    const g=groups.get(m),last=g.at(-1),base=g[0].baseDate
    if(!base||serial(base)+1!==serial(m)||!months[i+1]||serial(months[i+1])!==serial(m)+1||g.length<14||
       last.date.slice(8)<'21'||g[0].date.slice(8)>'10')continue
    const r=compound(g.map(x=>x.r))
    if(valid(r))out.push({date:last.date,r})
  }
  return out
}
export function conditionalStyle(rows,kr,lag=1){
  const lookup=new Map(kr.map(x=>[serial(x.month)+lag,x.regime]))
  const sample=monthlyStyles(rows)
  return Object.fromEntries(Object.keys(phases).map(k=>{
    const points=sample.filter(x=>lookup.get(serial(x.date))===k)
    const n=points.length
    return [k,{n,mean:n?sum(points.map(x=>x.r))/n:null,hit:n?points.filter(x=>x.r>0).length/n:null}]
  }))
}
export function rollingFactors(rows,code,n){
  return rows.map((r,i)=>{
    const window=rows.slice(Math.max(0,i+1-n),i+1)
    const full=window.length===n&&window.every((p,j)=>serial(p.date)===serial(r.date)-n+1+j)
    return {date:r.date,r:full?compound(window.map(x=>x[code])):null}
  })
}
export function conditionalSharpe({mean,sd}){
  return finite(mean)&&finite(sd)&&sd>0?Math.sqrt(12)*mean/sd:null
}

// Retain only the unbroken suffix shared by all displayed legs. A missing
// return must interrupt the plotted and compounded path, never be a flat day.
export function continuous(rows){
  const i=rows.findLastIndex((r,i)=>!valid(r.r)||i>0&&r.baseDate&&r.baseDate!==rows[i-1].date)
  return rows.slice(i+1)
}
export function pairMetrics(rows){
  if(!rows.length||rows.some(r=>!valid(r.r)))return null
  let wealth=1,peak=1,mdd=0,wins=0
  const dd=rows.map(({date,r})=>{
    wealth*=1+r;peak=Math.max(peak,wealth)
    mdd=Math.min(mdd,wealth/peak-1)
    if(r>0)wins++
    return {date,r:wealth/peak-1}
  })
  const returns=rows.map(x=>x.r),mean=sum(returns)/rows.length
  const sd=rows.length>1?Math.sqrt(sum(returns.map(v=>(v-mean)**2))/(rows.length-1)):null
  return {n:rows.length,net:wealth-1,mdd,hit:wins/rows.length,dd,sd}
}
export function rollingDaily(rows,n,kind='return'){
  if(!Number.isSafeInteger(n)||n<1)throw Error('롤링 기간을 확인하세요.')
  return rows.slice(n-1).map((r,i)=>{
    const window=rows.slice(i,i+n)
    const stats=continuous(window).length===n?pairMetrics(window):null
    const value=kind==='sharpe'?(stats?.sd>0?sum(window.map(x=>x.r))/n/stats.sd*Math.sqrt(252):null):stats?.net
    return {date:r.date,r:value??null}
  })
}
export function rollingSharpe(rows,code,n){
  if(!Number.isSafeInteger(n)||n<2)throw Error('롤링 기간을 확인하세요.')
  return rows.slice(n-1).map((r,i)=>{
    const window=rows.slice(i,i+n)
    const values=window.map(x=>x[code])
    const complete=window.every((p,j)=>serial(p.date)===serial(r.date)-n+1+j)
    const stats=complete?pairMetrics(values.map(r=>({r}))):null
    // Match the existing KoreaFactors panel's geometric annual return / sigma.
    return {date:r.date,r:stats?.sd>0?Math.expm1(Math.log1p(stats.net)*12/n)/(stats.sd*Math.sqrt(12)):null}
  })
}
export function publicPairs(styles,w){
  const groups=[['규모','small','large'],['단기 모멘텀','momentum','weak'],['단기 반전','weak','momentum'],
    ['저변동성','lowVol','highVol'],['저베타','lowBeta','highBeta'],['유동성','liquid','illiquid']]
  return groups.map(([label,long,short])=>({label,long,short,rows:continuous(priceSpread(styles,w,long,short))})).filter(x=>x.rows.length)
}
export function rollingRank(items,days){
  const lists=items.filter(s=>s.id!=='market').map(s=>({...s,rows:rollingDaily(s.rows,days)}))
  return lists.map(s=>({...s,rows:s.rows.map(({date,r},i)=>{
    const peers=lists.map(x=>x.rows[i]?.r).filter(finite)
    return {date,r:finite(r)&&peers.length===lists.length?1+peers.filter(v=>v>r+1e-12).length:null}
  })}))
}

// Restrict estimates to a common contiguous window. Constant spreads have
// no correlation and are omitted rather than assigned zero.
export function pairCorrelation(pairs,limit=63){
  if(!Number.isSafeInteger(limit)||limit<2||pairs.length<2)return null
  const n=Math.min(limit,...pairs.map(p=>continuous(p.rows).length))
  if(n<2)return null
  const dates=pairs[0].rows.slice(-n).map(x=>x.date)
  const vectors=[]
  for(const p of pairs){
    const sample=p.rows.slice(-n)
    if(sample.some((r,i)=>r.date!==dates[i]))return null
    const mean=sum(sample.map(x=>x.r))/n
    const delta=sample.map(x=>x.r-mean),norm=Math.hypot(...delta)
    if(norm>1e-12)vectors.push({label:p.label,values:delta.map(v=>v/norm)})
  }
  if(vectors.length<2)return null
  return {n,labels:vectors.map(x=>x.label),values:vectors.map(a=>vectors.map(b=>
    Math.max(-1,Math.min(1,sum(a.values.map((v,i)=>v*b.values[i]))))))}
}

// A spread between published long/short factor returns is not a portfolio
// decomposition. Compound only simultaneous monthly observations.
export function monthlyPair(rows,a,b){
  if(a===b)return []
  let previous=null
  const points=[]
  for(const row of rows){
    if(previous!==null&&serial(row.date)!==previous+1)points.length=0
    previous=serial(row.date)
    if(!valid(row[a])||!valid(row[b])||!valid(row[a]-row[b])){points.length=0;continue}
    points.push({date:row.date,r:row[a]-row[b],long:row[a],short:row[b]})
  }
  return points
}
