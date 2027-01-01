import {node,group,head,grid,pct,cell,nameCell,horizons,phase,link,spark,wealth,tint,difference,localRegime} from './research.js'
import {regimeKeys,leaders,spread,cumulative,conditional,trailingRank,sidePanel,krxPanel} from './rotation.js'
import {readResearch,saveResearch,dataNote,clearResearch} from './rotation-store.js'
import {styleGroup} from './style-names.js'
const month=d=>d?.slice(0,7)
const lastDate=p=>p.rows.at(-1)?.date
const byId=id=>document.getElementById(id)
const unit=relative=>relative?'%p':'%'
const signed=(v,rel)=>pct(v,unit(rel))
const recent=(n,fn)=>group(horizons.map(m=>[m,m+'M']),n,fn,'스타일 비교 기간')
const basis=(rel,fn)=>group([[true,'코스피 대비'],[false,'절대수익']],rel,fn,'스타일 수익률 기준')
const modeEntries=[[1,'다음 달'],[0,'같은 달']]
const tip=(title,detail)=>{const box=node('div','','insight');box.append(node('b',title),node('span',detail));return box}
const fmtHit=v=>Number.isFinite(v)?Math.round(v*100)+'%':'표본 부족'
function note(text){return node('p',text,'pad fine')}

function phaseCards(panel,results,current,selected,rel,choose){
  const box=node('div','','rotationCards')
  for(const k of regimeKeys){
    const ranked=leaders(panel,results,k),winner=ranked[0]
    const stats=winner&&results[k][winner.id]
    const b=node('button','',k===selected?'picked':'')
    b.setAttribute('aria-pressed',String(k===selected))
    b.onclick=()=>choose(k)
    const small=node('small',phase[k])
    if(k===current)small.append(node('em','최근 판정'))
    b.append(small,node('strong',winner?.name??'표본 부족'),
      node('b',signed(stats?.avg,rel),tint(stats?.avg)),
      node('span',winner?'적중 '+fmtHit(stats.hit)+'  ·  '+stats.n+'개월':'12개월 이상 필요'))
    box.append(b)
  }
  return box
}

function heatTable(panel,results,key,metric,rel){
  const title={avg:'평균',hit:'적중률',sd:'변동성'}[metric]
  const recent=new Map(trailingRank(panel,3,rel).map(x=>[x.id,x.value]))
  const max=Math.max(.001,...[...recent.values()].filter(Number.isFinite).map(Math.abs))
  function trend(id){
    const r=recent.get(id),td=cell(r,unit(rel))
    if(!Number.isFinite(r))return td
    td.classList.add('barCell')
    const line=node('span','','band'),bar=node('i')
    bar.style.width=Math.abs(r)/max*50+'%'
    bar.style.left=(50+Math.min(0,r/max*50))+'%'
    line.append(bar);td.append(line)
    return td
  }
  const rows=[...panel.list].sort((a,b)=>(results[key][b.id].avg??-Infinity)-(results[key][a.id].avg??-Infinity))
  return grid('국면별 한국 스타일 '+title,['스타일 · 지수',...regimeKeys.map(k=>phase[k]),phase[key]+' 표본','최근 3M'],
    rows.map(x=>[nameCell(x.name,x.detail),...regimeKeys.map(k=>{
      const {avg,hit,sd,n}=results[k][x.id]
      const td=metric==='sd'?node('td',pct(sd,unit(rel),false)):metric==='hit'?cell(hit,'%',1.4,.5):cell(avg,unit(rel),15)
      td.title=phase[k]+' '+n+'개월 · 평균 '+signed(avg,rel)+' · 적중 '+fmtHit(hit)
      if(n>0&&n<12)td.append(' *')
      return td
    }),results[key][x.id].n+'개월',trend(x.id)]),regimeKeys.indexOf(key)+1)
}
function matrix(root,panel,series,source,compact=false){
  const current=series.at(-1)
  if(!current){
    const p=note('국면별 비교를 하려면 미국 월별 원자료를 먼저 입력하세요.　')
    p.append(link('/regime.html','국면 열기 →'))
    root.replaceChildren(p)
    return
  }
  let key=current.regime??'Recovery',metric='avg',rel=true,lag=1
  function draw(){
    const cells=conditional(panel,series,lag,rel)
    const ranked=leaders(panel,cells,key)
    const lead=ranked[0],second=ranked[1]
    const sub=node('p',source+'  ·  '+current.month+' 판정  /  성과 '+month(lastDate(panel))+'까지  ·  '+(lag?'다음 달':'같은 달')+' 월평균 1위','minor')
    const title=head('국면별 한국 스타일',basis(rel,v=>{rel=v;draw()}),group(modeEntries,lag,v=>{lag=v;draw()},'국면별 성과월'))
    const cards=phaseCards(panel,cells,current.regime,key,rel,v=>{key=v;draw()})
    const tableHead=head(phase[key]+' 국면  ·  월평균 순',group([['avg','월평균'],['hit','적중률'],['sd','변동성']],metric,v=>{metric=v;draw()},'국면별 측정값'))
    const legend=note((compact?'':'최근 3M은 누적 성과입니다. ')+(rel?'코스피 수익률과의 월별 차이 · 적중률은 시장을 이긴 달의 비율':'월별 절대 수익률 · 적중률은 수익률이 양수인 달의 비율')+
      '입니다. * 12개월 미만은 순위에서 제외합니다. 전체 표본으로 판정한 사후 분석입니다.')
    root.replaceChildren(title,sub,cards)
    if(lead){
      const a=cells[key][lead.id]
      const sentence=lead.name+' '+signed(a.avg,rel)+(second?'  ·  '+second.name+' '+signed(cells[key][second.id].avg,rel):'')
      const score=rel?'시장 대비':'절대수익'
      root.append(tip(phase[key]+' '+(lag?'다음 달':'같은 달')+'  /  '+score,sentence+'  ·  '+lead.name+' 적중 '+fmtHit(a.hit)+' ('+a.n+'개월)'))
    }
    if(compact){
      const row=node('div','','compactLink')
      row.append(link('/styles.html','한국 스타일 전체 비교 →'))
      root.append(row)
    }else root.append(tableHead,heatTable(panel,cells,key,metric,rel))
    root.append(legend)
  }
  draw()
}
function pairLines(panel,n,pairs){
  const strip=node('div','','pairStrip')
  for(const [a,b] of pairs){
    const l=panel.list.find(x=>x.id===a),s=panel.list.find(x=>x.id===b)
    if(!l||!s)continue
    const delta=spread(panel.rows,a,b,n),item=node('div')
    item.append(node('small',l.name+' − '+s.name),node('strong',pct(delta,'%p'),tint(delta)))
    strip.append(item)
  }
  return strip
}
function overview(root,panel,source,pairs){
  let n=3,rel=true
  function draw(){
    const order=trailingRank(panel,n,rel)
    const cols=['스타일 · 지수','12M 추이',...horizons.map(x=>x+'M'),n+'M 절대',n+'M 초과']
    const table=grid('한국 스타일 최근 성과',cols,order.map(({id,name,detail})=>[
      nameCell(name,detail),spark(cumulative(panel.rows,id,12)==null?[]:wealth(panel.rows,id)),
      ...horizons.map(m=>cell(rel?spread(panel.rows,id,panel.benchmark,m):cumulative(panel.rows,id,m),unit(rel),n===m?2.8:0)),
      cell(cumulative(panel.rows,id,n)),cell(spread(panel.rows,id,panel.benchmark,n),'%p',2)
    ]),2+horizons.indexOf(n))
    const bench=cumulative(panel.rows,panel.benchmark,n)
    root.replaceChildren(head('최근 스타일 성과',basis(rel,v=>{rel=v;draw()}),recent(n,v=>{n=v;draw()})),
      node('p',source+'  ·  '+lastDate(panel)+'  /  '+n+'M 코스피 '+pct(bench)+'  ·  절대 수익률 추이','minor'),
      pairLines(panel,n,pairs),table,note('각 지수의 월 수익률을 복리로 연결했습니다. 초과수익률과 상단의 스타일 간 격차는 누적 수익률 차이입니다.'))
  }
  draw()
}
export function drawPanel(root,panel,series,source,pairs=[]){
  const overviewRoot=node('section','','panel'),matrixRoot=node('section','','panel')
  root.replaceChildren(matrixRoot,overviewRoot)
  matrix(matrixRoot,panel,series,source)
  overview(overviewRoot,panel,source,pairs)
}
export async function regimeStyles(root,series){
  const token=Symbol()
  root.token=token
  const {indices}=await readResearch(['indices']).catch(()=>({}))
  if(token!==root.token)return
  root.hidden=!indices||!series.length
  if(!root.hidden)matrix(root,indices,series,'WMI500 · WISE · KRX',true)
}
function momentum(panel,series){
  const code='FI00.WLT.MMT',box=node('section','','panel')
  const r=panel.rows.at(-1)
  const a=conditional(panel,series,1,true)
  const ref=link('https://www.fnindex.co.kr/overview/detail/I/FI00.WLT.MMT','FnIndex 지수 설명 ↗')
  ref.target='_blank';ref.rel='noreferrer'
  box.append(head('FnGuide 모멘텀',ref),node('p',r.date+'  ·  '+code+'  /  원자료의 1개월 전 대비 수익률','minor'),
    grid('FnGuide 모멘텀 비교',['지수','최근 1개월','코스피','차이',...regimeKeys.map(k=>phase[k]+' 후')],
      [[nameCell('모멘텀','FnGuide'),cell(r[code]),cell(r[panel.benchmark]),cell(r[code]-r[panel.benchmark],'%p',4),
        ...regimeKeys.map(k=>cell(a[k][code].avg,'%p',10))]]),
    note('국면별 수치는 다음 관측월의 코스피 대비 평균입니다. 이 자료는 매월 1개월 전과 비교하므로 월말 지수 순위와 누적 성과에서 제외했습니다.'))
  return box
}
export function mountRotation(){
  let bundle={},weight='vw'
  const series=localRegime(),file=byId('krFiles'),load=byId('krLoad'),info=byId('krInfo'),panel=byId('indexView')
  function draw(){
    const {indices,dg,portfolio}=bundle
    info.textContent=dataNote(bundle)||'저장된 국내 지수와 팩터 구성 파일이 없습니다.'
    byId('krRemove').hidden=!Object.keys(bundle).length
    byId('localGuide').open=location.hash==='#files'||(!indices&&!portfolio)
    panel.replaceChildren()
    if(indices){
      drawPanel(panel,indices,series,'WMI500 · WISE · KRX',[['WMS30','WMS40'],['WSI0601','WSI0201'],['IKS500','IKS200'],['IKS225','IKS200']])
    }
    if(dg)panel.append(momentum(dg,series))
    if(!indices&&!dg)panel.append(note('이 기기에 보존된 국내 지수 자료가 없습니다. 한국 스타일에서 공개 가격 기반 분석을 볼 수 있습니다.'))
    const root=byId('portfolioView')
    root.replaceChildren()
    if(!portfolio){root.append(note('규모·가치·수익성·투자·모멘텀의 양쪽 포트폴리오를 보려면 월별 구성 원본을 가져오세요.'));return}
    const tools=head('한국 주식 10개 포트폴리오',group([['vw','시가총액가중'],['ew','동일가중']],weight,v=>{weight=v;draw()},'포트폴리오 가중 방식'))
    tools.classList.add('tools')
    const view=node('div')
    root.append(tools,tip('KoreaFactors','각 신호의 양쪽 포트폴리오를 독립적으로 비교합니다. 수익성은 퀄리티의 한 요소이며, 저변동성 지수와 별도입니다.'),view)
    const angles=sidePanel(portfolio.rows,weight)
    drawPanel(view,angles,series,'KoreaFactors · '+(weight==='vw'?'시총가중':'동일가중'),[['SMB0','SMB1'],['HML0','HML1'],['RMW0','RMW1'],['MOM0','MOM1']])
  }
  load.onclick=()=>file.click()
  file.onchange=async()=>{
    const files=[...file.files]
    file.value=''
    if(!files.length)return
    load.disabled=true
    try{
      const next=await saveResearch(files)
      if(next){bundle=next;draw();byId('alert').textContent='선택한 '+files.length+'개 원본을 이 브라우저에 저장했습니다.'}
    }catch(e){byId('alert').textContent=e.message}
    finally{load.disabled=false}
  }
  byId('krRemove').onclick=async()=>{
    if(!confirm('이 브라우저의 국내 지수와 팩터 구성 파일을 지울까요? 국면, 6팩터와 미국 ETF 파일은 유지합니다.'))return
    await clearResearch();bundle={};draw()
  }
  readResearch().then(v=>{bundle=v;draw()}).catch(()=>{info.textContent='저장소 사용을 허용하고 입력 파일을 확인하세요.'})
}
export function historyView(){
  const area=byId('historyView'),btn=byId('histLoad'),message=byId('histNote')
  let controller,reset=0
  const clear=()=>{
    reset++
    controller?.abort()
    area.replaceChildren()
    message.textContent=''
    btn.disabled=false
    btn.textContent='월말 이력 불러오기'
  }
  btn.onclick=async()=>{
    if(controller){controller.abort();return}
    const own=reset
    controller=new AbortController()
    const {signal}=controller
    btn.textContent='조회 중단'
    try{
      for(let batch=0;batch<16;batch++){
        message.textContent='한국거래소 통계정보 · 이력을 확인하고 있습니다.'
        const res=await fetch('/api/style-history',{cache:'no-store',signal:AbortSignal.any([signal,AbortSignal.timeout(76000)])})
        const d=await res.json()
        if(own!==reset||signal.aborted)return
        if(!res.ok||d.source!=='KRX'||!Array.isArray(d.months)){
          if(res.status===401||d.error==='AUTH')area.replaceChildren()
          throw Error(d.error==='LOGIN'?'관리자 로그인을 확인하세요.':'시장별 승인과 수신 상태를 확인하세요.')
        }
        if(d.catalog)for(const m of d.months)m.items=m.items.map(([i,close,r,excess])=>({...d.catalog[i],close,return:r,excess}))
        const data=krxPanel(d.months)
        const errors=Object.entries(d.errors||{}).map(([m,e])=>m+' '+e)
        message.textContent='한국거래소 통계정보 · '+d.loaded+' / '+d.total+'개월  '+errors.join('  ')+(d.warning?' · '+d.warning:'')
        if(data.list.length){
          const select=node('select')
          select.setAttribute('aria-label','월별 지수 분류')
          for(const label of ['전체','규모','순수스타일','전략'])select.add(new Option(label,label))
          const charts=node('div')
          const render=()=>{
            const list=data.list.filter(x=>select.value==='전체'||styleGroup(x.detail.split(' · ').at(-1))===select.value)
            if(!list.length){charts.replaceChildren(note('선택한 분류에 해당하는 월말 지수가 없습니다.'));return}
            drawPanel(charts,{...data,list},localRegime(),'한국거래소 통계정보')
          }
          select.onchange=render
          area.replaceChildren(select,charts)
          render()
        }else area.replaceChildren()
        if(d.complete||d.warning||d.retryAfterMs>5000)return
        await new Promise(resolve=>setTimeout(resolve,Math.max(1600,d.retryAfterMs||0)))
        if(signal.aborted)return
      }
    }catch(e){if(own===reset)message.textContent=signal.aborted?'조회를 중단했습니다. 다시 누르면 기존 캐시에서 이어집니다.':e.message}
    finally{if(own===reset){controller=null;btn.textContent='월말 이력 갱신'}}
  }
  return ()=>{clear();controller=null}
}
