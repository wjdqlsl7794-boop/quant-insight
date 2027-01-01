// V6 decision view. Keep the underlying KR_PUBLIC_REGIME_V2 and all its input dates intact.
import {koreaModel} from './kr-model.js'
import {kalmanSeries,KR_KALMAN_ID} from './kalman.js'
export const sampleBand=n=>n<1?'공통월 없음':n<12?'표본 부족':n<36?'제한적 연구':'상대적으로 충분'
export function decisionModel(macro){
 const raw=koreaModel(macro)
 if(!raw)return null
 return {...raw,id:KR_KALMAN_ID,series:kalmanSeries(raw.series)}
}
export function distribution(rows,key,limit=252){
 if(![252,756,1260].includes(limit))throw Error('비교 기간 오류')
 const last=rows.at(-1)
 if(!last||!Number.isFinite(last[key]))return null
 const latest=last[key],prior=rows.slice(-1-limit,-1)
 if(prior.some((x,i)=>!x.date||x.date>=last.date||i&&x.date<=prior[i-1].date))throw Error('비교일 중복 또는 역전')
 const sample=prior.filter(r=>key!=='ad'||r.adSince===last.adSince).map(r=>r[key]).filter(Number.isFinite).sort((a,b)=>a-b)
 const n=sample.length
 const median=n?(sample[Math.floor(n/2)]+sample[Math.floor((n-1)/2)])/2:null
 const rank=n>=60?(sample.filter(v=>v<latest).length+.5*sample.filter(v=>v===latest).length)/n:null
 return {n,latest,rank,min:sample[0]??null,max:sample.at(-1)??null,median,
  label:n<60?'표본 부족':n<126?'잠정 단기':n<limit?'부분 표본':limit/252+'년'}
}
// No effective date in the future, no use of sector-internal Z scores.
export function valuationBySector(stocks,sectors,items,market='ALL',w='vw'){
 const out=new Map()
 for(const s of stocks){
  const k=sectors[s.code],f=items.get(s.code)
  if(!k||!f||!(s.cap>0&&s.value>0)||market!=='ALL'&&s.market!==market)continue
  if(!out.has(k))out.set(k,[])
  out.get(k).push({f,w:w==='vw'?s.cap:1})
 }
 const average=(list,key)=>{
   const a=list.filter(x=>Number.isFinite(x.f[key]))
   const v=a.length>=3?a.reduce((sum,x)=>sum+x.f[key]*x.w,0)/a.reduce((sum,x)=>sum+x.w,0):null
   return {v,n:a.length}
 }
 return new Map([...out].map(([k,list])=>{
  const bp=average(list,'bp'),ep=average(list,'ep'),roe=average(list,'roe')
  return [k,{n:bp.n,pbr:bp.v>0?1/bp.v:null,per:ep.v>0?1/ep.v:null,roe:roe.v,nRoe:roe.n}]
 }))
}

// Fully local, hypothetical capital split. Cash/short proceeds stay separate.
// Redistribution uses the ORIGINAL uncapped long targets, never market returns.
export function scenario(rows,{core=.7,limit=.1,mode='long',sector='ALL',w='ew'}={}){
 if(![limit,core].every(Number.isFinite)||limit<=0||limit>1||core<0||core>1||!['long','pair'].includes(mode)||!['ew','vw'].includes(w))throw Error('설정 범위 확인')
 if(!rows.length||new Set(rows.map(x=>x.code)).size!==rows.length||rows.some(r=>!(r.cap>0&&Number.isFinite(r.cap)&&Number.isFinite(r.score))))throw Error('종목과 선호점수 확인')
 const sum=xs=>xs.reduce((a,b)=>a+b,0)
 const pick=q=>rows.filter(x=>x.quintile===q&&(sector==='ALL'||x.sector===sector))
 const weights=xs=>{
  const m=sum(xs.map(x=>w==='ew'?1:x.cap))
  if(!m&&core<1)throw Error('선택한 분위에 해당 종목이 없습니다.')
  return new Map(xs.map(x=>[x.code,(w==='ew'?1:x.cap)/m]))
 }
 const long=weights(pick(1)),short=mode==='pair'?weights(pick(5)):new Map()
 const whole=sum(rows.map(x=>x.cap))
 const target=rows.map(x=>{
   const before=x.cap/whole
   const after=before*core+(1-core)*((long.get(x.code)||0)-(short.get(x.code)||0))
   return {...x,before,after,original:after}
 })
 for(const sign of [1,-1]){
   const sleeve=target.filter(x=>x.original*sign>0)
   let rest=sum(sleeve.map(x=>Math.abs(x.original))),pool=sleeve
   while(rest>1e-12){
    if(pool.length*limit<rest-1e-10||!pool.length)throw Error('단일 종목 상한으로 목표 비중 배분 불가')
    const base=sum(pool.map(x=>Math.abs(x.original)))
    for(const r of pool)r.after=r.original*rest/base
    const over=pool.filter(r=>Math.abs(r.after)>limit+1e-12)
    if(!over.length)break
    for(const r of over)r.after=sign*limit
    rest-=over.length*limit
    pool=pool.filter(r=>!over.includes(r))
   }
 }
 const gross=sum(target.map(r=>Math.abs(r.after))),net=sum(target.map(r=>r.after)),cash=1-net
 const sectors=new Map()
 for(const r of target){
   const k=r.sector||'미분류',s=sectors.get(k)||{name:k,before:0,after:0}
   s.before+=r.before;s.after+=r.after;sectors.set(k,s)
 }
 const turnover=sum(target.map(r=>Math.abs(r.after-r.before)))
 return {target,sectors:[...sectors.values()],gross,net,cash,turnover,scoreBefore:sum(target.map(r=>r.before*r.score)),scoreAfter:sum(target.map(r=>r.after*r.score))}
}
