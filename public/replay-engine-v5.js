import {screenV6,singleV6,longRiskV6} from './screen-v6.js'
import {riskBundle} from './risk-snapshot.js'
import {screenV5} from './screen-v5.js'
import {sectorMap} from './sector-map.js'
import {summarize} from './backtest-engine.js'
const check=(ok,message)=>{if(!ok)throw Error(message)}
const finite=Number.isFinite
const traded=(s,p)=>s?.close>0&&s.value>0&&s.volume!==0&&finite(s.rate)&&!s.suspended&&!s.managed&&!s.delisted&&s.tradable!==false&&!s.break&&!s.corporateAction&&
 p?.close>0&&p.name===s.name&&p.market===s.market&&Math.abs(s.close/p.close-1-s.rate/100)<=.005&&Math.abs(s.rate)<=30.5
// Historical replay of a rule, never of today's names. No forward phase or final-sample rank is read.
export function replay(tape,opts={},settings={}){
 const {cost=5,slip=2,loan=3,days=5,cadence=1}=settings
 check([cost,slip,loan].every(x=>finite(x)&&x>=0&&x<=100)&&[1,5].includes(cadence)&&Number.isInteger(days)&&days>=1&&days<=252,'비용·표본 설정 확인')
 const end=opts.date?tape.findIndex(d=>d.date===opts.date):tape.length-1
 check(end>=days+1,'기준일 또는 이전 거래일 부족')
 const rows=[],single=opts.scope?singleV6(opts.cut):opts.cut?.startsWith('long'),sector=opts.sector||'ALL'
 let holdings=new Map(),grossWealth=1
 for(let t=end-days+1;t<=end;t++){
  const signal=tape[t-2],fill=tape[t-1],today=tape[t]
  const rebalance=rows.length%cadence===0
  let targets=holdings
  if(rebalance){
   const sectors=sectorMap(signal.date,signal.stocks)
   if(opts.scope&&longRiskV6(opts.factor))check(signal.date>=riskBundle.selectedOn,'장기 위험 표본 선정일 이전 · 과거 편입 불가')
   const s=(opts.scope?screenV6:screenV5)(tape,{...opts,i:t-1,sectors,sector,withChanges:false})
   check(s.long.rows.length&&(single||s.short.rows.length),signal.date+' · 신호일 적격 표본 부족')
   targets=new Map()
   for(const leg of [s.long,s.short])for(const q of leg.rows){
    check(!targets.has(q.code),'롱숏 중복')
    targets.set(q.code,{weight:(q.side==='short'?-1:1)*q.weight,sector:sectors[q.code]||'미분류',score:q.score})
   }
  }
  let turnover=0,gross=0,borrow=0
  const positions=[]
  for(const c of new Set([...targets.keys(),...holdings.keys()])){
   const prior=holdings.get(c)?.weight||0,x=targets.get(c),weight=x?.weight||0
   const quote=fill.byCode.get(c),endQuote=today.byCode.get(c)
   check(traded(quote,signal.byCode.get(c)),fill.date+' · '+c+' 체결가·정상 거래 미확인')
   const tradedWeight=Math.abs(weight-prior)
   turnover+=tradedWeight
   if(!x)continue
   check(traded(endQuote,quote),today.date+' · '+c+' 보유 중 시세 단절 또는 거래 불가')
   const r=endQuote.rate/100
   gross+=weight*r
   borrow+=Math.max(0,-weight)*loan/100*(Date.parse(today.date)-Date.parse(fill.date))/86400000/365
   positions.push({...x,code:c,impact:weight*r,r})
  }
  const expense=turnover*(cost+slip)/1e4+borrow,r=gross-expense
  check(r>-1&&today.kospi>0&&fill.kospi>0,'기준가 또는 자산 경로 오류')
  holdings=new Map(positions.map(p=>[p.code,{...p,weight:p.weight*(1+p.r)/(1+r)}]))
  rows.push({signal:rebalance?signal.date:null,fill:fill.date,date:today.date,turnover,expense,r,borrow,gross,positions,rf:0,bm:single?today.kospi/fill.kospi-1:0})
  grossWealth*=1+gross
 }
 return {version:opts.scope?'QP_DAILY_REPLAY_2':'QP_DAILY_REPLAY_1',rows,summary:summarize(rows,252),single:!!single,gross:grossWealth-1}
}
