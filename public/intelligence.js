import {buildTape,marketDetail} from './stock-engine.js'
import {loadPrices} from './price-cache.js'
import {koreaModel} from './kr-model.js'
import {initial} from './initial-edition.js'
import {rememberPublic,phases,stylePerformance,spreadPerformance,publicPairs} from './style-math.js'
const $=s=>document.querySelector(s)
const finite=Number.isFinite
const esc=v=>String(v??'').replace(/[<>&"']/g,c=>'&#'+c.charCodeAt(0)+';')
const number=(v,d=2,sign=false)=>finite(v)?(sign&&v>0?'+':'')+v.toLocaleString('ko-KR',{minimumFractionDigits:d,maximumFractionDigits:d}):'산출 대기'
const pct=(v,d=2,label='%',sign=false)=>finite(v)?number(v*100,d,sign)+label:'산출 대기'
const pp=v=>pct(v,2,'%p',true)
const rate=v=>pct(v,2,'%',true)
const paint=v=>!finite(v)||!v?'':v>0?'qpUp':'qpDown'
const time=v=>Number.isFinite(Date.parse(v))?new Date(Date.parse(v)+32400000).toISOString().slice(0,16).replace('T',' ')+' KST':'산출 대기'
const anchor=(s,url)=>/^https:\/\//.test(url)?'<a target="_blank" rel="noopener noreferrer" href="'+esc(url)+'">'+esc(s)+' ↗</a>':esc(s)
const title=(s,detail='')=>'<div class="qpTitle"><h2>'+esc(s)+'</h2><span>'+detail+'</span></div>'
const card=(content,cl='')=>'<section class="qpCard '+cl+'">'+content+'</section>'
const buttons=(key,opts,value)=>'<div class="qpChoice">'+opts.map(([k,v])=>'<button type="button" data-switch="'+key+'" data-choice="'+k+'" aria-pressed="'+(value===k)+'">'+esc(v)+'</button>').join('')+'</div>'
const unit=(label,note,cl='')=>'<div><span>'+esc(label)+'</span><b class="'+cl+'">'+esc(note)+'</b></div>'
const block=(cells)=>'<div class="qpFacts">'+cells.join('')+'</div>'
const grid=(names,rows)=>'<div class="qpFlow" tabindex="0"><table class="qpTable"><thead><tr>'+names.map(n=>'<th>'+esc(n)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'
const controls={breadth:'breadth',concentration:'top10',period:'300',weight:'vw',term:'1W'}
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
const status={OK:'정상',WAITING:'대기',KEY_REQUIRED:'키 필요',UPSTREAM:'응답 지연',STALE:'시차 확인',EMPTY:'자료 없음',INVALID:'검증 보류',AUTH:'승인 확인',LIMIT:'호출 제한',FALLBACK:'저장본'}
const muted=s=>'<span class="qpNote">'+esc(s)+'</span>'
const signed=(v,label='%',d=2)=>'<span class="'+paint(v)+'">'+number(v,d,true)+esc(label)+'</span>'
function model(m,name,kind){
  const p=m?.series?.at(-1)
  const value=phases[p?.regime]||'판정 보류'
  const explain=!p?m?.inputs?.filter(s=>s.status!=='OK').map(s=>s.label).join(' · '):null
  const points=p&&finite(p.level)?'<strong>'+number(p.level,3)+'</strong>':''
  const message=p?(finite(p.delta)?'전월차 '+number(p.delta,3,true):'이전 월 확인 중')+(m.stale?' · 이전 관측':''):explain?explain+' 대기':'연속 36개월 확인 중'
  return '<a class="qpModel" href="/regime.html"><small>'+name+'<i>'+esc(p?.month||'공통월 대기')+'</i></small><div><b class="qpPhase '+esc(p?.regime)+'">'+value+'</b>'+points+'</div><span>'+esc(message)+'</span><div class="qpMeter"><em style="width:'+Math.min(100,100*(m?.coverage||0)/(m?.total||1))+'%"></em></div><span>입력 '+(m?.coverage??0)+' / '+(m?.total??kind)+' · '+(p?'월간':'미확정')+'</span></a>'
}
function regimes(m,full=false){
  return '<div class="qpModels '+(full?'qpFull':'')+'">'+model(koreaModel(m),'한국 국면',4)+model(m?.us,'미국 칼만',6)+'</div>'
}
function riskView(rows=[]){
  const top=title('금리 · 환율 · 원자재','월간 국면과 별도로 보는 최근 관측값')
  const dates=[['change','직전'],['weekChange','1주'],['monthChange','1개월']]
  const available=rows.filter(r=>r.date&&finite(r.value))
  const change=(r,k)=>r.frequency==='W'&&k==='change'?muted('주간 발표'):finite(r[k])?signed(r[k],r.changeUnit):muted('비교일 없음')
  const active=dates.filter(([k])=>available.some(r=>finite(r[k])))
  const withZ=available.some(r=>finite(r.z))
  const names=['지표','관측일','현재 수준',...active.map(d=>d[1]),...(withZ?['Z 점수']:[])]
  return card(top+(available.length?grid(names,available.map(r=>[
    anchor(r.label+(r.frequency==='W'?' · 주간':''),r.url),esc(r.date)+(r.stale?' · 지연':''),number(r.value)+esc(r.unit),...active.map(([k])=>change(r,k)),
    ...(withZ?[finite(r.z)?number(r.z,2,true):muted('표본 부족')]:[])])):
    '<p class="qpHint">'+(busy?'지표별 최신 관측일을 확인하고 있습니다.':'금리와 환율은 원천 조회 후 표시합니다. 저장본에는 FRED 원자료가 없습니다.')+'</p>')+
    '<p class="qpNote">금리 변화는 %p, 그 외 지표는 각 원자료 단위입니다. 1주는 일별 5개 관측 전 또는 주별 직전, 1개월은 전월 같은 날짜 이전의 최근값을 포함해 비교합니다. Z 점수는 일별 252거래일, 주별 52주 기준입니다.</p>')
}
function breadthTable(rows){
  const last=rows.at(-1)
  const labels={breadth:'상승 비율',decline:'하락 비율',ad:'등락주선',median:'등락률 중앙값',dispersion:'등락률 표준편차',turnoverTop10:'거래대금 상위 10',semiShare:'삼성전자 · SK하이닉스 시총',top2:'시총 상위 2',top5:'시총 상위 5',top10:'시총 상위 10',ma20:'20일선 상회',ma60:'60일선 상회',ma200:'200일선 상회',high52:'52주 신고가 비율',low52:'52주 신저가 비율'}
  const records=[],short=[]
  const own=rows.filter(x=>x.adSince===last.adSince).slice(-253)
  for(const [id,label] of Object.entries(labels)){
    if(!finite(last[id]))continue
    const a=last[id],b=own.at(-2)?.[id],sample=own.slice(0,-1).map(x=>x[id]).filter(finite)
    const num=id==='ad',level=num?number(a,0):pct(a)
    if(!finite(b)||sample.length<5){short.push(label+' '+level+' ('+number(sample.length+1,0)+'일)');continue}
    const percentile=(sample.filter(x=>x<a).length+.5*sample.filter(x=>x===a).length)/sample.length
    const rank='<span style="display:inline-block;min-width:74px;padding:2px 6px;background:linear-gradient(to right,color-mix(in srgb,var(--accent) 16%,transparent) '+pct(percentile)+',transparent '+pct(percentile)+')">'+pct(percentile,1)+'</span>'
    const v=a-b
    records.push([esc(label),level,num?number(v,0,true):pp(v),rank,number(sample.length,0)+'일'])
  }
  const pending=[20,60,200].filter(n=>!finite(last['ma'+n]))
  return card(title('확산도와 집중도',esc(last.date)+' 종가')+
    (records.length?grid(['지표','현재','전일 변화','과거 백분위','비교 기간'],records):'')+
    (short.length?'<p class="qpNote">백분위 산출 전 · '+esc(short.join('　'))+'</p>':'')+
    '<p class="qpNote">당일을 제외한 최근 최대 252거래일 중 관측값이 5개 이상인 지표만 비교합니다. 동률은 절반을 반영합니다. '+(pending.length?'이동평균선 '+pending.join('·')+'일은 종목별 연속 시세 확보 후 표시합니다.':'')+'</p>')
}
function focusView(m){
  const parts=[]
  if(m.leaders?.length)parts.push(card(title('시장 수익률 기여도','전일 시총 비중 × 등락률')+
    grid(['종목','방향','기여도'],m.leaders.map(r=>[esc(r.name),r.impact>0?'상승 기여':'하락 기여',signed(r.impact*100,'%p',3)]))))
  if(m.surges?.length)parts.push(card(title('거래대금 급증','직전 20거래일 평균 대비')+
    grid(['종목','거래대금 배율'],m.surges.map(r=>[esc(r.name),number(r.multiple,1)+'배']))+
    '<p class="qpNote">당일 100억 원 이상, 직전 20일 거래대금이 각각 양수인 종목 중 평균의 2배 이상인 상위 6개입니다.</p>'))
  const notices=m.disclosures?.length?card(title('주요 공시',esc(m.disclosureThrough)+' 접수분까지')+
    '<div class="qpEvents">'+m.disclosures.map(r=>'<div><b>'+esc(r.name)+'</b>'+anchor(r.label,r.url)+'</div>').join('')+'</div><p class="qpNote">DART 원문으로 연결합니다. 시세 기준일과 다를 수 있습니다.</p>'):''
  return (parts.length===2?'<div class="qpPair">'+parts.join('')+'</div>':parts.join(''))+notices
}
function boardView(rows=[]){
  if(!rows.length)return ''
  const asOf=rows.at(-1).month
  const horizons=[['1M',1],['3M',3],['6M',6],['YTD',+asOf.slice(5)],['1Y',12]]
  const serial=x=>Number(x.month.slice(0,4))*12+Number(x.month.slice(5))
  const periods=horizons.filter(([,n])=>n<=rows.length&&rows.slice(-n).every((x,i)=>serial(x)===serial(rows.at(-1))-n+1+i&&finite(x.kospi)&&finite(x.kosdaq)))
  if(!periods.length)return ''
  const perf=(id,n)=>rows.slice(-n).reduce((a,x)=>a*(1+x[id]),1)-1
  return card(title('유가증권시장과 코스닥 비교',esc(asOf)+' 월말 · 가격수익률')+
    grid(['시장',...periods.map(p=>p[0])],[
      ['코스피',...periods.map(([,n])=>signed(100*perf('kospi',n)))],
      ['코스닥',...periods.map(([,n])=>signed(100*perf('kosdaq',n)))],
      ['코스닥 − 코스피',...periods.map(([,n])=>signed(100*(perf('kosdaq',n)-perf('kospi',n)),'%p'))]])+
    '<p class="qpNote">각 시장 월간 수익률을 복리로 계산했습니다. 업종별 순위는 거래일별 업종 분류나 공개 지수 이력을 확보한 뒤 제공합니다.</p>')
}
const credit=()=>'<div class="qpFoot">자료 '+anchor('한국주식데이터(aikstockdata.com)','https://aikstockdata.com/terms')+' · 원천 금융감독원 DART · 금융위원회 공공데이터포털 · 비영리 이용 / '+anchor('한국은행 ECOS','https://ecos.bok.or.kr/')+' · 금융투자협회 / '+anchor('OECD, Composite Leading Indicators','https://data-explorer.oecd.org/')+' · 조회 '+time(data.checkedAt)+'<br>Board of Governors of the Federal Reserve System (US), U.S. Bureau of Labor Statistics, Federal Reserve Bank of Chicago (NFCI) and U.S. EIA via FRED®, Federal Reserve Bank of St. Louis. This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis. '+anchor('이 서비스를 이용하면 FRED® API 이용약관에 동의합니다.','https://fred.stlouisfed.org/docs/api/terms_of_use.html')+'</div>'
function marketView(){
  const {market:m,macro}=data
  if(!m?.metrics)return '<p class="qpHint">검증된 종가 수신 후 시장 분석을 표시합니다.</p>'
  const {metrics:q,brief:b,history:h}=m
  const breadth=controls.breadth,cap=controls.concentration
  const heading=!finite(q.exTop10)?'시장 등락과 시가총액 집중도':q.vw>0&&q.exTop10<=0?'상위 10종목이 주도한 상승':q.vw>0&&q.breadth>.5&&q.exTop10>0?'상위 10종목 밖으로도 확산된 상승':q.decline>.5&&q.exTop10<0?'시장 전반에 걸친 하락':'종목별 방향이 엇갈린 시장'
  const foreign=(macro?.risk||[]).filter(r=>['DGS10','DEXKOUS','DCOILWTICO'].includes(r.id)&&finite(r.change))
    .map(r=>r.label+' '+number(r.change,2,true)+r.changeUnit+' ('+r.date.slice(5)+')')
  const takeaways=[b.domestic,b.rotation,foreign.length?'직전 대비 '+foreign.join(' · '):''].filter(Boolean)
  const first='<div class="qpLead">'+card('<div class="qpStamp"><b>'+(b.slot==='closing'?'CLOSING BRIEF':'MORNING BRIEF')+'</b> '+esc(b.date)+' · '+(b.provisional?'잠정 · ':'')+esc(m.asOf)+' 종가'+(m.stale?' · 지연':'')+'</div>'+briefing(m,macro,heading),'qpBrief')+
    '<div class="qpSide">'+regimes(macro)+'<div class="qpStatus">'+esc(state())+'<a href="#explorer">종목 탐색 ↓</a></div></div></div>'
  const periods=[['5','1주'],['21','1개월'],['63','3개월'],['126','6개월'],['252','1년']].filter(([n])=>+n<h.length)
  periods.push([String(h.length),'전체'])
  const chartHead='<div class="qpBar"><h2>시장 내부 강도</h2><small>'+esc(m.asOf)+' · 코스피·코스닥 '+number(q.n,0)+'종목</small>'+buttons('period',periods,String(Math.min(+controls.period,h.length)))+'</div>'
  const choices=[['breadth','상승 비율'],['ad','등락주선'],['ma20','20일선 위'],['ma60','60일선 위'],['ma200','200일선 위']].filter(([k])=>finite(q[k]))
  const changes=[finite(h.at(-2)?.breadth)&&h.at(-2).date===q.baseDate?'1일 '+pp(q.breadth-h.at(-2).breadth):'',finite(q.breadth5)?'1주 '+pp(q.breadth5):'',finite(q.breadth21)?'1개월 '+pp(q.breadth21):''].filter(Boolean).join(' · ')
  const left=card(title('시장 확산',buttons('breadth',choices,breadth))+
    '<div class="qpBig">'+(breadth==='ad'?number(q.ad,0):pct(q[breadth],1))+'<small>'+(breadth==='ad'?'누적 순상승 종목 수':breadth==='breadth'?changes:'대상 '+number(q[breadth+'N'],0)+'종목')+'</small></div>'+
    pathChart(h,breadth,breadth==='ad'?v=>number(v,0):v=>pct(v,1),'var(--accent)')+
    block([unit('상승',number(q.up,0)+' · '+pct(q.breadth,1),'qpUp'),unit('보합',number(q.flat,0)),unit('하락',number(q.down,0)+' · '+pct(q.decline,1),'qpDown'),unit('중앙값',rate(q.median),paint(q.median))]),'qpBreadth')
  const n=cap.slice(3),contribution=q[n==='10'?'contribution':'contribution'+n],ex=q['exTop'+n]
  const caps=[['top2','상위 2'],['top5','5'],['top10','10']].filter(([k])=>finite(q[k]))
  const exposure=[finite(q.vw)?unit('시총가중',rate(q.vw),paint(q.vw)):'',finite(q.ew)?unit('동일가중',rate(q.ew),paint(q.ew)):'',
    finite(contribution)?unit('상위 '+n+' 기여',pp(contribution)):'',finite(ex)?unit(n+'종목 제외',rate(ex)):''].filter(Boolean)
  const right=card(title('시가총액 집중도',buttons('concentration',caps,cap))+
    '<div class="qpBig">'+pct(q[cap],1)+'<small>상위 '+n+'종목 시총 비중</small></div>'+
    pathChart(h,cap,v=>pct(v,1),'var(--phase-recovery)')+
    (exposure.length?block(exposure):muted('전일 시총 대조 후 가중 수익률을 표시합니다.')))
  const levels=[['위험 평균 Z',q.riskZ,x=>number(x,2,true)],['연율 변동성',q.volatility,x=>pct(x,1)],['등락률 표준편차',q.dispersion,pct],['거래대금 상위 10',q.turnoverTop10,x=>pct(x,1)],['52주 신고가',q.high52Count,x=>number(x,0)+'개'],['52주 신저가',q.low52Count,x=>number(x,0)+'개']]
  const risk=card(title('시장 위험 지표','가격수익률 · 자체 산출')+
    block(levels.filter(([,v])=>finite(v)).map(([name,v,fmt])=>unit(name,fmt(v))))+
    '<p class="qpCall">'+esc(b.tactical)+'</p>'+(takeaways.length?'<p class="qpNote">'+esc(takeaways.join('　'))+'</p>':'')+
    '<details><summary>산식과 표본 범위</summary><p>시장 수익률은 전일 시가총액 확인 종목 '+number(q.matched,0)+'개 기준입니다. 상위 종목 제외 시 나머지 비중을 다시 100%로 조정합니다. 공식 지수와 다를 수 있습니다. 등락주선은 '+esc(q.adSince)+'부터 상승 종목 수에서 하락 종목 수를 뺀 값의 누적입니다.</p><p>위험 평균 Z는 5일 시총가중 변동성, 종목 간 등락률 표준편차, 상승 비율의 음수, 상위 10개 비중을 각각 20거래일로 표준화해 25%씩 합산합니다. 연율 변동성은 20일 표준편차 × √252입니다.'+(q.universe52?' 52주 종가 고저가 집계는 코넥스 포함 '+number(q.universe52,0)+'종목 기준이며 체결이 있고 200일 이상 이력이 있는 종목을 셉니다.':'')+'</p></details>')
  const {weight:w,term}=controls
  const all=stylePerformance(m.styles,w,term).filter(s=>s.id!=='market')
  const styles=all.filter(s=>finite(s.values[term])&&s.rows.at(-1)?.date===m.asOf)
  const spreads=publicPairs(m.styles,w).filter(p=>p.long!=='weak'&&p.rows.at(-1)?.date===m.asOf).map(p=>({
    label:p.label,items:spreadPerformance(p.rows)
  }))
  const available=['1D','1W','1M','3M','6M','YTD','1Y'].filter(t=>all.some(s=>finite(s.values[t])))
  const bars=styles.map(s=>{
    const v=s.values[term],mx=Math.max(.001,...styles.map(z=>Math.abs(z.values[term])))
    return '<div class="qpRow"><span>'+esc(s.label)+'</span><div><i style="width:'+Math.abs(v)/mx*49+'%;'+(v<0?'right':'left')+':50%;background:var(--'+(v<0?'down':'up')+')"></i></div><b class="'+paint(v)+'">'+rate(v)+'</b></div>'
  }).join('')
  const rotation=card(title('한국 스타일',buttons('term',available.map(k=>[k,k]),term))+'<div class="qpRotation">'+(bars||muted('연속 시세를 확인하고 있습니다.'))+'</div><a href="/styles.html">기간별 성과와 로테이션 →</a>')
  const spreadTerms=[...new Set(['1D','1W',term])].filter(t=>spreads.some(s=>finite(s.items.find(i=>i.term===t)?.r)))
  const rows=spreads.flatMap(s=>{
    const values=spreadTerms.map(t=>s.items.find(i=>i.term===t)?.r)
    return values.length&&values.every(finite)?[[esc(s.label),...values.map(v=>signed(v*100))]]:[]
  })
  const factor=card(title('팩터 로테이션','롱 − 숏 · 비용 전')+(rows.length?grid(['자체 팩터',...spreadTerms],rows):muted('공통 시세 확인 중'))+
    '<p class="qpNote">일별 롱·숏 수익률 차이를 복리로 누적합니다. 공통 기간만 비교하며 단기 반전은 모멘텀과 방향이 반대라 제외했습니다. 규모는 소형주 매수·대형주 매도이며 공식 SMB와 다릅니다.</p><a href="/factors.html">팩터 성과와 기여도 →</a>','qpFactorRotation')
  const previous=h.at(-2)
  const gap=r=>finite(r?.ew)&&finite(r?.vw)?r.ew-r.vw:null
  const shift=previous?.date===q.baseDate&&finite(gap(previous))&&finite(gap(q))?' · 전일 대비 '+pp(gap(q)-gap(previous)):''
  const difference=finite(gap(q))?'<p class="qpGap">동일가중 − 시총가중 <b class="'+paint(gap(q))+'">'+pp(gap(q))+'</b>'+shift+'</p>':''
  const calendar=b.events?.length?card(title('주요 경제 일정','미국 현지 예정일')+'<div class="qpEvents">'+b.events.map(e=>'<div><b>'+esc(e.date.slice(5).replace('-','.'))+'</b>'+anchor(e.label,e.url)+'</div>').join('')+'</div>'):''
  return first+chartHead+'<div class="qpPair">'+left+right+'</div>'+difference+'<div id="qpDistribution">'+distributionView(m)+'</div>'+risk+
    '<div class="qpBar"><h2>스타일과 팩터</h2>'+buttons('weight',[['vw','시가총액가중'],['ew','동일가중']],w)+'</div><div class="qpPair">'+rotation+factor+'</div>'+
    boardView(m.indexMonths)+focusView(m)+breadthTable(h)+riskView(macro?.risk)+calendar+credit()
}
const actionURL='https://github.com/wjdqlsl7794-boop/quant-insight/actions'
let jobs
function jobView(){
  const states={success:'성공',failure:'실패',cancelled:'취소',timed_out:'시간 초과',skipped:'건너뜀',in_progress:'실행 중',queued:'대기',waiting:'대기'}
  const runs=(jobs?.runs||[]).filter(x=>Number.isSafeInteger(x.id))
  const published=jobs?.published
  return card(title('서버 자동화',anchor('GitHub Actions',actionURL+'/workflows/port-refresh.yml'))+
    '<p class="qpNote">평일 한국시간 06:30 해외·거시 점검, 07:00 장전 브리핑, 15:45 종가 확인. 16:15 · 17:00 · 18:00 · 18:45 재검증. 국내 시세는 다음 영업일 제공 기준이며 휴장일에는 마지막 종가를 유지합니다.</p>'+
    (published?'<p class="qpCall">최근 게시본　'+esc(published.id)+' KST · '+esc(published.asOf)+' 종가 · 집계 '+time(published.checkedAt)+'</p>':'')+
    (runs.length?grid(['실행 번호','요청 시각','방식','작업 결과'],runs.slice(0,8).map(x=>[anchor('#'+x.id,actionURL+'/runs/'+x.id),time(x.at),x.event==='schedule'?'예약':'수동',esc(states[x.status]||'확인 중')]))+'<p class="qpNote">비공개 시세 점검도 포함한 워크플로 실행 기록입니다. 개별 작업 성공과 새 종가 게시는 구분합니다.</p>':
    '<p class="qpNote">'+(jobs?'실행 기록은 GitHub Actions에서 확인할 수 있습니다.':'서버 실행 이력을 확인하고 있습니다.')+'</p>'))
}
function registry(){
  const {market,macro,logs}=data
  const permissions={'attribution':'출처 표기','derived-only':'가공 결과','validation-only':'검산 전용'}
  const providers=(macro?.providers||[]).filter(p=>p.asOf&&p.coverage>0)
  const issues=(macro?.providers||[]).filter(p=>!p.asOf||!p.coverage)
  const observed=providers.map(p=>[anchor(p.source,p.url),esc(p.label),esc(p.id),esc(p.asOf),number(p.coverage,0),esc(status[p.status]||p.status),esc(p.lag||'공급원 기준'),esc(permissions[p.permission]||p.permission||'원문 확인')])
  observed.unshift([anchor('한국주식데이터',market.url),'시장·스타일','AIK',esc(market.asOf),number(market.metrics.n,0),market.stale?'시차 확인':'정상','T+1','비영리·출처'])
  const checks=(logs||[]).filter(x=>x.krId==='KR_PUBLIC_REGIME_V2')
  const records=checks.length?grid(['회차 KST','집계 시작','종가','종목','추가 일수','정상 공급','시장','한국','미국','수정 월','시도','소요'],[...checks].reverse().slice(0,12).map(x=>[
    esc(x.id),time(x.checkedAt),esc(x.asOf),number(x.n,0),number(x.added,0),number(x.sourceOk,0)+' / '+number(x.sourceTotal,0),esc(status[x.market]||x.market),esc(status[x.kr]||x.kr),esc(status[x.us]||x.us),number(x.revisions,0),number(x.attempt,0),number(x.durationMs/1000,1)+'초'])):
    '<p class="qpNote">새 모형으로 집계된 이력부터 표시합니다. 현재 확인 시각 '+time(data.checkedAt)+'</p>'
  const errors=checks.filter(x=>x.errors?.length)
  const diagnostics=errors.length?'<details><summary>공급원 지연 및 오류 기록</summary>'+grid(['회차','코드 · 상태'],errors.reverse().slice(0,12).flatMap(x=>x.errors.map(([id,s])=>[esc(x.id),esc(id)+' · '+esc(status[s]||s)])))+'</details>':''
  const available=providers.filter(p=>p.lastSuccessAt)
  const auth=available.length?'<details><summary>인증 방식과 최종 수신 시각</summary>'+grid(['코드','수신','주기','인증','이용 조건'],available.map(p=>[anchor(p.id,p.endpoint),time(p.lastSuccessAt),esc(p.frequency||'공급원 기준'),esc(p.auth==='none'?'공개':p.auth||'원문 확인'),esc(p.license||'원문 확인')]))+'</details>':''
  return card(title('공개 연구 데이터 현황',esc(state()))+grid(['공급원','자료','코드','관측일','관측 수¹','상태','공표','공개 범위'],observed)+
    '<p class="qpNote">¹ 시계열 관측 수, AIK는 시장 종목 수입니다. 관측일과 실제 공표일은 다릅니다. 허용된 가공 결과만 보관합니다.</p>'+
    (issues.length?'<details><summary>미수신 및 선택 자료 '+issues.length+'건</summary>'+grid(['공급원','자료','코드','상태'],issues.map(p=>[anchor(p.source,p.url),esc(p.label),esc(p.id),esc(status[p.status]||'확인 중')]))+'</details>':'')+auth+
    '<p class="qpNote">KRX 지수·ETF는 관리자 전용입니다. KoreaFactors는 자동 수집과 재배포 승인 전까지 원문을 연결합니다. 네이버·Yahoo는 원문 링크만 제공합니다.</p>')+
    '<div id="qpJobs">'+jobView()+'</div>'+card(title('분석 집계 기록','서버 조회와 예약 호출 모두 포함')+records+diagnostics+'<p class="qpNote">회차별 마지막 집계 기준입니다. 추가 일수는 이전 저장본에 없던 거래일 수, 정상 공급은 시계열 중 지연 없이 수신한 건수입니다. 같은 회차 내 재시도는 한 줄에 합산합니다.</p>')+credit()
}
async function loadJobs(){
  if(!$('#qpRegistry'))return
  try{
    const r=await fetch('/api/edition?runs=1',{credentials:'omit',signal:AbortSignal.timeout(20000)})
    const result=r.ok?await r.json():null
    jobs=Array.isArray(result?.runs)?result:{}
  }catch{jobs={}}
  if($('#qpJobs'))$('#qpJobs').innerHTML=jobView()
}
function render(){
  if($('#qpHome')){$('#qpHome').innerHTML=marketView();requestDistribution()}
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
  loadJobs()
  render()
  if(!done)read('/api/edition').then(x=>{
    if(!done&&x.checkedAt>data.checkedAt&&x.market.asOf>=data.market.asOf){
      data={...x,warning:'ARCHIVE'}
      document.dispatchEvent(new CustomEvent('qp-edition',{detail:data}))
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
    if(data.market.indexMonths?.length&&!next.market.indexMonths?.length)next.market.indexMonths=data.market.indexMonths
    data=next;rememberPublic(data)
    document.dispatchEvent(new CustomEvent('qp-edition',{detail:data}))
  }catch{failed=true}
  finally{busy=false;done=true;render()}
}
// Seven-point bulletin, computed from the same edition as the panels.
// The headline and next-session watch conditions are rules, not trade signals.
function briefing(m,macro,headline){
  const q=m.metrics,prior=m.history.at(-2)
  const previous=prior?.date===q.baseDate?prior:null
  const daily=stylePerformance(m.styles,'vw','1D')
    .filter(s=>s.id!=='market'&&s.rows.at(-1)?.date===m.asOf&&finite(s.values['1D']))
  const regime=koreaModel(macro)?.series
  const latest=regime?.at(-1),past=regime?.at(-2)
  const moves=['breadth','top10','turnoverTop10'].flatMap((key,i)=>
    finite(q[key])&&finite(previous?.[key])?[['상승 비율','시총 상위 10 비중','거래대금 상위 10 비중'][i]+' '+pp(q[key]-previous[key])]:[])
  const timeSeries=latest?[past,latest].filter(Boolean).map(r=>r.month+' '+(phases[r.regime]||'판정 보류')).join(' → '):'공통월 대기'
  const points=[
    ['핵심 지표','시총가중 '+rate(q.vw)+' · 상승 비율 '+pct(q.breadth,1)+' · 시총 상위 10종목 제외 '+rate(q.exTop10)],
    ['전일 대비',moves.join(' · ')||'직전 거래일 수치 대조 중'],
    ['스타일',daily.slice(0,2).map(r=>r.label+' '+rate(r.values['1D'])).join(' · ')+(daily.length?' (시총가중 상위)':'종가 대조 중')],
    ['한국 국면',timeSeries+' · 월간 개정치'],
    ['위험','종목 간 표준편차 '+pct(q.dispersion)+' · 시장 연율 변동성 '+pct(q.volatility,1)],
    ['다음 거래일','상승 종목이 50%를 넘고, 시총 상위 10종목을 제외해도 플러스인지 확인']
  ]
  return '<h2>'+esc(headline)+'</h2><ol>'+points.map(([label,line])=>'<li><b>'+esc(label)+'</b><span>'+esc(line)+'</span></li>').join('')+
    '</ol><div class="qpCall">종가 기준 규칙형 요약 · 제목과 점검 조건은 해석입니다. 업종 기여도·투자자별 순매매·미국발 전이 효과는 자료 부족으로 판단을 보류합니다.</div>'
}

let detailData,detailPending=false,detailUnavailable=false
async function requestDistribution(){
  const m=data.market
  if(!$('#qpHome')||location.hash!=='#market'||!m?.metrics||detailPending||
      detailData?.asOf===m.asOf&&detailData.distribution.total===m.metrics.n)return
  detailPending=true
  try{
    const tape=buildTape((await loadPrices()).days),market=data.market
    detailData=marketDetail(tape,market.asOf,market.metrics.n)
  }catch{detailData=null}
  finally{
    detailPending=false
    detailUnavailable=!detailData
    const el=$('#qpDistribution')
    if(el)el.innerHTML=distributionView(data.market)
  }
}
function distributionView(m){
  const q=m.metrics,ready=detailData?.asOf===m.asOf&&detailData.distribution.total===q.n
  const d=ready?detailData:null
  const labels=title('종목 등락률 분포','코스피·코스닥 · 단위 %')
  let histogram=muted(detailUnavailable?'종가 표본을 대조할 수 없어 분포를 보류했습니다.':'종목별 수익률을 확인하고 있습니다.')
  if(d){
    const largest=Math.max(...d.distribution.bins.map(x=>x.ratio),...(d.prior?.bins||[]).map(x=>x.ratio))
    histogram='<div class="qpBins" role="list">'+d.distribution.bins.map(({label,n,ratio},i)=>{
      const prior=d.prior?.bins[i]
      const bar=(r,cls)=>'<i class="'+cls+'" style="height:'+100*r/largest+'%"></i>'
      const note=number(n,0)+'종목'+(prior?' · 전일 '+pct(prior.ratio,1)+' · 증감 '+pp(ratio-prior.ratio):'')
      return '<div role="listitem" title="'+esc(note)+'" aria-label="'+esc(label+' 구간 '+pct(ratio,1)+' '+note)+'"><b>'+pct(ratio,1)+'</b><div>'+
        (prior?bar(prior.ratio,'qpPrior'):'')+bar(ratio,i===4?'':i<4?'qpDown':'qpUp')+'</div><small>'+label+'</small><span>'+number(n,0)+'</span></div>'
    }).join('')+'</div><p class="qpNote">'+number(q.n,0)+'종목 · '+(d.prior?'회색은 전일 비중입니다. ':'')+'경계값은 절대 등락률이 큰 쪽에 포함합니다.</p>'
  }
  const rows=[]
  function extremes(period,high,low,n,ph,pl){
    if(!finite(high)||!finite(low)||!(n>0))return
    const show=(r,prev)=>pct(r,2)+(finite(prev)?'<small class="'+paint(r-prev)+'">'+pp(r-prev)+'</small>':'')
    rows.push([period,number(n,0),show(high,ph),show(low,pl)])
  }
  if(d?.breakout)extremes('20일',d.breakout.highRate,d.breakout.lowRate,d.breakout.total,d.previous?.highRate,d.previous?.lowRate)
  const yesterday=m.history.at(-2)
  const p=yesterday?.date===q.baseDate?yesterday:null
  extremes('52주',q.high52,q.low52,q.universe52,p?.high52,p?.low52)
  const bands=title('신고가와 신저가','종가 기준 · 전일 대비 증감')+(rows.length?grid(['기준','표본','신고가','신저가'],rows):muted('유효 종가 확인 중'))+
    '<p class="qpNote">20일은 직전 20거래일의 최고·최저 종가를 돌파한 거래 종목입니다. 52주는 코넥스를 포함한 공급원 집계입니다. 두 표본은 다르며 기업행동으로 왜곡될 수 있습니다.</p>'
  return '<div class="qpPair">'+card(labels+histogram)+card(bands,'qpExtremes')+'</div>'
}


if(location.protocol!=='file:'&&!location.pathname.startsWith('/admin')){
  if($('#qpGraphs'))import('./macro-desk.js').then(({macroDesk})=>{drawModels=macroDesk;drawModels($('#qpGraphs'),data)})
  $('#qpHome')?.addEventListener('click',e=>{
    const b=e.target.closest('[data-switch]')
    if(b){controls[b.dataset.switch]=b.dataset.choice;render()}
  })
  $('#qpRefresh,#refresh')?.addEventListener('click',refresh)
  if($('#qpHome'))globalThis.addEventListener?.('hashchange',requestDistribution)
  rememberPublic(initial)
  refresh()
  setInterval(()=>{if(!document.hidden)refresh()},900000)
}
