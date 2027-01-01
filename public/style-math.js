// Public aggregate cache for the network-isolated factors page. Never serialize a
// response object, a stock-level row, portfolio data or any imported material.
const cacheKey='quantport.public.style.summary.v1'
const ids=['large','mid','small','momentum','lowVol','market']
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
  if(macro?.kr?.id==='KR_PUBLIC_REGIME_V1'&&Array.isArray(macro.kr.series)){
    let last=''
    for(const r of macro.kr.series){
      if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(r?.month)||r.month<=last)return {styles:[...map.values()],kr:[]}
      last=r.month
      if(Object.hasOwn(phases,r.regime)&&finite(r.level)&&finite(r.delta))series.push({month:r.month,regime:r.regime,level:r.level,delta:r.delta})
    }
  }
  return {styles:[...map.values()],kr:series}
}
export function rememberPublic(data,storage){
  try{
    const store=storage??localStorage
    const next=publicOnly(data)
    if(!next.styles.length&&!next.kr.length)return
    const previous=readPublic(store)
    for(const key of ['styles','kr']){
      const last=x=>key==='styles'?x.styles.map(s=>s.series.at(-1).date).sort().at(-1):x.kr.at(-1)?.month
      if((last(next)??'')<(last(previous)??''))next[key]=previous[key]
    }
    store.setItem(cacheKey,JSON.stringify(next))
  }catch{} // The analytics still run when storage is disabled.
}
export function readPublic(storage){
  try{
    const data=JSON.parse((storage??localStorage).getItem(cacheKey))
    return publicOnly({market:{styles:data.styles},macro:{kr:{id:'KR_PUBLIC_REGIME_V1',series:data.kr}}})
  }catch{return {styles:[],kr:[]}}
}
const labels={large:'대형주',mid:'중형주',small:'소형주',lowVol:'저변동성',momentum:'모멘텀',market:'시장 전체'}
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
    return {id:s.id,label:labels[s.id],rows}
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
  const xs=styleRows(styles,w)
  const large=xs.find(s=>s.id==='large'),small=xs.find(s=>s.id==='small')
  if(!large||!small)return []
  return small.rows.map((r,i)=>{
    const a=large.rows[i].r
    return {...r,long:r.r,short:a,r:valid(a)&&valid(r.r)?val(r.r-a):null}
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
export function conditionalStyle(rows,kr){
  const lookup=new Map(kr.map(x=>[serial(x.month)+1,x.regime]))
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
