import {serial,validateIndexMonths} from './index-strategies.js'
const ok=Number.isFinite
const mean=a=>a.length?a.reduce((s,v)=>s+v,0)/a.length:null
const product=a=>Math.expm1(a.reduce((s,v)=>s+Math.log1p(v),0))
const median=a=>{const b=a.toSorted((x,y)=>x-y);return mean(b.slice(Math.floor((a.length-1)/2),Math.floor(a.length/2)+1))}
const valid=v=>ok(v)&&v>-1
export const groups=['Recovery','Expansion','Slowdown','Contraction']
export function indexSet(raw){
  if(!validateIndexMonths(raw))return null
  const rows=raw.filter(r=>[r.lowVol,r.momentum].every(valid)).map(x=>({...x,equal:(x.kospi+x.kosdaq)/2}))
  return {names:{kospi:'코스피',kosdaq:'코스닥',equal:'양 시장 50%씩',momentum:'6개월 강세 시장',lowVol:'12개월 저변동 시장'},rows,benchmark:'kospi',type:'index'}
}
function joint(panel){
  const ids=Object.keys(panel.names)
  const map=new Map()
  for(const row of panel.rows){
    // Device archives include KoreaFactors observations from 1980 onward.
    // Only exact calendar matches with a classified month enter the analysis.
    if(!/^(?:19|20)\d\d-(0[1-9]|1[0-2])$/.test(row.month))throw Error('월 형식 오류')
    const t=serial(row.month)
    if(map.has(t))throw Error('중복 관측월')
    if(ids.every(k=>valid(row[k]))&&(!panel.benchmark||valid(row[panel.benchmark])))map.set(t,row)
  }
  return map
}
function stats(a,excess){
  const n=a.length,m=mean(a),sd=n>1?Math.sqrt(a.reduce((s,v)=>s+(v-m)**2,0)/(n-1)):null
  return {n,mean:m,hit:n?a.filter(x=>x>0).length/n:null,sd,se:n>1?sd/Math.sqrt(n):null,
    sharpe:excess&&sd>0?Math.sqrt(12)*m/sd:null}
}
export function matrix(panel,series,lag=1,excess=false){
  if(![0,1].includes(lag)||excess&&!panel.benchmark)throw Error('비교 기준 확인')
  const all=joint(panel),keys=Object.keys(panel.names).filter(k=>!excess||k!==panel.benchmark)
  const matches=series.filter(x=>groups.includes(x.regime)&&all.has(serial(x.month)+lag))
  const columns=groups.map(id=>{
    const obs=matches.filter(r=>r.regime===id).map(x=>all.get(serial(x.month)+lag))
    return {id,n:obs.length,stats:Object.fromEntries(keys.map(k=>[k,stats(obs.map(r=>excess?r[k]-r[panel.benchmark]:r[k]),panel.type==='factor')]))}
  })
  return {keys,columns,matched:matches.map(x=>all.get(serial(x.month)+lag).month)}
}
function drawdown(returns){
  let wealth=1,peak=1,dd=0
  for(const r of returns){wealth*=1+r;peak=Math.max(peak,wealth);dd=Math.min(dd,wealth/peak-1)}
  return dd
}
export function forward(panel,series,test,asset,n){
  if(![1,3,6].includes(n)||!Object.hasOwn(panel.names,asset))throw Error('분석 대상 확인')
  const map=joint(panel),events=[]
  for(const r of series){
    if(!test(r))continue
    const slice=Array.from({length:n},(_,j)=>map.get(serial(r.month)+1+j))
    if(slice.some(x=>!x))continue
    const a=slice.map(x=>x[asset]),ret=product(a)
    const bench=panel.benchmark?product(slice.map(x=>x[panel.benchmark])):null
    events.push({month:r.month,ret,bench,dd:drawdown(a)})
  }
  if(!events.length)return null
  const a=events.map(x=>x.ret),b=events.map(x=>x.bench)
  return {n:events.length,mean:mean(a),median:median(a),hit:a.filter(x=>x>0).length/a.length,
    bench:panel.benchmark?mean(b):null,excess:panel.benchmark?mean(a)-mean(b):null,
    dd:Math.min(...events.map(x=>x.dd)),events}
}
