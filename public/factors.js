import {localFactors,publicSpread} from './style-lab.js'
import {makeBatch} from './factor-csv.js'
import {openStore} from './factor-store.js'
import {FACTORS,analyze,compareMonthly} from './factor-stats.js'

const $=s=>document.querySelector(s)
const el=(tag,value='',cls='')=>{
  const node=document.createElement(tag)
  node.textContent=value
  if (cls) node.className=cls
  return node
}
const fmt=n=>n.toLocaleString('ko-KR')
const pct=(x,signed=true)=>Number.isFinite(x)?(x>0&&signed?'+':'')+(x*100).toLocaleString('ko-KR',{minimumFractionDigits:2,maximumFractionDigits:2})+'%':'표본 부족'
const num=x=>Number.isFinite(x)?x.toFixed(2):'표본 부족'
const kst=s=>new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'medium',timeStyle:'short',hourCycle:'h23'}).format(new Date(s))
const periods=['1W','1M','3M','6M','YTD','1Y']
const names={daily:'일별',monthly:'월별',unknown:'파일'}
const welcome={
  'MKT-RF':['시장 초과','코스피 수익률 − 무위험수익률'],
  SMB:['규모 효과','소형주 평균 − 대형주 평균'],
  HML:['가치 효과','장부가치 대비 저평가주 − 고평가주'],
  RMW:['고수익성','(EBITDA − 이자비용) / 장부자본 상위 − 하위'],
  CMA:['보수적 투자','총자산 증가율 하위 − 상위'],
  MOM:['가격 모멘텀','직전 1개월을 제외한 과거 11개월 강세주 − 약세주']
}
const labelFor=code=>welcome[code][0]+' · '+code
for (const box of document.querySelectorAll('.glossary')) for (const code of FACTORS) {
  const div=el('div')
  div.append(el('strong',labelFor(code)),el('p',welcome[code][1],'fine'))
  box.append(div)
}
const theme=$('#theme')
function setTheme(dark){
  document.documentElement.dataset.theme=dark?'dark':'light'
  theme.title=dark?'라이트 모드':'다크 모드'
  theme.setAttribute('aria-label',theme.title)
  theme.querySelector('use').setAttribute('href',dark?'#sun':'#moon')
  $('meta[name="theme-color"]').content=dark?'#0e151e':'#f5f7f9'
}
try {setTheme(localStorage.getItem('quantport.theme')!=='light')} catch {setTheme(true)}
theme.onclick=()=>{
  setTheme(document.documentElement.dataset.theme!=='dark')
  try {localStorage.setItem('quantport.theme',document.documentElement.dataset.theme)} catch {}
}

let store,frequency='monthly',period='1Y',model,weight='vw'
const pairs={},desk=localFactors($('#factorDesk'))
function applyWeight(w){
  if(w==='ew' && !Object.values(pairs).some(p=>p.ew.length)){
    message('동일가중 열이 있는 KoreaFactors 원본을 다시 가져오세요.',true)
    return
  }
  weight=w
  for(const freq of ['daily','monthly']){
    const pair=pairs[freq],rows=pair?.[weight]??[]
    if(!rows.length){delete data[freq];continue}
    data[freq]={complete:full(rows),count:pair.counts[weight],
      asOf:rows.at(-1).date,collected_at:pair.collected}
  }
  if(!data[frequency])frequency=data.daily?'daily':'monthly'
  $('#activeWeight').textContent=w==='vw'?'시가총액가중':'동일가중'
  desk(pairs.monthly,w,applyWeight)
  if(!pairs.monthly?.[w]?.length&&data.daily){
    $('#factorDesk').replaceChildren()
    const control=el('div','','tabs deskTabs')
    control.setAttribute('aria-label','가중 방식')
    for(const [k,label] of [['vw','시가총액가중'],['ew','동일가중']]){
      if(!pairs.daily?.[k]?.length)continue
      const button=el('button',label)
      button.setAttribute('aria-pressed',String(k===w))
      button.onclick=()=>applyWeight(k)
      control.append(button)
    }
    $('#factorDesk').append(control)
  }
  audit()
  render()
}
const data={},visible=new Set(FACTORS)
const activeCodes=()=>weight==='ew'?FACTORS.slice(1):FACTORS
// The swatches, series and inspection points share a single palette.
const colors=['var(--chart-ink,#344e91)','light-dark(#008678,#49c7b5)',
  'light-dark(#bb811b,#f1bd60)','light-dark(#8655a8,#c6a3ff)',
  'light-dark(#c3435f,#ff889b)','light-dark(#1286c6,#66d5ff)']
const color=code=>colors[FACTORS.indexOf(code)]
const full=rows=>rows.filter(row=>FACTORS.every(code=>Number.isFinite(row[code])))
function importer(open) {
  $('#importer').hidden=!open
  $('#manage').setAttribute('aria-expanded',String(open))
}
$('#manage').onclick=()=>importer($('#importer').hidden)
const message=(text,error=false)=>{
  $('#alert').textContent=text
  $('#alert').className=error?'error':''
}
function table(id,columns,rows) {
  const t=el('table')
  t.setAttribute('aria-label',$(id).closest('section').querySelector('h2').textContent)
  const head=t.createTHead().insertRow(),body=t.createTBody()
  for (const text of columns) {
    const th=el('th',text)
    th.scope='col'
    head.append(th)
  }
  for (const values of rows) {
    const tr=body.insertRow()
    for (const v of values) tr.append(v instanceof HTMLElement?v:el('td',v))
  }
  $(id).replaceChildren(t)
}
function rate(v,shade=false,asPct=true){
  const cell=el('td',asPct?pct(v):num(v))
  if (Number.isFinite(v)) {
    if (shade) {
      const alpha=Math.min(.45,Math.abs(v)*(asPct?4:.42))
      cell.style.backgroundColor='rgba('+(v>=0?'232,81,99':'57,127,236')+','+alpha+')'
    } else if (v) cell.className=v>0?'up':'down'
  }
  return cell
}
function label(code) {
  const node=el('td',welcome[code][0])
  node.append(el('small',code))
  return node
}
function render(){
  const d=data[frequency]
  $('#monitor').hidden=!d
  $('#blank').hidden=!!d
  const spread=$('#spread')
  if(!spread.dataset.loaded){
    publicSpread(spread)
    spread.dataset.loaded='true'
  }
  if(d&&!spread.parentElement.matches('details')){
    const extra=el('details','','panel guide')
    extra.append(el('summary','QuantPort 자체 롱숏 · 가격 기반'))
    $('#monitor').after(extra)
    extra.append(spread)
  }
  spread.hidden=false
  if (!d) return
  const codes=activeCodes()
  if(!codes.some(k=>visible.has(k)))visible.add(codes[0])
  for(const b of document.querySelectorAll('[data-code]')){
    b.hidden=!codes.includes(b.dataset.code)
    b.setAttribute('aria-pressed',String(visible.has(b.dataset.code)))
  }
  if (frequency==='monthly' && period==='1W') period='1M'
  for (const b of document.querySelectorAll('[data-f]')) {
    b.disabled=!data[b.dataset.f]
    b.setAttribute('aria-pressed',String(b.dataset.f===frequency))
  }
  model=analyze(d.complete,frequency,period)
  const available=periods.filter(w=>model.overview.every(item=>Number.isFinite(item.returns[w])))
  if(!model.count&&period!=='ALL'){
    period=available.at(-1)??'ALL'
    model=analyze(d.complete,frequency,period)
  }
  for (const b of document.querySelectorAll('[data-period]')) {
    b.hidden=b.dataset.period!=='ALL'&&!available.includes(b.dataset.period)
    b.disabled=b.hidden
    b.setAttribute('aria-pressed',String(b.dataset.period===period))
  }
  const m=model, target=period==='ALL'?'전체':period==='1Y'?'12M':period
  $('#basis').textContent=d.asOf+' 기준'
  $('#updated').textContent='마지막 가져오기 '+kst(d.collected_at)+' KST · '+fmt(d.count)+'건 · 공통 시작일 '+(d.complete[0]?.date??'자료 부족')
  $('#ranked').textContent=target+' · '+(frequency==='daily'?'일별 복리':'월별 공표값')+' 순위'
  const horizons=available.filter(w=>frequency==='daily'||w!=='1M')
  table('#latest',['팩터','순위',frequency==='daily'?'최근 1일':'최근 월',...horizons.map(w=>w==='1Y'?'12M':w)],
    m.overview.filter(x=>codes.includes(x.code)).sort((a,b)=>a.rank-b.rank).map(item=>[label(item.code),
      item.rank===null?'비교 제외':1+m.overview.filter(x=>codes.includes(x.code)&&x.rank!=null&&x.rank<item.rank).length,rate(item.latest),
      ...horizons.map(w=>rate(item.returns[w],w===period))]))
  table('#metrics',['팩터',...(m.count>1?['연율 수익률','연율 변동성','샤프지수']:[]),'최대낙폭','적중률'],m.stats.filter(v=>codes.includes(v.code)).map(v=>[
    label(v.code),...(m.count>1?[rate(v.annualReturn),pct(v.volatility,false),v.volatility===0?'변동 없음':num(v.sharpe)]:[]),rate(v.maxDrawdown),pct(v.hitRatio,false)]))
  $('#heatBasis').textContent=frequency==='daily'?'기간 내 일별 복리 · %':'공표 수익률 · %'
  $('#corrBasis').textContent=target+' · '+names[frequency]
  table('#heat',['기준월',...codes.map(c=>welcome[c][0])],[...m.heatmap].reverse().map(r=>[r.date,...codes.map(c=>rate(r[c],true))]))
  $('#heat').scrollTop=0
  const varying=codes.filter(c=>m.stats.find(s=>s.code===c)?.volatility>0)
  if(varying.length<2)$('#correlation').replaceChildren(el('p','변동이 있는 팩터 두 개와 관측치 두 건 이상이 필요합니다.','fine pad'))
  else table('#correlation',['팩터',...varying.map(c=>welcome[c][0])],varying.map(c=>[welcome[c][0],...varying.map(k=>rate(m.correlation[FACTORS.indexOf(c)][FACTORS.indexOf(k)],true,false))]))
  $('#span').textContent=m.count?m.start+' – '+m.asOf+' · '+fmt(m.count)+(frequency==='daily'?'일':'개월'):'자료 부족'
  renderPlot()
}
for (const b of document.querySelectorAll('[data-f]')) b.onclick=()=>{frequency=b.dataset.f;render()}
for (const w of [...periods,'ALL']) {
  const b=el('button',w==='ALL'?'전체':w==='1Y'?'12M':w)
  b.dataset.period=w
  b.onclick=()=>{period=w;render()}
  $('#range').append(b)
}
for (const code of FACTORS) {
  const b=el('button',welcome[code][0])
  b.title=labelFor(code)
  b.dataset.code=code
  b.style.setProperty('--series',color(code))
  b.setAttribute('aria-pressed','true')
  b.onclick=()=>{
    if (visible.has(code)) {
      if (activeCodes().filter(c=>visible.has(c)).length===1) return
      visible.delete(code)
    } else visible.add(code)
    b.setAttribute('aria-pressed',String(visible.has(code)))
    renderPlot()
  }
  $('#choices').append(b)
}

// One point per actual observation, preceded by a zero baseline.
const svg=$('#curve'),tooltip=$('#tooltip')
function svgEl(tag,attrs,text=''){
  const node=document.createElementNS(svg.namespaceURI,tag)
  for(const [k,v] of Object.entries(attrs)) node.setAttribute(k,v)
  node.textContent=text
  svg.append(node)
  return node
}
function renderPlot(){
  if (!model) return
  const chart=model.chart,n=chart.length
  $('#plot').hidden=!n
  $('#noChart').hidden=!!n
  tooltip.hidden=true
  svg.replaceChildren()
  if (!n) return
  const width=Math.max(260,Math.round($('#plot').clientWidth)),height=width<600?236:294
  const keys=activeCodes().filter(c=>visible.has(c))
  let lo=0,hi=0
  for(const row of chart) for(const code of keys) {
    const v=row[code]
    if (Number.isFinite(v)) {lo=Math.min(lo,v);hi=Math.max(hi,v)}
  }
  // Use round percentage intervals anchored at zero across all selected series.
  const unit=(hi-lo||.02)*100/5
  const power=10**Math.floor(Math.log10(unit))
  const interval=[1,2,2.5,5,10].find(k=>k*power>=unit)*power
  const step=interval/100
  const first=hi===lo?-2:Math.floor(lo/step)
  const last=hi===lo?2:Math.ceil(hi/step)
  const axis=i=>{
    const v=i*interval
    if(v===0)return '0%'
    if(Math.abs(v)>=10000||interval<.001)return v.toExponential(1)+'%'
    return (+v.toFixed(4))+'%'
  }
  const ticksY=Array.from({length:last-first+1},(_,i)=>first+i)
  const left=10+Math.max(...ticksY.map(i=>axis(i).length))*7,right=width-10
  const top=15,bottom=height-32
  const x=i=>left+(right-left)*i/n,y=v=>top+(last-v/step)/(last-first)*(bottom-top)
  svg.setAttribute('viewBox','0 0 '+width+' '+height)
  const line=(x1,x2,y1,y2,stroke)=>svgEl('line',{x1,x2,y1,y2,stroke,'stroke-width':1})
  for(const i of ticksY){
    const py=y(i*step)
    line(left,right,py,py,i?'var(--line)':'var(--quiet)')
    svgEl('text',{x:left-8,y:py+4,'text-anchor':'end',fill:i?'var(--muted)':'var(--ink)'},axis(i))
  }
  const ticks=Math.min(n,Math.max(2,Math.floor((right-left)/100)+1))
  for(let i=0;i<ticks;i++) {
    const ix=ticks===1?0:Math.round((n-1)*i/(ticks-1))
    const px=x(ix+1)
    line(px,px,bottom+1,bottom+5,'var(--quiet)')
    svgEl('text',{x:px,y:height-9,'text-anchor':i===ticks-1?'end':px<left+26?'start':'middle'},
      chart[ix].date.slice(n>245||frequency==='monthly'?0:5,n>245||frequency==='monthly'?7:10))
  }
  for(const code of keys) {
    let path='M'+left+' '+y(0),gap=false
    for (let i=0;i<n;i++) {
      const v=chart[i][code]
      if (!Number.isFinite(v)) {gap=true;continue}
      path+=(gap?'M':'L')+x(i+1).toFixed(2)+' '+y(v).toFixed(2)
      gap=false
    }
    svgEl('path',{d:path,stroke:color(code),'stroke-width':keys.length===1?2.4:1.9,'stroke-linejoin':'round',fill:'none'})
  }
  const marker=line(0,0,top,bottom,'var(--quiet)')
  marker.setAttribute('stroke-dasharray','3 3')
  const dots=new Map(keys.map(k=>[k,svgEl('circle',{r:4,fill:color(k),stroke:'var(--card)','stroke-width':1.5})]))
  function highlight(row,px){
    for(const [k,circle] of dots){
      const valid=Number.isFinite(row[k])
      circle.setAttribute('visibility',valid?'visible':'hidden')
      if(!valid)continue
      circle.setAttribute('cx',px)
      circle.setAttribute('cy',y(row[k]))
    }
  }
  let focus=n-1
  const hide=()=>{
    marker.setAttribute('visibility','hidden')
    highlight(chart.at(-1),right)
    tooltip.hidden=true
  }
  hide()
  function inspect(i) {
    focus=Math.min(n-1,Math.max(0,i))
    const row=chart[focus],px=x(focus+1)
    marker.setAttribute('x1',px);marker.setAttribute('x2',px);marker.setAttribute('visibility','visible')
    highlight(row,px)
    tooltip.replaceChildren(el('strong',row.date))
    for(const k of keys) {
      const r=el('div',welcome[k][0])
      r.style.setProperty('--series',color(k));r.append(el('b',pct(row[k])))
      tooltip.append(r)
    }
    tooltip.hidden=false
    tooltip.style.left=Math.max(0,Math.min(width-tooltip.offsetWidth,px>width/2?px-tooltip.offsetWidth-8:px+8))+'px'
  }
  svg.onpointermove=svg.onpointerdown=e=>inspect(Math.round(((e.clientX-svg.getBoundingClientRect().left)-left)/(right-left)*n)-1)
  svg.onpointerleave=svg.onblur=hide
  svg.onkeydown=e=>{
    if(e.key==='Escape') hide()
    if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) {
      e.preventDefault()
      inspect(e.key==='Home'?0:e.key==='End'?n-1:focus+(e.key==='ArrowLeft'?-1:1))
    }
  }
}
let previousWidth=0
new ResizeObserver(([entry])=>{
  const w=Math.floor(entry.contentRect.width)
  if (w && w!==previousWidth) {previousWidth=w;renderPlot()}
}).observe($('#plot'))

function resultText(entry){
  return entry.status==='error'?entry.error:
    '신규 '+fmt(entry.added)+' · 수정 '+fmt(entry.revised)+' · 동일 '+fmt(entry.unchanged)+'개 관측일'
}
async function loadLocal(){
  for(const freq of ['daily','monthly']){
    const s=await store.readPanel(freq)
    const info=$('#'+freq+'Info')
    if(!s.vw.length) {info.textContent='저장된 파일 없음';continue}
    pairs[freq]=s
    info.textContent=s.firstDate+' – '+s.asOf+' · '+'시총 '+fmt(s.counts.vw)+'건 · 동일 '+fmt(s.counts.ew)+'건'
  }
  const logs=await store.logs()
  $('#log').replaceChildren(...logs.map(l=>el('p',kst(l.collected_at)+' KST · '+names[l.frequency]+' · '+resultText(l))))
  $('#logbox').hidden=!logs.length
  applyWeight(Object.values(pairs).some(p=>p[weight].length)?weight:'vw')
}
function audit(){
  if (data.daily && data.monthly) {
    const report=compareMonthly(data.daily.complete,data.monthly.complete)
    const big=report.details.filter(d=>activeCodes().includes(d.code)).sort((a,b)=>Math.abs(b.diff)-Math.abs(a.diff)).slice(0,5)
    $('#auditText').replaceChildren(
      el('p','같은 최종 관측일을 가진 '+fmt(report.months)+'개월 · '+fmt(report.months*activeCodes().length)+'건 비교 · 1bp 초과 '+fmt(report.details.filter(d=>activeCodes().includes(d.code)).length)+'건 · 제외 '+report.skipped+'개월'),
      el('p','두 주기는 독립적으로 산출됩니다. 일별 복리와 월별 공표값의 차이는 진단용이며 공표값을 대체하지 않습니다. 월 안의 모든 거래일이 포함된 원본을 사용하세요.'),
      ...big.map(d=>el('p',d.date+' · '+d.code+'　일별 복리 '+pct(d.dailyCompound)+'　월별 공표 '+pct(d.monthlyReturn)+'　차이 '+num(d.diff*10000)+'bp')))
  } else $('#auditText').textContent='일별·월별 파일을 모두 가져오면 기준월별 수익률을 대조합니다.'

}
const input=$('#factorFiles'),pick=$('#pickFactors')
pick.onclick=()=>input.click()
input.onchange=async()=>{
  const files=[...input.files]
  input.value=''
  if (!files.length) return
  if(files.length>2) {message('일별 1개, 월별 1개까지 함께 선택할 수 있습니다.',true);return}
  pick.disabled=$('#manage').disabled=true
  message('원본의 날짜, 주기, 수익률과 중복을 확인하고 있습니다.')
  const results=[],seen=new Set()
  let failed=false
  try {
    for(const file of files) {
      let freq='unknown'
      try {
        if(!file.size || file.size>24*1024*1024 || !/\.csv$/i.test(file.name))
          throw Error('24MB 이하의 원본 CSV를 선택하세요.')
        const text=await file.text()
        freq=text.startsWith('date,')?'daily':text.startsWith('eom,')?'monthly':'unknown'
        if(freq==='unknown') throw Error('팩터 수익률 CSV의 첫 열은 date 또는 eom이어야 합니다.')
        if(seen.has(freq)) throw Error('같은 주기의 두 번째 파일을 제외했습니다.')
        seen.add(freq)
        const batch=makeBatch(text,freq,file)
        const result=await store.save(batch)
        results.push(names[freq]+' · '+resultText(result))
        if (files.length===1) frequency=freq
      } catch(error) {
        failed=true
        const reason=error.name==='QuotaExceededError'?'브라우저 저장 공간이 부족합니다.':error.message
        results.push(names[freq]+' · '+reason)
        await store.logFailure(freq,reason).catch(()=>{})
      }
    }
    await loadLocal()
    importer(failed)
    message(results.join(' / '),failed)
  } catch {message('로컬 저장소를 읽을 수 없습니다. 저장소 설정을 확인하고 다시 열어 주세요.',true)}
  finally {pick.disabled=$('#manage').disabled=false}
}

async function init(){
  try {
    store=await openStore()
    await loadLocal()
    importer(false)
    pick.disabled=false
  } catch {
    message('팩터 자료를 열려면 이 사이트의 브라우저 저장소 사용을 허용하세요.',true)
    $('#blank').hidden=false
    $('#spread').hidden=false
    publicSpread($('#spread'))
  }
}
init()
