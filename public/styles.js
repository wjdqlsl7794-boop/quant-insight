import {mountStyles} from './style-lab.js'
import {mountRotation,historyView} from './rotation-view.js'
import {etfs,styleKey,parseStyle,performance} from './style-stats.js'
import {horizons,group,head,node,grid,nameCell,cell,pct,difference,link,cards,ranks,spark,wealth,tint} from './research.js'
const $=id=>document.getElementById(id)
const fmt=n=>Number.isFinite(n)?n.toLocaleString('ko-KR'):'미공시'
function theme(dark) {
  document.documentElement.dataset.theme=dark?'dark':'light'
  $('theme').querySelector('use').setAttribute('href',dark?'#sun':'#moon')
  $('theme').title=dark?'라이트 모드':'다크 모드'
  $('theme').setAttribute('aria-label',$('theme').title)
}
try{theme(localStorage.getItem('quantport.theme')!=='light')}catch{theme(true)}
$('theme').onclick=()=>{
  theme(document.documentElement.dataset.theme!=='dark')
  try{localStorage.setItem('quantport.theme',document.documentElement.dataset.theme)}catch{}
}
const resetHistory=historyView()
mountRotation()
function tab(id){
  const entries=[['public','한국 스타일'],['kr','KRX·ETF'],['index','기존 지수'],['baskets','기존 구성'],['us','미국 ETF']]
  $('universe').replaceChildren(group(entries,id,k=>{location.hash=k},'스타일 자료'))
  $('strategy').hidden=id!=='public'
  $('local').hidden=!['index','baskets'].includes(id)
  $('indexView').hidden=id!=='index'
  $('portfolioView').hidden=id!=='baskets'
  $('kr').hidden=id!=='kr'
  $('upload').hidden=$('us').hidden=id!=='us'
  if(location.hash==='#files')$('localGuide').open=true
  if(id==='kr'&&!snapshot&&!$('retry').disabled)fetchKrx()
}
const route=()=>tab(['#us','#kr','#index','#baskets'].includes(location.hash)?location.hash.slice(1):location.hash==='#files'?'index':'public')
addEventListener('hashchange',route)
const labels={LOGIN:'관리자 로그인 후 KRX 지수와 승인된 ETF를 조회할 수 있습니다.',AUTH:'API 승인 확인 필요',EMPTY:'관측값 없음',
  SETUP:'KRX 연결 설정 필요',ACCESS_SETUP:'관리자 비밀번호 설정이 필요합니다. 한국 스타일과 규모·특성 자료는 로그인 없이 사용할 수 있습니다.',LIMIT:'일일 요청 한도 도달',UPSTREAM:'수신 지연'}
const terms=['1D',...horizons.map(n=>n+'M')]
let kind='index',relative=false,snapshot=null,limit=50
function renderKrx(){
  if(!snapshot)return
  $('kind').replaceChildren(group([['index','지수'],['etf','ETF']],kind,k=>{kind=k;filterKrx()},'상품 유형'))
  $('relative').replaceChildren(group([[false,'절대'],[true,'코스피 대비']],relative,k=>{relative=k;renderKrx()},'수익률 종류'))
  let order=$('order').value
  const style=$('filter').value,query=$('search').value.trim().toUpperCase()
  const ret=(row,term)=>term==='1D'?(relative?row.dailyExcess:row.rate):(relative?row.excess:row.returns)?.[term]
  const universe=snapshot.items.filter(x=>x.kind===kind)
  const available=terms.filter(t=>universe.some(x=>Number.isFinite(ret(x,t))))
  if(!available.includes(order))order=available[0]
  $('order').replaceChildren(...available.map(t=>new Option(t+' 수익률순',t)))
  $('order').hidden=!order
  if(order)$('order').value=order
  const rows=snapshot.items.filter(x=>x.kind===kind&&(!style||style===x.style)&&
    (x.name+' '+x.code+' '+(x.underlying??'')).toUpperCase().includes(query))
    .sort((a,b)=>order&&((ret(b,order)??-Infinity)-(ret(a,order)??-Infinity))||a.name.localeCompare(b.name,'ko'))
  const isETF=kind==='etf',table=$('krxTable')
  if(!rows.length){
    table.replaceChildren(node('p',isETF&&snapshot.errors.ETF?'ETF · '+labels[snapshot.errors.ETF]:'조건에 맞는 자료가 없습니다.','pad fine'))
    return
  }
  const visible=available.filter(t=>rows.some(x=>Number.isFinite(ret(x,t))))
  table.replaceChildren(grid('KRX 스타일별 비교',['이름 · 분류','종가',...visible,...(isETF?['NAV','괴리율','거래대금(억)']:[])],
    rows.slice(0,limit).map(x=>[nameCell(x.name,(isETF?x.code:x.market)+' · '+x.style+(x.underlying?' · '+x.underlying:'')),fmt(x.close),
      ...visible.map(t=>Number.isFinite(ret(x,t))?cell(ret(x,t),relative?'%p':'%',t===order?2.8:0):node('td','이력 부족','labMuted')),
      ...(isETF?[fmt(x.nav),Number.isFinite(x.premium)?cell(x.premium):node('td','미공시','labMuted'),x.value!=null?fmt(Math.round(x.value/1e8)):'미공시']:[])]),visible.includes(order)?2+visible.indexOf(order):-1))
  if(rows.length>limit){
    const b=node('button','50개 더 보기  ·  '+limit+' / '+rows.length,'moreRows')
    b.onclick=()=>{limit+=50;renderKrx()}
    table.append(b)
  }
}
function filterKrx(){
  limit=50
  const all=snapshot.items.filter(x=>x.kind===kind)
  const labels=[...new Set(all.map(x=>x.style))].sort()
  $('filter').replaceChildren(new Option('전체 분류',''),...labels.map(l=>new Option(l,l)))
  $('search').value=''
  renderKrx()
}
$('order').replaceChildren(...terms.map(t=>new Option(t+' 수익률순',t)))
$('order').value='3M'
for(const id of ['filter','order','search'])$(id).oninput=()=>{limit=50;renderKrx()}
async function fetchKrx(){
  const status=$('krxStatus')
  $('retry').disabled=true
  resetHistory()
  $('historyTools').hidden=$('krxData').hidden=true
  status.textContent='KRX 사용 권한과 최신 영업일을 확인하고 있습니다.'
  try{
    const r=await fetch('/api/styles',{cache:'no-store',signal:AbortSignal.timeout(150000)})
    const d=await r.json()
    if(!r.ok||d.source!=='KRX'){
      snapshot=null
      status.textContent=labels[d.error]??'KRX 응답 지연'
      if(r.status===401)status.append('　',link('/admin','관리자 로그인 →'))
      return
    }
    snapshot=d
    status.textContent='KRX  ·  '+d.asOf+' 종가  /  지수 '+d.items.filter(x=>x.kind==='index').length+'개  ·  ETF '+
      d.items.filter(x=>x.kind==='etf').length+'개'+(d.warning?'  ·  갱신 지연':'')+
      Object.entries(d.errors).map(([key,e])=>'  ·  '+key+' '+labels[e]).join('')
    $('krxNote').textContent='시작일  '+Object.entries(d.bases).map(([n,v])=>n+' '+(v??'확인 중')).join('  /  ')+
      '  ·  코스피 대비는 누적 수익률 차이입니다. 이름에 따른 분류이며 ETF 가격은 분배금과 분할을 조정하지 않았습니다.'
    $('historyTools').hidden=$('krxData').hidden=false
    filterKrx()
  }catch{snapshot=null;status.textContent='KRX 응답 지연 · 다시 조회하세요.'}
  finally{$('retry').disabled=false}
}
$('retry').onclick=fetchKrx
route()
mountStyles($('strategy'))
addEventListener('pageshow',e=>{if(e.persisted&&location.hash==='#kr')fetchKrx()})
addEventListener('pagehide',()=>{resetHistory();snapshot=null;$('historyTools').hidden=$('krxData').hidden=true;$('krxTable').replaceChildren();$('krxStatus').textContent='관리자 세션 확인 중'})

let rows=[],n=3,spread=false
const pairs=[['IVE','IVW'],['IWM','IVV'],['MTUM','SPLV'],['QUAL','VYM']]
function drawUS(){
  const box=$('usData')
  $('remove').hidden=!rows.length
  $('fileGuide').open=!rows.length
  if(!rows.length){
    box.replaceChildren(node('p','RI_US 변환 CSV를 가져오면 11개 ETF의 절대 성과와 S&P 500 대비 성과를 비교합니다.','panel pad fine'))
    return
  }
  const eligible=horizons.filter(i=>i<=rows.length)
  if(!eligible.includes(n))n=eligible.at(-1)
  const stats=Object.fromEntries(eligible.map(i=>[i,performance(rows,i)]))
  const v=stats[n],keys=Object.keys(etfs).slice(0,-1)
  const ordered=[...ranks(v,keys),...keys.filter(k=>v[k]===null),'SPX']
  const panel=node('section','','panel')
  panel.append(cards(pairs.map(([l,s])=>{
    const diff=difference(v[l],v[s])
    return [etfs[l]+' − '+etfs[s],pct(diff,'%p'),l+' − '+s+'  ·  '+n+'M',tint(diff)]
  })),head('미국 스타일 ETF',group([[false,'절대'],[true,'S&P 500 대비']],spread,k=>{spread=k;drawUS()},'ETF 성과'),
    group(eligible.map(i=>[i,i+'M']),n,k=>{n=k;drawUS()},'비교 기간')),
    node('p',rows.at(-1).date+'-01 기준  ·  '+rows.length+'개월  /  '+n+'M 수익률순  ·  상단은 두 ETF의 누적 등락률 차이','minor'),
    grid('미국 ETF 누적 수익률',['스타일',...(rows.length>=12?['12M 추이 · 절대']:[]),...eligible.map(i=>i+'M'),...(rows.length>=12?['12M 초과 적중률']:[])],ordered.map(c=>[
      nameCell(etfs[c],c),...(rows.length>=12?[spark(wealth(rows,c))]:[]),...eligible.map(i=>spread?cell(difference(stats[i][c],stats[i].SPX),'%p',3):cell(stats[i][c],'%',i===n?2:0)),
      ...(rows.length>=12?[c==='SPX'?'비교 기준':cell(rows.slice(-12).filter(r=>r[c]>r.SPX).length/12,'%',.8,.5)]:[])
    ]),1+Number(rows.length>=12)+eligible.indexOf(n)),
    node('p','RI_US  ·  매월 1일 관측 가격 수익률을 복리로 연결했습니다. 초과 적중률은 최근 12개 월간 수익률 중 S&P 500 수익률을 웃돈 비율입니다.','fine pad'))
  box.replaceChildren(panel)
}
try{
  const source=localStorage.getItem(styleKey)
  if(source)rows=parseStyle(source)
}catch{$('alert').textContent='미국 스타일 저장 자료를 확인하세요.'}
drawUS()
$('upload').onclick=()=>$('file').click()
$('file').onchange=async()=>{
  const f=$('file').files[0]
  $('file').value=''
  if(!f)return
  try{
    if(f.size>1024*1024)throw Error('1MB 이하의 변환 CSV를 선택하세요.')
    const text=await f.text(),next=parseStyle(text)
    if(rows.length && (next.at(-1).date<rows.at(-1).date||next[0].date>rows[0].date))throw Error('이전 표본이 줄어드는 파일입니다. 기간을 확인하세요.')
    if(rows.length&&!confirm('현재 저장된 미국 ETF 자료를 새 파일로 바꿀까요?'))return
    localStorage.setItem(styleKey,text)
    rows=next;location.hash='us';drawUS()
    $('alert').textContent='이 브라우저에 미국 ETF '+rows.length+'개월을 저장했습니다.'
  }catch(e){$('alert').textContent=e.message}
}
$('remove').onclick=()=>{
  if(confirm('이 브라우저에 저장한 미국 ETF 자료를 삭제할까요?')){
    localStorage.removeItem(styleKey);rows=[];drawUS();$('alert').textContent=''
  }
}
