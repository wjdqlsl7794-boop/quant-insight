// Product facts from the manager's linked disclosure. No fund holdings,
// index levels or prices are bundled. Fees are annual percentage points.
const tiger=id=>'https://investments.miraeasset.com/tigeretf/ko/product/search/detail/index.do?ksdFund='+id
const kodex=id=>'https://www.samsungfund.com/etf/product/view.do?id='+id
function product(code,name,index,listed,fee,style,strategies,reason,source,sectors=[]){
  const isTiger=source.startsWith('KR7')
  return Object.freeze({code,name,index,listed,fee,style,strategies,sectors,reason,
    source:isTiger?tiger(source):kodex(source),
    checked:'2026-12'})
}
export const etfCatalog=Object.freeze([
  product('227570','TIGER 우량가치','FnGuide 퀄리티밸류','2015-09-23',0.40,'멀티팩터',['value','quality','qualityValue','composite'],'시총 상위 300개 중 가격 매력과 재무 안정성을 결합해 50개를 선별합니다.','KR7227570009'),
  product('147970','TIGER 모멘텀','FnGuide 모멘텀','2011-10-26',0.29,'모멘텀',['momentum','midTrend','longTrend'],'가격 외에 거래량과 이익 변화도 반영합니다. QP의 가격 모멘텀과 선별 기준이 다릅니다.','KR7147970008'),
  product('174350','TIGER 로우볼','FnGuide Low Vol','2013-06-20',0.40,'저변동성',['lowVol'],'유가증권 시총 상위 200개 가운데 저변동 40개에 변동성 역수로 배분합니다.','KR7174350009'),
  product('279530','KODEX 고배당주','FnGuide 고배당 Plus','2017-10-17',0.30,'고배당',['dividend'],'예상 배당수익률과 자본수익성·배당성향을 고려합니다. 월 분배와 시장가격 수익률을 구분하세요.','2ETF96'),
  product('275290','KODEX 가치주','MSCI Korea IMI Enhanced Value Capped','2017-07-11',0.30,'가치',['value'],'이익과 순자산 대비 주가, 현금흐름 대비 기업가치를 평가합니다. 옛 상품명은 MSCI밸류입니다.','2ETF87'),
  product('102110','TIGER 200','코스피 200','2008-04-03',0.05,'시장 대표',['all','k200','kospi'],'코스피 200 편입 종목을 추종합니다. QP Korea 200과 종목 선정 규칙이 다릅니다.','KR7102110004'),
  product('292150','TIGER 코리아TOP10','FnGuide TOP10','2018-03-30',0.15,'대형주',['large'],'두 시장의 유동 시가총액 최상위 10개 기업에 집중합니다.','KR7292150000'),
  product('277650','TIGER 코스피중형주','코스피 중형주','2017-08-31',0.29,'중소형주',['mid'],'코스피 시총 101~300위 중형주가 대상입니다. 소형주 노출과 구분합니다.','KR7277650008'),
  product('325010','KODEX 성장주','FnGuide 성장','2019-05-31',0.30,'성장',['growth'],'대형 성장주와 실적 성장이 높은 중소형주를 아우릅니다.','2ETFB8'),
  product('275300','KODEX 우량주','MSCI Korea IMI Quality Capped','2017-07-11',0.30,'퀄리티',['quality'],'수익성·이익 안정성·부채비율을 고려합니다. QP의 확정 재무 기준과 구성 종목이 다를 수 있습니다.','2ETF86'),
  product('091230','TIGER 반도체','KRX 반도체','2006-06-27',0.46,'섹터',[],'거래소의 반도체 산업 분류를 따릅니다. QP 업종은 기업 공시 분류입니다.','KR7091230003',['반도체']),
  product('143860','TIGER 헬스케어','KRX 헬스케어','2011-07-18',0.40,'섹터',[],'의약품과 의료기기 등을 포괄합니다. 개별 QP 업종보다 넓은 범위입니다.','KR7143860005',['제약·의약품','정밀·의료기기']),
  product('228810','TIGER 미디어컨텐츠','WISE 미디어컨텐츠','2015-10-07',0.50,'테마',[],'콘텐츠 제작과 유통 등 미디어 산업에 투자합니다.','KR7228810008',['미디어·문화']),
  product('463250','TIGER K방산&우주','iSelect K방산&우주','2023-07-25',0.45,'테마',[],'공시 등에서 방산·우주항공 관련성을 확인해 종목을 선별합니다.','KR7463250001')
])
export const etfsFor=(factor,sector='')=>etfCatalog.filter(e=>e.strategies.includes(factor)||e.sectors.includes(sector))

const finite=Number.isFinite
const mean=a=>a.length&&a.every(finite)?a.reduce((s,x)=>s+x,0)/a.length:null
const stdev=a=>{const m=mean(a);return a.length>1&&finite(m)?Math.sqrt(a.reduce((s,x)=>s+(x-m)**2,0)/(a.length-1)):null}
const ratio=(a,b)=>a>0&&b>0?a/b-1:null
const annual=a=>a.length>=60&&stdev(a)>1e-12?mean(a)/stdev(a)*Math.sqrt(252):null
export const etfTerms={'1D':1,'1W':5,'1M':21,'3M':63,'6M':126,'1Y':252}
export function etfDays(funds){
  return [...new Set(funds.flatMap(f=>f.rows.map(row=>row.date)))].sort()
}
export function etfPath(fund,dates,listed,field='close'){
  const rows=new Map(fund.rows.map(r=>[r.date,r]))
  if(rows.size!==fund.rows.length||!['close','nav'].includes(field))throw Error('ETF 날짜 또는 열 오류')
  const path=[]
  for(const [i,date] of dates.entries()){
    const baseDate=dates[i-1],a=rows.get(baseDate),b=rows.get(date)
    if(i&&date<=baseDate)throw Error('ETF 날짜 역전')
    if(!a||!b||baseDate<listed||Date.parse(date)-Date.parse(baseDate)>10*86400000||
      !(a.volume>0&&b.volume>0&&a.close>0&&b.close>0&&a[field]>0&&b[field]>0)||
      !finite(b.rate)||Math.abs(b.close/a.close-1-b.rate)>.001||Math.abs(b.rate)>.305){
      path.length=0
      continue
    }
    path.push({baseDate,date,r:b[field]/a[field]-1})
  }
  return path
}
function cumulative(a){return a.length&&a.every(finite)?a.reduce((x,r)=>x*(1+r),1)-1:null}
export function etfMetrics(path,n,benchmark=new Map(),rf=null){
  if(!Number.isInteger(n)||n<1||path.length<n)return null
  const window=path.slice(-n)
  if(!window.every((r,i)=>finite(r.r)&&r.r> -1&&r.baseDate<r.date&&(!i||r.baseDate===window[i-1].date)))return null
  const returns=window.map(x=>x.r),bm=window.map(x=>ratio(benchmark.get(x.date),benchmark.get(x.baseDate)))
  const total=cumulative(returns),kospi=cumulative(bm)
  let wealth=1,peak=1,mdd=0
  for(const r of returns){wealth*=1+r;peak=Math.max(peak,wealth);mdd=Math.min(mdd,wealth/peak-1)}
  return {total,mdd,n,excess:finite(kospi)?total-kospi:null,vol:n>=60?stdev(returns)*Math.sqrt(252):null,
    ir:finite(kospi)?annual(returns.map((r,i)=>r-bm[i])):null,
    sharpe:finite(rf)&&rf>-1?annual(returns.map(r=>r-((1+rf)**(1/252)-1))):null}
}
export function etfCorrelation(a,b){
  if(a.length<5||a.length!==b.length||!a.every((p,i)=>p.date===b[i].date&&p.baseDate===b[i].baseDate))return null
  const x=a.map(p=>p.r),y=b.map(p=>p.r)
  const m=mean(x),n=mean(y),den=stdev(x)*stdev(y)*(x.length-1)
  return den>1e-15?Math.min(1,Math.max(-1,x.reduce((v,r,i)=>v+(r-m)*(y[i]-n),0)/den)):null
}
export function etfRegimes(path,calendar,regimes){
  const byDate=new Map(path.map(r=>[r.date,r]))
  const results={}
  const ordinal=m=>Number(m.slice(0,4))*12+Number(m.slice(-2))
  let start=0
  for(let i=1;i<calendar.length;i++){
    const month=calendar[i-1].slice(0,7)
    if(month===calendar[i].slice(0,7))continue
    const prev=calendar[start-1]?.slice(0,7)
    const phase=regimes.find(r=>r.month===month)?.regime
    if(prev&&ordinal(month)===ordinal(prev)+1&&['Recovery','Expansion','Slowdown','Contraction'].includes(phase)){
      const rows=calendar.slice(start,i).map(d=>byDate.get(d))
      if(rows.length>=10&&rows.every((r,j)=>r?.baseDate===calendar[start+j-1]&&finite(r.r))){
        ;(results[phase]??=[]).push(cumulative(rows.map(x=>x.r)))
      }
    }
    start=i
  }
  return Object.fromEntries(Object.entries(results).map(([k,v])=>[k,{n:v.length,mean:mean(v)}]))
}
