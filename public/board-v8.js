import {definitionsV6 as defs,factorsV6,longRiskV6} from './screen-v6.js'
import {financialCredit} from './definitions-v5.js'
import {riskBundle} from './risk-snapshot.js'
import {summary} from './public-summary-v8.js'
import {adjacent,compound,difference,drawdown} from './comparison-v8.js'
import {indexFamily} from './index-v6.js'
import {etfCatalog,etfsFor} from './etf-v6.js'
import {safe,percent,signed,tone} from './terminal-chart.js'

const root=document.getElementById('researchBoard')
const factor=root.dataset.mode==='factor'
const tabs=factor?{price:'가격',finance:'재무',earnings:'어닝',multi:'복합',academic:'외부 학술'}:
  {styles:'시장 스타일',indices:'QP 독자 지수',external:'외부 스타일 지수',etfs:'스타일 ETF'}
const categories={price:['momentum','reversal','midTrend','longTrend','lowVol','highVol','lowBeta','highBeta','small','liquid'],
  finance:['value','growth','quality','profitability','investment','aggressive','strength'],
  multi:['composite','qualityValue','qualityMomentum','defensive']}
const styleIds=factorsV6.filter(id=>id!=='reversal')
const key='quantport.public.aggregate.8.1'
let tab=Object.keys(tabs)[0],w='vw',data=summary,state=factor?'공개 집계 보관본':'공개 자료 확인 중'
const finite=Number.isFinite
const dt=x=>typeof x==='string'&&/^20\d\d-\d\d-\d\d$/.test(x)&&!isNaN(Date.parse(x))
function valid(d){
  const values=(a,n)=>Array.isArray(a)&&a.length===n&&a.every(v=>v===null||finite(v))
  const counts=(a,n)=>values(a,n)&&a.every(x=>Number.isSafeInteger(x)&&x>=0)
  if(!d||!dt(d.date)||!dt(d.signal)||d.date<data.date||d.dates.length<1||
    d.dates.at(-1)!==d.date||d.dates.at(-2)!==d.signal||!d.dates.every((s,i)=>dt(s)&&(!i||s>d.dates[i-1]))||
    !values(d.kospi,d.dates.length)||d.rows.length!==factorsV6.length)return false
  return d.rows.every((r,i)=>r.id===factorsV6[i]&&counts([r.n,r.trade],2)&&counts(r.counts,5)&&counts(r.misses,5)&&
    values(r.ew,5)&&values(r.vw,5)&&r.history.length===d.dates.length-1&&r.history.every(h=>values(h.vw,2)&&values(h.ew,2)))&&
    d.indices.every(r=>indexFamily.some(x=>x.id===r.id)&&counts([r.n],1)&&values(r.ew,d.dates.length)&&values(r.vw,d.dates.length))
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
function info(id){
  const d=defs[id]
  return '<td><details><summary>'+safe(d.name)+(longRiskV6(id)?' *':'')+'</summary><div>'+safe(d.en)+'<br>'+safe(d.formula)+'<br>'+safe(d.window)+' · '+safe(d.direction)+'<br>'+safe(d.rule)+'<br>'+safe(d.source)+'</div></details></td>'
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
  const columns=factor?['팩터 · 산식','1D 롱숏','1W 롱숏','Q1 Long','Q2','Q3','Q4','Q5 매수','Short 기여','순방향','상승률','MDD','유효 / 적격','종목']:
    ['스타일 · 산식','1D 초과','1D 절대','1W 초과','1W 절대','구간 누적','MDD','Q1 종목 수','유효 / 적격','종목','ETF']
  return leader(rows)+table(columns,rows.map(r=>{
    const {q,counts,misses,id}=r
    const detail=q.map((v,i)=>cell(v,pct,'Q'+(i+1)+' · '+counts[i]+'종목 · 시세 검증 보류 '+misses[i]+'개')).join('')
    const stats=factor?cell(r.spread)+cell(r.week)+detail+cell(finite(q[4])?-q[4]:null)+cell(adjacent(q),x=>x+' / 4')+
      cell(r.nDays?r.path.filter(x=>x>0).length/r.nDays:null,x=>(x*100).toFixed(0)+'%',r.nDays+'일 중 양수 비율')+cell(drawdown(r.path)):
      cell(r.active,pp)+cell(r.day,pct,'시세 검증 보류 '+misses[0]+'개')+cell(r.weekActive,pp)+cell(r.week)+cell(compound(r.path))+cell(drawdown(r.path))+cell(counts[0],qty)
    return info(id)+stats+cell(r.n,v=>qty(v)+' / '+qty(r.trade))+'<td>'+link(target(id),factor?'양방향 ↗':'Q1 ↗')+'</td>'+
      (factor?'':'<td>'+(etfsFor(id).length?link('/etf.html?factor='+id,etfsFor(id).length+'개 ↗'):'<span class="r8na">N/A</span>')+'</td>')
  }))+dim((factor?'Q1~Q5는 매수 기준입니다. Short 기여는 −Q5, 롱숏은 매일 Q1 − Q5를 복리로 누적합니다. 총노출 200% · 매매·대차 비용 제외 · 실제 공매도 미검증. 순방향은 인접한 네 분위 중 상위군이 우세한 횟수입니다.':
    'Q1은 선호 상위 20%의 매수 바스켓입니다. 초과는 같은 기간 KOSPI 대비 누적 차이입니다. 단기 약세는 21거래일 하위군이며 반전은 약세 매수와 강세 매도를 결합합니다.'))+
    dim('관측 '+data.dates[0]+' ~ '+data.date+' · '+data.dates.length+'거래일 · 1W는 5거래일입니다. 전일 종가로 매일 재선정한 설명용 가격 성과입니다. 거래·가격을 확인하지 못한 종목이 하나라도 있으면 해당 분위와 연결 수익률을 N/A로 둡니다.'+(factor?' 상승률은 유효일 기준입니다.':'')+'')+
    dim('* '+safe(riskBundle.selectedOn)+' 기준 200종목 고정 표본을 포함한 사후 연구로 생존편향이 있습니다. 20일 기존 연구와 21일 신호는 분리합니다. '+link('/methodology.html#dictionary','산식 사전 ↗'))
}
function indices(){
  const n=data.dates.length
  const labels=['QP 연구 지수','1D','1W','1M','3M','6M','YTD','1Y','3Y','5Y','전체','KOSPI 대비','MDD','편입 수']
  const paths=data.indices.map(r=>{
    const p=r[w],q=x=>n>=x?compound(p.slice(-x)):null
    const base=data.dates.findLastIndex(d=>d.slice(0,4)!==data.date.slice(0,4))
    const title=indexFamily.find(f=>f.id===r.id).name
    return '<td>'+link('/indices.html?factor='+r.id+'&w='+w,title+' ↗')+'</td>'+[1,5,21,63,126].map(k=>cell(q(k))).join('')+
      cell(base>=0?q(n-base-1):null)+[252,756,1260].map(k=>cell(q(k))).join('')+cell(q(n))+cell(difference(q(n),compound(data.kospi)),pp)+cell(drawdown(p))+cell(r.n,qty)
  })
  return dim('QP 연구 지수 · 공통 성과일 '+data.dates[0]+' ~ '+data.date+' · '+n+'거래일. 신호일 다음 거래일 종가에 진입하고 달이 바뀌면 재선정합니다. 배당·비용 차감 전 가격 기준입니다.')+
    (paths.length?table(labels,paths):dim('완전한 지수 원장이 없습니다.'))+
    dim('연속 검증을 통과한 '+paths.length+'개 지수만 표시합니다. 관측 기간이 부족한 수익률과 연율 통계는 제공하지 않습니다. '+link('/indices.html','전체 지수 · 보류 사유 · 비중 상한 비교 ↗'))
}
function references(){
  if(tab==='academic')return '<h3>Kimchi Data Library</h3>'+dim('이현열 · KoreaFactors의 한국 보통주 총수익률 연구입니다. RMRF는 시장 초과수익률입니다. SMB·HML·RMW·CMA는 금융주 제외 후 6월에 재구성하며 MOM은 금융주 포함 월별로 재구성합니다.')+
    dim('일별·월별, 동일가중·시총가중 원자료가 구분됩니다. 공개 재배포 및 자동 수집 허가 미확인으로 QP 자체 수익률과 분리해 출처만 연결합니다.')+
    dim(source('https://www.koreafactors.com/methodology.html','산출 방법론')+'　'+source('https://www.koreafactors.com/downloads.html','공식 자료실'))
  if(tab==='external')return '<h3>외부 스타일 지수</h3>'+dim('FnIndex와 WiseIndex는 별도 계열입니다. 종목 구성, 배당 반영 여부와 이용 권한이 확인된 동일 기준 시계열만 비교합니다. 현재 공개 수익률은 제공하지 않습니다.')+
    dim(source('https://www.fnindex.co.kr/','FnIndex')+'　'+source('https://www.wiseindex.com/','WiseIndex'))
  if(tab==='earnings')return '<h3>실적 개선과 기대 변화</h3>'+dim('확정 실적에 기반한 성장과 영업수익성은 재무 탭에서 제공합니다. 동일한 추정 대상 분기의 1·3개월 전 전망과 공시 전 최종 전망을 공개 검증하지 못해 리비전·서프라이즈·어닝 모멘텀은 산출하지 않습니다.')+
    dim(link(target('growth'),'후행 성장 바스켓 ↗')+'　'+link(target('profitability'),'영업수익성 바스켓 ↗'))
  const funds=etfCatalog.filter(x=>x.strategies.length)
  return dim('운용사 공시 기준 · 전략이 유사한 ETF를 연결합니다. 실제 종목과 가중 방식은 QP 지수마다 다릅니다. 가격 성과는 ETF 화면의 검증된 시세 범위에서 확인하세요.')+
    table(['상품','스타일','기초지수','연 총보수','정보 기준','출처'],funds.map(p=>'<td>'+link('/etf.html?code='+p.code,p.name+' ↗')+'</td><td>'+safe(p.style)+'</td><td>'+safe(p.index)+'</td>'+cell(p.fee/100,x=>(x*100).toFixed(2)+'%')+'<td>'+safe(p.checked)+'</td><td>'+source(p.source,'운용사')+'</td>'))
}
function render(){
  const pricing=tab==='styles'||Object.hasOwn(categories,tab),performance=pricing||tab==='indices'
  const title=pricing?(factor?'Q1 − Q5　당일 롱숏 순위':'KOSPI 대비　당일 초과수익률'):tabs[tab]
  const group=(items,active,label,id)=>'<div class="r8tabs" role="group" aria-label="'+label+'">'+Object.entries(items).map(([k,v])=>'<button type="button" aria-pressed="'+(k===active)+'" data-r8'+id+'="'+k+'">'+v+'</button>').join('')+'</div>'
  root.innerHTML='<div class="r8top">'+group(tabs,tab,'비교 범위','tab')+(performance?group({vw:'시총가중',ew:'동일가중'},w,'가중 기준','weight'):'')+'</div>'+
    (performance?'<div class="r8meta"><h2>'+title+'</h2><span id="r8state" role="status">'+state+'　·　'+(pricing?'신호 '+data.signal+'　→　':'')+'종가 '+data.date+'</span></div>':'')+
    (pricing?markets():tab==='indices'?indices():references())+
    (performance?'<details class="r8source"><summary>QuantPort 자체 산출 · 한국주식데이터 · 금융위원회 · Open DART</summary>'+
      dim(source('https://aikstockdata.com/licenses/aiksd-public-1.2.txt','한국주식데이터 비영리 연구 조건')+'　'+financialCredit)+
      dim('보통주 후보 · 시총 1,000억 원 이상 · 거래대금 20일 평균 10억 원 이상 · 유효 거래일 95% 이상. 기존 재무 모형에는 금융·보험·부동산 및 미분류 업종을 포함하지 않습니다. '+(factor?link('/styles.html','공개 집계 재확인 ↗'):link('/factors.html','같은 신호로 롱숏 확인 ↗')))+'</details>':'')
}
root.addEventListener('click',e=>{
  const b=e.target.closest('[data-r8tab],[data-r8weight]')
  if(!b)return
  if(b.dataset.r8tab)tab=b.dataset.r8tab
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
    if(prices.stale||h.stale||!f?.rows?.length||f.stale||prices.days.at(-1).date<data.date)throw Error()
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
if(!factor)refresh()
