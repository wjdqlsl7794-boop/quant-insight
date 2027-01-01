import {weighting,concentrationOf} from './basket-v8.js'
import {loadPrices,loadHistory} from './price-cache.js'
import {screenV6,cutsV6 as screenCuts,factorsV9 as screenFactors,factorsV6,longRiskV6 as isLongRisk,financialV6 as financial,definitionsV6 as definitions,singleV6} from './screen-v6.js'
import {sectorMap} from './sector-map.js'
import {riskBundle} from './risk-snapshot.js'
import {readRoute,saveRoute,routeLink} from './route-v5.js'
import {buildTape,stockScreen,stockPairs,percentileMap,trailingReturn,detailHistory,knownFiling} from './stock-engine.js'
import {safe,tone,signed,percent,plot,buttons} from './terminal-chart.js'

const root=document.querySelector('#stocks')
const progress=document.querySelector('#progress')
const refresh=document.querySelector('#refresh')
const params=new URLSearchParams(location.search),route=readRoute()
const choices=(k,a)=>a.includes(params.get(k)??route[k])?params.get(k)??route[k]:a[0]
const initial=(k,d)=>route[k]!=null&&Number.isFinite(+route[k])&&+route[k]>=0?+route[k]:d
const neutralWeights={value:25,growth:25,quality:25,momentum:25}
const state={
  weights:route.weights??{...neutralWeights},
  market:choices('market',['ALL','KOSPI','KOSDAQ']),factor:choices('factor',screenFactors),
  cut:choices('cut',screenCuts),w:choices('w',['cap10','cap5','vw','ew','score']),side:choices('side',['both','long','short']),
  size:choices('size',['ALL','large','mid','small']),scope:route.scope==='sector'&&route.sector&&route.sector!=='ALL'?'sector':'market',sector:route.sector||'ALL',type:choices('type',['common','preferred','reit']),
  minCap:initial('minCap',1e11),minValue:initial('minValue',1e9),minRatio:Math.min(1,initial('minRatio',.95)),
  maxCap:params.get('pool')==='public'?undefined:initial('maxCap',undefined),maxValue:params.get('pool')==='public'?undefined:initial('maxValue',undefined),version:'v6',quintile:'1',
  date:route.date||params.get('date'),metric:'vol',hist:'score',sort:'rank',direction:1
}
const savedSort='quantport.stock.sort.v6'
try {
  const old=JSON.parse(sessionStorage.getItem(savedSort))
  if(old&&/^[a-zA-Z]{1,15}$/.test(old.sort)&&[-1,1].includes(old.direction)){state.sort=old.sort;state.direction=old.direction}
}catch{}
const live=()=>state.version==='v6'
const cutNames={base:'상하위 20% · L/S',quintiles:'5분위 전체 비교',top10:'Top 10 / Bottom 10',all:'유효 종목 전체',long20:'Long only · 상위 20%',long10:'Top 10 매수',top20:'Top 20 매수',top30:'Top 30 매수',top50:'Top 50 매수',bottom10:'Bottom 10 매수',bottom20:'Bottom 20 매수'}
const isTop=()=>live()&&['top10','long10','top20','top30','top50','bottom10','bottom20'].includes(state.cut)
const isGroup=()=>live()&&state.cut==='quintiles'
const currentRoute=()=>Object.fromEntries(['date','market','factor','cut','w','weights','sector','scope','size','minCap','minValue','minRatio','maxCap','maxValue','type'].map(k=>[k,state[k]]))
const rawValue=(factor,x)=>!num(x)?'산출 보류':factor==='small'?cap(x):(['finance9','broad9','sector9','lowBeta','highBeta','quality','growth','value','composite','qualityValue','qualityMomentum','defensive'].includes(factor))?signed(x,3):percent(x)+(['improve9','leverage9'].includes(factor)?'p':'')
const initialScreen=()=>Object.assign(state,{weights:{...neutralWeights},market:'ALL',scope:'market',factor:'momentum',cut:'base',side:'both',w:'cap10',sector:'ALL',size:'ALL',type:'common',
  minCap:1e11,minValue:1e9,minRatio:.95,maxCap:undefined,maxValue:undefined,date:tape.at(-1).date,version:'v6',quintile:'1',sort:'rank',direction:1})
let financials=null,sectors={},financeStatus='',full=false
const fmt=new Intl.NumberFormat('ko-KR')
const num=Number.isFinite
const count=x=>fmt.format(x)
const total=a=>a.reduce((s,x)=>s+x,0)
const percentage=(x,d=1)=>num(x)?(x*100).toFixed(d)+'%':'자료 부족'
const weight=x=>x&&x<.000001?'&lt;0.0001%':percentage(x,x&&x<.0001?4:2)
const bp=x=>!num(x)?'미집계':!x?'0.00':Math.abs(x)<1e-8?(x>0?'+':'−')+'&lt;0.0001':signed(x*10000,Math.abs(x)<1e-6?4:2)
const cap=v=>v>=1e12?(v/1e12).toFixed(2)+'조':count(Math.round(v/1e8))+'억'
const score=(k,v)=>!num(v)?'자료 부족':k==='cap'?cap(v):k==='z'?signed(v):k==='beta'?v.toFixed(2):k==='trend'?percent(v):percentage(v,2)
const keys={cap:'시총',trend:'모멘텀',vol:'변동성',beta:'베타',turnover:'회전율'}
const textTone=(v,s)=>'<span class="'+tone(v)+'">'+s+'</span>'
const choose=(id,label,list,current)=>'<label><span>'+label+'</span><select data-select="'+id+'" aria-label="'+label+'">'+
  list.map(([k,v])=>'<option value="'+safe(k)+'" '+(current===k?'selected':'')+'>'+safe(v)+'</option>').join('')+'</select></label>'
const label=side=>side==='long'?'Long':'Short'
const colored=side=>side==='long'?'var(--chart-ink)':'var(--purple)'
const normalOrder=k=>k==='name'||k==='sector'?1:-1
const rowLink=s=>'<button type="button" data-quote="'+s.code+'" title="'+safe(s.name)+' 상세">'+safe(s.name)+'</button>'
const head=(title,sub='')=>'<div class="termHead"><h2>'+title+'</h2>'+sub+'</div>'
const message=s=>'<p class="stNote">'+s+'</p>'
let tape=[],snapshot,shown,dirty=false,requested=false
let ranks=new Map(),previousScreen=''
const dialog=document.createElement('dialog')
dialog.id='stockDetail'
dialog.setAttribute('aria-labelledby','stockDetailTitle')
document.body.append(dialog)
const body='<div class="termCard stEmpty">전 거래일 구성과 20거래일 가격을 대조하고 있습니다.</div>'
root.innerHTML=body

const masked=()=>live()&&state.scope==='market'&&state.sector!=='ALL'
const scopeLabel=()=>state.scope==='sector'&&state.sector!=='ALL'?safe(state.sector)+' 내 점수':'선택 시장 전체 점수'
const rawFields={
  improvement:'영업이익률 개선',leverage:'성장률 차이',pbr:'PBR',per:'후행 PER',fcfYield:'FCF 수익률',ev:'EV/EBITDA',op:'영업이익 YoY',sales:'매출 YoY',
  roe:'ROE',roa:'ROA',opra:'OP/평균 자산',margin:'영업이익률',cash:'영업현금/자산',debt:'부채비율',assets:'총자산 YoY',
  vol63:'63일 변동성',vol126:'126일 변동성',vol:'252일 변동성',riskN:'관측일',beta:'KOSPI 베타',longTrend:'12−1M',trend:'21일 수익률',
  value:'가치 Z',quality:'퀄리티 Z',growth:'성장 Z',momentum:'단기 강세 Z',bp:'B/P',ep:'E/P'
}
function specificFields(f){
  const value=['pbr','per','fcfYield','ev'],q=['roe','roa','margin','cash','debt']
  const val=['pbr','per','bp','ep','roe']
  const list=({
    finance9:val,broad9:val,sector9:val,sales9:['sales'],op9:['op'],margin9:['margin'],
    improve9:['improvement','margin','sales','op'],leverage9:['leverage','sales','op'],
    value,quality:q,growth:['sales','op'],profitability:['opra','roe','margin'],strength:['debt'],investment:['assets'],aggressive:['assets'],
    qualityValue:[...value,...q],qualityMomentum:['longTrend',...q],composite:[...value,'sales','op',...q,'trend']
  })[f]??(isLongRisk(f)?['beta','vol63','vol126','vol','riskN']:[])
  return list.map(k=>[k,rawFields[k]])
}
const indicator=(k,v)=>!num(v)?'N/A':['per','pbr','ev'].includes(k)?v.toFixed(2)+'배':k==='beta'?v.toFixed(3):k==='riskN'?v+'일':percentage(v,2)+(['improvement','leverage'].includes(k)?'p':'')

function funnel(){
  const c=snapshot.coverage
  const fields=[['시세 단면',c.universe],['선택 시장',c.selected],['분류 범위',c.scope],
    [({common:'보통주',preferred:'우선주',reit:'리츠'})[state.type]+' 후보',c.security],['거래 적격',c.trade],['원자료 충족',c.data],['점수 유효',c.valid]]
  const note=masked()?safe(state.sector)+' 종목 '+snapshot.visible.length+'개를 시장 순위에서 추려 봅니다. 배분 비중은 그대로 유지됩니다.':
    state.scope==='sector'&&state.sector==='ALL'?'섹터를 선택하면 해당 섹터 안에서 점수와 순위를 다시 계산합니다.':''
  return '<section class="stFlow" aria-label="분석 종목 수 변화">'+fields.map(([k,n],i)=>{
    const lost=i?fields[i-1][1]-n:0
    return '<div><span>'+k+'</span><strong>'+count(n)+'</strong>'+(lost?'<small>−'+count(lost)+'</small>':'')+'</div>'
  }).join('')+'</section><div class="stMeasure"><span>'+scopeLabel()+'　·　'+snapshot.signal+' 신호</span>'+
    (snapshot.available?'<span>'+snapshot.groups.map((g,k)=>'Q'+(k+1)+' <b>'+count(g.rows.length)+'</b>').join('　')+'</span>':'')+
    '<details id="stExcluded"><summary>제외 '+count(snapshot.excluded.length)+'개 보기</summary><div></div></details></div>'+
    (note?message(note):'')
}
root.addEventListener('toggle',event=>{
  const pane=event.target
  if(pane.id!=='stExcluded'||!pane.open)return
  const out=pane.querySelector('div')
  if(out.childElementCount)return
  const names=Object.entries(snapshot.reasonCounts).map(([k,n])=>[k,k+' ('+count(n)+')'])
  out.innerHTML=choose('reason','제외 사유',[['ALL','전체 사유'],...names],'ALL')+
    message('선택한 분류 범위 · 사유 중복 가능 · '+snapshot.signal)+'<div class="stExcludedRows"></div>'
  const selector=out.querySelector('select')
  const update=()=>{
    const rows=snapshot.excluded.filter(r=>selector.value==='ALL'||r.reasons.includes(selector.value))
    out.querySelector('.stExcludedRows').innerHTML=rows.map(r=>'<div><b>'+safe(r.name)+' '+r.code+'</b><span>'+safe(r.reasons.join(' · '))+'</span></div>').join('')||'제외 종목 없음'
  }
  selector.onchange=update
  update()
},true)
function checks(){
  if(!live())return ''
  const notes=[],values=snapshot.groups.map(g=>g.impact)
  if(snapshot.eligible<100)notes.push('유효군 100개 미만')
  if(snapshot.groups.some(g=>g.rows.length<20))notes.push('분위당 20개 미만 · 분산 한계')
  if(shown.some(g=>g.visible.length<5))notes.push('표시 가능 종목 5개 미만')
  const tail=Math.max(...shown.map(g=>g.maxWeight))
  if(tail>.10000001)notes.push('최대 비중 '+weight(tail)+' · 집중 주의')
  const read=v=>num(v)?textTone(v,percent(v)):'집계 보류'
  const mono=values.every(num)?values.slice(0,-1).filter((x,i)=>x>values[i+1]).length:null
  return '<div class="stLegs"><span>Q1 매수　'+read(values[0])+'</span><span>Q5 매수　'+read(values[4])+
    '</span><span>Q5 이론 매도　'+read(num(values[4])?-values[4]:null)+'</span><span>Q1 − Q5　'+read(num(values[0])&&num(values[4])?values[0]-values[4]:null)+
    '</span><span title="인접한 네 쌍 중 상위 분위 수익률이 하위 분위보다 높은 쌍의 수">인접 분위 순방향　'+(num(mono)?mono+' / 4':'미산출')+'</span></div>'+
    message('당일 5분위 기준 · 개별 Top N 선택과 별도 · 비용 차감 전'+(notes.length?'　|　'+notes.join('　·　'):''))
}
function selectionProof(row){
  const values=specificFields(state.factor).map(([k,name])=>'<div><small>'+name+'</small><strong>'+indicator(k,row[k])+'</strong></div>').join('')
  const f=row.fundamental
  const signals=Object.entries(row.components).map(([k,v])=>safe(rawFields[k]||k).replace(/ Z$/,'')+' Z '+signed(v,3))
  return '<h3>편입 근거　·　'+scopeLabel()+'</h3>'+
    message('시장 '+(row.marketRank?row.marketRank+'위 / '+row.marketN+'개 · Q'+row.marketQ:'순위 미확인')+
      '　/　섹터 '+(row.sectorRank?row.sectorRank+'위 / '+row.sectorN+'개'+(row.sectorQ?' · Q'+row.sectorQ:''):'재산출 표본 부족'))+
    (values?'<div class="stValues">'+values+'</div>':'')+
    (signals.length?message(signals.join('　·　')+'　→　합산 '+signed(row.raw,3)+'　→　선호 Z '+signed(row.score,3)):'')+
    (f?message('<a target="_blank" rel="noopener noreferrer" href="https://dart.fss.or.kr/dsaf001/main.do?rcpNo='+safe(f.receipt)+'">연결 '+safe(f.period)+' 원문 ↗</a>　최종 의존 접수 '+safe(f.filed)+
      '　·　영업이익 '+safe(f.status||'상태 미확인')+'　·　EV/EBITDA는 순차입금·감가상각비 검증 전입니다. FCF 수익률은 보조 지표입니다.'):'')
}
function concentration(){
  return '<div class="stMoves'+(shown.length===1?' stSingle':'')+'">'+shown.map(x=>{
    const map=new Map()
    for(const row of x.rows){
      const k=row.sector||'미분류'
      map.set(k,(map.get(k)||0)+row.weight)
    }
    return '<section class="termCard">'+head(label(x.side)+' 섹터 비중','<small>상위 5개 · 전체 '+map.size+'개</small>')+
      [...map].sort((a,b)=>b[1]-a[1]).slice(0,5).map(([k,w])=>'<div class="stShare"><b>'+safe(k)+'</b><i><em style="background:'+colored(x.side)+';width:'+100*w+'%"></em></i><span>'+weight(w)+'</span></div>').join('')+'</section>'
  }).join('')+'</div>'
}

function options(){
  const dates=tape.slice(1).map(d=>[d.date,d.date]).reverse()
  const legacy=Object.entries(stockPairs).map(([k,v])=>[k,v.name+' · '+(k==='small'?'시총':'20일')])
  const choices=screenFactors.map(k=>[k,definitions[k].name+' · '+definitions[k].en])
  const numeric=(k,title,unit=1e8)=>'<label><span>'+title+'</span><input type="number" min="0" step="any" placeholder="제한 없음" data-threshold="'+k+'" data-unit="'+unit+'"'+
    (k==='minRatio'?' max="100"':'')+' value="'+(num(state[k])?+(state[k]/unit).toFixed(4):'')+'"></label>'
  const names=[...new Set(Object.values(sectors))].filter(Boolean).sort((a,b)=>a.localeCompare(b,'ko'))
  if(state.sector!=='ALL'&&!names.includes(state.sector))names.push(state.sector)
  const heading='<div class="stMeta"><div>'+buttons('version',[['v6','현재 종목 스크리닝'],['v4','기존 20일 기준 비교']],state.version)+'</div>'+
    (live()?'<form class="stLookup" role="search"><input type="search" aria-label="종목별 편입·제외 근거" name="query" autocomplete="off" placeholder="종목명 또는 코드" maxlength="40" required><button type="submit">편입 근거 조회</button></form>':'')+
    '<button data-reset class="stSave">필터 초기화</button></div><div id="stLookupResult" role="status"></div>'
  const only=live()&&(singleV6(state.cut)||isGroup())
  const weights=live()&&state.factor==='composite'?'<form class="stWeights"><div>'+
    Object.entries({value:'가치',growth:'성장',quality:'퀄리티',momentum:'모멘텀'}).map(([k,label])=>
      '<label><span>'+label+' (%)</span><input name="'+k+'" required type="number" min="0" max="100" step="any" value="'+safe(state.weights[k])+'"></label>').join('')+
      '<button type="submit">합성 비중 적용</button></div><p class="stNote" role="status">합계 100% · 네 지표가 모두 확인된 종목만 계산합니다.</p></form>':''
  const filters='<div class="termCard stFilters">'+
    choose('date','성과 기준일',dates,state.date)+
    choose('market','시장',[['ALL','코스피 + 코스닥'],['KOSPI','코스피'],['KOSDAQ','코스닥']],state.market)+
    choose('factor','스타일 · 팩터',live()?choices:legacy,state.factor)+
    (live()?choose('cut','분류',Object.entries(cutNames),state.cut):'')+
    (live()?choose('w','가중 방식',Object.entries(weighting),state.w):'<div><span>가중 방식</span>'+buttons('w',[['vw','시총가중'],['ew','동일가중']],state.w)+'</div>')+
    (only?'':'<div><span>분석 대상</span>'+buttons('side',[['both','전체'],['long','Long'],['short','Short']],state.side)+'</div>')+
    (live()?choose('sector','섹터',[['ALL','전체 섹터'],...names.map(s=>[s,s])],state.sector)+
      choose('scope','분위 기준',[['market','시장 전체 기준'],['sector','섹터 내 재산출']],state.scope)+
      choose('size','시총 분류',[['ALL','규모 전체'],['large','대형주'],['mid','중형주'],['small','소형주']],state.size)+
      choose('type','종목 유형 · 예비 분류',[['common','보통주 후보'],['preferred','우선주 후보'],['reit','리츠 후보']],state.type)+
      '<details class="stLimits" '+(state.open?'open':'')+'><summary>거래 적격성　시총 '+cap(state.minCap)+' 이상 · 일평균 거래대금 '+cap(state.minValue)+' 이상 · 유효일 '+percentage(state.minRatio,0)+' 이상</summary>'+
      '<div>'+numeric('minCap','시총 하한 · 억원')+numeric('maxCap','시총 상한 · 억원')+numeric('minValue','거래대금 하한 · 억원')+numeric('maxValue','거래대금 상한 · 억원')+numeric('minRatio','유효 거래일 · %',.01)+'</div>'+
      message('최근 20거래일을 검사합니다. 유형은 종목명·코드 및 642 업종 인프라 명칭 기반 예비 필터이며 시총은 선택 시장 내 해당 유형의 3분할입니다. 소형주 중 하한에 미달하는 종목은 제외됩니다.')+'</details>':'')+weights+'</div>'
  if(!live())return heading+filters+message('Legacy Short-term Model · 시총 양수 기준으로 거래대금이 0인 종목도 포함됩니다. 위험 지표는 20일 기준이며 현재 장기 신호와 연결하지 않습니다.')
  const d=definitions[state.factor]
  const reasons=Object.entries(snapshot.reasonCounts).sort((a,b)=>b[1]-a[1]).map(([name,n])=>safe(name)+' '+count(n)).join('　·　')
  const risk=isLongRisk(state.factor)?'연구 전용 · '+riskBundle.selectedOn+' 선정 200종목 중 정상 시세 240일 이상. 미수정 종가와 생존편향을 포함하며 선정일 이전 자료는 당시 투자 가능 성과로 사용할 수 없습니다.':''
  const finance=financial(state.factor)?financeStatus:''
  return heading+filters+funnel()+'<div class="stMeta"><details class="stFormula"><summary>산식 확인　'+safe(d.en)+'　·　신호 '+snapshot.signal+'　·　유효 '+count(snapshot.eligible)+'종목</summary>'+
    message(safe(d.meaning)+'　·　'+safe(d.formula)+'　·　'+safe(d.window)+'　·　'+safe(d.direction))+
    message(safe(d.rule)+'　·　'+safe(d.source))+
    message('필수 원지표가 모두 있는 적격군에서 복합 지표의 각 성분과 신규 확정 실적 단일 지표를 양쪽 1% 제한 후 Z로 환산합니다. 최종 선호 Z는 모집단 표준편차로 나눈 방향 조정 점수입니다. 동일 점수의 백분위는 중간값입니다. 동률은 시총 큰 순·코드 순이며 약세·반전·고위험·공격적 투자는 반대 방향의 역순입니다.')+
    message('제외 '+count(snapshot.excluded.length)+'종목 · 사유 중복 가능　'+reasons)+'</details>'+
    '<a href="'+safe(routeLink('/sectors.html',currentRoute()))+'">업종 노출 확인 ↗</a> <a href="/methodology.html#dictionary">방법론 ↗</a></div>'+
    (risk||finance?message([finance,risk].filter(Boolean).join('　·　')):'')+
    (financial(state.factor)?message('연결 기준 재무 단면 · 접수일 이후 정보만 사용합니다. 당시 최초 공표본은 미확인입니다. <a href="/styles.html#valuation">가치·성장·수익성 비교 ↗</a>'):'')
}
function groupPanel(){
  if(!isGroup())return ''
  return '<div class="stQuintiles">'+snapshot.groups.map((g,k)=>'<button data-quintile="'+(k+1)+'" aria-pressed="'+(k+1===+state.quintile)+'">'+
    '<span>Q'+(k+1)+'　'+g.rows.length+'종목'+(masked()?' · 표시 '+g.visible.length:'')+'</span><strong class="'+tone(g.impact)+'">'+(num(g.impact)?percent(g.impact):'집계 보류')+'</strong></button>').join('')+'</div>'+
    message('전체 바스켓의 매수 기준 당일 수익률입니다. Q1은 선호도 상위 20%, Q5는 하위 20%입니다. 각 순번 구간의 중앙을 5등분해 종목 수 차이를 1개 이내로 유지합니다.')
}
function weightReport(){
  const rows=shown.map(x=>{
    const c=concentrationOf(x.rows)
    if(!c)return ''
    const fields=[isGroup()?'Q'+state.quintile:label(x.side),count(c.n),weight(c.peak),weight(c.five),weight(c.ten),c.hhi.toFixed(4),c.effective.toFixed(2),safe(c.leader)+' · '+weight(c.share),weight(c.weight)]
    return '<tr>'+fields.map(s=>'<td>'+s+'</td>').join('')+'</tr>'
  }).join('')
  const rule=state.w==='score'?'선호 Z를 ±3에서 제한한 후 exp로 가중합니다. 매도군·하위 N개·Q4 및 Q5에는 반대 부호를 씁니다.':
    state.w.startsWith('cap')?'개별 상한 도달 시 남는 비중을 미달 종목의 시총에 비례해 반복 배분합니다.':
    state.w==='vw'?'전일 시가총액에 비례합니다.':'방향별 종목 수의 역수로 가중합니다.'
  return '<section class="termCard">'+head('비중 집중도','<small>'+weighting[state.w]+' · 전체 바스켓</small>')+
    '<div class="reportGrid"><table><thead><tr>'+['방향','종목 수','최대','상위 5','상위 10','HHI','유효 종목 수','최대 섹터','비중 합계'].map(s=>'<th scope="col">'+s+'</th>').join('')+'</tr></thead><tbody>'+rows+'</tbody></table></div>'+
    message(rule+' HHI는 개별 비중 제곱합이고 유효 종목 수는 1/HHI입니다. 매도 비중은 절댓값입니다.')+'</section>'
}
function kpis(){
  const both=shown.length===2,impact=both?snapshot.spread:shown[0].impact
  const rows=shown.flatMap(x=>x.rows)
  const leaders=rows.filter(x=>num(x.impact)).sort((a,b)=>Math.abs(b.impact)-Math.abs(a.impact))
  const title=(k,value,sub)=>'<div><span>'+k+'</span><strong>'+value+'</strong><small>'+sub+'</small></div>'
  const daily=r=>num(r)?textTone(r,percent(r)):'집계 보류'
  return '<div class="dailyStrip">'+title(both?'롱숏 수익률':label(shown[0].side)+' 수익률',daily(impact),
    both?'매수 100% · 매도 100%':shown[0].side==='short'?'매도 방향 부호 반영':'매수 방향 성과')+
    (both?shown.map(x=>title(label(x.side)+'　'+snapshot.pair[x.side]+' 기여',num(x.impact)?textTone(x.impact,bp(x.impact)+' bp'):'집계 보류',
      count(x.rows.length)+'종목 · 비중 상위 10개 '+weight(x.topConcentration))).join(''):
    title('전체 바스켓',count(rows.length)+'종목','점수 유효 '+count(snapshot.eligible)+'종목')+
    title('점수 상위 10개 비중',weight(shown[0].topWeight),'해당 바스켓 기준'))+
    (leaders.length?title('기여도 절댓값 최대',rowLink(leaders[0]),label(leaders[0].side)+' · '+textTone(leaders[0].impact,bp(leaders[0].impact)+' bp')):'')+'</div>'
}
function sortRows(rows){
  const {sort,direction}=state
  return [...rows].sort((a,b)=>{
    if(sort==='name'||sort==='sector'){
      if(!a[sort]||!b[sort])return !a[sort]&&!b[sort]?a.rank-b.rank:!a[sort]?1:-1
      return a[sort].localeCompare(b[sort],'ko')*direction||a.rank-b.rank
    }
    if(num(a[sort])!==num(b[sort]))return num(a[sort])?-1:1
    return (a[sort]-b[sort])*direction||a.rank-b.rank
  })
}
function stockList(x){
  const {pair}=snapshot
  const filtered=live()?x.visible:x.rows
  const rows=sortRows(filtered).slice(0,full?filtered.length:10)
  const max=Math.max(...rows.map(r=>Math.abs(r.impact||0)),1e-16)
  const cols=live()?specificFields(state.factor):[]
  const columns=[['rank','순위'],['name','종목명'],...(live()?[['sector','섹터'],['quintile','분위'],['marketRank','시장 순위'],['sectorRank','섹터 순위']]:[]),
    ...(pair.key==='cap'?[]:[['score',pair.metric]]),...(live()?[['raw','원지표'],...cols,['avgValue','평균 거래대금']]:[]),['cap','시총'],
    ['percentile','백분위'],['weight','비중'],['impact','기여 bp'],
    ...(x.daily?[['dailyShift','순위 Δ1D']]:[]),...(x.weekly?[['weeklyShift','순위 Δ1W']]:[]),
    ['r','1D'],...(num(snapshot.benchmark)?[['active','1D 초과']]:[]),
    ...[['week','1W'],['month','1M'],['quarter','3M'],['half','6M'],['ytd','YTD']].filter(([k])=>live()||x.rows.some(s=>num(s[k])))]
  const th=columns.map(([k,h])=>{
    const active=k===state.sort
    return '<th'+(active?' aria-sort="'+(state.direction>0?'ascending':'descending')+'"':'')+'><button data-sort="'+k+'">'+h+
      (active?(state.direction>0?' ↑':' ↓'):' ↕')+'</button></th>'
  }).join('')
  const selected=rows.filter(r=>num(r.impact)).length
  const shift=n=>!num(n)?'<span class="stNew">편입</span>':n===0?'유지':textTone(n,(n>0?'▲ ':'▼ ')+Math.abs(n))
  const ret=v=>num(v)?textTone(v,percent(v)):'N/A'
  const tr=rows.map((s,p)=>{
    const width=Math.abs((s.impact||0)/max)*100
    const entries={...Object.fromEntries(cols.map(([k])=>[k,indicator(k,s[k])])),quintile:'Q'+s.quintile,marketRank:s.marketRank??'N/A',sectorRank:s.sectorRank??'N/A',half:ret(s.half),ytd:ret(s.ytd),rank:state.sort==='rank'?s.rank:p+1,raw:rawValue(state.factor,s.raw),sector:safe(s.sector||'미분류'),avgValue:cap(s.avgValue),name:rowLink(s)+'<small>'+s.code+' · '+s.market+'</small>',cap:cap(s.cap),score:score(pair.key,s.score),
      percentile:(s.percentile*100).toFixed(1)+'%',dailyShift:shift(s.dailyShift),weeklyShift:shift(s.weeklyShift),
      week:ret(s.week),quarter:ret(s.quarter),active:num(s.active)?textTone(s.active,percent(s.active)+'p'):'미수신',
      weight:weight(s.weight),r:num(s.r)?textTone(s.r,percent(s.r)):'미수신',month:ret(s.month),
      impact:'<span class="stBar '+tone(s.impact)+'" style="--portion:'+width+'%">'+bp(s.impact)+'</span>'}
    return '<tr data-code="'+s.code+'">'+columns.map(([k])=>'<td>'+entries[k]+'</td>').join('')+'</tr>'
  }).join('')
  const title='<i class="stDot"></i>'+label(x.side)+' <em>'+pair[x.side]+'</em>'
  return '<section class="termCard stList" data-side="'+x.side+'" style="--leg:'+colored(x.side)+'">'+head(title,'<small>'+(isTop()?x.rows.length+'종목 전략 · 100% · ':'')+rows.length+'개 표시 / 전체 '+count(x.rows.length)+'종목'+
    (filtered.length>10?'　<button class="stSave" data-full>'+(full?'대표 10개':'전체 보기')+'</button>':'')+'</small>')+
    '<div class="scroll reportGrid"><table aria-label="'+label(x.side)+' 대표 종목"><thead><tr>'+th+'</tr></thead><tbody>'+tr+'</tbody></table></div>'+
    (masked()?message(safe(state.sector)+' 해당 '+filtered.length+'종목 · 전체 바스켓 내 기여 '+(num(x.visibleImpact)?bp(x.visibleImpact)+' bp':'집계 보류')):'')+
    message('점수 순 최대 10개 기여 '+bp(x.topImpact)+(num(x.topImpact)?' bp':'')+'　·　전체 바스켓 기여 '+bp(x.impact)+(num(x.impact)?' bp':'')+
      '　·　화면 표시 비중 '+weight(total(rows.map(r=>r.weight)))+'　·　표시 종목 기여 '+
      (rows.length&&selected===rows.length?bp(total(rows.map(r=>r.impact)))+' bp':'가격 검증 보류')+
      (x.matched<x.rows.length?'　·　전체 중 '+(x.rows.length-x.matched)+'종목 미체결·결측 또는 가격 단절 ('+
        x.rows.filter(r=>!num(r.impact)).slice(0,3).map(r=>safe(r.name)).join(', ')+')':''))+'</section>'
}
const text=(x,y,v,align='middle',fill='var(--muted)')=>'<text x="'+x+'" y="'+y+'" text-anchor="'+align+'" fill="'+fill+'">'+safe(v)+'</text>'
const line=(x1,y1,x2,y2,dash=false)=>'<line x1="'+x1+'" y1="'+y1+'" x2="'+x2+'" y2="'+y2+'" stroke="var(--edge)"'+(dash?' stroke-dasharray="4 3"':'')+'/>'
const svg=(name,inner,h=230)=>'<svg class="stFigure" role="img" aria-label="'+name+'" viewBox="0 0 520 '+h+'">'+inner+'</svg>'
const save='<button class="stSave" title="SVG 저장" aria-label="SVG 저장" data-svg>SVG ↓</button>'
function waterfall(){
  if(shown.some(x=>!num(x.impact)))return message('당일 미수신 종목이 있어 합산을 보류했습니다. 전일 비중을 유지합니다.')
  let v=0
  const cols=[]
  for(const x of shown){
    for(const sign of [1,-1]){
      const start=v
      v+=total(x.rows.filter(r=>r.impact*sign>0).map(r=>r.impact))*10000
      cols.push({start,end:v,tag:label(x.side)+' '+(sign===1?'이익':'손실')})
    }
  }
  cols.push({start:0,end:v,tag:'순기여'})
  const lo=Math.min(0,...cols.map(x=>x.end)),hi=Math.max(0,...cols.map(x=>x.end))
  const y=u=>36+144*(hi-u)/(hi-lo||1),dx=500/cols.length
  return svg('전체 종목 손익 기여도',line(8,y(0),512,y(0))+
    cols.map(({start,end,tag},i)=>{
      const x=10+dx*(i+.5),delta=end-start
      const color=i===cols.length-1?'var(--accent)':delta>=0?'var(--up)':'var(--down)'
      return (i>0&&i<cols.length-1?line(x-.7*dx,y(start),x-.30*dx,y(start),true):'')+
        '<rect x="'+(x-.3*dx)+'" y="'+Math.min(y(start),y(end))+'" width="'+(dx*.6)+'" height="'+Math.max(1,Math.abs(y(start)-y(end)))+'" rx="2" fill="'+color+'" opacity=".82"/>'+
        text(x,y(end)+(delta>=0?-9:17),signed(delta,1),'middle',color)+text(x,221,tag)
    }).join(''))
}
function hist(){
  const {key,metric}=snapshot.pair
  const capMode=state.hist==='cap'||key==='cap'
  const xf=r=>capMode?Math.log10(r.cap):r.score
  const vals=shown.flatMap(x=>x.rows.map(xf))
  const lo=Math.min(...vals),hi=Math.max(...vals),step=(hi-lo)/12||1
  const bars=shown.map(x=>{
    const buckets=Array(12).fill(0)
    for(const s of x.rows)buckets[Math.min(11,Math.floor((xf(s)-lo)/step))]+=s.weight
    return {buckets,side:x.side}
  })
  const ymax=Math.max(...bars.flatMap(x=>x.buckets))
  const tick=v=>capMode?cap(10**v):score(key,v)
  let inner=''
  for(let j=0;j<=3;j++){
    const v=ymax*j/3,py=192-162*j/3
    inner+=line(49,py,494,py)+text(43,py+4,percentage(v,0),'end')
  }
  bars.forEach(({buckets,side},j)=>buckets.forEach((value,i)=>{
    if(!value)return
    const h=162*value/ymax
    inner+='<rect x="'+(53+i*37+j*15)+'" y="'+(192-h)+'" width="'+(bars.length===1?28:14)+'" height="'+h+'" fill="'+colored(side)+'" rx="2"><title>'+
      label(side)+' · '+tick(lo+i*step)+' – '+tick(lo+(i+1)*step)+' · '+percentage(value,2)+'</title></rect>'
  }))
  for(const j of (hi===lo?[0]:[0,3,6,9,12]))inner+=text(49+37*j,217,tick(lo+j*step),!j?'start':j===12?'end':'middle')
  return svg((capMode?'전일 시가총액':metric)+'별 바스켓 비중',inner)
}
function scatter(){
  const {key}=snapshot.pair
  const capMode=(state.metric==='cap'&&key!=='cap')||!shown.some(x=>x.rows.some(s=>num(s.vol)))
  const a=shown.flatMap(x=>x.rows).map(s=>({s,x:capMode?Math.log10(s.cap):s.vol,y:capMode?s.score:s.r}))
    .filter(d=>num(d.x)&&num(d.y))
  if(!a.length)return message('비교할 가격 이력이 부족합니다.')
  const minX=Math.min(...a.map(d=>d.x)),maxX=Math.max(...a.map(d=>d.x))
  const minY=Math.min(...a.map(d=>d.y)),maxY=Math.max(...a.map(d=>d.y))
  const pos=(v,lo,hi)=>lo===hi ? .5 : (v-lo)/(hi-lo)
  const x=t=>82+t*414,y=t=>185-t*155
  let content=''
  for(let j=0;j<=4;j++){
    const t=j/4,py=y(t),px=x(t)
    const tx=minX+t*(maxX-minX),ty=minY+t*(maxY-minY)
    content+=line(73,py,503,py)+((maxY===minY&&j!==2)?'':text(64,py+4,score(capMode?key:'trend',ty),'end'))
    if(maxX!==minX||j===2)content+=text(px,213,capMode?cap(10**tx):percentage(tx,2),j===4?'end':'middle')
  }
  if(minY<0&&maxY>0)content+=line(73,y(pos(0,minY,maxY)),503,y(pos(0,minY,maxY)))
  for(const d of a){
    const {s}=d
    content+='<circle data-quote="'+s.code+'" cx="'+x(pos(d.x,minX,maxX)).toFixed(1)+'" cy="'+y(pos(d.y,minY,maxY)).toFixed(1)+'" r="'+(2.2+Math.sqrt(s.weight)*8).toFixed(1)+'" fill="'+colored(s.side)+'" opacity=".59"><title>'+
      safe(s.name)+' · '+(capMode?cap(s.cap):percentage(s.vol,2))+' / '+score(capMode?key:'trend',d.y)+'</title></circle>'
  }
  return svg('바스켓 종목 산점도',content)+message((capMode?'가로 시총 로그 축 · 세로 '+snapshot.pair.metric:live()?'가로 252일 연환산 변동성 · 세로 당일 기초 수익률':'가로 20일 일 변동성 · 세로 당일 기초 수익률')+'　·　'+count(a.length)+'종목')
}

function leaderBars(){
  const sorted=shown.flatMap(x=>x.rows).filter(s=>num(s.impact)).sort((a,b)=>b.impact-a.impact)
  const rows=[...sorted.filter(r=>r.impact>0).slice(0,4),...sorted.filter(r=>r.impact<0).reverse().slice(0,4)]
  if(!rows.length)return message('당일 손익에 기여한 종목이 없습니다.')
  const max=Math.max(...rows.map(r=>Math.abs(r.impact)))||1
  return '<div class="stBars">'+rows.map(s=>{
    const n=Math.abs(s.impact)*50/max
    return '<div><span><b style="color:'+colored(s.side)+'">'+label(s.side)[0]+'</b> '+rowLink(s)+'</span>'+
      '<div class="'+tone(s.impact)+'"><i style="left:'+(s.impact>=0?50:50-n)+'%;width:'+n+'%"></i></div>'+
      textTone(s.impact,bp(s.impact))+'</div>'
  }).join('')+'</div>'
}
function exposures(){
  const matrix=shown.flatMap(x=>sortRows(x.rows).slice(0,10))
  const fields=Object.keys(keys).filter(k=>matrix.some(s=>num(s[k])))
  ranks=new Map(fields.map(k=>[k,percentileMap(snapshot.scores,k)]))
  const rows=matrix.map(s=>{
    const cells=fields.map(k=>{
      const q=ranks.get(k).get(s.code)
      if(!num(q))return '<td class="missing">이력 부족</td>'
      const hue=q>.5?'--chart-ink':'--purple'
      return '<td title="'+score(k,s[k])+'" style="background:color-mix(in srgb,var('+hue+') '+Math.round(Math.abs(q-.5)*88)+'%,var(--card))">'+(q*100).toFixed(1)+'</td>'
    })
    return '<tr data-code="'+s.code+'"><td style="color:'+colored(s.side)+'">'+label(s.side)[0]+'</td><td>'+rowLink(s)+'</td>'+cells.join('')+'</tr>'
  })
  return '<div class="scroll reportGrid stHeat"><table aria-label="종목별 특성 백분위"><thead><tr><th>구분</th><th>종목</th>'+
    fields.map(k=>'<th>'+keys[k]+'</th>').join('')+'</tr></thead><tbody>'+rows.join('')+'</tbody></table></div>'
}
function draw(){
  const i=tape.findIndex(x=>x.date===state.date)
  const key=JSON.stringify([currentRoute(),state.version])
  if(live()){
    saveRoute({...currentRoute(),side:state.side==='both'?'all':state.side})
    const url=new URL(location.href)
    // Keep explicit V9 options in shareable links even if session storage is disabled.
    url.searchParams.delete('pool')
    if(factorsV6.includes(state.factor))url.searchParams.delete('factor')
    else url.searchParams.set('factor',state.factor)
    if(['vw','ew'].includes(state.w))url.searchParams.delete('w')
    else url.searchParams.set('w',state.w)
    if(url.href!==location.href)history.replaceState(history.state,'',url)
  }
  if(previousScreen!==key){
    if(live()){
      sectors=sectorMap(tape[i-1].date,tape[i-1].stocks)
      snapshot=screenV6(tape,{...state,i,sectors,sectorsAt:sectorMap,financials,withChanges:true})
      snapshot.pair={key:'z',metric:'선호 Z',name:safe(definitions[state.factor].name),long:'선호 상위',short:'선호 하위'}
    }else snapshot=stockScreen(tape,{...state,i,cut:'base'})
    previousScreen=key
  }
  const late=Math.floor((Date.now()+32400000-Date.parse(tape.at(-1).date))/86400000)>1
  progress.textContent=(dirty?'최근 정상본 · ':'')+state.date+' 종가'+(late?' · 지연 자료':'')
  const filter=options()
  const why=live()&&(isGroup()?snapshot.groups[+state.quintile-1].constraint:snapshot.long.constraint||snapshot.short.constraint)
  if(why){
    root.innerHTML=filter+groupPanel()+'<section class="termCard stEmpty"><h2>가중 조건 확인</h2>'+message(safe(why))+'<button data-reset>기본 조건으로 보기</button></section>'
    return
  }
  if(live()&&!(isGroup()?snapshot.groups[+state.quintile-1]:snapshot.long).rows.length){
    const reason=i<20?'신호일 기준 20거래일 이력이 필요합니다.':i<21&&['momentum','weak','reversal','composite'].includes(state.factor)?'신호일 기준 21거래일 이력이 필요합니다.':'현재 기준에서 '+count(snapshot.eligible)+'종목이 유효합니다. '+(isTop()?'선택한 종목 수를 충족해야 합니다. 양방향 Top 10은 20개가 필요합니다.':'분위 분류에 서로 다른 점수와 최소 '+(state.sector==='ALL'||state.scope==='market'?5:10)+'종목이 필요합니다.')
    root.innerHTML=filter+'<section class="termCard stEmpty"><h2>바스켓 산출 보류</h2>'+message(reason)+
      '<button data-reset>기본 조건으로 보기</button>'+(i<tape.length-1?'<button data-latest>최근 거래일</button>':'')+'</section>'
    return
  }
  if(!snapshot){
    const insufficient=i<20&&state.factor!=='small'
    root.innerHTML=filter+'<section class="termCard stEmpty"><h2>'+(insufficient?'직전 20거래일 이력이 필요합니다.':'유효한 점수로 매수·매도군을 나눌 수 없습니다.')+'</h2>'+
      message(insufficient?'선택한 날짜 이전에 '+i+'거래일이 있습니다. 규모는 전 거래일 시가총액으로 분류할 수 있습니다.':'기준일 또는 시장을 변경하세요.')+
      (state.factor!=='small'?'<button data-fallback>규모로 보기</button>':'')+
      (i<tape.length-1?'<button data-latest>최근 거래일</button>':'')+'</section>'
    return
  }
  const {pair,signal,eligible}=snapshot
  shown=isGroup()?[snapshot.groups[+state.quintile-1]]:live()&&singleV6(state.cut)?[snapshot.long]:
    [snapshot.long,snapshot.short].filter(x=>state.side==='both'||state.side===x.side)
  if(live())pair.long=isGroup()?'Q'+state.quintile:state.cut.startsWith('bottom')?'선호 하위':state.cut==='all'?'전체 적격군':'선호 상위'
  const legend=shown.map(x=>'<span style="--leg:'+colored(x.side)+'"><i class="stDot"></i>'+label(x.side)+' · '+pair[x.side]+'</span>').join('')
  const tableSide=shown.length===1?' stSingle':''
  const risk=shown.some(x=>x.rows.some(r=>num(r.vol)))
  const capOnly=pair.key==='cap'
  const turn=capOnly?'전일 시총':pair.metric
  const btm='<div class="stLegend">'+legend+'<small>각 바스켓 비중 합계 100%</small></div>'
  const desc=(live()?(state.scope==='sector'&&state.sector!=='ALL'?safe(state.sector)+' 내 재산출':'시장 전체 기준')+'　·　':'')+'신호 '+signal+'　·　점수 유효 '+count(eligible)+'종목　·　'+turn+' 기준'
  const legsTitle=shown.map(x=>pair[x.side]+(x.side==='long'?' 매수':' 매도')).join(' · ')
  const link=live()?safe(routeLink('/backtest.html',currentRoute())):state.factor==='weak'?'/backtest.html':'/backtest.html?mode=pair&factor='+state.factor
  root.innerHTML=filter+groupPanel()+checks()+'<div class="stBand"><h2>'+pair.name+' <span>'+legsTitle+'</span></h2>'+
    '<span>'+desc+'</span></div>'+kpis()+(live()?weightReport():'')+
    (live()?message(isTop()?'선택 종목만으로 각 방향 비중을 100%로 재계산합니다.':'표시 종목 수와 관계없이 전체 바스켓의 비중과 기여도를 유지합니다.'):'')+
    '<div class="stTables'+tableSide+'">'+shown.map(stockList).join('')+'</div>'+
    (masked()?message('종목 표에만 섹터 필터를 적용했습니다. 아래 차트와 편출입·손익은 시장 전체 바스켓 기준입니다.'):'')+
    '<div class="stMeta"><span>열 제목을 누르면 조회 대상 전체를 정렬합니다. 각 열 기준으로 순위를 다시 매깁니다. 백분위는 '+(live()?'선호도':'원지표')+' 기준입니다. 1D 초과는 코스피 대비이며 기초 수익률에는 매도 부호를 적용하지 않습니다.</span>'+
    '<span>1W·1M·3M·6M은 5·21·63·126거래일입니다. 전년 말이나 전체 이력이 없으면 N/A로 표시합니다. 현재 '+(i+1)+'거래일'+(i<62?'이며 3M은 검증한 장기 종가가 있을 때만 표시합니다.':'을 확인했습니다.')+'</span>'+
    (live()&&!factorsV6.includes(state.factor)?'<span>실적·가치 신규 단면은 과거 시점별 자료가 확보될 때까지 백테스트를 보류합니다.</span>':
      '<a href="'+link+'">'+'백테스트로 이동'+' ↗</a>')+'</div>'+
    movements()+(live()?concentration():'')+
    '<div class="stCharts">'+
    '<section class="termCard">'+head('손익 기여도 분해',shown.every(x=>num(x.impact))?save:'')+waterfall()+message('단위 bp · 매도군은 부호를 반대로 반영했습니다. 거래비용과 대차료는 제외합니다.')+'</section>'+
    '<section class="termCard">'+head('주요 기여 종목','<small>전체 바스켓 · 이익과 손실 각 4개 · bp</small>')+leaderBars()+'</section>'+
    '<section class="termCard">'+head('종목 특성 백분위','<small>원점수 기준 · 0~100</small>')+exposures()+
    message('분석 시장 내 각 지표별 백분위입니다. 변동성과 베타도 값이 높을수록 높은 순위를 부여합니다. 색이 진할수록 중앙에서 멉니다.')+'</section>'+
    '<div class="stStack"><section class="termCard">'+head('바스켓 비중 분포',save)+
    (capOnly?'':buttons('hist',[['score',turn],['cap','시가총액']],state.hist))+hist()+btm+
    (state.hist==='cap'||capOnly?message('시가총액은 로그 축으로 표시합니다.'):'')+'</section>'+
    '<section class="termCard">'+head(capOnly||state.metric==='vol'&&risk?'위험과 수익률':'시총과 팩터 특성',capOnly&&!risk?'':save)+
    (risk&&!capOnly?buttons('metric',[['vol','변동성 × 수익률'],['cap','시총 × 점수']],state.metric):'')+
    (capOnly&&!risk?message('변동성 확보 후 분포를 비교합니다.'):scatter())+btm+'</section></div></div>'+
    (live()?message('공개 시세 기반 연구용입니다. 종목명·코드 예비 필터와 신호일 거래 확인을 적용했습니다. 공식 거래정지·관리종목 전수 이력과 대차 가능 여부는 확인되지 않았습니다. 거래 부재·가격 단절 시 당일 기여도 합산을 보류합니다. 회전율과 거래비용은 성과에서 차감하지 않았습니다.')+
    message('순위 변화는 1·5거래일 전 같은 방향의 순위에서 현재 순위를 뺀 값입니다. 시총가중은 신호일 시총 비례입니다. 기여도는 직전일 비중 × 당일 수익률 × 방향 부호입니다. 백테스트에서는 동일한 표본과 산식의 지원 여부를 확인하세요.'):
    message('매도군은 연구용 가정입니다. 업종·관리종목·우선주 분류와 거래정지·상장폐지 이력, 대차·공매도 가능 여부는 미확인입니다. 거래대금 하한과 비용은 백테스트에서 설정합니다.')+
    '<details class="termCard stMethods"><summary>선정·기여도 계산과 사용 범위</summary>'+
    message('순위 변화는 각 방향 전체에서 1일·5거래일 전 순위에서 현재 순위를 뺀 값입니다. 이전 바스켓 밖에서 들어온 경우 편입으로 표시합니다. 단기 반전은 단기 모멘텀의 매수·매도 방향을 뒤집습니다.')+
    message('선택 시장의 전일 시총 양수 종목을 사용합니다. 규모는 전일 시총 3등분, 나머지는 20거래일 기준 양 끝 20%입니다. 시총가중은 전일 시총 비례, 동일가중은 종목 수의 역수입니다.')+
    message('전일 고정 비중 × 공급원 당일 등락률 × 방향 부호로 계산합니다. 수익률 누락 시 합계는 보류하며 해당 비중을 다른 종목에 배분하지 않습니다. 따라서 일부 누락을 허용해 가중치를 조정하는 스타일 화면과 차이가 날 수 있습니다.')+
    message('공개 가격 기반 연구입니다. 거래정지 여부, 공매도 가능성, 배당·기업행동 및 체결 비용은 검증하지 않았습니다. 공식 팩터 구성과 업종 이력은 미확보입니다. 종목 상세의 공시 지표는 바스켓 점수에 포함하지 않습니다.')+'</details>')
}
function detail(code){
  const row=shown.flatMap(s=>s.rows).find(x=>x.code===code)??(live()?snapshot.scores.find(x=>x.code===code):null)
  if(!row)return
  const i=tape.findIndex(d=>d.date===snapshot.date)
  const recent=row.today
  const box=(label,val)=>'<div><small>'+label+'</small><strong>'+val+'</strong></div>'
  const fields=[box('전일 시총',cap(row.cap)),box('바스켓 비중',num(row.weight)?weight(row.weight):'선택 외'),box('손익 기여도',num(row.impact)?textTone(row.impact,bp(row.impact)+' bp'):'보류')]
  if(live()){
    fields.push(box('선호 Z',signed(row.score)),box('원지표',rawValue(state.factor,row.raw)),box('선호 백분위',percentage(row.percentile)),
      box('신호일 평균 거래대금',cap(row.avgValue)),box('거래일 비율',percentage(row.ratio)),box('선호 순위',(row.signalRank||row.rank)+' / '+snapshot.eligible),box('시장 순위',row.marketRank?row.marketRank+' / '+row.marketN:'N/A'),box('섹터 순위',row.sectorRank?row.sectorRank+' / '+row.sectorN:'N/A'))
    if(row.risk){
      for(const [key,label] of [['vol63','63일'],['vol126','126일'],['lowVol','252일']])
        if(num(row.risk[key]))fields.push(box(label+' 연환산 변동성',percentage(row.risk[key],2)))
      if(num(row.risk.lowBeta))fields.push(box('코스피 베타',signed(row.risk.lowBeta)))
    }
    for(const [key,name] of [['daily','전일'],['weekly','전주']]){
      const rank=shown.find(x=>x.side===row.side)?.[key]?.priorRanks.get(code)
      if(rank)fields.push(box(name+' 바스켓 순위',rank+'위'))
    }
    if(row.sector&&num(row.r)){
      const members=snapshot.scores.filter(s=>s.sector===row.sector)
      if(members.length>=2&&members.every(s=>num(s.r))){
        const sum=total(members.map(s=>s.cap))
        const ref=total(members.map(s=>s.r*(state.w==='ew'?1/members.length:s.cap/sum)))
        fields.push(box('적격 업종군 대비 1D · '+(state.w==='ew'?'동일가중':'순수 시총가중'),percent(row.r-ref)+'p'))
      }
    }
  }
  if(num(row.active))fields.push(box('1D 코스피 대비',textTone(row.active,percent(row.active)+'p')))
  if(recent){
    fields.push(box('종가',count(recent.close)+'원'),box('당일 시총',cap(recent.cap)))
    if(num(recent.value))fields.push(box('거래대금',recent.value?cap(recent.value):'거래 없음'))
    for(const [n,k] of [[1,'1D'],[5,'1W'],[21,'1M'],[63,'3M'],[126,'6M'],[252,'12M']]){
      const ret=live()&&[1,5,21,63].includes(n)?row[{1:'r',5:'week',21:'month',63:'quarter'}[n]]:trailingReturn(tape,i,code,n)
      if(num(ret))fields.push(box(k+' 기초 수익률',textTone(ret,percent(ret))))
    }
  }
  const scores=Object.keys(keys).filter(k=>num(row[k])).map(k=>{
    const ranking=ranks.get(k)??percentileMap(snapshot.scores,k)
    return '<div><span>'+keys[k]+'</span><b>'+score(k,row[k])+'</b><i><em style="width:'+ranking.get(code)*100+'%"></em></i><span>'+percentage(ranking.get(code))+'</span></div>'
  }).join('')
  const history=[]
  for(let t=i;t>0;t--){
    const s=tape[t].byCode.get(code),prior=tape[t-1].byCode.get(code)
    if(!s||!prior||prior.close<=0||s.close<=0||s.rate<=-100||!s.value||s.break||s.corporateAction||s.suspended||s.market!==prior.market||s.name!==prior.name||Math.abs(s.close/prior.close-1-s.rate/100)>.005)break
    history.unshift({date:tape[t].date,baseDate:tape[t-1].date,values:[s.rate/100]})
  }
  dialog.innerHTML='<div class="termHead"><h2 id="stockDetailTitle">'+safe(row.name)+'</h2><button data-close>닫기</button></div>'+
    message(row.code+' · '+row.market+'　/　'+(row.side?label(row.side)+' '+row.rank+'위':'표시 바스켓 외')+'　/　'+snapshot.date)+
    (live()?message(safe(row.sector||'업종 미분류')+'　·　'+safe(definitions[state.factor].name)+'　·　'+safe(definitions[state.factor].formula)+
      '　·　Q'+row.quintile+'　·　'+safe(cutNames[state.cut]))+message('신호일 체결 관측 · 공식 거래정지·관리 이력은 전수 확인되지 않았습니다.'+(row.risk?' 장기 위험 유효 '+row.risk.n+'일.':''))+
      selectionProof(row):'')+
    '<div class="stValues">'+fields.join('')+'</div><h3>신호일 특성과 시장 내 백분위</h3><div class="stMeters">'+scores+'</div>'+
    (history.length?'<h3>기초 종목 누적 수익률</h3><div id="stockPlot"></div>':message('연속된 종가 자료가 필요합니다.'))+
    message('신호 '+snapshot.signal+' · 1M은 21거래일 · 기초 종목은 매도 부호 적용 전')+
    '<div id="stFiling" aria-live="polite">공시 확인 중</div><div id="stLong" aria-live="polite">장기 종가 확인 중</div>'+
    '<a href="/backtest.html?mode=portfolio&code='+row.code+'">이 종목 백테스트 ↗</a>'
  dialog.querySelector('[data-close]').onclick=()=>dialog.close()
  dialog.showModal()
  showFiling(dialog.querySelector('#stFiling'),code,snapshot.signal)
  showLong(dialog.querySelector('#stLong'),code,snapshot.date,row.name)
  if(history.length)plot(dialog.querySelector('#stockPlot'),history,[row.name],{id:'stock-'+row.code})
}
function exportSVG(section){
  const chart=section.querySelector('.stFigure')
  if(!chart)return
  const vars=getComputedStyle(document.documentElement)
  const title=section.querySelector('h2').textContent
  const caption=[snapshot.date,state.market,snapshot.pair.name,weighting[state.w],live()?cutNames[state.cut]:'V4 재현',shown.map(x=>label(x.side)).join(' / ')].join(' · ')
  const type=section.querySelector('.qpChoice [aria-pressed=true]')?.textContent??''
  const clone=chart.cloneNode(true)
  clone.querySelectorAll('title').forEach(x=>x.remove())
  const svgData=clone.innerHTML.replace(/var\((--[a-z-]+)\)/g,(_,k)=>vars.getPropertyValue(k))
  const body='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 550 329" width="1100" font-size="12" font-family="sans-serif">'+
    '<rect width="100%" height="100%" fill="'+vars.getPropertyValue('--card')+'"/>'+
    '<text x="17" y="24" font-size="15" fill="'+vars.getPropertyValue('--ink')+'">QuantPort　/　'+safe(title)+'　'+safe(type)+'</text>'+
    '<text x="17" y="45" fill="'+vars.getPropertyValue('--text')+'">'+safe(caption)+'</text><g transform="translate(15 60)">'+svgData+'</g>'+
    '<text x="17" y="314" fill="'+vars.getPropertyValue('--muted')+'">자료　한국주식데이터 · 금융위원회 공공데이터포털 · 비영리 이용</text></svg>'
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([body],{type:'image/svg+xml'}))
  a.download='QuantPort-'+title+'-'+snapshot.date+'.svg'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
function explainSelection(query){
  const search=query.trim().toUpperCase()
  const panel=root.querySelector('#stLookupResult')
  const matches=r=>r.code===search||r.name.toUpperCase().includes(search)
  const results=[...snapshot.scores,...snapshot.excluded].filter(matches)
    .sort((a,b)=>Number(b.name.toUpperCase()===search)-Number(a.name.toUpperCase()===search)||a.code.localeCompare(b.code))
  const output=results.slice(0,6).map(r=>{
    const chosen=snapshot.long.rows.length?shown.find(leg=>leg.rows.some(x=>x.code===r.code)):null
    const title=!r.reasons&&snapshot.long.rows.length?rowLink(r):'<strong>'+safe(r.name)+'</strong>'
    const stats=' · 일평균 '+(num(r.avgValue)?cap(r.avgValue):'미확인')+' · 유효일 '+percentage(r.ratio)
    const why=r.reasons?'제외　'+safe(r.reasons.join(' · ')):
      '선호 '+r.rank+'위 · Q'+r.quintile+' · 원지표 '+rawValue(state.factor,r.raw)+' · '+
      (chosen?label(chosen.side)+' 편입':'표시 바스켓 외')
    return '<div>'+title+'<span>'+r.code+stats+'</span><span>'+why+'</span></div>'
  }).join('')
  panel.innerHTML=output?'<div class="stDiagnosis">'+output+'</div>':message('선택 시장·시총 분류·섹터 범위에 일치하는 종목이 없습니다.')
}
root.addEventListener('submit',e=>{
  if(e.target.matches('.stLookup')){
    e.preventDefault()
    explainSelection(new FormData(e.target).get('query'))
    return
  }
  if(!e.target.matches('.stWeights'))return
  e.preventDefault()
  const weights=Object.fromEntries(Array.from(new FormData(e.target),([k,v])=>[k,+v]))
  if(Math.abs(total(Object.values(weights))-100)>1e-7){
    e.target.querySelector('p').textContent='가치·성장·퀄리티·모멘텀의 비중 합계를 100%로 맞춰 주세요.'
    return
  }
  state.weights=weights
  draw()
})
root.addEventListener('change',e=>{
  const threshold=e.target.dataset.threshold
  if(threshold){
    const v=e.target.valueAsNumber*Number(e.target.dataset.unit)
    if(!e.target.checkValidity()){e.target.reportValidity();return}
    state.open=true
    state[threshold]=num(v)?v:threshold.startsWith('max')?undefined:0
    draw()
    return
  }
  const k=e.target.dataset.select
  if(!['date','factor','market','cut','sector','size','type','scope','w'].includes(k))return
  state[k]=e.target.value
  if(state.sector==='ALL'&&state.scope==='sector'&&k==='sector')state.scope='market'
  if(k==='factor'&&!['r','month','week','quarter','half','ytd','impact','cap','weight','name','score','avgValue','sectorRank','marketRank','percentile'].includes(state.sort)){state.sort='rank';state.direction=1;rememberSort()}
  if(k==='cut'){state.quintile='1';state.side='both'}
  full=false
  if(k==='factor'||k==='date')state.metric='vol'
  draw()
})
function rememberSort(){
  try{sessionStorage.setItem(savedSort,JSON.stringify({sort:state.sort,direction:state.direction}))}catch{}
}
function sortTable(field,descending){
  const reset=!descending&&state.sort===field&&state.direction===1&&field!=='rank'&&!['sector','name'].includes(field)
  state.direction=reset?1:descending?-1:state.sort===field?-state.direction:normalOrder(field)
  state.sort=reset?'rank':field
  rememberSort()
  // Keep active headers mounted for native double-click, focus and horizontal scroll.
  for(const leg of shown){
    const target=root.querySelector('.stList[data-side="'+leg.side+'"]'),temp=document.createElement('div')
    temp.innerHTML=stockList(leg)
    target.querySelector('tbody').replaceWith(temp.querySelector('tbody'))
    target.querySelector('.stNote').replaceWith(temp.querySelector('.stNote'))
    for(const b of target.querySelectorAll('[data-sort]')){
      const updated=temp.querySelector('[data-sort="'+b.dataset.sort+'"]')
      b.textContent=updated.textContent
      if(b.dataset.sort===state.sort)b.parentElement.setAttribute('aria-sort',state.direction>0?'ascending':'descending')
      else b.parentElement.removeAttribute('aria-sort')
    }
  }
}
root.addEventListener('dblclick',e=>{
  const b=e.target.closest('button[data-sort]')
  if(b)sortTable(b.dataset.sort,true)
})
root.addEventListener('click',e=>{
  const quote=e.target.closest('[data-quote],[data-code]')
  if(quote){detail(quote.dataset.quote||quote.dataset.code);return}
  const b=e.target.closest('button')
  if(!b||b.hasAttribute('data-retry'))return
  if(b.type==='submit'&&b.form)return
  if(b.hasAttribute('data-svg')){exportSVG(b.closest('section'));return}
  if(b.hasAttribute('data-fallback')){state.factor='small';state.metric='vol'}
  if(b.hasAttribute('data-latest')){
    state.date=tape.at(-1).date
    if(!previousScreen){load();return}
  }
  const field=b.dataset.sort
  if(field){sortTable(field,e.detail>1);return}
  if(b.hasAttribute('data-reset')){initialScreen();rememberSort();full=false}
  if(b.hasAttribute('data-full'))full=!full
  if(b.hasAttribute('data-quintile'))full=false
  if(b.dataset.version==='v4'&&!['vw','ew'].includes(state.w))state.w='vw'
  if(b.dataset.version==='v4'&&!stockPairs[state.factor])state.factor='momentum'
  for(const k of ['w','side','metric','hist','version','quintile'])if(b.dataset[k])state[k]=b.dataset[k]
  draw()
})
async function load(){
  if(requested)return
  requested=true
  refresh.disabled=true
  progress.textContent='거래일과 종목 확인 중'
  try{
    const [{days,stale}]=await Promise.all([loadPrices(),loadHistory().catch(()=>null)])
    const next=buildTape(days)
    if(next.length<2||tape.length&&next.at(-1).date<tape.at(-1).date)throw Error()
    if(state.date&&!next.slice(1).some(d=>d.date===state.date)){
      const requestedDate=state.date
      tape=next
      state.date=next.at(-1).date
      previousScreen=''
      progress.textContent='요청 기준일 범위 확인 필요'
      root.innerHTML='<section class="termCard stEmpty"><h2>'+safe(requestedDate)+' 기준 비교 보류</h2>'+
        message('현재 단면에 해당 성과일과 신호일이 모두 있어야 합니다.')+'<button data-latest>'+state.date+' 기준으로 이동</button></section>'
      return
    }
    if(!state.date||state.date===tape.at(-1)?.date)state.date=next.at(-1).date
    if(!tape.length&&next.length<21&&!params.has('factor'))state.factor='small'
    previousScreen=''
    tape=next
    dirty=!!stale
    financials=null
    financeStatus='신호일 이전 연결 공시 확인 중'
    fetchFinancials().then(data=>{
      if(data.stale||!data.asOf||data.asOf<next.at(-1).date)throw Error()
      financials=data.rows
      financeStatus='실제 산출에 사용한 지표와 공시 기준은 각 종목명을 눌러 확인하세요.'
    }).catch(()=>{
      financeStatus='정정공시 대조 지연 · 재무 기반 선별을 보류합니다.'
    }).finally(()=>{
      if(live()&&financial(state.factor)){previousScreen='';draw()}
    })
  }catch{dirty=true}
  finally{refresh.disabled=false;requested=false}
  if(tape.length)draw()
  else{
    progress.textContent='시세 확인 필요'
    root.innerHTML='<section class="termCard stEmpty"><h2>연속된 공개 종가를 확인하지 못했습니다.</h2>'+
      message('원천 이력이나 공급 상태를 확인한 뒤 다시 조회하세요. 수익률과 구성 종목은 확인된 시세로만 계산합니다.')+
      '<button data-retry>다시 조회</button> <a href="/data.html">공급 상태 ↗</a></section>'
    root.querySelector('[data-retry]').onclick=load
  }
}


function movements(){
  const change=(g,tag)=>{
    if(!g)return '<div class="stCompare">'+message(tag+' 신호의 관측치가 부족합니다.')+'</div>'
    const event=(members,type,when)=>{
      if(!members.length)return '<div>'+type+' 없음</div>'
      const rows=members.map(r=>'<span><b>'+r.rank+'</b>'+safe(r.name)+'<small>'+r.code+'</small></span>')
      return '<details><summary>'+type+' '+count(members.length)+'개 <small>'+members.slice(0,2).map(r=>safe(r.name)).join(' · ')+
        (members.length>2?' 외':'')+'</small></summary>'+message(when+' 순번 · '+g.date+' 대비')+
        '<div class="stChanges">'+rows.join('')+'</div></details>'
    }
    return '<div class="stCompare"><small>'+tag+' · '+g.date+'　'+count(g.priorN)+'종목</small>'+
      event(g.entered,'편입','현재')+event(g.left,'편출','이전')+'</div>'
  }
  return '<div class="stMoves'+(shown.length===1?' stSingle':'')+'">'+shown.map(leg=>{
    const thin=leg.rows.filter(s=>s.value===0),trade=leg.rows.filter(s=>num(s.value))
    const w=total(thin.map(s=>s.weight))
    const note='신호일 거래대금 확인 '+count(trade.length)+'개　·　거래대금 0원 '+count(thin.length)+'개 ('+weight(w)+')'
    return '<section class="termCard" style="--leg:'+colored(leg.side)+'">'+head('<i class="stDot"></i>'+label(leg.side)+' 구성 변화',
      '<small>유효 종목 수 '+numberEffective(leg.effective)+'</small>')+'<div class="stMovesGrid">'+change(leg.daily,'전일')+change(leg.weekly,'전주')+
      '</div>'+message(note)+'</section>'
  }).join('')+'</div>'
}
const numberEffective=n=>'<span title="비중 제곱 합의 역수 · 집중도가 높을수록 작아집니다.">'+n.toFixed(1)+'개</span>'

const detailCache=new Map()
async function showLong(box,code,asOf,name){
  if(!box||!/^([A-Z0-9]{6})$/.test(code))return
  try{
    let item=detailCache.get(code)
    if(!item||Date.now()-item.updated>900000){
      const response=await fetch('/api/history?code='+encodeURIComponent(code),{credentials:'omit',signal:AbortSignal.timeout(35000)})
      if(!response.ok)throw Error()
      const input=await response.json()
      if(input?.code!==code||!input.series?.length||input.series.length>15000)throw Error()
      item={updated:Date.now(),input}
      if(detailCache.size>=12)detailCache.delete(detailCache.keys().next().value)
      detailCache.set(code,item)
    }
    if(!box.isConnected||!dialog.open)return
    const {source,url}=item.input
    const history=detailHistory(item.input,code,asOf)
    if(!history)throw Error()
    const sourceLabel=typeof url==='string'&&url.startsWith('https://')?
      '<a target="_blank" rel="noopener noreferrer" href="'+safe(url)+'">'+safe(source||'장기 종가')+' ↗</a>':safe(source||'장기 종가')
    const trailing=detailHistory(item.input,code,snapshot.signal)?.plot.slice(-252)
    let peak=1,value=1,mdd=0
    if(trailing?.length===252)for(const r of trailing){
      value*=1+r.values[0];peak=Math.max(peak,value);mdd=Math.min(mdd,value/peak-1)
    }
    box.innerHTML='<h3>장기 종가 비교</h3>'+message('신호일 기준 252일 MDD　'+(trailing?.length===252?percent(mdd):'이력 부족')+' · 단순 종가 기준')+message(sourceLabel+' · '+history.first+' ~ '+history.last+' · '+count(history.n)+'개 관측')+
      (history.returns.length?'<div class="stValues">'+history.returns.map(({n,start,r})=>'<div><small>'+n/21+'M · '+start+'</small><strong>'+
        textTone(r,percent(r))+'</strong></div>').join('')+'</div><div class="stLongPlot"></div>':message('3개월 가격 비교에는 종가가 최소 64개 필요합니다.'))+
      message('종가 단순 비교 · 3·6·12개월은 63·126·252개 관측 전 기준입니다. 배당·분할 및 기업행동 보정은 보장되지 않으며 바스켓 점수와 손익에는 쓰지 않습니다.')
    if(history.returns.length)plot(box.querySelector('.stLongPlot'),history.plot,[name+' 종가'],{days:252,intervals:[63,126,252,0],unit:'일',id:'long-'+code})
  }catch{
    if(box.isConnected&&dialog.open)box.innerHTML=message(asOf+' 기준의 장기 종가를 확인하지 못했습니다. 위 단기 이력만 사용합니다.')
  }
}

let filingRequest=null
async function fetchFinancials(){
  if(!filingRequest||Date.now()-filingRequest.at>900000){
    const request=fetch('/api/history?financials=1',{credentials:'omit',signal:AbortSignal.timeout(40000)})
      .then(async response=>{
        if(!response.ok)throw Error()
        const data=await response.json()
        if(!Array.isArray(data?.rows)||!data.rows.length)throw Error()
        return data
      })
    filingRequest={at:Date.now(),data:request}
  }
  return filingRequest.data
}
async function showFiling(box,code,signal){
  if(!box)return
  try{
    const data=await fetchFinancials()
    if(!box.isConnected||!dialog.open)return
    const row=knownFiling(data.rows,code,signal)
    if(!row){
      box.innerHTML=message(signal+' 신호일 이전에 접수된 공시를 현재 자료에서 확인하지 못했습니다.')
      return
    }
    const fields=[['매출 YoY',row.growth],['영업이익률',row.margin],['영업이익 YoY',row.opGrowth]].filter(([,v])=>num(v))
    const link='<a href="https://dart.fss.or.kr/dsaf001/main.do?rcpNo='+row.receipt+'" target="_blank" rel="noopener noreferrer">DART 원문 ↗</a>'
    box.innerHTML='<h3>신호일 전 공시 · '+safe(row.period)+' 누적</h3>'+message(link+' · '+safe(row.filed)+' 접수 · '+safe(row.basis)+(row.revision?' · 정정':'')+' · 한국주식데이터')+
      (fields.length?'<div class="stValues">'+fields.map(([label,value])=>'<div><small>'+label+'</small><strong>'+textTone(value,percent(value))+'</strong></div>').join('')+'</div>':message('비교 가능한 누적 지표가 없습니다.'))+
      message('누적 실적과 전년 동기 대비 증감률입니다. 확인된 공시만 표시하며 정정 이력 전체를 복원하지 않았습니다. 선택에 사용한 공시와 산식은 상단 선정 근거에서 확인할 수 있습니다.')
  }catch{
    filingRequest=null
    if(box.isConnected&&dialog.open)box.innerHTML=message('공시 자료를 확인하지 못했습니다.')
  }
}
refresh.onclick=load
load()
