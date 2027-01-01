// Only public models enter this dashboard. Existing user-owned monthly
// factor data, if present, are joined locally and never sent to a server.
import {node,group,head,grid,cell,link,nameCell,factor} from './research.js'
import {phases,styleRows,monthlyStyles,conditionalSharpe} from './style-math.js'
import {readWeights,byRegime} from './quant-stats.js'
import {FACTORS} from './factor-stats.js'
import {koreaModel,KR_MODEL_ID,episodes,compareRegimes,conditionalReturns} from './kr-model.js'
import {validateIndexMonths} from './index-strategies.js'

const definitions={kr:[KR_MODEL_ID,'한국','한국 월간 국면'],us:['US_PUBLIC_KALMAN_V1','미국','미국 칼만 국면']}
const finite=Number.isFinite
const numeric=(x,n=3)=>finite(x)?(x>0?'+':'')+x.toFixed(n):'판정 전'
const stamp=x=>x&&finite(Date.parse(x))?new Date(Date.parse(x)+32400000).toISOString().slice(0,16).replace('T',' ')+' KST':'확인 불가'
const month=m=>Number(m.slice(0,4))*12+Number(m.slice(5,7))
const color=p=>({Recovery:'var(--phase-recovery)',Expansion:'var(--phase-expansion)',Slowdown:'var(--phase-slowdown)',Contraction:'var(--phase-contraction)'})[p]??'var(--quiet)'
const panel=()=>node('section','','panel')
const note=s=>node('p',s,'pad fine')
const small=s=>node('span',s,'fine')
const columns=()=>node('div','','mdColumns')
const phase=p=>phases[p]??'경계 · 미판정'
const phaseKeys=Object.keys(phases)
const values=series=>Array.isArray(series)?series.filter(r=>/^\d{4}-(?:0[1-9]|1[012])$/.test(r?.month)&&finite(r.level)&&finite(r.raw)):[]
const state=new WeakMap()
function canvas(width,height,label){
  const ns='http://www.w3.org/2000/svg'
  const svg=document.createElementNS(ns,'svg')
  svg.setAttribute('role','img')
  svg.setAttribute('viewBox','0 0 '+width+' '+height)
  svg.setAttribute('aria-label',label)
  const paint=(type,attrs,text='')=>{
    const shape=document.createElementNS(ns,type)
    for(const [k,v] of Object.entries(attrs))shape.setAttribute(k,v)
    shape.textContent=text;svg.append(shape)
    return shape
  }
  const line=(x1,y1,x2,y2,stroke='var(--line)',extra={})=>paint('line',{x1,x2,y1,y2,stroke,...extra})
  const print=(x,y,text,anchor='middle',attrs={})=>paint('text',{x,y,'text-anchor':anchor,...attrs},text)
  return {svg,paint,line,print}
}

function quadrant(box,history,selected,select){
  const last=history[selected],end=month(last.month)
  const rows=history.slice(0,selected+1).filter(r=>end-month(r.month)<12&&finite(r.delta))
  box.replaceChildren(head('국면 이동 경로',small('최근 12개월')))
  if(!rows.length){box.append(note('연속된 전월 지수가 있어야 전월차를 계산합니다.'));return}
  const {svg,paint,line,print}=canvas(390,270,'국면 지수와 전월차 · 최근 12개월')
  const xMax=Math.max(.05,...rows.map(r=>Math.abs(r.level)))*1.25
  const yMax=Math.max(.01,...rows.map(r=>Math.abs(r.delta)))*1.36
  const x=v=>203+161*v/xMax,y=v=>127-107*v/yMax
  for(const [p,sx,sy] of [['Recovery',-1,1],['Expansion',1,1],['Slowdown',1,-1],['Contraction',-1,-1]]){
    paint('rect',{x:sx<0?42:203,y:sy>0?20:127,width:161,height:107,fill:color(p),opacity:.095})
    print(sx<0?52:354,sy>0?39:224,phases[p],sx<0?'start':'end',{fill:'var(--text)','font-weight':700})
  }
  line(42,127,364,127,'var(--quiet)')
  line(203,20,203,234,'var(--quiet)')
  print(42,14,'전월차','start')
  print(203,256,'국면 지수')
  for(const sign of [1,-1]){
    print(x(sign*xMax),252,(sign*xMax).toFixed(2),sign>0?'end':'start')
    print(37,y(sign*yMax)+3,(sign*yMax).toFixed(2),'end')
  }
  rows.forEach((r,i)=>{
    const before=rows[i-1]
    if(!before||month(before.month)+1!==month(r.month))return
    line(x(before.level),y(before.delta),x(r.level),y(r.delta),'var(--chart-ink)',{'stroke-width':1.75,opacity:.22+.72*i/rows.length})
  })
  rows.forEach((r,i)=>{
    const dot=paint('circle',{cx:x(r.level),cy:y(r.delta),r:r===last?6.5:4,fill:color(r.regime),
      stroke:'var(--card)','stroke-width':1.6,opacity:r===last?1:.36+.54*(i+1)/rows.length})
    const title=document.createElementNS(svg.namespaceURI,'title')
    title.textContent=r.month+' · '+phase(r.regime)+' · '+numeric(r.level)+' / '+numeric(r.delta)
    dot.append(title);dot.onclick=()=>select(history.indexOf(r))
  })
  const inside=node('div','','mdPlane')
  inside.append(svg)
  box.append(inside,note('큰 점은 '+last.month+' · '+phase(last.regime)+'  /  '+numeric(last.level)+' · 전월차 '+numeric(last.delta)))
}

function chartFile(svg,title,legend,month){
  const clone=svg.cloneNode(true)
  const canvas=document.createElementNS(svg.namespaceURI,'svg')
  canvas.setAttribute('xmlns',svg.namespaceURI)
  canvas.setAttribute('viewBox','0 0 680 318')
  canvas.setAttribute('width','1360')
  canvas.setAttribute('height','636')
  canvas.setAttribute('font-family','sans-serif')
  canvas.setAttribute('font-size','12')
  canvas.setAttribute('fill','var(--muted)')
  const bg=document.createElementNS(svg.namespaceURI,'rect')
  bg.setAttribute('width','100%');bg.setAttribute('height','100%');bg.setAttribute('fill','var(--card)')
  const label=(y,text)=>{
    const el=document.createElementNS(svg.namespaceURI,'text')
    el.setAttribute('x','18');el.setAttribute('y',y)
    el.textContent=text
    return el
  }
  clone.setAttribute('y','35')
  clone.setAttribute('width','680')
  clone.setAttribute('height','256')
  clone.querySelectorAll('[data-cursor]').forEach(el=>el.remove())
  canvas.append(bg,label(23,title),clone,label(304,legend))
  const colors=getComputedStyle(svg)
  const xml=canvas.outerHTML.replace(/var\((--[a-z-]+)\)/g,(_,k)=>colors.getPropertyValue(k).trim())
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([xml],{type:'image/svg+xml'}))
  a.download='QuantPort-Regime-'+month+'.svg'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}

function timeline(box,rows,isUS,onInspect){
  const hasPrice=!isUS&&rows.filter(r=>finite(r.benchmark)).length>=2
  const width=matchMedia('(max-width:600px)').matches?390:680
  const {svg,paint,line,print}=canvas(width,256,'월별 국면 지수와 국면별 배경 음영')
  const l=44,r=width-(hasPrice?55:20),t=18,b=214
  const start=month(rows[0].month),end=month(rows.at(-1).month)
  const dx=(r-l)/(end-start+1)
  const x=k=>l+dx*(month(k.month)-start+.5)
  const limit=Math.max(.05,...rows.flatMap(d=>[Math.abs(d.level),Math.abs(d.raw)]))*1.1
  const y=v=>t+(b-t)*(.5-v/(2*limit))
  const quotes=rows.map(d=>d.benchmark).filter(finite)
  const low=Math.min(...quotes),high=Math.max(...quotes)
  const yPrice=value=>high===low?(t+b)/2:b-14-(b-t-28)*(value-low)/(high-low)
  for(const d of rows)if(phases[d.regime])paint('rect',{x:x(d)-dx/2,y:t,width:dx+.1,height:b-t,fill:color(d.regime),opacity:.13})
  for(const n of [-1,-.5,0,.5,1]){
    line(l,y(n*limit),r,y(n*limit),n?'var(--line)':'var(--quiet)')
    print(l-6,y(n*limit)+4,(n*limit).toFixed(2),'end')
  }
  if(hasPrice){
    for(const v of new Set([low,(low+high)/2,high]))print(r+7,yPrice(v)+4,Math.round(v).toLocaleString('ko-KR'),'start',{fill:'var(--gold)'})
  }
  const labels=Math.min(rows.length,width<500?3:5)
  let priorX=-100
  for(let i=0;i<labels;i++){
    const d=rows[Math.round((rows.length-1)*i/(labels-1||1))]
    const px=x(d)
    if(px-priorX<85)continue
    print(px,b+24,d.month,i===0?'start':i===labels-1?'end':'middle')
    priorX=px
  }
  function plot(key,scale,stroke,width){
    let path='',prev
    for(const d of rows){
      if(!finite(d[key]))continue
      path+=(prev&&month(d.month)===month(prev.month)+1?' L':' M')+x(d).toFixed(2)+' '+scale(d[key]).toFixed(2)
      prev=d
    }
    return paint('path',{d:path,stroke,'stroke-width':width,fill:'none','stroke-linejoin':'round'})
  }
  const extra=isUS?plot('raw',y,'var(--quiet)',1.4):hasPrice?plot('benchmark',yPrice,'var(--gold)',1.8):null
  plot('level',y,'var(--chart-ink)',2.85)
  const actions=node('div','','mdActions')
  const marker=tint=>{
    const i=node('i')
    i.style.backgroundColor=tint
    return i
  }
  const key=node('span','','mdKey'),primary=isUS?'칼만 지수':'국면 지수'
  key.append(marker('var(--chart-ink)'),primary)
  actions.append(key)
  const secondary=isUS?'원지수':'코스피 (우축, pt)'
  if(extra){
    const toggle=node('button')
    toggle.append(marker(isUS?'var(--quiet)':'var(--gold)'),secondary)
    toggle.setAttribute('aria-pressed','true')
    toggle.onclick=()=>{
      const show=toggle.getAttribute('aria-pressed')!=='true'
      toggle.setAttribute('aria-pressed',String(show))
      extra.setAttribute('opacity',show?1:0)
      svg.querySelectorAll('text[fill="var(--gold)"]').forEach(el=>el.setAttribute('opacity',show?1:0))
    }
    actions.append(toggle)
  }
  const save=node('button','↓ SVG')
  save.setAttribute('aria-label','국면 차트 이미지 저장')
  save.onclick=()=>chartFile(svg,'QuantPort    /    '+(isUS?'미국':'한국')+'    '+rows[0].month+' ~ '+rows.at(-1).month+'    '+primary+(extra&&extra.getAttribute('opacity')!=='0'?' · '+secondary:''),
    isUS?'FRED · 최신 개정치 기준 사후 분석':'OECD · FRED · ECOS · 금융투자협회 · 한국주식데이터(aikstockdata.com) · 비영리 · 최신 개정치 기준',
    rows.at(-1).month)
  actions.append(save)
  box.append(actions)
  const cursor=line(l,t,l,b,'var(--ink)',{'stroke-dasharray':'3 4'})
  const dot=paint('circle',{r:4.9,stroke:'var(--card)','stroke-width':1.6,fill:'var(--chart-ink)'})
  for(const el of [cursor,dot])el.dataset.cursor='true'
  const legend=node('div','','mdLegend')
  for(const key of phaseKeys){
    const label=node('span',phases[key])
    label.style.setProperty('--tint',color(key));legend.append(label)
  }
  const range=node('input')
  range.type='range';range.min=0;range.max=rows.length-1;range.step=1
  range.setAttribute('aria-label','월별 국면 관측월')
  const current=node('output'),lane=node('div','','mdLane')
  lane.append(range,current)
  const select=i=>{
    const d=rows[i]
    if(!d)return
    cursor.setAttribute('x1',x(d));cursor.setAttribute('x2',x(d))
    dot.setAttribute('cx',x(d));dot.setAttribute('cy',y(d.level))
    range.value=String(i)
    current.textContent=d.month+'  '+phase(d.regime)+'  '+numeric(d.level)+(isUS?' · 원지수 '+numeric(d.raw):hasPrice&&finite(d.benchmark)?' · 코스피 '+d.benchmark.toFixed(2):'')
    onInspect(d)
  }
  range.oninput=()=>select(Number(range.value))
  svg.onpointermove=svg.onpointerdown=e=>{
    const rect=svg.getBoundingClientRect(),px=(e.clientX-rect.left)*width/rect.width
    const i=rows.findIndex(d=>Math.abs(x(d)-px)<=dx/2)
    if(i>=0&&Number(range.value)!==i)select(i)
  }
  const chart=node('div','','mdChart')
  chart.append(svg)
  box.append(chart,legend,lane)
  return select
}
function bars(panel,title,labels,numbers,caption){
  const scale=Math.max(1e-9,...numbers.filter(finite).map(Math.abs))
  panel.replaceChildren(head(title,small(caption)))
  const list=node('div','','mdBars')
  for(const [i,label] of labels.entries()){
    const val=numbers[i],row=node('div'),track=node('div'),bar=node('i')
    const amount=finite(val)?Math.abs(val)/scale*49:0
    bar.style.width=amount+'%'
    bar.style.left=(val<0?50-amount:50)+'%'
    bar.style.backgroundColor=val<0?'var(--phase-contraction)':'var(--accent)'
    track.append(bar)
    row.append(node('span',label),track,node('strong',numeric(val)))
    list.append(row)
  }
  panel.append(list)
}

function coverage(model,series){
  const box=node('details','','panel mdCoverage')
  const revised=model.revisions??[]
  box.open=!series.length
  box.append(node('summary','입력 지표와 관측 이력　'+model.coverage+' / '+model.total+'개 충족 · 정정 '+revised.length+'건'))
  const selected=series.at(-1)
  const hasZ=selected?.z?.length===model.inputs.length&&selected.z.every(finite)
  const rows=model.inputs.map((s,i)=>{
    let ref=s.label
    if(/^https:\/\/(?:fred\.stlouisfed\.org|ecos\.bok\.or\.kr|www\.data\.go\.kr|sdmx\.oecd\.org|aikstockdata\.com)\//.test(s.url)){
      ref=link(s.url,s.label+' ↗');ref.target='_blank';ref.rel='noreferrer'
    }
    const label=node('td')
    label.append(ref,node('small',s.id==='ECOS_SEMI'?'403Y001 · 3091AA':s.id))
    return [label,s.from&&s.date?s.from+' ~ '+s.date:'수신 대기',s.count+'개월',
      ...(hasZ?[numeric(selected.z[i])]:[]),({OK:'수신',STALE:'지연',WAITING:'대기'})[s.status]??'확인 중']
  })
  box.append(grid('국면 지표별 수신 현황',['지표 · 출처','관측 기간','표본',...(hasZ?[selected.month+' Z']:[]),'상태'],rows),
    note('공통 표본 '+(model.commonMonths??0)+'개월'+(model.from?' · '+model.from+' ~ '+model.through:'')+
      ' · 최종 확인 '+stamp(model.lastCheckedAt)+' · 발표 당시 정보가 복원되지 않은 최신 개정치 기준'))
  const check=model.validationHistory
  if(check?.n)box.append(note('장기 검산용 ECOS 코스피 기준 '+check.from+' ~ '+check.through+' · '+check.n+'개월 산출.'+
    (check.overlap?' 공개 코스피와 월말 종가 '+check.matched+' / '+check.overlap+'개월 일치.':'')+
    ' 장기 검산 결과는 공개 성과에 합산하지 않습니다.'))
  if(revised.length)box.append(grid('최근 국면 정정',['관측월','기존','변경','기존 지수','수정 지수','확인 시각'],
    revised.slice(-12).reverse().map(r=>[r.month,phase(r.from),phase(r.to),numeric(r.before),numeric(r.after),stamp(r.checkedAt)])))
  return box
}

function renderModel(box,key,model,controls){
  const isUS=key==='us'
  const rows=values(model.series),latest=rows.at(-1)
  const heading=node('div','','mdHeadline')
  const label=node('div')
  label.append(node('h2',definitions[key][2]),node('small',model.id))
  heading.append(label)
  const {duration,nearest}=episodes(rows)
  const stats=[
    ['국면 지속',duration?phase(latest.regime)+' '+duration+'개월':'판정 전'],
    ['산출 기간',latest?rows[0].month+' ~ '+latest.month:'산출 대기'],
    ['월간 지수',rows.length+'개월'],
    ['산출 시각',stamp(model.computedAt)]
  ]
  for(const [caption,value] of stats){
    const d=node('div')
    d.append(node('small',caption),node('strong',value))
    heading.append(d)
  }
  box.replaceChildren(heading)
  if(model.retained||model.stale&&latest)box.append(node('p','자료 갱신 지연 · '+(latest?.month??'이전')+' 기준의 마지막 산출값입니다.','mdWarning'))
  if(!rows.length){
    const waiting=model.inputs.filter(x=>x.status!=='OK').map(x=>x.label)
    box.append(node('p',(waiting.length?waiting.join(' · ')+' 확인 필요. ':'')+'전 지표의 연속 36개월 표본과 유효 분산이 필요합니다. 누락된 가중치는 재배분하지 않습니다.','mdWarning'),coverage(model,rows))
    return
  }
  const wide=columns(),left=panel(),right=panel(),decomp=columns(),zs=panel(),cs=panel()
  wide.classList.add('mdWide')
  wide.append(left,right);decomp.append(zs,cs)
  function redraw(){
    const n=controls.range<rows.length?controls.range:0
    const slice=n?rows.filter(r=>month(latest.month)-month(r.month)<n):rows
    const toolbar=group([[12,'1년'],[36,'3년'],[60,'5년'],[0,'전체']].filter(([v])=>v<rows.length),n,v=>{controls.range=v;redraw()},'국면 차트 기간')
    left.replaceChildren(head('월별 국면 지수',toolbar))
    const select=timeline(left,slice,isUS,d=>{
      bars(zs,'변수별 표준점수',model.inputs.map(x=>x.label),d.z??[],d.month+' · Z-score')
      bars(cs,'블록별 원지수 기여도',model.blockLabels??[],d.contributions??[],d.month+' · 합계 '+numeric(d.raw))
      cs.append(note(isUS?'실물 블록은 산업생산과 고용의 평균입니다. 실질금리와 금융여건은 부호를 반전합니다. 칼만 필터 적용 전 원지수 기여도입니다.':'각 변수의 최근 36개월 모집단 표준점수에 25%를 적용합니다.'))
    })
    select(slice.length-1)
    quadrant(right,slice,slice.length-1,select)
  }
  redraw()
  box.append(wide)
  if(nearest.length){
    const analog=node('div','','mdAnalog')
    const name=node('div')
    name.append(node('b','과거 유사 국면'),small(phase(latest.regime)+' · 구간별 최인접 월'))
    analog.append(name)
    for(const r of nearest){
      const point=node('div')
      point.append(node('b',r.month),small('지수 '+numeric(r.level)+'　전월차 '+numeric(r.delta)))
      analog.append(point)
    }
    box.append(analog)
  }
  box.append(decomp,coverage(model,rows))
  const modelNote=isUS?
    '실물 경기·수익률곡선·기대인플레이션·실질금리·금융여건 각 20%. 주식 블록과 미국 지수 비교는 공개 권한 확인 전까지 제외합니다. 순방향 칼만 필터로 계산하며 기존 Model B와 별개입니다.':
    'OECD CLI·코스피 월간 가격수익률·ECOS 반도체 수출금액지수(2020=100) 전년비·국고채 3년과 CD 91일의 금리차를 각 25%로 합산합니다.'
  const sources=isUS?'Board of Governors of the Federal Reserve System, U.S. Bureau of Labor Statistics, Federal Reserve Bank of Chicago via FRED. This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.':
    'OECD Composite Leading Indicators via OECD / FRED · 한국은행 ECOS · 금융투자협회 · 한국주식데이터(aikstockdata.com)'
  if(isUS&&[latest.gain,latest.R,latest.Q].every(finite)){
    const method=node('details','','panel mdCoverage')
    method.append(node('summary','칼만 필터 추정값과 표준화 기준'),note('각 변수는 직전 35개월과 해당 월을 포함한 모집단 표준편차로 표준화합니다. 관측 오차분산 R은 산출 시점까지의 연속된 원지수 차분의 분산, 원지수 분산의 10%, 0.000001 중 최댓값입니다. 상태 오차분산 Q는 R의 5%와 0.0000001 중 큰 값입니다. 결측 시 새 구간의 첫 원지수와 R로 초기화합니다.'),
      note(latest.month+' · R '+latest.R.toPrecision(5)+' · Q '+latest.Q.toPrecision(5)+' · 칼만 이득 '+latest.gain.toFixed(4)))
    box.append(method)
  }
  box.append(node('p',modelNote+' 최초 관측, 지수 또는 전월차가 0인 달은 미판정입니다. 유사 국면은 같은 국면의 과거 연속 구간마다 지수와 전월차의 유클리드 거리가 가장 가까운 달입니다. 최신 개정치에 따른 사후 분석입니다.','mdSource'),
    node('p',sources,'mdSource'))
}

function heatmap(root,data){
  const official=koreaModel(data.macro)
  const kr=values(official?.series).filter(x=>phases[x.regime])
  if(!kr.length)return
  const box=panel()
  root.append(box)
  let stat='mean',w='vw',monthly=null
  const indices=data.market?.indexMonths
  const last=official.series.at(-1).regime
  const modes=[['mean','월평균'],['excess','초과'],['hit','적중률'],['sd','변동성'],['se','표준오차'],['n','표본 수']]
  const styleList=()=>styleRows(data.market?.styles,w).map(s=>({...s,monthly:monthlyStyles(s.rows)})).filter(s=>s.monthly.length)
  function draw(){
    const hasIndices=validateIndexMonths(indices)
    const styles=styleList()
    if(monthly&&!monthly[w]?.length&&monthly[w==='vw'?'ew':'vw']?.length&&!styles.length)w=w==='vw'?'ew':'vw'
    const hasFactor=!!monthly?.[w]?.length
    const nav=modes.filter(([k])=>k!=='excess'||hasIndices)
    if(hasFactor)nav.push(['sharpe','샤프'])
    if(!nav.some(([k])=>k===stat))stat='mean'
    const toggle=group([['vw','시가총액가중'],['ew','동일가중']],w,v=>{w=v;draw()},'국면별 가중 방식')
    const controls=group(nav,stat,v=>{stat=v;draw()},'국면별 통계')
    box.replaceChildren(head('한국 국면별 다음 달 성과',controls))
    const excess=stat==='excess',sharp=stat==='sharpe'
    const metric=r=>stat==='se'?finite(r.sd)?r.sd/Math.sqrt(r.n):null:sharp?conditionalSharpe(r):r[excess?'mean':stat]
    function render(title,items){
      const peers=items.filter(x=>phaseKeys.some(p=>x.stats[p].n))
      const cols=phaseKeys.filter(p=>peers.some(x=>x.stats[p].n))
      if(!cols.length)return
      const score=s=>metric(s.stats[last]??{})??-Infinity
      const sorted=peers.sort((a,b)=>score(b)-score(a))
      const rows=sorted.map(({label,detail,stats})=>[nameCell(label,detail),...cols.map(p=>{
        const r=stats[p],v=metric(r)
        if(!r.n)return node('td','무표본','fine')
        if(!finite(v))return node('td',r.n===1?'단일 표본':'분산 0','fine')
        const td=stat==='n'?node('td',r.n+'개월'):sharp?node('td',numeric(v,2))
          :['sd','se'].includes(stat)?node('td',(v*100).toFixed(2)+'%')
          :cell(v,excess?'%p':'%',stat==='hit'?1:10,stat==='hit'?0.5:0)
        if(stat!=='n')td.append(node('small',r.n+'개월'+(r.n<12?' *':'')))
        return td
      })])
      box.append(grid(title,[title,...cols.map(p=>phases[p]+(p===last?' · 현재':''))],rows,cols.includes(last)?cols.indexOf(last)+1:-1))
    }
    if(hasIndices&&!sharp){
      const defs={kospi:'코스피',kosdaq:'코스닥',momentum:'모멘텀',lowVol:'저변동성'}
      const keys=Object.keys(defs).filter(k=>!(excess&&k==='kospi'))
      const stats=conditionalReturns(kr,indices,keys,excess)
      render('지수 전략',keys.map(k=>({label:defs[k],detail:k==='momentum'?'직전 6개월 강세 지수':k==='lowVol'?'직전 12개월 저변동 지수':'시장 지수',stats:stats[k]})))
      box.append(note('코스피·코스닥 중 직전 성과나 변동성으로 선택한 지수의 가격수익률입니다. 각 전략은 공통 월로 비교합니다.'+(excess?' 초과수익률은 코스피 대비입니다.':'')))
    }
    if(styles.length||(!excess&&monthly?.vw?.length&&monthly?.ew?.length))box.append(toggle)
    if(styles.length&&!sharp){
      const base=new Map((hasIndices?indices:[]).map(r=>[r.month,r.kospi]))
      const common=new Map()
      for(const s of styles)for(const r of s.monthly){
        const m=r.date.slice(0,7)
        if(!common.has(m))common.set(m,{month:m,kospi:base.get(m)})
        common.get(m)[s.id]=r.r
      }
      const stats=conditionalReturns(kr,[...common.values()],styles.map(s=>s.id),excess)
      render('종목 스타일',styles.map(s=>({label:s.label,detail:'자체 가격수익률',stats:stats[s.id]})))
    }
    if(hasFactor&&!excess){
      try{
        const result=byRegime(monthly[w],kr,1)
        render('KoreaFactors',(w==='vw'?FACTORS:FACTORS.slice(1)).map(code=>({label:factor[code],detail:'기기 보존본',stats:Object.fromEntries(phaseKeys.map(k=>[k,result[k][code]]))})))
      }catch{box.append(note('이 기기의 월별 팩터 자료를 검증하지 못했습니다.'))}
    }
    if(!styles.length&&!sharp)box.append(note('종목별 스타일은 완결된 월간 이력이 쌓인 뒤 추가합니다.'))
    if(!hasIndices&&!styles.length&&!hasFactor)return box.replaceChildren(head('국면별 분석'),note('국면 판정과 겹치는 완결 월 자료를 확인하고 있습니다.'))
    const detail={sharpe:'시장 초과 및 롱숏의 월평균을 월 표준편차로 나누고 √12를 곱합니다. 무위험금리를 중복 차감하지 않습니다.',sd:'월 수익률의 표본표준편차입니다.',hit:'월 수익률이 양수인 비율입니다.',se:'월 표준편차를 표본 수의 제곱근으로 나눈 값입니다. 자기상관은 조정하지 않습니다.'}[stat]
    box.append(note((detail?detail+' ':'')+'국면 관측월 다음 달의 성과를 최신 개정치로 분석했습니다. *는 12개월 미만입니다. 실제 발표 시점의 매매 신호로 해석할 수 없습니다.'))
    const comparison=compareRegimes(kr,data.macro?.kr?.series??[])
    if(comparison){
      const c=comparison
      box.append(note('관세청 수출액 연구 모형 대조 · '+c.n+'개월 · 국면 일치율 '+(c.agreement*100).toFixed(1)+'%'+(finite(c.correlation)?' · 상관계수 '+c.correlation.toFixed(3):'')+' · 전환월 불일치 '+c.transitions+' / '+c.adjacent+'개'))
    }
  }
  draw()
  readWeights().then(rows=>{monthly=rows}).catch(()=>{}).finally(()=>{if(root.contains(box))draw()})
}
export function macroDesk(root,data){
  if(!root)return
  const models={kr:koreaModel(data?.macro),us:data?.macro?.us}
  const available=Object.keys(definitions).filter(k=>models[k]?.id===definitions[k][0]&&Array.isArray(models[k].inputs))
  if(!available.length){
    root.replaceChildren(note('월간 모델 자료 확인 중 · 확인된 관측값만 표시합니다.'))
    return
  }
  const controls=state.get(root)??{range:0,selected:null}
  state.set(root,controls)
  const nav=node('div','','mdNav'),display=node('div')
  root.replaceChildren(nav,display)
  const draw=()=>{
    const active=available.includes(controls.selected)?controls.selected:available[0]
    nav.replaceChildren(...available.map(k=>{
      const b=node('button')
      b.type='button';b.setAttribute('aria-pressed',String(k===active))
      b.append(node('b',definitions[k][1]),node('small',k==='us'?'순방향 칼만':'ECOS · 수출금액지수'))
      b.onclick=()=>{controls.selected=k;draw()}
      return b
    }))
    renderModel(display,active,models[active],controls)
  }
  draw()
  heatmap(root,data)
}
