// Synchronous, descriptive research. Never an investable signal.
import {serial,validateIndexMonths} from './index-strategies.js'
import {closed} from './quant-stats.js'
import {styleRows,publicPairs,monthlyStyles,phases} from './style-math.js'
import {sidePanel} from './rotation.js'
const ok=Number.isFinite
const avg=a=>a.length?a.reduce((n,x)=>n+x,0)/a.length:null
const valid=x=>ok(x)&&x>=-1
const vol=a=>{const m=avg(a);return a.length<2?null:Math.sqrt(a.reduce((n,x)=>n+(x-m)**2,0)/(a.length-1))}
export const growth=a=>a.length&&a.every(valid)?a.reduce((w,r)=>w*(1+r),1)-1:null
export const phaseKeys=Object.keys(phases)
export function segments(rows){
  const list=[]
  let previous=-Infinity
  for(const row of rows){
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(row.month)||serial(row.month)<=previous)throw Error('국면 기준월 확인')
    const t=serial(row.month)
    if(phaseKeys.includes(row.regime)){
      if(!list.length||list.at(-1).regime!==row.regime||t!==previous+1||serial(list.at(-1).end)!==t-1)
        list.push({regime:row.regime,start:row.month,rows:[]})
      const g=list.at(-1);g.end=row.month;g.rows.push(row)
    }
    previous=t
  }
  return list
}
export function drawdown(a){
  if(a.length<2||!a.every(valid))return null
  let w=1,peak=1,min=0
  for(const r of a){w*=1+r;peak=Math.max(w,peak);min=Math.min(min,w/peak-1)}
  return min
}
const ratio=a=>{const s=vol(a);return s>1e-12?Math.sqrt(12)*avg(a)/s:null}
export function summary(intervals,asset,bench,rf){
  // Missing return months bar that episode from path statistics. No stitching.
  const obs=[],dd=[]
  for(const run of intervals){
    const a=run.rows.map(({month})=>asset.values.get(month))
    const d=drawdown(a)
    if(ok(d))dd.push(d)
    for(const [i,{month}] of run.rows.entries())if(valid(a[i]))obs.push({month,r:a[i],bm:bench.get(month),rf:rf.get(month)})
  }
  const n=obs.length,ret=obs.map(o=>o.r),zero=asset.spread
  const b=zero?ret:obs.filter(o=>valid(o.bm)).map(o=>o.r-o.bm)
  const s=zero?ret:obs.filter(o=>valid(o.rf)).map(o=>o.r-o.rf)
  const all=n===intervals.reduce((n,g)=>n+g.rows.length,0),one=intervals.length===1&&all
  return {n,mean:avg(ret),excess:zero?null:avg(b),nExcess:zero?0:b.length,nSharpe:s.length,
    sharpe:ratio(s),ir:zero?null:ratio(b),worst:dd.length?Math.min(...dd):null,avgDD:avg(dd),paths:dd.length,
    total:one?growth(ret):null,activeTotal:one&&!zero&&b.length===n?growth(ret)-growth(obs.map(o=>o.bm)):null,
    hit:n?ret.filter(x=>x>0).length/n:null,sd:vol(ret),se:n>1?vol(ret)/Math.sqrt(n):null}
}
function monthly(rows,k,close=true){
  const map=new Map()
  for(const [i,r] of rows.entries()){
    if(close&&!closed(r,i===rows.length-1))continue
    const m=r.month||r.date.slice(0,7)
    if(map.has(m))throw Error('자료 기준월 중복')
    if(valid(r[k]))map.set(m,r[k])
  }
  return map
}
export function panels(data,local,weights,w){
  const groups=[],raw=data.market?.indexMonths||[],indices=validateIndexMonths(raw)?raw:[]
  const assets=(list,rows,close=false,spread=false)=>Object.entries(list).map(([id,name])=>({id,name,spread,values:monthly(rows,id,close)})).filter(a=>a.values.size)
  const add=(id,name,list,label)=>{if(list.length)groups.push({id,name,list,label})}
  const bm=assets({kospi:'코스피',kosdaq:'코스닥'},indices)
  const rf=monthly(weights?.[w]||[],'RF')
  const user=local.indices
  if(user){
    const style=user.list.filter(k=>k.id!=='IKQ001').map(k=>({id:k.id,name:k.name,values:monthly(user.rows,k.id)}))
    if(local.dg)style.push({id:'dg',name:'FnGuide 모멘텀',values:monthly(local.dg.rows,'FI00.WLT.MMT')})
    add('style','기기 보관 스타일 지수',style,'WMI · WISE · KRX 등 지수 고유 가중')
  }else if(local.dg)add('style','기기 보관 스타일 지수',assets({'FI00.WLT.MMT':'FnGuide 모멘텀'},local.dg.rows,true),'FnGuide · 지수 고유 가중')
  if(local.portfolio?.rows?.length){
    const panel=sidePanel(local.portfolio.rows,w)
    add('legs','기기 보관 스타일 구성군',assets(Object.fromEntries(panel.list.map(a=>[a.id,a.name])),panel.rows,true),'KoreaFactors 포트폴리오의 매수군 및 매도 전 기초군')
  }
  const price=styleRows(data.market?.styles,w).filter(x=>x.id!=='market').map(x=>({id:x.id,name:x.label,values:monthly(monthlyStyles(x.rows),'r',false)})).filter(x=>x.values.size)
  add('price','자체 가격 스타일',price,'종목 기준 · 공개 시세')
  add('index','공개 시장지수 전략',assets({kospi:'코스피',kosdaq:'코스닥',blend:'두 시장 50%씩',momentum:'강세 시장 선택',lowVol:'저변동 시장 선택'},indices.map(x=>({...x,blend:(x.kospi+x.kosdaq)/2}))),'코스피·코스닥 가격지수 · 종목 특성과 별도')
  add('official','기기 보관 한국 6팩터',assets({'MKT-RF':'시장 초과',SMB:'규모',HML:'가치',RMW:'수익성',CMA:'보수적 투자',MOM:'모멘텀'},weights?.[w]||[],true,true),'KoreaFactors · 무위험수익률 재차감 없음')
  const pairs=publicPairs(data.market?.styles,w).map(p=>({id:p.label,name:p.label,spread:true,values:monthly(monthlyStyles(p.rows),'r',false)})).filter(x=>x.values.size)
  add('pairs','자체 가격 롱숏',pairs,'QuantPort · 매수 100%와 매도 100%의 일간 수익률 차이')
  return {groups,bm,rf}
}
export function rankRun(run,group,bench,rf){
  if(!group)return []
  return group.list.map(a=>({...a,...summary([run],a,bench,rf)})).filter(x=>ok(x.total)).sort((a,b)=>b.total-a.total)
}
