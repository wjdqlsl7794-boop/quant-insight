import {sessionBasis} from './session-basis.js'
// QP_SCREEN_V6: one observation day per universe. Filters precede component Z scores.
// 'market' computes before the optional sector display mask. 'sector' refits each component.
import {legWeights,weighting,blockedWeight} from './basket-v8.js'
import {screenEligibility,screenFactors,screenCuts,financial,isLongRisk} from './screen-v5.js'
import {definitions} from './definitions-v5.js'
import {financialMap,standardize} from './fundamental-v5.js'
import {accounts} from './financial-snapshot.js'
import {supplemental} from './financial-v6.js'
import {riskMap} from './risk-v5.js'
import {sectorMap} from './sector-map.js'

export const factorsV6=[...screenFactors,'highVol','highBeta','aggressive','profitability','qualityValue','qualityMomentum','defensive','reversal']
// The original V6 list is part of the frozen V8 aggregate contract.
const values9=['broad9','sector9','finance9']
const earnings9=['sales9','op9','margin9','improve9','leverage9']
export const factorsV9=Object.freeze([...factorsV6,...values9,...earnings9])
const value9={...definitions.value,rule:'최종 필요 접수일 다음 날부터 · 부동산·미분류·적자·자본잠식·우선주 병존 추정사 제외 · KSIC 64~66에 일반 지주사 포함'}
const earn9={...definitions.growth,rule:definitions.quality.rule}
export const cutsV6=[...screenCuts,'all','top20','top30','top50','bottom10','bottom20']
export const singleV6=cut=>['all','long10','long20','top20','top30','top50','bottom10','bottom20'].includes(cut)
export const financialV6=f=>financial(f)||values9.includes(f)||earnings9.includes(f)||['aggressive','profitability','qualityValue','qualityMomentum'].includes(f)
export const longRiskV6=f=>isLongRisk(f)||['highVol','highBeta','defensive','qualityMomentum'].includes(f)
export const definitionsV6=Object.freeze({...definitions,
 broad9:{...value9,name:'시장 가치',en:'Broad Market Value',meaning:'금융·보험 포함 공통 가격 매력',formula:'시장 공통 50% Z(B/P) + 50% Z(후행 E/P) · 금융권 상세 점수 별도'},
 sector9:{...value9,name:'업종 상대가치',en:'Sector-relative Value',meaning:'동일 업종 대비 저평가 정도',formula:'업종 내 Z(B/P)와 Z(E/P)의 평균을 업종 안에서 재표준화 · 유효 10종목 이상'},
 finance9:{...value9,name:'금융·보험 및 지주 가치',en:'Financial Value',meaning:'금융권 이익 창출력과 가격 매력',formula:'KSIC 64~66 적격군 50% Z(B/P) + 30% Z(후행 E/P) + 20% Z(ROE) · ROE 필수 · NAV·미래이익 미사용'},
 sales9:{...earn9,name:'매출 성장',en:'Sales Growth',meaning:'외형 증가',formula:'후행 4분기 매출 ÷ 전년 4분기 매출 − 1 · 양 기간 매출 양수'},
 op9:{...definitions.growth,name:'영업이익 성장',en:'Operating Profit Growth',meaning:'본업 이익의 증가',formula:'후행 4분기 영업이익 ÷ 전년 4분기 영업이익 − 1'},
 margin9:{...earn9,name:'영업이익률',en:'Operating Margin',meaning:'매출 대비 본업 이익',window:'최근 4분기',formula:'영업이익 ÷ 매출 · 양수 매출만 포함'},
 improve9:{...definitions.growth,name:'영업이익률 개선',en:'Margin Improvement',meaning:'본업 수익성의 전년 대비 개선 폭',formula:'현재 영업이익률 × [1 − (1 + 매출 성장률) ÷ (1 + 영업이익 성장률)] · 반올림된 후행 비율로 역산 · 양수 매출, 영업이익 비율 0.001 초과'},
 leverage9:{...definitions.growth,name:'매출 대비 이익 성장',en:'Operating Leverage Spread',meaning:'외형 성장 대비 본업 이익 증가 폭',formula:'영업이익 성장률 − 매출 성장률 · 양 기간 매출 양수'},
 highVol:{...definitions.lowVol,name:'고변동성',en:'High Volatility',direction:'높은 쪽'},
 highBeta:{...definitions.lowBeta,name:'고베타',en:'High Beta',direction:'높은 쪽'},
 aggressive:{...definitions.investment,name:'공격적 투자',en:'Aggressive Investment',direction:'높은 쪽',formula:'총자산 ÷ 전년 동기 총자산 − 1'},
 profitability:{...definitions.quality,name:'영업수익성',en:'Profitability',meaning:'자산 대비 영업성과',formula:'후행 4개 분기 영업이익 ÷ 기말·전년동기말 평균 총자산'},
 qualityValue:{...definitions.quality,name:'퀄리티 가치',en:'Quality Value',meaning:'자본 효율과 가격 매력',formula:'[Z(퀄리티) + Z(가치)] ÷ 2',source:definitions.value.source},
 qualityMomentum:{...definitions.quality,name:'퀄리티 모멘텀',en:'Quality Momentum',meaning:'재무 건전성과 추세 지속',formula:'[Z(퀄리티) + Z(12−1M 모멘텀)] ÷ 2',window:'연결 4분기 · 231거래일',source:definitions.value.source,rule:definitions.quality.rule+' · '+definitions.longTrend.rule},
 defensive:{...definitions.lowVol,name:'방어',en:'Defensive',meaning:'절대 변동과 시장 민감도를 함께 제한',formula:'−[Z(252일 변동성) + Z(KOSPI 베타)] ÷ 2',direction:'높은 쪽'},
 reversal:{...definitions.reversal,formula:'21일 수익률 하위군 매수 − 상위군 매수 수익률. 매수군만 보면 단기 약세와 동일'}
})
const finite=Number.isFinite
const sum=a=>a.reduce((s,v)=>s+v,0)
const mean=a=>sum(a)/a.length
const byCap=(a,b)=>b.cap-a.cap||a.code.localeCompare(b.code)
const get=(m,k)=>m instanceof Map?m.get(k):m?.[k]
const check=(ok,message)=>{if(!ok)throw Error(message)}
const positive=x=>finite(x)&&x>0
const same=(q,p,date,prior)=>q?.close>0&&q.value>0&&q.volume!==0&&!q.suspended&&!q.managed&&!q.delisted&&q.tradable!==false&&
  !q.break&&!q.corporateAction&&Math.abs(q.rate)<=30.5&&(!p||sessionBasis(q,p,date,prior)!==null)
function trailing(tape,i,code,n){
  if(i<n-1||n<=0)return null
  let nav=1
  for(let k=i-n+1;k<=i;k++){
    const s=tape[k].byCode.get(code),p=tape[k-1]?.byCode.get(code)
    if(k&&!p||!same(s,p,tape[k].date,tape[k-1]?.date))return null
    nav*=1+s.rate/100
  }
  return nav-1
}
const components={broad9:['bp','ep'],sector9:['bp','ep'],finance9:['bp','ep','roe'],value:['bp','ep'],growth:['sales','op'],quality:['roe','margin','cash']}
const mixes={qualityValue:['value','quality'],qualityMomentum:['quality','longTrend'],defensive:['vol','beta'],composite:['value','growth','quality','momentum']}
const metric={all:'cap',momentum:'trend',weak:'trend',reversal:'trend',small:'cap',liquid:'turnover',highVol:'vol',lowVol:'vol',lowBeta:'beta',highBeta:'beta',
  sales9:'sales',op9:'op',margin9:'margin',improve9:'improvement',leverage9:'leverage',aggressive:'assets',profitability:'opra'}
const negative=new Set(['weak','reversal','small','lowVol','lowBeta'])
const requirements=f=>[...new Set((mixes[f]||[f]).flatMap(x=>components[x]||[metric[x]||x]))]
const zKeys=['bp','ep','sales','op','roe','margin','cash','value','quality','growth','momentum','longTrend','vol','beta']
const override=(r,f)=>f==='investment'?-r.assets:f==='strength'?-r.debt:r[metric[f]||f]

// For a composite, the same complete-case population is used for every component.
function rank(list,factor,weights){
  const rows=list.map(r=>({...r}))
  const names=mixes[factor]||[factor]
  for(const name of names){
    const keys=components[name]
    if(keys){
      if(name==='sector9'){
        for(const group of Map.groupBy(rows,r=>r.sector).values()){
          for(const key of keys)standardize(group,key)
          for(const r of group)r.relative=mean([r.bpZ,r.epZ])
          standardize(group,'relative')
          for(const r of group)r.sector9=r.relativeZ
        }
      }else{
        for(const key of keys)standardize(rows,key)
        for(const r of rows)r[name]=name==='finance9'?.5*r.bpZ+.3*r.epZ+.2*r.roeZ:mean(keys.map(k=>r[k+'Z']))
      }
    }
    if(mixes[factor])standardize(rows,name)
  }
  if(mixes[factor])for(const r of rows){
    r[factor]=sum(names.map(k=>r[k+'Z']*(factor==='composite'?weights[k]/100:1/names.length)))*(factor==='defensive'?-1:1)
  }
  // Clip single-metric signals for comparison, keep unclipped levels for inspection.
  if(earnings9.includes(factor)){
    const key=metric[factor]
    standardize(rows,key)
    for(const r of rows)r[factor]=r[key+'Z']
  }
  const direction=negative.has(factor)?-1:1
  for(const r of rows)r.raw=earnings9.includes(factor)?r[factor]:override(r,factor)
  if(!rows.length||rows.some(r=>!finite(r.raw)))return []
  const mu=mean(rows.map(r=>r.raw)),sd=Math.sqrt(mean(rows.map(r=>(r.raw-mu)**2)))
  if(!(sd>1e-12)&&factor!=='all')return []
  const reverse=['weak','reversal','highVol','highBeta','aggressive'].includes(factor)
  rows.sort((a,b)=>direction*(b.raw-a.raw)||(reverse?-1:1)*byCap(a,b))
  const n=rows.length
  for(let a=0,b=0;a<n;a=b){
    while(b<n&&rows[b].raw===rows[a].raw)b++
    for(let i=a;i<b;i++){
      const r=rows[i]
      r.rank=i+1
      r.quintile=n>=5?1+Math.floor((i+.5)*5/n):null
      r.percentile=1-(a+b)/2/n
      r.score=sd>1e-12?direction*(r.raw-mu)/sd:null
      if(earnings9.includes(factor))r.raw=r[metric[factor]]
      r.components=Object.fromEntries(zKeys.filter(k=>finite(r[k+'Z'])).map(k=>[k,r[k+'Z']]))
    }
  }
  return rows
}
function statement(r,options){
  const extra=supplemental.sha256===accounts.sha256&&supplemental.period===accounts.period&&!options.snapshot?supplemental.rows[r.code]:null
  const [roa,opra,fcf]=extra||[]
  const {period,receipt,filed,status,bp,ep,roe,margin,cash,sales,op,assets,debt,investment,strength}=r
  return {period,receipt,filed,status,bp,ep,roe,margin,cash,sales,op,assets,debt,investment,strength,roa,opra,fcf}
}
function base(tape,j,opt){
  const {market='ALL',type='common',size='ALL',risks=riskMap,factor='momentum',financials=null}=opt
  const {date:signal,stocks}=tape[j],sectors=opt.sectors??sectorMap(signal,stocks)
  const rTable=get(risks,signal)
  const fin=financialV6(factor)&&Array.isArray(financials)&&financials.length?financialMap(financials,signal,stocks,sectors,{snapshot:opt.snapshot,includeFinance:values9.includes(factor)}):null
  const selected=stocks.filter(s=>market==='ALL'||s.market===market)
  const entries=selected.map(s=>({s,...screenEligibility(tape,j,s,opt),sector:get(sectors,s.code)??null}))
  const typeList=entries.filter(s=>!s.reasons.includes('종목 유형')&&s.s.cap>0).sort((a,b)=>byCap(a.s,b.s))
  const sizes=new Map(typeList.map(({s},p)=>[s.code,['large','mid','small'][Math.floor(p*3/typeList.length)]]))
  const required=requirements(factor)
  for(const e of entries){
    const {s,reasons}=e
    if(!reasons.length&&tape.slice(j-19,j).some(day=>{
      const p=day.byCode.get(s.code)
      return p&&(p.market!==s.market||p.managed||p.delisted)
    }))reasons.push('이력·시장 변경')
    if(size!=='ALL'&&sizes.get(s.code)!==size)reasons.push('시총 분류')
    if(reasons.length)continue
    e.traded=true
    const q=get(rTable,s.code)
    const risk=Number.isInteger(q?.n)&&q.n>=240&&q.n<=252&&positive(q.lowVol)?q:null
    const trend=trailing(tape,j,s.code,21)
    const d=fin?.get(s.code)
    const f=d&&statement(d,opt)
    if(factor==='finance9'&&e.sector!=='금융·보험'){reasons.push('금융·보험 및 지주 분류 외');continue}
    if(['sales9','improve9','leverage9'].includes(factor)&&finite(f?.sales)&&f.sales<=-1){reasons.push('비양수 매출');continue}
    const salesOK=finite(f?.sales)&&f.sales> -1&&finite(f?.op)
    const improvement=salesOK&&positive(f.margin)&&1+f.op>.001?f.margin*(1-(1+f.sales)/(1+f.op)):null
    const row={...s,improvement,leverage:salesOK?f.op-f.sales:null,sector:e.sector,ratio:e.ratio,avgValue:e.avgValue,turnover:e.turnover,trend,risk,vol:risk?.lowVol,beta:risk?.lowBeta,
      vol63:risk?.vol63,vol126:risk?.vol126,riskN:risk?.n,midTrend:risk?.midTrend,longTrend:risk?.longTrend,
      momentum:trend,fundamental:f,bp:f?.bp,ep:f?.ep,sales:f?.sales,op:f?.op,roe:f?.roe,margin:f?.margin,cash:f?.cash,
      roa:f?.roa,opra:f?.opra,assets:f?.assets,debt:f?.debt,investment:f?.investment,strength:f?.strength,
      pbr:positive(f?.bp)?1/f.bp:null,per:positive(f?.ep)?1/f.ep:null,fcfYield:finite(f?.fcf)&&positive(f.bp)?f.fcf/s.cap:null}
    if(!required.every(k=>finite(row[k]))){
      if(financialV6(factor)){
        if(!e.sector)reasons.push('분류 미확인')
        else if(e.sector==='부동산'||e.sector==='금융·보험'&&!values9.includes(factor))reasons.push('별도 회계 기준 필요')
        else if(!f)reasons.push('연결 공시·정정 시점 미확인')
        else if(required.includes('bp')&&!positive(f.bp))reasons.push('귀속순익·자본·종류주식 조건')
        else if(!required.filter(k=>!['longTrend','trend'].includes(k)).every(k=>finite(row[k])))reasons.push('재무 구성 지표 부족')
      }
      if(longRiskV6(factor)&&(!risk||required.includes('longTrend')&&!finite(row.longTrend)||required.includes('beta')&&!finite(row.beta)))reasons.push('장기 위험 이력 부족')
      if(!reasons.length)reasons.push('원지표 부족')
      continue
    }
    e.row=row
  }
  if(factor==='sector9'){
    for(const group of Map.groupBy(entries.filter(e=>e.row),e=>e.sector).values()){
      const ok=group.length>=10&&rank(group.map(e=>e.row),factor).length
      if(!ok)for(const e of group){delete e.row;e.reasons.push('업종 유효 10종목 또는 분산 부족')}
    }
  }
  return {entries,signal,universe:stocks.length,selected:selected.length,type}
}
export function signalV6(tape,j,options={}){
  const {factor='momentum',market='ALL',sector='ALL',scope='market',weights={value:25,growth:25,quality:25,momentum:25}}=options
  check(Number.isInteger(j)&&j>=0&&j<tape.length,'신호 기준일 오류')
  check(['ALL','KOSPI','KOSDAQ'].includes(market)&&['market','sector'].includes(scope)&&(factorsV9.includes(factor)||factor==='all'),'분류 오류')
  for(const k of ['minCap','maxCap','minValue','maxValue','minRatio'])if(options[k]!==undefined)
    check(finite(options[k])&&options[k]>=0&&(k!=='minRatio'||options[k]<=1),'적격 기준 오류')
  if(factor==='composite'){
    const v=mixes.composite.map(k=>weights?.[k])
    check(v.every(x=>finite(x)&&x>=0&&x<=100)&&Math.abs(sum(v)-100)<1e-7,'합성 비중 합계는 100%여야 합니다.')
  }
  if(options.type!==undefined)check(['common','preferred','reit'].includes(options.type),'증권 유형 오류')
  const {entries,signal,universe,selected,type}=base(tape,j,options)
  const local=scope==='sector'&&sector!=='ALL'
  const pool=local?entries.filter(e=>e.sector===sector):entries
  const valid=entries.filter(e=>e.row).map(e=>e.row)
  const whole=rank(valid,factor,weights)
  const marketMap=new Map(whole.map(r=>[r.code,r]))
  const localMap=new Map()
  if(local||options.withRanks){
    const groups=new Map()
    for(const r of valid){
      if(!groups.has(r.sector))groups.set(r.sector,[])
      groups.get(r.sector).push(r)
    }
    for(const [name,list] of groups){
      if(!name||local&&name!==sector)continue
      const ranked=rank(list,factor,weights)
      for(const r of ranked)localMap.set(r.code,{r,n:ranked.length})
    }
  }
  const rows=local?[...localMap.values()].map(v=>v.r):whole
  for(const r of rows){
    const m=marketMap.get(r.code),g=localMap.get(r.code)
    r.marketRank=m?.rank;r.marketQ=m?.quintile;r.marketN=whole.length
    r.sectorRank=g?.r.rank;r.sectorQ=g?.r.quintile;r.sectorN=g?.n
  }
  const excluded=[],reasonCounts={}
  for(const e of pool){
    const reasons=e.row&&!rows.length?['표준화 표본·분산 부족']:e.reasons
    if(!reasons.length)continue
    for(const reason of reasons)reasonCounts[reason]=(reasonCounts[reason]||0)+1
    excluded.push({code:e.s.code,name:e.s.name,sector:e.sector,reasons,ratio:e.ratio,avgValue:e.avgValue})
  }
  const coverage={universe,selected,type,scope:pool.length,security:pool.filter(e=>!e.reasons.includes('종목 유형')).length,
    trade:pool.filter(e=>e.traded).length,
    data:pool.filter(e=>e.row).length,valid:rows.length}
  const available=rows.length>=(local?10:5)
  return {signal,rows,visible:sector==='ALL'?rows:rows.filter(r=>r.sector===sector),coverage,available,reasonCounts,excluded}
}

function members(group,cut,side,quintile){
  if(!group?.available)return []
  const rows=group.rows
  if(quintile)return rows.filter(r=>r.quintile===quintile)
  if(side==='short'&&singleV6(cut))return []
  if(cut==='all')return rows
  if(cut==='long10')return rows.length>=10?rows.slice(0,10):[]
  if(cut.startsWith('top')||cut.startsWith('bottom')){
    const n=Number(cut.replace(/\D/g,''))
    if(rows.length<n*(cut==='top10'?2:1))return []
    return side==='short'||cut.startsWith('bottom')?rows.slice(-n).reverse():rows.slice(0,n)
  }
  return side==='short'?rows.filter(r=>r.quintile===5).reverse():rows.filter(r=>r.quintile===1)
}
const amount=rows=>rows.length&&rows.every(r=>finite(r.impact))?sum(rows.map(r=>r.impact)):null
function basket(signal,previous,week,options,side,quintile){
  const {w='vw',cut='base',sector='ALL'}=options
  const pick=s=>members(s,cut,side,quintile)
  const list=pick(signal)
  const target=legWeights(list,w,side==='short'||cut.startsWith('bottom')&&!quintile||quintile>=4)
  const rows=(target?list:[]).map((r,i)=>{
    const weight=target[i]
    return {...r,side,signalRank:r.rank,rank:i+1,weight,impact:finite(r.r)?weight*r.r*(side==='long'?1:-1):null}
  })
  const codes=new Set(rows.map(x=>x.code))
  function changes(s){
    const prior=pick(s)
    if(!prior.length)return null
    const priorRanks=new Map(prior.map((r,i)=>[r.code,i+1]))
    return {date:s.signal,priorN:prior.length,priorRanks,entered:rows.filter(r=>!priorRanks.has(r.code)),
      left:prior.filter(r=>!codes.has(r.code)).map(r=>({...r,rank:priorRanks.get(r.code)}))}
  }
  const daily=changes(previous),weekly=changes(week)
  for(const r of rows){
    const shift=c=>c?.priorRanks.has(r.code)?c.priorRanks.get(r.code)-r.rank:null
    r.dailyShift=shift(daily);r.weeklyShift=shift(weekly)
  }
  const matched=rows.filter(r=>finite(r.impact)),visible=sector==='ALL'?rows:rows.filter(r=>r.sector===sector)
  return {rows,side,constraint:target?null:blockedWeight(list.length,w),daily,weekly,visible,visibleImpact:amount(visible),impact:amount(rows),matched:matched.length,
    coverage:sum(matched.map(r=>r.weight)),effective:rows.length?1/sum(rows.map(r=>r.weight**2)):null,
    topImpact:amount(rows.slice(0,10)),topWeight:sum(rows.slice(0,10).map(r=>r.weight)),maxWeight:rows.length?Math.max(...rows.map(r=>r.weight)):null,
    topConcentration:sum(rows.map(r=>r.weight).sort((a,b)=>b-a).slice(0,10))}
}
export function screenV6(tape,options={}){
  const {i=tape.length-1,factor='momentum',market='ALL',w='vw',risks=riskMap,cut='base',withChanges=false}=options
  check(Number.isInteger(i)&&i>0&&i<tape.length&&Object.hasOwn(weighting,w)&&cutsV6.includes(cut),'분류·기준일 오류')
  const now=signalV6(tape,i-1,{...options,withRanks:true})
  const earlier=n=>{
    if(!withChanges||i<=n||options.sectors&&!options.sectorsAt)return null
    const j=i-1-n
    return signalV6(tape,j,{...options,withRanks:false,sectors:options.sectorsAt?.(tape[j].date,tape[j].stocks)})
  }
  const prev=earlier(1),week=earlier(5),day=tape[i]
  const benchmark=positive(day.kospi)&&positive(tape[i-1].kospi)?day.kospi/tape[i-1].kospi-1:null
  const first=tape.findIndex(d=>d.date.slice(0,4)===day.date.slice(0,4))
  for(const row of now.rows){
    const today=day.byCode.get(row.code),r=same(today,row,day.date,tape[i-1].date)?today.rate/100:null
    const quarter=i>=62?trailing(tape,i,row.code,63):get(get(risks,day.date),row.code)?.quarter
    Object.assign(row,{today,r,active:finite(r)&&finite(benchmark)?r-benchmark:null,
      week:trailing(tape,i,row.code,5),month:trailing(tape,i,row.code,21),quarter:finite(r)&&finite(quarter)?quarter:null,
      half:trailing(tape,i,row.code,126),ytd:first>0?trailing(tape,i,row.code,i-first+1):null})
  }
  const leg=(side,q)=>basket(now,prev,week,options,side,q)
  const long=leg('long'),short=leg('short'),groups=[1,2,3,4,5].map(q=>leg('long',q))
  return {...now,version:'QP_SCREEN_V6',date:day.date,eligible:now.rows.length,scores:now.rows,
    factor,cut,market,w,benchmark,long,short,groups,spread:finite(long.impact)&&finite(short.impact)?long.impact+short.impact:null}
}
