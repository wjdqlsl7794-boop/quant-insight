import {regimeStyles} from './rotation-view.js'
import {regimeDesk} from './research.js'
import {KEYS,mergeInput,parseInput,template} from './regime-input.js'
import {BLOCKS,fitModel,withRealYield,confidence,complete} from './regime-model.js'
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
const labels=[
  ['ISM 제조업','NAPMPMI',''],['ISM 서비스업','NAPMNMI',''],['미국 소비자신뢰','CONCCONF',''],
  ['국채 10년 − 2년','USGG10YR − USGG2YR','%p','T10Y2Y'],
  ['S&P 500 선행 EPS 전년비','BEst EPS · 12MF','%'],
  ['2년 기대인플레이션','USGGBE02','%'],['5년 기대인플레이션','USGGBE05','%','T5YIE'],
  ['10년 기대인플레이션','USGGBE10','%','T10YIE'],['10년 실질금리','H15X10YR','%','FII10'],
  ['Baa 회사채 OAS','LCB1OAS','%p'],['글로벌 금융 스트레스','GFSI','']
]
const phases={
  Recovery:['회복','var(--phase-recovery,#0b9886)'],
  Expansion:['확장','var(--phase-expansion,#0059d5)'],
  Slowdown:['둔화','var(--phase-slowdown,#d09a29)'],
  Contraction:['수축','var(--phase-contraction,#cf516b)']
}
const name=p=>phases[p]?.[0]??'미판정'
const storageKey='quantport.macro.model-b.v1'
const num=(n,d=4)=>Number.isFinite(n)?(n>0?'+':'')+n.toFixed(d):'입력 대기'
const put=(id,s)=>$(id).textContent=s
const alertUser=(s,bad=false)=>{put('#alert',s);$('#alert').className=bad?'error':''}
let local=[],items=[],series=[],visible=[],range=36
function source(open) {
  $('#source').hidden=!open
  $('#importToggle').setAttribute('aria-expanded',String(open))
}
$('#importToggle').onclick=()=>source($('#source').hidden)
$('#sample').onclick=()=>{
  const a=el('a')
  a.download='quantport-regime.csv'
  a.href=URL.createObjectURL(new Blob(['\ufeff',template()],{type:'text/csv;charset=utf-8'}))
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),2000)
}
$('#upload').onclick=()=>$('#file').click()
$('#file').onchange=async event=>{
  const file=event.target.files[0]
  event.target.value=''
  if (!file) return
  try {
    if (file.size>2*1024*1024) throw Error('2MB 이하의 파일을 선택하세요.')
    const imported=parseInput(await file.text())
    const next=mergeInput(local,imported)
    const model=fitModel(withRealYield(next,items))
    let changed=0
    const prior=new Map(local.map(r=>[r.month,r]))
    for (const row of imported) for (const k of KEYS) {
      const old=prior.get(row.month)?.[k]
      if (old!=null && row[k]!=null && old!==row[k]) changed++
    }
    if (changed && !confirm('기존 값 '+changed+'개가 수정됩니다. 같은 자료의 개정본인지 확인하셨나요?')) return
    // Store manual observations only. FRED is used solely in this page's memory.
    localStorage.setItem(storageKey,JSON.stringify(next))
    local=next
    source(!model.series.length)
    render()
    alertUser('원자료 '+imported.length+'개월 반영 · 기존 값 '+changed+'개 수정')
  } catch(e){alertUser(e.message||'입력 파일과 저장 공간을 확인하세요.',true)}
}
$('#macroRemove').onclick=()=>{
  if (!confirm('이 브라우저에 저장한 경기국면 원자료를 모두 삭제할까요?')) return
  localStorage.removeItem(storageKey)
  local=[]
  render()
  alertUser('경기국면 원자료를 삭제했습니다.')
}

function inputs(rows) {
  const body=$('#inputsBody')
  body.replaceChildren()
  labels.forEach(([title,ticker,unit,id],index)=>{
    const key=KEYS[index],row=rows.findLast(r=>r[key]!=null)
    const points=items.find(i=>i.id===id)?.points??[]
    const recent=points.at(-1),originals=new Map(local.map(r=>[r.month,r[key]]))
    const common=points.findLast(p=>p.month<=series.at(-1)?.month && Number.isFinite(originals.get(p.month)))
    const tr=el('tr'),label=el('td',title)
    const fred=el('td'),last=el('td',id?'수신 대기':'직접 관리'),diff=el('td',id?'공통월 없음':'비교 제외')
    label.title=key
    if (row && originals.get(row.month)==null) label.append(el('small','FRED 자동 보완'))
    if (id) {
      const link=el('a',id+' ↗')
      link.href='https://fred.stlouisfed.org/series/'+id
      link.rel='noopener noreferrer'
      link.target='_blank'
      fred.append(link,el('small',id==='FII10'?' · 자동':' · 비교'))
      if (recent) {
        last.textContent=recent.value.toFixed(2)+unit
        last.append(el('br'),el('small',recent.month))
      }
      if (common) {
        diff.textContent=num((common.value-originals.get(common.month))*100,2)+'bp'
        diff.append(el('br'),el('small',common.month))
      }
    } else fred.textContent='파일 입력'
    tr.append(label,el('td',ticker),el('td',row?.month??'미입력'),el('td',row?String(+row[key].toFixed(4))+unit:'입력 대기'),fred,last,diff)
    body.append(tr)
  })
}

function grade() {
  const g=confidence(series.at(-1)?.regime,$('#cli').value,$('#sp').valueAsNumber)
  put('#grade',g??'판정 대기')
}
$('#cli').onchange=$('#sp').oninput=grade
function render() {
  $('#macroRemove').hidden=!local.length
  const rows=withRealYield(local,items)
  let model
  try {model=fitModel(rows)}
  catch(e){model={series:[],pending:rows};alertUser(e.message,true)}
  const old=series.at(-1)
  series=model.series
  void regimeStyles($('#regimeStyles'),series)
  void regimeDesk($("#regimeDesk"),series)
  inputs(rows)
  const current=series.at(-1),last=rows.at(-1),prev=series.at(-2)
  if (current?.month!==old?.month) {$('#cli').value='';$('#sp').value=''}
  grade()
  put('#vintage',current?current.month+' 관측':'최근 판정')
  put('#phase',current?name(current.regime):'입력 대기')
  put('#previous',current?('전월 '+name(prev?.regime)+' · '+(current.regime??'미판정')):'월간 원자료 필요')
  put('#level',num(current?.level,6))
  put('#delta',num(current?.delta,6))
  put('#inputMonth',last?last.month+' 원자료':'원자료 충족')
  const absent=KEYS.flatMap((key,i)=>last?.[key]==null?[labels[i][0]]:[])
  put('#macroCount',(last?11-absent.length:0)+' / 11')
  put('#coverage',series.length?series[0].month+' ~ '+current.month+' · '+series.length+'개월':'전체 표본 기준')
  put('#pending',!last?'11개 지표를 불러오면 국면 지수와 7개 블록별 기여도를 확인할 수 있습니다.':
    model.pending.length && !complete(last)?last.month+' 판정 보류 · '+absent.join(', ')+' 미입력':
    !current?'연속된 월별 자료와 지표별 변동이 필요합니다.':'')
  $('#charts').hidden=!current
  if (current) plot()
}

const svg=$('#lineChart'),slider=$('#asOf')
const svgEl=(tag,attrs,text='')=>{
  const node=document.createElementNS('http://www.w3.org/2000/svg',tag)
  for(const [key,val] of Object.entries(attrs)) node.setAttribute(key,val)
  node.textContent=text
  svg.append(node)
  return node
}
let x=()=>0,y=()=>0,step=0,guide,dot
function inspect() {
  const i=+slider.value,s=visible[i]
  if (!s) return
  const title=s.month+' · '+name(s.regime)+' '+num(s.level)
  put('#point',title)
  slider.setAttribute('aria-valuetext',title)
  guide.setAttribute('x1',x(i));guide.setAttribute('x2',x(i))
  dot.setAttribute('cx',x(i));dot.setAttribute('cy',y(s.level))
  put('#selected',s.month)
  const bars=$('#macroBars')
  bars.replaceChildren()
  const scale=Math.max(.0001,...s.blocks.map(Math.abs))
  BLOCKS.forEach(([label],i)=>{
    const row=el('div','','block'),track=el('div'),bar=el('i')
    const v=s.blocks[i],w=50*Math.abs(v)/scale
    bar.style.left=(v>=0?50:50-w)+'%'
    bar.style.width=w+'%'
    bar.style.background=v<0?'var(--quiet)':'var(--chart-ink,#344e91)'
    track.append(bar)
    row.append(el('span',label),track,el('b',num(v/7,3)))
    bars.append(row)
  })
  put('#raw','7개 기여도 합계 '+num(s.raw)+' · 필터 적용 전')
}
slider.oninput=inspect
function plot(keep=false) {
  if (!series.length) return
  visible=series.slice(-range)
  const n=visible.length
  for (const button of document.querySelectorAll('#macroRange button')) button.setAttribute('aria-pressed',String(+button.dataset.n===range))
  slider.max=n-1
  if(!keep) slider.value=n-1
  const w=Math.max(240,svg.clientWidth),h=svg.clientHeight||220,top=13,bottom=h-33
  const bound=Math.max(.1,Math.ceil(Math.max(...visible.map(v=>Math.abs(v.level)))*10)/10)
  const left=42,right=w-10
  step=(right-left)/n
  x=i=>left+(i+.5)*step
  y=v=>top+(bottom-top)*(1-v/bound)/2
  svg.replaceChildren()
  svg.setAttribute('viewBox','0 0 '+w+' '+h)
  // One shaded span per uninterrupted regime avoids hairline seams between months.
  for(let first=0;first<n;){
    const phase=visible[first].regime
    let end=first+1
    while(end<n&&visible[end].regime===phase) end++
    if(phase){
      const span={x:left+first*step,width:(end-first)*step,fill:phases[phase][1]}
      svgEl('rect',{...span,y:top,height:bottom-top,opacity:.075})
      svgEl('rect',{...span,y:bottom+3,height:4})
    }
    first=end
  }
  for(const ratio of [-1,-.5,0,.5,1]){
    const v=ratio*bound
    svgEl('line',{x1:left,x2:right,y1:y(v),y2:y(v),stroke:ratio?'var(--edge)':'var(--quiet)','stroke-width':ratio ? .8 : 1.2})
    svgEl('text',{x:left-8,y:y(v)+4,'text-anchor':'end',fill:ratio?'var(--muted)':'var(--ink)'},v.toFixed(2))
  }
  const ticks=Math.min(n,Math.max(2,Math.floor((right-left)/86)+1))
  for(let j=0;j<ticks;j++){
    const i=ticks===1?0:Math.round((n-1)*j/(ticks-1))
    const anchor=x(i)<left+25?'start':x(i)>right-25?'end':'middle'
    svgEl('text',{x:x(i),y:h-6,'text-anchor':anchor},visible[i].month)
  }
  svgEl('polyline',{points:visible.map((s,i)=>x(i)+','+y(s.level)).join(' '),fill:'none',stroke:'var(--chart-ink,#344e91)','stroke-width':2.25,'stroke-linejoin':'round'})
  guide=svgEl('line',{y1:top,y2:bottom,stroke:'var(--muted)','stroke-dasharray':'2 4','stroke-width':1})
  dot=svgEl('circle',{r:5,fill:'var(--accent)',stroke:'var(--card)','stroke-width':2})
  inspect()
}
for(const [title,color] of Object.values(phases)){
  const label=el('b',title)
  label.style.setProperty('--phase',color)
  $('#legend').append(label)
}
svg.onpointermove=svg.onclick=e=>{
  slider.value=Math.round((e.clientX-svg.getBoundingClientRect().left-x(0))/step)
  inspect()
}
for (const button of document.querySelectorAll('#macroRange button')) button.onclick=()=>{range=+button.dataset.n;plot()}
new ResizeObserver(()=>plot(true)).observe($('#plotBox'))

async function refresh() {
  $('#reloadFred').disabled=true
  put('#feed','FRED 관측값 확인 중')
  try {
    const response=await fetch('/api/insights?source=regime',{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(150000)})
    const data=await response.json()
    if (!response.ok || !Array.isArray(data.items)) throw Error('FRED 응답 대기 중')
    const count=data.items.filter(i=>i.points.length).length
    if(!count) throw Error('FRED 수신 실패')
    items=data.items
    const time=new Date(data.checkedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'})
    put('#macroCredit',data.credit)
    put('#feed','FRED '+count+'/4개 수신 · '+time+' KST · '+(count<4?'일부 수신 지연':'미국 기준 완료 월'))
    render()
  } catch {
    put('#feed','FRED 조회 지연 · '+(items.length?'이 화면의 직전 응답 유지':'가져온 자료만 사용 중'))
  } finally {$('#reloadFred').disabled=false}
}
try {local=mergeInput([],JSON.parse(localStorage.getItem(storageKey)??'[]'))}
catch {alertUser('브라우저의 저장 자료를 읽지 못했습니다.',true)}
source(!local.length)
render()
$('#reloadFred').onclick=refresh
$('#qpLegacy').addEventListener('toggle',()=>{if($('#qpLegacy').open&&!items.length)refresh()})
