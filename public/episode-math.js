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
export const sampleBand=n=>n<1?'공통월 없음':n<6?'탐색적 참고':n<12?'표본 제한':n<24?'분석 가능':'상대적으로 충분'
export function quantiles(values){
  const a=values.filter(ok).sort((x,y)=>x-y)
  if(!a.length)return null
  return [0,.25,.5,.75,1].map(p=>{
    const i=(a.length-1)*p,j=Math.floor(i)
    return a[j]+(i-j)*(a[Math.ceil(i)]-a[j])
  })
}
const ratio=a=>{const s=vol(a);return s>1e-12?Math.sqrt(12)*avg(a)/s:null}
export function summary(intervals,asset,bench,rf){
  // Missing return months bar that episode from path statistics. No stitching.
  const obs=[],dd=[]
  let episodes=0
  for(const run of intervals){
    const a=run.rows.map(({month})=>asset.values.get(month))
    if(a.some(valid))episodes++
    const d=drawdown(a)
    if(ok(d))dd.push(d)
    for(const [i,{month}] of run.rows.entries())if(valid(a[i]))obs.push({month,r:a[i],bm:bench.get(month),rf:rf.get(month)})
  }
  const n=obs.length,ret=obs.map(o=>o.r),zero=asset.spread
  const b=zero?ret:obs.filter(o=>valid(o.bm)).map(o=>o.r-o.bm)
  const s=zero?ret:obs.filter(o=>valid(o.rf)).map(o=>o.r-o.rf)
  const all=n===intervals.reduce((n,g)=>n+g.rows.length,0),one=intervals.length===1&&all
  return {n,episodes,mean:avg(ret),excess:zero?null:avg(b),nExcess:zero?0:b.length,nSharpe:s.length,
    sharpe:ratio(s),ir:zero?null:ratio(b),worst:dd.length?Math.min(...dd):null,avgDD:avg(dd),paths:dd.length,
    total:one?growth(ret):null,activeTotal:one&&!zero&&b.length===n?growth(ret)-growth(obs.map(o=>o.bm)):null,
    hit:n?ret.filter(x=>x>0).length/n:null,
    beat:!zero&&b.length?b.filter(x=>x>0).length/b.length:null,quantiles:quantiles(ret),
    sd:vol(ret),se:n>1?vol(ret)/Math.sqrt(n):null}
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
const longPairs=[
  ['momentum','weak','단기 강세','단기 약세'],['midTrend','midWeak','중기 강세','중기 약세'],
  ['longTrend','longWeak','장기 강세','장기 약세'],['lowVol','highVol','저변동','고변동'],
  ['lowBeta','highBeta','저베타','고베타']
]
export function checkedStudy(s){
  if(!Array.isArray(s?.rows)||s.rows.length<1||s.rows.length>1200||!Number.isSafeInteger(s.universe)||s.universe<2||
    s.rows[0]?.month!==s.from||s.rows.at(-1)?.month!==s.through)return null
  const keys=longPairs.flatMap(p=>p.slice(0,2))
  return s.rows.every((r,i)=>/^20\d\d-(0[1-9]|1[0-2])$/.test(r?.month)&&
    (i===0||r.month>s.rows[i-1].month)&&Number.isSafeInteger(r.n)&&r.n>=2&&r.n<=s.universe&&
    keys.every(k=>r[k]==null||valid(r[k])))&&s.rows.some(r=>keys.some(k=>valid(r[k])))?s:null
}
function indexSpread(row,id){
  // The selected-leg return is already computed with information ending
  // in the previous month. Ties imply half in each leg and zero spread.
  if(!ok(row[id]))return null
  if(row[id]===(row.kospi+row.kosdaq)/2)return 0
  if(row[id]===row.kospi)return row.kospi-row.kosdaq
  if(row[id]===row.kosdaq)return row.kosdaq-row.kospi
  return null
}
export function panels(data,local,weights,w,study){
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
  const pairs=publicPairs(data.market?.styles,w).filter(p=>p.long!=='weak'||p.short!=='momentum').map(p=>({id:p.label,name:p.label,spread:true,values:monthly(monthlyStyles(p.rows),'r',false)})).filter(x=>x.values.size)
  add('pairs','자체 가격 롱숏',pairs,'QuantPort · 매수 100%와 매도 100%의 일간 수익률 차이')
  const fixed=checkedStudy(study)
  if(fixed&&w==='ew'){
    const legs=Object.fromEntries(longPairs.flatMap(([l,s,a,b])=>[[l,a],[s,b]]))
    const names=Object.fromEntries(longPairs.map(([l,s,a,b])=>[l+'Ls',a+' − '+b]))
    const rows=fixed.rows.map(r=>Object.fromEntries([['month',r.month],
      ...longPairs.map(([l,s])=>[l+'Ls',valid(r[l])&&valid(r[s])?r[l]-r[s]:null])]))
    const counts=fixed.rows.map(r=>r.n)
    const note='한국주식데이터 · '+fixed.from+' ~ '+fixed.through+' · '+fixed.universe.toLocaleString('ko-KR')+'종목 고정 표본 · 20일 유효 '+Math.min(...counts)+'~'+Math.max(...counts)+'종목 · 생존편향 · 미수정 종가 · 동일가중 · 실제 거래 전제 없음'
    add('study','현재 표본 장기 연구 · 동일가중',assets(legs,fixed.rows),note)
    add('studyPairs','현재 표본 롱숏 · 동일가중',assets(names,rows,false,true),note)
  }
  add('markets','공개 시장 간 롱숏',assets({daqSpread:'코스닥 − 코스피',trendSpread:'강세 시장 − 약세 시장',riskSpread:'저변동 시장 − 고변동 시장'},
    indices.map(r=>({month:r.month,daqSpread:r.kosdaq-r.kospi,trendSpread:indexSpread(r,'momentum'),riskSpread:indexSpread(r,'lowVol')})),false,true),
    '한국주식데이터 · 직전 6개월 강세와 12개월 저변동 · 두 시장의 월별 차이 · 종목 팩터와 별도')
  return {groups,bm,rf}
}
export function rankRun(run,group,bench,rf){
  if(!group)return []
  return group.list.map(a=>({...a,...summary([run],a,bench,rf)})).filter(x=>ok(x.total)).sort((a,b)=>b.total-a.total)
}
