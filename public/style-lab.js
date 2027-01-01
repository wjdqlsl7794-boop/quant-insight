import {initial} from './initial-edition.js'
import {node,group,head,grid,nameCell,pct,cell,cards,factor,tint,horizons,ranks,spark,wealth,link} from './research.js'
import {byRegime,trailing} from './quant-stats.js'
import {readResearch} from './rotation-store.js'
import {drilldown} from './leg-view.js'
import {FACTORS} from './factor-stats.js'
import {terms,stylePerformance,windowRows,conditionalStyle,readPublic,rememberPublic,phases,rollingFactors,sizeSpread,spreadPerformance,conditionalSharpe} from './style-math.js'
const num=Number.isFinite
const modes=[['vw','시가총액가중'],['ew','동일가중']]
const periodControl=(terms,k,fn,label)=>group(terms.map(t=>[t,t]),k,fn,label)
const note=text=>node('p',text,'fine pad')
const fine=text=>node('span',text,'fine')
const section=()=>node('section','','panel')
const split=()=>node('div','','labSplit')
const palette=['var(--chart-ink)','var(--phase-recovery)','var(--phase-slowdown)','var(--phase-contraction)','#9764c5','var(--quiet)']
const signed=v=>num(v)?v>0?'▲ '+v:v<0?'▼ '+-v:'→':'—'
const stamp=s=>s&&Date.now()+32400000-Date.parse(s)>5*86400000?s+' · 지연':s??'N/A'
const detail={large:'시총 상위',mid:'시총 중위',small:'시총 하위',market:'전체 종목',momentum:'20일 수익률 상위',lowVol:'20일 변동성 하위'}
const color=(s,i)=>palette[['large','mid','small','momentum','lowVol','market'].indexOf(s.id)]??palette[i%palette.length]
function chartBox(label){
  const box=node('div','','labPlot')
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
  svg.setAttribute('viewBox','0 0 460 230')
  svg.setAttribute('aria-label',label)
  svg.setAttribute('role','img')
  const add=(tag,attrs,text='')=>{
    const el=document.createElementNS(svg.namespaceURI,tag)
    for(const [k,v] of Object.entries(attrs))el.setAttribute(k,String(v))
    el.textContent=text
    svg.append(el)
    return el
  }
  const legend=node('div','','labLegend')
  const key=(c,text)=>{
    const entry=node('span',text)
    entry.style.setProperty('--series',c)
    legend.append(entry)
    return entry
  }
  box.append(svg,legend)
  return {box,svg,key,add}
}
const tick=(n,unit='%')=>Number((n*100).toFixed(1))+unit
function curves(items,label){
  const {box,svg,key,add}=chartBox(label)
  const values=items.flatMap(s=>s.rows.map(r=>r.r)).filter(num)
  if(!values.length||items[0].rows.length<2)return note('연속된 관측일이 부족합니다.')
  const lo=Math.min(0,...values),hi=Math.max(0,...values)||(!lo ? .01 : 0)
  const dates=items[0].rows.map(r=>r.date),n=dates.length
  const x=i=>63+382*i/(n-1),y=v=>15+177*(hi-v)/(hi-lo)
  for(let i=0;i<=4;i++){
    const v=lo+i*(hi-lo)/4
    add('line',{x1:63,x2:445,y1:y(v),y2:y(v),stroke:'var(--line)'})
    add('text',{x:57,y:y(v)+4,'text-anchor':'end'},tick(v))
  }
  add('line',{x1:63,x2:445,y1:y(0),y2:y(0),stroke:'var(--quiet)','stroke-dasharray':'3 3'})
  for(const i of [...new Set([0,Math.floor(n/2),n-1])])add('text',{x:x(i),y:216,'text-anchor':!i?'start':i===n-1?'end':'middle'},dates[i])
  const points=items.map((s,i)=>{
    const c=color(s,i)
    let path='',gap=true
    s.rows.forEach(({r},j)=>{
      if(!num(r)){gap=true;return}
      path+=(gap?'M':'L')+x(j).toFixed(2)+' '+y(r).toFixed(2)
      gap=false
    })
    add('path',{stroke:c,'stroke-width':2.3,d:path,fill:'none'})
    return {s,dot:add('circle',{r:4,fill:c,stroke:'var(--card)'}),legend:key(c,'')}
  })
  const line=add('line',{y1:12,y2:193,stroke:'var(--quiet)','stroke-dasharray':'2 4'})
  const date=add('text',{x:64,y:10,fill:'var(--ink)'})
  let index=n-1
  const display=i=>{
    index=Math.max(0,Math.min(n-1,i))
    date.textContent=dates[index]
    line.setAttribute('x1',x(index));line.setAttribute('x2',x(index))
    for(const {s,dot,legend} of points){
      const value=s.rows[index].r
      dot.setAttribute('visibility',num(value)?'visible':'hidden')
      dot.setAttribute('cx',x(index));dot.setAttribute('cy',y(value??0))
      legend.textContent=s.label+' '+pct(value)
    }
  }
  svg.setAttribute('tabindex','0')
  svg.onpointermove=svg.onpointerdown=e=>{
    const rect=svg.getBoundingClientRect()
    display(Math.round(((e.clientX-rect.left)*460/rect.width-63)/382*(n-1)))
  }
  svg.onblur=svg.onpointerleave=()=>display(n-1)
  svg.onkeydown=e=>{
    if(['ArrowRight','ArrowLeft'].includes(e.key)){e.preventDefault();display(index+(e.key==='ArrowRight'?1:-1))}
  }
  display(index)
  return box
}
function scatter(items,unit='%',long='3M',short='1M'){
  const {box,add,key}=chartBox('가로축 '+long+', 세로축 '+short+' 수익률')
  const points=items.filter(p=>num(p.x)&&num(p.y))
  if(!points.length)return note('1M·3M 공통 표본이 없습니다. 3개월 자료가 쌓인 뒤 표시합니다.')
  const X=Math.max(.001,...points.map(p=>Math.abs(p.x)))*1.17,Y=Math.max(.001,...points.map(p=>Math.abs(p.y)))*1.25
  add('rect',{x:238,y:15,width:195,height:90,fill:'var(--pink)'})
  add('rect',{x:43,y:105,width:195,height:90,fill:'var(--highlight)'})
  add('line',{x1:43,x2:433,y1:105,y2:105,stroke:'var(--quiet)'})
  add('line',{x1:238,x2:238,y1:15,y2:195,stroke:'var(--quiet)'})
  for(const d of [-1,1]){
    add('text',{x:238+d*195,y:213,'text-anchor':d===1?'end':'start'},tick(d*X,unit))
    add('text',{x:234,y:109-d*90,'text-anchor':'end'},tick(d*Y,unit))
  }
  add('text',{x:232,y:217},long)
  add('text',{x:243,y:20},short)
  points.forEach((p,i)=>{
    const x=238+195*p.x/X,y=105-90*p.y/Y,c=color(p,i)
    const title=p.label+' · '+short+' '+pct(p.y,unit)+' / '+long+' '+pct(p.x,unit)
    const dot=add('circle',{cx:x,cy:y,r:8,stroke:'var(--card)',fill:c,tabindex:0,'aria-label':title})
    const info=document.createElementNS(dot.namespaceURI,'title')
    info.textContent=title;dot.append(info)
    add('text',{x,y:y+3.5,fill:'#fff','font-size':10,'text-anchor':'middle','pointer-events':'none'},i+1)
    const tag=key(c,(i+1)+' '+p.label)
    tag.title=title
    tag.onmouseenter=dot.onfocus=()=>{dot.setAttribute('r','11');tag.textContent=title}
    tag.onmouseleave=dot.onblur=()=>{dot.setAttribute('r','8');tag.textContent=(i+1)+' '+p.label}
  })
  return box
}
function accumulate(rows){
  let total=1
  return rows.map(({r,date})=>{
    total=num(r)&&num(total)?total*(1+r):null
    return {date,r:num(total)?total-1:null}
  })
}
function phaseTable(panel,items,kr,stat,select){
  panel.replaceChildren(head('한국 국면별 다음 달 성과',group([['mean','월평균'],['hit','적중률']],stat,select,'국면 통계')))
  if(!kr.length){panel.append(note('한국 4개 지표의 월간 판정 대기 중입니다. 국면이 확인된 월만 연결합니다.'));return}
  const keys=Object.keys(phases)
  panel.append(grid('국면별 한국 스타일 성과',['스타일',...Object.values(phases)],items.map(s=>{
    const a=conditionalStyle(s.rows,kr)
    return [s.label,...keys.map(k=>{
      const r=a[k],td=cell(r[stat],'%',stat==='mean'?10:1.3,stat==='mean'?0:.5)
      td.append(node('small',r.n+'개월'+(r.n>0&&r.n<12?' *':'')))
      return td
    })]
  })),note('한국 월간 국면의 다음 달 절대 가격수익률 · 적중률은 양수인 달의 비율 · * 12개월 미만 · 월말 미확인 표본 제외 · 발표 당시 자료를 복원하지 않은 사후 분석입니다.'))
}
function publicSnapshot(){
  const {styles,kr}=readPublic()
  const through=items=>items.map(s=>s.series.at(-1)?.date??'').sort().at(-1)??''
  const bundled=initial?.market?.styles??[]
  return {styles:through(styles)>=through(bundled)?styles:bundled,kr}
}
export function mountStyles(root){
  let w='vw',period='1W',relative=false,stat='mean',chartTerm='ALL'
  let {styles,kr}=publicSnapshot(),levels=initial?.market?.kospi??[],status='저장된 공개 자료 · 서버 확인 중',loading=true
  const draw=()=>{
    const items=stylePerformance(styles,w,period,levels,relative)
    const asOf=items[0]?.rows.at(-1)?.date
    const leader=items.find(s=>s.rank===1)
    const title=head('국내 스타일 성과',group(modes,w,v=>{w=v;draw()},'가중 방식'))
    title.classList.add('tools')
    const banner=section(),retry=node('button',loading?'조회 중':'새로고침')
    retry.disabled=loading;retry.onclick=load
    const msg=node('p',status,'labStatus fine');msg.append(retry)
    root.replaceChildren(title,banner)
    if(!items.length){
      banner.append(msg,note('공개 포트폴리오 성과는 유효한 직전 거래일 시가총액과 당일 수익률이 함께 확보되면 표시됩니다.'))
      return
    }
    const unit=relative?'%p':'%'
    const tiles=cards([
      ['기준일',stamp(asOf),'종가 · 자체 산출'],
      [period+' 1위',leader?.label??'N/A',leader?pct(leader.values[period],unit):'표본 부족'],
      ...['large','small'].map(id=>{
        const s=items.find(s=>s.id===id),value=s?.values[period]
        return [period+' '+(id==='large'?'대형주':'소형주'),pct(value,unit),s?.rows.at(-1)?.n?s.rows.at(-1).n.toLocaleString('ko-KR')+'종목':'표본 부족',tint(value)]
      })
    ])
    const toggles=group([[false,'절대수익'],[true,'코스피 대비']],relative,v=>{relative=v;draw()},'스타일 수익률 기준')
    const tbl=grid('국내 스타일 성과',['스타일',period+' 순위','전일 대비',...terms],items.map(s=>[
      nameCell(s.label,detail[s.id]),s.rank??'—',node('td',signed(s.shift),tint(s.shift)),...terms.map(t=>cell(s.values[t],unit,3))
    ]),3+terms.indexOf(period))
    banner.append(tiles,head('기간별 가격수익률',toggles,periodControl(terms,period,t=>{period=t;draw()},'순위 기간')),tbl,
      note((relative?'코스피 양 끝 기준일이 모두 일치할 때만 누적 수익률 차이를 표시합니다. ':'')+'1W·1M·3M·6M·1Y는 5·21·63·126·252거래일, YTD는 직전 연말 이후입니다. 전일 대비는 동일 표본의 순위 변동입니다. — 표본 부족'),msg)
    const pair=split(),curve=section(),matrix=section()
    const points=items.map(s=>({...s,rows:accumulate(windowRows(s.rows,chartTerm))})).filter(s=>s.rows.length&&s.rows.every(r=>num(r.r)))
    curve.append(head('누적 가격수익률',group([['1W','1W'],['1M','1M'],['3M','3M'],['ALL','전체']],chartTerm,t=>{chartTerm=t;draw()},'누적 기간')),
      curves(points,'스타일별 누적 절대 수익률'))
    const [long,short]=items.some(s=>num(s.values['3M']))?['3M','1M']:['1W','1D']
    matrix.append(head('스타일 로테이션',fine(short+' × '+long+(relative?' · 코스피 대비':' · 절대'))),
      scatter(items.filter(s=>s.id!=='market').map(s=>({id:s.id,label:s.label,x:s.values[long],y:s.values[short]})),unit,long,short))
    if(long==='1W')matrix.append(note('3개월 표본 확보 전까지 1일과 1주 가격수익률을 비교합니다.'))
    const phasesView=section()
    phaseTable(phasesView,items,kr,stat,v=>{stat=v;draw()})
    pair.append(curve,matrix)
    const foot=note('코스피·코스닥 시가총액 3분위 · 직전 20일 수익률 상위 20%, 변동성 하위 20% · 매일 재구성 · 배당 미반영. 가치·성장·고배당·수익성은 재무 자료의 발표 이력 확인이 필요합니다. ')
    foot.append(link('https://aikstockdata.com/downloads/history','한국주식데이터(aikstockdata.com) ↗'),' · 원천 금융위원회 공공데이터포털 · 비영리 전용 · T+1')
    root.append(pair,phasesView,foot)
  }
  async function load(){
    loading=true;draw()
    try{
      const response=await fetch('/api/research',{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(120000)})
      if(!response.ok)throw Error()
      const data=await response.json()
      rememberPublic(data)
      const safe=publicSnapshot()
      const live=Array.isArray(data.market?.styles)&&data.market.styles.some(s=>s.series?.length)
      if(live&&data.market.asOf>=(styles.flatMap(s=>s.series.at(-1)?.date??[]).sort().at(-1)??''))styles=data.market.styles
      else if(safe.styles.length)styles=safe.styles
      levels=data.market?.kospi??[]
      kr=data.macro?.kr?.id==='KR_PUBLIC_REGIME_V1'&&data.macro.kr.series?.length?data.macro.kr.series:safe.kr
      status=live?'한국주식데이터 · '+(data.stale||data.market.stale?'갱신 지연':'공개 자료'):'신규 성과 대기'+(styles.length?' · 저장된 공개 자료':'')
      if(!styles.some(s=>s.series?.length>=5)&&period==='1W')period='1D'
    }catch{status='서버 응답 지연'+(styles.length?' · 저장된 공개 자료':'')}
    loading=false;draw()
  }
  load()
}

const legs={'MKT-RF':'시장 − RF',SMB:'소형 − 대형',HML:'가치 − 성장',RMW:'고수익성 − 저수익성',CMA:'저투자 − 고투자',MOM:'강세 − 약세'}
const sourceNote='KoreaFactors · 이 브라우저에 보존한 원본 기준입니다. 자동 수집 및 재배포 권한은 확인 중입니다.'
function phaseFactors(rows,kr,codes){
  const panel=section()
  panel.append(head('한국 국면별 다음 달 팩터 성과',fine('KR_PUBLIC_REGIME_V1')))
  if(!kr.length){
    panel.append(note('월간 국면이 확정된 표본이 없습니다. 한국의 네 지표가 충족된 이후 계산합니다.'))
    return panel
  }
  const result=byRegime(rows,kr,1)
  let key=kr.at(-1).regime
  function draw(){
    const s=result[key]
    const columns=['팩터','월평균','월 적중률','월 변동성','연율 샤프','N']
    const table=grid('한국 국면과 다음 달 팩터',columns,codes.map(c=>{
      const v=s[c],sharpe=conditionalSharpe(v)
      return [nameCell(factor[c],legs[c]),cell(v.mean,'%',11),cell(v.hit,'%',1,.5),pct(v.sd,'%',false),num(sharpe)?sharpe.toFixed(2):'—',v.n+(v.n<12?' *':'')]
    }))
    const subtitle='국면 관측월 다음 달 · '+kr.at(-1).month+' 판정까지 · * 12개월 미만은 해석에 유의하세요.'
    panel.replaceChildren(head('한국 국면별 다음 달 팩터 성과',group(Object.entries(phases),key,k=>{key=k;draw()},'한국 국면')),
      node('p',subtitle,'minor'),table,note('KR_PUBLIC_REGIME_V1 · 6개 공통 월 · 적중률은 양수 비율입니다. 조건부 샤프는 월 산술평균 ÷ 표본표준편차 × √12입니다. 발표 이력을 복원하지 않은 사후 분석으로 매매 가능 시점은 검증되지 않았습니다.'))
  }
  draw()
  return panel
}
export function localFactors(root){
  let period=3,rolling=3
  return function render(pair,w,select){
    const rows=pair?.[w]??[],{kr}=readPublic()
    const codes=w==='vw'?FACTORS:FACTORS.slice(1)
    const title=head(w==='vw'?'한국 6팩터':'한국 롱숏 5팩터',group(modes,w,select,'가중 방식'))
    title.classList.add('tools')
    root.replaceChildren(title)
    if(!rows.length){
      root.append(note('월별 공표 자료가 없습니다. 확보한 주기와 가중 방식만 분석합니다.'))
      return
    }
    const stats=Object.fromEntries(horizons.map(n=>[n,trailing(rows,n)]))
    const board=section(),rotation=section(),trend=section(),pairRow=split(),parts=node('div')
    const files=readResearch(['portfolio','quintile']).catch(()=>null)
    pairRow.append(trend,rotation)
    root.append(board,pairRow,phaseFactors(rows,kr,codes),parts)
    function rollingView(){
      const items=codes.map(k=>({label:factor[k],rows:rollingFactors(rows,k,rolling).slice(-36)}))
      trend.replaceChildren(head('롤링 수익률',group([1,3,12].map(n=>[n,n+'M']),rolling,v=>{rolling=v;rollingView()},'롤링 기간')),
        curves(items,'최근 36개 월별 관측치의 롤링 수익률'),note('각 관측월까지 선택 기간의 연속 월별 수익률을 복리로 연결했습니다.'))
    }
    rollingView()
    rotation.append(head('롱숏 로테이션',fine('1M × 3M')),scatter(FACTORS.slice(1).map(k=>({label:factor[k],x:stats[3][k],y:stats[1][k]}))),
      note('가로축은 3개월, 세로축은 1개월 복리 수익률입니다. 시장 초과는 제외했습니다.'))
    function draw(){
      const values=stats[period],order=ranks(values),top=order[0],bottom=order.at(-1)
      const label=period+'M',caption=rows.at(-1).date
      const tiles=cards([
        ['기준일',caption,'월별 · '+modes.find(([k])=>k===w)[1]],
        [label+' 롱숏 1위',factor[top]??'N/A',top?pct(values[top]):'표본 부족'],
        [label+' 롱숏 최하위',factor[bottom]??'N/A',bottom?pct(values[bottom]):'표본 부족'],
        ['플러스 팩터',order.length?order.filter(c=>values[c]>0).length+' / '+order.length:'—','시장 초과 제외']
      ])
      const keys=[...order,...FACTORS.slice(1).filter(k=>!order.includes(k))]
      if(w==='vw')keys.push('MKT-RF')
      const table=grid('한국 팩터 기간별 수익률',['팩터','순위','12M 추이',...horizons.map(n=>n+'M')],keys.map(c=>[
        nameCell(factor[c],legs[c]),order.includes(c)?1+order.filter(k=>values[k]>values[c]+1e-12).length:'—',
        spark(num(stats[12][c])?wealth(rows,c):[]),...horizons.map(n=>cell(stats[n][c],'%',3))
      ]),3+horizons.indexOf(period))
      board.replaceChildren(tiles,head('기간별 복리 수익률',group(horizons.map(n=>[n,n+'M']),period,v=>{period=v;draw()},'롱숏 순위 기간')),
        table,note(sourceNote+' 총수익률 기반 · 최근 월은 잠정치일 수 있습니다. 시장 초과는 시가총액가중에서만 표시하며 RF는 재차 차감하지 않습니다.'))
      files.then(v=>{if(parts.isConnected)drilldown(parts,v,pair,w,period)})
    }
    draw()
  }
}
export function publicSpread(root){
  let w='vw'
  const {styles}=publicSnapshot()
  const draw=()=>{
    const rows=sizeSpread(styles,w)
    const title=head('국내 규모 스프레드',group(modes,w,v=>{w=v;draw()},'공개 규모 포트폴리오 가중 방식'))
    title.classList.add('tools')
    const board=section()
    root.replaceChildren(title,board)
    if(!rows.length){
      const p=note('공개 시세의 소형주 매수·대형주 매도 성과는 시장 또는 스타일에서 최근 공개 자료를 확인한 뒤 여기에 표시됩니다. ')
      p.append(link('/styles.html','공개 스타일 보기 →'))
      board.append(p)
      return
    }
    const perf=spreadPerformance(rows)
    const top=cards([['공개 자료 기준일',stamp(rows.at(-1).date),'QuantPort 자체 산출'],
      ['소형주 매수',pct(perf[0].long),'1일 가격수익률'],['대형주 매도군',pct(perf[0].short),'1일 보유 수익률'],
      ['규모 롱숏',pct(perf[0].r),'1일 · 매수 − 매도군',tint(perf[0].r)]])
    const tbl=grid('공개 시세 기반 규모 스프레드',['포트폴리오',...terms],[['long','소형주'],['short','대형주'],['r','소형 − 대형']].map(([k,v])=>[v,...perf.map(p=>cell(p[k],'%',4))]))
    const footer=note('코스피·코스닥 시가총액 3분위 · 일별 양쪽 수익률 차이를 복리 연결 · 배당·비용 제외 · KoreaFactors의 SMB와 별개입니다. ')
    footer.append(link('https://aikstockdata.com/downloads/history','한국주식데이터(aikstockdata.com) ↗'),' · 원천 금융위원회 공공데이터포털 · 비영리 전용 · T+1')
    board.append(top,head('자체 산출 · 소형주 − 대형주',link('/styles.html','스타일 확인 →')),tbl,footer)
    const panel=section(),sample=rows.slice(-63)
    const items=[['long','소형주'],['short','대형주'],['r','규모 롱숏']].map(([k,label])=>({label,rows:accumulate(sample.map(r=>({date:r.date,r:r[k]})))}))
    if(sample.length>1){
      panel.append(head('누적 가격수익률',fine('최근 '+sample.length+'거래일')),curves(items,'소형·대형·규모 롱숏 비교'))
      root.append(panel)
    }
  }
  draw()
}
