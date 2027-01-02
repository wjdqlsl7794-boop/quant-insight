import {sessionBasis} from './session-basis.js'
// Independent of the six original strategies. Only already-public arrays are inputs.
import {signalV6,financialV6,longRiskV6,factorsV9} from './screen-v6.js'
import {riskBundle} from './risk-snapshot.js'
import {legWeights,blockedWeight,weighting} from './basket-v8.js'
import {summarize} from './backtest-engine.js'
import {serial} from './index-strategies.js'

const finite=Number.isFinite
const check=(v,msg)=>{if(!v)throw Error(msg)}
const sum=a=>a.reduce((s,v)=>s+v,0)
const avg=a=>a.length?sum(a)/a.length:null
const squares=a=>sum(a.map(x=>x*x))
const center=a=>{const m=avg(a);return a.map(x=>x-m)}
const sd=a=>a.length>1?Math.sqrt(squares(center(a))/(a.length-1)):null
const dot=(x,y)=>sum(x.map((v,i)=>v*y[i]))
export const quintiles=['Q1','Q2','Q3','Q4','Q5']
export const baskets={LS:'Q1 − Q5',Q1:'Q1',Q2:'Q2',Q3:'Q3',Q4:'Q4',Q5:'Q5',T10:'Top 10',T20:'Top 20',T30:'Top 30',T50:'Top 50',SN:'업종 중립 롱숏'}
export const pairs={momentum:['weak','20일 강세'],midTrend:['midWeak','63일 강세'],longTrend:['longWeak','12−1개월 강세'],lowVol:['highVol','20일 저변동'],lowBeta:['highBeta','20일 저베타']}
export const schedule={day:'매일',week:'매주',month:'매월',quarter:'분기',half:'반기'}
export function correlation(x,y){
  if(x.length!==y.length||x.length<2||!x.every(finite)||!y.every(finite))return null
  const a=center(x),b=center(y),d=Math.sqrt(squares(a)*squares(b))
  return d>1e-14?Math.min(1,Math.max(-1,dot(a,b)/d)):null
}
// Midranks, including each entire tie block. Constant scores suppress IC.
function midranks(a){
  const order=a.map((v,i)=>i).sort((i,j)=>a[i]-a[j]),out=[]
  for(let i=0,j;i<a.length;i=j){
    for(j=i+1;j<a.length&&a[order[i]]===a[order[j]];j++);
    for(let k=i;k<j;k++)out[order[k]]=(i+j+1)/2
  }
  return out
}
export function information(x,y){
  if(x.length<5||x.length!==y.length||!x.every(finite)||!y.every(finite))return {ic:null,rankIC:null}
  return {ic:correlation(x,y),rankIC:correlation(midranks(x),midranks(y))}
}
function period(date,k){
  if(k==='day')return date
  if(k==='week')return Math.floor((Date.parse(date)/86400000+3)/7)
  return Math.floor((serial(date.slice(0,7))-1)/({month:1,quarter:3,half:6}[k]))
}
function valid(s,p,date,prior){
  return p?.close>0&&s?.close>0&&s.volume!==0&&s.value>0&&finite(s.rate)&&Math.abs(s.rate)<=30.5&&
    !s.suspended&&!s.managed&&!s.delisted&&!s.break&&!s.corporateAction&&s.tradable!==false&&
    sessionBasis(s,p,date,prior)!==null
}
function targets(rows,key,w){
  const out=new Map()
  function add(list,sign,portion=1){
    check(list.length,'적격군 부족')
    const weights=legWeights(list,w,sign<0||key==='Q5')
    check(weights,blockedWeight(list.length,w))
    list.forEach(({code,name,sector,score},i)=>{
      check(!out.has(code),'편입 종목 중복')
      out.set(code,{code,name,sector:sector||'미분류',score,weight:sign*weights[i]*portion})
    })
  }
  if(key==='SN'){
    // Equal sector budgets, within-sector ordering of the common market score.
    const groups=new Map()
    for(const row of rows)if(row.sector){
      if(!groups.has(row.sector))groups.set(row.sector,[])
      groups.get(row.sector).push(row)
    }
    const eligible=[...groups.values()].filter(a=>a.length>=10)
    check(eligible.length>=2,'유효 10종목 이상인 업종이 두 개 이상 필요합니다.')
    for(const group of eligible){
      const n=Math.floor(group.length/5)
      add(group.slice(0,n),1,1/eligible.length)
      add(group.slice(-n),-1,1/eligible.length)
    }
  }else if(key==='LS'){
    add(rows.filter(r=>r.quintile===1),1)
    add(rows.filter(r=>r.quintile===5),-1)
  }else if(key.startsWith('T')){
    const n=Number(key.slice(1))
    check(rows.length>=n,'적격군 '+rows.length+'개 · '+n+'개 미달')
    add(rows.slice(0,n),1)
  }else add(rows.filter(r=>'Q'+r.quintile===key),1)
  return out
}
// Constituent weights drift within each leg. Daily gross is always 100% or 200%.
// Daily resetting of the long and short notionals also incurs trading expenses.
function step(s,key,rebalance,frame,signal,fill,today,settings){
  const {w,fee,slip,loan,rf}=settings
  const isPair=['LS','SN'].includes(key)
  const next=rebalance?targets(frame.rows,key,w):s.next
  let turnover=0,long=0,short=0,borrow=0
  const positions=[],gap=(Date.parse(today.date)-Date.parse(fill.date))/86400000
  for(const c of new Set([...next.keys(),...s.prior.keys()])){
    const x=next.get(c),q=fill.byCode.get(c),p=today.byCode.get(c)
    check(valid(q,signal.byCode.get(c),fill.date,signal.date),fill.date+' · '+c+' 체결 확인 불가')
    turnover+=Math.abs((x?.weight||0)-(s.prior.get(c)||0))
    if(!x)continue
    check(valid(p,q,today.date,fill.date),today.date+' · '+c+' 보유 시세·기업행동 점검 필요')
    const r=p.rate/100,impact=x.weight*r
    if(x.weight>0)long+=impact
    else short+=impact
    positions.push({...x,r,impact})
  }
  if(isPair)borrow=loan/100*gap/365
  const gross=long+short,expense=turnover*(fee+slip)/1e4+borrow,r=gross-expense
  check(finite(r)&&r> -1,'순자산 소진')
  const market=today.kospi/fill.kospi-1
  check(finite(market)&&market> -1,'시장 기준가 부족')
  s.prior=new Map()
  s.next=new Map()
  for(const x of positions){
    const post=x.weight*(1+x.r)
    s.prior.set(x.code,post/(1+r))
    s.next.set(x.code,{...x,weight:post/(1+(x.weight>0?long:-short))})
  }
  if(rebalance)s.signal=signal.date
  s.rows.push({date:today.date,fill:fill.date,signal:s.signal,rebalance,r,market,bm:isPair?0:market,rf:isPair?0:(1+rf/100)**(gap/365)-1,
    gross,expense,borrow,long,short:isPair?short:null,turnover,positions,largest:Math.max(...positions.map(x=>Math.abs(x.weight)))})
}
export function statistics(rows,scale){
  const stats=summarize(rows,scale)
  if(!stats)return null
  const market=center(rows.map(x=>x.market)),v=squares(market)
  const beta=rows.length>=scale&&v>1e-14?dot(center(rows.map(x=>x.r)),market)/v:null
  if(!rows.every(x=>finite(x.bm)))stats.benchmark=stats.excess=stats.ir=stats.te=null
  if(!rows.every(x=>finite(x.turnover)))stats.turnover=stats.costEffect=null
  return {...stats,beta}
}
export const defaultRun={factor:'momentum',market:'ALL',sector:'ALL',minValue:1e9,minCap:1e11,w:'ew',cadence:'day',fee:5,slip:2,loan:3,rf:0,legacy:false}
export function dailyLab(tape,filings,opts={}){
  const cfg={...defaultRun,...opts}
  const {factor,market,sector,w,cadence,fee,slip,loan,rf,minValue,minCap}=cfg
  check(factorsV9.includes(factor)&&Object.hasOwn(schedule,cadence)&&Object.hasOwn(weighting,w),'산식·비중·주기 확인')
  check([fee,slip,loan,rf].every(x=>finite(x)&&x>=0&&x<=100)&&[minValue,minCap].every(x=>finite(x)&&x>=0),'비용·적격 조건 범위 오류')
  const start=cfg.from?tape.findIndex(d=>d.date===cfg.from):22,end=cfg.to?tape.findIndex(d=>d.date===cfg.to):tape.length-1
  check(start>=22&&start<=end&&tape.slice(0,end+1).every((d,j)=>!j||d.date>tape[j-1].date),'준비 기간·관측 순서 또는 날짜 범위 확인')
  const legacy=longRiskV6(factor)&&tape[start-2].date<riskBundle.selectedOn
  check(!legacy||cfg.legacy===true,'위험 표본 선정일 '+riskBundle.selectedOn+' 이전 신호입니다. 고정군 사후 연구를 별도로 선택하세요.')
  if(financialV6(factor))check(filings?.rows?.length&&!filings.stale,'공시 이력 최신성 미확인')
  const paths=Object.fromEntries(Object.keys(baskets).map(k=>[k,{rows:[],prior:new Map()}]))
  const signals=[],ic=[]
  for(let i=start;i<=end;i++){
    const signal=tape[i-2],fill=tape[i-1],today=tape[i]
    const frame=signalV6(tape,i-2,{factor,market,sector,scope:sector==='ALL'?'market':'sector',minCap,minValue,minRatio:.95,financials:filings?.rows,weights:cfg.weights})
    const rebalance=i===start||period(signal.date,cadence)!==period(tape[i-3].date,cadence)
    const x=[],y=[]
    if(frame.available)for(const row of frame.rows){
      const q=fill.byCode.get(row.code),p=today.byCode.get(row.code)
      if(!valid(q,signal.byCode.get(row.code),fill.date,signal.date)||!valid(p,q,today.date,fill.date))continue
      x.push(row.score)
      y.push(p.rate/100)
    }
    const info=information(x,y)
    ic.push(info.ic)
    const rolling=ic.slice(-5)
    signals.push({signal:signal.date,fill:fill.date,date:today.date,n:frame.rows.length,observed:x.length,...info,
      rolling:rolling.length===5&&rolling.every(finite)?avg(rolling):null})
    for(const [key,path] of Object.entries(paths)){
      if(path.error)continue
      try{
        check(!rebalance||frame.available,signal.date+' 적격군 부족')
        step(path,key,rebalance,frame,signal,fill,today,cfg)
      }catch(error){path.error=error.message;path.rows=[]}
    }
  }
  for(const path of Object.values(paths)){
    delete path.next
    delete path.prior
    path.stats=statistics(path.rows,252)
  }
  const vals=ic.filter(finite),qs=quintiles.map(k=>paths[k].stats?.total)
  const monotonic=qs.every(finite)?qs.slice(1).filter((v,i)=>qs[i]>=v).length/4:null
  return {cfg,legacy,paths,signals,monotonic,ic:avg(vals),rankIC:avg(signals.map(r=>r.rankIC).filter(finite)),
    positive:avg(vals.map(x=>+(x>0))),icir:vals.length>=21&&sd(vals)>1e-12?avg(vals)/sd(vals):null}
}

const monthOffset=(a,b)=>serial(b.slice(0,7))-serial(a.slice(0,7))
const iso=d=>typeof d==='string'&&/^20\d\d-\d\d-\d\d$/.test(d)&&finite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d
// Each pair keeps its own gaps. Correlations use the intersection of ALL pairs.
export function legacyWindows(study){
  check(study?.version==='KR_FIXED_EW_V1'&&Array.isArray(study.rows),'월별 고정군 자료 확인 필요')
  const windows=Object.fromEntries(Object.keys(pairs).map(k=>[k,[]])),common=[]
  for(const [i,r] of study.rows.entries()){
    check(iso(r.month+'-01')&&(!i||study.rows[i-1].month<r.month),'월별 자료 순서 또는 중복 오류')
    const spreads={}
    for(const [k,[opposite]] of Object.entries(pairs)){
      if(!finite(r[k])||!finite(r[opposite]))continue
      check([r.signal,r.entry,r.exit].every(iso)&&r.exit.startsWith(r.month)&&monthOffset(r.signal,r.entry)===1&&monthOffset(r.entry,r.exit)===1,
        '월별 신호·체결·관측 경계 오류')
      check(r[k]>-1&&r[opposite]>-1&&r.sizes?.[k]>0,'월별 원천 표본 오류')
      if(r[k]-r[opposite]<=-1)continue
      const list=windows[k],last=list.at(-1)?.at(-1)
      if(!last||last.exit!==r.entry)list.push([])
      list.at(-1).push({...r,long:r[k],short:-r[opposite],n:r.sizes[k]})
      spreads[k]=r[k]-r[opposite]
    }
    if(Object.keys(spreads).length===Object.keys(pairs).length)common.push({month:r.month,...spreads})
  }
  for(const ws of Object.values(windows))ws.sort((a,b)=>b.length-a.length||serial(b.at(-1).month)-serial(a.at(-1).month))
  return {windows,common}
}
export function legacyPath(window,indices,leg='spread'){
  const market=new Map(indices.map(x=>[x.month,x.kospi]))
  const rows=window.map((r,i)=>{
    check(!i||window[i-1].exit===r.entry,'비연속 월간 성과 연결 보류')
    const pair=leg==='spread'
    const gross=pair?r.long+r.short:leg==='long'?r.long:-r.short
    return {date:r.month,fill:r.entry,signal:r.signal,r:gross,gross,long:r.long,short:r.short,n:r.n,
      market:market.get(r.month),bm:pair?0:market.get(r.month),rf:0,turnover:null}
  })
  return {rows,stats:statistics(rows,12)}
}
export function pathSeries(rows,monthly=false){
  let level=1,bm=1,peak=1
  return rows.map((row,i)=>{
    level*=1+row.r
    peak=Math.max(peak,level)
    bm*=1+row.bm
    const roll=monthly&&i>=11?statistics(rows.slice(i-11,i+1),12):null
    return {level:level-1,dd:level/peak-1,bm:bm-1,active:level-bm,
      rolling:roll?.total,sharpe:roll?.sharpe,ir:roll?.ir}
  })
}
