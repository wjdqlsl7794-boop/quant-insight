import {etfCatalog,etfsFor,etfTerms,etfPath,etfMetrics,etfDays,etfCorrelation,etfRegimes} from './etf-v6.js'
import {safe,percent,tone,plot} from './terminal-chart.js'
import {readRoute} from './route-v5.js'

const $=id=>document.getElementById(id)
const query=new URLSearchParams(location.search),route=readRoute()
const asOf=query.has('date')?route.date:null
const requested=['factor','sector','code'].some(key=>query.has(key))
const related=etfsFor(query.get('factor')||(!requested&&route.factor),query.get('sector')||(!requested&&route.sector))
const direct=etfCatalog.filter(p=>p.code===query.get('code'))
const focus=direct.length?direct:related
const chosen=new Set((focus.length||requested?focus:etfCatalog.slice(0,5)).slice(0,5).map(p=>p.code))
let filtered=!!focus.length||requested,funds=[],calendar=[],field='close',span=21,rf=null,bench=new Map(),regimes=[],indices=[],indexId='value',owner=null
const paths=new Map(),finite=Number.isFinite
const td=(v,fmt=percent,paint=true)=>'<td data-value="'+(finite(v)?v:'')+'" class="'+(paint&&finite(v)?tone(v):'')+'">'+(finite(v)?fmt(v):'N/A')+'</td>'
const number=v=>v.toLocaleString('ko-KR',{maximumFractionDigits:2})
const money=v=>number(v/1e8)
const pp=v=>percent(v)+'p'
const link=p=>'<a href="'+safe(p.source)+'" target="_blank" rel="noopener noreferrer">운용사 ↗</a>'
const table=(id,cols,rows)=>'<div class="reportGrid"><table id="'+id+'" data-sortable><thead><tr>'+cols.map(x=>'<th scope="col">'+safe(x)+'</th>').join('')+'</tr></thead><tbody>'+rows.join('')+'</tbody></table></div>'
const card=(name,note,body)=>'<section class="termCard"><div class="termHead"><h2>'+name+'</h2><small>'+note+'</small></div>'+body+'</section>'
const codeName=p=>'<td>'+safe(p.name)+'</td>'
const selected=()=>etfCatalog.filter(p=>chosen.has(p.code))
const hints={SETUP:'금융위원회 공개 시세 연결 대기',AUTH:'금융위원회 ETF 이용 승인 확인 필요',LIMIT:'공개 시세 호출 한도 도달',EMPTY:'해당 구간 관측 없음',INVALID:'공개 시세 검증 보류',UPSTREAM:'시세 응답 지연'}
const opt=(v,name,choice)=>'<option value="'+safe(v)+'" '+(v===choice?'selected':'')+'>'+safe(name)+'</option>'

$('etfStyle').innerHTML=opt('','모든 전략','')+[...new Set(etfCatalog.map(p=>p.style))].map(k=>opt(k,k)).join('')
function listing(){
  const query=$('etfFind').value.replaceAll(/\s/g,'').toLowerCase()
  const rows=(filtered?focus:etfCatalog).filter(p=>(!$('etfStyle').value||p.style===$('etfStyle').value)&&
    [p.name,p.index,p.code,...p.sectors].join(' ').replaceAll(/\s/g,'').toLowerCase().includes(query))
  $('etfCount').textContent=rows.length+' / '+etfCatalog.length+'개 · 운용사 자료 기준'
  $('etfRoute').innerHTML=filtered&&!focus.length?'<p>이 조건에 대응하는 상품은 아직 검증되지 않았습니다. 전체 보기에서 다른 상품을 비교할 수 있습니다.</p>':filtered?'<p>연결한 조건과 관련된 상품만 표시합니다. 전략 또는 업종의 연관성 기준이며 종목 구성은 다릅니다.</p>':''
  $('etfList').innerHTML=rows.length?table('funds',['상품 · 코드','전략','연 총보수','상장일','기초지수','자료 기준월','원문'],rows.map(p=>
    '<tr data-id="'+p.code+'" class="'+(chosen.has(p.code)?'picked':'')+'"><td data-value="'+safe(p.name)+'"><label class="fund"><input type="checkbox" value="'+p.code+'" '+(chosen.has(p.code)?'checked':'')+'><span>'+safe(p.name)+'<small>'+p.code+'</small></span></label></td><td>'+p.style+'</td>'+
    td(p.fee/100,x=>(x*100).toFixed(2)+'%',false)+'<td>'+p.listed+'</td><td>'+safe(p.index)+'</td><td>'+p.checked+'</td><td>'+link(p)+'</td></tr>')):'<p>조건에 맞는 상품이 없습니다.</p>'
}
function compare(){
  const pick=selected()
  $('etfSelected').textContent='비교 '+pick.length+' / 5개　'+pick.map(p=>p.code).join(' · ')
  $('etfCompare').innerHTML='<div class="termHead"><h2>상품별 비용과 편입 기준</h2><small>연 총보수 · 기타 비용 및 거래비용 별도</small></div>'+
    (pick.length?'<div class="etfSplit"><div>'+pick.map(p=>'<div class="fee"><span>'+p.name+'</span><div class="feeLine"><i style="width:'+p.fee*200+'%"></i></div><strong>'+p.fee.toFixed(2)+'%</strong></div>').join('')+
    '<p>표시 범위 0~0.50% · 상품별 자료 기준월을 확인하세요. 보수는 개정될 수 있습니다.</p><a href="/indices.html?factor='+safe(pick[0].strategies.find(s=>!['momentum','midTrend'].includes(s))||'all')+'">QP 연구 지수 비교 →</a></div>'+
    '<div class="etfEvidence">'+pick.map(p=>'<div><strong>'+p.name+'</strong><span>'+safe(p.index)+'</span><p>'+p.reason+'　'+link(p)+'</p></div>').join('')+'</div></div>':'<p>위 표의 체크박스로 최대 5개 상품을 선택하세요.</p>')
  series()
  ownerTable()
}
$('etfFind').oninput=listing
$('etfStyle').onchange=()=>{filtered=false;listing()}
$('etfReset').onclick=()=>{filtered=false;$('etfFind').value='';$('etfStyle').value='';listing()}
$('etfClear').onclick=()=>{chosen.clear();listing();compare()}
$('etfList').onchange=e=>{
  const input=e.target
  if(!input.matches('input[type=checkbox]'))return
  if(input.checked&&chosen.size>=5){
    input.checked=false
    $('etfSelected').textContent='최대 5개까지 비교할 수 있습니다. 기존 선택을 한 개 해제하세요.'
    return
  }
  if(input.checked)chosen.add(input.value)
  else chosen.delete(input.value)
  input.closest('tr').classList.toggle('picked',input.checked)
  compare()
}
function series(){
  $('etfSeries').replaceChildren()
  if(!funds.length||!chosen.size)return
  paths.clear()
  const users=selected()
  const data=users.map(p=>{
    const fund=funds.find(f=>f.code===p.code)
    if(!fund)return ''
    const path=etfPath(fund,calendar,p.listed,field)
    paths.set(p.code,path)
    const d=fund.rows.at(-1)
    return '<tr>'+codeName(p)+td(d.close,number,false)+td(d.nav,number,false)+td(d.nav>0?d.close/d.nav-1:null)+
      td(d.aum,money,false)+td(d.volume,number,false)+td(d.value,money,false)+td(d.indexClose,number,false)+'</tr>'
  })
  const options='<div class="etfFilters"><label>성과 기준 <select id="etfField">'+opt('close','시장가격',field)+opt('nav','NAV',field)+'</select></label>'+
    '<label>위험 측정 <select id="etfSpan">'+Object.entries(etfTerms).map(([k,n])=>opt(n,k,span)).join('')+'</select></label>'+
    '<label>연 무위험금리 가정(%) <input class="etfNumber" type="number" min="-10" max="50" step="0.01" id="etfRf" placeholder="미지정" value="'+(rf===null?'':(100*rf).toFixed(2))+'"></label>'+
    (indices.length?'<label>연구 지수 <select id="etfIndex">'+indices.map(idx=>opt(idx.id,idx.name,indexId)).join('')+'</select></label>':'')+'</div>'
  const stats=users.map(p=>{
    const path=paths.get(p.code)||[],s=etfMetrics(path,span,bench,rf)
    return '<tr>'+codeName(p)+Object.values(etfTerms).map(n=>td(etfMetrics(path,n)?.total)).join('')+td(s?.excess,pp)+td(s?.mdd)+td(s?.vol,x=>(100*x).toFixed(2)+'%',false)+
      td(s?.sharpe,number)+td(s?.ir,number)+td(path.length,number,false)+'</tr>'
  })
  const same=users.map(p=>paths.get(p.code)?.slice(-span)||[])
  const ok=same.every(a=>a.length===span&&a.every((r,i)=>r.date===same[0][i].date&&r.baseDate===same[0][i].baseDate))
  const matched=indices.find(i=>i.id===indexId)
  const reference=matched?.rows.map(r=>({date:r.date,baseDate:r.fill,r:r.r}))
  const match=reference&&users.every(p=>{
    const window=paths.get(p.code).filter(x=>x.date<=reference.at(-1).date).slice(-reference.length)
    return window.length===reference.length&&window.every((r,i)=>r.date===reference[i].date&&r.baseDate===reference[i].baseDate)
  })
  const qp=match?table('fundQP',['상품','ETF 누적','QP 누적','차이','일별 상관','공통일'],users.map(p=>{
    const window=paths.get(p.code).filter(x=>x.date<=reference.at(-1).date).slice(-reference.length)
    const a=etfMetrics(window,window.length).total,b=etfMetrics(reference,window.length).total
    return '<tr>'+codeName(p)+td(a)+td(b)+td(a-b,pp)+td(etfCorrelation(window,reference),number)+td(window.length,number,false)+'</tr>'
  })):'<p>선택한 지수와 ETF의 공통 연속 경로가 필요합니다.</p>'
  const byPhase=users.map(p=>{
    const sums=etfRegimes(paths.get(p.code)||[],calendar,regimes)
    return '<tr>'+codeName(p)+['Recovery','Expansion','Slowdown','Contraction'].map(k=>td(sums[k]?.mean,r=>percent(r)+' · '+sums[k].n+'개월')).join('')+'</tr>'
  })
  $('etfSeries').innerHTML=card('시세와 순자산','금융위원회 · '+safe(calendar.at(-1)),table('etfQuotes',['상품','종가(원)','NAV(원)','괴리율','순자산(억)','거래량','거래대금(억)','기초지수 종가'],data))+
    card('수익률과 위험','분배금 재투자 제외',options+table('etfStats',['상품',...Object.keys(etfTerms),span+'일 KOSPI 초과','MDD','연 변동성','Sharpe','IR','연속일'],stats)+
      '<p>거래일 기준. KOSPI는 기준일 일치 시만 차감합니다. 연율 통계는 60일 이상, Sharpe는 무위험금리 가정 입력 시 산출합니다. 공식 추적오차·분배금 이력은 미검증 상태입니다.</p>'+
      (ok?'<div id="etfGraph"></div>':'<p>누적 차트의 공통 일수가 부족합니다.</p>'))+
    card('QP 지수와 동일 구간 대조',match?safe(matched.name)+' · '+reference[0].baseDate+' ~ '+reference.at(-1).date+' · '+(matched.w==='vw'?'시총가중':'동일가중'):'공통일 기준',qp)+
    card('한국 국면별 동월 평균','12개월 미만 표본 유의 · 사후 분석',table('fundPhases',['상품','회복','확장','후퇴','수축'],byPhase))
  if(ok)plot($('etfGraph'),same[0].map(({date,baseDate},i)=>({date,baseDate,values:same.map(a=>a[i].r)})),users.map(p=>p.name),{id:'etfPath',days:0,intervals:[]})
}
$('etfSeries').onchange=e=>{
  const {id,value}=e.target
  if(id==='etfField')field=value
  else if(id==='etfSpan')span=Number(value)
  else if(id==='etfIndex')indexId=value
  else if(id==='etfRf')rf=value!==''&&e.target.validity.valid?Number(value)/100:null
  else return
  series()
  $(id)?.focus({preventScroll:true})
}
function ownerTable(){
  $('etfPrivate').replaceChildren()
  if(!owner)return
  const terms=['1M','3M','6M','12M']
  const rows=selected().map(p=>{
    const k=owner.items.find(t=>t.kind==='etf'&&(t.code===p.code||t.code?.startsWith('KR7'+p.code)))
    if(!k||p.listed>owner.asOf||k.name?.replaceAll(/\s/g,'').toLowerCase()!==p.name.replaceAll(/\s/g,'').toLowerCase())return ''
    return '<tr>'+codeName(p)+td(k.close,number,false)+td(k.nav,number,false)+td(k.premium)+td(k.aum,money,false)+td(k.volume,number,false)+td(k.value,money,false)+td(k.rate)+
      terms.map(t=>owner.bases?.[t]>=p.listed?td(k.returns?.[t])+td(k.navReturns?.[t])+td(k.excess?.[t],pp):td(null).repeat(3)).join('')+'</tr>'
  }).filter(Boolean)
  $('etfPrivate').innerHTML=rows.length?table('etfOwnerRows',['상품','종가','NAV','괴리율','순자산(억)','거래량','거래대금(억)','가격 1D',...terms.flatMap(t=>[t+' 가격',t+' NAV',t+' 초과'])],rows)+'<p>이전 달력 월의 대응일 또는 직전 거래일 기준입니다. 초과는 KOSPI 대비 가격 성과 차이입니다.</p>':'<p>선택한 상품과 코드·이름이 일치하는 승인 시세가 없습니다.</p>'
}
let request
function clearOwner(){
  request?.abort()
  owner=null
  $('etfPrivate').replaceChildren()
  $('etfPrivateState').textContent=''
}
$('etfOwner').onclick=async()=>{
  clearOwner()
  const current=request=new AbortController()
  $('etfOwner').disabled=true
  $('etfPrivateState').textContent='관리자 권한 및 거래소 시세 조회 중'
  try{
    const r=await fetch('/api/styles',{cache:'no-store',signal:AbortSignal.any([request.signal,AbortSignal.timeout(90000)])})
    const d=await r.json()
    if(current!==request||current.signal.aborted)return
    if(r.status===401){$('etfPrivateState').innerHTML='<a href="/admin">관리자 로그인</a> 후 다시 조회하세요.';return}
    if(d.error==='ACCESS_SETUP'){
      $('etfPrivateState').textContent='관리자 로그인 설정이 필요합니다. 공개 시세와 별도로 관리됩니다.'
      return
    }
    if(d.source!=='KRX'||!r.ok)throw Error()
    if(asOf&&d.asOf!==asOf&&d.errors?.ETF!=='AUTH'){
      $('etfPrivateState').textContent='선택일 '+asOf+'과 관리자 시세일 '+d.asOf+'이 달라 비교를 보류합니다.'
      return
    }
    const n=d.items.filter(f=>f.kind==='etf').length
    $('etfPrivateState').textContent=d.errors?.ETF==='AUTH'?'KRX ETF 일별매매정보 승인 확인이 필요합니다.':
      d.asOf+' 기준 · KRX ETF '+n+'개 · 개인 연구 전용'+(d.warning||d.errors?.ETF?' · 일부 자료 지연':'')
    if(n&&!d.errors?.ETF?.includes('AUTH')){owner=d;ownerTable()}
  }catch{if(!request.signal.aborted)$('etfPrivateState').textContent='관리자 시세 수신 지연'}
  finally{$('etfOwner').disabled=false}
}
addEventListener('pagehide',clearOwner)
document.querySelector('#etf details').ontoggle=e=>{if(!e.target.open)clearOwner()}
$('refresh').onclick=()=>location.reload()
async function load(){
  const get=path=>fetch(path,{credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(65000)}).then(r=>r.ok?r.json():null).catch(()=>null)
  $('progress').textContent=etfCatalog.length+'개 상품 · 시세 확인 중'
  $('etfBanner').textContent='총보수와 기초지수를 먼저 비교하세요. 공개 시세 수신 상태를 확인하고 있습니다.'
  const d=await get('/api/etf')
  if(asOf&&d?.source==='FSC'&&d.funds?.length){
    for(const f of d.funds)f.rows=f.rows.filter(r=>r.date<=asOf)
    d.asOf=asOf
    if(d.funds.some(f=>f.rows.at(-1)?.date!==asOf)){d.error='EMPTY';d.funds=[]}
  }
  const valid=d?.source==='FSC'&&Array.isArray(d.funds)&&d.funds.length&&d.funds.every(f=>f.rows?.length&&f.rows.at(-1).date===d.asOf)
  $('progress').textContent=valid?'금융위원회 · '+d.asOf+(d.status==='STALE'?' · 갱신 지연':''):'상품 정보 · 시세 미연결'
  $('etfBanner').innerHTML=(valid?'<strong>'+safe(d.asOf)+' 기준 · '+d.funds.length+'개</strong>'+(d.status==='STALE'?'갱신 지연 · 마지막 정상본':'분배금 미조정 · 연구용'):
    '<strong>'+safe(hints[d?.error]||'공개 시세 미수신')+'</strong>운용사별 상품 정보와 총보수를 비교할 수 있습니다. 수익률과 NAV는 확인 후 표시합니다.')+
    '　<a href="#etfOwner" id="etfAccess">관리자 비교</a> · <a href="/styles.html#kr">KRX 전체 보기 ↗</a>'
  $('etfAccess').onclick=e=>{e.preventDefault();document.querySelector('#etf details').open=true;$('etfOwner').focus()}
  if(!valid)return
  funds=d.funds
  calendar=etfDays(funds)
  series()
  try{
    const [{loadPrices,loadHistory},{buildTape},{indexDesk,indexFamily},{koreaModel}]=await Promise.all([import('./price-cache.js'),import('./stock-engine.js'),import('./index-v6.js'),import('./kr-model.js')])
    const [prices,history,f,r]=await Promise.all([loadPrices(),loadHistory(),get('/api/history?financials=1'),get('/api/research')])
    regimes=koreaModel(r?.macro)?.series||[]
    const days=prices.days.filter(x=>x.date<=d.asOf)
    bench=new Map(prices.days.map(day=>[day.date,day.kospi]))
    if(!prices.stale&&!history.stale&&days.length>=23){
      const desk=indexDesk(buildTape(days),{financials:f?.rows?.length&&!f.stale?f.rows:null})
      indices=indexFamily.map(({id,name})=>({...desk.run({id,w:route.w||'vw'}),name})).filter(i=>i.level)
      indexId=indices.find(i=>i.id===route.factor)?.id||indices.find(i=>i.id==='value')?.id||indices[0]?.id
    }
    series()
  }catch{$('etfSeries').insertAdjacentHTML('beforeend','<p>QP 비교 지표 수신이 지연됩니다.</p>')}
}
listing()
compare()
load()

if(typeof BroadcastChannel==='function'){
  const channel=new BroadcastChannel('port.signout')
  channel.onmessage=e=>{if(e.data==='logout')clearOwner()}
}
if(location.hash==='#etfOwner'){
  document.querySelector('#etf details').open=true
  $('etfOwner').focus()
}
