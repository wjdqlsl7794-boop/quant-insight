import {sessionBasis} from './session-basis.js'
// All returns and weights are decimals. An index is a dated research cohort.
// Future dates enter neither the signal nor the ranking of the constituents.
import {legWeights,weighting,blockedWeight} from './basket-v8.js'
import {signalV6} from './screen-v6.js'
import {riskBundle} from './risk-snapshot.js'

export const indexVersion='QP_INDEX_6.1_CA1'
const modes=['large','mid','small']
const sizes=['Large','Mid','Small']
const capSort=(a,b)=>b.cap-a.cap||a.code.localeCompare(b.code)
const finite=Number.isFinite
const sum=a=>a.reduce((s,x)=>s+x,0)
const check=(ok,msg)=>{if(!ok)throw Error(msg)}
const market=(id,name,filters={})=>({id,name:'QP '+name,factor:'all',group:'시장',...filters})
const style=(id,name,group='스타일')=>({id,name:'QP '+name,factor:id,group})
export const indexFamily=Object.freeze([
  market('all','Korea All Cap'),market('k500','Korea 500',{count:500}),market('k200','Korea 200',{count:200}),
  market('kospi','KOSPI',{market:'KOSPI'}),market('kosdaq','KOSDAQ',{market:'KOSDAQ'}),
  ...sizes.map((s,i)=>market(modes[i],s+' Cap',{group:'규모',size:i})),
  style('value','Value'),style('growth','Growth'),style('quality','Quality'),style('profitability','Profitability'),
  style('dividend','Dividend'),style('longTrend','Momentum'),style('lowVol','Low Volatility'),
  style('highVol','High Volatility'),style('lowBeta','Low Beta'),style('highBeta','High Beta'),
  style('reversal','Short-term Reversal'),style('liquid','Liquidity'),style('investment','Conservative Investment'),
  style('aggressive','Aggressive Investment'),
  ...[['qualityValue','Quality Value'],['qualityMomentum','Quality Momentum'],['defensive','Defensive'],['composite','Multi Factor']]
    .map(([id,name])=>style(id,name,'복합')),
  ...sizes.flatMap((s,i)=>['Value','Growth'].map(n=>({
    id:modes[i]+n,name:'QP '+s+' '+n,group:'규모 × 스타일',size:i,factor:n.toLowerCase()
  })))
].map(Object.freeze))
const risk=new Set(['longTrend','lowVol','highVol','lowBeta','highBeta','qualityMomentum','defensive'])
const disclosures=new Set(['value','growth','quality','profitability','investment','aggressive','qualityValue','qualityMomentum','composite'])
const trusted=(s,p,date,prior)=>s?.close>0&&p?.close>0&&
  s.value>0&&s.volume!==0&&!s.suspended&&!s.delisted&&!s.managed&&!s.corporateAction&&!s.break&&
  s.tradable!==false&&finite(s.rate)&&Math.abs(s.rate)<=30.5&&sessionBasis(s,p,date,prior)!==null
const fail=(reason,extra={})=>({reason,...extra})
const period=(d,m)=>Math.floor((Number(d.slice(0,4))*12+Number(d.slice(5,7))-1)/m)
const quantiles=(rows,q)=>rows.filter((_,i)=>1+Math.floor((i+.5)*5/rows.length)===q)

// A desk owns its cache, so changed filings or subsequent tapes cannot read a previous run.
export function indexDesk(tape,{financials=null}={}){
  const cache=new Map()
  function ranks(j,factor){
    const key=j+'/'+factor
    if(!cache.has(key)){
      const {rows}=signalV6(tape,j,{factor,scope:'market',financials})
      cache.set(key,rows)
    }
    return cache.get(key)
  }
  function universe(j,idx){
    const signal=tape[j].date
    if(idx.factor==='dividend')return fail('후행 확정 배당 이력 미확보')
    if(risk.has(idx.factor)&&signal<riskBundle.selectedOn)return fail('위험 표본 선정일 '+riskBundle.selectedOn+' 이전')
    if(disclosures.has(idx.factor)&&!financials?.length)return fail('연결 공시 정정 대조 불가')
    const all=ranks(j,'all'),total=sum(all.map(r=>r.cap))
    let rows=idx.factor==='all'?[...all].sort(capSort):ranks(j,idx.factor).filter(x=>finite(x.score))
    if(idx.market)rows=rows.filter(r=>r.market===idx.market)
    if(idx.size!==undefined){
      const codes=new Set([...all].sort(capSort).filter((_,i)=>Math.floor(i*3/all.length)===idx.size).map(x=>x.code))
      rows=rows.filter(r=>codes.has(r.code))
    }
    return {rows,total}
  }
  function pick(j,idx,q,top){
    const universeRows=universe(j,idx)
    if(universeRows.reason)return universeRows
    const {rows,total}=universeRows
    const n=rows.length
    if(n<(idx.count||top||(idx.factor==='all'?1:5)))return fail('적격 종목 부족',{n})
    let list
    if(top)list=rows.slice(0,top)
    else if(idx.factor==='all')list=idx.count?rows.slice(0,idx.count):rows
    else if(idx.size!==undefined)list=quantiles(rows,q)
    else list=rows.filter(r=>r.quintile===q)
    if(!list.length)return fail('유효 점수 부족',{n})
    const cap=sum(list.map(r=>r.cap))
    check(new Set(list.map(r=>r.code)).size===list.length&&cap>0&&total>0,'구성 종목 중복 또는 시총 오류')
    return {n,list,cap,share:cap/total}
  }
  function run({id='value',start=20,w='vw',frequency=1,q=1,top=0,end=tape.length-1}={}){
    const idx=indexFamily.find(x=>x.id===id)
    check(idx&&Object.hasOwn(weighting,w)&&w!=='score'&&[1,3,6,12].includes(frequency)&&[1,2,3,4,5].includes(q)&&
      [0,10,20,30,50].includes(top)&&(!top||q===1)&&!(idx.factor==='all'&&(q!==1||top)),'지수 또는 선정 방식 오류')
    check(Number.isInteger(start)&&Number.isInteger(end)&&start>=20&&end<tape.length&&start+2<=end,'21일 관측과 체결·성과일 필요')
    const out={id,version:indexVersion,w,frequency,q,top,status:'INSUFFICIENT DATA',signal:tape[start].date,
      fill:tape[start+1].date,date:tape[end].date,rows:[]}
    const stop=(reason,day)=>({...out,reason,stopped:day,status:out.rows.length?'STALE':'INSUFFICIENT DATA'})
    let prior=new Map(),level=1000,peak=1000,ref=null
    for(let j=start;j<=end-2;j++){
      const signal=tape[j],fill=tape[j+1],close=tape[j+2]
      const rebalance=!ref||period(signal.date,frequency)!==period(ref,frequency)
      let targets=prior
      if(rebalance){
        const pool=pick(j,idx,q,top)
        if(pool.reason)return stop(pool.reason,signal.date)
        const {list,n,share}=pool
        const weights=legWeights(list,w)
        if(!weights)return stop(blockedWeight(list.length,w),signal.date)
        targets=new Map(list.map((r,i)=>[r.code,{code:r.code,name:r.name,sector:r.sector,score:r.score,
          weight:weights[i]}]))
        out.n=n;out.share=share;out.count=list.length
        ref=signal.date
      }
      // All buys, continued holdings, and disposals must have a clean execution quote.
      let turnover=0
      for(const code of new Set([...prior.keys(),...targets.keys()])){
        if(!trusted(fill.byCode.get(code),signal.byCode.get(code),fill.date,signal.date))return stop(code+' 체결·기업행동 확인 필요',fill.date)
        turnover+=Math.abs((prior.get(code)?.weight||0)-(targets.get(code)?.weight||0))
      }
      const positions=[]
      for(const position of targets.values()){
        const prev=fill.byCode.get(position.code),today=close.byCode.get(position.code)
        if(!trusted(today,prev,close.date,fill.date))return stop(position.code+' 무거래·가격 단절 확인 필요',close.date)
        const r=today.close/sessionBasis(today,prev,close.date,fill.date)-1
        positions.push({...position,r,impact:position.weight*r})
      }
      const r=sum(positions.map(s=>s.impact))
      check(Math.abs(sum(positions.map(s=>s.weight))-1)<1e-9&&finite(r)&&r> -1,'지수 가중치·수익률 오류')
      const bm=fill.kospi>0&&close.kospi>0?close.kospi/fill.kospi-1:null
      level*=1+r;peak=Math.max(level,peak)
      out.rows.push({signal:ref,fill:fill.date,date:close.date,rebalance,level,r,bm,positions,turnover,drawdown:level/peak-1})
      prior=new Map(positions.map(s=>[s.code,{...s,weight:s.weight*(1+s.r)/(1+r)}]))
    }
    return {...out,status:'RESEARCH ONLY',level}
  }
  return {run,pick}
}
export const indexStudy=(tape,options)=>indexDesk(tape,options).run(options)

export function indexAudit(tape,options){
  const desk=indexDesk(tape,options)
  const levels={}
  for(const {id} of indexFamily){
    const pair=['ew','vw'].map(w=>desk.run({id,w}).level)
    if(pair.every(x=>finite(x)&&x>0))levels[id]=pair.map(v=>+v.toFixed(3))
  }
  return {version:indexVersion,date:tape.at(-1).date,signal:tape[20].date,fill:tape[21].date,
    count:indexFamily.length,complete:Object.keys(levels).length,levels}
}

export function performance(rows){
  let wealth=1,bm=1,peak=1,mdd=0
  const all=rows.every(x=>finite(x.bm))
  if(!rows.length||!rows.every(x=>finite(x.r)&&x.r> -1))return null
  const daily=rows.map(row=>{
    wealth*=1+row.r
    if(all)bm*=1+row.bm
    peak=Math.max(peak,wealth)
    mdd=Math.min(mdd,wealth/peak-1)
    return {date:row.date,level:1000*wealth,drawdown:wealth/peak-1}
  })
  return {total:wealth-1,excess:all?wealth-bm:null,bm:all?bm-1:null,mdd,daily}
}

// The spread resets the two sleeves to +1/-1 relative to daily opening capital.
// Fees are charged against absolute traded weight. No assumed terminal liquidation.
export function costStudy(long,short=null,{cost=0,slippage=0,loan=0}={}){
  check([cost,slippage,loan].every(x=>finite(x)&&x>=0&&x<=100),'비용 가정 오류')
  check(long?.level&&(!short||short.level&&long.rows.length===short.rows.length),'완결된 수익률 필요')
  const rows=[]
  let prior=new Map()
  for(const [i,a] of long.rows.entries()){
    const b=short?.rows[i]
    if(b)check(a.fill===b.fill&&a.date===b.date,'롱숏 날짜 불일치')
    const positions=[...a.positions,...(b?.positions||[]).map(s=>({...s,weight:-s.weight,impact:-s.impact}))]
    check(new Set(positions.map(s=>s.code)).size===positions.length,'롱숏 종목 중복')
    const targets=new Map(positions.map(s=>[s.code,s.weight]))
    const turnover=b?sum([...new Set([...targets.keys(),...prior.keys()])].map(k=>Math.abs((targets.get(k)||0)-(prior.get(k)||0)))):a.turnover
    const borrow=b?loan/100*(Date.parse(a.date)-Date.parse(a.fill))/86400000/365:0
    const expense=turnover*(cost+slippage)/10000+borrow
    const gross=a.r-(b?.r||0),r=gross-expense
    check(r> -1,'전략 자산 소진')
    rows.push({date:a.date,fill:a.fill,bm:b?0:a.bm,turnover,expense,borrow,gross,r})
    prior=new Map(positions.map(s=>[s.code,s.weight*(1+s.r)/(1+r)]))
  }
  return {rows,turnover:sum(rows.map(s=>s.turnover)),...performance(rows)}
}
