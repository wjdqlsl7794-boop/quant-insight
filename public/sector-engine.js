import {sectorMap,sectorRelease} from './sector-map.js'
export {sectorMap,sectorRelease,sectorCredit,industry} from './sector-map.js'
import {screenV5,screenFactors} from './screen-v5.js'

const finite=Number.isFinite
const sum=rows=>rows.reduce((s,v)=>s+v,0)
const weighted=(rows,key,w)=>sum(rows.map(r=>r[key]*(w==='vw'?r.cap:1)))/sum(rows.map(r=>w==='vw'?r.cap:1))
const order=(a,b)=>b.month-a.month||a.sector.localeCompare(b.sector,'ko')
const names={day:1,week:5,month:21,quarter:63,half:126,year:252}
export const unknown='미분류'
function basket(tape,i,market,w,map){
  const prior=tape[i-1],current=tape[i]
  const groups=new Map(),sectors=map(prior.date,prior.stocks)
  // Sector benchmarks use the broad prior active quote pool. Screener-specific
  // thresholds apply only to factor exposures and in-sector selection.
  let total=0,cap=0,identified=0
  for(const s of prior.stocks){
    if((market!=='ALL'&&market!==s.market)||!(s.cap>0&&s.close>0&&s.value>0)||s.delisted||s.suspended||s.managed||s.tradable===false)continue
    const key=sectors[s.code]??unknown
    if(!groups.has(key))groups.set(key,[])
    total++;cap+=s.cap
    if(key!==unknown)identified+=s.cap
    const q=current.byCode.get(s.code)
    const valid=q?.market===s.market&&q.name===s.name&&!q.delisted&&q.close>0&&finite(q.value)&&q.value>=0&&finite(q.rate)&&Math.abs(q.rate)<=30.5&&
      !q.break&&!q.corporateAction
    // The descriptive index reads the FSC's published rate against its own base
    // price. Flag a new reference price or no turnover. These are not fills.
    groups.get(key).push({cap:s.cap,r:valid?q.rate/100:null,value:valid?q.value:null,prev:s.value,
      reset:valid&&Math.abs(q.close/s.close-1-q.rate/100)>.005,inactive:valid&&(q.value===0||q.suspended||q.tradable===false)})
  }
  const values=new Map()
  for(const [sector,rows] of groups){
    const n=rows.length,groupCap=sum(rows.map(r=>r.cap)),matched=rows.filter(r=>finite(r.r))
    const complete=matched.length===n
    const ew=complete?weighted(rows,'r','ew'):null,vw=complete?weighted(rows,'r','vw'):null
    const share=w==='vw'?groupCap/cap:n/total,day=w==='vw'?vw:ew
    values.set(sector,{sector,n,matched:matched.length,day,ew,vw,share,cap:groupCap,
      resets:matched.filter(x=>x.reset).length,inactive:matched.filter(x=>x.inactive).length,
      impact:complete?share*day:null,breadth:matched.length?matched.filter(r=>r.r>0).length/matched.length:null,
      tradingValue:complete?sum(rows.map(r=>r.value)):null,valueChange:complete?sum(rows.map(r=>r.value))/sum(rows.map(r=>r.prev))-1:null})
  }
  return {values,cap,capShare:cap?identified/cap:null,total,mapped:total-(values.get(unknown)?.n??0)}
}
function compound(history,sector,n,end=history.length){
  if(!(n>0&&end>=n))return null
  let wealth=1
  for(let k=end-n;k<end;k++){
    const value=history[k].values.get(sector)?.day
    if(!finite(value))return null
    wealth*=1+value
  }
  return wealth-1
}
function sectorExposures(scores,lookup,sectorCap,w){
  const bySector=new Map()
  for(const r of scores){
    const sector=lookup[r.code]
    if(!sector||!finite(r.score)||!(r.cap>0))continue
    if(!bySector.has(sector))bySector.set(sector,[])
    bySector.get(sector).push(r)
  }
  const out=new Map()
  for(const [sector,cap] of sectorCap){
    const list=bySector.get(sector)||[]
    out.set(sector,{z:list.length>=3?weighted(list,'score',w):null,n:list.length,
      capShare:cap>0?sum(list.map(r=>r.cap))/cap:null})
  }
  return out
}
export function sectorReport(tape,options={}){
  const {i=tape.length-1,market='ALL',w='vw',fields=['momentum','lowVol','small','growth','value','quality','liquid'],
    sectorsAt=sectorMap}=options
  if(!Number.isInteger(i)||i<1||i>=tape.length||!['ew','vw'].includes(w)||!['ALL','KOSPI','KOSDAQ'].includes(market))throw Error('업종 집계 조건 오류')
  const date=tape[i].date,signal=tape[i-1].date
  const sectors=sectorsAt(signal,tape[i-1].stocks)
  const history=[]
  for(let k=Math.max(i-251,1);k<=i;k++)history.push(basket(tape,k,market,w,sectorsAt))
  const {values,cap,capShare,total,mapped}=history.at(-1)
  const sectorCap=new Map([...values].map(([key,v])=>[key,v.cap]))
  const metrics={}
  const {screen=screenV5,factorList=screenFactors}=options
  const factors=[...new Set([...fields,options.factor])].filter(key=>factorList.includes(key))
  for(const factor of factors){
    const scored=screen(tape,{...options,scope:'market',i,sector:'ALL',market:'ALL',size:'ALL',factor,sectors,cut:'base',withChanges:false}).scores
    const eligible=options.size&&options.size!=='ALL'?new Set(screen(tape,{...options,scope:'market',i,sector:'ALL',market,factor,sectors,cut:'base',withChanges:false}).scores.map(r=>r.code)):null
    const subset=scored.filter(r=>(market==='ALL'||r.market===market)&&(!eligible||eligible.has(r.code)))
    metrics[factor]=sectorExposures(subset,sectors,sectorCap,w)
  }
  const horizons={...names,ytd:tape.findIndex(r=>r.date.slice(0,4)===date.slice(0,4))}
  horizons.ytd=horizons.ytd>0?i-horizons.ytd+1:0
  const rows=[]
  for(const [sector,row] of values){
    if(sector===unknown)continue
    const exposure={}
    for(const key of factors)exposure[key]=metrics[key].get(sector)
    const data={...row,exposure,prior:compound(history,sector,21,history.length-5)}
    for(const [name,n] of Object.entries(horizons)){
      const ret=compound(history,sector,n)
      const bm=n>0&&tape[i-n]?.kospi>0&&tape[i].kospi>0?tape[i].kospi/tape[i-n].kospi-1:null
      if(name!=='day')data[name]=ret
      data['excess'+name[0].toUpperCase()+name.slice(1)]=finite(ret)&&finite(bm)?ret-bm:null
    }
    const series=history.slice(-21).map(s=>s.values.get(sector)?.day)
    const mean=sum(series)/21
    data.vol=series.length===21&&series.every(finite)?Math.sqrt(252*sum(series.map(x=>(x-mean)**2))/20):null
    rows.push(data)
  }
  const ranked=key=>rows.filter(r=>finite(r[key])).map(r=>({sector:r.sector,month:r[key]})).sort(order).map(r=>r.sector)
  const latest=ranked('month'),previous=ranked('prior')
  for(const row of rows){
    const a=latest.indexOf(row.sector),b=previous.indexOf(row.sector)
    row.rank=a<0?null:a+1
    row.shift=a<0||b<0?null:b-a
  }
  rows.sort((a,b)=>(a.rank??Infinity)-(b.rank??Infinity)||a.sector.localeCompare(b.sector,'ko'))
  return {date,signal,rows,total,mapped,cap,capShare,factors,sectors,unmapped:values.get(unknown),
    version:screen===screenV5?'QP_SECTOR_V5':'QP_SECTOR_V6',release:sectorRelease(signal)?.day??null,history:history.length}
}
