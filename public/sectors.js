import {loadHistory,loadPrices} from './price-cache.js'
import {buildTape} from './stock-engine.js'
import {weighting} from './basket-v8.js'
import {screenV6,factorsV9 as screenFactors,definitionsV6 as definitions,singleV6} from './screen-v6.js'
import {valuationBySector} from './analysis-v6.js'
import {financialMap} from './fundamental-v5.js'
import {etfsFor} from './etf-v6.js'
import {sectorMap,sectorReport,industry} from './sector-engine.js'
import {readRoute,saveRoute,routeLink} from './route-v5.js'
import {safe,percent,signed,tone} from './terminal-chart.js'


const root=document.querySelector('#sectors'),status=document.querySelector('#progress')
const finite=Number.isFinite,percentile=v=>finite(v)?(100*v).toFixed(1)+'%':'N/A'
const pretty=x=>x.toLocaleString('ko-KR')
const num=(x,fmt=percent)=>'<span class="'+tone(x)+'">'+(finite(x)?fmt(x):'N/A')+'</span>'
const td=(x,fmt=percent)=>'<td data-value="'+(finite(x)?x:'')+'">'+num(x,fmt)+'</td>'
const bp=x=>signed(x*10000,2)+'bp'
const cap=x=>x>=1e12?(x/1e12).toFixed(2)+'조':pretty(Math.round(x/1e8))+'억'
const label=key=>definitions[key]?.name??key
const active=(row,key)=>row['excess'+key[0].toUpperCase()+key.slice(1)]
const choices=(k,name,items,current)=>'<label>'+name+'<select data-pick="'+k+'">'+items.map(([id,v])=>'<option value="'+safe(id)+'" '+(current===id?'selected':'')+'>'+safe(v)+'</option>').join('')+'</select></label>'
const card=(title,note,content,id='')=>'<section class="termCard" '+(id?'id="'+id+'"':'')+'><div class="termHead"><h2>'+title+'</h2><small>'+note+'</small></div>'+content+'</section>'
const table=(id,cols,body)=>'<div class="scroll reportGrid"><table id="'+id+'" data-sortable><thead><tr>'+cols.map(v=>'<th scope="col">'+safe(v)+'</th>').join('')+'</tr></thead><tbody>'+body+'</tbody></table></div>'
const select=(s)=>'<button class="secLink" data-sector="'+safe(s)+'">'+safe(s)+'</button>'
const periods={'1D':'day','1W':'week','1M':'month','3M':'quarter','6M':'half',YTD:'ytd','1Y':'year'}
const state={market:'ALL',w:'vw',factor:'momentum',cut:'base',period:'1M',...readRoute()}
state.sectorW??=['ew','vw'].includes(state.w)?state.w:'vw'
let tape,financials=[],report,stale=false,plotOrder=null,chartByTable=false,financeDelay=false

function bars(rows){
  const key=periods[state.period]
  const data=rows.filter(r=>finite(active(r,key)))
  const max=Math.max(...data.map(r=>Math.abs(active(r,key))),.0001)
  if(!data.length)return '<p>선택 기간의 연속 관측이 부족합니다. 짧은 기간을 선택하세요.</p>'
  return data.map(r=>{
    const value=active(r,key)
    return '<button data-sector="'+safe(r.sector)+'" class="secBar '+tone(value)+'"><span>'+safe(r.sector)+'</span><i><b style="'+(value>=0?'left':'right')+':50%;width:'+Math.abs(50*value/max)+'%"></b></i><strong>'+signed(value*100)+'%p</strong></button>'
  }).join('')
}
function scatter(rows,risk=false){
  const x=r=>risk?r.vol:r.excessMonth,y=r=>risk?r.month:r.excessWeek
  const usable=rows.filter(r=>finite(x(r))&&finite(y(r)))
  if(!usable.length)return '<p>1개월 연속 관측이 필요한 분석입니다.</p>'
  const w=490,h=269
  const scale=(f,pixels,offset,sign)=>{
    const lo=Math.min(0,...usable.map(f)),hi=Math.max(0,...usable.map(f))
    return v=>offset+sign*(v-lo)/(hi-lo||1)*pixels
  }
  const X=scale(x,384,56,1),Y=scale(y,194,222,-1),ticks=[0,.25,.5,.75,1]
  const marks=(f,axis)=>{
    const lo=Math.min(0,...usable.map(f)),hi=Math.max(0,...usable.map(f))
    return ticks.map(t=>{const v=lo+(hi-lo)*t
      return (axis==='x'?'<path d="M'+X(v)+' 21V231"/><text x="'+X(v)+'" y="249" text-anchor="middle">':'<path d="M47 '+Y(v)+'H452"/><text x="43" y="'+(Y(v)+4)+'" text-anchor="end">')+(v*100).toFixed(1)+'</text>'}).join('')
  }
  const marked=usable.slice().sort((a,b)=>y(b)-y(a))
  return '<svg class="secPlot" role="img" aria-label="'+(risk?'21일 변동성과 수익률':'1개월과 1주 코스피 대비 초과수익률')+'" viewBox="0 0 '+w+' '+h+'">'+marks(x,'x')+marks(y,'y')+'<path class="axis" d="M47 '+Y(0)+' H452M'+X(0)+' 21V231"/>'+
  marked.map((r,i)=>{
    const a=X(x(r)),b=Y(y(r)),name=r.sector
    return '<g tabindex="0" data-sector="'+safe(name)+'" role="button"><title>'+safe(name)+' · '+percent(x(r))+' / '+percent(y(r))+'</title><circle cx="'+a+'" cy="'+b+'" r="'+(state.sector===name?8:5)+'" fill="var(--'+(y(r)>=0?'up':'down')+')" opacity=".85"/>'+
      ((i===0||i===marked.length-1||state.sector===name)?'<text x="'+a+'" y="'+(b-10)+'" text-anchor="'+(a>365?'end':a<120?'start':'middle')+'">'+safe(name)+'</text>':'')+'</g>'}).join('')+'</svg>'
}
function treemap(rows){
  const leaves=[]
  function split(a,x,y,w,h){
    if(!a.length)return
    if(a.length===1){leaves.push({...a[0],x,y,w,h});return}
    const total=a.reduce((s,r)=>s+r.cap,0)
    let k=1,sum=a[0].cap
    while(k<a.length-1&&sum<total/2)sum+=a[k++].cap
    const p=sum/total
    if(w>=h){split(a.slice(0,k),x,y,w*p,h);split(a.slice(k),x+w*p,y,w*(1-p),h)}
    else{split(a.slice(0,k),x,y,w,h*p);split(a.slice(k),x,y+h*p,w,h*(1-p))}
  }
  split(rows.slice().sort((a,b)=>b.cap-a.cap),0,0,100,65)
  const max=Math.max(...rows.map(r=>Math.abs(r.impact??0)),1e-9)
  return '<div class="secMap">'+leaves.map(r=>{
    const label=safe(r.sector)+' · '+cap(r.cap)+' · '+(finite(r.impact)?bp(r.impact):'N/A')
    return '<button aria-label="'+label+'" title="'+label+'" data-sector="'+safe(r.sector)+'" style="left:'+r.x+'%;top:'+r.y/65*100+'%;width:'+r.w+'%;height:'+r.h/65*100+'%;--mix:'+(9+41*Math.sqrt(Math.abs(r.impact??0)/max))+'%;--tint:var(--'+(finite(r.impact)?r.impact>0?'up':'down':'muted')+')">'+(r.w>12&&r.h>5?safe(r.sector):'')+(r.w>17&&r.h>10&&finite(r.impact)?'<b>'+bp(r.impact)+'</b>':'')+'</button>'
  }).join('')+'</div>'
}
function rank(rows){
  return table('secRank',['순위','섹터','종목 수','1D','1W','1M','1M 초과','순위 변화','1D 초과','1W 초과','1D EW','1D VW','기여도','상승 비율','거래대금 증감','시총','기준가 차이','무거래'],rows.map((r,k)=>
    '<tr data-id="'+safe(r.sector)+'"><td>'+(r.rank??'미산출')+'</td><td>'+select(r.sector)+'</td><td>'+r.n+'</td>'+td(r.day)+td(r.week)+td(r.month)+td(r.excessMonth,x=>signed(x*100)+'%p')+td(r.shift,x=>signed(x,0))+td(r.excessDay,x=>signed(x*100)+'%p')+td(r.excessWeek,x=>signed(x*100)+'%p')+td(r.ew)+td(r.vw)+td(r.impact,bp)+td(r.breadth,percentile)+td(r.valueChange)+'<td data-value="'+r.cap+'">'+cap(r.cap)+'</td><td>'+r.resets+'</td><td>'+r.inactive+'</td></tr>').join(''))
}
function heat(r){
  const fields=[state.factor,...r.factors.filter(x=>x!==state.factor)]
  return table('secHeat',['섹터',...fields.map(label)],r.rows.slice().sort((a,b)=>(b.exposure[state.factor]?.z??-Infinity)-(a.exposure[state.factor]?.z??-Infinity)).map(row=>
    '<tr><td>'+select(row.sector)+'</td>'+fields.map(k=>{
      const {z,n,capShare}=row.exposure[k]??{z:null,n:0,capShare:null}
      return '<td data-value="'+(z??'')+'" style="background:color-mix(in srgb,var(--'+(z>=0?'up':'down')+') '+Math.min(Math.abs(z??0)*33,55)+'%,var(--card))"><button data-factor="'+k+'" data-sector="'+safe(row.sector)+'">'+(finite(z)?signed(z):'N/A')+'<small>'+n+'개 · '+percentile(capShare)+'</small></button></td>'
    }).join('')+'</tr>').join(''))
}
function selection(){
  const sec=state.sector
  const d=screenV6(tape,{...state,scope:'sector',i:state.i,sectors:report.sectors,financials})
  const url=routeLink('/stocks.html#v5-stock',{...state,scope:'sector',sector:sec,side:'all'})
  const products=etfsFor(state.factor,sec)
  const fundLink='<a class="secGo" href="'+safe(routeLink('/etf.html',{factor:state.factor,sector:sec}))+'">ETF 비교 · '+(products.length?products.map(x=>safe(x.name)).join(' / '):'직접 매핑 없음')+' ↗</a>'
  const link='<a class="secGo" href="'+safe(url)+'">종목에서 조건 이어보기 →</a>'
  function leg(s){
    if(s.constraint)return '<p>'+safe(s.constraint)+'</p>'
    if(!s.rows.length)return '<p>유효 종목이 부족합니다. 상하위 20%는 최소 10종목, 양방향 Top 10은 20종목이 필요합니다.</p>'
    return table('sec'+s.side,['순위','종목','업종코드','점수','비중','1D','기여도'],s.rows.slice(0,10).map((r,k)=>'<tr><td>'+(k+1)+'</td><td>'+safe(r.name)+'</td><td>'+safe(industry(r.code,d.signal,r.market))+'</td>'+td(r.score,x=>signed(x))+'<td>'+percentile(r.weight)+'</td>'+td(r.r)+td(r.impact,bp)+'</tr>').join(''))
  }
  const short=!singleV6(state.cut)
  return '<div class="secHeading"><h2>'+safe(sec)+' · '+safe(label(state.factor))+'</h2>'+link+'</div>'+fundLink+'<p>섹터 내부 적격 '+d.eligible+'종목 · '+(/10$/.test(state.cut)?'10개만 편입해 재가중':'전체 바스켓 비중으로 대표 10개 표시')+' · 직전 종가 기준 신호 · 연구용 매도군의 기여도는 부호 반전</p><div class="'+(short?'secCols':'')+'">'+[d.long,...(short?[d.short]:[])].map(s=>card((s.side==='long'?'매수':'매도')+' · '+s.rows.length+'종목','1D 기여 '+num(s.impact,bp),leg(s))).join('')+'</div>'
}

function render(){
  const dates=tape.slice(1).map(d=>[d.date,d.date]).reverse()
  if(!state.date)state.date=tape.at(-1)?.date
  state.i=tape.findIndex(d=>d.date===state.date)
  if(state.i<1){
    status.textContent='기준일 확인 필요'
    root.innerHTML=card('섹터 비교 보류','직전 신호일과 선택한 성과일이 모두 필요합니다.',
      '<p>'+safe(state.date||'선택일')+' 기준 자료가 없습니다. 다른 거래일을 선택하세요.</p>'+
      choices('date','성과 기준일',[[state.date,'거래일 선택'],...dates],state.date))
    return
  }
  if(!screenFactors.includes(state.factor))state.factor='momentum'
  report=sectorReport(tape,{...state,w:state.sectorW,financials,screen:screenV6,factorList:screenFactors,
    fields:['value','growth','quality','momentum','lowVol','small','profitability','investment','lowBeta','liquid']})
  const r=report
  if(state.factor==='sector9')for(const row of r.rows){const e=row.exposure.sector9;if(e)e.z=null}
  const available=Object.entries(periods).filter(([p,key])=>r.rows.some(row=>finite(row[key])))
  const periodMissing=!available.some(([p])=>p===state.period)
  const key=periods[state.period]
  const screens=r.rows.filter(row=>finite(row.exposure[state.factor]?.z)).sort((a,b)=>b.exposure[state.factor].z-a.exposure[state.factor].z)
  if(!state.sector||state.sector==='ALL')state.sector=screens.find(row=>row.exposure[state.factor].n>=(state.cut==='top10'?20:10))?.sector??screens[0]?.sector??r.rows[0]?.sector??'ALL'
  const options=r.rows.map(row=>[row.sector,row.sector])
  const sectorMissing=!r.rows.some(row=>row.sector===state.sector)
  if(sectorMissing)options.unshift([state.sector,'업종 선택'])
  const controls='<div class="secFilters">'+choices('date','성과 기준일',dates,state.date)+choices('market','시장',[['ALL','전체'],['KOSPI','KOSPI'],['KOSDAQ','KOSDAQ']],state.market)+choices('sectorW','업종 수익·노출',[['vw','시가총액가중'],['ew','동일가중']],state.sectorW)+choices('w','업종 내 종목 비중',Object.entries(weighting),state.w)+choices('factor','스타일',screenFactors.map(k=>[k,label(k)]),state.factor)+choices('sector','섹터',options,state.sector)+choices('cut','섹터 내 선정',[['base','상하위 20%'],['quintiles','5분위 양단'],['top10','Top · Bottom 10'],['long20','상위 20%'],['long10','Top 10'],['all','전체 적격군'],['top20','상위 20개'],['top30','상위 30개'],['top50','상위 50개'],['bottom10','하위 10개'],['bottom20','하위 20개']],state.cut)+'</div>'
  const currentKst=new Date(Date.now()+9*3600000).toISOString().slice(0,10)
  const age=(Date.parse(currentKst)-Date.parse(tape.at(-1).date))/86400000
  status.textContent=r.date+' · 신호 '+r.signal+(age>1?' · 최신 시세 '+age+'일 경과':'')+(stale?' · 이전 저장본':'')+(financeDelay?' · 공시 정정 대조 지연':'')
  const note='<p>업종 수익률·노출은 '+weighting[state.sectorW]+', 업종 내 종목 바스켓은 '+weighting[state.w]+' 기준입니다.</p><p>업종 공표본 '+(r.release??'미확인')+' · 전일 거래 종목 '+pretty(r.total)+'개 중 '+pretty(r.mapped)+'개 분류 · 시총 '+percentile(r.capShare)+' · 미분류 '+(r.total-r.mapped)+'개 · 기여도 산출 '+r.rows.filter(s=>finite(s.impact)).length+'/'+r.rows.length+'개 섹터</p>'
  if(!r.rows.length){root.innerHTML=controls+note+'<p>기준일 이전 45일 안에 검증된 업종 분류가 없습니다. 이전 기준일을 선택하세요.</p>';return}
  if(sectorMissing){
    root.innerHTML=controls+note+card('섹터 비교 보류',safe(state.date),
      '<p>'+safe(state.sector)+' 업종의 해당일 분류를 확인할 수 없습니다. 섹터나 시장을 다시 선택하세요.</p>')
    return
  }
  const ranked=r.rows.filter(row=>finite(active(row,key))).sort((a,b)=>active(b,key)-active(a,key))
  const lead=ranked[0],top=screens[0],flow=r.rows.filter(row=>finite(row.impact)).sort((a,b)=>b.impact-a.impact)[0]
  function stat(tag,r,value){return '<div><span>'+tag+'</span>'+(r?select(r.sector)+'<strong>'+value+'</strong>':'<strong>표본 부족</strong>')+'</div>'}
  const head='<div class="secSummary">'+stat(state.period+' 초과수익 1위',lead,lead&&num(active(lead,key),v=>signed(v*100)+'%p'))+stat(label(state.factor)+' 노출 1위',top,top&&num(top.exposure[state.factor].z,x=>signed(x)+'σ'))+stat('당일 시장 기여 1위',flow,flow&&num(flow.impact,bp))+'</div>'
  const sync='<label class="secSync"><input type="checkbox" id="syncBars" '+(chartByTable?'checked':'')+'> 순위표 정렬 연동</label>'
  const chart=card('코스피 대비 초과수익',choices('period','수익률 기간',[...(periodMissing?[[state.period,state.period+' · 자료 부족']]:[]),...available.map(([p])=>[p,p])],state.period),sync+'<div id="secBars">'+bars(ranked)+'</div>')
  const prior=tape[state.i-1]
  const ratios=valuationBySector(prior.stocks,r.sectors,financialMap(financeDelay?null:financials,r.signal,prior.stocks,r.sectors),state.market,state.sectorW)
  const mult=x=>x.toFixed(2)+'배'
  const fundamentals=card('섹터 규모와 재무 지표','신호일 시총 · 당일 거래대금 · 연결 실적',
    table('secValue',['섹터','시가총액','거래대금','PBR','PER','가치 표본','ROE','ROE 표본'],r.rows.map(row=>{
      const v=ratios.get(row.sector)
      return '<tr><td>'+select(row.sector)+'</td>'+td(row.cap,cap)+td(row.tradingValue,cap)+td(v?.pbr,mult)+td(v?.per,mult)+'<td>'+(v?.n||0)+'</td>'+td(v?.roe)+'<td>'+(v?.nRoe||0)+'</td></tr>'
    }).join(''))+'<p>직전 거래일 매매 종목 중 연결 실적 확인분. PBR과 PER은 양수 B/P와 E/P를 선택 방식으로 가중한 뒤 역수를 취합니다. ROE는 유효 기업의 가중평균입니다. 각 3개사 미만, 금융·부동산 및 공시 정정 확인 지연 시 보류합니다. 후행 배당·수급은 미확보입니다.</p>')
  const grid=card('섹터 순위','기본 1M · 변화는 5거래일 전 1M 순위 대비',rank(r.rows)+'<p>직전 거래일에 거래대금이 양수인 시장 전체를 집계합니다. 금융위원회 공시 등락률을 사용하며 기준가 차이와 무거래 건수를 표시합니다. 무거래 종목의 공시 등락률은 체결 수익률로 사용할 수 없습니다. 종목 누락 또는 비정상 등락은 해당 섹터 산출을 보류합니다.</p><p>미분류의 당일 기여 '+num(r.unmapped?.impact,bp)+' · 기여도 기준은 선택한 방식으로 가중한 자체 시장 바스켓입니다. 3M 이상과 국면별 월간 히트맵은 연속 월말 표본 확보 후 제공합니다.</p>')
  const detail=card('스타일 노출','시장 전체 표준점수 · 셀을 눌러 종목 조회',heat(r)+'<p>셀 하단은 유효 종목 수와 섹터 시총 대비 비중입니다. 시장 전체 선호 점수의 가중평균입니다. 업종 상대가치는 업종 내부 표준화 신호라 노출 비교를 보류하고 종목 선별에만 씁니다. 유효 표본 3종목 미만은 산출하지 않습니다. 스크리너의 적격 조건은 노출과 종목 선별에만 사용합니다. 252일 위험지표는 고정 200종목 연구 표본이며 배당 자료는 검증 대기 중입니다.</p><details><summary>'+safe(label(state.factor))+' 산식 확인</summary><p>'+safe([definitions[state.factor]?.formula,definitions[state.factor]?.window,definitions[state.factor]?.direction,definitions[state.factor]?.rule].join(' · '))+' · <a href="/methodology.html">전체 방법론</a></p></details>')
  const charts='<div class="secCols">'+chart+'<div class="secStack">'+card('섹터 순환','코스피 대비 초과 · 가로 1M, 세로 1W (%p)',scatter(r.rows))+card('변동성과 수익','가로 21일 연환산 위험, 세로 1M 수익 (%)',scatter(r.rows,true))+'</div></div>'
  root.innerHTML=controls+note+head+'<div class="secCols">'+card('시장 기여도','전일 시총 면적 · 당일 기여도 색상',treemap(r.rows))+
    card('상승 종목 비율','당일 관측 종목 기준 · 거래대금 전일 대비',table('secBreadth',['섹터','관측 종목 수','상승 비율','거래대금 증감'],r.rows.slice().sort((a,b)=>b.breadth-a.breadth).map(x=>'<tr><td>'+select(x.sector)+'</td><td>'+x.matched+'</td>'+td(x.breadth,percentile)+td(x.valueChange)+'</tr>').join('')))+
    '</div>'+detail+'<div id="sectorPicks">'+selection()+'</div>'+grid+fundamentals+charts
}
root.addEventListener('change',e=>{
  if(e.target.id==='syncBars'){
    chartByTable=e.target.checked
    const rows=[...document.querySelectorAll('#secRank tbody tr')].map(tr=>report.rows.find(v=>v.sector===tr.dataset.id))
    const key=periods[state.period]
    document.querySelector('#secBars').innerHTML=bars(chartByTable?rows:rows.sort((a,b)=>active(b,key)-active(a,key)))
    return
  }
  const key=e.target.dataset.pick
  if(!key)return
  if(key==='sectorW'&&state.w===state.sectorW)state.w=e.target.value
  state[key]=e.target.value
  if(key==='factor')state.sector='ALL'
  if(key==='sector')state.scope='sector'
  saveRoute(state);render()
})
root.addEventListener('qp-sorted',e=>{
  if(e.target.id==='secRank'&&chartByTable){
    plotOrder=e.detail.keys.map(key=>report.rows.find(row=>row.sector===key)).filter(Boolean)
    document.querySelector('#secBars').innerHTML=bars(plotOrder)
  }
})
function inspect(e){
  const node=e.target.closest('[data-sector]')
  if(!node)return
  if(node.dataset.factor)state.factor=node.dataset.factor
  state.sector=node.dataset.sector;state.scope='sector'
  saveRoute(state);render()
  document.querySelector('#sectorPicks')?.scrollIntoView({block:'center'})
}
root.addEventListener('click',inspect)
root.addEventListener('keydown',e=>{if(['Enter',' '].includes(e.key)&&e.target.matches('g[data-sector]')){e.preventDefault();inspect(e)}})
document.querySelector('#refresh').onclick=()=>location.reload()
async function start(){
  try{
    const [prices,history,f]=await Promise.all([loadPrices(),loadHistory(),fetch('/api/history?financials=1',{credentials:'omit',signal:AbortSignal.timeout(20000)}).then(r=>r.ok?r.json():null).catch(()=>null)])
    tape=buildTape(prices.days)
    financials=f?.rows?.length&&!f.stale&&f.asOf>=tape.at(-1).date?f.rows:null
    stale=Boolean(prices.stale||history.stale)
    financeDelay=!financials
    render()
  }catch{status.textContent='시세 또는 분석 조건을 확인할 수 없습니다. 새로고침해 주세요.'}
}
start()
