import {initial} from './initial-edition.js'
import {rememberPublic,phases,stylePerformance,spreadPerformance,sizeSpread} from './style-math.js'
const $=s=>document.querySelector(s)
const finite=Number.isFinite
const esc=v=>String(v??'').replace(/[<>&"']/g,c=>'&#'+c.charCodeAt(0)+';')
const number=(v,d=2,sign=false)=>finite(v)?(sign&&v>0?'+':'')+v.toLocaleString('ko-KR',{minimumFractionDigits:d,maximumFractionDigits:d}):'N/A'
const pct=(v,d=2,label='%',sign=false)=>finite(v)?number(v*100,d,sign)+label:'N/A'
const pp=v=>pct(v,2,'%p',true)
const rate=v=>pct(v,2,'%',true)
const paint=v=>!finite(v)||!v?'':v>0?'qpUp':'qpDown'
const time=v=>Number.isFinite(Date.parse(v))?new Date(Date.parse(v)+32400000).toISOString().slice(0,16).replace('T',' ')+' KST':'N/A'
const anchor=(s,url)=>/^https:\/\//.test(url)?'<a target="_blank" rel="noopener noreferrer" href="'+esc(url)+'">'+esc(s)+' ↗</a>':esc(s)
const title=(s,detail='')=>'<div class="qpTitle"><h2>'+esc(s)+'</h2><span>'+detail+'</span></div>'
const card=(content,cl='')=>'<section class="qpCard '+cl+'">'+content+'</section>'
const buttons=(key,opts,value)=>'<div class="qpChoice">'+opts.map(([k,v])=>'<button type="button" data-switch="'+key+'" data-choice="'+k+'" aria-pressed="'+(value===k)+'">'+esc(v)+'</button>').join('')+'</div>'
const unit=(label,note,cl='')=>'<div><span>'+esc(label)+'</span><b class="'+cl+'">'+esc(note)+'</b></div>'
const block=(cells)=>'<div class="qpFacts">'+cells.join('')+'</div>'
const grid=(names,rows)=>'<div class="qpFlow" tabindex="0"><table class="qpTable"><thead><tr>'+names.map(n=>'<th>'+esc(n)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'
const controls={breadth:'breadth',concentration:'top10',period:'30',weight:'vw',term:'1W'}
let data=initial,busy=false,done=false,failed=false,chartId=0,drawModels
function state(){
  return (busy?'새 자료 확인 중':failed?'조회 지연 · 저장본':data.warning?'저장본':'조회 완료')+' · '+time(data.checkedAt)
}
function pathChart(rows,key,format,color){
  const xValues=rows.slice(-Number(controls.period)),v=xValues.map(r=>r[key]).filter(finite)
  if(v.length<2)return '<p class="qpHint">연속 관측값이 부족해 추이를 표시할 수 없습니다.</p>'
  let lo=Math.min(...v),hi=Math.max(...v),diff=(hi-lo)||.08
  lo-=diff*.1;hi+=diff*.1
  const x=i=>64+397*i/(xValues.length-1),y=a=>17+121*(hi-a)/(hi-lo),id='area'+(++chartId)
  let out='<svg role="img" aria-label="'+esc(key+' '+xValues[0].date+' ~ '+xValues.at(-1).date)+'" viewBox="0 0 480 168" class="qpPlot"><defs><linearGradient id="'+id+'" x1="0" y1="0" x2="0" y2="1"><stop stop-color="'+color+'" stop-opacity=".19"/><stop offset="1" stop-color="'+color+'" stop-opacity=".01"/></linearGradient></defs>'
  for(let j=0;j<4;j++){
    const a=lo+(hi-lo)*j/3
    out+='<line x1="64" x2="461" y1="'+y(a)+'" y2="'+y(a)+'" stroke="var(--line)" stroke-dasharray="3 3"/><text x="56" y="'+(y(a)+4)+'" text-anchor="end">'+esc(format(a))+'</text>'
  }
  let points=[]
  function segment(){
    if(!points.length)return
    const line=points.map(p=>p.join(',')).join(' ')
    out+='<polygon fill="url(#'+id+')" points="'+points[0][0]+',138 '+line+' '+points.at(-1)[0]+',138"/><polyline points="'+line+'" fill="none" stroke="'+color+'" stroke-width="2.5" stroke-linejoin="round"/>'
    points=[]
  }
  xValues.forEach((r,i)=>{
    if(i&&r.adSince&&r.adSince!==xValues[i-1].adSince)segment()
    if(finite(r[key]))points.push([x(i),y(r[key])]);else segment()
  })
  segment()
  xValues.forEach((r,i)=>{
    if([0,Math.floor(xValues.length/3),Math.floor(2*xValues.length/3),xValues.length-1].includes(i))
      out+='<text x="'+x(i)+'" y="158" text-anchor="middle">'+esc(r.date.slice(5).replace('-','.'))+'</text>'
    if(!finite(r[key]))return
    const label=r.date+'  ·  '+(key==='ad'?number(r[key],0):pct(r[key],2)),width=396/(xValues.length-1)
    out+='<g class="qpHit"><circle cx="'+x(i)+'" cy="'+y(r[key])+'" r="4" fill="'+color+'" opacity="'+(i===xValues.length-1?1:0)+'"/><rect x="'+Math.max(60,x(i)-width/2)+'" y="8" width="'+Math.min(width,474-Math.max(60,x(i)-width/2))+'" height="135" fill="transparent"><title>'+esc(label)+'</title></rect></g>'
  })
  return out+'</svg>'
}
function model(m,name,kind){
  const p=m?.series?.at(-1)
  const value=phases[p?.regime]||'판정 보류'
  const explain=!p?m?.inputs.filter(s=>s.status!=='OK').map(s=>s.label).join(' · '):null
  return '<a class="qpModel" href="/regime.html"><small>'+name+'<i>'+esc(p?.month||'공통월 대기')+'</i></small><div><b class="qpPhase '+esc(p?.regime)+'">'+value+'</b><strong>'+number(p?.level,3)+'</strong></div><span>'+esc(p?'전월차 '+number(p.delta,3,true)+(m.stale?' · 이전 관측':''):explain?explain+' 대기':'연속 36개월 확인 중')+'</span><div class="qpMeter"><em style="width:'+Math.min(100,100*(m?.coverage||0)/(m?.total||1))+'%"></em></div><span>입력 '+(m?.coverage??'–')+' / '+(m?.total??kind)+' · '+(p?'월간':'미확정')+'</span></a>'
}
function regimes(m,full=false){
  return '<div class="qpModels '+(full?'qpFull':'')+'">'+model(m?.kr,'한국 국면',4)+model(m?.us,'미국 칼만',6)+
    (full&&m?.krProxy?model(m.krProxy,'한국 참고 · 수출금액지수',4):'')+'</div>'
}
function riskView(rows=[]){
  const top=title('일간 금융시장 지표','월중 참고 · 월간 국면과 분리')
  const change=(r,k)=>finite(r[k])?'<span class="'+paint(r[k])+'">'+number(r[k],2,true)+esc(r.changeUnit)+'</span>':'N/A'
  return card(top+(rows.length?grid(['지표','관측일','현재 수준','직전 대비','1개월 변화','252일 Z'],rows.map(r=>[
    anchor(r.label,r.url),esc(r.date)+(r.stale?' · 지연':''),number(r.value)+esc(r.unit),change(r,'change'),change(r,'monthChange'),number(r.z,2,true)])):
    '<p class="qpHint">'+(busy?'공식 일별 지표의 관측일을 확인하고 있습니다.':'실시간 조회 대기 · 저장본에 외부 원시 시세를 포함하지 않습니다.')+'</p>')+
    '<p class="qpNote">금리 변화는 %p 기준입니다. 미국 시장 지수와 VIX는 재배포 권한 확인 전까지 제외합니다.</p>')
}
const credit=()=>'<div class="qpFoot">자료 '+anchor('한국주식데이터(aikstockdata.com)','https://aikstockdata.com/terms')+' · 원천 금융위원회 공공데이터포털 · 비영리 이용 / '+anchor('한국은행 ECOS','https://ecos.bok.or.kr/')+' · 금융투자협회 / '+anchor('OECD, Composite Leading Indicators','https://data-explorer.oecd.org/')+' · 조회 '+time(data.checkedAt)+'<br>Board of Governors of the Federal Reserve System (US), U.S. Bureau of Labor Statistics, Federal Reserve Bank of Chicago (NFCI) and U.S. EIA via FRED®, Federal Reserve Bank of St. Louis. This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis. '+anchor('이 서비스를 이용하면 FRED® API 이용약관에 동의합니다.','https://fred.stlouisfed.org/docs/api/terms_of_use.html')+'</div>'
function marketView(){
  const {market:m,macro}=data
  if(!m?.metrics)return ''
  const {metrics:q,brief:b,history:h}=m
  const breadth=controls.breadth,cap=controls.concentration
  const heading=!finite(q.exTop10)?'시장 등락과 시가총액 집중도':q.vw>0&&q.exTop10<=0?'상위 10종목이 주도한 상승':q.vw>0&&q.breadth>.5&&q.exTop10>0?'상위 10종목 밖으로도 확산된 상승':q.decline>.5&&q.exTop10<0?'시장 전반에 걸친 하락':'종목별 방향이 엇갈린 시장'
  const first='<div class="qpLead">'+card('<div class="qpStamp"><b>'+(b.slot==='closing'?'CLOSING BRIEF':'MORNING BRIEF')+'</b> '+esc(b.date)+' · '+(b.provisional?'잠정 · ':'')+esc(m.asOf)+' 종가'+(m.stale?' · 지연':'')+'</div><h2>'+heading+'</h2><ol>'+b.lines.map(t=>'<li>'+esc(t)+'</li>').join('')+'</ol><div class="qpCall">'+esc(b.changes)+'</div>','qpBrief')+
    '<div class="qpSide">'+regimes(macro)+'<div class="qpStatus">'+esc(state())+'<a href="#explorer">종목 탐색 ↓</a></div></div></div>'
  const chartHead='<div class="qpBar"><h2>시장 내부 강도</h2><small>'+esc(m.asOf)+' · 코스피·코스닥 '+number(q.n,0)+'종목</small>'+buttons('period',[['5','1주'],['21','1개월'],['30','30일']],controls.period)+'</div>'
  const left=card(title('시장 확산',buttons('breadth',[['breadth','상승 비율'],['ad','등락주선'],['ma20','20일선 위']],breadth))+
    '<div class="qpBig">'+(breadth==='ad'?number(q.ad,0):pct(q[breadth],1))+'<small>'+(breadth==='ad'?'누적 순상승 종목 수':breadth==='breadth'?'1주 변화 '+pp(q.breadth5)+' · 1개월 '+pp(q.breadth21):'대상 '+number(q.ma20N,0)+'종목')+'</small></div>'+
    pathChart(h,breadth,breadth==='ad'?v=>number(v,0):v=>pct(v,1),'var(--accent)')+
    block([unit('상승',number(q.up,0),'qpUp'),unit('보합',number(q.flat,0)),unit('하락',number(q.down,0),'qpDown'),unit('중앙값',rate(q.median),paint(q.median))]))
  const right=card(title('시가총액 집중도',buttons('concentration',[[ 'top2','상위 2'],['top5','5'],['top10','10']],cap))+
    '<div class="qpBig">'+pct(q[cap],1)+'<small>상위 '+cap.slice(3)+'종목 시총 비중</small></div>'+
    pathChart(h,cap,v=>pct(v,1),'var(--phase-recovery)')+
    block([unit('시총가중',rate(q.vw),paint(q.vw)),unit('동일가중',rate(q.ew),paint(q.ew)),unit('상위 10 기여',pp(q.contribution)),unit('10종목 제외',rate(q.exTop10))]))
  const risk=card(title('시장 위험 지표','가격수익률 · 자체 산출')+
    block([unit('위험 평균 Z',number(q.riskZ,2,true)),unit('연율 변동성',pct(q.volatility,1)),unit('종목 간 분산도¹',pct(q.dispersion)),unit('20일선 상회',pct(q.ma20,1)),unit('52주 신고가',pct(q.high52)),unit('52주 신저가',pct(q.low52))])+
    '<p class="qpCall">'+esc(b.tactical)+'</p><details><summary>산식과 표본 범위</summary><p>시장 수익률은 전일 시가총액 확인 종목 '+number(q.matched,0)+'개 기준입니다. 상위 10개를 제외할 때 나머지 비중을 다시 100%로 조정합니다. 공식 지수와 다를 수 있습니다. 등락주선은 '+esc(q.adSince)+'부터 상승 종목 수에서 하락 종목 수를 뺀 값의 누적입니다.</p><p>위험 평균 Z는 5일 시총가중 변동성, ¹종목 간 등락률 표준편차, 상승 비율의 음수, 상위 10개 비중을 각각 최근 20거래일로 표준화해 25%씩 합산합니다. 연율 변동성은 20일 표준편차 × √252입니다. 52주 고저가만 코넥스 포함 '+number(q.universe52,0)+'종목 기준입니다. 60일·200일선은 이력 부족으로 보류합니다.</p></details>')
  const {weight:w,term}=controls
  const styles=stylePerformance(m.styles,w,term).filter(s=>s.id!=='market')
  const spread=spreadPerformance(sizeSpread(m.styles,w))
  const periods=['1D','1W','1M']
  const bars=styles.map(s=>{
    const v=s.values[term],mx=Math.max(.001,...styles.map(z=>Math.abs(z.values[term]||0)))
    return '<div class="qpRow"><span>'+esc(s.label)+'</span><div><i style="width:'+Math.abs(v||0)/mx*49+'%;'+(v<0?'right':'left')+':50%;background:var(--'+(v<0?'down':'up')+')"></i></div><b class="'+paint(v)+'">'+rate(v)+'</b></div>'
  }).join('')
  const rotation=card(title('한국 스타일',buttons('term',periods.map(k=>[k,k]),term))+'<div class="qpRotation">'+bars+'</div><a href="/styles.html">기간별 성과와 로테이션 →</a>')
  const factor=card(title('규모 롱숏','소형주 매수 · 대형주 매도')+block(spread.slice(0,3).map(s=>unit(s.term,rate(s.r),paint(s.r))))+'<p class="qpNote">매일 두 그룹의 수익률 차이를 복리로 누적합니다. QuantPort 자체 산출이며 KoreaFactors의 SMB와 정의가 다릅니다.</p><a href="/factors.html">팩터 성과와 기여도 →</a>')
  const calendar=card(title('주요 경제 일정','미국 현지 예정일')+'<div class="qpEvents">'+(b.events||[]).map(e=>'<div><b>'+esc(e.date.slice(5).replace('-','.'))+'</b>'+anchor(e.label,e.url)+'</div>').join('')+'</div>')
  return first+chartHead+'<div class="qpPair">'+left+right+'</div>'+risk+
    '<div class="qpBar"><h2>스타일과 팩터</h2>'+buttons('weight',[['vw','시가총액가중'],['ew','동일가중']],w)+'</div><div class="qpPair">'+rotation+factor+'</div>'+
    '<p class="qpNote">업종별 분석은 거래일별 업종 분류를 확인한 후 제공합니다. 가격수익률 기준이며 배당은 포함하지 않습니다.</p>'+riskView(macro?.risk)+calendar+credit()
}
function registry(){
  const {market,macro,logs}=data
  const status={OK:'정상',WAITING:'대기',KEY_REQUIRED:'키 필요',UPSTREAM:'응답 지연',STALE:'시차 확인',EMPTY:'자료 없음',INVALID:'검증 보류',AUTH:'승인 확인',LIMIT:'호출 제한'}
  const providers=(macro?.providers||[]).map(p=>[anchor(p.source,p.url),esc(p.label),esc(p.id),esc(p.asOf||'N/A'),esc(p.coverage),esc(status[p.status]||p.status),esc(p.lag),esc(p.permission)])
  providers.unshift([anchor('한국주식데이터',market.url),'시장·스타일','AIK',esc(market.asOf),number(market.metrics.n,0),market.stale?'시차 확인':'정상','T+1','비영리·출처'])
  return card(title('공개 연구 데이터 현황',esc(state()))+grid(['공급원','자료','코드','관측일','관측 수¹','상태','공표','공개 범위'],providers)+
    '<p class="qpNote">¹ 시계열 관측 수, AIK는 시장 종목 수입니다. 관측일과 실제 공표일은 다릅니다. 자료에 따라 재배포 권한을 확인한 파생 결과만 보관합니다.</p>'+
    '<details><summary>인증 방식과 최종 수신 시각</summary>'+grid(['코드','수신','주기','인증','이용 조건'],(macro?.providers||[]).map(p=>[anchor(p.id,p.endpoint),time(p.lastSuccessAt),esc(p.frequency),esc(p.auth),esc(p.license)]))+'</details>'+
    '<p class="qpNote">KRX 지수·ETF는 관리자 전용입니다. KoreaFactors는 출처 표기 외 자동 수집 및 재배포 허가를 확인하지 못해 서버 수집을 중지한 상태입니다. 네이버·Yahoo는 원문 링크만 연결합니다.</p>')+
    card(title('수집 및 검증 이력','07:00 / 15:45 KST · 목표 시각')+(logs?.length?grid(['확인 시각','종가','종목','시장','한국','미국','수정 월'],[...logs].reverse().map(x=>[time(x.checkedAt),esc(x.asOf),number(x.n,0),esc(x.market),esc(x.kr),esc(x.us),esc(x.revisions)])):'<p class="qpHint">운영 서버의 실행 기록을 확인 중입니다.</p>')+'<p class="qpNote">종가 재검증 16:15 · 17:00 · 18:00 · 18:45 KST. 최종 수집 전에는 이전 종가 기준의 잠정 결과를 유지합니다.</p>')+credit()
}
function render(){
  if($('#qpHome'))$('#qpHome').innerHTML=marketView()
  if($('#qpModels')){
    $('#qpModels').innerHTML=regimes(data.macro,true)+'<div class="qpStatus">월간 관측 · 최신 개정치 기준의 사후 분석 · '+esc(state())+'</div>'
    if(drawModels)drawModels($('#qpGraphs'),data)
    $('#qpPulse').innerHTML=riskView(data.macro?.risk)+credit()
  }
  if($('#qpRegistry'))$('#qpRegistry').innerHTML=registry()
}
async function read(url){
  const r=await fetch(url,{credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(151000)})
  if(!r.ok)throw Error()
  const x=await r.json()
  if(x.schema!==1||!x.market?.metrics||!x.market?.brief?.lines?.length||!x.macro)throw Error()
  return x
}
async function refresh(){
  if(busy)return
  busy=true;failed=false
  render()
  if(!done)read('/api/edition').then(x=>{
    if(!done&&x.checkedAt>data.checkedAt&&x.market.asOf>=data.market.asOf){
      data={...x,warning:'ARCHIVE'}
      rememberPublic(data);render()
    }
  }).catch(()=>{})
  try{
    const next=await read('/api/research')
    const older=next.market.asOf<data.market.asOf
    if(older||next.market.asOf===data.market.asOf&&next.market.history.length<data.market.history.length){
      next.market={...data.market,stale:true}
      next.warning='ARCHIVE'
    }
    for(const id of ['us','kr','krProxy']){
      const previous=data.macro?.[id]
      if(previous?.series?.length&&(next.macro[id]?.series?.at(-1)?.month||'')<previous.series.at(-1).month)
        next.macro[id]={...previous,stale:true}
    }
    data=next;rememberPublic(data)
  }catch{failed=true}
  finally{busy=false;done=true;render()}
}
if(location.protocol!=='file:'&&!location.pathname.startsWith('/admin')){
  if($('#qpGraphs'))import('./macro-desk.js').then(({macroDesk})=>{drawModels=macroDesk;drawModels($('#qpGraphs'),data)})
  $('#qpHome')?.addEventListener('click',e=>{
    const b=e.target.closest('[data-switch]')
    if(b){controls[b.dataset.switch]=b.dataset.choice;render()}
  })
  $('#qpRefresh,#refresh')?.addEventListener('click',refresh)
  rememberPublic(initial)
  refresh()
  setInterval(()=>{if(!document.hidden)refresh()},900000)
}
