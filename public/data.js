import {detailHistory} from './stock-engine.js'
const $=s=>document.querySelector(s)
const theme=$('#theme')
function setTheme(dark) {
  document.documentElement.dataset.theme=dark?'dark':'light'
  theme.querySelector('use').setAttribute('href',dark?'#sun':'#moon')
  theme.title=dark?'라이트 모드':'다크 모드'
  theme.setAttribute('aria-label',theme.title)
  $('meta[name="theme-color"]').content=dark?'#0e151e':'#f5f7f9'
}
try { setTheme(localStorage.getItem('quantport.theme')!=='light') } catch { setTheme(true) }
theme.onclick=()=>{
  setTheme(document.documentElement.dataset.theme!=='dark')
  try {localStorage.setItem('quantport.theme',document.documentElement.dataset.theme)} catch {}
}
function el(type,text='',cls='') {
  const node=document.createElement(type)
  node.textContent=text
  if (cls) node.className=cls
  return node
}
function ext(url,text='',cls='') {
  const a=el('a',text,cls)
  const to=new URL(url)
  if (to.protocol!=='https:') throw Error('URL')
  a.href=to.href
  a.target='_blank'
  a.rel='noopener noreferrer'
  return a
}
const errors={
  KEY_REQUIRED:'한국은행 기준금리, 국고채 3년, 원/달러 매매기준율은 인증키 등록 후 표시됩니다.',
  AUTH:'인증이 거절됐습니다. 운영자가 인증키와 이용 권한을 확인해야 합니다.',
  LIMIT:'조회 한도에 도달했습니다. 잠시 후 다시 시도해 주세요.',
  INVALID:'응답 형식이 달라 수치를 표시하지 않았습니다.',
  EMPTY:'최근 조회 기간에 표시할 자료가 없습니다.'
}
const sites={fred:['FRED','https://fred.stlouisfed.org/'],ecos:['ECOS','https://ecos.bok.or.kr/'],dart:['DART','https://dart.fss.or.kr/']}
const kst=t=>new Date(t).toLocaleTimeString('ko-KR',{hourCycle:'h23',timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit'})
function show(id,data) {
  const result=$('#'+id+' .result'), status=$('#'+id+' small')
  const [name,home]=sites[id]
  result.replaceChildren()
  status.className=''
  if (data.error) {
    const box=el('div','','empty')
    status.textContent=name+' · '+(data.error==='KEY_REQUIRED'?'인증 대기':'조회 지연')
    box.append(el('p',errors[data.error]||'자료를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.'),ext(home,name+' 원문 보기 ↗'))
    result.append(box)
    return
  }
  const list=el('div','',id==='dart'?'filings':'metrics')
  for (const item of data.items) {
    const link=ext(item.url)
    if (id==='dart') {
      link.append(el('strong',item.label),el('span',item.value),el('time',item.date.slice(5).replace('-','.')),el('i','↗'))
      link.title=item.date+' · '+item.label+' · '+item.value
    } else {
      link.append(el('span',item.label),el('strong',item.value),el('time',item.date))
      if (item.prev) {
        const krw=item.value.endsWith('원')
        const num=s=>parseFloat(s.replaceAll(',',''))
        const delta=Number(((num(item.value)-num(item.prev))*(krw?1:100)).toFixed(2))
        const change=el('b',delta===0?'보합':(delta>0?'+':'')+delta+(krw?'원':'bp'),delta>0?'up':delta<0?'down':'')
        change.title='직전 관측값 '+item.prev
        link.append(change)
      }
    }
    list.append(link)
  }
  const credit=el('div','','credit')
  credit.append(ext(data.url,data.credit+' ↗'))
  if (id==='fred' && data.mode==='api') credit.append(' ',ext('https://fred.stlouisfed.org/docs/api/terms_of_use.html','이 서비스를 이용하면 FRED® API 이용약관에 동의하게 됩니다.'))
  const mode=data.mode==='api'?'API':'공개 자료'
  status.textContent=data.source+' · '+(data.warning?'갱신 지연':mode)
  if (!data.warning) status.className='good'
  const note=el('div',id==='dart'?data.asOf+' 기준 · 최대 10건 · 원문 열기 ↗':'직전 관측값 대비 · 1bp = 0.01%p','note')
  note.append(el('span',kst(data.checkedAt)+' 확인'))
  result.append(list,note,credit)
}
let busy=false,last=0
async function refresh() {
  if (busy) return
  busy=true
  $('#refresh').disabled=true
  $('#progress').textContent='지표와 공시 확인 중'
  let available=0
  await Promise.all(Object.keys(sites).map(async id=>{
    const panel=$('#'+id+' .result')
    if (!panel.childElementCount) panel.append(el('p','자료를 불러오는 중입니다.','empty'))
    try {
      const response=await fetch('/api/insights?source='+id,{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(100000)})
      if (!response.ok) throw Error()
      const data=await response.json()
      show(id,data)
      if (data.items?.length && !data.warning) available++
    } catch {show(id,{error:'UPSTREAM'})}
  }))
  last=Date.now()
  $('#progress').textContent=available+' / 3개 자료 연결 · '+kst(last)+' 조회'
  $('#refresh').disabled=busy=false
}
$('#refresh').onclick=refresh
function due() {if (!document.hidden && Date.now()-last>=900000) refresh()}
document.addEventListener('visibilitychange',due)
setInterval(due,30000)
refresh()

// Only send a validated Korean code on a lookup, never partial keystrokes or overseas tickers.
const symbol=$('#symbol'), links=$('#links')
const kr=/^([A-Z0-9]{6})(?:\.(KS|KQ))?$/
function displayLinks() {
  const code=symbol.value.trim().toUpperCase()
  links.replaceChildren()
  const match=kr.exec(code)
  if (!match && !/^(?:\^?[A-Z][A-Z0-9.-]{0,15}(?:=[FX])?|[0-9]{1,6}\.[A-Z]{1,3})$/.test(code)) {
    links.append(el('p','한국 종목코드 6자리 또는 해외 티커를 입력하세요.','muted'))
    return
  }
  const row=(provider,options)=>{
    const wrap=el('div','','sourceRow')
    wrap.append(el('strong',provider))
    for (const [label,url] of options) wrap.append(ext(url,label+' ↗'))
    links.append(wrap)
  }
  const history=ticker=>'https://finance.yahoo.com/quote/'+encodeURIComponent(ticker)+'/history/'
  const base='https://stock.naver.com/domestic/stock/'+match?.[1]+'/'
  row('Yahoo Finance',match&&!match[2]?[['코스피',history(code+'.KS')],['코스닥',history(code+'.KQ')]]:[[code+' 시세',history(code)]])
  if (match) row('네이버 증권',[['시세',base+'price'],['수급',base+'tradingTrend'],['뉴스',base+'news']])
}
const out=$('#analysis'),lookup=$('#analyze'),horizon=$('#horizon')
let current=null,pending=null
function resetLookup(){
  pending?.abort()
  pending=null
  current=null
  horizon.disabled=true
  horizon.value='252'
  out.replaceChildren()
  displayLinks()
  lookup.disabled=!kr.test(symbol.value.trim().toUpperCase())
}
async function lookupHistory(){
  const code=kr.exec(symbol.value.trim().toUpperCase())?.[1]
  if(!code||pending)return
  const controller=pending=new AbortController()
  const timer=setTimeout(()=>controller.abort(),40000)
  lookup.disabled=horizon.disabled=true
  out.textContent=code+' 종가 확인 중'
  current=null
  try{
    const response=await fetch('/api/history?code='+code,{credentials:'omit',signal:controller.signal})
    if(!response.ok)throw Error()
    const result=await response.json()
    if(controller!==pending)return
    if(!Array.isArray(result?.series)||result.series.length>15000)throw Error()
    const history=detailHistory(result,code,result.asOf)
    if(!history)throw Error()
    const points=result.series.filter(x=>x.date>=history.first&&x.date<=history.last)
    for(const opt of horizon.options)opt.disabled=Number(opt.value)>=points.length
    if(horizon.selectedOptions[0]?.disabled)horizon.value='0'
    horizon.disabled=false
    current={points,result,limited:points.length<result.series.length}
    analyze()
  }catch{
    if(controller===pending){
      current=null
      horizon.disabled=true
      out.textContent=code+'의 연속 종가를 확인하지 못했습니다. 종목코드와 원문 시세를 확인해 주세요.'
    }
  }finally{
    clearTimeout(timer)
    if(controller===pending){pending=null;lookup.disabled=false}
  }
}
function initSymbol(){
  const initial=location.hash.slice(1).toUpperCase()
  symbol.value=kr.test(initial)?initial:'005930.KS'
  resetLookup()
  lookupHistory()
}
function analyze() {
  if(!current)return
  out.replaceChildren()
  const {result,limited}=current
  const length=Number(horizon.value)
  const points=length?current.points.slice(-length-1):current.points
  const f=points[0],l=points.at(-1),n=v=>v.toLocaleString('ko-KR',{maximumFractionDigits:6})
  const info=el('div','','totals')
  info.append(el('strong','종가 '+n(l.close)))
  if (points.length>1) {
    const pct=(l.close/f.close-1)*100
    info.append(el('strong',(pct>0?'+':'')+pct.toFixed(2)+'%',pct>0?'up':pct<0?'down':''))
  }
  out.append(el('p',result.code+' · '+f.date+' – '+l.date+' · '+n(points.length)+'일'),info)
  if (points.length>1) {
    const chart=document.createElementNS('http://www.w3.org/2000/svg','svg')
    const w=Math.max(250,out.clientWidth-32),right=w-6
    chart.setAttribute('viewBox','0 0 '+w+' 142')
    chart.setAttribute('role','img')
    chart.setAttribute('aria-label','거래일별 종가 추이')
    const draw=(tag,attrs,text='')=>{
      const node=document.createElementNS(chart.namespaceURI,tag)
      for(const [k,v] of Object.entries(attrs))node.setAttribute(k,v)
      node.textContent=text
      chart.append(node)
    }
    let lo=Infinity,hi=-Infinity
    for (const p of points){lo=Math.min(lo,p.close);hi=Math.max(hi,p.close)}
    const priceLabel=v=>n(v).length>11?v.toExponential(3):n(v)
    const left=8+7*Math.max(priceLabel(lo).length,priceLabel(hi).length)
    const x=i=>left+(right-left)*i/(points.length-1),y=v=>hi===lo?61:111-100*(v-lo)/(hi-lo)
    for(const value of hi===lo?[lo]:[lo,hi]){
      const py=y(value)
      draw('line',{x1:left,x2:right,y1:py,y2:py,stroke:'var(--edge)','stroke-width':1})
      draw('text',{x:left-7,y:py+4,'text-anchor':'end',stroke:'none',fill:'var(--muted)','font-size':11},priceLabel(value))
    }
    const base=y(f.close)
    draw('line',{x1:left,x2:right,y1:base,y2:base,stroke:'var(--quiet)','stroke-width':1,'stroke-dasharray':'3 4'})
    draw('polyline',{points:points.map((p,i)=>x(i)+','+y(p.close)).join(' '),fill:'none',stroke:'var(--chart-ink,#344e91)','stroke-width':2})
    draw('circle',{cx:right,cy:y(l.close),r:4.5,fill:'var(--accent)',stroke:'var(--card)','stroke-width':2})
    for(const [px,anchor,date] of [[left,'start',f.date],[right,'end',l.date]]){
      draw('text',{x:px,y:133,'text-anchor':anchor,stroke:'none',fill:'var(--muted)','font-size':11},date)
    }
    out.append(chart,el('p','최저 '+n(lo)+' · 최고 '+n(hi)+' · 첫 종가 대비 변동률'))
  }
  if (Number.isFinite(l.volume)&&l.volume>=0) out.append(el('p','마지막 거래량 '+n(l.volume)))
  if(limited)out.append(el('p','기준가 변경 또는 관측 공백 이후의 마지막 연속 구간만 사용했습니다.'))
  out.append(el('p','수정 전 종가 · 현금배당 제외 · 월당 21개 관측 기준입니다. 미확인 분할·병합이 수익률을 왜곡할 수 있습니다.'))
  if(typeof result.url==='string'&&result.url.startsWith('https://'))out.append(ext(result.url,(result.source||'시세 출처')+' ↗'))
  else if(result.source)out.append(el('p',result.source))
}
lookup.onclick=lookupHistory
horizon.onchange=analyze
symbol.oninput=resetLookup
symbol.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)lookupHistory()}
window.addEventListener('hashchange',initSymbol)
initSymbol()
