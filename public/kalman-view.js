import {kalmanDiagnostics,KR_KALMAN_ID,HALF_LIFE,TRAIN_MONTHS} from './kalman.js'
import {episodes} from './kr-model.js'
import {serial} from './index-strategies.js'
import {signed,safe,buttons} from './terminal-chart.js'

const phases={Recovery:'회복',Expansion:'확장',Slowdown:'후퇴',Contraction:'수축'}
const label=p=>phases[p]??'미판정'
const paint=p=>Object.hasOwn(phases,p)?'var(--phase-'+p.toLowerCase()+')':'var(--quiet)'
const val=x=>Number.isFinite(x)?signed(x,3):'판정 전'
const fixed=(x,d=2)=>Number.isFinite(x)?x.toFixed(d):'표본 부족'
const text=(x,y,t,anchor='middle',color='var(--muted)')=>'<text x="'+x+'" y="'+y+'" text-anchor="'+anchor+'" fill="'+color+'">'+safe(t)+'</text>'
const seg=(x1,y1,x2,y2,color='var(--line)',width=1,attr='')=>'<line x1="'+x1+'" x2="'+x2+'" y1="'+y1+'" y2="'+y2+'" stroke="'+color+'" stroke-width="'+width+'" '+attr+'/>'
const dot=(x,y,r,fill,title='')=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+fill+'" stroke="var(--card)" stroke-width="1.5">'+(title?'<title>'+safe(title)+'</title>':'')+'</circle>'
const box=(x,y,w,h,color,opacity)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" fill="'+color+'" opacity="'+opacity+'"/>'
const table=(name,head,rows)=>'<div class="reportGrid scroll"><table aria-label="'+safe(name)+'"><thead><tr>'+head.map(h=>'<th scope="col">'+h+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(s=>'<td>'+s+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'
const save=(id,title)=>'<button class="kfSave" data-kfsave="'+id+'" aria-label="'+title+' SVG 저장" title="'+title+' SVG 저장">SVG ↓</button>'
const note=s=>'<p class="kfNote">'+s+'</p>'
const tag=p=>'<b style="color:'+paint(p)+'">'+label(p)+'</b>'
const views=new WeakMap()

function download(svg,month,caption){
  const {width,height}=svg.viewBox.baseVal
  const style=getComputedStyle(document.documentElement)
  const markup='<svg xmlns="http://www.w3.org/2000/svg" width="'+2*width+'" height="'+2*(height+58)+'" viewBox="0 0 '+width+' '+(height+58)+'" font-family="sans-serif" font-size="12" fill="none"><rect width="100%" height="100%" fill="var(--card)"/>'+
    text(13,19,'QuantPort    /    '+month,'start','var(--ink)')+text(13,40,caption,'start')+'<g transform="translate(0 52)">'+svg.innerHTML+'</g></svg>'
  const content=markup.replace(/var\((--[a-z-]+)\)/g,(_,k)=>style.getPropertyValue(k).trim())
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([content],{type:'image/svg+xml'}))
  a.download='QuantPort-KR-'+svg.dataset.kfplot+'-'+month+'.svg'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}

// Display observed benchmark closes, or a longer path rebased to 100 from
// public monthly returns. Do not derive private historical benchmark levels.
export function koreaPath(raw,months){
  const close=new Map(raw.filter(x=>Number.isFinite(x.benchmark)&&x.benchmark>0).map(x=>[x.month,x.benchmark]))
  const m=Array.isArray(months)?months:[]
  const ok=m.length&&m.every((x,i)=>Number.isFinite(x?.kospi)&&x.kospi>-1&&x.kospi<3&&
    typeof x.month==='string'&&/^\d{4}-(0[1-9]|1[012])$/.test(x.month)&&(!i||serial(x.month)===serial(m[i-1].month)+1))
  if(!ok||m.length<=close.size)return {close,rebased:false}
  // Public monthly price returns are used solely for the chart. Never
  // reconstruct original prices by combining separately licensed series.
  const path=new Map()
  let p=100
  for(const x of m){
    p*=1+x.kospi
    path.set(x.month,p)
  }
  return {close:path,rebased:true}
}

function trend(raw,filtered,market,mode,span,mini){
  const W=mini?370:750,H=300,L=mini?47:58,R=W-15
  const byMonth=new Map(raw.map((r,i)=>[r.month,{...r,filtered:filtered[i],id:i}]))
  const dates=[...new Set([...byMonth.keys(),...market.close.keys()])].sort()
  const rows=dates.slice(-span).map(month=>({month,raw:byMonth.get(month),price:market.close.get(month)}))
  const n=rows.length,start=serial(rows[0].month),count=serial(rows[n-1].month)-start+1
  const step=(R-L)/count,x=r=>L+step*(serial(r.month)-start+.5)
  const series=rows.filter(r=>r.raw).flatMap(r=>[r.raw.level,r.raw.filtered.level])
  const limit=Math.max(.5,Math.ceil(2*Math.max(...series.map(Math.abs)))/2)
  const prices=rows.map(r=>r.price).filter(Number.isFinite)
  const min=Math.min(...prices),max=Math.max(...prices),diff=max-min||1
  const y=v=>93-72*v/limit,price=v=>261-(v-min)*58/diff
  const path=(read,scale,color,width)=>{
    let d='',prev
    for(const row of rows){
      const v=read(row)
      if(!Number.isFinite(v))continue
      const cx=x(row),cy=scale(v)
      d+=(prev&&serial(row.month)===serial(prev.month)+1?'L':'M')+cx.toFixed(1)+' '+cy.toFixed(1)+' '
      prev=row
    }
    return '<path d="'+d+'" stroke="'+color+'" fill="none" stroke-width="'+width+'" stroke-linejoin="round"/>'
  }
  let content=rows.map(r=>{
    const phase=(mode==='kalman'?r.raw?.filtered:r.raw)?.regime
    return phase?box(x(r)-step/2,12,step,164,paint(phase),.113)+box(x(r)-step/2,174,step,3,paint(phase),.94):''
  }).join('')
  for(const v of [-limit,-limit/2,0,limit/2,limit])content+=seg(L,y(v),R,y(v),v?'var(--line)':'var(--quiet)')+text(L-7,y(v)+4,v?fixed(v,2):'0','end')
  content+=path(r=>r.raw?.level,y,'var(--muted)',1.7)+path(r=>r.raw?.filtered.level,y,'var(--accent)',2.6)
  if(prices.length){
    content+=text(L,194,market.rebased?'코스피 · 첫 수익률 직전 월말 = 100':'코스피 · 월말 종가','start')
    for(const v of min===max?[min]:[min,max])content+=text(L-7,price(v)+4,Math.round(v).toLocaleString('en-US'),'end')+seg(L,price(v),R,price(v))
    content+=path(r=>r.price,price,'var(--purple)',2.1)
  }
  const ticks=Math.min(n-1,mini?3:6)
  for(let i=0;i<=ticks;i++){
    const row=rows[Math.round(i*(n-1)/(ticks||1))]
    content+=text(i===ticks?R:i===0?L:x(row),286,row.month.slice(2).replace('-','.'),i===ticks?'end':i===0?'start':'middle')
  }
  const marker=row=>{
    const k=x(row)
    return seg(k,13,k,267,'var(--quiet)',1,'stroke-dasharray="3 3"')+
      (row.raw?dot(k,y(row.raw.level),3.8,'var(--muted)')+dot(k,y(row.raw.filtered.level),4.5,'var(--accent)'):'')+
      (Number.isFinite(row.price)?dot(k,price(row.price),3.5,'var(--purple)'):'')
  }
  return {rows,marker,pick:ratio=>rows.reduce((best,r,i)=>Math.abs(x(r)-W*ratio)<Math.abs(x(rows[best])-W*ratio)?i:best,0),
    svg:'<svg data-kfplot="history" role="img" tabindex="0" aria-label="원지수와 칼만지수, 코스피 시계열. 좌우 화살표로 월 선택" viewBox="0 0 '+W+' '+H+'">'+content+'<g class="kfCursor"></g></svg>'}
}

function plane(rows){
  const r=rows.at(-1)
  const points=rows.filter(v=>serial(r.month)-serial(v.month)<12&&Number.isFinite(v.delta))
  const dx=Math.max(.01,...points.map(v=>Math.abs(v.level)))*1.2
  const dy=Math.max(.01,...points.map(v=>Math.abs(v.delta)))*1.42
  const x=v=>208+157*v/dx,y=v=>124-105*v/dy
  let g=''
  for(const [phase,sx,sy] of [['Recovery',-1,1],['Expansion',1,1],['Slowdown',1,-1],['Contraction',-1,-1]]){
    const color=paint(phase)
    g+=box(sx<0?51:208,sy>0?19:124,157,105,color,.095)
    g+=text(sx<0?61:355,sy>0?36:220,label(phase),sx<0?'start':'end',color)
  }
  g+=seg(x(-dx),y(0),x(dx),y(0),'var(--quiet)')+seg(x(0),y(-dy),x(0),y(dy),'var(--quiet)')
  for(const sign of [1,-1]){
    g+=text(45,y(sign*dy)+4,fixed(sign*dy,2),'end')
    g+=text(x(sign*dx),248,fixed(sign*dx,2),sign<0?'start':'end')
  }
  g+=text(51,12,'전월차','start')+text(208,248,'지수 수준')
  points.forEach((p,i)=>{
    const a=points[i-1]
    if(a&&serial(p.month)===serial(a.month)+1)g+=seg(x(a.level),y(a.delta),x(p.level),y(p.delta),'var(--chart-ink)',2,'opacity="'+(.18+.8*(i+1)/points.length)+'"')
  })
  points.forEach((p,i)=>{
    const cx=x(p.level),cy=y(p.delta)
    if(p===r)g+='<circle cx="'+cx+'" cy="'+cy+'" fill="'+paint(p.regime)+'" opacity=".24" r="12"/>'
    g+='<g opacity="'+(.34+.66*(i+1)/points.length)+'">'+dot(cx,cy,p===r?6:3.7,paint(p.regime),p.month+' · '+label(p.regime)+' · '+val(p.level)+' / '+val(p.delta))+'</g>'
  })
  return '<svg data-kfplot="plane" role="img" aria-label="최근 12개월 수준과 전월차 경로" viewBox="0 0 383 260">'+g+'</svg>'
}

function contributions(row){
  const names=['경기선행지수','코스피 수익률','반도체 수출금액지수 전년비','국고채 3년 − CD 91일']
  if(!row?.z||row.z.length!==4)return ''
  const lim=Math.max(.1,...row.z.map(Math.abs))
  return '<div class="kfContrib">'+row.z.map((z,i)=>{
    const size=Math.abs(z)*50/lim
    return '<div><span>'+names[i]+'</span><b>'+val(z/4)+'</b><small>Z '+val(z)+'</small><div><i style="left:'+(z<0?50-size:50)+'%;width:'+size+'%;background:var(--'+(z>=0?'up':'down')+')"></i></div></div>'
  }).join('')+'</div>'
}

function transitionTable(rows,title){
  return '<div><h3>'+title+'</h3>'+table(title,['직전월 →',...Object.keys(phases).map(tag),'쌍'],rows.map(({from,n,cells})=>[
    tag(from),...cells.map(({share,to,count})=>share===null?'N/A':
      '<span class="kfChance" title="'+count+' / '+n+'건" style="background:color-mix(in srgb,'+paint(to)+' '+(share*28)+'%,transparent)">'+fixed(100*share,1)+'%</span>'),n
  ]))+'</div>'
}
function checks(d,revisions){
  const rows=[d.baseline,d.state],study=d.study
  const frequencies=table('판정 빈도와 지속 기간',['구분',...Object.values(phases),'판정월','전환 횟수','연평균 전환','평균 지속'],rows.map((row,i)=>[
    i?'칼만 · 기본':'원지수 · 비교',...Object.keys(phases).map(p=>row.counts[p]+'개월'),row.n+'개월',row.transitions+'회',fixed(row.perYear),fixed(row.average)
  ]))
  const sensitive=table('반감기와 국면 판정 민감도',['반감기','Q / R','칼만 이득','마지막 지수','국면','연평균 전환','평균 지속'],d.sensitivity.map(row=>[
    row.halfLife+'개월'+(row.halfLife===HALF_LIFE?' · 연구 기준':''),fixed(row.Q,4),fixed(row.gain,4),val(row.last.level),tag(row.last.regime),fixed(row.perYear),fixed(row.average)
  ]))
  const detail=(set,title,turn=false)=>{
    if(!set.events.length)return note(title+' 표본이 없습니다.')
    const names={prior:'이미 진입',pending:'관측 종료',missed:'미포착'}
    return '<details><summary>'+title+'　'+set.n+' / '+set.events.length+'건 대응'+(set.n?' · 평균 '+fixed(set.mean)+'개월 지연':'')+'</summary>'+
      table(title,['원지수 전환','변화 방향','칼만 대응 시점','경과월'],set.events.toReversed().map(e=>[
        e.month,turn?(e.target===1?'상승 전환':'하락 전환'):tag(e.target),e.detected??names[e.status],e.delay===null?'비교 제외':e.delay+'개월'
      ]))+'</details>'
  }
  const revisionsTable=revisions?.length?'<details><summary>원지수 개정 이력　'+revisions.length+'건</summary>'+
    table('원지수 개정',['확인 시각 UTC','대상 월','개정 전','개정 후'],revisions.toReversed().map(x=>[safe(x.checkedAt?.slice(0,16).replace('T',' ')),safe(x.month),val(x.before),val(x.after)]))+'</details>':''
  const scores=study.rows.length?table('전진 검증 오차',['오차','검증 구간','검증월','직전 원값','고정 반감기','초기 추정','확장 추정','이동 추정'],['rmse','mae'].map(metric=>
    [metric.toUpperCase(),study.rows[0].month+' ~ '+study.rows.at(-1).month,study.rows.length+'개월',...['raw','fixed','initial','expanding','rolling'].map(key=>fixed(study[metric][key],4))])):note('연속 '+(TRAIN_MONTHS+1)+'개월부터 검증합니다.')
  return '<details class="termCard kfChecks"><summary>국면 전환 및 모형 검증　<span>연평균 '+fixed(d.baseline.perYear)+' → '+fixed(d.state.perYear)+'회 · 판정 일치 '+d.matched+' / '+d.common+'개월'+(d.common?' ('+fixed(100*d.matched/d.common,1)+'%)':'')+'</span></summary>'+
    '<div class="kfTransitions">'+transitionTable(d.matrices[0],'원지수 · 국면 전이 확률')+transitionTable(d.matrices[1],'칼만 · 국면 전이 확률')+'</div>'+
    note('각 행은 직전월 국면, 열은 다음 관측월 국면입니다. 연속 두 달이 모두 분류된 사례의 비율입니다. 대각선은 같은 국면이 유지된 비율입니다. 각 행의 표본 수가 작아 향후 확률로 해석하기 어렵습니다.')+
    '<h3>전체 관측월의 국면별 빈도</h3>'+frequencies+note('연평균 전환은 전환 횟수를 연속 판정월 쌍으로 나눠 12를 곱합니다. 평균 지속은 진행 중 구간을 포함한 개월 수입니다.')+
    detail(d.transitions,'국면 전환 시점')+detail(d.turns,'원지수 방향 전환 시점',true)+
    note('원지수가 그 상태를 유지하는 동안 칼만이 같은 상태에 진입한 경우만 비교합니다. 방향 전환은 전월차의 부호 변화입니다. 공식 경기 정점·저점 대비 시차는 확인되지 않았습니다.')+
    '<h3>반감기별 민감도</h3>'+sensitive+note('한국 연구 모형은 반감기 2개월을 고정합니다. 첫 달, 결측 뒤 첫 달, 수준 또는 전월차가 0인 달은 국면을 부여하지 않습니다.')+
    '<h3>표본 외 전진 검증 · 다음 달 원지수 예측 오차</h3>'+scores+
    note('최신 개정 자료에서 한 달 앞 원지수의 평균제곱근오차(RMSE)와 평균절대오차(MAE)를 비교합니다. 작을수록 예측 오차가 적습니다. 초기 추정은 첫 24개월, 확장 추정은 직전 월까지 전체, 이동 추정은 직전 24개월 안의 23개 오차로 반감기를 선택합니다. 모두 신호일 이후의 자료를 제외합니다.')+
    note('새 자료의 최초 공표 시점과 당시 원본을 확인할 수 없어 투자성과를 판단하지 않았습니다. 개정 시 해당 월부터 다시 계산합니다. V6의 기본 표시는 한국 칼만입니다. 초판 공표 이력과 운용 우위는 검증 중입니다.')+revisionsTable+'</details>'
}

export function renderKalman(element,rawRows,indexMonths,revisions=[]){
  if(!element)return
  const previous=views.get(element)
  previous?.observer?.disconnect()
  element.replaceChildren()
  if(!rawRows?.length){
    element.textContent='한국 공개 모형의 유효한 월별 관측을 기다리고 있습니다.'
    return
  }
  const d=kalmanDiagnostics(rawRows),market=koreaPath(rawRows,indexMonths)
  const rawLast=rawRows.at(-1),last=d.filtered.at(-1)
  const root=document.createElement('div')
  root.className='kfDesk'
  element.append(root)
  const state={mode:previous?.mode??'kalman',span:previous?.span??0}
  views.set(element,state)
  const $=s=>root.querySelector(s)
  const figure=(r,name,summary,ink)=>'<div><span style="--kfInk:var(--'+ink+')">'+name+'</span><strong>'+val(r.level)+'</strong>'+
    tag(r.regime)+(r.regime?' '+summary.duration+'개월째':'')+'<small>전월차 '+val(r.delta)+'</small></div>'
  root.innerHTML='<div class="kfColumns"><section class="termCard"><div class="termHead"><h2>한국 국면 · '+last.month+'</h2><div class="kfTools"><div data-kfperiod></div>'+save('history','국면 비교')+'</div></div>'+
    '<div class="kfRead">'+figure(rawLast,'원지수 · 비교',d.baseline,'muted')+figure(last,'칼만 · 기본',d.state,'accent')+'</div>'+
    '<div class="kfHistory"></div><div class="kfReadout"></div>'+
    '<div class="kfKeys">'+Object.keys(phases).map(p=>'<span style="--kfInk:'+paint(p)+'">'+label(p)+'</span>').join('')+'<small>음영은 이동 경로의 선택 모형 기준</small></div></section>'+
    '<section class="termCard"><div class="termHead"><h2>국면 이동 경로</h2><div class="kfTools">'+buttons('kfmode',[['raw','원지수'],['kalman','칼만']],state.mode)+save('plane','이동 경로')+'</div></div>'+
    '<div class="kfPlane"></div><div class="kfPast"></div></section></div>'+
    '<section class="termCard kfInputs"><div class="termHead"><h2>원지수 기여도</h2><span class="kfNote">각 변수 Z × 25% · 필터 적용 전</span></div><div class="kfBars"></div><p class="kfNote">OECD · 한국주식데이터 · 한국은행 ECOS　/　36개월 표준화 · 공개 4변수 모형 · 선행 EPS 제외</p></section>'+
    checks(d,revisions)
  const chart=$('.kfHistory')
  let mini=chart.clientWidth<535
  let chosen=last.month
  let plot,active
  const inspect=id=>{
    active=Math.min(plot.rows.length-1,Math.max(0,id))
    const row=plot.rows[active],r=row.raw
    chosen=row.month
    $('.kfCursor').innerHTML=plot.marker(row)
    const price=Number.isFinite(row.price)?'<span>코스피 '+row.price.toLocaleString('ko-KR',{maximumFractionDigits:2})+(market.rebased?' (환산)':'')+'</span>':''
    $('.kfReadout').innerHTML='<b>'+row.month+'</b>'+price+(r?
      '<span>원지수 '+val(r.level)+' '+tag(r.regime)+'</span><span>칼만 '+val(r.filtered.level)+' '+tag(r.filtered.regime)+'</span>':'<span>국면 산출 전</span>')
    if(!r){
      $('.kfPlane').innerHTML=note('해당 월의 국면 지수가 없습니다. 차트에서 국면 관측월을 선택하세요.')
      $('.kfPast').replaceChildren()
      $('.kfBars').innerHTML=note(row.month+' · 확인 가능한 원지수가 없습니다.')
      $('[data-kfsave=plane]').disabled=true
      return
    }
    const series=(state.mode==='kalman'?d.filtered:rawRows).slice(0,r.id+1)
    const focus=series.at(-1)
    const info=episodes(series)
    $('[data-kfsave=plane]').disabled=!Number.isFinite(focus.delta)
    $('.kfPlane').innerHTML=Number.isFinite(focus.delta)?plane(series):note('전월 지수가 확보되면 이동 경로를 표시합니다.')
    $('.kfPast').innerHTML='<div><b>'+focus.month+'　'+tag(focus.regime)+'</b><span>최근 12개월 · 큰 점은 선택월</span></div>'+
      '<div><span>과거 유사 국면</span>'+(info.nearest.length?info.nearest.map(t=>'<button data-kfmonth="'+t.month+'">'+t.month+'</button>').join(''):'<span>선행 구간 부족</span>')+'</div>'
    $('.kfBars').innerHTML=contributions(r)||note('입력 변수의 표준화 수치를 확인할 수 없습니다.')
    $('.kfInputs .kfNote').textContent=focus.month+' · 각 변수 Z × 25% · 필터 적용 전'
  }
  function repaint(){
    plot=trend(rawRows,d.filtered,market,state.mode,state.span,mini)
    const available=Math.max(rawRows.length,market.close.size)
    const spans=[12,24,0].filter(n=>n<available).map(n=>[n,n?n+'M':'전체'])
    $('[data-kfperiod]').innerHTML=buttons('kfperiod',spans,state.span)
    chart.innerHTML=plot.svg+'<div class="kfNote">'+plot.rows[0].month+' ~ '+plot.rows.at(-1).month+' · 지수 수준 · 한국주식데이터 / ECOS / OECD</div>'
    const svg=$('[data-kfplot=history]')
    const track=e=>{
      const rect=svg.getBoundingClientRect()
      const id=plot.pick((e.clientX-rect.left)/rect.width)
      if(id!==active)inspect(id)
    }
    svg.onpointermove=e=>{if(e.pointerType==='mouse')track(e)}
    svg.onclick=track
    svg.onkeydown=e=>{
      if(!['ArrowRight','ArrowLeft','Home','End'].includes(e.key))return
      e.preventDefault()
      inspect(e.key==='Home'?0:e.key==='End'?plot.rows.length-1:active+(e.key==='ArrowRight'?1:-1))
    }
    const id=plot.rows.findIndex(r=>r.month===chosen)
    inspect(id<0?plot.rows.length-1:id)
  }
  root.onclick=e=>{
    const el=e.target.closest('button')
    if(!el)return
    const {kfperiod,kfmode,kfsave,kfmonth}=el.dataset
    if(kfsave){
      const svg=$('[data-kfplot='+kfsave+']')
      if(!svg)return
      const name=state.mode==='kalman'?'칼만 · 기본':'원지수 · 비교'
      const caption=kfsave==='history'?'원지수(회색)와 칼만(청록) · 음영 '+name:name+' · 최근 12개월 이동 경로'
      download(svg,chosen,caption)
    }else if(kfmode){
      state.mode=kfmode
      root.querySelectorAll('[data-kfmode]').forEach(btn=>btn.setAttribute('aria-pressed',String(btn===el)))
      repaint()
    }else if(kfmonth){
      chosen=kfmonth
      state.span=0
      repaint()
    }else if(kfperiod){
      chosen=last.month
      state.span=Number(kfperiod)
      repaint()
    }
  }
  repaint()
  if(typeof ResizeObserver!=='undefined'){
    state.observer=new ResizeObserver(()=>{
      if(!root.isConnected){state.observer.disconnect();return}
      const small=chart.clientWidth<535
      if(chart.clientWidth&&mini!==small){mini=small;repaint()}
    })
    state.observer.observe(chart)
  }
  root.dataset.model=KR_KALMAN_ID
}
