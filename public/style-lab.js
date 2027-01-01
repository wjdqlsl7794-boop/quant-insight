import {koreaModel} from './kr-model.js'
import {initial} from './initial-edition.js'
import {node,group,head,grid,nameCell,pct,cell,cards,factor,tint,horizons,ranks,spark,wealth,link} from './research.js'
import {byRegime,trailing} from './quant-stats.js'
import {readResearch} from './rotation-store.js'
import {drilldown} from './leg-view.js'
import {FACTORS} from './factor-stats.js'
import {terms,stylePerformance,windowRows,conditionalStyle,readPublic,rememberPublic,phases,rollingFactors,spreadPerformance,conditionalSharpe,styleLabels,publicPairs,continuous,pairMetrics,rollingDaily,rollingRank,rollingSharpe,monthlyStyles,pairCorrelation,monthlyPair} from './style-math.js'
const num=Number.isFinite
const modes=[['vw','시가총액가중'],['ew','동일가중']]
const periodControl=(terms,k,fn,label)=>group(terms.map(t=>[t,t]),k,fn,label)
const note=text=>node('p',text,'fine pad')
const fine=text=>node('span',text,'fine')
const section=()=>node('section','','panel')
const split=()=>node('div','','labSplit')
const palette=['var(--chart-ink)','var(--phase-recovery)','var(--phase-slowdown)','var(--phase-contraction)','#9764c5','var(--quiet)',
  '#ed8ab9','#40bad4','#8fa0fb','#d98f3e','#3aa987','#e87956','#a29dd1']
const signed=v=>num(v)?v>0?'▲ '+v:v<0?'▼ '+-v:'유지':'첫 순위'
const delayed=s=>s&&Date.now()+32400000-Date.parse(s)>2*86400000
const detail={large:'시총 상위',mid:'시총 중위',small:'시총 하위',market:'비교 기준',momentum:'20일 수익률 상위',lowVol:'20일 변동성 하위',
  weak:'20일 수익률 하위',highVol:'20일 변동성 상위',lowBeta:'20일 베타 하위',highBeta:'20일 베타 상위',
  liquid:'20일 회전율 상위',illiquid:'20일 회전율 하위',longTrend:'12개월 중 최근 1개월 제외'}
const color=(s,i)=>palette[Object.keys(styleLabels).indexOf(s.id)]??palette[i%palette.length]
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
function curves(items,label,format='%'){
  const axis=v=>format==='ratio'?v.toFixed(1):format==='rank'?String(Math.round(v)):tick(v,format)
  const valueLabel=v=>format==='ratio'?v.toFixed(2):format==='rank'?v+'위':pct(v,format)
  const {box,svg,key,add}=chartBox(label)
  const values=items.flatMap(s=>s.rows.map(r=>r.r)).filter(num)
  if(!values.length||items[0].rows.length<2)return note('연속된 관측일이 부족합니다.')
  const lo=format==='rank'?1:Math.min(0,...values),hi=format==='rank'?Math.max(2,...values):Math.max(0,...values)||(!lo ? .01 : 0)
  const dates=items[0].rows.map(r=>r.date),n=dates.length
  const x=i=>63+382*i/(n-1),y=v=>15+177*(format==='rank'?v-lo:hi-v)/(hi-lo)
  const ticks=format==='rank'?Math.min(hi-1,4):4
  for(let i=0;i<=ticks;i++){
    const v=format==='rank'?Math.round(lo+i*(hi-lo)/ticks):lo+i*(hi-lo)/ticks
    add('line',{x1:63,x2:445,y1:y(v),y2:y(v),stroke:'var(--line)'})
    add('text',{x:57,y:y(v)+4,'text-anchor':'end'},axis(v))
  }
  if(format!=='rank')add('line',{x1:63,x2:445,y1:y(0),y2:y(0),stroke:'var(--quiet)','stroke-dasharray':'3 3'})
  for(const i of [...new Set([0,Math.floor(n/2),n-1])])add('text',{x:x(i),y:216,'text-anchor':!i?'start':i===n-1?'end':'middle'},dates[i])
  const points=items.map((s,i)=>{
    const c=color(s,i)
    let path='',gap=true
    s.rows.forEach(({r},j)=>{
      if(!num(r)){gap=true;return}
      path+=(gap?'M':'L')+x(j).toFixed(2)+' '+y(r).toFixed(2)
      gap=false
    })
    const line=add('path',{stroke:c,'stroke-width':2.3,d:path,fill:'none'})
    const dot=add('circle',{r:4,fill:c,stroke:'var(--card)'})
    const legend=key(c,'')
    legend.tabIndex=0
    legend.setAttribute('role','button')
    legend.setAttribute('aria-pressed','true')
    legend.onclick=()=>{
      const on=legend.getAttribute('aria-pressed')==='true'
      if(on&&points.filter(p=>p.legend.getAttribute('aria-pressed')==='true').length===1)return
      legend.setAttribute('aria-pressed',String(!on))
      line.style.display=dot.style.display=on?'none':''
    }
    legend.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();legend.click()}}
    return {s,dot,legend}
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
      legend.textContent=s.label+' '+(num(value)?valueLabel(value):'산출 전')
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
  const download=node('button','SVG 저장','labExport')
  download.setAttribute('aria-label',label+' 차트 저장')
  download.onclick=()=>{
    const clone=svg.cloneNode(true)
    const theme=getComputedStyle(document.documentElement)
    const fill=name=>theme.getPropertyValue(name).trim()
    clone.setAttribute('viewBox','0 -24 460 '+(277+points.length*17))
    clone.setAttribute('width','920')
    clone.setAttribute('fill',fill('--muted'))
    clone.setAttribute('font-size','12')
    clone.setAttribute('font-family','sans-serif')
    clone.style.backgroundColor=fill('--card')
    const addLabel=(text,y,color)=>{
      const t=document.createElementNS(svg.namespaceURI,'text')
      t.setAttribute('x','15');t.setAttribute('y',y);t.setAttribute('fill',color)
      t.textContent=text;clone.append(t)
    }
    addLabel('QuantPort · '+label,-7,fill('--ink'))
    points.forEach(({legend,s},i)=>{
      if(legend.getAttribute('aria-pressed')==='true')addLabel(legend.textContent,240+i*17,color(s,i))
    })
    const xml=new XMLSerializer().serializeToString(clone).replace(/var\((--[a-z-]+)\)/g,(_,name)=>fill(name))
    const a=node('a')
    a.href=URL.createObjectURL(new Blob([xml],{type:'image/svg+xml'}))
    a.download='QuantPort-'+label+'-'+dates.at(-1)+'.svg'
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),5000)
  }
  box.append(download)
  return box
}
function scatter(items,unit='%',long='3M',short='1M'){
  const {box,add,key}=chartBox('가로축 '+long+', 세로축 '+short+' 수익률')
  const points=items.filter(p=>num(p.x)&&num(p.y))
  if(!points.length)return note('두 기간이 모두 확보된 시점에 표시합니다.')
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
    add('text',{x,y:y+3.5,fill:'#fff','font-size':10,'text-anchor':'middle','pointer-events':'none',style:'fill:white'},i+1)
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
const finiteTerms=items=>terms.filter(t=>items.some(s=>s.id!=='market'&&num(s.values[t])))
const populated=s=>s.series.some(r=>num(r.vw)||num(r.ew))
const monthTag=date=>date.slice(2,7).replace('-','.')
function phaseTable(panel,items,kr,stat,select){
  const results=items.map(s=>({...s,bucket:conditionalStyle(s.rows,kr,0)}))
  const keys=Object.keys(phases).filter(k=>results.some(s=>s.bucket[k].n))
  if(!keys.length){
    const explanation=note(kr.length?'현재 스타일 표본은 온전한 한 달의 시작과 종료를 모두 확인할 수 없습니다. 다음 달 첫 거래일 확보 후 국면별 분석에 포함합니다. ':'공개 한국 국면 판정 대기 중입니다. ')
    explanation.append(link('/regime.html','국면 확인 →'))
    panel.append(head('국면별 동월 성과',fine('완결 월 기준')),explanation)
    return
  }
  panel.replaceChildren(head('한국 국면별 동월 성과',group([['mean','월평균'],['hit','적중률']],stat,select,'국면 통계')))
  panel.append(grid('국면별 한국 스타일 성과',['스타일',...keys.map(k=>phases[k])],results.filter(s=>keys.some(k=>s.bucket[k].n)).map(s=>{
    return [s.label,...keys.map(k=>{
      const r=s.bucket[k]
      if(!r.n)return fineCell('공통월 없음')
      const td=cell(r[stat],'%',stat==='mean'?10:1.3,stat==='mean'?0:.5)
      td.append(node('small',r.n+'개월'+(r.n<12?' *':'')))
      return td
    })]
  })),note('한국 월간 국면의 동월 절대 가격수익률 · 적중률은 양수인 달의 비율 · * 12개월 미만 · 발표 당시 자료를 복원하지 않은 사후 분석입니다.'))
}
const fineCell=text=>node('td',text,'labMuted')
function publicSnapshot(){
  const cache=readPublic()
  const through=items=>items.map(s=>s.series.at(-1)?.date??'').sort().at(-1)??''
  const bundled=(initial?.market?.styles??[]).filter(populated)
  const current=through(cache.styles)>through(bundled)||through(cache.styles)===through(bundled)&&cache.styles.length>=bundled.length
  const model=koreaModel(initial?.macro)
  const saved=cache.modelId==='KR_PUBLIC_REGIME_V2'?cache.kr:[]
  const base=model?.series.filter(r=>r.regime)??[]
  const kr=(saved.at(-1)?.month??'')>=(base.at(-1)?.month??'')&&saved.length?saved:base
  return {styles:current?cache.styles:bundled,kr}
}
function quilt(series,label,mode='rank'){
  const dates=[...new Set(series.flatMap(s=>s.rows.map(r=>r.date)))].sort().slice(-8)
  const maps=series.map(s=>new Map(s.rows.map(r=>[r.date,r.r])))
  const common=dates.filter(d=>maps.every(m=>num(m.get(d))))
  if(!common.length||series.length<2)return null
  const ranking=common.map(date=>series.map((s,i)=>({id:s.id,label:s.label,r:maps[i].get(date)})).sort((a,b)=>b.r-a.r))
  const months=common.map(d=>d.length===7?monthTag(d):d.slice(5).replace('-','.'))
  const panel=section()
  const matrix=grid(label,[mode==='rank'?'순위':'분류',...months],series.map((s,i)=>[
    mode==='rank'?i+1:s.label,...ranking.map(list=>{
      const item=mode==='rank'?list[i]:list.find(v=>v.id===s.id)
      const td=cell(item.r,'%',5)
      if(mode==='rank'){
        td.prepend(node('b',item.label))
        td.style.setProperty('--quilt',color(item,series.findIndex(t=>t.id===item.id)))
      }
      return td
    })
  ]))
  matrix.classList.add('labQuilt')
  panel.append(head(label,fine('공통 관측일 · 절대')),matrix)
  return panel
}
function styleChart(items,levels,relative){
  const panel=section()
  const modes=[['total','누적'],['rank','순위'],['week','1W'],['month','1M'],['quarter','3M']]
  const eligible=items.filter(s=>s.id!=='market'&&continuous(s.rows).length>=2)
  const span=Math.max(0,...eligible.map(s=>continuous(s.rows).length))
  const controls=modes.filter(([m])=>span>=({total:2,rank:2,week:6,month:22,quarter:64}[m]))
  const index=new Map(levels.map(p=>[p.date,p.value]))
  let mode='total'
  function draw(){
    const length={total:1,rank:1,week:5,month:21,quarter:63}[mode]
    const candidates=eligible.filter(s=>continuous(s.rows).length>length)
    const common=Math.min(...candidates.map(s=>continuous(s.rows).length),126)
    const sample=candidates.map(s=>({...s,rows:s.rows.slice(-common)}))
    const series=mode==='rank'?rollingRank(sample,1):sample.map(s=>{
      const path=mode==='total'?accumulate(s.rows):rollingDaily(s.rows,length)
      if(relative)for(const [i,p] of path.entries()){
        const start=index.get(s.rows[mode==='total'?0:i].baseDate),end=index.get(p.date)
        p.r=num(p.r)&&start>0&&end>0?p.r-(end/start-1):null
      }
      return {...s,rows:path}
    })
    const label=mode==='rank'?'일별 순위':(mode==='total'?'누적 ':'롤링 ')+(relative?'초과수익':'가격수익')
    panel.replaceChildren(head(label,group(controls,mode,t=>{mode=t;draw()},'스타일 추이 기준')),
      curves(series,label,mode==='rank'?'rank':relative?'%p':'%'),
      note(sample.length?'최근 '+common+'거래일 공통 표본 · 범례를 눌러 비교 대상을 조정하세요.':'연속 가격 자료가 필요합니다.'))
  }
  draw()
  return panel
}
export function mountStyles(root){
  let w='vw',period='1W',relative=false,stat='mean'
  let {styles,kr}=publicSnapshot(),levels=initial?.market?.kospi??[],status='저장된 공개 자료 · 서버 확인 중',loading=true
  const draw=()=>{
    const absolute=stylePerformance(styles,w,period)
    const excess=levels.length?stylePerformance(styles,w,period,levels,true):[]
    const canCompare=finiteTerms(excess).length>0
    if(!canCompare)relative=false
    const available=finiteTerms(relative?excess:absolute)
    if(!available.includes(period))period=available.includes('1W')?'1W':available[0]??'1D'
    const items=stylePerformance(styles,w,period,levels,relative)
    const asOf=items[0]?.rows.at(-1)?.date
    const leader=items.find(s=>s.rank===1),ranked=items.filter(s=>num(s.rank))
    const title=head('국내 스타일 성과 · V4 단기 연구',group(modes,w,v=>{w=v;draw()},'가중 방식'))
    title.classList.add('tools')
    const banner=section(),retry=node('button',loading?'조회 중':'새로고침')
    retry.disabled=loading;retry.onclick=load
    const msg=node('p',status,'labStatus fine');msg.append(retry)
    root.replaceChildren(title,banner)
    if(!leader){
      banner.append(msg,note('직전 거래일 시가총액과 당일 수익률을 모두 확인한 뒤 표시합니다.'))
      return
    }
    const unit=relative?'%p':'%',loser=ranked.at(-1),range=leader.values[period]-loser.values[period]
    const tiles=cards([
      ['종가 기준일',asOf,ranked.length+'개 스타일 · '+(relative?'코스피 대비':'절대수익')],
      [period+' 1위',leader.label,pct(leader.values[period],unit)],
      [period+' 최하위',loser.label,pct(loser.values[period],unit)],
      ['상하위 격차',pct(range,'%p',false),period+' · 누적 수익률 차이']
    ])
    const controls=canCompare?[group([[false,'절대수익'],[true,'코스피 대비']],relative,v=>{relative=v;draw()},'스타일 수익률 기준')]:[]
    const selected=items.filter(s=>num(s.values[period]))
    const columns=[period,...available.filter(t=>t!==period&&selected.every(s=>num(s.values[t])))]
    const width=Math.min(20,...selected.map(s=>continuous(s.rows).length))
    const trace=width>1
    const tbl=grid('국내 스타일 성과',['스타일',period+' 순위',...columns,...(trace?[width+'일 추이']:[]),'종목 수'],selected.map(s=>{
      const rank=num(s.rank)?node('td',s.rank+'위'):fineCell('비교 기준')
      if(num(s.rank))rank.append(node('small',signed(s.shift),tint(s.shift)))
      const count=s.rows.at(-1).n
      const trail=accumulate(s.rows.slice(-width)).map(r=>r.r)
      return [nameCell(s.label,detail[s.id]),rank,...columns.map(t=>cell(s.values[t],unit,4)),
        ...(trace?[spark([0,...trail])]:[]),count?count.toLocaleString('ko-KR'):'집계 전']
    }),2)
    const omitted=items.filter(s=>!num(s.values[period]))
    const overview=head('기간별 성과',...controls,periodControl(available,period,t=>{period=t;draw()},'순위 기간'))
    banner.append(tiles,overview,tbl,
      note((relative?'초과수익은 코스피와 기준일이 일치하는 누적 수익률의 차이입니다. 추이는 절대수익입니다. ':'')+
        '선택한 기간에 연속 관측된 스타일만 비교합니다. '+(omitted.length?omitted.length+'개는 표본 부족으로 제외했습니다. ':'')+
        (available.some(t=>!columns.includes(t))?'다른 기간을 선택하면 해당 기간을 채운 스타일만 표시합니다. ':'')+
        (canCompare?'':'코스피 지수의 시작·종료일이 확보되면 초과수익도 표시합니다.')),msg)
    const pair=split(),matrix=section()
    const [long,short]=selected.some(s=>s.id!=='market'&&num(s.values['3M'])&&num(s.values['1M']))?['3M','1M']:['1W','1D']
    matrix.append(head('스타일 로테이션',fine(short+' × '+long+(relative?' · 코스피 대비':' · 절대'))),
      scatter(selected.filter(s=>s.id!=='market').map(s=>({id:s.id,label:s.label,x:s.values[long],y:s.values[short]})),unit,long,short))
    matrix.append(note(long==='1W'?'3개월 공통 자료가 쌓이기 전까지 가로축은 1주, 세로축은 1일 성과입니다.':'가로축 3개월 · 세로축 1개월 성과'))
    const phasesView=section()
    phaseTable(phasesView,items,kr,stat,v=>{stat=v;draw()})
    pair.append(styleChart(selected,levels,relative),matrix)
    const list=items.filter(s=>s.id!=='market'&&num(s.rows.at(-1)?.r))
    const month=list.map(s=>({...s,rows:monthlyStyles(s.rows).map(r=>({...r,date:r.date.slice(0,7)}))})).filter(s=>s.rows.length)
    const dailyQuilt=quilt(list,'일별 스타일 순위')
    const monthly=quilt(month,'월별 스타일 수익률','heat')
    const method=node('details','','panel guide')
    method.append(node('summary','산출 기준 및 표본 제한'))
    const foot=note('코스피·코스닥 전일 시가총액 3분위 · 직전 20일 수익률, 변동성, 동일가중 시장 대비 베타, 평균 거래대금 회전율 상·하위 20% · 매일 재구성. 1주 5일, 1·3·6·12개월 21·63·126·252일 기준입니다. 신규 종목은 요건 충족 후 포함하며 상장폐지 등 수익률 누락 시 종목 수와 시가총액 모두 99% 이상 관측된 집단만 재가중합니다. 거래량이 0인 날도 공표 등락률이 있으면 사용합니다. 배당·비용 제외, 기업행동 별도 보정 없음. 장기 모멘텀은 연속 252일, 재무 스타일은 공시 당시 자료가 필요합니다. ')
    foot.append(link('https://aikstockdata.com/downloads/history','한국주식데이터(aikstockdata.com) ↗'),' · 원천 금융위원회 공공데이터포털 · 비영리 전용 · T+1')
    method.append(foot)
    const source=note('공개 시세 · T+1 · ')
    source.append(link('https://aikstockdata.com/downloads/history','한국주식데이터(aikstockdata.com) ↗'),' · 원천 금융위원회 공공데이터포털 · 비영리 전용')
    root.append(pair,...[dailyQuilt,monthly].filter(Boolean),phasesView,method,source)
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
      const through=styles.flatMap(s=>s.series.at(-1)?.date??[]).sort().at(-1)??''
      if(live&&(data.market.asOf>through||data.market.asOf===through&&data.market.styles.filter(populated).length>=styles.filter(populated).length))styles=data.market.styles
      else if(safe.styles.length)styles=safe.styles
      levels=data.market?.kospi??[]
      kr=koreaModel(data.macro)?.series?.filter(r=>r.regime)??safe.kr
      status=live?'한국주식데이터 · '+(data.stale||data.market.stale?'갱신 지연':'공개 자료'):'신규 성과 대기'+(styles.length?' · 저장된 공개 자료':'')
    }catch{status='서버 응답 지연'+(styles.length?' · 저장된 공개 자료':'')}
    loading=false;draw()
  }
  load()
}

const legs={'MKT-RF':'시장 − RF',SMB:'소형 − 대형',HML:'가치 − 성장',RMW:'고수익성 − 저수익성',CMA:'저투자 − 고투자',MOM:'강세 − 약세'}
const sourceNote='KoreaFactors · 브라우저에 보존한 원본 · 자동 수집 및 재배포 권한 확인 중.'
function phaseFactors(rows,kr,codes){
  const panel=section()
  const result=byRegime(rows,kr,0)
  const options=Object.entries(phases).filter(([k])=>result[k][codes[0]].n)
  if(!options.length){
    panel.append(head('한국 국면별 동월 팩터 성과'),note('한국 국면 판정과 월별 팩터의 공통월이 확보되면 표시합니다.'))
    return panel
  }
  let key=options.find(([k])=>k===kr.at(-1)?.regime)?.[0]??options[0][0]
  function draw(){
    const s=result[key],n=s[codes[0]].n
    const columns=['팩터','월평균','월 적중률',...(n>1?['월 변동성','연율 샤프']:[])]
    const table=grid('한국 국면과 동월 팩터',columns,codes.map(c=>{
      const v=s[c],sharpe=conditionalSharpe(v)
      return [nameCell(factor[c],legs[c]),cell(v.mean,'%',11),cell(v.hit,'%',1,.5),
        ...(n>1?[pct(v.sd,'%',false),num(sharpe)?sharpe.toFixed(2):'변동 없음']:[])]
    }))
    panel.replaceChildren(head('한국 국면별 동월 팩터 성과',group(options,key,k=>{key=k;draw()},'한국 국면')),
      node('p',kr.at(-1).month+' 판정까지 · 공통 '+n+'개월'+(n<12?' · 소표본':'')+' · KR_PUBLIC_REGIME_V2','minor'),table,
      note('적중률은 양수 비율이며 조건부 샤프는 월 산술평균 ÷ 표본표준편차 × √12입니다. 실제 공표일을 복원하지 않은 사후 분석입니다.'))
  }
  draw()
  return panel
}
function comparePublished(rows){
  const defs=[['MOM','HML'],['MOM','SMB'],['RMW','CMA']]
  const box=node('details','','panel guide')
  box.append(node('summary','팩터 간 상대성과 · 모멘텀과 가치 등'))
  const body=node('div')
  box.append(body)
  let pair=0,window=12
  function draw(){
    const [a,b]=defs[pair],history=monthlyPair(rows,a,b)
    if(history.length<2){body.replaceChildren(note('연속된 월별 자료를 두 달 이상 확인한 뒤 계산합니다.'));return}
    const periods=horizons.filter(n=>n>1&&n<=history.length)
    if(!periods.includes(window))window=periods.at(-1)??history.length
    const scope=history.slice(-window),stats=pairMetrics(scope)
    const options=group(defs.map(([a,b],i)=>[i,a+' − '+b]),pair,id=>{pair=id;draw()},'팩터 페어')
    const period=group(periods.map(n=>[n,n+'M']),window,n=>{window=n;draw()},'페어 기간')
    const chart=[['long',factor[a]],['short',factor[b]],['r','차이 복리']].map(([key,label])=>({label,rows:accumulate(scope.map(r=>({date:r.date,r:r[key]})))}))
    body.replaceChildren(head('공표 팩터 페어',options,period),
      curves(chart,'팩터 간 상대성과'),note(window+'개월 누적 '+pct(stats.net)+' · 최대낙폭 '+pct(stats.mdd)+' · 월간 적중률 '+pct(stats.hit,'%',false)+
        ' · 두 롱숏 팩터의 월별 차이를 복리로 연결했습니다. 팩터를 구성한 개별 매수·매도 종목 수익률과 구분합니다.'))
  }
  draw()
  return box
}
export function localFactors(root){
  let period=3,rolling=3,kind='net'
  return function render(pair,w,select){
    const rows=pair?.[w]??[],{kr}=publicSnapshot()
    const codes=w==='vw'?FACTORS:FACTORS.slice(1)
    const title=head(w==='vw'?'한국 6팩터':'한국 롱숏 5팩터',group(modes.filter(([k])=>pair?.[k]?.length||k===w),w,select,'가중 방식'))
    title.classList.add('tools')
    root.replaceChildren(title)
    if(!rows.length)return
    const stats=Object.fromEntries(horizons.map(n=>[n,trailing(rows,n)]))
    const periods=horizons.filter(n=>codes.every(c=>num(stats[n][c])))
    if(!periods.length){root.append(note('월별 팩터의 공통 관측치가 부족합니다.'));return}
    if(!periods.includes(period))period=periods[0]
    const board=section(),rotation=section(),trend=section(),pairRow=split(),parts=node('div')
    const files=readResearch(['portfolio','quintile']).catch(()=>null)
    if(periods.includes(3)){
      pairRow.append(trend,rotation)
      rotation.append(head('롱숏 로테이션',fine('1M × 3M')),scatter(FACTORS.slice(1).map(k=>({label:factor[k],x:stats[3][k],y:stats[1][k]}))),
        note('가로축은 3개월, 세로축은 1개월 복리 수익률입니다. 시장 초과는 제외했습니다.'))
    }else pairRow.append(trend)
    const monthly=FACTORS.slice(1).map(c=>({id:c,label:factor[c],rows:rows.map(r=>({date:r.date.slice(0,7),r:r[c]}))}))
    root.append(board,pairRow,...[quilt(monthly,'월별 롱숏 순위')].filter(Boolean),phaseFactors(rows,kr,codes),comparePublished(rows),parts)
    function rollingView(){
      const eligible=periods.filter(n=>rows.length>n)
      const types=eligible.some(n=>n>1)?[['net','수익률'],['sharpe','샤프']]:[['net','수익률']]
      if(types.length===1)kind='net'
      const valid=eligible.filter(n=>kind==='net'||n>1)
      if(!valid.length){trend.hidden=true;return}
      if(!valid.includes(rolling))rolling=valid.at(-1)
      const items=codes.map(k=>({label:factor[k],rows:(kind==='net'?rollingFactors(rows,k,rolling).slice(rolling-1):rollingSharpe(rows,k,rolling)).slice(-36)}))
      trend.replaceChildren(head('롤링 성과',group(types,kind,v=>{kind=v;rollingView()},'롤링 지표'),group(valid.map(n=>[n,n+'M']),rolling,v=>{rolling=v;rollingView()},'롤링 기간')),
        curves(items,'최근 월별 관측치의 롤링 성과',kind==='net'?'%':'ratio'),
        note(kind==='net'?'월별 수익률을 복리로 연결했습니다.':'연율 복리 수익률 ÷ 연율 표본 변동성 · 무위험 이자율을 재차 빼지 않습니다.'))
    }
    rollingView()
    function draw(){
      const values=stats[period],order=ranks(values),top=order[0],bottom=order.at(-1)
      const label=period+'M',caption=rows.at(-1).date
      const tiles=cards([
        ['기준일',caption,'월별 · '+modes.find(([k])=>k===w)[1]],
        [label+' 롱숏 1위',factor[top],pct(values[top])],
        [label+' 롱숏 최하위',factor[bottom],pct(values[bottom])],
        ['플러스 팩터',order.filter(c=>values[c]>0).length+' / '+order.length,'시장 초과 제외']
      ])
      const keys=[...order]
      if(w==='vw')keys.push('MKT-RF')
      const trace=periods.includes(12)
      const table=grid('한국 팩터 기간별 수익률',['팩터','순위',...(trace?['12M 추이']:[]),...periods.map(n=>n+'M')],keys.map(c=>[
        nameCell(factor[c],legs[c]),order.includes(c)?1+order.filter(k=>values[k]>values[c]+1e-12).length:fineCell('비교 기준'),
        ...(trace?[spark(wealth(rows,c))]:[]),...periods.map(n=>cell(stats[n][c],'%',3))
      ]),2+Number(trace)+periods.indexOf(period))
      board.replaceChildren(tiles,head('기간별 복리 수익률',group(periods.map(n=>[n,n+'M']),period,v=>{period=v;draw()},'롱숏 순위 기간')),
        table,note(sourceNote+' 최근 월은 잠정치일 수 있습니다. 시장 초과는 시가총액가중에서만 표시하며 RF는 재차 차감하지 않습니다.'))
      files.then(v=>{if(parts.isConnected)drilldown(parts,v,pair,w,period)})
    }
    draw()
  }
}
export function publicSpread(root){
  let w='vw',selected='규모',period='1W',view='net'
  const {styles}=publicSnapshot()
  const draw=()=>{
    const pairs=publicPairs(styles,w).filter(p=>p.label!=='단기 반전')
    const title=head('한국 주식 롱숏 · V4 단기 연구',group(modes,w,v=>{w=v;draw()},'공개 롱숏 포트폴리오 가중 방식'))
    title.classList.add('tools')
    const board=section()
    root.replaceChildren(title,board)
    if(!pairs.length){
      const p=note('직전 거래일 시가총액과 두 집단의 수익률을 확인하면 롱숏 성과를 계산합니다. ')
      p.append(link('/styles.html','공개 스타일 갱신 →'))
      board.append(p)
      return
    }
    const active=pairs.find(p=>p.label===selected)??pairs[0]
    selected=active.label
    const rows=active.rows,perf=spreadPerformance(rows).filter(p=>num(p.r))
    const eligible=perf.map(p=>p.term)
    if(!eligible.includes(period))period=eligible.includes('1W')?'1W':'1D'
    const current=perf.find(p=>p.term===period)
    const long=styleLabels[active.long],short=styleLabels[active.short]
    const sample=windowRows(rows,period),metrics=pairMetrics(sample)
    const pairSelect=group(pairs.map(p=>[p.label,p.label]),selected,v=>{selected=v;draw()},'롱숏 페어')
    pairSelect.classList.add('labPairs')
    const top=cards([['종가 기준일',rows.at(-1).date,(delayed(rows.at(-1).date)?'갱신 지연':'QuantPort')+' · '+rows.length+'거래일'],
      [long+' 매수',pct(current.long),period+' 보유 수익률',tint(current.long)],
      [short+' 매도군',pct(current.short),period+' 보유 수익률',tint(current.short)],
      [selected+' 롱숏',pct(current.r),period+' · 일별 차이 복리',tint(current.r)]])
    const ordered=[current,...perf.filter(p=>p!==current)]
    const tbl=grid('공개 시세 기반 롱숏',['포트폴리오',...ordered.map(p=>p.term)],[['long',long],['short',short],['r',long+' − '+short]].map(([k,v])=>[v,...ordered.map(p=>cell(p[k],'%',4))]),1)
    const footer=note('매도군은 해당 종목을 보유한 수익률입니다. 롱숏은 매일 매수군에서 매도군의 수익률을 차감해 복리로 연결합니다. 배당·비용 제외. KoreaFactors 공식 팩터와 구성 방식이 다릅니다. ')
    footer.append(link('/styles.html','스타일 및 기준일 갱신 →'))
    board.append(pairSelect,top,head('매수·매도 분해',periodControl(eligible,period,t=>{period=t;draw()},'롱숏 분석 기간')),tbl,
      node('p',period+' · '+metrics.n+'거래일  /  롱숏 최대낙폭 '+pct(metrics.mdd)+'  ·  일간 적중률 '+pct(metrics.hit,'%',false),'labPairMetrics'),footer)
    const pair=split(),panel=section(),risk=section()
    const options=[['net','누적'],['dd','낙폭'],...(rows.length>5?[['week','1W']]:[]),...(rows.length>21?[['month','1M']]:[])]
    if(!options.some(([key])=>key===view))view='net'
    const path=view==='net'||view==='dd'?rows.slice(-126):rows
    const items=[['long',long],['short',short],['r',selected+' 롱숏']].map(([k,label])=>{
      const series=path.map(r=>({...r,r:r[k]}))
      return {label,rows:view==='dd'?pairMetrics(series).dd:view==='net'?accumulate(series):rollingDaily(series,view==='week'?5:21).slice(-126)}
    })
    if(path.length>1){
      panel.append(head('기간별 추이',group(options,view,v=>{view=v;draw()},'롱숏 추이')),curves(items,'매수·매도군 및 롱숏 비교'),
        note(items[0].rows.length+'거래일 · '+(view==='dd'?'관측 시작 직전 자산 1 기준 낙폭':view==='net'?'기간 내 누적 가격수익률':'각 거래일까지 롤링 복리 수익률')))
      pair.append(panel)
    }
    const common=Math.min(21,...pairs.map(p=>p.rows.length))
    const list=pairs.map(p=>({...p,stats:pairMetrics(p.rows.slice(-common))})).sort((a,b)=>b.stats.net-a.stats.net)
    risk.append(head('페어별 성과',fine('공통 '+common+'거래일')),grid('같은 기간 롱숏 비교',['페어 · 매수 / 매도','누적','최대낙폭','적중률'],list.map(p=>[
      nameCell(p.label,styleLabels[p.long]+' / '+styleLabels[p.short]),cell(p.stats.net,'%',4),cell(p.stats.mdd),cell(p.stats.hit,'%',.8,.5)
    ])),note('직전 20일 특성 상하위 20% · 규모는 시총 3분위 · 동일한 구간의 일별 롱숏 비교'))
    pair.append(risk)
    const credit=note('공개 시세 기반 · T+1 · ')
    credit.append(link('https://aikstockdata.com/downloads/history','한국주식데이터(aikstockdata.com) ↗'),' · 원천 금융위원회 공공데이터포털 · 비영리 이용')
    const q=quilt(pairs.map((p,i)=>({...p,id:'p'+i})),'일별 롱숏 순위')
    const corr=pairCorrelation(pairs)
    const matrix=section()
    if(corr){
      const chart=grid('일별 롱숏 상관관계',['페어',...corr.labels],corr.labels.map((label,i)=>[label,...corr.values[i].map(r=>{
        const td=node('td',(Math.abs(r)<.005?0:r).toFixed(2))
        td.style.backgroundColor='color-mix(in srgb,var('+(r>0?'--up':'--down')+') '+Math.round(28*Math.abs(r))+'%,var(--card))'
        return td
      })]))
      matrix.append(head('롱숏 상관관계',fine('공통 '+corr.n+'거래일'+(corr.n<21?' · 소표본':''))),chart,
        note('일별 롱숏 수익률의 피어슨 상관계수입니다. 단기 반전은 단기 모멘텀의 매수군과 매도군을 서로 바꾼 페어입니다.'))
    }
    root.append(pair,...[q,corr?matrix:null].filter(Boolean),credit)
  }
  draw()
}
