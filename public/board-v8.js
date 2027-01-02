import {definitionsV6 as defs,factorsV9,longRiskV6} from './screen-v6.js'
import {financialCredit} from './definitions-v5.js'
import {riskBundle} from './risk-snapshot.js'
import {archive9,comparisonWeights,adjacent,compound,difference,drawdown} from './comparison-v8.js'
import {indexFamily} from './index-v6.js'
import {etfCatalog,etfsFor} from './etf-v6.js'
import {safe,percent,signed,tone} from './terminal-chart.js'

const root=document.getElementById('researchBoard')
const factor=root.dataset.mode==='factor'
const tabs=factor?{price:'가격',value:'가치',growth:'성장',quality:'퀄리티',earnings:'어닝',multi:'복합',academic:'외부 학술'}:
  {styles:'QP 자체 스타일',master:'MasterDB 장기지수',etfs:'ETF',indices:'QP 독자 지수'}
const categories={price:['momentum','reversal','midTrend','longTrend','lowVol','highVol','lowBeta','highBeta','small','liquid'],
  value:['value','broad9','sector9','finance9'],growth:['growth','investment','aggressive'],quality:['quality','profitability','strength'],
  earnings:['sales9','op9','margin9','improve9','leverage9'],
  multi:['composite','qualityValue','qualityMomentum','defensive']}
const styleIds=factorsV9.filter(id=>id!=='reversal')
const key='quantport.public.aggregate.9.1'
let tab=!factor&&new URLSearchParams(location.search).get('tab')==='master'?'master':Object.keys(tabs)[0],w='cap10',data=archive9,state=factor?'공개 집계 보관본':'공개 자료 확인 중'
const finite=Number.isFinite
const dt=x=>typeof x==='string'&&/^20\d\d-\d\d-\d\d$/.test(x)&&!isNaN(Date.parse(x))
function valid(d){
  const values=(a,n)=>Array.isArray(a)&&a.length===n&&a.every(v=>v===null||finite(v))
  const all=(row,n)=>comparisonWeights.every(w=>values(row[w],n))
  const counts=(a,n)=>values(a,n)&&a.every(x=>Number.isSafeInteger(x)&&x>=0)
  if(!d||!dt(d.date)||!dt(d.signal)||d.date<data.date||d.dates.length<1||
    d.dates.at(-1)!==d.date||d.dates.at(-2)!==d.signal||!d.dates.every((s,i)=>dt(s)&&(!i||s>d.dates[i-1]))||
    !values(d.kospi,d.dates.length)||d.rows.length!==factorsV9.length)return false
  return d.rows.every((r,i)=>r.id===factorsV9[i]&&counts([r.n,r.trade],2)&&counts(r.counts,5)&&counts(r.misses,5)&&
    all(r,5)&&r.history.length===d.dates.length-1&&r.history.every(h=>all(h,2)))&&
    d.indices.every(r=>indexFamily.some(x=>x.id===r.id)&&counts([r.n],1)&&all(r,d.dates.length))
}
try{
  const cached=JSON.parse(sessionStorage.getItem(key))
  if(valid(cached)){data=cached;if(factor)state='스타일에서 확인한 공개 집계'}
}catch{}
const link=(url,label)=>'<a href="'+safe(url)+'">'+safe(label)+'</a>'
const source=(url,label)=>'<a target="_blank" rel="noreferrer noopener" href="'+safe(url)+'">'+safe(label)+' ↗</a>'
const dim=s=>'<p class="r8fine">'+s+'</p>'
const pp=v=>signed(v*100)+'%p'
const pct=v=>percent(v)
function cell(x,format=pct,tip=''){
  const heat=finite(x)&&(format===pct||format===pp)&&x!==0?' style="--intensity:'+Math.min(25,Math.round(Math.abs(x)*620))+'%;--r8color:var(--'+(x>0?'up':'down')+')"':''
  return '<td data-value="'+(finite(x)?x.toFixed(12):'')+'" title="'+safe(tip)+'"'+heat+' class="'+(heat?tone(x):'')+'">'+(finite(x)?format(x):'<span class="r8na">N/A</span>')+'</td>'
}
const table=(columns,rows)=>'<div class="r8scroll" tabindex="0" role="region" aria-label="'+tabs[tab]+' 비교표"><table data-sortable data-phase-grid id="r8'+tab+'"><thead><tr>'+
  columns.map(s=>'<th scope="col">'+safe(s)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(s=>'<tr>'+s+'</tr>').join('')+'</tbody></table></div>'
const qty=n=>n.toLocaleString('ko-KR')
const target=id=>'/stocks.html?market=ALL&sector=ALL&scope=market&size=ALL&type=common&minCap=100000000000&minValue=1000000000&minRatio=0.95&pool=public&weights=25,25,25,25&side=all&factor='+id+'&cut='+(factor?'base':'long20')+'&w='+w+'&date='+data.date
const basis={cap10:'시총 10% 상한',cap5:'시총 5% 상한',vw:'순수 시총',ew:'동일가중'}
const reason=(r,i)=>r.counts[i]<(w==='cap5'?20:w==='cap10'?10:1)?'상한 적용 불가 · '+r.counts[i]+'종목':r.misses[i]?'시세 확인 필요 · '+r.misses[i]+'종목':'시세 확인'
function trail(r){
  const path=r.path.map((v,i)=>{
    const title=data.dates[i]+'　'+(finite(v)?pct(v):'산출 보류')
    return '<i role="img" aria-label="'+safe(title)+'" title="'+safe(title)+'" style="--bar:'+(finite(v)?Math.min(100,10+Math.abs(v)*1650):8)+'%;--hue:var(--'+(!finite(v)||v===0?'muted':v>0?'up':'down')+')"></i>'
  }).join('')
  return '<td data-value="'+r.nDays+'"><span class="r9trail">'+path+'</span>'+r.nDays+' / '+data.dates.length+'</td>'
}
function info(id){
  const d=defs[id]
  return '<td><details><summary>'+safe(id==='value'?'가치 · 비금융':d.name)+(longRiskV6(id)?' *':'')+'</summary><div>'+safe(d.en)+'<br>'+safe(d.formula)+'<br>'+safe(d.window)+' · '+safe(d.direction)+'<br>'+safe(d.rule)+'<br>'+safe(d.source)+'<br>신호 '+data.signal+' · '+basis[w]+' · 유효 '+qty(data.rows.find(r=>r.id===id).n)+'종목</div></details></td>'
}
function universe(){
  const ids=factor?categories[tab]:styleIds
  return data.rows.filter(r=>ids.includes(r.id)).map(r=>{
    const q=r[w],spread=difference(q[0],q[4])
    const path=r.history.map(h=>factor?difference(...h[w]):h[w][0]).concat(factor?spread:q[0])
    const n=path.filter(finite).length,day=path.at(-1)
    const week=path.length>=5?compound(path.slice(-5)):null
    const bmWeek=data.kospi.length>=5?compound(data.kospi.slice(-5)):null
    return {...r,q,spread,path,nDays:n,day,week,active:difference(day,data.kospi.at(-1)),weekActive:difference(week,bmWeek),basis:factor?spread:difference(day,data.kospi.at(-1))}
  }).sort((a,b)=>(b.basis??-Infinity)-(a.basis??-Infinity))
}
function leader(rows){
  return '<div class="r8leaders">'+rows.filter(x=>finite(x.basis)).slice(0,3).map((r,i)=>
    '<a href="'+safe(target(r.id))+'"><span>0'+(i+1)+'　'+safe(defs[r.id].name)+(longRiskV6(r.id)?' *':'')+'</span><strong class="'+tone(r.basis)+'">'+(factor?pct:pp)(r.basis)+'</strong><small>'+
    (factor?'Q1 '+pct(r.q[0])+'　Q5 '+pct(r.q[4]):'Q1 '+pct(r.day)+'　KOSPI '+(finite(data.kospi.at(-1))?pct(data.kospi.at(-1)):'N/A'))+'</small></a>').join('')+'</div>'
}
function markets(){
  const rows=universe()
  const columns=factor?['팩터 · 산식','1D 롱숏','1W 롱숏','관측 일수','Q1 Long','Q2','Q3','Q4','Q5 매수','Short 기여','순방향','상승률','MDD','유효 / 적격','종목']:
    ['스타일 · 산식','1D 초과','1D 절대','1W 초과','1W 절대','관측 일수','구간 누적','MDD','Q1 종목 수','유효 / 적격','종목','ETF']
  const special={
    value:'시장 가치는 적격 금융·보험 및 지주까지 포함한 B/P·E/P 비교입니다. 업종 상대가치는 동종 10개사 이상에서 산출하며 금융·보험 및 지주 모형은 ROE를 반영합니다. 은행·보험별 회계 조정과 지주 NAV 할인율은 미반영입니다.',
    earnings:'Open DART 연결 확정치 · 최근 4분기 기준입니다. 성장률은 전년 동기 대비이며 이익률 개선은 공개 비율로 역산합니다. 추정치 변경이나 어닝 서프라이즈는 공시 전 동일 분기 전망을 확인할 때까지 보류합니다.'
  }[tab]
  return (special?dim(special):'')+leader(rows)+table(columns,rows.map(r=>{
    const {q,counts,misses,id}=r
    const detail=q.map((v,i)=>cell(v,pct,'Q'+(i+1)+' · '+counts[i]+'종목 · '+reason(r,i))).join('')
    const stats=factor?cell(r.spread)+cell(r.week)+trail(r)+detail+cell(finite(q[4])?-q[4]:null)+cell(adjacent(q),x=>x+' / 4')+
      cell(r.nDays?r.path.filter(x=>x>0).length/r.nDays:null,x=>(x*100).toFixed(0)+'%',r.nDays+'일 중 양수 비율')+cell(drawdown(r.path)):
      cell(r.active,pp)+cell(r.day,pct,reason(r,0))+cell(r.weekActive,pp)+cell(r.week)+trail(r)+cell(compound(r.path))+cell(drawdown(r.path))+cell(counts[0],qty)
    return info(id)+stats+cell(r.n,v=>qty(v)+' / '+qty(r.trade))+'<td>'+link(target(id),factor?'양방향 ↗':'Q1 ↗')+'</td>'+
      (factor?'':'<td>'+(etfsFor(id).length?link('/etf.html?factor='+id,etfsFor(id).length+'개 ↗'):'<span class="r8na">N/A</span>')+'</td>')
  }))+dim('막대는 왼쪽부터 일별 '+(factor?'롱숏':'Q1 절대')+' 수익률입니다. 회색은 보류 또는 보합이며 막대에 날짜와 수익률을 표시합니다. '+(w.startsWith('cap')?'방향·분위별 '+(w==='cap5'?20:10)+'종목 미만은 상한 적용이 불가능합니다.':'')+' IR 등 연율 통계는 252일 미만에서 보류합니다.')+dim((factor?'Q1~Q5는 매수 기준입니다. Short 기여는 −Q5, 롱숏은 매일 Q1 − Q5를 복리로 누적합니다. 총노출 200% · 매매·대차 비용 제외 · 실제 공매도 미검증. 순방향은 인접한 네 분위 중 상위군이 우세한 횟수입니다.':
    'Q1은 선호 상위 20%의 매수 바스켓입니다. 초과는 같은 기간 KOSPI 대비 누적 차이입니다. 단기 약세는 21거래일 하위군이며 반전은 약세 매수와 강세 매도를 결합합니다.'))+
    dim('관측 '+data.dates[0]+' ~ '+data.date+' · '+data.dates.length+'거래일 · 1W는 5거래일입니다. 전일 종가로 매일 재선정한 설명용 가격 성과입니다. 거래·가격을 확인하지 못한 종목이 하나라도 있으면 해당 분위와 연결 수익률을 N/A로 둡니다.'+(factor?' 상승률은 유효일 기준입니다.':'')+'')+
    dim('* '+safe(riskBundle.selectedOn)+' 기준 200종목 고정 표본을 포함한 사후 연구로 생존편향이 있습니다. 기존 변동성·베타 20일 모형은 Legacy Short-term Model로 분리합니다. '+link('/methodology.html#dictionary','산식 사전 ↗'))
}
function indices(){
  const n=data.dates.length
  const periods=[['1D',1],['1W',5],['1M',21],['3M',63],['6M',126],['1Y',252],['3Y',756],['5Y',1260]].filter(([,k])=>n>=k)
  const labels=['QP 연구 지수','편입 가중',...periods.map(([p])=>p),'전체','KOSPI 대비','MDD','편입 수']
  const paths=data.indices.map(r=>{
    const idx=indexFamily.find(f=>f.id===r.id)
    const mode=idx.factor==='all'?'vw':w
    const p=r[mode],q=x=>compound(p.slice(-x))
    return '<td>'+link('/indices.html?factor='+r.id+'&w='+mode+'&date='+data.date,idx.name+' ↗')+'</td><td>'+basis[mode]+'</td>'+periods.map(([,k])=>cell(q(k))).join('')+
      cell(q(n))+cell(difference(q(n),compound(data.kospi)),pp)+cell(drawdown(p))+cell(r.n,qty)
  })
  return dim('QP 연구 지수 · 공통 성과일 '+data.dates[0]+' ~ '+data.date+' · '+n+'거래일. 신호일 다음 거래일 종가에 진입하고 달이 바뀌면 재선정합니다. 배당·비용 차감 전 가격 기준입니다.')+
    (paths.length?table(labels,paths):dim('완전한 지수 원장이 없습니다.'))+
    dim('시장·규모 지수는 순수 시총을 유지합니다. 순수 시총 원장이 완결된 '+paths.length+'개 지수 중 선택 상한을 충족하지 못한 지수는 N/A입니다. 관측 기간이 부족한 수익률과 연율 통계는 제공하지 않습니다. '+link('/indices.html','전체 지수 · 보류 사유 · 비중 상한 비교 ↗'))
}
// This is a directory, never a copy of the private feed. Only a user-initiated
// document navigation can reach the Mac. There is no loopback fetch or token handoff.
let sessionState='unknown',checkId=0,expiry
const onMac=()=>location.hostname==='127.0.0.1'
function longStyles(){
  const local=onMac()
  const signedIn=sessionState==='active'
  const status=local?'맥북 통합 화면':signedIn?'웹 관리자 로그인 완료':sessionState==='guest'?'공개 화면':
    sessionState==='offline'?'웹 인증 연결 지연':'웹 인증 확인 중'
  const go=local?'/admin#master':'http://127.0.0.1:3718/open-styles'
  return '<section class="longStyles" aria-label="MasterDB 장기지수">'+
    '<div class="longHead"><div><small>STYLE INDICES　 /　 '+status+'</small><h2>KRX · WiseIndex 장기 스타일지수</h2></div>'+
    '<a class="longOpen" rel="noreferrer noopener" href="'+go+'">'+(signedIn?'맥북에서 장기지수 열기 →':'맥북 관리자 화면에서 열기 →')+'</a></div>'+
    '<div class="longSources"><div><b>WiseIndex</b><span>WMI500 순수가치 · WMI500 순수성장</span><span>WISE 로우볼 · WISE 스마트베타 Quality</span></div>'+
    '<div><b>KRX</b><span>KOSPI200 고배당</span><span>KOSPI · KOSDAQ 대형주, 중형주, 소형주</span></div></div>'+
    '<p>맥북에서 <strong>QuantPort.command</strong>를 실행해 두세요. 이 브라우저를 처음 연결하거나 세션이 만료되면 맥북 승인이 필요합니다. 장기 수익률과 차트, 한국 국면별 성과, 백테스트는 승인된 맥북에서 열립니다.</p>'+
    '<div class="longFoot">'+source('https://www.wiseindex.com/','WiseIndex')+source('https://www.fnindex.co.kr/','FnIndex 별도 자료실')+
    '<span>FnIndex는 별도 원천이며 이 지수 목록에 포함되지 않습니다.</span></div></section>'
}
function dropSession(){
  ++checkId
  clearTimeout(expiry)
  sessionState='unknown'
  if(tab==='master')render()
}
async function checkAdmin(){
  if(factor||onMac()||tab!=='master')return
  const id=++checkId,started=Date.now()
  clearTimeout(expiry)
  try{
    const r=await fetch('/api/market?view=session',{credentials:'same-origin',cache:'no-store',
      signal:AbortSignal.timeout(23000),redirect:'error'})
    const result=await r.json()
    if(id!==checkId)return
    const ttl=result.sessionTTL-(Date.now()-started)
    if(r.ok&&result.authenticated===true&&Number.isSafeInteger(ttl)&&ttl>0){
      sessionState='active'
      expiry=setTimeout(()=>{dropSession();checkAdmin()},ttl)
    }else sessionState=r.status===401?'guest':'offline'
  }catch{if(id!==checkId)return;sessionState='offline'}
  if(tab==='master')render()
}
if(!factor){
  window.addEventListener('pagehide',dropSession)
  window.addEventListener('pageshow',e=>{if(e.persisted)checkAdmin()})
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkAdmin()})
  if(typeof BroadcastChannel==='function'){
    const signout=new BroadcastChannel('port.signout')
    signout.onmessage=e=>{if(e.data==='logout'){dropSession();sessionState='guest';if(tab==='master')render()}}
  }
}
function references(){
  if(tab==='academic')return '<h3>Kimchi Data Library <span class="r9pending">LICENSE_PENDING</span></h3>'+dim('이현열 · KoreaFactors의 한국 보통주 총수익률 연구입니다. RMRF는 시장 초과수익률입니다. SMB·HML·RMW·CMA는 금융주 제외 후 6월에 재구성하며 MOM은 금융주 포함 월별로 재구성합니다.')+
    dim('일별·월별, 동일가중·시총가중 원자료가 구분됩니다. 공개 재배포 및 자동 수집 허가 미확인으로 QP 자체 수익률과 분리해 출처만 연결합니다.')+
    dim(source('https://www.koreafactors.com/methodology.html','산출 방법론')+'　'+source('https://www.koreafactors.com/downloads.html','공식 자료실'))
  if(tab==='master')return longStyles()
  const funds=etfCatalog.filter(x=>x.strategies.length)
  return dim('운용사 공시 기준 · 전략이 유사한 ETF를 연결합니다. 실제 종목과 가중 방식은 QP 지수마다 다릅니다. 가격 성과는 ETF 화면의 검증된 시세 범위에서 확인하세요.')+
    table(['상품','스타일','기초지수','연 총보수','정보 기준','출처'],funds.map(p=>'<td>'+link('/etf.html?code='+p.code,p.name+' ↗')+'</td><td>'+safe(p.style)+'</td><td>'+safe(p.index)+'</td>'+cell(p.fee/100,x=>(x*100).toFixed(2)+'%')+'<td>'+safe(p.checked)+'</td><td>'+source(p.source,'운용사')+'</td>'))
}
function render(){
  const pricing=tab==='styles'||Object.hasOwn(categories,tab),performance=pricing||tab==='indices'
  const title=pricing?(factor?'Q1 − Q5　당일 롱숏 순위':'KOSPI 대비　당일 초과수익률'):tabs[tab]
  const group=(items,active,label,id)=>'<div class="r8tabs" role="group" aria-label="'+label+'">'+Object.entries(items).map(([k,v])=>'<button type="button" aria-pressed="'+(k===active)+'" data-r8'+id+'="'+k+'">'+v+'</button>').join('')+'</div>'
  root.innerHTML='<div class="r8top">'+group(tabs,tab,'비교 범위','tab')+(performance?group(basis,w,'가중 기준','weight'):'')+'</div>'+
    (performance?'<div class="r8meta"><h2>'+title+'</h2><span id="r8state" role="status">'+state+'　·　'+(pricing?'신호 '+data.signal+'　→　':'')+'종가 '+data.date+'</span></div>':'')+
    (performance?'<div class="r9rail"><span>QuantPort 자체 산출</span><span>'+data.dates[0]+' ~ '+data.date+' · '+data.dates.length+'거래일</span><span>한국주식데이터 · 금융위원회 · Open DART</span><span>'+(tab==='indices'?'스타일 지수 · ':'')+basis[w]+'</span></div>':'')+
    (pricing?markets():tab==='indices'?indices():references())+
    (performance?'<details class="r8source"><summary>QuantPort 자체 산출 · 한국주식데이터 · 금융위원회 · Open DART</summary>'+
      dim(source('https://aikstockdata.com/licenses/aiksd-public-1.2.txt','한국주식데이터 비영리 연구 조건')+'　'+financialCredit)+
      dim('보통주 후보 · 시총 1,000억 원 이상 · 거래대금 20일 평균 10억 원 이상 · 유효 거래일 95% 이상. 기존 재무 모형에는 금융·보험·부동산 및 미분류 업종을 포함하지 않습니다. '+(factor?link('/styles.html','공개 집계 재확인 ↗'):link('/factors.html','같은 신호로 롱숏 확인 ↗')))+'</details>':'')
}
root.addEventListener('click',e=>{
  const b=e.target.closest('[data-r8tab],[data-r8weight]')
  if(!b)return
  if(b.dataset.r8tab){
    tab=b.dataset.r8tab
    if(!factor){
      const url=new URL(location.href)
      if(tab==='master')url.searchParams.set('tab','master')
      else url.searchParams.delete('tab')
      history.replaceState(history.state,'',url)
      dropSession()
      checkAdmin()
    }
  }
  else w=b.dataset.r8weight
  render()
  root.querySelector(b.dataset.r8tab?'[data-r8tab="'+tab+'"]':'[data-r8weight="'+w+'"]').focus({preventScroll:true})
})
const visibility=()=>{root.hidden=!factor&&!!location.hash&&location.hash!=='#public'}
visibility()
window.addEventListener('hashchange',visibility)
render()
async function refresh(){
  try{
    const {loadPrices,loadHistory}=await import('./price-cache.js')
    const [prices,h,f]=await Promise.all([loadPrices(),loadHistory(),
      fetch('/api/history?financials=1',{credentials:'omit',signal:AbortSignal.timeout(35000)}).then(r=>r.ok?r.json():null)])
    if(prices.stale||h.stale||!f?.rows?.length||f.stale||!dt(f.asOf)||f.asOf<prices.days.at(-1).date||prices.days.at(-1).date<data.date)throw Error()
    const worker=new Worker(new URL('./comparison-v8.js',import.meta.url),{type:'module'})
    let fresh
    try{
      fresh=await new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error()),60000)
        worker.onmessage=e=>{clearTimeout(timer);resolve(e.data)}
        worker.onerror=()=>{clearTimeout(timer);reject(Error())}
        worker.postMessage({days:prices.days,sectors:h.sectorReleases,risk:h.risk,filings:f.rows})
      })
    }finally{worker.terminate()}
    if(!valid(fresh)||fresh.date!==prices.days.at(-1).date)throw Error()
    const changed=JSON.stringify(data)!==JSON.stringify(fresh)
    data=fresh
    state='공개 원천 재계산'
    try{sessionStorage.setItem(key,JSON.stringify(data))}catch{}
    if(changed)return render()
  }catch{state='재확인 지연 · 보관본'}
  const badge=root.querySelector('#r8state')
  if(badge)badge.textContent=state+'　·　'+(tab==='indices'?'':'신호 '+data.signal+'　→　')+'종가 '+data.date
}
if(!factor){checkAdmin();refresh()}
