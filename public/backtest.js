import {simulate,defaults,kinds,factors,phases,monthly,firstUsable,summarize,parseReleases} from './backtest-engine.js'
import {safe,percent,signed,tone,buttons} from './terminal-chart.js'
import {buildTape,scoreStocks} from './stock-engine.js'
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
const table=(title,cols,items)=>'<div class="scroll reportGrid"><table aria-label="'+title+'"><thead><tr>'+cols.map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+items.map(row=>'<tr>'+row.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'
const section=(title,content,aside='')=>'<section class="termCard"><div class="termHead"><h2>'+title+'</h2>'+aside+'</div>'+content+'</section>'
const group=(title,content)=>'<details><summary>'+title+'</summary>'+content+'</details>'
const bm={kospi:'코스피',kosdaq:'코스닥',cash:'현금'}
const methods={fixed:'고정 비중',momentum:'6개월 강세 시장',lowVol:'12개월 저변동 시장',walk:'순차 검증'}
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
function setDates(){
  const f=form(),dd=dates()
  const p={...defaults,mode,method:f.elements.method?.value,factor:f.elements.factor?.value,sleeves:f.elements.sleeves?.value}
  const possible=dd.slice(firstUsable(p))
  for(const id of ['from','to']){
    const el=f.elements[id],value=el.value
    el.innerHTML=htmlDates(possible)
    el.value=possible.includes(value)?value:id==='to'?dd.at(-1):possible[0]
  }
  if(p.method==='walk')f.elements.frequency.value='month'
  if(p.method&&f.elements.method)f.elements.method.closest('.btFields').querySelector('.btHint').textContent=({
    fixed:'코스피와 코스닥 가격지수를 배분하며 남은 비중은 코스닥에 배정합니다.',
    momentum:'신호일까지 6개월 누적 수익률이 더 높은 시장을 선택합니다. 동률이면 반씩 배분합니다.',
    lowVol:'신호일까지 12개월 수익률의 표본 변동성이 더 낮은 시장을 선택합니다.',
    walk:'24개월 학습, 12개월 검증, 이후 6개월 성과를 반복 측정합니다. 월간 리밸런싱만 지원합니다.'
  })[p.method]
  if(f.elements.allocation)f.elements.allocation.parentElement.hidden=p.method!=='fixed'
  if(f.elements.allocation)f.elements.allocation.disabled=p.method!=='fixed'
  if(mode==='regime')for(const [k,l] of Object.entries(phases)){
    f.elements[k].parentElement.firstChild.textContent=l+(p.sleeves==='indices'?' 코스피 (%)':' 강세 시장 (%)')
  }
  if(mode==='regime'&&releases.length){
    const month=releases[0].released.slice(0,7)
    const i=dd.findIndex((v,i)=>i>=firstUsable(p)&&dd[i-2]>month)
    if(i>=2)f.elements.from.value=dd[i]
  }
}
function strategy(){
  const longShort=mode==='pair'
  const style=select('factor','매수 특성',factors,factor)
  const weight=select('weighting','바스켓 가중',{equal:'동일가중',cap:'시가총액가중',...(mode==='portfolio'?{custom:'직접 지정'}:{})},'equal')
  if(mode==='index')return '<div class="btFields">'+select('method','지수 전략',methods,'fixed')+field('allocation','코스피 비중 (%)',50)+
    '<div class="btHint">코스피와 코스닥 가격지수 배분 · 남은 비중은 코스닥에 배정합니다. <a href="/methodology.html">산출 기준 ↗</a></div></div>'
  if(mode==='regime')return '<div class="btFields">'+select('model','한국 국면',{raw:'원지수',kalman:'칼만 연구 모형'},'raw')+
    select('sleeves','배분 대상',{indices:'코스피 / 코스닥',styles:'강세 / 저변동 시장'},'indices')+
    Object.entries(phases).map(([k,l])=>field(k,l+' 코스피 (%)',50)).join('')+'</div>'+
    '<div class="btRelease"><label>최초 공표 이력 CSV<input name="vintage" type="file" accept=".csv,text/csv"></label><span id="btReleaseState">'+(releases.length?releases.length+'개월 확인':'공표일 자료 대기')+'</span></div>'+
    note('월별 첫 발표 당시의 국면 자료만 기기에서 읽습니다. 헤더는 <code>month,released,raw,kalman</code>이며 월은 YYYY-MM, 실제 공표일은 YYYY-MM-DD, 분류는 Recovery, Expansion, Slowdown, Contraction입니다. 관측월 다음 달 이후의 발표만 허용합니다. 공개 개정치로 대체하지 않습니다. 입력 비중은 첫 번째 전략에, 나머지는 두 번째 전략에 배분합니다. 강세와 저변동은 두 시장 중 각각 직전 6개월 수익률이 높거나 12개월 변동성이 낮은 시장입니다.')
  if(mode==='portfolio'){
    const picks=code?[code]:scoreStocks(tape,0).slice(0,2).map(s=>s.code)
    const preset=picks.map(c=>c+' '+(100/picks.length)).join(', ')
    return '<div class="btFields"><label class="btCodes">종목코드와 비중 (%) · 쉼표 구분<input type="text" name="tickers" autocomplete="off" maxlength="3000" value="'+safe(preset)+'" required></label>'+weight+field('limit','종목당 상한 (%)',100,.01)+'</div>'+
      note('직접 지정일 때만 입력한 비중이 적용됩니다. '+(code?'선택한 종목으로 시작합니다.':'기본 구성은 수신 첫날 시총 상위 2개 종목입니다.'))
  }
  const mixed=mode==='blend'
  return '<div class="btFields">'+(mixed?'':style)+select('market','모집단',{ALL:'전체',KOSPI:'코스피',KOSDAQ:'코스닥'},'ALL')+weight+
    field('count',longShort?'한쪽 종목 수':'최대 종목 수',10,1,250,1)+field('quantile',longShort?'양쪽 분위 (%)':'상위 분위 (%)',20,1,longShort?50:100)+field('limit','종목당 상한 (%)',100,.01)+field('liquidity','거래대금 초과 (억원)',100,0,1000000)+
    (longShort?field('long','매수 (%)',100,.01)+field('short','매도 (%)',100,.01)+field('borrow','연 대차료 (%)',3):'')+'</div>'+
    (mixed?'<div class="btFields btMix">'+Object.entries(factors).map(([k,l])=>field(k,l+' (%)',defaults.blend[k]*100)).join('')+
      '<label class="btCheck"><input type="checkbox" checked name="winsor">±3σ 제한</label><label class="btCheck"><input type="checkbox" name="neutral">로그 시총 중립화</label></div>':'')+
    note((longShort?'매수 반대편을 매도합니다. 차입 가능 여부가 확인되지 않은 연구용 가상 롱숏입니다. ':mixed?'결측 종목 제외 후 횡단면 Z점수 합산 · 가중치 합계 100% · 업종 중립화 미적용. ':'')+'신호일 거래대금 기준을 통과한 종목의 순위로 구성합니다. 상위 분위와 최대 종목 수 중 작은 쪽을 적용합니다.')
}
function render(){
  const m=monthly(mode),available=m||tape.length>0
  latest=null;tab='wealth'
  root.innerHTML='<div class="btTabs">'+buttons('mode',Object.entries(kinds),mode)+'</div>'+
    (available?'<form id="btForm" class="termCard">'+strategy()+'<div class="btFields btMain"><label>첫 수익률<select name="from" required></select></label><label>종료<select name="to" required></select></label>'+
      select('frequency','리밸런싱',{...(!m?{day:'매일',week:'매주'}:{}),month:'매월',quarter:'분기',hold:'최초만'},m?'month':'week')+
      select('benchmark','비교 기준',m?bm:{kospi:bm.kospi,cash:bm.cash},mode==='pair'?'cash':'kospi')+
      field('money','초기 자산 (원)',100000000,1,1e15,1)+'<button id="btRun" type="submit">백테스트 실행</button></div>'+
      group('체결 비용 및 위험 관리','<div class="btFields">'+field('fee','편도 거래비용 (bp)',5,0,500)+field('buy','매수 슬리피지 (bp)',2,0,500)+field('sell','매도 슬리피지 (bp)',2,0,500)+field('rf','연 현금·무위험 (%)',0)+field('stop','최대 낙폭 한도 (%)',0)+
      '</div>'+note('손절 0%는 미사용입니다. 종가 기준 한도 도달 시 다음 관측 종가에 전량 매도하며 이후 현금으로 유지합니다. 갭과 비용으로 실제 손실이 더 클 수 있습니다.'))+
      '<p id="btMsg" role="status"></p></form><div id="btResults"></div>':
      section('일별 시세',note(loading?'시세와 거래일을 대조하고 있습니다.':'연속된 종목 시세가 없습니다. 상단 새로고침으로 다시 확인하세요. 월별 지수 배분은 이용할 수 있습니다.')))
  $('#progress').textContent=(m?status:tape.length?'종목 자료':'일별 시세')+' · '+dates().length+(m?'개월':'거래일')+(available?' · '+dates().at(-1):'')
  if(!available)return
  setDates()
  form().onsubmit=e=>{e.preventDefault();run()}
  form().oninput=()=>{
    revision++;latest=null
    $('#btResults').replaceChildren()
    $('#btMsg').textContent='설정이 변경됐습니다. 백테스트를 실행해 결과를 확인하세요.'
  }
  form().onchange=async e=>{
    const el=e.target
    if(['method','factor','sleeves'].includes(el.name))setDates()
    if(el.name==='vintage'){
      releases=[]
      try{
        const file=el.files[0]
        if(!file||file.size>100000)throw Error('100KB 이하의 월별 CSV를 선택하세요.')
        const data=parseReleases(await file.text())
        if(!el.isConnected||el.files[0]!==file)return
        releases=data
        $('#btReleaseState').textContent=releases.length+'개월 확인 · 원본 검증은 사용자 책임'
        setDates()
      }catch(err){if(el.isConnected)$('#btReleaseState').textContent=err.message}
    }
  }
  if(mode!=='regime'||releases.length)run()
}
function settings(){
  const data=new FormData(form()),p={...defaults,mode}
  for(const k of ['from','to','weighting','factor','frequency','benchmark','market','method','model','sleeves'])if(data.has(k))p[k]=data.get(k)
  for(const k of ['money','count','fee','buy','sell','liquidity'])if(data.has(k))p[k]=Number(data.get(k))
  for(const k of ['long','short','allocation','limit','borrow','stop','quantile','rf'])if(data.has(k))p[k]=Number(data.get(k))/100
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
    const p=settings(),data={months:archive.market.indexMonths,tape,score:scoreStocks,kospi:tape.map(x=>({date:x.date,value:x.kospi})),labels:labels(),releases}
    const result=simulate(data,p)
    if(mode==='regime'){
      result.releases=releases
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
    const title='QuantPort · '+fields.join(' / ')
    const exported='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+W+' '+(H+56)+'" width="1100" font-family="sans-serif" font-size="12" fill="none"><rect width="100%" height="100%" fill="var(--card)"/>'+svgText(12,18,title,'start')+svgText(12,38,rows[0].baseDate+' ~ '+rows.at(-1).date,'start')+'<g transform="translate(0 48)">'+content+'</g></svg>'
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
    note('사용자가 입력한 최초 공표 이력입니다. 원본 빈티지는 독립 검증하지 않았습니다. 공표월 다음 달 말 신호, 그 다음 달 말 체결을 가장 이른 전환 시점으로 삼습니다.'))
}
function show(x){
  const {stats:s,settings:p,rows,scale}=x,m=scale===12,last=rows.at(-1)
  const ratio=z=>Number.isFinite(z)?z.toFixed(2):'N/A'
  const stats=[['누적 수익률',color(s.total)],['초과 수익률',color(s.excess)+'p'],['최대 낙폭',pct(s.mdd)],['최종 평가액',money(p.money*last.nav)]]
  const aux=[['양수 비율',pct(s.hit)],['누적 회전율',pct(s.turnover)],['비용 효과',pct(s.costEffect)+'p']]
  if(s.cagr!==null)aux.push(['CAGR',pct(s.cagr)],['연 변동성',pct(s.volatility)],['샤프',ratio(s.sharpe)],['IR',ratio(s.ir)],['추적 오차',pct(s.te)])
  const cards=(a,cl)=>'<div class="'+cl+'">'+a.map(([k,v])=>'<div><span>'+k+'</span><strong>'+v+'</strong></div>').join('')+'</div>'
  const warning=(last.halted?'낙폭 한도 도달 후 다음 종가에 청산했습니다. ':last.pending?'낙폭 한도에 도달했지만 다음 종가가 없어 미체결 상태입니다. ':'')+
    (s.n<scale?'1년 미만 표본이므로 연율화 통계는 제외합니다. ':'')+
    (!m?'단기 연구이며 상장폐지·기업행동·수정주가 검증과 업종 중립화는 지원하지 않습니다. ':'')+
    (p.mode==='pair'?'공매도 차입 가능성과 증거금 제약은 적용하지 않았습니다. ':'')
  const nav=[['wealth','누적'],['active','초과'],['drawdown','낙폭'],['turnover','회전율'],['exposure','노출']]
  if(!m&&rows.some(r=>Number.isFinite(r.exposures.beta)))nav.push(['beta','베타'])
  if(!m&&rows.some(r=>Number.isFinite(r.exposures.trend)))nav.push(['signal','특성'])
  if(m&&s.n>=12)nav.push(['rolling','12M'],['ratios','샤프·IR'])
  const head='<div class="btStatus"><span>'+safe(kinds[mode])+'　·　'+rows[0].baseDate+' ~ '+last.date+'　·　'+s.n+(m?'개월':'거래일')+'　·　'+bm[p.benchmark]+' 대비</span><span>RUN　'+x.runId.slice(0,12)+'</span></div>'
  const assumptions='신호일 다음 관측 종가 체결 · 배당 및 세금 별도 반영 없음 · 편도 '+p.fee+'bp + 매수 '+p.buy+'bp / 매도 '+p.sell+'bp · 연 현금 '+pct(p.rf)+(mode==='pair'?' · 연 대차 '+pct(p.borrow):'')+' · 마지막 날 평가액 기준'
  $('#btResults').innerHTML=head+(warning?'<p class="btWarn">'+warning+'</p>':'')+cards(stats,'btKpis')+
    section('성과 추이','<div id="btChart"></div>'+cards(aux,'btAux')+note(assumptions),buttons('tab',nav,tab))+
    comparisons(x)+walkView(x)+(m?yearly(rows)+byPhase(rows):drill(x))+records(x)+
    note('한국주식데이터 · 금융위원회 공공데이터포털 및 금융감독원 DART · <a href="https://aikstockdata.com/licenses/aiksd-public-1.2.txt">비영리 이용 조건 ↗</a> · '+x.version+' · 가격 수익률 연구용 시뮬레이션')
  $('#btExport').onclick=()=>download(JSON.stringify(x,null,2),'application/json','json')
  draw()
}
root.addEventListener('click',e=>{
  const b=e.target.closest('button')
  if(b?.dataset.mode){
    mode=b.dataset.mode
    if(!monthly(mode)&&!tape.length&&!loading)loadPrices()
    else render()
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
let refreshing=false
async function loadPrices(){
  if(loading)return
  loading=true
  $('#refresh').disabled=true
  if(!tape.length)render()
  try{
    const next=buildTape((await fetchJSON('/api/prices')).days)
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
      if(full)f.elements.to.value=dates().at(-1)
      $('#progress').textContent=status+' · '+dates().length+'개월 · '+dates().at(-1)
      if(latest||(!$('#btMsg').textContent&&mode==='index'))run()
    }
  }catch{if(monthly(mode))$('#progress').textContent='최근 검증본 · '+dates().at(-1)}
  finally{refreshing=false;if(!loading)$('#refresh').disabled=false}
}
$('#refresh').onclick=load
load()
