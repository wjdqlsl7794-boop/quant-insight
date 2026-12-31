import {summarize, setWeight, sample, bands, limits, bucket, treemap} from './model.js'
const $ = s => document.querySelector(s)
const all = s => [...document.querySelectorAll(s)]
const esc = v => String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const n = x=>x.toLocaleString('ko-KR')
const signed = x=>(x>0?'+':'')+x.toFixed(2)+'%'
const color = x=> x>0?'up':x<0?'down':''
const icon = id=>`<svg aria-hidden="true"><use href="#${id}"/></svg>`
const day = x=>new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(x))
const won = x=>x>=1e12?(x/1e12).toLocaleString('ko-KR',{minimumFractionDigits:2,maximumFractionDigits:2})+'조':n(Math.round(x/1e8))+'억'
const pages={market:'시장 현황',portfolio:'내 포트폴리오',watch:'관심 종목'}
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
  LOGIN:'관리자 전용 KRX 시세와 수집 설정을 확인하세요.',
  LIMIT:'인증 시도가 많습니다. 1분 뒤 다시 시도해 주세요.',
  PASSWORD:'접속 비밀번호가 일치하지 않습니다.',
  AUTH:'원천 데이터 인증이 거절되었습니다. 키 유효기간과 API별 승인 상태를 확인해 주세요.',
  EMPTY:'최근 14일 내에 검증된 새 거래일을 찾지 못했습니다.',
  UPSTREAM:'거래소 응답이 지연됐거나 데이터 검증을 통과하지 못했습니다.',
  LOADING:'서버에서 최신 거래일을 확인하고 있습니다.',
  OFFLINE:'오프라인 미리보기입니다. 모든 종목과 가격은 가상 데이터입니다.',
  COLD:'서버에 연결할 수 없습니다. 잠시 뒤 다시 시도해 주세요.',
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
function glassArt() {
  const plane='M83 58 150 24Q161 18 173 24L244 57Q256 63 244 69L177 103Q166 109 154 103L83 70Q71 64 83 58Z'
  const lines=Array.from({length:15},(_,i)=>`<path d="M-30 ${i*21-134}l380 190M-30 ${i*21+57}l380-190"/>`).join('')
  const sheet=(y,a,id)=>`<g transform="translate(0 ${y})" opacity="${a}">
    <path d="M77 64v13q0 4 6 7l71 33q12 6 23 0l67-34q6-3 6-7V63L166 102Z" fill="url(#edge)" stroke="#39e7ce" stroke-opacity=".52" stroke-width=".8"/>
    <path d="M78 71v7l79 37q9 4 18 0l74-37v-6l-84 40Z" fill="#0a645f" opacity=".24"/>
    <path d="${plane}" fill="url(#${id})" stroke="url(#rim)" stroke-width="1.6"/>
    <path d="${plane}" fill="none" stroke="#9cfff2" stroke-width=".9" opacity=".48" transform="translate(4 2) scale(.976 .97)"/>
    <path d="M82 82l73 34q10 5 22 0l67-34" stroke="url(#rim)" fill="none" opacity=".65"/>
    <path d="M166 107v12" stroke="#eefffe" opacity=".65"/>
  </g>`
  const svg=`<defs>
   <linearGradient id="glass" x2=".87" y2="1"><stop stop-color="#dbfff9"/><stop offset=".35" stop-color="#58e1d2"/><stop offset=".8" stop-color="#20b8b6"/><stop offset="1" stop-color="#14837f"/></linearGradient>
   <linearGradient id="layer" x2=".85" y2="1"><stop stop-color="#8bf6e7"/><stop offset=".43" stop-color="#12968d"/><stop offset=".68" stop-color="#063e49"/><stop offset="1" stop-color="#33c6bc"/></linearGradient>
   <linearGradient id="rim" x2="1" y2=".12"><stop stop-color="#ebfffc"/><stop offset=".35" stop-color="#6effed"/><stop offset=".56" stop-color="#f2fffd"/><stop offset=".78" stop-color="#18b7b1"/><stop offset="1" stop-color="#b2fff9"/></linearGradient>
   <linearGradient id="edge"><stop stop-color="#baffed"/><stop offset=".05" stop-color="#47cab8"/><stop offset=".44" stop-color="#0d9f9c"/><stop offset=".508" stop-color="#a5fff6"/><stop offset=".58" stop-color="#0a766d"/><stop offset=".94" stop-color="#0c575f"/><stop offset="1" stop-color="#79ffeb"/></linearGradient>
   <radialGradient id="aura"><stop stop-color="#00cbb6" stop-opacity=".54"/><stop offset="1" stop-color="#00d8b8" stop-opacity="0"/></radialGradient>
   <linearGradient id="shine" x1=".5" x2=".5" y2="1"><stop stop-color="#fff"/><stop offset="1" stop-color="#abffef"/></linearGradient>
  </defs>
  <ellipse cx="172" cy="103" rx="145" ry="103" fill="url(#aura)"/>
  <g fill="none" stroke="#7cfbe5" stroke-width=".65" opacity=".19">${lines}</g>
  <g fill="#9efff0"><circle cx="46" cy="93" r="2"/><circle cx="73" cy="43.5" r="1.4"/><circle cx="257" cy="36" r="1.7"/><circle cx="280" cy="147" r="1.5"/><circle cx="103" cy="164" r="1.6"/></g>
  <path d="M42 136 127 178 293 95M36 92 147 37M185 34 243 5" fill="none" stroke="#6bfdea" stroke-width=".75" opacity=".6"/>
  ${sheet(62,.70,'layer')}${sheet(31,.87,'layer')}${sheet(0,.98,'glass')}
  <g transform="matrix(1 .48 -1 .50 161 61)">
   <path d="M-29 5H-16V30H-29ZM-7-12H6V30H-7ZM15-30H28V30H15Z" fill="#03504d" transform="translate(2 3)" opacity=".42"/>
   <path d="M-29 5H-16V30H-29ZM-7-12H6V30H-7ZM15-30H28V30H15Z" fill="url(#shine)"/>
  </g>
  <path d="m102 40 2 8 8 2-8 2-2 8-2-8-8-2 8-2ZM240 116l1.3 5.7 5.7 1.3-5.7 1.3-1.3 5.7-1.3-5.7-5.7-1.3 5.7-1.3Z" fill="white"/>`
  $('#mesh').innerHTML=svg
  $('#entryWave').innerHTML=svg.replaceAll('id="','id="entry-').replaceAll('url(#','url(#entry-')
}
function summary(rows) {
  const port=view==='portfolio'
  const {total,missing,pnl,bins,median,up,flat,down,value,cap}=summarize(rows,port?weights:{})
  const series=port ? [['주식',total/10+'%',total,'#55e1c4'],['현금',(1000-total)/10+'%',1000-total,'#9aafc0']] :
    [['상승',n(up),up,'#ff777e'],['보합',n(flat),flat,'#a3b6c4'],['하락',n(down),down,'#6ca5ff']]
  const title=port?'일간 수익률 추정':(view==='watch'?'관심 종목':market==='ALL'?'전체 시장':market)+' 거래대금'
  const metric=port?(pnl===null||!total?'—':signed(pnl)):(!rows.length?'—':won(value).replace(/조|억/,u=>'<i>'+u+' 원</i>'))
  const sub=port ? (missing?`시세 누락 ${missing}종목 · 계산 보류`:`편입 <b>${rows.length}종목</b> · 전일 비중 가정`):
    `시가총액 <b>${rows.length?won(cap)+' 원':'—'}</b>`
  $('#stats').innerHTML=`<div class="label">${title}</div><div class="metric">${metric}</div><div class="subline">${sub}</div>
    <div class="split">${series.map(([, ,amount,c])=>amount?`<i style="flex:${amount};background:${c}"></i>`:'').join('')}</div>
    <div class="legend">${series.map(([label,val,,c])=>`<div><em style="background:${c}"></em>${label}<b>${val}</b></div>`).join('')}</div>`
  $('#median').innerHTML='중앙값 <b class="'+color(median)+'">'+(median===null?'—':signed(median))+'</b>'
  const bars=$('#bars')
  if(!rows.length) {bars.innerHTML='<p>표시할 등락률이 없습니다.</p>'; return}
  const palette=['#3473eb','#528af4','#6da1fb','#91b8ff','#b0bccb','#ff9ba1','#ff838a','#f86672','#f34656']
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
try {syncTheme(localStorage.getItem('quantport.theme')==='dark')} catch {syncTheme(false)}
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
  $('thead').innerHTML='<tr><th>관심</th>'+cols.map(([id,label,cl])=>
    `<th class="${cl}" ${field===id?'aria-sort="'+(desc?'descending':'ascending')+'"':''}><button data-sort="${id}">${label} ${field===id?desc?'↓':'↑':''}</button></th>`).join('')+'</tr>'
  const maxValue=base.reduce((mx,s)=>Math.max(mx,s.value),1)
  $('tbody').innerHTML=visible.slice(offset,offset+size).map(s=>{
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
    const login=['LOGIN','PASSWORD','LIMIT'].includes(status)
    document.title='QuantPort · '+(login?'로그인':'연결 확인')
    $('#entryTitle').textContent=login?'관리자 로그인':status==='LOADING'?'관리자 연결 중':'관리자 설정 대기'
    $('#entryNote').textContent=messages[status]||messages.UPDATE
    $('#login').hidden=!login
    $('#recheck').hidden=login||status==='LOADING'
    if(status!=='LOADING'&&status!=='PASSWORD'&&status!=='LIMIT') checkFeed()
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
  $('#title').textContent=pages[view]
  document.title='QuantPort · '+pages[view]
  for (const link of all('nav a')) {
    if(link.hash==='#'+view) link.setAttribute('aria-current','page')
    else link.removeAttribute('aria-current')
  }
  page=1;market='ALL';term='';bin=null;layout='list';desc=true;field=view==='portfolio'?'weight':'value'
  $('#query input').value=''
  render()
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
async function update(method='GET',payload) {
  if (busy) return
  if(location.protocol==='file:') {issue='OFFLINE';render();connect();return}
  if(publicView&&method!=='GET')return
  if(publicView&&local()){issue='LOADING';render()}
  busy=true;$('#refresh').disabled=true
  $('#login button').disabled=$('#recheck').disabled=true
  const wasLocal=local()
  try {
    const r=await fetch(publicView?'/api/public':'/api/market',{method,credentials:publicView?'omit':'same-origin',headers:{'Content-Type':'application/json'},cache:'no-store',body:payload?JSON.stringify(payload):undefined,signal:AbortSignal.timeout(155000)})
    const reply=await r.json()
    if (method==='DELETE'&&r.ok) {issue='LOGIN';data=demo;$('#connect').close()}
    else if (r.ok&&reply.stocks?.length&&(!publicView||reply.source==='AIK')) {
      if(!wasLocal&&reply.asOf<data.asOf){issue='UPDATE';return}
      data=reply;issue=null;$('#connect').close()
      if(method==='POST')toast(data.warning?'기존 종가를 유지했습니다.':'종가 기준일 '+data.asOf)
    } else {
      issue=reply.error||'UPDATE'
      if(r.status===401||['SETUP','ACCESS_SETUP'].includes(issue)) data=demo
      if(local()) $('#connect').close()
      else if($('#connect').open)connect()
    }
  } catch { issue='COLD'; if($('#connect').open) connect() }
  finally {
    busy=false;$('#refresh').disabled=false
    $('#login button').disabled=$('#recheck').disabled=false
    if(local()&&!wasLocal){
      visible=[];editing=null
      for(const sel of ['tbody','#stats','#bars','#selection','#security','#code','#available','#source','#count','#range','#date','#median','#toast','#tiles','#scope','#empty']) $(sel).replaceChildren()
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
  if(b.matches('.close')) {b.closest('dialog').close();return}
  if(d.edit) return edit(d.edit)
  if(d.layout) {layout=d.layout;page=1}
  else if(d.area) area=d.area
  else if(d.clear==='query') {term='';$('#query input').value='';market='ALL';bin=null;page=1}
  else if(d.page) {page=+d.page;$('.panel').scrollIntoView({block:'start'})}
  else if(d.sort) {desc=field===d.sort?!desc:d.sort!=='name';field=d.sort;page=1}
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
$('#login').onsubmit=e=>{e.preventDefault();const password=$('#login input').value;$('#login').reset();update('POST',{password})}
$('#recheck').onclick=()=>{issue='LOADING';render();update()}
$('#settings').onclick=$('#noticeAction').onclick=connect
$('#logout').onclick=()=>update('DELETE')
$('#refresh').onclick=()=>publicView?update().then(()=>{if(!issue&&!data.warning)toast(data.asOf.replaceAll('-','.')+' 종가를 확인했습니다.')}):local()&&['SETUP','LOGIN','OFFLINE'].includes(issue)?connect():update('POST',{refresh:true})
$('#export').onclick=download
$('#query input').oninput=e=>{term=e.target.value;page=1;drawTable()}
window.addEventListener('hashchange',()=>{reset();window.scrollTo(0,0)})
window.addEventListener('keydown',e=>{
  if(e.key==='/'&&!$('#workspace').hidden&&!$('dialog[open]')&&document.activeElement!==$('#query input')){e.preventDefault();$('#query input').focus()}
})
glassArt();restore();reset()
if(location.protocol==='file:'){issue='OFFLINE';render()} else {
  update()
  const refreshVisible=()=>{if(!document.hidden&&(publicView||!local()))update()}
  setInterval(refreshVisible,5*60*1000)
  document.addEventListener('visibilitychange',refreshVisible)
}
