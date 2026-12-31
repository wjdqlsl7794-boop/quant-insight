import {summarize, setWeight, sample, bands, limits, bucket} from './model.js'
const $ = s => document.querySelector(s)
const all = s => [...document.querySelectorAll(s)]
const esc = v => String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const n = x=>x.toLocaleString('ko-KR')
const signed = x=>(x>0?'+':'')+x.toFixed(2)+'%'
const color = x=> x>0?'up':x<0?'down':''
const icon = id=>`<svg aria-hidden="true"><use href="#${id}"/></svg>`
const day = x=>new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(x))
const won = x=>x>=1e12?(x/1e12).toFixed(2)+'조':n(Math.round(x/1e8))+'억'
const pages={market:'시장 현황',portfolio:'내 포트폴리오',watch:'관심 종목'}
const offline=location.protocol==='file:'
const admin=!offline && /^\/admin\/?$/.test(location.pathname)
const publicView=!admin&&!offline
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
function mesh() {
  let lines=''
  for(let j=0;j<40;j++) {
    const y=42+j*3.8
    lines+=`<path d="M 169 ${y+48} C 312 ${y+124}, ${365+j*2} ${y-148}, 474 ${y-25} S 599 ${y+8} 659 ${y-144}" fill="none" stroke="url(#wave)" stroke-width="1"/>`
  }
  $('#mesh').innerHTML=`<defs><linearGradient id="wave" x1="0%" x2="100%"><stop stop-color="#76b2f9" stop-opacity="0"/><stop offset=".47" stop-color="#83b6fa" stop-opacity=".24"/><stop offset=".86" stop-color="#bcfcac" stop-opacity=".72"/><stop offset="1" stop-color="#d1ff74"/></linearGradient><linearGradient id="fade" x2="0" y2="1"><stop offset=".28" stop-color="white"/><stop offset=".79" stop-color="black"/></linearGradient><mask id="cut"><rect width="600" height="248" fill="url(#fade)"/></mask></defs><g mask="url(#cut)">${lines}</g>`
  $('#entryWave').innerHTML=$('#mesh').innerHTML.replaceAll('wave','frontwave').replaceAll('fade','frontfade').replaceAll('cut','frontcut')
}
function summary(rows) {
  const port=view==='portfolio'
  const stats=summarize(rows,port?weights:{})
  const {total,missing,pnl,bins,median,up,flat,down,value,cap}=stats
  const series=port ? [['주식',total/10+'%',total,'#c2fa76'],['현금',(1000-total)/10+'%',1000-total,'#8898af']] :
    [['상승',n(up),up,'#ff8087'],['보합',n(flat),flat,'#aab4c5'],['하락',n(down),down,'#76b0ff']]
  const title=port?'일간 수익률 추정':(view==='watch'?'관심 종목':market==='ALL'?'전체 시장':market)+' 거래대금'
  const metric=port?(pnl===null||!total?'—':signed(pnl)):(!rows.length?'—':won(value).replace(/조|억/,u=>'<i>'+u+' 원</i>'))
  const line=port ? (missing?`시세 누락 ${missing}종목 · 수익률 계산 보류`:`편입 <b>${rows.length}종목</b> · 전일 비중 가정`):
    `시가총액 <b>${rows.length?won(cap)+' 원':'—'}</b> · ${n(rows.length)}종목`
  $('#stats').innerHTML=`<div class="label">${title}</div><div class="metric">${metric}</div><div class="subline">${line}</div>
    <div class="split">${series.map(([, ,amount,c])=>amount?`<i style="flex:${amount};background:${c}"></i>`:'').join('')}</div>
    <div class="legend">${series.map(([label,val,,c])=>`<div><em style="background:${c}"></em>${label}<b>${val}</b></div>`).join('')}</div>`
  $('#median').innerHTML='중앙값 <b class="'+color(median)+'">'+(median===null?'—':signed(median))+'</b>'
  $('#bars').innerHTML=bins.map((count,i)=>{
    const c=i===4?'#b7c3d4':i<4?'#548bef':'#f26b73'
    const label=limits[i]+' · '+n(count)+'종목'
    return `<button data-bin="${i}" aria-label="${label}" aria-pressed="${bin===i}" title="${label}" class="${bin===i?'active':''}">${n(count)}<i style="height:${Math.max(1,Math.round(count*65/Math.max(1,...bins)))}%;background:${c}"></i><span>${bands[i]}</span></button>`
  }).join('')
}
function columns() {
  const port=view==='portfolio'
  return [['name','종목명',''],['close','종가 (원)',''],['rate','등락률',''],['change','전일 대비','optional'],
    ...(port ? [['contribution','기여도 (bp)','compact']] : [['volume','거래량 (주)','optional'],['value','거래대금 (억)','compact'],['cap','시가총액 (억)','compact']]),
    ['weight',port?'비중':'편입','']]
}
function drawTable() {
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
  $('#tableTitle').textContent=port?'편입 종목':view==='watch'?'관심 종목':'종목 목록'
  $('#count').textContent=n(visible.length)+'개'
  $('#markets').hidden=port
  all('[data-market]').forEach(b=>{
    b.classList.toggle('active',b.dataset.market===market)
    b.setAttribute('aria-pressed',String(b.dataset.market===market))
    b.hidden=b.dataset.market!=='ALL'&&!data.stocks.some(s=>s.market===b.dataset.market)
  })
  const tags=[]
  if(port) tags.push('<a href="#market">＋ 시장에서 종목 추가</a>')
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
  $('tbody').innerHTML=visible.slice(offset,offset+size).map(s=>{
    const name=esc(s.name), c=esc(s.code)
    const cells={
      name:`<button data-edit="${c}" class="name">${name}</button><small>${c} · ${s.market}</small>`,
      rate:`<span class="${color(s.rate)}">${signed(s.rate)}</span>`,
      close:n(s.close),change:`<span class="${color(s.change)}">${s.change>0?'+':''}${n(s.change)}</span>`,
      value:n(Math.round(s.value/1e8)),cap:n(Math.round(s.cap/1e8)),volume:n(s.volume),
      contribution:`<span class="${color(s.contribution)}">${s.contribution>0?'+':''}${s.contribution.toFixed(2)}</span>`,
      weight:`<button class="weight ${s.weight?'chosen':''}" aria-label="${name} 편입 비중 수정" data-edit="${c}">${s.weight?s.weight+'%':icon('add')}</button>`
    }
    return `<tr><td><button class="favorite icon" aria-label="${name} 관심 종목" aria-pressed="${watch.has(s.code)}" data-fav="${c}">${icon('star')}</button></td>${cols.map(([id,,cl])=>`<td class="${cl}">${cells[id]}</td>`).join('')}</tr>`
  }).join('')
  const why=term||bin!==null?'조건에 맞는 종목이 없습니다.':port?'시장 현황에서 + 버튼으로 종목을 편입하세요.':'시장 현황에서 별표를 눌러 관심 종목을 추가하세요.'
  if(!visible.length) $('tbody').innerHTML=`<tr><td colspan="${cols.length+1}"><div class="empty">${why}${term||bin!==null?'':'<a href="#market">시장 현황으로 이동</a>'}</div></td></tr>`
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
  $('#date').textContent=local()?'가상 데이터 · 일별 종가 미리보기':data.asOf.replaceAll('-','.')+' 종가  ·  '+(publicView?'한국주식데이터 · 금융위원회':day(data.fetchedAt)+' 수집')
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
  page=1;market='ALL';term='';bin=null;desc=true;field=view==='portfolio'?'weight':'value'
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
      for(const sel of ['tbody','#stats','#bars','#selection','#security','#code','#available','#source','#count','#range','#date','#median','#toast']) $(sel).replaceChildren()
      $('#weightForm').reset()
    }
    if(local()!==wasLocal) {$('#editor').close();restore();reset()} else render()
  }
}
function edit(code) {
  const stock=data.stocks.find(s=>s.code===code)
  editing=code
  $('#security').textContent=stock?.name||code
  $('#code').textContent=stock?`${stock.market} · ${code} · ${n(stock.close)}원 (${signed(stock.rate)})`:'시세가 누락된 종목입니다.'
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
  if(d.page) {page=+d.page;$('.panel').scrollIntoView({block:'start'})}
  else if(d.sort) {desc=field===d.sort?!desc:d.sort!=='name';field=d.sort;page=1}
  else if(d.market) {market=d.market;page=1;bin=null}
  else if(d.bin!==undefined) {bin=bin===+d.bin?null:+d.bin;page=1}
  else if(d.clear) {bin=null;page=1}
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
$('#refresh').onclick=()=>publicView?update():local()&&['SETUP','LOGIN','OFFLINE'].includes(issue)?connect():update('POST',{refresh:true})
$('#export').onclick=download
$('#query input').oninput=e=>{term=e.target.value;page=1;drawTable()}
window.addEventListener('hashchange',reset)
window.addEventListener('keydown',e=>{
  if(e.key==='/'&&!$('#workspace').hidden&&!$('dialog[open]')&&document.activeElement!==$('#query input')){e.preventDefault();$('#query input').focus()}
})
mesh();restore();reset()
if(location.protocol==='file:'){issue='OFFLINE';render()} else {
  update()
  const refreshVisible=()=>{if(!document.hidden&&(publicView||!local()))update()}
  setInterval(refreshVisible,5*60*1000)
  document.addEventListener('visibilitychange',refreshVisible)
}
