import {sessionBasis,haltedAtClose} from './session-basis.js'
// QP_SCREEN_V5 separates signal-date eligibility, stock ranking and realised P&L.
// Inputs are public buildTape sessions. Amounts are won. Returns are decimals.
import {financialMap} from './fundamental-v5.js'
import {riskMap} from './risk-v5.js'
import {industry,sectorMap} from './sector-map.js'

export const screenFactors=['momentum','weak','midTrend','longTrend','lowVol','lowBeta','liquid','small','growth','quality','value','investment','strength','composite']
export const screenCuts=['base','quintiles','top10','long20','long10']
export const isLongRisk=f=>['lowVol','lowBeta','midTrend','longTrend'].includes(f)
const number=Number.isFinite
const sum=xs=>xs.reduce((s,x)=>s+x,0)
const mean=xs=>sum(xs)/xs.length
const byCap=(a,b)=>b.cap-a.cap||a.code.localeCompare(b.code)
const ok=(value,message)=>{if(!value)throw new Error(message)}
const get=(map,code)=>map instanceof Map?map.get(code):Object.hasOwn(map??{},code)?map[code]:undefined
export const financial=f=>['value','quality','growth','investment','strength','composite'].includes(f)
const flags=q=>q.suspended===true||q.managed===true||q.tradable===false||q.delisted===true
const valid=q=>q?.close>0&&q.value>0&&q.volume!==0&&!flags(q)
const boundary=(q,prev,date,prior)=>haltedAtClose(q,date)||q?.break===true||q?.corporateAction===true||Math.abs(q?.rate)>30.5||
  !!(q?.close>0&&prev?.close>0&&sessionBasis(q,prev,date,prior)===null)
const sideMetric={momentum:'trend',weak:'trend',small:'cap',liquid:'turnover',lowVol:'vol',lowBeta:'beta'}
function security(q,signal){
  if(q.type)return q.type
  if(/스팩|인수목적|ETF|ETN|SPAC/i.test(q.name))return 'other'
  if(/인프라$/.test(q.name)&&industry(q.code,signal,q.market)?.startsWith('642'))return 'other'
  if(/리츠(?:코크렙)?$/.test(q.name))return 'reit'
  if(!q.code.endsWith('0')&&/우[BC]?$|우선|전환/.test(q.name))return 'preferred'
  return q.code.endsWith('0')?'common':'other'
}
function completeReturn(tape,i,code,n){
  if(i<n-1)return null
  let wealth=1
  for(let j=i-n+1;j<=i;j++){
    const q=tape[j].byCode.get(code)
    if(!valid(q)||boundary(q,tape[j-1]?.byCode.get(code),tape[j].date,tape[j-1]?.date))return null
    wealth*=1+q.rate/100
  }
  return wealth-1
}

// Only independent observations known at signal are read in this function.
// A quote carrying yesterday's close on zero turnover is not a traded observation.
export function screenEligibility(tape,j,s,{minCap=1e11,minValue=1e9,minRatio=.95,maxCap=Infinity,maxValue=Infinity,type='common'}={}){
  const reasons=[]
  if(security(s,tape[j].date)!==type)reasons.push('종목 유형')
  if(!(s.cap>0&&s.cap>=minCap&&s.cap<=maxCap))reasons.push('시가총액')
  if(!valid(s))reasons.push('신호일 거래 불가')
  if(j<19)return {reasons:[...reasons,'20일 미만'],ratio:null,avgValue:null}
  const quotes=tape.slice(j-19,j+1).map(d=>d.byCode.get(s.code))
  const ratio=quotes.filter(valid).length/20
  const avgValue=quotes.every(x=>number(x?.value))?mean(quotes.map(x=>x.value)):null
  if(ratio<minRatio)reasons.push('거래일 비율')
  if(!(avgValue>0&&avgValue>=minValue&&avgValue<=maxValue))reasons.push('거래대금')
  if(quotes.some((x,k)=>boundary(x,k?quotes[k-1]:tape[j-20]?.byCode.get(s.code),tape[j-19+k].date,tape[j-20+k]?.date)))reasons.push('가격 단절')
  if(quotes.every(x=>x?.close===s.close))reasons.push('20일 가격 불변')
  const turnover=quotes.every(q=>q?.cap>0&&number(q.value))?mean(quotes.map(q=>q.value/q.cap)):null
  return {reasons,avgValue,ratio,turnover}
}

function signalRows(tape,j,options){
  const {sector='ALL',sectors={},market='ALL',size='ALL',factor='momentum',financials=[],risks=riskMap}=options
  const signal=tape[j].date
  const risk=get(risks,signal)
  const reasonCounts={},excluded=[],rows=[]
  const all=tape[j].stocks.filter(s=>market==='ALL'||s.market===market)
  const capList=all.filter(s=>s.cap>0&&security(s,signal)===(options.type??'common')).sort(byCap)
  const sizes=new Map(capList.map((s,k)=>[s.code,['large','mid','small'][Math.floor(k*3/capList.length)]]))
  const momentumByCode=new Map()
  if(factor==='composite')for(const s of tape[j].stocks){
    const value=completeReturn(tape,j,s.code,21)
    if(number(value))momentumByCode.set(s.code,value)
  }
  const info=financial(factor)?financialMap(financials,signal,tape[j].stocks,sectors,{momentumByCode,weights:options.weights}):null
  for(const s of all){
    const industry=get(sectors,s.code)??null
    if(sector!=='ALL'&&industry!==sector||size!=='ALL'&&sizes.get(s.code)!==size)continue
    const {reasons,ratio,avgValue,turnover}=screenEligibility(tape,j,s,options)
    const observation=get(risk,s.code)
    const annual=observation?.n>=200&&observation.n/252>=.95&&observation.n<=252?observation:null
    const trend=factor==='composite'?momentumByCode.get(s.code):completeReturn(tape,j,s.code,21)
    const filing=info?.get(s.code)
    const row={...s,sector:industry,ratio,avgValue,turnover,trend,vol:annual?.lowVol,beta:annual?.lowBeta,
      risk:annual,detail:filing?.detail,midTrend:annual?.midTrend,longTrend:annual?.longTrend}
    const raw=financial(factor)?filing?.[factor]:row[sideMetric[factor]??factor]
    if(!number(raw)||factor==='lowVol'&&!(raw>0)||factor==='lowBeta'&&!(row.vol>0))
      reasons.push(isLongRisk(factor)?'장기 위험 이력 부족':financial(factor)?'검증 공시 부족':'원지표 부족')
    if(reasons.length){
      for(const reason of reasons)reasonCounts[reason]=(reasonCounts[reason]??0)+1
      excluded.push({code:s.code,name:s.name,reasons,ratio,avgValue})
      continue
    }
    rows.push({...row,raw})
  }
  const direction=['weak','small','lowVol','lowBeta'].includes(factor)?-1:1
  const mu=mean(rows.map(s=>s.raw)),sd=Math.sqrt(mean(rows.map(s=>(s.raw-mu)**2)))
  // Reverse momentum's tie order for reversal, including at quintile boundaries.
  rows.sort((a,b)=>direction*(b.raw-a.raw)||(factor==='weak'?-1:1)*byCap(a,b))
  const n=rows.length,k=Math.floor(n/5)
  for(let a=0,b=0;a<n;a=b){
    while(b<n&&rows[b].raw===rows[a].raw)b++
    for(let p=a;p<b;p++){
      rows[p].score=sd>0?direction*(rows[p].raw-mu)/sd:null
      rows[p].percentile=1-(a+b)/2/n
      rows[p].rank=p+1
      rows[p].quintile=p<k?1:p<2*k?2:p<n-2*k?3:p<n-k?4:5
    }
  }
  const min=options.sector&&sector!=='ALL'?10:5
  const available=n>=min&&rows[0]?.raw!==rows.at(-1)?.raw
  return {signal,rows,excluded,reasonCounts,available}
}

function bracket(rows,cut,side,q){
  if(cut.startsWith('long')&&side==='short')return []
  if(cut==='top10'||cut==='long10'){
    if(rows.length<(cut==='top10'?20:10))return []
    return side==='short'?rows.slice(-10).reverse():rows.slice(0,10)
  }
  const quintile=q??(side==='short'?5:1)
  const selected=rows.filter(s=>s.quintile===quintile)
  return side==='short'?selected.reverse():selected
}
function compare(previous,rows,cut,side,quintile){
  if(!previous?.available)return null
  const prior=bracket(previous.rows,cut,side,quintile)
  if(!prior.length)return null
  const included=new Set(rows.map(r=>r.code))
  const priorRanks=new Map(prior.map((s,p)=>[s.code,p+1]))
  return {priorRanks,priorN:prior.length,date:previous.signal,
    entered:rows.filter(r=>!priorRanks.has(r.code)),left:prior.filter(r=>!included.has(r.code)).map(s=>({...s,rank:priorRanks.get(s.code)}))}
}

// A group is a fully capitalised sleeve, including Q5. Only a true short leg
// receives the negative sign. An absent close suspends the leg, never reweights.
function sleeve(list,side,w,cut,prior,week,quintile){
  const cap=sum(list.map(s=>s.cap))
  const rows=list.map((s,p)=>{
    const weight=w==='vw'?s.cap/cap:1/list.length
    return {...s,signalRank:s.rank,rank:p+1,side,weight,impact:number(s.r)?s.r*weight*(side==='long'?1:-1):null}
  })
  const matched=rows.filter(s=>number(s.r))
  const daily=compare(prior,rows,cut,side,quintile),weekly=compare(week,rows,cut,side,quintile)
  for(const s of rows){
    const shift=prev=>prev?.priorRanks.has(s.code)?prev.priorRanks.get(s.code)-s.rank:null
    s.dailyShift=shift(daily);s.weeklyShift=shift(weekly)
  }
  const impact=xs=>xs.length&&xs.every(s=>number(s.impact))?sum(xs.map(s=>s.impact)):null
  return {rows,side,daily,weekly,matched:matched.length,coverage:sum(matched.map(s=>s.weight)),impact:impact(rows),
    topImpact:impact(rows.slice(0,10)),topWeight:sum(rows.slice(0,10).map(s=>s.weight)),
    effective:rows.length?1/sum(rows.map(s=>s.weight**2)):null,
    topConcentration:sum(rows.map(s=>s.weight).sort((a,b)=>b-a).slice(0,10))}
}

export function screenV5(tape,options={}){
  const {i=tape.length-1,market='ALL',w='vw',factor='momentum',cut='base',risks=riskMap,withChanges=false}=options
  ok(Number.isInteger(i)&&i>0&&i<tape.length,'성과 기준일 오류')
  ok(['ALL','KOSPI','KOSDAQ'].includes(market)&&['vw','ew'].includes(w)&&screenFactors.includes(factor)&&screenCuts.includes(cut),'분류 기준 오류')
  for(const key of ['minCap','minValue','maxCap','maxValue','minRatio'])
    if(options[key]!==undefined)ok(number(options[key])&&options[key]>=0&&(key!=='minRatio'||options[key]<=1),'수치 범위 오류')
  if(factor==='composite'&&options.weights){
    const weights=['value','growth','quality','momentum'].map(k=>options.weights[k])
    ok(weights.every(x=>number(x)&&x>=0&&x<=100)&&Math.abs(sum(weights)-100)<1e-7,'합성 비중 합계는 100%여야 합니다.')
  }
  const j=i-1,day=tape[i],signal=tape[j].date
  if(!options.sectors)options={...options,sectors:sectorMap(signal,tape[j].stocks),sectorsAt:sectorMap}
  const {rows:scores,excluded,reasonCounts,available}=signalRows(tape,j,options)
  const previous=offset=>{
    if(!withChanges||j<offset)return null
    if((options.sector&&options.sector!=='ALL'||financial(factor))&&!options.sectorsAt)return null
    return signalRows(tape,j-offset,{...options,sectors:options.sectorsAt?.(tape[j-offset].date,tape[j-offset].stocks)??{}})
  }
  const prior=previous(1),week=previous(5)
  const benchmark=day.kospi>0&&tape[j].kospi>0?day.kospi/tape[j].kospi-1:null
  for(const row of scores){
    const today=day.byCode.get(row.code)
    const r=valid(today)&&!boundary(today,row,day.date,signal)?today.rate/100:null
    const quarter=completeReturn(tape,i,row.code,63)??get(get(risks,day.date),row.code)?.quarter
    Object.assign(row,{today,r,week:completeReturn(tape,i,row.code,5),month:completeReturn(tape,i,row.code,21),
      quarter:number(quarter)?quarter:null,active:number(r)&&number(benchmark)?r-benchmark:null})
  }
  const leg=(side,q)=>sleeve(available?bracket(scores,q?'quintiles':cut,side,q):[],side,w,cut,prior,week,q)
  const long=leg('long'),short=leg('short')
  const groups=[1,2,3,4,5].map(q=>leg('long',q))
  return {version:'QP_SCREEN_V5',date:day.date,signal,factor,cut,market,w,eligible:scores.length,scores,excluded,reasonCounts,
    benchmark,groups,long,short,spread:number(long.impact)&&number(short.impact)?long.impact+short.impact:null}
}
