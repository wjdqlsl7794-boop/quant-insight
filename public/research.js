import {drilldown} from './leg-view.js'
import {readResearch} from './rotation-store.js'
import {FACTORS} from './factor-stats.js'
import {trailing,byRegime,readWeights} from './quant-stats.js'
import {fitModel} from './regime-model.js'

export const horizons=[1,3,6,12]
export const phase={Recovery:'회복',Expansion:'확장',Slowdown:'둔화',Contraction:'수축'}
export const factor={'MKT-RF':'시장 초과',SMB:'규모 효과',HML:'가치 효과',RMW:'고수익성',CMA:'보수적 투자',MOM:'가격 모멘텀'}
const legs={'MKT-RF':'시장 − RF',SMB:'소형 − 대형',HML:'가치 − 성장',RMW:'고수익성 − 저수익성',CMA:'저투자 − 고투자',MOM:'강세 − 약세'}
export const pct=(v,unit='%',signed=true)=>Number.isFinite(v)?(signed&&v>0?'+':'')+(100*v).toFixed(2)+unit:'표본 부족'
export const difference=(a,b)=>[a,b].every(Number.isFinite)?a-b:null
export const tint=n=>n>0?'up':n<0?'down':''
export const node=(tag,text='',cls='')=>{
  const e=document.createElement(tag)
  if (text!==null) e.textContent=text
  if(cls) e.className=cls
  return e
}
export function link(href,label) {
  const a=node('a',label,'ref')
  a.href=href
  return a
}
export function group(entries,current,select,label){
  const box=node('div','','tabs deskTabs')
  box.setAttribute('role','group')
  box.setAttribute('aria-label',label)
  for(const [key,text] of entries){
    const b=node('button',text)
    b.setAttribute('aria-pressed',String(current===key))
    b.onclick=()=>select(key)
    box.append(b)
  }
  return box
}
export function head(title,...right) {
  const h=node('div','','row sectionHead')
  h.append(node('h2',title),...right)
  return h
}
export function nameCell(label,detail){
  const td=node('td',label)
  if(detail)td.append(node('small',detail))
  return td
}
export function cell(n,unit='%',strength=0,neutral=0){
  const td=node('td',pct(n,unit,neutral===0),Number.isFinite(n)?tint(n-neutral):'')
  if(strength && Number.isFinite(n)){
    const alpha=Math.min(.32,Math.abs(n-neutral)*strength)
    td.style.backgroundColor='rgba('+(n>neutral?'238,65,75':'47,118,240')+','+alpha+')'
  }
  return td
}
export function grid(title,columns,rows,focus=-1){
  const scroll=node('div','','scroll reportGrid')
  const t=node('table')
  t.setAttribute('aria-label',title)
  const header=t.createTHead().insertRow(),body=t.createTBody()
  columns.forEach((title,i)=>{
    const th=node('th',title,i===focus?'focusCol':'')
    th.scope='col'
    header.append(th)
  })
  for(const row of rows){
    const tr=body.insertRow()
    for(const value of row)tr.append(value instanceof HTMLElement?value:node('td',value??'관측 부족'))
  }
  // Omit horizons where no observation exists. Never hide a genuine zero, link or graph.
  if(rows.length){
    const omitted=[]
    for(let i=columns.length-1;i>=1;i--){
      const cells=[...body.rows].map(row=>row.cells[i])
      const missing=td=>td&&!td.querySelector('button,a,svg,img')&&/^(?:표본 부족|추이 부족|관측 부족|공통월 없음|N\/A|[–—-])?$/.test(td.textContent.trim())
      if(cells.every(missing)){
        omitted.unshift(columns[i]);header.cells[i].remove();cells.forEach(td=>td.remove())
      }else for(const td of cells.filter(missing)){td.textContent='관측 부족';td.classList.add('missing')}
    }
    if(omitted.length){
      const note=node('p','공통 관측치가 부족한 항목　'+omitted.join(' · '),'fine pad')
      if(header.cells.length===1){scroll.append(note);return scroll}
      scroll.append(t,note)
      return scroll
    }
  }
  scroll.append(t)
  return scroll
}
export function spark(values){
  const td=node('td','','spark')
  if(values.length<2||!values.every(Number.isFinite))return node('td','추이 부족','missing')
  const lo=Math.min(...values),hi=Math.max(...values)
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
  svg.setAttribute('viewBox','0 0 94 28')
  svg.setAttribute('aria-hidden','true')
  const line=document.createElementNS(svg.namespaceURI,'polyline')
  const y=v=>hi===lo?14:24-(v-lo)/(hi-lo)*20
  const origin=document.createElementNS(svg.namespaceURI,'line')
  origin.setAttribute('x1','2')
  origin.setAttribute('x2','91')
  origin.setAttribute('y1',y(values[0]))
  origin.setAttribute('y2',y(values[0]))
  origin.setAttribute('stroke','var(--quiet)')
  origin.setAttribute('stroke-width','1')
  origin.setAttribute('stroke-dasharray','2 3')
  origin.setAttribute('opacity','.6')
  line.setAttribute('stroke','var(--chart-ink,#344e91)')
  line.setAttribute('stroke-width','1.8')
  line.setAttribute('points',values.map((v,i)=>(2+i*89/(values.length-1))+','+y(v)).join(' '))
  const dot=document.createElementNS(svg.namespaceURI,'circle')
  dot.setAttribute('cx','91');dot.setAttribute('cy',y(values.at(-1)));dot.setAttribute('r','2.5')
  dot.setAttribute('fill','var(--accent)')
  dot.setAttribute('stroke','var(--card)')
  dot.setAttribute('stroke-width','1')
  svg.append(origin,line,dot)
  td.append(svg)
  return td
}
export function cards(items){
  const bar=node('div','','ribbon')
  for(const [title,value,note,cls=''] of items){
    const box=node('div')
    box.append(node('small',title),node('strong',value,cls),node('span',note))
    bar.append(box)
  }
  return bar
}
export function localRegime(){
  try{return fitModel(JSON.parse(localStorage.getItem('quantport.macro.model-b.v1')||'[]')).series}
  catch{return []}
}
export function ranks(values,codes=FACTORS.slice(1)){
  return codes.filter(c=>Number.isFinite(values[c])).sort((a,b)=>values[b]-values[a])
}
export function wealth(rows,c,n=12){
  if(rows.length<n)return []
  const line=[1]
  for(const row of rows.slice(-n)){
    if(!Number.isFinite(row[c]))return []
    line.push(line.at(-1)*(1+row[c]))
  }
  return line
}

function condition(panel,rows,series,weight){
  const last=series.at(-1)
  if(!last || !rows?.length){
    const p=node('p','','pad fine')
    p.append(!last?'국면별 성과를 보려면 월별 거시지표를 가져오세요.　':'국면별 성과를 보려면 월별 팩터 자료가 필요합니다.　',
      !last?link('/regime.html','국면으로 이동 →'):link('/factors.html','팩터로 이동 →'))
    panel.replaceChildren(head('국면별 한국 팩터 성과'),p)
    return
  }
  let lag=1,stat='mean'
  function draw(){
    const data=byRegime(rows,series,lag),keys=Object.keys(phase)
    const align=group([[1,'다음 달'],[0,'같은 달']],lag,k=>{lag=k;draw()},'국면 기준월과 성과월')
    const metric=group([['mean','월평균'],['hit','적중률'],['sd','월 변동성']],stat,k=>{stat=k;draw()},'국면 통계')
    const cols=keys.map(k=>phase[k]+' · '+data[k].SMB.n+'개월')
    const table=grid('국면별 수익률과 적중률',['팩터',...cols],FACTORS.map(c=>[
      nameCell(factor[c],legs[c]),...keys.map(k=>{
        const v=data[k][c]
        const td=stat==='sd'?node('td',pct(v.sd,'%',false)):cell(v[stat],'%',stat==='mean'?11:1.4,stat==='mean'?0:.5)
        td.title='평균 '+pct(v.mean)+' · 적중 '+pct(v.hit,'%',false)+' · 월 변동성 '+pct(v.sd,'%',false)
        return td
      })
    ]),last.regime?1+keys.indexOf(last.regime):-1)
    const leaders=node('div','','leaders')
    for(const key of keys){
      const g=data[key]
      const best=ranks(Object.fromEntries(FACTORS.map(c=>[c,g[c].mean])))[0]
      const box=node('div','',key===last.regime?'now':'')
      box.append(node('small',phase[key]+(key===last.regime?'　최근 판정':'')),
        node('strong',best?factor[best]+'  '+pct(g[best].mean):'표본 부족'),
        node('span',best?'적중 '+pct(g[best].hit,'%',false)+' · '+g[best].n+'개월':'공통월 없음'))
      leaders.append(box)
    }
    panel.replaceChildren(head('국면별 한국 팩터 성과',align,metric),node('p','롱숏 월평균 1위  ·  '+weight+'  /  '+last.month+' 판정 기준','minor'),leaders,table,
      node('p','미국 국면과 한국 '+(lag?'다음 달':'같은 달')+' 수익률의 공통 표본입니다. 적중률은 양수인 달의 비율입니다. 전체 표본으로 재산출한 국면을 사용해 당시 매매 성과와 다를 수 있습니다.','fine pad'))
  }
  draw()
}
const weights=[['vw','시가총액가중'],['ew','동일가중']]
export async function regimeDesk(root,series){
  const token=Symbol()
  root.requestToken=token
  if(!series.length){root.replaceChildren();return}
  const pair=await readWeights().catch(()=>null)
  if(root.requestToken!==token)return
  function render(w){
    const panel=node('section','','panel')
    const control=head('국면과 팩터',group(weights,w,render,'가중 방식'))
    control.classList.add('tools')
    root.replaceChildren(control,panel)
    condition(panel,pair?.[w],series,weights.find(([k])=>k===w)[1])
  }
  render('vw')
}
export function factorDesk(root){
  let period=3
  return function update(pair,w,change){
    const rows=pair?.[w]??[]
    const control=head('한국 팩터 롱숏',group(weights,w,change,'가중 방식'))
    control.classList.add('tools')
    root.replaceChildren(control)
    if(!rows.length){
      root.append(node('p','월별 '+weights.find(([k])=>k===w)[1]+' 자료를 가져오면 기간별 비교를 볼 수 있습니다.','fine'))
      return
    }
    const series=localRegime(),last=series.at(-1)
    const stats=Object.fromEntries(horizons.map(n=>[n,trailing(rows,n)]))
    const board=node('section','','panel'),cond=node('section','','panel'),parts=node('div')
    const files=readResearch(['portfolio','quintile']).catch(()=>null)
    root.append(board,parts,cond)
    function draw(){
      const vw=trailing(pair.vw,period),ew=trailing(pair.ew,period)
      const matched=pair.vw.at(-1)?.date===pair.ew.at(-1)?.date
      const values=stats[period],sorted=ranks(values),best=sorted[0],worst=sorted.at(-1)
      const title=period+'M',caption=rows.at(-1).date
      const tiles=cards([
        ['미국 경기국면',phase[last?.regime]??'미판정',last?.month??'거시지표 필요'],
        [title+' 롱숏 1위',best?factor[best]+' '+pct(values[best]):'표본 부족',best?legs[best]:'표본 부족',tint(values[best])],
        [title+' 롱숏 최하위',worst?factor[worst]+' '+pct(values[worst]):'표본 부족',worst?legs[worst]:'표본 부족',tint(values[worst])],
        ['플러스 팩터',sorted.length?sorted.filter(c=>values[c]>0).length+' / '+sorted.length:'표본 부족',caption+' · 시장 제외']
      ])
      const order=[...sorted,...FACTORS.filter(c=>c!=='MKT-RF'&&!sorted.includes(c)),'MKT-RF']
      const table=grid('팩터 수익률 비교',['팩터 · 롱 − 숏','12M 추이',...horizons.map(n=>n+'M'),title+' 시총',title+' 동일', '동일 − 시총'],order.map(c=>[
        nameCell(factor[c],legs[c]),spark(Number.isFinite(stats[12][c])?wealth(rows,c):[]),
        ...horizons.map(n=>cell(stats[n][c],'%',n===period?2.8:0)),cell(matched?vw[c]:null),cell(matched?ew[c]:null),
        cell(matched?difference(ew[c],vw[c]):null,'%p',2.2)
      ]),2+horizons.indexOf(period))
      files.then(v=>{if(parts.isConnected)drilldown(parts,v,pair,w,period)})
      board.replaceChildren(tiles,head('기간별 복리 수익률',group(horizons.map(n=>[n,n+'M']),period,n=>{period=n;draw()},'순위와 가중 비교 기간')),table,
        node('p','KoreaFactors  ·  '+caption+'까지 월별 공표값 기준, 최근 월은 잠정치일 수 있습니다. 가중 비교는 기준일이 일치할 때만 표시합니다. 시장 초과는 두 가중 방식에 공통이며 RF를 다시 빼지 않습니다.','fine pad'))
    }
    draw()
    condition(cond,rows,series,weights.find(([k])=>k===w)[1])
  }
}
