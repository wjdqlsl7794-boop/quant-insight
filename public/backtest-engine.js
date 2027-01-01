// All prices in KRW, external stock rates in percentage points, internal returns in decimals.
// For a return labelled t, the last eligible signal is t-2 and the fill is at the t-1 close.
import {serial,validateIndexMonths} from './index-strategies.js'
export const version='QP_BACKTEST_V1'
export const phases={Recovery:'회복',Expansion:'확장',Slowdown:'후퇴',Contraction:'수축'}
export const factors={trend:'20일 강세',vol:'저변동',beta:'저베타',turnover:'고회전율',cap:'소형주'}
export const kinds={index:'지수 배분',portfolio:'종목 포트폴리오',style:'스타일',blend:'멀티팩터',regime:'국면 배분',pair:'롱숏 페어'}
const sum=a=>a.reduce((s,x)=>s+x,0)
const mean=a=>sum(a)/a.length
const sd=a=>{
  if(a.length<2)return null
  const m=mean(a)
  return Math.sqrt(sum(a.map(x=>(x-m)**2))/(a.length-1))
}
const compound=a=>a.reduce((v,r)=>v*(1+r),1)-1
const ok=Number.isFinite
const check=(condition,msg)=>{if(!condition)throw Error(msg)}
const isDate=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s)&&ok(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s
const number=(v,min,max,name)=>{
  check(ok(v)&&v>=min&&v<=max,name+' 범위를 확인하세요.')
  return v
}
const same=(a,b)=>Math.abs(a-b)<1e-9
const tolerance=1e-13
export const monthly=mode=>mode==='index'||mode==='regime'
export const defaults={
  mode:'index',money:100000000,frequency:'month',benchmark:'kospi',method:'fixed',allocation:.5,
  weighting:'equal',count:10,quantile:.2,limit:1,market:'ALL',liquidity:100,factor:'trend',winsor:true,neutral:false,
  blend:{trend:.4,vol:.3,beta:.15,turnover:.15,cap:0},long:1,short:1,fee:5,buy:2,sell:2,
  rf:0,borrow:.03,stop:0,model:'raw',sleeves:'indices',mix:{Recovery:.5,Expansion:.5,Slowdown:.5,Contraction:.5}
}
const centered=a=>{const m=mean(a);return a.map(x=>x-m)}
function standardize(a){
  const b=centered(a),s=Math.sqrt(mean(b.map(x=>x*x)))
  check(s>tolerance,'선택한 점수의 분산이 0입니다.')
  return b.map(x=>x/s)
}
const direction={trend:1,vol:-1,beta:-1,turnover:1,cap:-1}
// Complete cases only. Cross-sectional transforms are recalculated independently at every signal date.
export function rank(rows,p){
  const entries=p.mode==='blend'?Object.entries(p.blend).filter(([,v])=>v!==0):[[p.factor,1]]
  check(entries.length&&entries.every(([k,v])=>Object.hasOwn(factors,k)&&ok(v)&&v>0&&v<=1)&&same(sum(entries.map(x=>x[1])),1),'팩터 비중 합계가 100%여야 합니다.')
  const universe=rows.filter(r=>r.cap>0&&entries.every(([key])=>ok(r[key])))
  check(universe.length>=2,'선택한 지표의 과거 관측값이 부족합니다.')
  let scores=universe.map(()=>0)
  const fields={}
  for(const [key,value] of entries){
    let a=universe.map(r=>direction[key]*(key==='cap'?Math.log(r.cap):r[key]))
    if(p.mode==='blend'){
      a=standardize(a)
      if(p.winsor)a=standardize(a.map(x=>Math.max(-3,Math.min(x,3))))
    }
    fields[key]=a
    scores=scores.map((x,i)=>x+a[i]*value)
  }
  if(p.mode==='blend'&&p.neutral){
    const x=standardize(universe.map(r=>Math.log(r.cap))),y=centered(scores)
    const slope=mean(y.map((s,i)=>s*x[i]))
    scores=standardize(y.map((s,i)=>s-x[i]*slope))
  }
  check(sd(scores)>tolerance,'동일 점수로 순위를 정할 수 없습니다.')
  return universe.map((r,i)=>({...r,score:scores[i],inputs:Object.fromEntries(entries.map(([k])=>[k,fields[k][i]]))}))
    .sort((a,b)=>b.score-a.score||b.cap-a.cap||a.code.localeCompare(b.code))
}
function weights(list,budget,p){
  if(!budget)return []
  check(list.length>0&&list.length*p.limit+1e-10>=Math.abs(budget),'종목당 상한으로 목표 비중을 채울 수 없습니다. 종목 수 또는 상한을 늘리세요.')
  const result=[],sign=Math.sign(budget)
  let remain=Math.abs(budget),pool=list.map(r=>({...r,base:p.weighting==='cap'?r.cap:p.weighting==='custom'?r.weight:1}))
  check(pool.every(r=>ok(r.base)&&r.base>0),'가중치의 입력값을 확인하세요.')
  while(pool.length){
    const total=sum(pool.map(r=>r.base))
    const fixed=pool.filter(r=>remain*r.base/total>p.limit+tolerance)
    if(!fixed.length){
      result.push(...pool.map(r=>({...r,target:sign*remain*r.base/total})))
      break
    }
    check(p.weighting!=='custom','직접 입력 비중이 종목당 상한을 초과합니다.')
    result.push(...fixed.map(r=>({...r,target:sign*p.limit})))
    remain-=fixed.length*p.limit
    pool=pool.filter(r=>!fixed.includes(r))
  }
  return result
}
export function stockTarget(rows,p){
  if(p.mode==='portfolio'){
    const list=p.portfolio
    check(Array.isArray(list)&&list.length&&new Set(list.map(x=>x.code)).size===list.length,'종목코드를 중복 없이 입력하세요.')
    if(p.weighting==='custom')check(same(sum(list.map(r=>r.weight)),1),'직접 입력 비중 합계가 100%여야 합니다.')
    const byCode=new Map(rows.map(r=>[r.code,r]))
    return weights(list.map(({code,weight})=>{
      const found=byCode.get(code)
      check(found,'신호일 종목 누락 · '+code+' · 상장일과 시장을 확인하세요.')
      return {...found,weight}
    }),1,p)
  }
  const ranking=rank(rows,p),n=Math.min(p.count,Math.floor(ranking.length*p.quantile))
  check(n>0,'선택한 분위에 해당하는 종목이 없습니다.')
  if(p.mode==='pair'){
    check(2*n<=ranking.length&&ranking[n-1].score>ranking.at(-n).score,'매수군과 매도군이 겹칩니다. 분위 또는 편입 수를 줄이세요.')
    return [...weights(ranking.slice(0,n),p.long,p),...weights(ranking.slice(-n),-p.short,p)]
  }
  return weights(ranking.slice(0,n),1,p)
}
// User's archived first-release labels only. Never derive tradable labels from revised classifications.
export function parseReleases(text){
  const [head,...lines]=text.trim().split(/\r?\n/)
  check(head==='month,released,raw,kalman'&&lines.length>0&&lines.length<1200,'첫 행은 month,released,raw,kalman 형식이어야 합니다.')
  let last
  return lines.map((line,i)=>{
    const [month,released,raw,kalman,...more]=line.split(',').map(s=>s.trim())
    check(!more.length&&isDate(month+'-01')&&isDate(released)&&released.slice(0,7)>month&&
      (!last||serial(month)===serial(last.month)+1&&released>last.released)&&
      [raw,kalman].every(s=>Object.hasOwn(phases,s)),(i+2)+'행의 관측월·공표일·국면 또는 월 누락을 확인하세요.')
    last={month,released,raw,kalman}
    return last
  })
}
export function indexTarget(months,i,p,releases){
  let weight=p.allocation,release=null
  if(p.mode==='regime'){
    const signalMonth=months[i].month
    release=releases?.findLast(r=>r.released.slice(0,7)<signalMonth)
    check(release&&serial(signalMonth)-serial(release.released.slice(0,7))<=2,'실제 발표 이력이 필요합니다. '+signalMonth+' 직전 2개월에 공표된 원본을 확인하세요.')
    weight=p.mix[release[p.model]]
    number(weight,0,1,'국면별 배분')
    if(p.sleeves==='styles'){
      const indexWeight=method=>indexTarget(months,i,{...p,mode:'index',method},[]).find(s=>s.code==='kospi')?.target??0
      weight=weight*indexWeight('momentum')+(1-weight)*indexWeight('lowVol')
    }
  }else if(p.method!=='fixed'){
    const n=p.method==='momentum'?6:12
    check(i>=n-1,'지수 산출에 필요한 과거 관측 기간이 부족합니다.')
    const recent=months.slice(i+1-n,i+1),score=k=>p.method==='momentum'?compound(recent.map(r=>r[k])):-sd(recent.map(r=>r[k]))
    const gap=score('kospi')-score('kosdaq')
    weight=Math.abs(gap)<tolerance?.5:gap>0?1:0
  }
  number(weight,0,1,'코스피 비중')
  return [{code:'kospi',name:'코스피',target:weight,release},{code:'kosdaq',name:'코스닥',target:1-weight,release}].filter(x=>x.target)
}
export function firstUsable(p){
  if(p.mode==='regime'&&p.sleeves==='styles')return 13
  if(p.mode==='index')return p.method==='fixed'?2:p.method==='momentum'?7:p.method==='walk'?50:13
  if(['portfolio','regime'].includes(p.mode)||p.factor==='cap'&&p.mode!=='blend')return 2
  return 21
}
function bucket(date,cadence){
  if(cadence==='day')return date
  if(cadence==='week')return Math.floor((Date.parse(date)/86400000+3)/7)
  if(cadence==='quarter')return date.slice(0,4)+'Q'+Math.ceil(+date.slice(5,7)/3)
  return date.slice(0,7)
}
export function summarize(rows,scale){
  const n=rows.length
  if(!n)return null
  let wealth=1,peak=1,mdd=0
  for(const row of rows){wealth*=1+row.r;peak=Math.max(peak,wealth);mdd=Math.min(mdd,wealth/peak-1)}
  const arr=rows.map(r=>r.r),benchmark=compound(rows.map(r=>r.bm)),active=rows.map(r=>r.r-r.bm),excess=rows.map(r=>r.r-r.rf)
  const annual=n>=scale,ratio=a=>annual&&sd(a)>tolerance?Math.sqrt(scale)*mean(a)/sd(a):null
  return {n,total:wealth-1,benchmark,excess:wealth-1-benchmark,mdd,cagr:annual?wealth**(scale/n)-1:null,
    volatility:annual?sd(arr)*Math.sqrt(scale):null,te:annual?sd(active)*Math.sqrt(scale):null,
    sharpe:ratio(excess),ir:ratio(active),hit:arr.filter(v=>v>0).length/n,turnover:sum(rows.map(r=>r.turnover)),
    grossReturn:compound(rows.map(r=>r.gross)),costEffect:compound(rows.map(r=>r.gross))-(wealth-1)}
}
// Solve the self-financing equation: desired weights are relative to NAV after costs.
function rebalance(previous,chosen,p){
  const target=new Map(chosen.map(r=>[r.code,r.target]))
  const universe=[...new Set([...previous.keys(),...target.keys()])]
  const changes=k=>universe.map(code=>{
    const delta=(target.get(code)??0)*k-(previous.get(code)??0)
    return {code,delta,fee:Math.abs(delta)*(p.fee+(delta>0?p.buy:p.sell))/10000}
  })
  let k=1
  for(let step=0;step<40;step++){
    const next=1-sum(changes(k).map(x=>x.fee))
    if(Math.abs(k-next)<1e-14){k=next;break}
    k=next
  }
  const trades=changes(k).filter(x=>Math.abs(x.delta)>1e-14)
  check(k>0&&same(k+sum(trades.map(x=>x.fee)),1),'거래비용이 순자산을 초과했습니다.')
  return {target,k,trades,volume:sum(trades.map(x=>Math.abs(x.delta)))}
}
const reject=(row,date,code)=>check(row&&row.close>0&&row.value>0,date+' · '+code+' 체결 불가 또는 시세 누락. 강제 청산이나 임의 가격을 적용하지 않았습니다.')
function validate(p){
  check(Object.hasOwn(kinds,p.mode)&&['day','week','month','quarter','hold'].includes(p.frequency),'전략 또는 주기를 확인하세요.')
  if(monthly(p.mode))check(!['day','week'].includes(p.frequency)&&['fixed','momentum','lowVol','walk'].includes(p.method),'월별 자료에는 월간 이상 주기를 사용하세요.')
  else check(['equal','cap',...(p.mode==='portfolio'?['custom']:[])].includes(p.weighting),'지원하지 않는 가중 방식입니다.')
  check(['kospi','cash',...(monthly(p.mode)?['kosdaq']:[])].includes(p.benchmark),'비교 기준을 확인하세요.')
  number(p.money,1,1e15,'초기 자산')
  for(const k of ['fee','buy','sell'])number(p[k],0,500,'거래 비용')
  for(const k of ['rf','stop','borrow'])number(p[k],0,1,'연 이율과 손절')
  if(!monthly(p.mode)){
    number(p.liquidity,0,1e6,'거래대금 최저선')
    number(p.limit,0.0001,1,'비중 한도')
    check(Number.isInteger(p.count)&&p.count>=1&&p.count<=250,'선택 종목은 1~250개입니다.')
    number(p.quantile,.01,1,'분위')
    if(p.mode==='pair')for(const key of ['long','short'])number(p[key],.01,1,'매수·매도 비중')
  }
  if(p.mode==='regime')check(['raw','kalman'].includes(p.model)&&['indices','styles'].includes(p.sleeves),'국면 버전을 확인하세요.')
}
// tape = buildTape(days), score = scoreStocks. Inject both so archive simulations have no DOM/IO.
export function simulate({months,tape,score,kospi=[],releases=[],labels=[]},options={}){
  const p={...defaults,...options}
  validate(p)
  const isMonth=monthly(p.mode),scale=isMonth?12:252
  if(isMonth)check(validateIndexMonths(months),'월별 지수 이력이 불연속입니다.')
  else check(tape?.length&&typeof score==='function','일별 시세가 필요합니다.')
  if(p.mode==='regime'){
    check(releases.length,'최초 발표 이력 CSV를 먼저 선택하세요.')
    parseReleases(['month,released,raw,kalman',...releases.map(r=>[r.month,r.released,r.raw,r.kalman].join(','))].join('\n'))
  }
  const dates=isMonth?months.map(x=>x.month):tape.map(x=>x.date)
  if(!isMonth)check(dates.every((x,i)=>isDate(x)&&(!i||x>dates[i-1])),'시세 날짜의 순서 또는 중복을 확인하세요.')
  const base=firstUsable(p),first=p.from?dates.indexOf(p.from):base,last=p.to?dates.indexOf(p.to):dates.length-1
  check(first>=base&&last>=first,'첫 수익률 관측일과 종료일을 확인하세요.')
  // Refit every six months on disjoint 24-month training and 12-month validation windows.
  // Candidate paths use the same fee schedule. Last observation is the signal month, never the fill month.
  const folds=[]
  const walk=p.mode==='index'&&p.method==='walk'
  if(walk)check(p.frequency==='month','순차 검증은 매월 리밸런싱으로 실행하세요.')
  const level=new Map(kospi.map((r,i)=>[r.date,{value:r.value,i}]))
  const priorLabels=new Map(labels.map(r=>[r.month,r.regime]))
  let w=new Map(),nav=1,bench=1,peak=1,halted=false,pending=false,selection=[]
  const rows=[],universe=new Set(),orders=[]
  for(let i=first;i<=last;i++){
    const signal=dates[i-2],trade=dates[i-1],date=dates[i]
    const span=isMonth?1/12:(Date.parse(date)-Date.parse(trade))/86400000/365
    const rf=(1+p.rf)**span-1
    let bm=rf
    if(p.benchmark!=='cash'){
      if(isMonth)bm=months[i][p.benchmark]
      else{
        const b=level.get(date),a=level.get(trade),s=level.get(signal)
        check(b?.value>0&&a?.value>0&&b.i===a.i+1&&s?.i===a.i-1,'코스피와 개별 시세의 연속 거래일을 확인할 수 없습니다 · '+date)
        bm=b.value/a.value-1
      }
    }
    const scheduled=i===first||p.frequency!=='hold'&&bucket(trade,p.frequency)!==bucket(signal,p.frequency)
    let fill={k:1,trades:[],volume:0}
    if(scheduled&&!halted&&!pending){
      if(walk){
        if((i-first)%6===0){
          const runs=['fixed','momentum','lowVol'].map(method=>{
            const settings={...p,method,allocation:.5,stop:0,from:dates[i-37],to:dates[i-14]}
            const train=simulate({months:months.slice(0,i-13)},settings).stats.total
            const valid=simulate({months:months.slice(0,i-1)},{...settings,from:dates[i-13],to:dates[i-2]}).stats.total
            return {method,train,valid}
          })
          const sorted=[...runs].sort((a,b)=>b.train-a.train)
          const chosen=sorted[0].valid>=runs[0].valid?sorted[0]:runs[0]
          folds.push({train:dates[i-37],validation:dates[i-13],signal,from:date,to:dates[Math.min(i+5,last)],method:chosen.method,runs})
        }
        selection=indexTarget(months,i-2,{...p,method:folds.at(-1).method,allocation:.5})
      }else if(isMonth)selection=indexTarget(months,i-2,p,releases)
      else{
        const stocks=score(tape,i-2,p.market).filter(x=>p.mode==='portfolio'||x.value>p.liquidity*1e8)
        stocks.forEach(r=>universe.add(r.code))
        selection=stockTarget(stocks,p)
      }
      fill=rebalance(w,selection,p)
      w=fill.target
      if(!isMonth)for(const x of fill.trades)reject(tape[i-1].byCode.get(x.code),trade,x.code)
      orders.push({signal,trade,trades:fill.trades,book:selection.map(({code,name,target,score,inputs,release})=>({code,name,target,score,inputs,release}))})
    }
    const positions=[...w].map(([code,weight])=>{
      const row=isMonth?null:tape[i].byCode.get(code)
      const r=isMonth?months[i][code]:ok(row?.rate)?row.rate/100:null
      check(ok(r)&&r>=-1,date+' · '+code+' 수익률 누락. 상장폐지·정지 여부와 최종 수익률을 확인하세요.')
      return {code,weight,r,impact:r*weight,name:selection.find(x=>x.code===code)?.name}
    })
    const exposures={}
    if(!isMonth&&positions.length){
      const lookup=new Map(selection.map(h=>[h.code,h]))
      for(const k of ['beta','trend','vol','turnover']){
        if(positions.every(x=>ok(lookup.get(x.code)?.[k])))exposures[k]=sum(positions.map(x=>x.weight*lookup.get(x.code)[k]))
      }
    }
    const long=sum(positions.filter(x=>x.weight>0).map(x=>x.weight)),short=-sum(positions.filter(x=>x.weight<0).map(x=>x.weight))
    const borrow=short*p.borrow*span
    const gross=sum(positions.map(x=>x.impact))+Math.max(0,1-long)*rf
    const beforeExit=1+gross-borrow
    check(beforeExit>0&&ok(beforeExit),'잔여 순자산이 0 이하입니다 · '+date)
    w=new Map(positions.map(x=>[x.code,x.weight*(1+x.r)/beforeExit]).filter(([,v])=>v!==0))
    let exit={k:1,volume:0}
    if(pending){
      exit=rebalance(w,[],p)
      if(!isMonth)for(const x of exit.trades)reject(tape[i].byCode.get(x.code),date,x.code)
      orders.push({signal:trade,trade:date,trades:exit.trades,book:[],reason:'stop'})
      w.clear();halted=true;pending=false
    }
    const r=fill.k*beforeExit*exit.k-1
    nav*=1+r;bench*=1+bm;peak=Math.max(peak,nav)
    const dd=nav/peak-1
    if(!halted&&p.stop>0&&dd<=-p.stop+tolerance)pending=true
    rows.push({date,baseDate:trade,r,bm,rf,gross,nav,bench,dd,long,short,halted,pending,positions,exposures,
      turnover:fill.volume+fill.k*beforeExit*exit.volume,cost:gross-r,borrow,
      regime:isMonth?priorLabels.get(date)??null:null})
  }
  const result={version,settings:p,scale,source:isMonth?'AIK_INDEX_MONTHLY':'AIK_PRICE_DAILY',asOf:dates[last],
    universe:isMonth?['kospi','kosdaq']:[...universe].sort(),rows,orders,folds,stats:summarize(rows,scale)}
  return result
}
