import {researchMarkets,researchRooms,summarize, setWeight, sample, bands, limits, bucket, treemap} from './model.js'
const $ = s => document.querySelector(s)
const all = s => [...document.querySelectorAll(s)]
const esc = v => String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const n = x=>x.toLocaleString('ko-KR')
const signed = x=>(x>0?'+':'')+x.toFixed(2)+'%'
const color = x=> x>0?'up':x<0?'down':''
const icon = id=>`<svg aria-hidden="true"><use href="#${id}"/></svg>`
const day = x=>new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(x))
const won = x=>x>=1e12?(x/1e12).toLocaleString('ko-KR',{minimumFractionDigits:2,maximumFractionDigits:2})+'조':n(Math.round(x/1e8))+'억'
const pages={market:'시장 브리핑',portfolio:'내 포트폴리오',watch:'관심 종목'}
const offline=location.protocol==='file:'
const admin=!offline && /^\/admin\/?$/.test(location.pathname)
const publicView=!admin&&!offline
$('#dataLink').hidden=offline
const demo=offline?sample():{stocks:[]}
let data=demo, market='ALL', view='market', term='', bin=null, page=1, size=15
let field='value', desc=true, visible=[], editing, busy=false, toastId, issue='LOADING'
const local=()=> data===demo
const key=()=> 'port.v1.' + (offline?'sample':admin?'personal':'public')
let weights={}, watch=new Set()
const messages={
  SETUP:'서버의 데이터 연결 설정을 확인해 주세요.',
  ACCESS_SETUP:'관리자 로그인이 아직 활성화되지 않았습니다. 공개 시장 현황은 로그인 없이 이용할 수 있습니다.',
  LOGIN:'수집 시세와 웹 이용이 승인된 연구 집계만 볼 수 있습니다. 로컬 전용 자료는 온라인에서 열리지 않습니다.',
  SIGNING_OUT:'화면을 잠갔습니다. 서버에서 세션을 종료하고 있습니다.',
  SIGNOUT_ERROR:'화면을 잠갔으나 서버의 로그아웃 응답을 받지 못했습니다. 다시 시도해 주세요.',
  LIMIT:'인증 시도가 많습니다. 1분 뒤 다시 시도해 주세요.',
  PASSWORD:'접속 비밀번호가 일치하지 않습니다.',
  FORBIDDEN:'공식 QuantPort 관리자 주소에서 다시 로그인해 주세요.',
  SIZE:'비밀번호 입력 길이를 확인해 주세요.',
  UNCONFIRMED:'서버에서 로그인을 확인하지 못했습니다. 비밀번호를 다시 입력해 주세요.',
  AUTH:'원천 데이터 인증이 거절되었습니다. 키 유효기간과 API별 승인 상태를 확인해 주세요.',
  EMPTY:'최근 14일 내에 검증된 새 거래일을 찾지 못했습니다.',
  UPSTREAM:'거래소 응답이 지연됐거나 데이터 검증을 통과하지 못했습니다.',
  LOADING:'서버에서 최신 거래일을 확인하고 있습니다.',
  OFFLINE:'오프라인 미리보기입니다. 모든 종목과 가격은 가상 데이터입니다.',
  COLD:'서버 응답이 늦어지고 있습니다. 잠시 뒤 다시 확인해 주세요.',
  UPDATE:'데이터 갱신에 실패했습니다. 서버 설정을 확인해 주세요.'
}
function toast(msg) {
  clearTimeout(toastId)
  $('#toast').textContent=msg
  $('#toast').hidden=false
  toastId=setTimeout(()=>$('#toast').hidden=true,2600)
}
function restore() {
  const initial=offline?{weights:{X10000:240,X10002:180,X10003:170,X10004:130,X10007:120,X10009:90},watch:['X10000','X10002','X10004','X10005']}: {}
  weights={}; watch=new Set()
  if(local()&&!offline) return
  try {
    const saved=JSON.parse(localStorage.getItem(key())) || initial
    for (const [k,v] of Object.entries(saved.weights || {})) weights=setWeight(weights,k,v)
    watch=new Set((saved.watch || []).filter(c=>/^[A-Z0-9]{6}$/.test(c)))
  } catch { toast('이 브라우저에서 저장한 목록을 불러올 수 없습니다.') }
}
function save() {
  try {localStorage.setItem(key(),JSON.stringify({weights,watch:[...watch]}))}
  catch {toast('브라우저 저장이 차단되어 이 탭에서만 유지됩니다.')}
}
function breadth(series,port) {
  const total=series.reduce((sum,item)=>sum+item[2],0)
  let end=0
  const segments=series.filter(item=>item[2]>0).map(([, ,amount,color])=>{
    const start=end
    end+=100*amount/total
    return color+' '+start+'% '+end+'%'
  })
  const fill=total?'conic-gradient('+segments.join(',')+')':'var(--rule)'
  const ratio=total?(100*series[0][2]/total).toFixed(1)+'%':'집계 전'
  const label=port?'주식 비중':'상승 비율'
  return `<div class="breadth" style="background:${fill}"><div><span>${label}</span><b>${ratio}</b></div></div>`
}
function summary(rows) {
  const port=view==='portfolio'
  const {total,missing,pnl,bins,median,up,flat,down,value,cap}=summarize(rows,port?weights:{})
  const series=port ? [['주식',total/10+'%',total,'var(--accent)'],['현금',(1000-total)/10+'%',1000-total,'var(--neutral)']] :
    [['상승',n(up),up,'var(--up)'],['보합',n(flat),flat,'var(--neutral)'],['하락',n(down),down,'var(--down)']]
  const title=port?'일간 수익률 추정':(view==='watch'?'관심 종목':market==='ALL'?'전체 시장':market)+' 거래대금'
  const metric=port?(pnl===null||!total?(total?'시세 확인':'미편입'):signed(pnl)):(!rows.length?'종목 없음':won(value).replace(/조|억/,u=>'<i>'+u+' 원</i>'))
  const sub=port ? (missing?`시세 누락 ${missing}종목 · 계산 보류`:`편입 <b>${rows.length}종목</b> · 전일 비중 가정`):
    `시가총액 <b>${rows.length?won(cap)+' 원':'집계 전'}</b>`
  $('#stats').innerHTML=`<div class="marketFacts"><h2 class="label">${title}</h2><div class="metric">${metric}</div><div class="subline">${sub}</div></div>
    ${breadth(series,port)}
    <div class="legend">${series.map(([label,val,,c])=>`<div><em style="background:${c}"></em>${label}<b>${val}</b></div>`).join('')}</div>`
  $('#median').innerHTML='중앙값 <b class="'+color(median)+'">'+(median===null?'집계 전':signed(median))+'</b>'
  const bars=$('#bars')
  if(!rows.length) {bars.innerHTML='<p>표시할 등락률이 없습니다.</p>'; return}
  const palette=['#234e9e','#3966bb','#547fc8','#7d9fda','var(--neutral)','#efa1a8','#e47783','#d95162','#bb354a']
  bars.classList.toggle('filtered',bin!==null)
  bars.innerHTML=bins.map((count,i)=>{
    const label=limits[i]+' · '+n(count)+'종목'
    const share=(count/rows.length*100).toFixed(1)+'%'
    return `<button data-bin="${i}" aria-label="${label}" aria-pressed="${bin===i}" style="--bar:${palette[i]}">
    <strong>${n(count)}</strong><i style="height:${count?Math.max(1,Math.round(count*68/Math.max(...bins))):0}%"></i>
    <span>${bands[i]}</span><small>${limits[i]} · ${share}</small></button>`
  }).join('')
}
let layout='list', area='value'
const plot=$('#tiles')
const scopeLabel=$('#scope')
function showTile(e) {
  scopeLabel.textContent=e.target.closest('button')?.title || scopeLabel.dataset.caption
}
function clearTile() {scopeLabel.textContent=scopeLabel.dataset.caption}
plot.addEventListener('pointerover',showTile)
plot.addEventListener('focusin',showTile)
plot.addEventListener('pointerleave',clearTile)
plot.addEventListener('focusout',clearTile)
function drawMap() {
  if ($('#heat').hidden || !plot.clientWidth) return
  const focus=plot.contains(document.activeElement)?document.activeElement.dataset.edit:null
  const key=area==='value'?'거래대금':'시가총액'
  const max=plot.clientWidth<550?12:24
  const stocks=visible.filter(s=>s[area]>0).sort((a,b)=>b[area]-a[area]||a.code.localeCompare(b.code)).slice(0,max)
  all('[data-area]').forEach(b=>b.setAttribute('aria-pressed',String(area===b.dataset.area)))
  plot.classList.toggle('noTiles',!stocks.length)
  // Reduce the rank cutoff on narrow screens, without inflating small stocks.
  const amounts=stocks.map(s=>s[area])
  const width=plot.clientWidth, height=plot.clientHeight
  let rectangles=treemap(amounts,width,height)
  while(amounts.length>1 && rectangles.some(cell=>cell.w<53 || cell.h<42)){
    amounts.pop()
    rectangles=treemap(amounts,width,height)
  }
  scopeLabel.dataset.caption=rectangles.length?`${key} 상위 ${rectangles.length}종목 · 면적은 ${key} 비중`:`${key} 기준으로 표시할 종목이 없습니다.`
  clearTile()
  plot.innerHTML=rectangles.map(({index,x,y,w,h})=>{
    const s=stocks[index], title=esc(s.name), value=won(s[area])+' 원'
    const tint=s.rate===0?'#687a89':(s.rate>0?['#d66870','#d24957','#c22d42','#a91b35']:['#538ade','#346ecd','#265cb3','#154699'])[Math.abs(bucket(s.rate)-4)-1]
    const text=title+' · '+signed(s.rate)+' · '+key+' '+value
    const font=Math.max(11,Math.min(25,w/6.7,h/4))
    return `<button data-edit="${esc(s.code)}" aria-label="${text} 편입 비중 수정" title="${text}" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;background-color:${tint};font-size:${font}px">
      <b>${title}</b><span>${signed(s.rate)}</span>${w>126&&h>102?`<small>${value}</small>`:''}</button>`
  }).join('')
  if(focus) all('#tiles button').find(b=>b.dataset.edit===focus)?.focus({preventScroll:true})
}
new ResizeObserver(drawMap).observe(plot)
function viewControls(cols,port){
  const map=layout==='map', empty=visible.length===0
  $('.scroll').hidden=$('.pagination').hidden=empty||map
  $('#heat').hidden=empty||!map
  $('.sortSelect').hidden=map
  $('#empty').hidden=!empty
  if(empty){
    const filtered=term||bin!==null||market!=='ALL'
    const message=filtered?'조건에 맞는 종목이 없습니다.':port?'포트폴리오에 첫 종목을 담아보세요.':'관심 종목을 등록해 보세요.'
    $('#empty').innerHTML=`${icon(filtered?'search':port?'portfolioIcon':'star')}<b>${message}</b>${filtered?'<button data-clear="query">필터 초기화</button>':`<p>시장에서 ${port?'종목 옆 + 버튼으로 비중을 입력하세요.':'종목 옆 별표를 선택하세요.'}</p><a href="#market">시장 현황으로 이동 ${icon('arrow')}</a>`}`
  }
  all('[data-layout]').forEach(b=>b.setAttribute('aria-pressed',String(layout===b.dataset.layout)))
  if(map){if(!empty)drawMap();return}
  const opts=cols.map(([id,label])=>[id,id==='change'?'전일 대비':label.split(' ')[0]])
  $('#sort').innerHTML=opts.flatMap(([id,label])=>[true,false].map(d=>`<option value="${id}:${+d}" ${id===field&&desc===d?'selected':''}>${label} ${d?'내림차순':'오름차순'}</option>`)).join('')
  $('#sortLabel').textContent=opts.find(([id])=>id===field)[1]+(desc?' ↓':' ↑')
}
function syncTheme(dark) {
  document.documentElement.dataset.theme=dark?'dark':'light'
  $('#theme').innerHTML=icon(dark?'sun':'moon')
  $('#theme').title=dark?'라이트 모드':'다크 모드'
  $('#theme').setAttribute('aria-label',$('#theme').title)
  $('meta[name="theme-color"]').content=dark?'#0e151e':'#f5f7f9'
}
try {syncTheme(localStorage.getItem('quantport.theme')!=='light')} catch {syncTheme(true)}
$('#theme').onclick=()=>{
  syncTheme(document.documentElement.dataset.theme!=='dark')
  try {localStorage.setItem('quantport.theme',document.documentElement.dataset.theme)} catch {}
}
$('#sort').onchange=e=>{
  const [id,d]=e.target.value.split(':')
  field=id; desc=d==='1'; page=1; drawTable()
}
function tip(show){
  $('#tip').hidden=!show
  $('#hint').setAttribute('aria-expanded',String(show))
}
document.addEventListener('click',e=>tip(!!e.target.closest('#hint')&&$('#tip').hidden))
document.addEventListener('keydown',e=>{if(e.key==='Escape')tip(false)})
function columns() {
  const port=view==='portfolio'
  return [['name','종목명',''],['close','종가 (원)',''],['rate','등락률',''],['change','전일 대비','optional'],
    ...(port ? [['contribution','기여도 (bp)','compact']] : [['volume','거래량 (주)','optional'],['value','거래대금 (억)','compact'],['cap','시가총액 (억)','compact']]),
    ['weight',port?'비중':'편입','']]
}
function drawTable() {
  const active=document.activeElement
  const attr=active?.matches('#bars button,thead button,tbody button')?Object.keys(active.dataset)[0]:null
  const port=view==='portfolio'
  const base=data.stocks.filter(s=>port ? weights[s.code] : (view==='market'||watch.has(s.code)) && (market==='ALL'||s.market===market))
  summary(base)
  const search=term.replace(/\s/g,'').toUpperCase()
  visible=base.filter(s=>(bin===null||bucket(s.rate)===bin) && (s.name+s.code).replace(/\s/g,'').toUpperCase().includes(search))
    .map(s=>({...s,weight:(weights[s.code]||0)/10,contribution:(weights[s.code]||0)*s.rate/10}))
    .sort((a,b)=>(desc?-1:1)*(field==='name'?a.name.localeCompare(b.name,'ko'):a[field]-b[field]) || a.code.localeCompare(b.code))
  const last=Math.max(1,Math.ceil(visible.length/size))
  page=Math.min(page,last)
  const offset=(page-1)*size
  const cols=columns()
  $('#tableTitle').textContent=layout==='map'?'히트맵':port?'편입 종목':view==='watch'?'관심 목록':'종목 목록'
  $('#count').textContent=n(visible.length)
  $('#count').title=`${n(base.length)}종목 중 ${n(visible.length)}종목`
  $('#markets').hidden=port
  all('[data-market]').forEach(b=>{
    b.classList.toggle('active',b.dataset.market===market)
    b.setAttribute('aria-pressed',String(b.dataset.market===market))
    b.hidden=b.dataset.market!=='ALL'&&!data.stocks.some(s=>s.market===b.dataset.market)
  })
  const tags=[]
  if(port&&Object.keys(weights).length) tags.push('<a href="#market">＋ 시장에서 종목 추가</a>')
  if(bin!==null) tags.push(`<button data-clear="bin">${limits[bin]} ×</button>`)
  if(port||view==='watch') {
    const liveCodes=new Set(data.stocks.map(s=>s.code))
    for(const c of port?Object.keys(weights):watch) if(!liveCodes.has(c))
      tags.push(`<button data-missing="${c}">시세 없음 · ${c} ${port?weights[c]/10+'%':''} ×</button>`)
  }
  $('#selection').hidden=!tags.length
  $('#selection').innerHTML=tags.join('')
  $('.panel thead').innerHTML='<tr><th>관심</th>'+cols.map(([id,label,cl])=>
    `<th class="${cl}" ${field===id?'aria-sort="'+(desc?'descending':'ascending')+'"':''}><button data-sort="${id}">${label} ${field===id?desc?'↓':'↑':''}</button></th>`).join('')+'</tr>'
  const maxValue=base.reduce((mx,s)=>Math.max(mx,s.value),1)
  $('.panel tbody').innerHTML=visible.slice(offset,offset+size).map(s=>{
    const name=esc(s.name), c=esc(s.code)
    const cells={
      name:`<button data-edit="${c}" title="${name}" class="name">${name}</button><small>${c} <i></i> ${s.market}</small>`,
      rate:`<span class="rate ${color(s.rate)}">${signed(s.rate)}</span>`,
      close:n(s.close),change:`<span class="${color(s.change)}">${s.change>0?'+':''}${n(s.change)}</span>`,
      value:`<div class="turnover">${n(Math.round(s.value/1e8))}<i style="--portion:${100*s.value/maxValue}%"></i></div>`,cap:n(Math.round(s.cap/1e8)),volume:n(s.volume),
      contribution:`<span class="${color(s.contribution)}">${s.contribution>0?'+':''}${s.contribution.toFixed(2)}</span>`,
      weight:`<button class="weight ${s.weight?'chosen':''}" aria-label="${name} 편입 비중 수정" data-edit="${c}">${s.weight?s.weight+'%':icon('add')}</button>`
    }
    return `<tr><td><button class="favorite icon" aria-label="${name} 관심 종목" aria-pressed="${watch.has(s.code)}" data-fav="${c}">${icon('star')}</button></td>${cols.map(([id,,cl])=>`<td class="${cl}">${cells[id]}</td>`).join('')}</tr>`
  }).join('')
  viewControls(cols,port)
  if(attr) all('#bars button,thead button,tbody button').find(b=>b.dataset[attr]===active.dataset[attr])?.focus({preventScroll:true})
  $('#export').disabled=!visible.length
  $('#range').textContent=visible.length?`${n(offset+1)}–${n(Math.min(offset+size,visible.length))} / ${n(visible.length)}종목`:'0종목'
  const first=Math.max(1,Math.min(last-4,page-2))
  const pagelink=(p,label,disabled)=>`<button data-page="${p}" class="${p===page?'active':''}" ${disabled?'disabled':''}>${label}</button>`
  $('#pages').innerHTML=last===1?'':pagelink(page-1,'‹',page===1)+Array.from({length:Math.min(5,last)},(_,i)=>pagelink(first+i,first+i,false)).join('')+pagelink(page+1,'›',page===last)
}
async function checkFeed(target=$('#feedStatus')) {
  try {
    const r=await fetch('/api/refresh',{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(155000)})
    const result=await r.json()
    target.textContent=r.ok&&result.ok&&result.asOf
      ? result.source+' · '+result.asOf.replaceAll('-','.')+' 종가 · '+n(result.count)+'종목'
      : result.error==='AUTH'?'데이터 인증 확인 필요':'최신 종가 수집 대기'
    if(publicView) target.textContent='관리자 수집 상태  ·  '+target.textContent
  } catch { target.textContent='시세 서버 연결 대기' }
}
function render() {
  const status=issue || data.warning
  const locked=admin&&local()
  $('#workspace').hidden=locked
  $('#entry').hidden=!locked
  if(locked){
    const leaving=['SIGNOUT_ERROR','SIGNING_OUT'].includes(status)
    const login=!authenticated&&!leaving&&status!=='ACCESS_SETUP'
    const waiting=loginRequest?.submit
    const title=authenticated?'관리자 로그인 완료':leaving?'로그아웃 확인':login?'관리자 로그인':'관리자 설정 대기'
    document.title='QuantPort · '+title
    $('#entryTitle').textContent=title
    $('#entryNote').textContent=authenticated
      ? (status==='LOADING'?'KRX 종가를 불러오고 있습니다. 관리자 연구는 먼저 확인할 수 있습니다.'
          :'로그인 상태를 유지합니다. '+(status==='COLD'?'시세 서버 응답이 지연되고 있습니다.':messages[status]||messages.UPDATE))
      : status==='LOADING'?(waiting?'연결되면 한 번만 로그인합니다. 이 창을 열어 두세요.':'인증 서버를 확인 중입니다. 비밀번호를 미리 입력할 수 있습니다.')
      : status==='WARMING'?(waiting?'서버가 준비되는 대로 로그인합니다. 다시 누르지 않아도 됩니다.':'서버를 시작하는 중입니다. 로그인하면 연결을 기다린 뒤 자동으로 진행합니다.')
      : status==='VERIFYING'?'비밀번호를 확인하고 있습니다.'
      : status==='UNCERTAIN'?'인증 응답이 끊겼습니다. 비밀번호를 재전송하지 않고 로그인 상태만 확인합니다.'
      : status==='COLD'?'인증 서버에 연결하지 못했습니다. 다시 확인하거나 로그인해 주세요.'
      : messages[status]||messages.UPDATE
    $('#login').hidden=!login
    $('#login input').readOnly=!!waiting
    $('#login button').disabled=!!waiting
    $('#login button').textContent=waiting?(status==='VERIFYING'?'로그인 중…':'연결 확인 중…'):'로그인'
    $('#recheck').textContent=status==='SIGNOUT_ERROR'?'로그아웃 재시도':authenticated?'시세 다시 확인':'연결 다시 확인'
    $('#recheck').hidden=authenticated?busy||status==='LOADING':!!loginRequest||!['SIGNOUT_ERROR','ACCESS_SETUP','COLD','UPDATE','SETUP'].includes(status)
    $('#entryLogout').hidden=$('#showResearch').hidden=!authenticated
    return
  }
  const loading=publicView&&local()
  if(loading) $('#markets').hidden=true
  $('#credit').hidden=!publicView
  $('#fetching').hidden=!loading
  $('.summary').hidden=$('.panel').hidden=loading
  $('#export').hidden=loading||publicView
  $('#mode').hidden=offline
  if(admin){$('#mode').href='/';$('#mode').textContent='공개 화면'}
  if(loading){
    const pending=status==='LOADING'
    $('#state').textContent=pending?'불러오는 중':'연결 지연'
    $('#date').textContent='코스피 · 코스닥 일별 종가'
    $('#fetching b').textContent=pending?'종목별 종가를 불러오고 있습니다.':'공개 시세를 불러오지 못했습니다. 잠시 후 새로고침해 주세요.'
    $('#fetching span').hidden=!pending
    $('#notice').hidden=true
    return
  }
  $('#state').textContent=local()?'예시 데이터':status?'갱신 지연':publicView?'공개 시세':data.source==='FSC'?'금융위원회':'KRX 연결'
  $('#state').classList.toggle('ok',!local()&&!status)
  $('#date').textContent=local()?'가상 데이터 · 일별 종가 미리보기':data.asOf.replaceAll('-','.')+' 종가'+(publicView?'':' · '+day(data.fetchedAt)+' 수집')
  $('#source').textContent=publicView?'일별 확정 종가 기준 · 실시간 시세와 다를 수 있습니다.':local()?'예시 전용 · 실제 상장 종목 및 시세와 무관합니다.':
    (data.source==='KRX'?'출처 한국거래소 통계정보':'출처 금융위원회 주식시세정보 · 공공데이터포털')+'  ·  종가 기준, 주식 종류별 합산'
  $('#notice').hidden=!status
  $('#notice span').textContent=(messages[status]||messages.UPDATE)+(!local()?' 마지막으로 확인된 종가입니다.':status&& !['LOGIN','SETUP','LOADING','OFFLINE'].includes(status)?' 현재 예시 화면입니다.':'')
  $('#noticeAction').textContent=status==='LOGIN'?'로그인':'연결 정보'
  drawTable()
}
function reset() {
  view=Object.hasOwn(pages,location.hash.slice(1))?location.hash.slice(1):'market'
  const overview=publicView&&(!location.hash||location.hash==='#overview')
  if(document.body.dataset.view!==view)try{
    const old=JSON.parse(sessionStorage.getItem('qp.v5.list.'+view))
    if(old&&columns().some(([id])=>id===old.field)&&typeof old.desc==='boolean'){field=old.field;desc=old.desc}
  }catch{}
  document.body.dataset.view=overview?'overview':view
  $('#overviewDesk').hidden=!overview
  $('#qpHome').hidden=overview||view!=='market'||!publicView
  $('#qpExplore').hidden=view==='portfolio'
  $('#explorer').textContent=view==='watch'?'관심 종목':'종목 탐색'
  $('#title').textContent=overview?'오늘의 시장':admin&&view==='market'?'관리자 시장 현황':pages[view]
  $('.edition').textContent=overview?'Overview':{market:'Market Intelligence',portfolio:'Portfolio Review',watch:'Watchlist'}[view]
  document.title='QuantPort · '+(overview?'대시보드':pages[view])
  for (const link of all('nav a')) {
    if(link.hash==='#'+(overview?'overview':view)) link.setAttribute('aria-current','page')
    else link.removeAttribute('aria-current')
  }
  page=1;market='ALL';term='';bin=null;layout='list';desc=true;field=view==='portfolio'?'weight':'value'
  $('#query input').value=''
  render()
  if(location.hash==='#explorer')requestAnimationFrame(()=>$('#qpExplore').scrollIntoView())
}
function connect() {
  $('#detail').textContent=messages[issue||data.warning] || (publicView?'공개 시세 · '+data.asOf+' 종가 · '+n(data.stocks.length)+'종목':'연결됨 · 마지막 수집 '+day(data.fetchedAt))
  if(publicView){
    $('#schedule').textContent='공개 시세는 한국주식데이터에서 갱신하는 금융위원회 일별 종가입니다. 관리자용 KRX 원본과 기준일이 다를 수 있습니다. 관심 종목과 포트폴리오는 이 브라우저에만 저장됩니다.'
    $('#privateStatus').textContent='관리자 수집 상태 확인 중'
    checkFeed($('#privateStatus'))
  }
  $('#logout').hidden=local()||!admin
  if(!$('#connect').open) $('#connect').showModal()
}
// Administrator research lives in memory and only mounts after a server check.
let authenticated=false, loginRequest=null, readyUntil=0
let ownerEpoch=0, researchSequence=0, expiryTimer, accessTimer, activeRequest
const signoutChannel=admin&&typeof BroadcastChannel==='function'?new BroadcastChannel('port.signout'):null
const catalog={public:'공개 연구',master:'MasterDB',fnindex:'FnIndex',wiseindex:'WiseIndex',vendorETF:'벤더 ETF',revision:'추정치 변화',surprise:'실적 서프라이즈',forward:'선행 이익수익률',earnings:'어닝 복합',factor:'팩터 엔진',backtest:'벤더 백테스트',regime:'장기 국면 분석',academic:'외부 학술 팩터',raw:'원본 다운로드'}
const licenses={PUBLIC_ALLOWED:'공개 허용',PRIVATE_WEB_ALLOWED:'관리자 웹 허용',LOCAL_ONLY:'로컬 전용',LICENSE_PENDING:'계약 확인 중',RESTRICTED:'접근 제한'}
const quality={PASS:'검증 통과',WARNING:'갱신 지연',PARTIAL:'일부 검증',UNAVAILABLE:'온라인 미제공',QUARANTINED:'검증 격리'}
const metric={price_return:'가격수익률',excess_return:'초과수익률',long_short:'롱숏 수익률',revision:'추정치 변화율',surprise:'서프라이즈',forward_ep:'선행 E/P',score:'점수'}
function researchCenter(access,feed){
  const cards=researchMarkets(data,feed).map(x=>'<div><b>'+x.market+' · '+n(x.count)+'종목</b><strong>상승 '+(100*x.share).toFixed(1)+'%</strong><progress max="1" value="'+x.share+'" aria-label="'+x.market+' 상승 비율"></progress><small>상승 '+n(x.up)+'　하락 '+n(x.down)+'　중앙값 '+signed(x.median)+'</small></div>')
  const rooms=researchRooms(access).map(x=>x.link?'<a href="'+x.link+'" '+(x.local?'target="_blank" rel="noopener noreferrer"':'')+'>'+esc(x.label)+'<small>'+(x.local?'로컬 ↗':'웹 ↓')+'</small></a>':'<span>'+esc(x.label)+' · 조회 보류</span>')
  return '<div class="researchMarkets">'+cards.join('')+'</div><div class="webResearch"><a href="/styles.html#kr">KRX 지수 · 월말 이력 →</a><a href="/etf.html#etfOwner">ETF 가격 · NAV 비교 →</a></div>'+
    '<h3>연구 작업실</h3><div class="webResearch"><a href="/styles.html?tab=master">스타일 · MasterDB 장기지수 →</a></div><p>장기지수는 맥북에서 QuantPort.command를 실행한 뒤 스타일 탭에서 여세요. 아래 개별 연구 메뉴는 QuantPort-Private.command를 실행하고 브라우저 요청을 승인하세요. 로컬 창은 별도로 잠가 주세요. 웹에 원장이나 로그인 정보를 전송하지 않습니다.</p>'+
    '<div class="researchRooms">'+rooms.join('')+'</div>'
}
function ownerResearch(result) {
  const {feed,access}=result
  const table=(title,keys,rows)=>'<div class="ownerScroll"><table aria-label="'+esc(title)+'"><thead><tr>'+keys.map(x=>'<th scope="col">'+esc(x)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(x=>'<td>'+esc(x)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'
  const details=access.filter(x=>x.license==='PRIVATE_WEB_ALLOWED'&&x.quality==='PASS')
  const quote=feed.receivedAt?esc(feed.id)+' · '+esc(feed.end)+' 종가 · '+n(feed.rows)+'종목 · '+day(feed.receivedAt)+' 수신':'시세 수신 대기'
  let body='<div class="ownerHead"><h2>관리자 연구 · Private Quant Research</h2><button type="button" data-signout>로그아웃</button></div>'
  body+='<p><strong>'+quote+'</strong> · '+esc(quality[feed.quality])+' · 승인된 연구 집계 '+details.length+'건</p>'
  body+=researchCenter(access,feed)
  for(const row of details){
    body+='<h3 id="approved-'+esc(row.id)+'">'+esc(catalog[row.id])+' · '+esc(row.start)+' ~ '+esc(row.end)+'</h3>'
    if(row.id==='master'){
      body+='<p>'+esc(row.filename)+' · '+esc(row.version)+' · 수신 '+day(row.receivedAt)+' · SQL 적재 '+day(row.loadedAt)+'</p>'
      body+=table('시트별 적재',['시트','시작일','종료일','행 수','결측률','중복','신규','수정'],row.sheets.map(s=>[s.name,s.start,s.end,n(s.rows),(100*s.missing).toFixed(2)+'%',n(s.duplicates),n(s.added),n(s.revised)]))
    }else if(row.id==='factor'){
      body+=table('팩터 계산',['모형','팩터','검증 완료','신호 종목','Q1','Q2','Q3','Q4','Q5','오류'],[[row.model,n(row.factors),n(row.backtested),n(row.signals),...row.quintiles.map(n),n(row.errors)]])
    }else{
      body+='<p>'+esc(row.model)+' · '+esc(metric[row.metric])+' <strong>'+(row.metric==='score'?row.value.toFixed(3):signed(row.value*100))+'</strong> · 표본 '+n(row.sample)+'</p>'
      if(row.periods&&Object.keys(row.periods).length){
        body+=table('동일 기준일 기간 성과',Object.keys(row.periods),[Object.values(row.periods).map(x=>x===null?'N/A':signed(100*x))])
      }
    }
    body+='<p>'+(row.calculatedAt?'계산 '+day(row.calculatedAt)+' · ':'')+'검증 '+day(row.checkedAt)+' · 내부 게시 '+day(row.publishedAt)+'</p>'
  }
  body+='<details><summary>자료별 이용 범위 및 검증 상태</summary><p>승인된 집계만 제공됩니다. 로컬 전용 자료는 이 서버에서 조회하지 않습니다. 시각은 한국 시간 기준입니다.</p>'
  return body+table('자료별 권한',['자료','이용 범위','권한 코드','웹 검증 상태'],access.map(x=>[catalog[x.id],licenses[x.license],x.license,x.quality?quality[x.quality]+' · '+x.quality:'공개 데이터 탭 참조']))+'</details>'
}
// A slow startup must never hide the form or replay a credential POST.
// A submit joins the in-flight check. The password stays in the input until
// the server has actually answered, and is discarded on every terminal path.
async function checkSession(submit=false){
  if(!admin||authenticated||['SIGNING_OUT','SIGNOUT_ERROR'].includes(issue))return
  if(loginRequest){
    if(submit&&!loginRequest.submit){
      loginRequest.submit=true
      loginRequest.until=Date.now()+90000
      render()
    }
    return
  }
  const task=loginRequest={submit,until:Date.now()+90000,controller:new AbortController()}
  const current=()=>task===loginRequest
  const finish=(state,clear=true)=>{
    loginRequest=null
    if(clear)$('#login').reset()
    issue=state
    render()
  }
  let sending=submit&&Date.now()<readyUntil,posted=false
  issue='LOADING'
  render()
  for(let retry=0;current();retry++){
    const started=Date.now()
    if(!sending&&started>=task.until)return finish('COLD')
    if(sending){
      posted=true
      readyUntil=0
      issue='VERIFYING'
      render()
    }
    const init={method:sending?'POST':'GET',cache:'no-store',credentials:'same-origin',
      redirect:'error',headers:{'Content-Type':'application/json'},
      signal:AbortSignal.any([task.controller.signal,AbortSignal.timeout(sending?23000:Math.min(23000,task.until-started))])}
    if(sending){
      init.body=JSON.stringify({password:$('#login input').value})
      $('#login').reset()
    }
    let response,reply
    try{
      response=await fetch('/api/market?view=session',init)
      reply=await response.json()
    }catch{ /* A proxy can return HTML or time out during startup. */ }
    if(!current())return
    if(response?.ok&&reply?.authenticated===true&&Number.isSafeInteger(reply.sessionTTL)){
      const remaining=reply.sessionTTL-(Date.now()-started)
      if(remaining<=0)return finish('LOGIN')
      authenticated=true
      clearTimeout(expiryTimer)
      expiryTimer=setTimeout(()=>lockOwner(),remaining)
      finish('LOADING')
      researchAccess(ownerEpoch)
      update()
      return
    }
    if(response?.status===401&&reply?.error==='LOGIN'){
      readyUntil=Date.now()+45000
      if(!task.submit||posted)return finish(posted?'UNCONFIRMED':'LOGIN',posted)
      sending=true
      continue
    }
    if(response?.status===401&&reply?.error==='PASSWORD')return finish('PASSWORD')
    if(response?.status===429)return finish('LIMIT')
    if(reply?.error==='ACCESS_SETUP')return finish('ACCESS_SETUP')
    if(response?.status===403)return finish('FORBIDDEN')
    if(response?.status===413)return finish('SIZE')
    if(sending)task.until=Date.now()+30000
    sending=false
    issue=posted?'UNCERTAIN':'WARMING'
    render()
    const pause=Math.min(8000,1500*2**Math.min(3,retry),task.until-Date.now())
    if(pause<=0)return finish('COLD')
    await new Promise(resolve=>setTimeout(resolve,pause))
  }
}
function clearOwner(){
  authenticated=false
  loginRequest?.controller.abort()
  loginRequest=null
  readyUntil=0
  $('#login').reset()
  busy=false
  $('#refresh').disabled=false

  clearTimeout(expiryTimer)
  clearTimeout(accessTimer)
  ownerEpoch++
  activeRequest?.abort()
  activeRequest=null
  $('#ownerView')?.remove()
  data=demo;visible=[];editing=null
  for(const sel of ['.panel tbody','#stats','#bars','#selection','#security','#code','#available','#source','#count','#range','#date','#median','#toast','#tiles','#scope','#empty','#pages','#detail','#notice span']) $(sel).replaceChildren()
  $('#quoteLink').removeAttribute('href')
  delete scopeLabel.dataset.caption
  $('#weightForm').reset();$('#query input').value=''
  $('#editor').close();$('#connect').close()
  restore()
}
function lockOwner(reason='LOGIN'){
  clearOwner()
  issue=reason
  reset()
}
async function signout(){
  lockOwner('SIGNING_OUT')
  signoutChannel?.postMessage('logout')
  try{
    const r=await fetch('/api/market',{method:'DELETE',credentials:'same-origin',headers:{'Content-Type':'application/json'},cache:'no-store',signal:AbortSignal.timeout(20000)})
    issue=r.ok?'LOGIN':'SIGNOUT_ERROR'
  }catch{issue='SIGNOUT_ERROR'}
  render()
}
async function researchAccess(epoch){
  const current=++researchSequence
  clearTimeout(accessTimer)
  const panel=document.createElement('section')
  panel.id='ownerView'
  panel.setAttribute('aria-label','관리자 연구')
  panel.textContent='관리자 연구 권한 확인 중'
  const expanded=$('#ownerView details')?.open
  $('#ownerView')?.remove()
  if(local())$('#entry').after(panel)
  else $('#qpExplore').before(panel)
  const started=Date.now()
  try{
    const r=await fetch('/api/market?view=research',{cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(20000)})
    const result=await r.json()
    if(epoch!==ownerEpoch||current!==researchSequence)return
    if(r.status===401||r.status===403){lockOwner();return}
    if(!r.ok||result.schema!=='qp.admin.1')throw new Error()
    const remaining=result.sessionTTL-(Date.now()-started)
    if(!Number.isFinite(remaining)||remaining<=0){lockOwner();return}
    clearTimeout(expiryTimer)
    expiryTimer=setTimeout(()=>lockOwner(),remaining)
    panel.innerHTML=ownerResearch(result)
    if(expanded)panel.querySelector('details').open=true
    const ttl=Math.min(60000,...result.access.filter(x=>x.validUntil).map(x=>Date.parse(x.validUntil)-Date.parse(result.checkedAt)))
    if(ttl<=Date.now()-started){panel.remove();return}
    accessTimer=setTimeout(()=>researchAccess(epoch),ttl-(Date.now()-started))
  }catch{
    if(epoch===ownerEpoch&&current===researchSequence)panel.textContent='관리자 연구 상태를 확인할 수 없습니다. 새로고침해 주세요.'
  }
}
if(admin){
  if(signoutChannel)signoutChannel.onmessage=e=>{if(e.data==='logout')lockOwner()}
  window.addEventListener('pagehide',()=>{clearOwner();$('#workspace').hidden=true})
  window.addEventListener('pageshow',e=>{if(e.persisted){issue='LOADING';reset();checkSession()}})
}
async function update(method='GET',payload) {
  if (busy||(admin&&!authenticated)) return
  if(location.protocol==='file:') {issue='OFFLINE';render();connect();return}
  if(publicView&&method!=='GET')return
  if(publicView&&local()){issue='LOADING';render()}
  busy=true;$('#refresh').disabled=true
  if(admin&&local()){issue='LOADING';render()}
  const wasLocal=local(),epoch=ownerEpoch,started=Date.now()
  const cancel=activeRequest=new AbortController()
  try {
    const r=await fetch(publicView?'/api/public':'/api/market',{method,credentials:publicView?'omit':'same-origin',headers:{'Content-Type':'application/json'},cache:'no-store',body:payload?JSON.stringify(payload):undefined,signal:AbortSignal.any([cancel.signal,AbortSignal.timeout(155000)])})
    const reply=await r.json()
    if(epoch!==ownerEpoch)return
    if (r.ok&&reply.stocks?.length&&(!publicView||reply.source==='AIK')) {
      if(!wasLocal&&reply.asOf<data.asOf){issue='UPDATE';return}
      data=reply;issue=null;$('#connect').close()
      if(admin){
        clearTimeout(expiryTimer)
        const remaining=(reply.sessionTTL??300000)-(Date.now()-started)
        if(remaining<=0){lockOwner();return}
        expiryTimer=setTimeout(()=>lockOwner(),remaining)
        const panel=$('#ownerView')
        if(panel)$('#qpExplore').before(panel)
        if(!panel||!wasLocal||panel.querySelector('h2'))researchAccess(epoch)
      }
      if(method==='POST')toast(data.warning?'기존 종가를 유지했습니다.':'종가 기준일 '+data.asOf)
    } else {
      issue=reply.error||'UPDATE'
      if([401,403].includes(r.status)||issue==='ACCESS_SETUP'){
        if(admin){lockOwner(issue==='ACCESS_SETUP'?issue:'LOGIN');return}
        data=demo
      }else if(!admin&&issue==='SETUP')data=demo
      if(local()) $('#connect').close()
      else if($('#connect').open)connect()
    }
  } catch { if(epoch===ownerEpoch){issue='COLD'; if($('#connect').open) connect()} }
  finally {
    if(activeRequest!==cancel)return
    activeRequest=null;busy=false;$('#refresh').disabled=false
    if(!admin&&local()&&!wasLocal){
      visible=[];editing=null
      for(const sel of ['.panel tbody','#stats','#bars','#selection','#security','#code','#available','#source','#count','#range','#date','#median','#toast','#tiles','#scope','#empty']) $(sel).replaceChildren()
      $('#weightForm').reset();$('#query input').value=''
    }
    if(local()!==wasLocal) {$('#editor').close();restore();reset()} else render()
  }
}
function edit(code) {
  const stock=data.stocks.find(s=>s.code===code)
  editing=code
  $('#security').textContent=stock?.name||code
  $('#code').textContent=stock?`${stock.market} · ${code} · ${n(stock.close)}원 (${signed(stock.rate)})`:'시세가 누락된 종목입니다.'
  $('#quoteLink').hidden=local() || !stock
  if (stock) $('#quoteLink').href='/data.html#'+encodeURIComponent(stock.code+'.'+(stock.market==='KOSDAQ'?'KQ':'KS'))
  const input=$('#weightForm input')
  input.value=weights[code]?weights[code]/10:''
  input.max=(1000-Object.entries(weights).reduce((a,[c,w])=>a+(c===code?0:w),0))/10
  $('#available').textContent='최대 입력 가능 비중 '+input.max+'%'
  $('#remove').hidden=!weights[code]
  $('#editor').showModal()
  input.focus()
}
function apply(value) {
  try {weights=setWeight(weights,editing,Math.round(value*10))}
  catch(e) {$('#available').textContent=e.message;return}
  save();$('#editor').close();drawTable()
  toast(value?'비중을 저장했습니다.':'포트폴리오에서 편출했습니다.')
}
function download() {
  if(publicView)return
  const rows=[['기준일','출처','시장','코드','종목명','종가(원)','전일대비(원)','등락률(%)','거래량(주)','거래대금(원)','시가총액(원)','비중(%)','기여도(bp)'],
    ...visible.map(s=>[data.asOf||'가상',data.source==='KRX'?'한국거래소 통계정보':local()?'예시':'금융위원회 주식시세정보',s.market,s.code,s.name,s.close,s.change,s.rate,s.volume,s.value,s.cap,s.weight,s.contribution.toFixed(3)])]
  const cell=v=>'"'+(typeof v==='string'&&/^[\s]*[=+@-]/.test(v)?"'":'')+String(v).replaceAll('"','""')+'"'
  const url=URL.createObjectURL(new Blob(['\ufeff',rows.map(row=>row.map(cell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}))
  const a=document.createElement('a');a.href=url;a.download=`Port_${data.asOf||'DEMO'}_${view}.csv`;a.click()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
}
document.addEventListener('click',e=>{
  const b=e.target.closest('button')
  if(!b) return
  const d=b.dataset
  if(admin&&b.hasAttribute('data-signout'))return signout()
  if(b.matches('.close')) {b.closest('dialog').close();return}
  if(d.edit) return edit(d.edit)
  if(d.layout) {layout=d.layout;page=1}
  else if(d.area) area=d.area
  else if(d.clear==='query') {term='';$('#query input').value='';market='ALL';bin=null;page=1}
  else if(d.page) {page=+d.page;$('.panel').scrollIntoView({block:'start'})}
  else if(d.sort) {desc=e.detail>=2||field!==d.sort||!desc;field=d.sort;page=1;try{sessionStorage.setItem('qp.v5.list.'+view,JSON.stringify({field,desc}))}catch{}}
  else if(d.market) {market=d.market;page=1;bin=null}
  else if(d.bin!==undefined) {bin=bin===+d.bin?null:+d.bin;page=1}
  else if(d.clear) {bin=null;page=1;$('#query input').focus({preventScroll:true})}
  else if(d.fav) {watch.has(d.fav)?watch.delete(d.fav):watch.add(d.fav);save()}
  else if(d.missing) {if(view==='portfolio') return edit(d.missing);watch.delete(d.missing);save()}
  else return
  drawTable()
})
$('#remove').onclick=()=>apply(0)
$('#weightForm').onsubmit=e=>{e.preventDefault();apply(Number($('#weightForm input').value))}
$('#login').onsubmit=e=>{e.preventDefault();checkSession(true)}
$('#recheck').onclick=()=>issue==='SIGNOUT_ERROR'?signout():authenticated?update():checkSession()
$('#showResearch').onclick=()=>$('#ownerView')?.scrollIntoView({block:'start'})
$('#settings').onclick=$('#noticeAction').onclick=connect
$('#logout').onclick=()=>{if(admin)signout()}
$('#refresh').onclick=()=>publicView?update().then(()=>{if(!issue&&!data.warning)toast(data.asOf.replaceAll('-','.')+' 종가를 확인했습니다.')}):local()&&['SETUP','LOGIN','OFFLINE'].includes(issue)?connect():update('POST',{refresh:true})
$('#export').onclick=download
$('#query input').oninput=e=>{term=e.target.value;page=1;drawTable()}
window.addEventListener('hashchange',()=>{reset();window.scrollTo(0,0)})
window.addEventListener('keydown',e=>{
  if(e.key==='/'&&!$('#workspace').hidden&&!$('dialog[open]')&&document.activeElement!==$('#query input')){e.preventDefault();$('#query input').focus()}
})
restore();reset()
if(location.protocol==='file:'){issue='OFFLINE';render()} else {
  if(admin)checkSession()
  else update()
  const refreshVisible=()=>{if(!document.hidden&&(publicView||!local()))update()}
  setInterval(refreshVisible,5*60*1000)
  document.addEventListener('visibilitychange',refreshVisible)
}
