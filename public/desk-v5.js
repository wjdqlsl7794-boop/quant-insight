import {koreaModel,episodes} from './kr-model.js'
import {initial} from './initial-edition.js'
import {phases} from './style-math.js'
import {kalmanSeries} from './kalman.js'
import {buildTape} from './stock-engine.js'
import {loadHistory,loadPrices} from './price-cache.js'
import {riskBundle} from './risk-snapshot.js'
import {validRisk} from './risk-v5.js'
import {screenV6,factorsV9,factorsV6 as screenFactors,definitionsV6 as definitions,financialV6,singleV6} from './screen-v6.js'
import {etfsFor} from './etf-v6.js'
import {indexFamily} from './index-v6.js'
import {replay} from './replay-engine-v5.js'
import {sectorReport,sectorCredit} from './sector-engine.js'
import {readRoute,saveRoute,routeLink} from './route-v5.js'
import {financialCredit} from './definitions-v5.js'
import {confirmation,terms} from './confirmation-v5.js'
import {safe,percent,signed,tone} from './terminal-chart.js'
const home=!!globalThis.document?.querySelector('#overviewDesk')
const root=globalThis.document?.querySelector(home?'#v5Dashboard':'#v5Styles')
const n=Number.isFinite
const pn=(v,d=2)=>n(v)?'<b class="'+tone(v)+'">'+percent(v,d)+'</b>':'<span title="관측 부족">N/A</span>'
const metric=(v,fmt=pn)=>'<td data-value="'+(n(v)?v:'')+'">'+(n(v)?fmt(v):'N/A')+'</td>'
const scalar=v=>n(v)?v.toFixed(2):'N/A'
const table=(id,h,body)=>`<div class="d5Scroll"><table id="${id}" data-sortable><thead><tr>${h.map(v=>'<th scope="col">'+v+'</th>').join('')}</tr></thead><tbody>${body}</tbody></table></div>`
const name=k=>definitions[k].name
const href=(path,p={})=>safe(routeLink(path,p))
let source=initial,sample=riskBundle.confirmation,tape,financials=null,route=readRoute(),minN=12,threshold=0,fail='',selected=route.factor,series
let tableOrder=false,sorted=null,filingThrough=null
const heading=(label,title,more='')=>`<div class="d5head"><div><small>${label}</small><h2>${title}</h2></div>${more}</div>`
const hint=()=>'<p class="d5fine">당시 국면과 같은 달에 실현된 성과입니다. 2026.12.29 고정 200종목 중 보통주 코드 후보 · 월말 동일가중 · 생존편향 포함 · 미수정주가 · 배당 및 비용 제외</p>'
function styleButton(k){return `<button class="d5name" data-feature="${k}" aria-pressed="${selected===k}">${name(k)}</button>`}
function factorFormula(k,count,date){
 const d=definitions[k]
 return `<details class="d5formula"><summary>${name(k)} 산식 확인</summary><p>${d.en} · ${d.meaning}<br>${d.formula} · ${d.window} · ${d.direction}<br>${d.rule} · ${date} 신호 · 적격 ${count}종목<br>${d.source}　<a href="/methodology.html#dictionary">전체 방법론 ↗</a></p></details>`
}
function hero(kr,now,rows){
 const k=koreaModel(source.macro).series.at(-1),us=source.macro.us?.series.at(-1)
 const last=kr.at(-2),ok=rows.filter(r=>r.grade==='과거 우수 · 현재 우수')
 const bars=kr.slice(-18).map(x=>`<i class="${x.regime}" style="height:${Math.max(3,Math.abs(x.level)*30)}%;${x.level<0?'top':'bottom'}:50%" title="${x.month} · ${phases[x.regime]||'경계'} · ${signed(x.level)}"></i>`).join('')
 const good=rows.filter(s=>s.past.nExcess>=minN&&s.past.excess>threshold)
 const msg=ok.length?ok.map(s=>name(s.factor)).join(' · ')+'에서 과거와 현재 초과성과가 모두 양수입니다.':(good.length?'과거 기준을 통과한 '+good.map(s=>name(s.factor)).join(' · ')+'의 최근 1개월 성과를 확인하세요.':'표본 또는 초과수익 기준 미달로 판단을 보류합니다.')
 return `<section class="d5hero"><div><small>한국 칼만　/　${now.month} 관측</small><div class="d5level"><strong class="${now.regime}">${phases[now.regime]||'경계'}</strong><span>${episodes(kr).duration}개월째　·　${last?.regime===now.regime?'유지':(phases[last?.regime]||'경계')+'에서 전환'}</span></div>
 <div class="d5sub">수준 <b>${signed(now.level,3)}</b>　전월차 <b>${signed(now.delta,3)}</b></div></div>
 <div><small>최근 18개월　/　칼만 지수</small><div class="d5bars">${bars}</div><div class="d5sub">원지수 ${signed(k.level,3)} · ${phases[k.regime]||'경계'}　·　미국 참고　${phases[us?.regime]||'판정 보류'} ${us?.month||''}</div></div>
 <div><small>STYLE CONFIRMATION　/　${sample.date}</small><h2>${ok.length}개 일치 <span> / ${rows.length}개 스타일</span></h2><p>${msg}</p><a href="/regime.html#performance">국면별 상세 분석 →</a></div></section>`
}
function scatter(rows,xKey,yKey){
 const X=r=>xKey==='past'?r.past.excess:r.active[xKey],Y=r=>r.active[yKey]
 const data=rows.filter(r=>n(X(r))&&n(Y(r))),lim=f=>Math.max(.005,...data.map(r=>Math.abs(f(r))))
 const a=lim(X),b=lim(Y)
 return `<svg class="d5scatter" role="img" aria-label="가로축 ${xKey==='past'?'과거 월평균':xKey} 초과수익률, 세로축 ${yKey} 초과수익률" viewBox="0 0 450 210">
 <rect x="225" y="10" width="214" height="90" fill="var(--accent)" opacity=".06"/><path d="M225 9V191M10 100H440" stroke="var(--edge)"/>
 <text x="234" y="16">${yKey} 초과 +</text><text x="436" y="114" text-anchor="end">${xKey==='past'?'과거 평균':xKey} +</text>
 ${data.map(r=>{
 const x=225+X(r)/a*175,y=100-Y(r)/b*69
 return `<g><title>${name(r.factor)}　${percent(X(r))} / ${percent(Y(r))}</title><circle cx="${x}" cy="${y}" r="${selected===r.factor?6:4}" fill="${r.past.nExcess>=minN?'var(--accent)':'var(--muted)'}"/><text text-anchor="middle" x="${x}" y="${y+(Y(r)>0?-9:17)}">${name(r.factor)}</text></g>`
 }).join('')}<text x="12" y="203">−${(100*a).toFixed(1)}%</text><text text-anchor="end" x="436" y="203">+${(100*a).toFixed(1)}%</text></svg>`
}
function rankBars(rows){
 const peak=Math.max(.001,...rows.map(r=>Math.abs(r.past.excess||0)))
 return rows.map(r=>`<div class="d5rank"><span>${name(r.factor)}</span><i><b style="width:${Math.abs(r.past.excess||0)*50/peak}%;${r.past.excess>0?'left':'right'}:50%;background:var(--${r.past.excess>0?'up':'down'})"></b></i>${pn(r.past.excess)}</div>`).join('')
}
// Public V7: use only the dated public research cohort. No local data requests.
let field7='excess',model7='kalman'
const measures7={excess:'월평균 초과',mean:'월평균 수익률',ir:'연율 IR',beat:'초과 승률',hit:'상승 확률',se:'수익률 표준오차',sd:'월간 표준편차',avgDD:'평균 구간 MDD',worst:'최악 구간 MDD',nExcess:'공통 월',episodes:'발생 구간'}
function cross7(kr){
 const raw=koreaModel(source.macro).series
 const history=model7==='kalman'?kr:raw
 const current=history.at(-1),date=sample.date
 const selectors=(key,dict,choice)=>'<select data-select="'+key+'" aria-label="'+(key==='model7'?'비교 모형':'국면 비교 지표')+'">'+Object.entries(dict).map(([k,v])=>'<option value="'+k+'" '+(choice===k?'selected':'')+'>'+v+'</option>').join('')+'</select>'
 const columns=Object.keys(phases)
 const groups=columns.map(id=>new Map(confirmation(sample,history,id).map(r=>[r.factor,r.past])))
 const fmt=field7==='ir'?scalar:['nExcess','episodes'].includes(field7)?String:x=>percent(x,2)
 const rows=series.map(r=>({r,values:groups.map(g=>g.get(r.factor))}))
 const isRate=['beat','hit'].includes(field7),center=isRate?.5:0
 const limits=rows.flatMap(v=>v.values.map(o=>o[field7])).filter(n).map(v=>Math.abs(v-center))
 const max=Math.max(1e-9,...limits)
 const cell=(o,j)=>{
  const x=o[field7]
  if(!n(x))return '<td title="유효 구간 또는 분모 부족">산출 보류</td>'
  const neutral=['sd','se','nExcess','episodes'].includes(field7)
  const color=neutral?'accent':x>=center?'up':'down'
  const weight=Math.round(4+Math.abs(x-center)/max*20)
  const active=current.regime===columns[j]
  return '<td data-value="'+x+'" title="'+o.nExcess+'개월 · '+o.episodes+'개 구간" style="background:color-mix(in srgb,var(--'+color+') '+weight+'%,var(--card));'+(active?'font-weight:750;box-shadow:inset 2px 0 var(--accent)':'')+'">'+fmt(x)+'</td>'
 }
 const body=rows.map(({r,values})=>'<tr data-id="'+r.factor+'"><td>'+styleButton(r.factor)+'</td>'+values.map(cell).join('')+metric(r.active['1W'])+metric(r.active['1M'])+metric(r.active['3M'])+'</tr>').join('')
 const choice=groups[columns.indexOf(current.regime)]
 const lead=rows.map(({r})=>({r,s:choice?.get(r.factor)})).filter(v=>n(v.s?.excess)).sort((a,b)=>b.s.excess-a.s.excess)[0]
 const scope=sample.months.filter(m=>m.month<date.slice(0,7)&&history.some(r=>r.month===m.month&&phases[r.regime]))
 const intro=lead?'동일 국면 월평균 초과 1위　'+styleButton(lead.r.factor)+' '+pn(lead.s.excess)+'　·　'+lead.s.nExcess+'개월　/　최근 1M '+pn(lead.r.active['1M'])+(lead.s.nExcess<minN?'　·　판정 표본 미달':''):'해당 국면의 공통 관측이 없습니다.'
 return '<section id="cross7" class="d5panel">'+heading('PUBLIC RESEARCH　/　한국주식데이터 · QP 자체 산출','네 국면에서 본 스타일 성과','<div class="d5filters">'+selectors('model7',{kalman:'한국 칼만',raw:'한국 원지수'},model7)+selectors('field7',measures7,field7)+'</div>')+
 '<p>'+intro+'</p>'+table('phaseComparison7',['공개 스타일',...columns.map(k=>phases[k]+(current.regime===k?' · 현재':'')),'1W 초과','1M 초과','3M 초과'],body)+
 '<p class="d5fine">국면 비교표에만 모형 선택 적용 · '+current.month+' 관측 · '+(scope.length?scope[0].month+' ~ '+scope.at(-1).month:'공통월 없음')+' 동월 사후 분석 · 우측 3열은 '+date+' 기준 코스피 대비 · 월별 고정 200종목 연구 표본에 생존편향 포함 · MDD는 2개월 이상 완결 구간 기준 · 셀에 마우스를 올리면 표본을 확인할 수 있습니다.</p></section>'
}
function briefing7(rows){
 const m=source.market.metrics
 if(!m||m.date!==sample.date||source.market.asOf!==sample.date)return ''
 const first=rows.find(r=>r.rank===1)
 return '<div class="d5filters" style="gap:8px 22px"><b>시장 내부　'+safe(m.date)+'</b><span>상승 비중 '+pn(m.breadth,1)+'</span><span>동일가중 '+pn(m.ew)+'</span><span>시총가중 '+pn(m.vw)+'</span><span>상위 10개 제외 '+pn(m.exTop10)+'</span>'+(first?'<span>1M 초과 1위 '+styleButton(first.factor)+' '+pn(first.active['1M'])+'</span>':'')+'<a href="/calendar.html">발행 이력 ↗</a></div>'
}

function matrix(rows,now){
 const wide=!home
 const match=r=>{
   const etf=etfsFor(r.factor)[0],params={factor:r.factor,sector:'ALL',date:sample.date,scope:'market'}
   return '<td><a href="'+href('/sectors.html',params)+'">노출 비교 ↗</a></td><td>'+(etf?'<a href="'+href('/etf.html',params)+'">'+safe(etf.name)+'</a>':'연관 상품 미확인')+'</td>'
 }
 const th=['스타일','과거 순위','월평균 초과','과거 IR','초과 승률','관측 월','1W 초과','1M 초과','3M 초과','1M 순위','주간 변화','판정','섹터','관련 ETF']
 const body=rows.map(r=>`<tr data-id="${r.factor}" class="${selected===r.factor?'d5active':''}"><td>${styleButton(r.factor)}</td>${metric(r.pastRank,String)}${metric(r.past.excess)}${metric(r.past.ir,scalar)}${metric(r.past.beat,v=>percent(v,1))}<td>${r.past.nExcess}</td>${['1W','1M','3M'].map(t=>metric(r.active[t])).join('')}${metric(r.rank,String)}${metric(r.shift,v=>signed(v,0))}<td><span class="d5state ${r.grade==='판단 보류'?'pending':''}">${r.grade}</span></td>${match(r)}</tr>`).join('')
 const expanded=table('d5Returns',['스타일',...terms,'월평균','표준오차','IR','최악 구간 MDD'],rows.map(r=>`<tr><td>${styleButton(r.factor)}</td>${terms.map(t=>metric(r.recent[t])).join('')}${metric(r.past.mean)}${metric(r.past.se)}${metric(r.past.ir,scalar)}${metric(r.past.worst)}</tr>`).join(''))
 return `<section class="d5panel">${heading('01　STYLE CONFIRMATION','한국 칼만 · '+phases[now.regime]+' 국면의 과거 성과와 현재 순위',`<div class="d5filters"><label>최소 표본 <select data-select="n">${[6,12,18,24,36].map(i=>'<option value="'+i+'" '+(i===minN?'selected':'')+'>'+i+'개월</option>').join('')}</select></label><label>초과 기준 <select data-select="limit">${[0,.005,.01].map(i=>'<option value="'+i+'" '+(i===threshold?'selected':'')+'>'+100*i+'%p</option>').join('')}</select></label></div>`)}
 ${table('d5Confirmation',th,body)}
 <div class="d5foot">${hint()}<a href="/styles.html#confirmation">절대수익률 · 위험 분석 ↗</a></div>
 <details ${wide?'open':''}><summary>기간별 절대수익률과 국면 내 위험</summary>${expanded}
 <p class="d5fine">코스피 대비 산술평균 차이 · IR은 월간 차이의 표준편차 기준 연율화 · 무위험금리 월별 공통 관측이 없어 Sharpe 산출 보류 · 구간별 MDD는 최악값 · N/A는 경로 단절 또는 관측 부족</p></details>
 <details ${wide?'open':''}><summary>과거 초과수익률과 최근 상대강도</summary>
 <label class="d5sync"><input type="checkbox" data-sync ${tableOrder?'checked':''}> 표 순서로 막대 정렬</label>
 <div class="d5charts"><div><h3>동일 국면 월평균 초과</h3><div id="d5Ranks">${rankBars(rows)}</div></div><div><h3>과거 평균 × 1개월</h3>${scatter(rows,'past','1M')}</div><div><h3>스타일 이동　3개월 × 1개월</h3>${scatter(rows,'3M','1M')}</div></div></details>
 <p class="d5fine">판정은 과거 월평균과 최근 1개월의 코스피 대비 초과수익률이 각각 기준을 넘는지 비교합니다. 표본 미달은 보류합니다. 주간 변화는 5거래일 전 대비 순위 상승 폭입니다.</p></section>`
}
let spreadCache
function spreads(params,i,sectors){
 if(home)return ''
 const key=JSON.stringify([params.date,params.scope,params.market,params.w,params.sector,params.size,params.type,params.weights,params.minCap,params.minValue,params.maxCap,params.maxValue,params.minRatio])
 if(key===spreadCache?.key)return spreadCache.html
 const listing=screenFactors.filter(k=>k!=='weak').map(factor=>{
   const d=screenV6(tape,{...params,factor,cut:'base',i,sectors,financials})
   const info=definitions[factor]
   const url=href('/stocks.html#v5-stock',{...params,cut:'base',factor})
   const pair=info.name
   return `<tr data-id="${factor}"><td><a href="${url}">${pair} ↗</a></td>
     <td>${d.eligible}</td><td>${d.long.rows.length} / ${d.short.rows.length}</td>${metric(d.long.impact)}${metric(n(d.short.impact)?-d.short.impact:null)}${metric(d.short.impact)}${metric(d.spread)}
     <td>${factorFormula(factor,d.eligible,d.signal)}</td></tr>`
 }).join('')
 const html=`<section class="d5panel" id="spreads">${heading('FACTOR BOOK　/　'+params.date,'전일 선별한 매수군과 매도군',params.w==='ew'?'동일가중':'시총가중')}
 <p class="d5fine">${safe(params.market||'ALL')} · ${safe(params.sector)} · ${params.scope==='market'&&params.sector!=='ALL'?'업종 필터 전 시장 전체 바스켓 · ':''}선택한 적격 조건으로 상하위 20%를 각각 100% 구성합니다. Q5 매도는 보유 성과의 반대 부호입니다. 롱숏은 Q1 매수와 Q5 매도의 합입니다. 약세를 매수하고 강세를 매도하면 단기 반전입니다.</p>
 ${table('d5Spread',['자체 팩터','적격 종목','Q1 / Q5 수','Q1 매수','Q5 매수','Q5 매도','롱숏 1D','정의 및 출처'],listing)}
 <p class="d5fine">${financials?'':'정정공시 조회 지연으로 재무 기반 선별을 보류합니다. '}실제 공매도 가능 여부 미확인 · 배당·대차료·비용 제외 · 신호 표본 부족 또는 종가 누락 시 N/A · 공식 FF 팩터와 별도 산출</p></section>`
 spreadCache={key,html}
 return html
}

const replayCache=new Map()
function nextResearch(p,screen,r,now){
 const products=etfsFor(p.factor,p.sector)
 const summary=products.map(x=>safe(x.name)+' <small>'+x.code+'</small>').join('　')||'검증된 매핑 없음'
 const id=indexFamily.find(x=>x.factor===p.factor&&x.group!=='규모 × 스타일')?.id
 const indexLink=id?'<a href="/indices.html?factor='+id+'&w='+p.w+'">QP 지수와 비교 ↗</a>':'<a href="/indices.html">독자 지수 목록 ↗</a>'
 const leader=r.rows.filter(x=>n(x.day)).sort((a,b)=>b.day-a.day)[0]
 const m=source.market.metrics
 const key=JSON.stringify(p)
 if(!replayCache.has(key)){
  let check
  try{
    const sim=replay(tape,{...p,financials},{days:5})
    check='5일 순수익 '+pn(sim.summary.total)+' · MDD '+pn(sim.summary.mdd)+' · '+(sim.single?'매수 전용':'매수·매도 각 100%')
  }catch(err){check='보류 · '+safe(err.message)}
  if(replayCache.size>20)replayCache.clear()
  replayCache.set(key,check)
 }
 const brief=home&&leader?'<p class="d5fine"><b>종가 점검 · 규칙 기반</b>　'+r.date+' 상승 비중 '+percent(m.breadth,1)+' · 상위 10개 제외 '+percent(m.exTop10)+' · 업종 1위 '+safe(leader.sector)+' '+percent(leader.day)+'　/　월간 칼만 '+now.month+' · 일별 국면 미확정</p>':''
 return '<div class="d5pair"><section class="d5panel">'+heading('04　ETF MAPPING','관련 상품','<a href="'+href('/etf.html',p)+'">ETF 비교 ↗</a>')+
  '<p>'+summary+'</p><p class="d5fine">운용사 문서상 스타일 또는 업종 연관 상품 · QP 구성과 차이 있음</p></section><section class="d5panel">'+
  heading('05　STRATEGY CHECK','동일 조건 재현',indexLink)+'<p>'+replayCache.get(key)+'</p><p class="d5fine">다음 종가 체결 · 매일 재선정 · 편도 5bp + 슬리피지 2bp · 연 대차료 3% · 연구용</p></section></div>'+brief
}
const earnKeys9=['sales9','op9','margin9','improve9','leverage9']
const iso9=x=>typeof x==='string'&&/^20[0-9]{2}-[0-9]{2}-[0-9]{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x
// Group membership comes from the same ranking scope as the stock panel.
// The style Q1 includes all candidates even when the UI displays a Top 10.
export function joinEarn9(style,earn,sector='ALL'){
 if(!style?.available||!earn?.available||!iso9(style.signal)||!iso9(style.date)||
    style.signal>=style.date||style.date!==earn.date||style.signal!==earn.signal)return null
 const group=style.rows.filter(x=>x.quintile===1&&(sector==='ALL'||x.sector===sector))
 const codes=new Map(group.map(x=>[x.code,x.sector]))
 if(!codes.size||codes.size!==group.length)return null
 const seen=new Set(),rows=[]
 for(const x of earn.rows){
  if(!codes.has(x.code))continue
  if(seen.has(x.code)||codes.get(x.code)!==x.sector)return null
  seen.add(x.code)
  const f=x.fundamental
  if(!iso9(f?.filed)||f.filed>=style.signal||!n(x.raw)||!Number.isInteger(x.quintile)||x.quintile<1||x.quintile>5)continue
  if(!/^20[0-9]{2}[.](03|06|09|12)$/.test(f.period)||rows.length&&rows[0].fundamental.period!==f.period)return null
  rows.push(x)
 }
 if(!rows.length)return null
 rows.sort((a,b)=>a.raw-b.raw)
 const count=rows.length,q1=rows.filter(r=>r.quintile===1).length
 return {count,candidates:codes.size,q1,fraction:q1/count,
  median:(rows[Math.floor((count-1)/2)].raw+rows[Math.floor(count/2)].raw)/2,
  latest:rows.map(x=>x.fundamental.filed).sort().at(-1),period:rows[0].fundamental.period}
}
function earnings9(screen,params,i,sectors){
 const label=params.sector==='ALL'?'전체 업종':safe(params.sector)
 const title=heading('EARNINGS CHECK　/　'+label,name(params.factor)+' Q1 · 공시 실적','<a href="/factors.html">팩터 비교 ↗</a>')
 const wait=why=>'<section class="d5panel">'+title+'<p class="d5fine">'+why+'</p></section>'
 if(!financials||!iso9(filingThrough)||filingThrough<screen.signal)return wait('신호일까지 정정공시 대조를 마치지 못해 실적 확인을 보류합니다.')
 if(!screen.available||screen.date!==params.date||screen.signal!==tape[i-1]?.date)return wait('신호일 또는 적격 표본을 확인할 수 없습니다.')
 const items=earnKeys9.map(factor=>{
  const match=screenV6(tape,{...params,i,sectors,financials,factor,cut:'base',withChanges:false})
  return {factor,x:joinEarn9(screen,match,params.sector)}
 })
 const ref=items.find(r=>r.x)?.x
 if(!ref)return wait('선택한 Q1과 연결 공시의 공통 표본 또는 분위 산출에 필요한 종목이 부족합니다. 금융·보험, 부동산은 별도 회계 기준이 필요합니다.')
 const held=items.filter(r=>!r.x).map(r=>name(r.factor))
 const rows=items.filter(r=>r.x).map(({factor,x})=>{
  const pp=factor==='improve9'||factor==='leverage9'
  const head='<tr data-id="'+factor+'"><td>'+name(factor)+'</td>'
  return head+metric(x.median,pp?v=>'<b class="'+tone(v)+'">'+signed(v*100,2)+'%p</b>':pn)+
    metric(x.count,String)+metric(x.q1,String)+metric(x.fraction,v=>percent(v,1))+
    '<td>'+safe(x.latest)+'</td></tr>'
 }).join('')
 const scope=params.scope==='sector'&&params.sector!=='ALL'?'업종 내':'시장'
 return '<section class="d5panel">'+title+
  '<p class="d5fine">'+safe(screen.date)+' 종가 · '+safe(screen.signal)+' 신호 · '+scope+' 순위 · '+ref.candidates+'개 매수 후보 전체와 '+safe(ref.period)+' 연결 TTM 기준 교집합</p>'+
  table('earnings9',['실적 지표','중앙값','유효 종목','실적 Q1','Q1 / 유효','최근 접수일'],rows)+
  (held.length?'<p class="d5fine">공통 표본 부족으로 보류한 지표　'+held.join(' · ')+'</p>':'')+
  '<p class="d5fine">신호일 이전 접수분만 사용 · '+financialCredit+' · 한국주식데이터 정정 대조 '+safe(filingThrough)+
  '. 영업이익률 개선은 반올림된 성장률로 역산합니다. 금융·보험, 부동산, 공시 불충분 종목은 제외합니다. 추정치 변경과 서프라이즈는 보류합니다.</p></section>'
}
function links(now){
 const d=definitions[selected]
 if(!tape)return '<section class="d5panel"><p class="d5fine">'+(fail||'동일 거래일의 업종과 종목을 대조하고 있습니다.')+'</p></section>'
 const i=tape.findIndex(t=>t.date===sample.date)
 if(i<1||tape.at(-1).date!==sample.date||source.market.asOf!==sample.date)return '<p class="d5fine">공급원 기준일이 달라 업종·종목 연결을 보류합니다.</p>'
 const options={...route,sector:'ALL',w:route.w||'vw',factor:selected,date:sample.date,regime:now.regime,cut:route.cut||'base'}
 const r=sectorReport(tape,{...options,screen:screenV6,factorList:screenFactors,i,financials,fields:[selected]})
 const rows=r.rows.filter(x=>n(x.exposure[selected]?.z)).sort((a,b)=>b.exposure[selected].z-a.exposure[selected].z)
 const chosen=r.rows.find(x=>x.sector===route.sector)
 if(route.sector&&route.sector!=='ALL'&&!chosen)return '<p class="d5fine">선택 업종의 해당 일자 분류가 없습니다. <button data-industry="ALL">업종 해제</button></p>'
 const key=chosen?.sector||'ALL'
 const params={...options,scope:key==='ALL'?'market':route.scope||'sector',sector:key}
 if(!financials&&financialV6(selected))return '<p class="d5fine">정정공시 대조 지연 · 재무 지표를 사용하는 업종과 종목 연결을 보류합니다.</p>'+spreads(params,i,r.sectors)
 const screen=screenV6(tape,{...params,i,financials,sectors:r.sectors})
 const method={top10:'매수·매도 각 10개 전략',long10:'매수 10개 전략',long20:'상위 20% 중 대표 10개',quintiles:'Q1·Q5 중 대표 10개',all:'전체 적격군 중 대표 10개',top20:'상위 20개 중 대표 10개',top30:'상위 30개 중 대표 10개',top50:'상위 50개 중 대표 10개',bottom10:'하위 10개 매수',bottom20:'하위 20개 중 대표 10개'}
 const stocks=side=>screen[side].visible.slice(0,10).map(x=>`<li><span>${safe(x.name)}</span><b>${signed(x.score,2)}</b></li>`).join('')||'<li>바스켓 구성 표본 부족</li>'
 const top=rows.slice(0,5).concat(chosen&&!rows.slice(0,5).includes(chosen)?[chosen]:[])
 return `<div class="d5pair">
 <section class="d5panel">${heading('02　SECTOR EXPOSURE',name(selected)+' 노출 상위 업종','<a href="'+href('/sectors.html',params)+'">전체 업종 ↗</a>')}
 <div class="d5filters"><select aria-label="스타일 변경" data-select="factor">${screenFactors.map(f=>'<option value="'+f+'" '+(f===selected?'selected':'')+'>'+name(f)+'</option>').join('')}</select><select aria-label="업종 가중" data-select="weight"><option value="vw">시총가중</option><option value="ew" ${options.w==='ew'?'selected':''}>동일가중</option></select><button data-industry="ALL">업종 해제</button></div>
 ${top.length?table('d5Sectors',['섹터','노출 Z','1M 초과','기여도','유효 종목'],top.map(x=>`<tr class="${key===x.sector?'d5active':''}"><td><button class="d5name" data-industry="${safe(x.sector)}">${safe(x.sector)}</button></td>${metric(x.exposure[selected].z,v=>signed(v,2))}${metric(x.excessMonth)}${metric(x.impact,v=>signed(1e4*v,1)+'bp')}<td>${x.exposure[selected].n}</td></tr>`).join('')):'<p class="d5fine">노출 검증에 필요한 종목 수가 부족합니다.</p>'}
 <p class="d5fine">시장 전체 기준 Z · 전일 비중 · 기여도 1일 · 업종을 선택하면 해당 업종 안에서 재선정합니다.</p></section>
 <section class="d5panel">${heading('03　STOCK SELECTION',(key==='ALL'?'전체 업종':safe(key))+' · '+d.name,'<a href="'+href('/stocks.html#v5-stock',params)+'">종목 상세 ↗</a>')}
 <div class="d5sides"><div><h3>LONG　${screen.long.visible.length}개</h3><ol>${stocks('long')}</ol></div><div><h3>SHORT　${screen.short.visible.length}개</h3><ol>${singleV6(options.cut)?'매수 전용':stocks('short')}</ol></div></div>
 ${factorFormula(selected,screen.eligible,r.signal)}
 <div class="d5foot"><span>${params.scope==='market'&&key!=='ALL'?'시장 분위·비중 유지 · 업종만 표시 / ':''}${method[options.cut]||'상하위 20% 중 대표 10개'} · 선호 Z</span><a href="${href('/backtest.html',params)}">조건으로 전략 검증 →</a></div></section></div>
 ${earnings9(screen,params,i,r.sectors)}
 ${nextResearch(params,screen,r,now)}<p class="d5fine">${r.date} 종가 · 업종과 종목은 전일 적격군으로 재선정합니다. 월별 국면 비교는 고정 200종목의 ${series.length}개 스타일, <a href="/styles.html">일별 스타일</a>은 시점별 적격군의 ${factorsV9.filter(id=>id!=='reversal').length}개 모형입니다. 두 성과를 연결하지 않습니다. 매도는 연구용입니다. ${sectorCredit} · ${financialCredit}</p>${spreads(params,i,r.sectors)}`
}
function paint(){
 if(!root||!root.isConnected)return
 if(!home)root.hidden=!!location.hash&&!['#public','#confirmation','#valuation','#spreads'].includes(location.hash)
 const kr=kalmanSeries(koreaModel(source.macro)?.series||[])
 if(!kr?.length||root.hidden)return
 const now=kr.at(-1)
 if(!phases[now.regime]){root.textContent='한국 경기국면 미분류 · 연결 분석 보류';return}
 series=confirmation(sample,kr,now.regime,{minN,threshold})
 if(!selected)selected=(series.find(r=>r.past.nExcess>=minN)||series[0]).factor
 root.innerHTML=`<div class="d5" id="confirmation">${home?hero(kr,now,series):''}${source.market.stale||source.validation?.market==='STALE'||source===initial?'<p class="d5delay">공개 시세 지연 · 마지막 확인 '+safe(source.market.asOf)+'　/　스타일 '+sample.date+'　/　국면 '+now.month+'</p>':''}${home?briefing7(series):""}${matrix(series,now)}${cross7(kr)}<div id="valuation">${links(now)}</div></div>`
}
if(root&&!location.pathname.startsWith('/admin')){
 root.addEventListener('click',e=>{
  const el=e.target.closest('[data-feature],[data-industry]')
  if(!el)return
  if(el.dataset.feature)selected=el.dataset.feature
  route=saveRoute({factor:selected,sector:el.dataset.industry||'ALL',scope:el.dataset.industry&&el.dataset.industry!=='ALL'?'sector':'market',date:sample.date})
  paint()
 })
 root.addEventListener('change',e=>{
  const {select,sync}=e.target.dataset
  if(select==='field7'||select==='model7'){
    if(select==='field7')field7=e.target.value
    else model7=e.target.value
    const table=root.querySelector('#cross7')
    table.outerHTML=cross7(kalmanSeries(koreaModel(source.macro).series))
    root.querySelector('[data-select="'+select+'"]')?.focus({preventScroll:true})
    return
  }
  if(select==='n')minN=+e.target.value
  else if(select==='limit')threshold=+e.target.value
  else if(select==='weight')route=saveRoute({w:e.target.value})
  else if(select==='factor'){selected=e.target.value;route=saveRoute({factor:selected,sector:'ALL'})}
  else if(sync!==undefined){tableOrder=e.target.checked;order();return}
  else return
  paint()
 })
 function order(){
   const block=root.querySelector('#d5Ranks')
   if(block&&series)block.innerHTML=rankBars(tableOrder&&sorted?sorted.map(k=>series.find(r=>r.factor===k)).filter(Boolean):series)
 }
 root.addEventListener('qp-sorted',e=>{if(e.target.id==='d5Confirmation'){sorted=e.detail.keys;order()}})
 document.addEventListener('qp-dashboard',e=>{source=e.detail;paint()})
 addEventListener('hashchange',paint)
 paint()
 const response=path=>fetch(path,{credentials:'omit',signal:AbortSignal.timeout(30000)}).then(r=>r.ok?r.json():null).catch(()=>null)
 Promise.all([loadHistory(),loadPrices().catch(()=>null),response('/api/history?financials=1'),response('/api/research')]).then(([h,p,f,r])=>{
   if(koreaModel(r?.macro)&&r.market?.asOf>=source.market.asOf)source=r
   if(validRisk(h?.risk)&&h.risk.confirmation&&h.risk.asOf>=sample.date)sample=h.risk.confirmation
   if(p)tape=buildTape(p.days)
   else fail='시세 수신 지연 · 업종과 종목은 다음 조회에 재시도합니다.'
   financials=f?.rows?.length&&!f.stale?f.rows:null
   filingThrough=financials?f.asOf:null
   paint()
  if(location.hash==='#spreads')root.querySelector('#spreads')?.scrollIntoView()
 }).catch(()=>{fail='자료 대조 실패 · 마지막 월별 검증본을 유지합니다.';tape=null;paint()})
}
