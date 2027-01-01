import {orderRows} from './sort-v5.js'
import {simulate,defaults,kinds,factors,phases,monthly,firstUsable,summarize,validateHistory,revisedHistory,regimeWindow,studyLegs,studyWindows,isStudy} from './backtest-engine.js'
import {safe,percent,signed,tone,buttons} from './terminal-chart.js'
import {buildTape,scoreStocks} from './stock-engine.js'
import {loadPrices as publicPrices,loadHistory} from './price-cache.js'
import {initial} from './initial-edition.js'
import {koreaModel} from './kr-model.js'
import {validateIndexMonths} from './index-strategies.js'

const $=q=>document.querySelector(q),root=$('#backtest')
const option=(v,t,s)=>'<option value="'+safe(v)+'" '+(v===s?'selected':'')+'>'+safe(t)+'</option>'
const select=(k,title,items,current)=>'<label>'+title+'<select name="'+k+'">'+Object.entries(items).map(([v,t])=>option(v,t,current)).join('')+'</select></label>'
const field=(k,title,value,min=0,max=100,step='any')=>'<label>'+title+'<input required type="number" inputmode="decimal" min="'+min+'" max="'+max+'" name="'+k+'" step="'+step+'" value="'+value+'"></label>'
const pct=x=>percent(x).replace(/^\+/,'')
const color=x=>'<b class="'+tone(x)+'">'+percent(x)+'</b>'
const money=x=>Math.round(x).toLocaleString('ko-KR')+'원'
const note=s=>'<p class="labCaption">'+s+'</p>'
const pages=[],pageSize=48
const rowsHTML=items=>items.map(row=>'<tr>'+row.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')
function table(title,cols,items){
  if(!items.length)return note(title+' · 조건에 해당하는 기록이 없습니다.')
  const page=items.length>pageSize?pages.push({items,start:0})-1:-1
  return '<div class="btTable" data-list="'+page+'"><div class="scroll reportGrid"><table aria-label="'+title+'"><thead><tr>'+cols.map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+rowsHTML(items.slice(0,pageSize))+'</tbody></table></div>'+
    (page<0?'':'<div class="btPager"><button type="button" data-step="-1" disabled>이전</button><span aria-live="polite">1~'+pageSize+' / '+items.length+'</span><button type="button" data-step="1">다음</button></div>')+'</div>'
}
function paginate(button){
  const panel=button.closest('.btTable'),list=pages[panel.dataset.list]
  const size=list.items.length
  list.start+=Number(button.dataset.step)*pageSize
  const start=list.start,end=Math.min(start+pageSize,size)
  panel.querySelector('tbody').innerHTML=rowsHTML(list.items.slice(start,end))
  panel.querySelector('.scroll').scrollTop=0
  panel.querySelector('span[aria-live]').textContent=(start+1)+'~'+end+' / '+size
  panel.querySelector('[data-step="-1"]').disabled=!start
  panel.querySelector('[data-step="1"]').disabled=end===size
}
const section=(title,content,aside='')=>'<section class="termCard"><div class="termHead"><h2>'+title+'</h2>'+aside+'</div>'+content+'</section>'
const group=(title,content)=>'<details><summary>'+title+'</summary>'+content+'</details>'
const bm={kospi:'코스피',kosdaq:'코스닥',cash:'현금'}
const methods={fixed:'고정 비중',core:'코어 70 · 전술 30',momentum:'6개월 강세 시장',lowVol:'12개월 저변동 시장',walk:'순차 검증'}
const templates={
  core:{label:'코어 70 · 전술 30',mode:'index',method:'core'},
  top:{label:'동일가중 상위 20',mode:'style',factor:'turnover',count:20},
  trend:{label:'모멘텀 상위 30',mode:'style',factor:'trend',count:30},
  lowVol:{label:'저변동성',mode:'style',factor:'vol',count:20},
  composite:{label:'멀티팩터 합성',mode:'blend'},
  rotation:{label:'한국 국면 순환',mode:'regime'},
  strong:{label:'강세 매수 · 약세 매도',mode:'pair',factor:'trend'}
}
const templateMenu=()=>'<div class="btTemplates">'+select('template','연구 프리셋',{'':'전략 선택',...Object.fromEntries(Object.entries(templates).map(([k,v])=>[k,v.label]))},preset)+
  '<span>선택하면 연구용 기본값을 적용합니다. 퀄리티·가치 조합은 공시 시점별 재무 이력 확보 전까지 제공하지 않습니다.</span></div>'
let study=null,preset='',historyState='최초 관측 기록 확인 중',historyReady=false
// Labels at m are only used at m+2 in the revised-data study. Never assign them publication dates.
const rotationMix={Recovery:60,Expansion:70,Slowdown:30,Contraction:20}
const mapping={momentum:'trend',lowVol:'vol',lowBeta:'beta',liquid:'turnover',small:'cap'}
const q=new URLSearchParams(location.search)
let mode=Object.hasOwn(kinds,q.get('mode'))?q.get('mode'):'index'
const factor=Object.hasOwn(mapping,q.get('factor'))?mapping[q.get('factor')]:'trend'
const code=/^[0-9A-Z]{6}$/.test(q.get('code')||'')?q.get('code'):null
let archive=initial,tape=[],releases=[],status='저장된 검증본',loading=false,latest=null,tab='wealth',revision=0
const labels=()=>koreaModel(archive.macro)?.series||[]
const dates=()=>monthly(mode)?archive.market.indexMonths.map(x=>x.month):tape.map(x=>x.date)
const htmlDates=dd=>dd.map(d=>option(d,d,false)).join('')
const form=() => $('#btForm')
function enableStudy(){
  const el=mode==='index'?form()?.elements.method:mode==='regime'?form()?.elements.sleeves:null
  if(!el||!study?.rows?.length)return
  const value=mode==='index'?'study':'sample'
  if(!Array.from(el.options).some(o=>o.value===value))el.insertAdjacentHTML('beforeend',option(value,
    mode==='index'?'고정 종목 표본 · 연구':'고정 표본 · 강세 / 저변동'))
}
const studyCaution='2026.12.29 시총 상위 200개 고정 표본 · 생존편향 및 비수정 가격에 유의하세요. 종목 교체 비용을 제외하고 전략 간 배분 비용만 반영합니다.'
function studyPanel(){
  if(!monthly(mode))return ''
  const legs=mode==='index'?studyLegs:Object.fromEntries(['momentum','midTrend','longTrend'].map(k=>[k,studyLegs[k]]))
  return '<div id="btStudy" hidden><div class="btFields">'+select('studyLeg',mode==='index'?'연구 바스켓':'강세 기준',legs,'momentum')+
    select('studyWindow','연속 표본 구간',{},'')+'</div><div class="btRelease" role="status" id="btStudyState"></div>'+
    note(studyCaution+' 각 바스켓은 신호일 기준 상·하위 20% 동일가중으로 매월 교체합니다. 선택한 리밸런싱은 바스켓 간 배분에만 적용됩니다.')+'</div>'
}
function setDates(){
  const f=form(),dd=dates()
  const p={...defaults,mode,method:f.elements.method?.value,factor:f.elements.factor?.value,sleeves:f.elements.sleeves?.value}
  let possible=dd.slice(firstUsable(p)),series=[]
  $('#btRun').disabled=false
  if(mode==='regime'){
    p.evidence=f.elements.evidence.value
    const revised=p.evidence==='revised'
    series=revised?revisedHistory(labels()):releases
    possible=regimeWindow(archive.market.indexMonths,p,series)
    $('#btReleaseState').textContent=(revised?'개정치 연구 · 발표 당시 검증 불가':historyState)+' · '+series.length+'개월 · '+
      (series.length?'최근 관측월 '+series.at(-1).month+(revised?'':' · 기록일 '+series.at(-1).released):'최근 기록 없음')+
      ' · 수익률 표본 '+possible.length+'개월'
    $('#btRun').disabled=!possible.length
    $('#btSignalRule').textContent=revised?
      '과거 개정 국면을 2개월 뒤 신호에 적용합니다. 3개월 뒤 월말 체결, 4개월 뒤 첫 손익입니다. 실제 발표일이나 매매 가능 성과로 해석할 수 없습니다.':
      '신호월 직전 두 달에 처음 확인한 국면 중 최신 관측월을 선택합니다. 공표기관의 최초 발표 시각은 검증되지 않았습니다. 체결 후 손익이 쌓인 최근 연속 구간만 사용합니다.'
  }
  if(monthly(mode)){
    const visible=isStudy(p),win=f.elements.studyWindow,leg=f.elements.studyLeg
    $('#btStudy').hidden=!visible
    leg.disabled=win.disabled=!visible
    if(visible){
      p.studyLeg=leg.value
      const runs=studyWindows(archive.market.indexMonths,p,study?.rows||[],series)
      const prior=win.value
      win.innerHTML=runs.map(r=>option(r[0],r[0]+' ~ '+r.at(-1)+' · '+r.length+'개월',prior)).join('')
      possible=runs.find(r=>r[0]===win.value)||[]
      $('#btRun').disabled=!possible.length
      $('#btStudyState').textContent=possible.length?'연속 구간 '+runs.length+'개 · 최장 '+runs[0].length+'개월 · 결측 구간 연결 제외':
        '공통 관측 구간이 없습니다. 다른 기준을 선택하세요.'
    }
  }
  for(const id of ['from','to']){
    const el=f.elements[id],value=el.value
    el.innerHTML=htmlDates(possible)
    el.value=possible.includes(value)?value:(id==='to'?possible.at(-1):possible[0])||''
  }
  if(p.method==='walk')f.elements.frequency.value='month'
  if(p.method&&f.elements.method)f.elements.method.closest('.btFields').querySelector('.btHint').textContent=({
    study:'지수와 별도로 실제 종목 표본에서 산출한 동일가중 바스켓을 연구합니다.',
    fixed:'투자분 중 코스피와 코스닥 가격지수를 배분합니다. 나머지는 코스닥입니다.',
    core:'코스피 70%를 기본으로 30%는 직전 6개월 강세 시장에 배분합니다. 동률이면 전술 비중을 반씩 나눕니다.',
    momentum:'신호일까지 6개월 누적 수익률이 더 높은 시장을 선택합니다. 동률이면 반씩 배분합니다.',
    lowVol:'신호일까지 12개월 수익률의 표본 변동성이 더 낮은 시장을 선택합니다.',
    walk:'24개월 학습, 12개월 검증, 이후 6개월 성과를 반복 측정합니다. 월간 리밸런싱만 지원합니다.'
  })[p.method]
  if(f.elements.allocation)f.elements.allocation.parentElement.hidden=p.method!=='fixed'
  if(f.elements.allocation)f.elements.allocation.disabled=p.method!=='fixed'
  if(mode==='regime')for(const [k,l] of Object.entries(phases)){
    f.elements[k].parentElement.firstChild.textContent=l+(p.sleeves==='indices'?' 코스피 (%)':' 강세 (%)')
  }
  if(mode==='pair'){
    const l=+f.elements.long.value,s=+f.elements.short.value
    $('#btPair').textContent='총 노출 '+(l+s).toFixed(1)+'% · 순 노출 '+(l-s).toFixed(1)+'% · 매수 후 잔여 현금 '+(100-l).toFixed(1)+'%'
  }
}
function strategy(){
  const longShort=mode==='pair',t=templates[preset]
  const style=select('factor','매수 특성',factors,t?.factor??factor)
  const weight=select('weighting','바스켓 가중',{equal:'동일가중',cap:'시가총액가중',...(mode==='portfolio'?{custom:'직접 지정'}:{})},'equal')
  if(mode==='index')return '<div class="btFields">'+select('method','지수 전략',methods,t?.method??'fixed')+field('allocation','코스피 비중 (%)',50)+
    '<div class="btHint"></div></div>'
  if(mode==='regime')return '<div class="btFields">'+select('evidence','자료 시점',{revised:'개정치 연구용',first_seen:'최초 관측 기록'},'revised')+
    select('model','한국 국면',{raw:'원지수',kalman:'칼만 연구 모형'},'raw')+
    select('sleeves','배분 대상',{indices:'코스피 / 코스닥',styles:'강세 / 저변동 시장'},'styles')+
    Object.entries(phases).map(([k,l])=>field(k,l+' 강세 시장 (%)',rotationMix[k])).join('')+'</div>'+
    '<div class="btRelease" role="status" id="btReleaseState"></div><p id="btSignalRule" class="labCaption"></p>'+
    note('각 국면의 첫 번째 전략 비중을 입력합니다. 나머지는 두 번째 전략에 배분합니다. 시장 배분의 강세·저변동은 각각 두 시장 중 과거 6개월 수익률 상위, 12개월 변동성 하위 시장입니다.')
  if(mode==='portfolio'){
    const picks=code?[code]:scoreStocks(tape,0).slice(0,2).map(s=>s.code)
    const initialWeights=picks.map(c=>c+' '+(100/picks.length)).join(', ')
    return '<div class="btFields"><label class="btCodes">종목코드와 비중 (%) · 쉼표 구분<input type="text" name="tickers" autocomplete="off" maxlength="3000" value="'+safe(initialWeights)+'" required></label>'+weight+field('limit','종목당 상한 (%)',100,.01)+'</div>'+
      note('직접 지정일 때만 입력한 비중이 적용됩니다. '+(code?'선택한 종목으로 시작합니다.':'기본 구성은 수신 첫날 시총 상위 2개 종목입니다.'))
  }
  const mixed=mode==='blend'
  return '<div class="btFields">'+(mixed?'':style)+select('market','모집단',{ALL:'전체',KOSPI:'코스피',KOSDAQ:'코스닥'},'ALL')+weight+
    field('count',longShort?'한쪽 종목 수':'최대 종목 수',t?.count??10,1,250,1)+field('quantile',longShort?'양쪽 분위 (%)':'상위 분위 (%)',20,1,longShort?50:100)+field('limit','종목당 상한 (%)',100,.01)+field('liquidity','거래대금 초과 (억원)',100,0,1000000)+
    (longShort?field('long','매수 (%)',100,.01)+field('short','매도 (%)',100,.01)+field('borrow','연 대차료 (%)',3):'')+'</div>'+
    (longShort?'<div id="btPair" class="btRelease"></div>':'')+
    (mixed?'<div class="btFields btMix">'+Object.entries(factors).map(([k,l])=>field(k,l+' (%)',defaults.blend[k]*100)).join('')+
      '<label class="btCheck"><input type="checkbox" checked name="winsor">±3σ 제한</label><label class="btCheck"><input type="checkbox" name="neutral">로그 시총 중립화</label></div>':'')+
    note((longShort?'매수 반대편을 매도합니다. 차입 가능 여부가 확인되지 않은 연구용 가상 롱숏입니다. ':mixed?'결측 종목 제외 후 횡단면 Z점수 합산 · 가중치 합계 100% · 업종 중립화 미적용. ':'')+'신호일 거래대금 기준을 통과한 종목의 순위로 구성합니다. 상위 분위와 최대 종목 수 중 작은 쪽을 적용합니다.')
}
function render(){
  const m=monthly(mode),available=m||tape.length>0
  latest=null;tab='wealth'
  root.innerHTML='<div class="btTabs">'+buttons('mode',Object.entries(kinds),mode)+'</div>'+templateMenu()+
    (available?'<form id="btForm" class="termCard">'+strategy()+studyPanel()+'<div class="btFields btMain"><label>첫 수익률<select name="from" required></select></label><label>종료<select name="to" required></select></label>'+
      select('frequency','리밸런싱',{...(!m?{day:'매일',week:'매주'}:{}),month:'매월',quarter:'분기',hold:'최초만'},m?'month':'week')+
      select('benchmark','비교 기준',m?bm:{kospi:bm.kospi,cash:bm.cash},mode==='pair'?'cash':'kospi')+
      field('money','초기 자산 (원)',100000000,1,1e15,1)+(mode==='pair'?'':field('cash','목표 현금 (%)',0,0,99))+'<button id="btRun" type="submit">백테스트 실행</button></div>'+
      group('체결 비용 및 위험 관리','<div class="btFields">'+field('fee','편도 거래비용 (bp)',5,0,500)+field('buy','매수 슬리피지 (bp)',2,0,500)+field('sell','매도 슬리피지 (bp)',2,0,500)+field('rf','연 현금·무위험 (%)',0)+field('stop','최대 낙폭 한도 (%)',0)+
      '</div>'+note('손절 0%는 미사용입니다. 종가 기준 한도 도달 시 다음 관측 종가에 전량 매도하며 이후 현금으로 유지합니다. 갭과 비용으로 실제 손실이 더 클 수 있습니다.'))+
      '<p id="btMsg" role="status"></p></form><div id="btResults"></div>':
      section('일별 시세',note(loading?'시세와 거래일을 대조하고 있습니다.':'연속된 종목 시세가 없습니다. 상단 새로고침으로 다시 확인하세요. 월별 지수 배분은 이용할 수 있습니다.')))
  $('#progress').textContent=(m?status:tape.length?'종목 자료':'일별 시세')+' · '+dates().length+(m?'개월':'거래일')+(available?' · '+dates().at(-1):'')
  $('#backtest select[name="template"]').onchange=e=>{
    preset=e.target.value
    if(preset)mode=templates[preset].mode
    changeMode()
  }
  if(!available)return
  enableStudy()
  setDates()
  form().onsubmit=e=>{e.preventDefault();run()}
  form().oninput=()=>{
    revision++;latest=null
    $('#btResults').replaceChildren()
    $('#btMsg').textContent='설정이 변경됐습니다. 백테스트를 실행해 결과를 확인하세요.'
  }
  form().onchange=e=>{
    const el=e.target
    if(['evidence','sleeves','method','studyLeg','studyWindow'].includes(el.name))fReset()
    if(['method','factor','sleeves','long','short','evidence','studyLeg','studyWindow'].includes(el.name))setDates()
    if(mode==='regime'&&!$('#btRun').disabled&&el.name==='evidence')run()
    else if($('#btRun').disabled)$('#btMsg').textContent='확인 가능한 관측 기록과 이후 수익률의 공통 구간이 부족합니다.'
  }
  if(!$('#btRun').disabled)run()
}
function fReset(){
  form().elements.from.value=''
  form().elements.to.value=''
}
function settings(){
  const data=new FormData(form()),p={...defaults,mode}
  for(const k of ['from','to','weighting','factor','frequency','benchmark','market','method','model','sleeves','evidence','studyLeg'])if(data.has(k))p[k]=data.get(k)
  for(const k of ['money','count','fee','buy','sell','liquidity'])if(data.has(k))p[k]=Number(data.get(k))
  for(const k of ['long','short','allocation','limit','borrow','stop','quantile','rf','cash'])if(data.has(k))p[k]=Number(data.get(k))/100
  if(mode==='portfolio')p.portfolio=data.get('tickers').trim().split(/[,\n]+/).map(entry=>{
    const [code,weight,...rest]=entry.trim().toUpperCase().split(/\s+/)
    if(!/^[A-Z0-9]{6}$/.test(code)||rest.length)throw Error('종목코드와 비중을 쉼표로 구분하세요.')
    return {code,weight:p.weighting==='custom'?Number(weight)/100:null}
  })
  if(mode==='regime')p.mix=Object.fromEntries(Object.keys(phases).map(k=>[k,Number(data.get(k))/100]))
  if(mode==='blend'){
    p.blend=Object.fromEntries(Object.keys(factors).map(k=>[k,Number(data.get(k))/100]))
    p.neutral=data.has('neutral');p.winsor=data.has('winsor')
  }
  return p
}
async function run(){
  const ticket=++revision,el=$('#btResults'),msg=$('#btMsg')
  latest=null;el.replaceChildren();msg.textContent=''
  try{
    const p=settings(),data={months:archive.market.indexMonths,tape,score:scoreStocks,kospi:tape.map(x=>({date:x.date,value:x.kospi})),labels:labels(),releases,study}
    const result=simulate(data,p)
    if(mode==='regime'){
      result.pitVerified=false
      result.comparisons=['raw','kalman','fixed','equal'].map(key=>{
        const opts=['raw','kalman'].includes(key)?{...p,model:key}:{...p,mode:'index',method:'fixed',allocation:key==='fixed'?1:.5}
        return {key,stats:simulate(data,opts).stats}
      })
    }
    result.datasetEnd=dates().at(-1)
    result.labelModel='KR_PUBLIC_REGIME_V2'
    result.researchOnly=true
    const bytes=new TextEncoder().encode(JSON.stringify(result))
    const id=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(b=>b.toString(16).padStart(2,'0')).join('')
    if(!el.isConnected||ticket!==revision||msg.textContent)return
    result.runId=id
    latest=result;tab='wealth'
    show(result)
  }catch(err){
    if(!el.isConnected||ticket!==revision)return
    latest=null
    el.replaceChildren()
    msg.textContent=err.message
  }
}

const colors=['#1db4a5','#6796ef','#c28f3e','#d57389']
function draw(){
  const {rows,settings:p,scale}=latest
  const name=bm[p.benchmark],daily=scale===252
  const groups={wealth:['전략',name],active:['누적수익률 차이'],drawdown:['전략 낙폭'],turnover:['매매 회전율'],exposure:['총 노출','순 노출'],beta:['가중 베타'],signal:['20일 모멘텀','일 변동성'],...(daily?{}:{rolling:['12개월 수익률'],ratios:['12개월 샤프','12개월 IR']})}
  const fields=groups[tab],unit=['ratios','beta'].includes(tab)?'':tab==='active'?'%p':'%'
  const fmt=(v,d=2)=>Number.isFinite(v)?(unit?100*v:v).toFixed(d)+unit:'N/A'
  const records=rows.map((r,i)=>{
    const trailing=['rolling','ratios'].includes(tab)&&i>=11?summarize(rows.slice(i-11,i+1),12):null
    const values={wealth:[r.nav-1,r.bench-1],active:[r.nav-r.bench],drawdown:[r.dd],turnover:[r.turnover],exposure:[r.long+r.short,r.long-r.short],beta:[r.exposures.beta],signal:[r.exposures.trend,r.exposures.vol],rolling:[trailing?.total],ratios:[trailing?.sharpe,trailing?.ir]}[tab]
    return {date:r.date,values}
  })
  if(['wealth','active','drawdown'].includes(tab))records.unshift({date:rows[0].baseDate,values:fields.map(()=>0)})
  const values=records.flatMap(r=>r.values).filter(Number.isFinite)
  const target=$('#btChart')
  if(!values.length){target.innerHTML=note('해당 기간의 관측치가 부족하거나 변동성이 0입니다.');return}
  const mini=target.clientWidth<620,W=mini?390:920,H=mini?270:300,L=mini?64:78,R=W-32,B=H-30
  const lo=Math.min(...values,0),hi=Math.max(...values,0),range=hi-lo||.01
  const X=i=>L+(R-L)*(records.length===1?.5:i/(records.length-1)),Y=v=>B-6-(B-31)*(v-lo)/range
  const svgText=(x,y,s,anchor='end')=>'<text x="'+x+'" y="'+y+'" fill="var(--muted)" text-anchor="'+anchor+'">'+safe(s)+'</text>'
  let content=''
  for(let j=0;j<5;j++){
    const v=lo+(hi-lo)*j/4
    if(j&&hi===lo)break
    content+='<path d="M'+L+' '+Y(v)+' H'+R+'" stroke="var(--rule)"/>'+svgText(L-10,Y(v)+4,fmt(v,1))
  }
  const n=Math.min(records.length-1,mini?3:6)
  for(let j=0;j<=n;j++){
    const i=Math.round((records.length-1)*j/(n||1))
    content+=svgText(X(i),B+18,records[i].date.slice(daily?5:2).replace('-','.'),'middle')
  }
  content+='<path d="M'+L+' '+Y(0)+' H'+R+'" stroke="var(--edge)" stroke-dasharray="5 4"/>'
  fields.forEach((key,j)=>{
    let d='',drawing=false,last=-1
    records.forEach(({values},i)=>{
      const v=values[j]
      if(!Number.isFinite(v)){drawing=false;return}
      if(tab==='turnover'){
        content+='<path d="M'+X(i)+' '+Y(0)+'V'+Y(v)+'" stroke="'+colors[j]+'" stroke-width="'+Math.max(1,Math.min(23,(R-L)/records.length*.7))+'"/>'
        return
      }
      d+=(drawing?' L':' M')+X(i).toFixed(2)+' '+Y(v).toFixed(2)
      drawing=true;last=i
    })
    if(last<0)return
    if(j===0&&['wealth','drawdown'].includes(tab))content+='<path d="'+d+'L'+X(last)+' '+Y(0)+' L'+L+' '+Y(0)+'Z" fill="'+colors[0]+'" opacity=".09"/>'
    content+='<path d="'+d+'" stroke="'+colors[j]+'" stroke-width="2.3"/><circle cx="'+X(last)+'" cy="'+Y(records[last].values[j])+'" r="3.7" fill="'+colors[j]+'"/>'
  })
  target.innerHTML='<div class="btLegend">'+fields.map((f,i)=>'<span><i style="background:'+colors[i]+'"></i>'+safe(f)+' <b>'+fmt(records.at(-1).values[i])+'</b></span>').join('')+'<button type="button" id="btSvg">SVG 저장</button></div><div class="plotArea"><svg role="img" aria-label="'+safe(fields.join(' · '))+'" tabindex="0" class="trace" viewBox="0 0 '+W+' '+H+'">'+content+'<g></g></svg><div hidden class="plotInfo"></div></div>'
  if(tab==='beta'||tab==='signal')target.insertAdjacentHTML('beforeend',note('최근 신호일의 종목별 특성에 기간 초 실제 보유 비중과 매도 부호를 적용한 합입니다. 변동성 노출은 개별 일간 변동성의 가중합입니다.'))
  const svg=target.querySelector('svg'),tip=target.querySelector('.plotInfo'),guide=svg.querySelector('g')
  let current=records.length-1
  const display=i=>{
    current=Math.min(records.length-1,Math.max(0,i))
    const r=records[current]
    guide.innerHTML='<path d="M'+X(current)+' 5V'+B+'" stroke="var(--quiet)" stroke-dasharray="3 4"/>'
    tip.hidden=false
    tip.style[X(current)>W/2?'right':'left']='auto'
    tip.style[X(current)>W/2?'left':'right']='3%'
    tip.innerHTML='<strong>'+r.date+'</strong>'+fields.map((key,j)=>'<div>'+key+'　'+fmt(r.values[j])+'</div>').join('')
  }
  svg.onpointermove=e=>{const b=svg.getBoundingClientRect();display(Math.round(((e.clientX-b.left)*W/b.width-L)/(R-L)*(records.length-1)))}
  svg.onkeydown=e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();display(current+(e.key==='ArrowRight'?1:-1))}}
  svg.onpointerleave=svg.onblur=()=>{tip.hidden=true;guide.replaceChildren()}
  $('#btSvg').onclick=()=>{
    const vars=getComputedStyle(document.documentElement)
    const title='QuantPort · '+fields.join(' / ')+' · '+(unit||'배')+' · '+name+' 대비'+(mode==='regime'?(p.evidence==='revised'?' · 개정치 연구':' · 최초 관측 연구'):'')
    const exported='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+W+' '+(H+56)+'" width="1100" font-family="sans-serif" font-size="12" fill="none"><rect width="100%" height="100%" fill="var(--card)"/>'+svgText(12,18,title,'start')+svgText(12,38,rows[0].baseDate+' ~ '+rows.at(-1).date+' · '+rows.length+(daily?'거래일':'개월')+' · 한국주식데이터 · 금융위원회 공공데이터포털','start')+'<g transform="translate(0 48)">'+content+'</g></svg>'
    download(exported.replace(/var\((--[a-z-]+)\)/g,(_,k)=>vars.getPropertyValue(k)),'image/svg+xml','svg')
  }
}
function download(data,mime,suffix){
  const link=document.createElement('a')
  link.href=URL.createObjectURL(new Blob([data],{type:mime}));link.download='QuantPort-'+latest.runId.slice(0,12)+'.'+suffix
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),1500)
}
function yearly(rows){
  const years=[...new Set(rows.map(r=>r.date.slice(0,4)))]
  const grouped=years.map(y=>rows.filter(r=>r.date.startsWith(y)))
  const annual=table('연도별 성과',['연도','관측월','전략','비교 기준','수익률 차이','구간 낙폭'],grouped.map((a,i)=>{
    const x=summarize(a,12)
    return [years[i],a.length+'개월',color(x.total),color(x.benchmark),color(x.excess)+'p',pct(x.mdd)]
  }))
  const heat=grouped.map((a,i)=>{
    const first=+a[0].date.slice(-2),last=+a.at(-1).date.slice(-2)
    const gap=n=>n?'<td colspan="'+n+'" class="btOutside">기간 외</td>':''
    return '<tr><td>'+years[i]+'</td>'+gap(first-1)+a.map(x=>'<td style="background:color-mix(in srgb,var(--'+(x.r>0?'up':'down')+') '+Math.min(52,Math.abs(x.r)*390)+'%,transparent)" title="'+x.date+' · '+percent(x.r)+'">'+signed(100*x.r,1)+'</td>').join('')+gap(12-last)+'</tr>'
  }).join('')
  return section('월간 수익률','<div class="scroll reportGrid"><table aria-label="월간 수익률"><thead><tr><th>연도</th>'+Array.from({length:12},(_,i)=>'<th>'+(i+1)+'월</th>').join('')+'</tr></thead><tbody>'+heat+'</tbody></table></div>'+group('연도별 전략과 벤치마크 비교',annual),note('비용 차감 후 · 단위 %'))
}
function byPhase(rows){
  const lines=Object.entries(phases).flatMap(([key,name])=>{
    const matched=rows.filter(r=>r.regime===key)
    if(!matched.length)return []
    const avg=k=>matched.reduce((s,x)=>s+x[k],0)/matched.length
    return [[name,matched.length+'개월',color(avg('r')),color(avg('bm')),color(avg('r')-avg('bm'))+'p',pct(matched.filter(r=>r.r>0).length/matched.length)]]
  })
  return lines.length?section('한국 국면별 월평균',table('한국 국면별 성과',['국면','표본','전략','벤치마크','차이','양수 비율'],lines)+note('한국 공개 원지수 V2 · 동월의 최신 개정치가 있는 구간만 사후 분류합니다. 이 분류를 매매 신호로 사용하지 않습니다.')):''
}
function records(x){
  const {rows,orders,settings:p}=x
  const transactions=orders.flatMap(o=>o.trades.map(t=>[o.trade,safe({kospi:'코스피',kosdaq:'코스닥'}[t.code]||t.code),t.delta>0?'매수':'매도',pct(Math.abs(t.delta)),pct(t.fee)]))
  const trades=orders.map(o=>[o.signal,o.trade,o.reason==='stop'?'한도 도달':o.book.length+'개',o.trades.length+'건',pct(o.trades.reduce((s,t)=>s+Math.abs(t.delta),0)),pct(o.trades.reduce((s,t)=>s+t.fee,0))])
  const summary=table('리밸런싱',['신호','거래','목표 보유','매매','회전율','비용률'],trades)
  const history=table('손익 이력',['기간 말','전략','벤치마크','낙폭','총 노출','순 노출','매매·대차비용','평가액'],rows.map(r=>[r.date,color(r.r),color(r.bm),pct(r.dd),pct(r.long+r.short),pct(r.long-r.short),pct(r.cost),money(r.nav*p.money)]))
  const picked=table('전체 보유 이력',['기간 말','자산','기초 비중','가격 수익률','비용 전 기여도'],rows.flatMap(r=>r.positions.length?r.positions.map(x=>[r.date,safe(x.name||x.code)+(x.code.length===6?' · '+safe(x.code):''),pct(x.weight),color(x.r),color(x.impact)+'p']):[[r.date,'현금','100%',pct(r.rf),pct(r.rf)+'p']]))
  return section('실행 원장',group('신호일과 체결일 · '+orders.length+'회',summary)+group('전체 체결 내역',table('개별 체결',['일자','자산','방향','거래 비중','비용률'],transactions))+group('기간별 평가액과 익스포저',history)+group('전체 보유 종목 및 기여도',picked)+note('저장 파일에는 전략 설정, 관측 종목군, 종목별 점수와 신호일 목표 비중, 매매·보유 이력을 포함합니다. 원시 시세는 저장하지 않습니다.'),'<button id="btExport">실행 결과 JSON 저장</button>')
}
function drill(x){
  const {orders,rows}=x,positions=new Map()
  let prior=1
  for(const r of rows){
    for(const h of r.positions){
      const entry=positions.get(h.code)||{name:h.name,impact:0}
      entry.impact+=prior*h.impact;positions.set(h.code,entry)
    }
    prior=r.nav
  }
  const list=[...positions].sort((a,b)=>b[1].impact-a[1].impact)
  const summary=list.length>12?[...list.slice(0,6),...list.slice(-6)]:list
  const max=Math.max(.000001,...list.map(([,h])=>Math.abs(h.impact)))
  const chart=summary.map(([code,h])=>'<div class="btImpact"><span>'+safe(h.name||code)+'</span><div><i style="width:'+Math.abs(h.impact)*50/max+'%;'+(h.impact<0?'right':'left')+':50%;background:var(--'+(h.impact<0?'down':'up')+')"></i></div>'+color(h.impact)+'p</div>').join('')
  const ranked=orders.flatMap(o=>o.book.filter(x=>Number.isFinite(x.score)).map(h=>[o.signal,safe(h.name),h.code,signed(h.score,4),pct(h.target)]))
  const scores=ranked.length?group('종목별 신호일 점수와 비중',table('점수 이력',['신호','종목명','코드','선정 점수','비중'],ranked)):''
  return section('종목별 기여도',chart+note('각 기간 기초자산 대비 종목 손익을 최초 투자액 기준으로 합산합니다. 매매·대차 비용과 현금 이익을 뺀 가격 기여도입니다.')+scores,note(list.length>12?'상하위 각 6개':'거래 종목 '+list.length+'개'))
}
function walkView(x){
  if(!x.folds.length)return ''
  return section('순차 검증',table('순차 검증',['학습 시작','검증 시작','신호','테스트 구간','선택 전략','순수익률'],x.folds.map(f=>[f.train,f.validation,f.signal,f.from+' ~ '+f.to,methods[f.method],color(summarize(x.rows.filter(r=>r.date>=f.from&&r.date<=f.to),12).total)]))+
    note('24개월 학습 수익률이 가장 높은 전략을 고르고, 이어지는 12개월 검증에서 50:50 전략 이상이면 채택합니다. 검증 종료 다음 달 말에 체결해 이후 6개월마다 다시 평가합니다. 실제 비용 설정을 각 구간에 적용하며 학습·검증 구간에는 손절을 적용하지 않습니다.'))
}
function comparisons(x){
  if(!x.comparisons)return ''
  return section('국면 배분 비교',table('대안 비교',['전략','누적수익률','비교 기준 차이','낙폭','회전율'],x.comparisons.map(({key,stats})=>[
    {raw:'한국 원지수',kalman:'한국 칼만',fixed:'코스피 보유',equal:'매회 50:50'}[key],color(stats.total),color(stats.excess)+'p',pct(stats.mdd),pct(stats.turnover)]))+
    note(x.settings.evidence==='revised'?'개정치 연구입니다. 국면 관측월보다 2개월 뒤 신호를 적용하며 최초 공표 이력은 반영하지 않습니다.':'서버가 실제로 처음 관측한 월별 판정입니다. 공표기관의 최초 공표 시점과는 차이가 있을 수 있습니다.')+
    group('배분에 사용한 국면과 체결일',table('관측 이력',['국면 기준월','자료 시점','국면','신호','체결','투자 비중'],x.orders.filter(o=>o.book[0]?.release).map(o=>{
      const r=o.book[0].release
      return [r.month,r.kind==='revised'?'개정치':r.released,phases[r[x.settings.model]],o.signal,o.trade,o.book.map(b=>safe(b.name)+' '+pct(b.target)).join(' · ')]
    }))))
}
function explain(x){
  const a=x.attribution
  const base=table('손익 검산',['가격 기여','잔여 현금 이자','매매·대차 영향','누적 손익'],[[color(a.price)+'p',color(a.carry)+'p',color(-a.cost)+'p',color(a.net)]])
  let breakdown=''
  if(x.settings.mode==='blend'){
    const label={constant:'공통 수익',...factors,residual:'종목 고유 잔차'}
    breakdown='<h3>팩터별 가격 기여</h3>'+(a.factors?table('다중회귀 기여',['구성 항목','누적 가격 기여 (%p)'],Object.entries(a.factors).map(([key,value])=>[label[key],color(value)+'p']))+
      note('신호일 전체 적격 종목의 표준화 점수와 보유일 실제 수익률을 횡단면 회귀해 분해했습니다. 개별 종목의 손익 설명용이며 자체 매매 팩터의 수익률과는 구분합니다.'):
      note('완전 관측 '+a.used+' / '+x.rows.length+'거래일 · 표본 부족, 누락 또는 점수 간 선형 종속 시 기간 전체의 요인별 합산을 보류합니다.'))
  }
  return section('손익 분해',base+breakdown+note('기간 초 자산을 반영한 최초 투자액 대비 기여도입니다. 실제 거래비용의 누적 기여와 매기 비용을 제외한 가상 복리 경로의 차이는 복리 효과로 달라질 수 있습니다.'))
}
function show(x){
  pages.length=0
  const {stats:s,settings:p,rows,scale}=x,m=scale===12,last=rows.at(-1)
  const ratio=z=>Number.isFinite(z)?z.toFixed(2):'N/A'
  const stats=[['누적 수익률',color(s.total)],['초과 수익률',color(s.excess)+'p'],['최대 낙폭',pct(s.mdd)],['최종 평가액',money(p.money*last.nav)]]
  const aux=[['양수 비율',pct(s.hit)],['누적 회전율',pct(s.turnover)],['비용 효과',pct(s.costEffect)+'p']]
  if(s.cagr!==null)aux.push(['CAGR',pct(s.cagr)],['연 변동성',pct(s.volatility)],['샤프',ratio(s.sharpe)],['소르티노',ratio(s.sortino)],['IR',ratio(s.ir)],['칼마',ratio(s.calmar)],['추적 오차',pct(s.te)])
  else aux.push(...['CAGR','연 변동성','샤프','소르티노','IR','칼마','추적 오차'].map(k=>[k,'N/A']))
  const cards=(a,cl)=>'<div class="'+cl+'">'+a.map(([k,v])=>'<div><span>'+k+'</span><strong>'+v+'</strong></div>').join('')+'</div>'
  const warning=(p.mode==='regime'?(p.evidence==='revised'?'개정 자료 기반 사후 연구 · 실시간 공표 기준 운용 성과는 검증되지 않았습니다. ':'서버 최초 관측 기록 · 공식 최초 공표 시점은 미검증입니다. '):'')+
    (isStudy(p)?studyCaution+' ':'')+
    (last.halted?'낙폭 한도 도달 후 다음 종가에 청산했습니다. ':last.pending?'낙폭 한도에 도달했지만 다음 종가가 없어 미체결 상태입니다. ':'')+
    (s.n<scale?'1년 미만 표본의 연율화 통계는 N/A입니다. ':'')+
    (!m?'단기 연구이며 상장폐지·기업행동·수정주가 검증과 업종 중립화는 지원하지 않습니다. ':'')+
    (p.mode==='pair'?'공매도 차입 가능성과 증거금 제약은 적용하지 않았습니다. ':'')
  const nav=[['wealth','누적'],['active','초과'],['drawdown','낙폭'],['turnover','회전율'],['exposure','노출']]
  if(!m&&rows.some(r=>Number.isFinite(r.exposures.beta)))nav.push(['beta','베타'])
  if(!m&&rows.some(r=>Number.isFinite(r.exposures.trend)))nav.push(['signal','특성'])
  if(m&&s.n>=12)nav.push(['rolling','12M'],['ratios','샤프·IR'])
  const head='<div class="btStatus"><span>'+safe(kinds[mode])+'　·　'+rows[0].baseDate+' ~ '+last.date+'　·　'+s.n+(m?'개월':'거래일')+'　·　'+bm[p.benchmark]+' 대비</span><span>RUN　'+x.runId.slice(0,12)+'</span></div>'
  const assumptions='한국주식데이터 · '+(mode==='pair'?'':'목표 현금 '+pct(p.cash)+' · ')+'신호일 다음 관측 종가 체결 · 배당 및 세금 별도 반영 없음 · 편도 '+p.fee+'bp + 매수 '+p.buy+'bp / 매도 '+p.sell+'bp · 연 현금 '+pct(p.rf)+(mode==='pair'?' · 연 대차 '+pct(p.borrow):'')+' · 마지막 날 평가액 기준'
  $('#btResults').innerHTML=head+(warning?'<p class="btWarn">'+warning+'</p>':'')+cards(stats,'btKpis')+
    section('성과 추이','<div id="btChart"></div>'+cards(aux,'btAux')+note(assumptions),buttons('tab',nav,tab))+
    comparisons(x)+walkView(x)+(m?yearly(rows)+byPhase(rows):drill(x))+explain(x)+records(x)+
    note('한국주식데이터 · 금융위원회 공공데이터포털 및 금융감독원 DART · <a href="https://aikstockdata.com/licenses/aiksd-public-1.2.txt">비영리 이용 조건 ↗</a> · '+x.version+' · 가격 수익률 연구용 시뮬레이션')
  $('#btExport').onclick=()=>download(JSON.stringify(x,null,2),'application/json','json')
  draw()
}
root.addEventListener('click',e=>{
  const b=e.target.closest('button')
  if(b?.dataset.step){paginate(b);return}
  if(b?.dataset.mode){
    mode=b.dataset.mode
    preset=''
    changeMode()
  }
  if(b?.dataset.tab&&latest){
    tab=b.dataset.tab
    root.querySelectorAll('[data-tab]').forEach(x=>x.setAttribute('aria-pressed',String(x.dataset.tab===tab)))
    draw()
  }
})
let compact=innerWidth<720
window.addEventListener('resize',()=>{if(compact!==(innerWidth<720)){compact=!compact;if(latest)draw()}})
const fetchJSON=async url=>{
  const r=await fetch(url,{credentials:'omit',signal:AbortSignal.timeout(120000)})
  if(!r.ok)throw Error('조회 오류')
  return r.json()
}
function changeMode(){
  if(!monthly(mode)&&!tape.length&&!loading)loadPrices()
  else render()
  if(monthly(mode)&&!historyReady)loadObserved()
}
let historyPending=false
async function loadObserved(){
  if(historyPending)return
  historyPending=true
  try{
    const d=await loadHistory()
    if(d.study?.rows?.length){
      studyWindows(archive.market.indexMonths,{mode:'index',method:'study',studyLeg:'momentum'},d.study.rows)
      study=d.study
      enableStudy()
    }
    const rows=validateHistory(d.releases,'first_seen')
    if(releases.length&&rows.length<releases.length)throw Error()
    releases=rows
    historyState='서버 최초 관측 · 공표 시점 미검증'
    historyReady=true
  }catch{
    historyState=releases.length?'최초 관측 보관본 · 갱신 지연':'최초 관측 응답 미확인'
  }finally{
    historyPending=false
    if((mode==='regime'&&form()?.elements.evidence.value==='first_seen')||$('#btStudy')?.hidden===false){
      setDates()
      if(!$('#btRun').disabled&&(!$('#btMsg').textContent||latest))run()
    }
  }
}
let refreshing=false
async function loadPrices(){
  if(loading)return
  loading=true
  $('#refresh').disabled=true
  if(!tape.length)render()
  try{
    const next=buildTape((await publicPrices()).days)
    if(!tape.length||next.at(-1).date>=tape.at(-1).date)tape=next
    if(!monthly(mode)){
      if(!form())render()
      else{
        setDates()
        $('#progress').textContent='종목 자료 · '+tape.length+'거래일 · '+dates().at(-1)
        form().oninput()
      }
    }
  }catch{
    if(!monthly(mode))$('#progress').textContent=tape.length?'기존 검증본 · '+dates().at(-1):'시세 확인 필요'
  }finally{
    loading=false
    if(!monthly(mode)&&!tape.length)render()
    if(!refreshing)$('#refresh').disabled=false
  }
}
async function load(){
  if(monthly(mode))loadObserved()
  if(!monthly(mode))return loadPrices()
  if(refreshing)return
  refreshing=true
  if(!form())render()
  try{
    const d=await fetchJSON('/api/research')
    if(!validateIndexMonths(d.market?.indexMonths)||d.market.indexMonths.at(-1).month<archive.market.indexMonths.at(-1).month||!koreaModel(d.macro))throw Error()
    const previous=archive.market.indexMonths.at(-1).month
    archive=d;status='서버 검증본'
    if(monthly(mode)){
      const f=form(),full=f.elements.to.value===previous
      setDates()
      if(full&&mode!=='regime'&&f.elements.method.value!=='study')f.elements.to.value=dates().at(-1)
      $('#progress').textContent=status+' · '+dates().length+'개월 · '+dates().at(-1)
      if(!$('#btRun').disabled&&(latest||!$('#btMsg').textContent))run()
    }
  }catch{if(monthly(mode))$('#progress').textContent='최근 검증본 · '+dates().at(-1)}
  finally{refreshing=false;if(!loading)$('#refresh').disabled=false}
}
$('#refresh').onclick=load
load()

root.addEventListener('qp-reorder',event=>{
  const panel=event.target.closest('.btTable')
  const list=panel&&pages[panel.dataset.list]
  if(!list)return
  event.preventDefault()
  const {i,desc}=event.detail
  list.defaultOrder??=[...list.items]
  list.items=desc===null?[...list.defaultOrder]:orderRows(list.items,i,desc,(row,k)=>String(row[k]??'').replace(/<[^>]*>/g,'').trim())
  list.start=0
  panel.querySelector('tbody').innerHTML=rowsHTML(list.items.slice(0,pageSize))
  panel.querySelector('span[aria-live]').textContent='1~'+pageSize+' / '+list.items.length
  panel.querySelector('[data-step="-1"]').disabled=true
  panel.querySelector('[data-step="1"]').disabled=false
})
