import {phaseKeys,panels,segments,summary,growth,rankRun,checkedStudy} from './episode-math.js'
import {sampleBand} from './analysis-v6.js'
import {loadHistory} from './price-cache.js'
import {kalmanSeries} from './kalman.js'
import {phases} from './style-math.js'
import {readResearch} from './rotation-store.js'
import {readWeights} from './quant-stats.js'
import {plot,percent,safe,signed,tone,buttons} from './terminal-chart.js'
const fmt=(v,k)=>!Number.isFinite(v)?'<small>N/A</small>':['n','episodes'].includes(k)?String(v):['beat','hit'].includes(k)?(100*v).toFixed(1)+'%':['ir','sharpe'].includes(k)?signed(v):percent(v)+(['excess','sensitivity'].includes(k)?'p':'')
const color=k=>'var(--phase-'+k.toLowerCase()+')'
const phase=k=>'<span class="epPhase" style="color:'+color(k)+'">'+phases[k]+'</span>'
const cell=(v,k,title='')=>'<span title="'+safe(title)+'" class="epCell '+tone(v)+'" style="background:color-mix(in srgb,currentColor '+Math.min(22,Math.abs(v||0)*(['sharpe','ir'].includes(k)?6:360))+'%,transparent)">'+fmt(v,k)+'</span>'
const table=(name,h,b)=>'<div class="epScroll"><table aria-label="'+safe(name)+'"><thead><tr>'+h.map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+b.map(r=>'<tr>'+r.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'
const select=(key,list,pick,label)=>'<label>'+label+'<select data-ep="'+key+'">'+list.map(([k,v])=>'<option value="'+safe(k)+'" '+(k===pick?'selected':'')+'>'+safe(v)+'</option>').join('')+'</select></label>'
const section=(name,title,subtitle,html)=>'<section id="'+name+'" class="termCard"><div class="epHead"><h2>'+title+'</h2><span>'+subtitle+'</span></div>'+html+'</section>'
const stats={both:'절대 · 초과',mean:'월평균 절대',excess:'월평균 초과',sharpe:'샤프',ir:'IR',worst:'최악 MDD',avgDD:'평균 MDD',hit:'상승 확률',beat:'초과 달성률',sd:'표준편차',se:'표준오차',episodes:'발생 구간 수',sensitivity:'국면 민감도',n:'표본 수'}
const benchKeys=['excess','ir','beat']
const anchor=(r,txt)=>'<button data-period="'+r.start+'" title="해당 구간 보기">'+txt+'</button>'
const monthName=m=>m.replace('-','.')
const term=r=>r.start===r.end?monthName(r.start):monthName(r.start)+' ~ '+monthName(r.end)
const hist=(rows,runs,active)=>{
  const groups=new Map(runs.flatMap(r=>r.rows.map(d=>[d.month,r])))
  const years=[...new Set(rows.map(r=>r.month.slice(0,4)))]
  const months=Array.from({length:12},(_,i)=>String(i+1).padStart(2,'0'))
  const strip='<div class="epStrip" aria-label="월별 국면">'+rows.map(d=>{
    const r=groups.get(d.month)
    return r?'<button data-period="'+r.start+'" aria-label="'+d.month+' '+phases[r.regime]+'" style="background:'+color(r.regime)+'" title="'+d.month+' · '+phases[r.regime]+' · '+signed(d.level,3)+'"></button>':'<i></i>'
  }).join('')+'</div>'
  return strip+'<div class="epLegend">'+phaseKeys.map(k=>phase(k)+' '+rows.filter(x=>x.regime===k).length+'개월').join('　')+'</div>'+
    '<div class="epGrid">'+table('연도별 동월 국면',['연도',...months.map(m=>+m+'월')],years.map(y=>[y,...months.map(m=>{
      const key=y+'-'+m,run=groups.get(key)
      if(!run)return rows.some(d=>d.month===key)?'<small>경계</small>':'<small>범위 밖</small>'
      return '<button class="'+(active===run.start?'epActive':'')+'" style="color:'+color(run.regime)+'" data-period="'+run.start+'" title="'+key+' · 지수 '+signed(rows.find(d=>d.month===key).level,3)+'">'+phases[run.regime]+'</button>'
    })]))+'</div>'
}
const note=s=>'<p class="epNote">'+s+'</p>'
const valid=Number.isFinite
const formatBand=n=>'<span class="epBand '+(n<12?'epShort':'')+'">'+n+'개월 · '+sampleBand(n)+'</span>'
const displayCount=(o,k)=>benchKeys.includes(k)?o.nExcess:k==='sharpe'?o.nSharpe:o.n
function matrix(g,all,bench,rf,metric,latest,bmName,by){
  const groups=phaseKeys.map(k=>[k,all.filter(r=>r.regime===k)]).filter(x=>x[1].length)
  const spread=g.list[0].spread
  const head='<div class="epHead"><h3>'+safe(g.name)+'</h3><small>'+safe(g.label)+'</small></div>'
  if(spread&&benchKeys.includes(metric))return head+note('시장 초과와 매수·매도 스프레드에는 주가지수 대비 초과수익률, 초과 달성률 및 IR을 적용하지 않습니다.')
  const ranked=g.list.map(a=>{
    const overall=summary(all,a,bench,rf)
    const b=Object.fromEntries(groups.map(([k,r])=>{
      const x=summary(r,a,bench,rf)
      return [k,{...x,sensitivity:valid(x.mean)&&valid(overall.mean)&&groups.length>1&&overall.n>x.n?x.mean-overall.mean:null}]
    }))
    return {a,b}
  })
  const key=metric==='both'?'mean':metric
  const val=s=>s?.[key]
  const rows=ranked.filter(o=>Object.values(o.b).some(x=>valid(val(x))))
  if(!rows.length)return head+note((key==='sharpe'&&!spread&&!rf.size?'같은 월의 무위험수익률이 필요합니다.':'선택 지표의 유효 표본이 부족합니다.')+' 표본 수에서 공통 관측월을 확인하세요.')
  rows.sort((a,b)=>(val(b.b[latest])??-Infinity)-(val(a.b[latest])??-Infinity))
  const combined=metric==='both'&&!spread
  const hdr=groups.map(([k])=>{
    const counts=rows.map(o=>displayCount(o.b[k],key)),lo=Math.min(...counts),hi=Math.max(...counts)
    return phase(k)+'<br>'+(lo===hi?formatBand(lo):'<span class="epBand">'+lo+'~'+hi+'개월 · 셀별 표본</span>')
  })
  const title=combined?'절대 · '+bmName+' 대비':stats[key]
  const sortKey=combined&&by==='excess'?'excess':key
  const header=hdr.map((h,j)=>'<th scope="col" data-sort-label="'+phases[groups[j][0]]+'">'+h+'</th>').join('')
  return head+'<div class="epScroll"><table data-phase-grid data-sortable aria-label="'+safe(g.name+' · '+stats[sortKey])+'"><thead><tr><th data-fixed>'+safe(title)+'</th>'+header+'</tr></thead><tbody>'+rows.map(({a,b})=>'<tr><td>'+safe(a.name)+'</td>'+groups.map(([k])=>{
    const o=b[k],m=displayCount(o,key)
    const td=html=>'<td data-value="'+(valid(o[sortKey])?o[sortKey]:'')+'">'+html+'</td>'
    const tip=o.episodes+'구간 · '+m+'개월 · '+sampleBand(m)+' · MDD 유효 구간 '+o.paths+'개 · 표준오차 '+(valid(o.se)?percent(o.se):'N/A')
    const warn=rows.some(r=>displayCount(r.b[k],key)!==m)?'<br>'+formatBand(m):''
    if(key==='n')return td(String(m)+warn)
    const alt=combined?'<span class="epRelative">'+fmt(o.excess,'excess')+(o.nExcess!==m?' ('+o.nExcess+'개월)':'')+'</span>':''
    return td(cell(val(o),key,tip)+alt+warn)
  }).join('')+'</tr>').join('')+'</tbody></table></div>'+(key==='sensitivity'?note('민감도는 각 국면 월평균에서 같은 대상의 전체 분석 기간 월평균을 차감한 값입니다.'):key==='se'?note('월수익률 표본 표준편차를 표본 수의 제곱근으로 나눈 값입니다. 자기상관을 보정하지 않았습니다.'):'')
}
const svgText=(x,y,v,anchor='middle',c='var(--muted)')=>'<text x="'+x+'" y="'+y+'" fill="'+c+'" text-anchor="'+anchor+'">'+safe(v)+'</text>'
const graph=(id,title,svg,info)=>'<div class="epGraphic"><div class="epHead"><h3>'+title+'</h3><button data-export-ep="'+id+'" aria-label="'+title+' SVG 저장">SVG ↓</button></div>'+
  '<svg viewBox="0 0 446 246" role="img" class="epSvg" data-ep-svg="'+id+'" aria-label="'+safe(title+' · '+info)+'">'+svg+'</svg></div>'
const gridLine=(x,y,x1,y1,ink='var(--line)')=>'<line x1="'+x+'" x2="'+x1+'" y1="'+y+'" y2="'+y1+'" stroke="'+ink+'"/>'
const tick=v=>(100*v).toFixed(1)+'%'
function boxPlot(points,info){
  const lo=Math.min(0,...points.map(x=>x.quantiles[0])),hi=Math.max(.0001,...points.map(x=>x.quantiles[4]))
  const x=v=>62+(v-lo)/(hi-lo)*350
  let svg=''
  for(let i=0;i<=4;i++){
    const q=lo+(hi-lo)*i/4
    svg+=gridLine(x(q),21,x(q),200)+svgText(x(q),221,tick(q))
  }
  svg+=gridLine(x(0),20,x(0),200,'var(--quiet)')
  for(const [i,o] of points.entries()){
    const [a,b,m,c,d]=o.quantiles.map(x),y=21+(i+.5)*175/points.length,ink=color(o.phase)
    svg+=svgText(46,y+5,phases[o.phase],'end',ink)+'<g><title>'+phases[o.phase]+' · '+o.quantiles.map(tick).join(' / ')+'</title>'+
      gridLine(a,y,d,y,ink)+gridLine(a,y-6,a,y+6,ink)+gridLine(d,y-6,d,y+6,ink)+
      '<rect x="'+b+'" y="'+(y-9)+'" width="'+(c-b)+'" height="18" fill="'+ink+'" opacity=".55"/>'+
      gridLine(m,y-11,m,y+11,'var(--ink)')+'</g>'
  }
  return graph('distribution','월수익률 분포',svg,info)
}
function scatter(points,info){
  const sample=points.filter(o=>valid(o.sd))
  if(!sample.length)return ''
  const hi=Math.max(.0001,...sample.map(x=>x.mean))*1.18,lo=Math.min(0,...sample.map(x=>x.mean))*1.18
  const max=Math.max(.0001,...sample.map(x=>x.sd))*1.14
  const x=v=>59+351*v/max,y=v=>193-(v-lo)*159/(hi-lo)
  let svg=svgText(15,14,'월평균 수익률','start')+svgText(428,240,'월 변동성','end')
  for(let i=0;i<=4;i++){
    const q=lo+(hi-lo)*i/4,z=max*i/4
    svg+=gridLine(x(0),y(q),x(max),y(q))+svgText(50,y(q)+4,tick(q),'end')+
      gridLine(x(z),y(lo),x(z),y(hi))+svgText(x(z),213,tick(z))
  }
  svg+=gridLine(x(0),y(0),x(max),y(0),'var(--quiet)')
  const placed=[]
  for(const o of sample){
    const cx=x(o.sd),cy=y(o.mean),ink=color(o.phase)
    const ax=cx>360?cx-25:cx+25
    const ay=[4,-12,20,-28,36].map(d=>cy+d).find(a=>a>20&&a<200&&placed.every(([x,y])=>Math.abs(x-ax)>32||Math.abs(y-a)>15))
    svg+='<circle cx="'+cx+'" cy="'+cy+'" r="5" fill="'+ink+'" stroke="var(--card)"><title>'+phases[o.phase]+' · 변동성 '+tick(o.sd)+' · 월평균 '+tick(o.mean)+'</title></circle>'
    if(valid(ay)){placed.push([ax,ay]);svg+=svgText(ax,ay,phases[o.phase],'middle',ink)}
  }
  return graph('scatter','위험 대비 수익률',svg,info)
}
function compareSeries(list,state,runs,b,rf,benchmark){
  const choices=list.filter(Boolean).flatMap(g=>g.list.map(a=>({a,g,id:g.id+'-'+a.id})))
  const selected=choices.find(x=>x.id===state.asset)||choices[0]
  const {a,g,id}=selected
  const byPhase=phaseKeys.map(k=>({phase:k,...summary(runs.filter(r=>r.regime===k),a,b,rf)})).filter(x=>x.n)
  const selectAsset=select('asset',choices.map(x=>[x.id,x.a.name+' · '+x.g.name]),id,'분포 비교')
  if(!byPhase.length)return selectAsset+note('선택한 기간에 해당 대상의 공통 관측월이 없습니다.')
  const active=runs.flatMap(r=>r.rows).filter(r=>a.values.has(r.month))
  const info=a.name+' · '+active[0].month+' ~ '+active.at(-1).month+' · '+(a.spread?'스프레드':benchmark+' 비교')+' · '+g.name
  return '<div class="epForm">'+selectAsset+'</div>'+note(safe(info))+
    '<div class="epGraphics">'+boxPlot(byPhase,info)+scatter(byPhase,info)+'</div>'+
    note('가로선은 최솟값과 최댓값, 상자는 25~75분위, 세로선은 중앙값입니다. 산점도는 2개월 이상 관측된 국면의 월 표준편차와 월평균을 비교합니다.')+
    '<details><summary>국면별 분포와 관측 수</summary>'+table('국면별 월수익률 분포',['국면','월평균','변동성','최소','25%','중앙값','75%','최대','표본'],byPhase.map(o=>[phase(o.phase),fmt(o.mean),fmt(o.sd),...o.quantiles.map(q=>fmt(q)),formatBand(o.n)]))+'</details>'
}
function saveGraph(svg){
  if(!svg)return
  const style=getComputedStyle(document.documentElement)
  const src='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 296" width="960" height="592" font-family="sans-serif" font-size="12" stroke="none" fill="none"><rect width="480" height="296" fill="var(--card)"/>'+
    svgText(12,23,svg.getAttribute('aria-label'),'start','var(--ink)')+'<g transform="translate(15 36)">'+svg.innerHTML+'</g></svg>'
  const markup=src.replace(/var\((--[a-z-]+)\)/g,(_,k)=>style.getPropertyValue(k).trim())
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([markup],{type:'image/svg+xml'}))
  a.download='QuantPort-'+svg.dataset.epSvg+'.svg'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
const detailTable=(run,g,b,rf,order)=>{
  const ranked=rankRun(run,g,b,rf)
  if(!ranked.length)return g?note(safe(g.name)+' · 해당 구간 전체를 관측한 대상이 없습니다.'):''
  const spread=g.list[0].spread
  const ordered=[...ranked].sort((x,y)=>((y[order]??y.total)-(x[order]??x.total)))
  const rank=(a,key)=>ranked.filter(x=>valid(x[key])&&x[key]>a[key]+1e-12).length+1
  const fmtRank=(a,key)=>Number.isFinite(a[key])?rank(a,key)+'위 · '+fmt(a[key],key==='activeTotal'?'excess':'total'):'N/A'
  return '<h3>'+g.name+'</h3>'+table(g.name+' 구간별 순위',['대상','누적 순위',...spread?[]:['누적 초과 순위'],'월평균',...spread?[]:['월평균 초과'],'샤프',...spread?[]:['IR'],'MDD','월수'],ordered.map(a=>[safe(a.name),fmtRank(a,'total'),...spread?[]:[fmtRank(a,'activeTotal')],fmt(a.mean),...spread?[]:[fmt(a.excess,'excess')],fmt(a.sharpe,'sharpe'),...spread?[]:[fmt(a.ir,'ir')],fmt(a.worst),a.n]))
}
const memo=new WeakMap()
const local=()=>Promise.all([readResearch(['indices','dg','portfolio']).catch(()=>({})),readWeights().catch(()=>({}))])
export function renderHistory(root,data,raw){
  if(!root||!raw?.length)return
  const state=memo.get(root)??{model:'kalman',by:'mean',w:'ew',metric:'both',asset:'',group:'study',factor:'studyPairs',bench:'kospi',order:'total',from:'',to:'',focus:'',period:''}
  memo.set(root,state)
  const version=Symbol()
  state.version=version
  function draw(){
    const history=state.model==='raw'?raw:kalmanSeries(raw)
    const rows=history.filter(x=>(!state.from||x.month>=state.from)&&(!state.to||x.month<=state.to))
    const runs=segments(rows),last=runs.at(-1)
    const archive=state.origin==='archive'
    let result,warning=''
    if(archive){
      try{result=panels(data,state.bundle||{},state.weights||{},state.w,state.study)}
      catch{warning='기기 보관본을 확인할 수 없어 공개 데이터로 표시합니다. '}
    }
    const {groups,bm,rf}=result||panels(data,{},{},state.w,state.study)
    const benchmark=bm.find(b=>b.id===state.bench)||bm[0]
    const b=benchmark?.values||new Map(),styles=groups.filter(x=>!x.list[0].spread),factors=groups.filter(x=>x.list[0].spread)
    const pick=(list,key)=>list.find(x=>x.id===state[key])||
      list.find(x=>!['style','legs','official','study','studyPairs'].includes(x.id)&&x.list.some(a=>rows.some(r=>r.regime&&a.values.has(r.month))))||list[0]
    const group=pick(styles,'group'),factor=pick(factors,'factor')
    const range=[[ '', '전체' ],...history.map(x=>[x.month,monthName(x.month)])]
    const filters='<div class="epForm">'+select('model',[['raw','한국 원지수 · 비교'],['kalman','한국 칼만 · 기본']],state.model,'국면')+select('from',range,state.from,'시작월')+select('to',range,state.to,'종료월')+select('bench',bm.map(x=>[x.id,x.name]),state.bench,'벤치마크')+select('w',[['vw','시가총액가중'],['ew','동일가중']],state.w,'구성군·팩터')+'</div>'
    if(!last||!group||!benchmark){root.innerHTML=section('history','한국 국면 연표','사후 분석',filters+'<p>분류된 공통월이 있는 기간을 선택하세요.</p>');return}
    const key=state.focus||last.regime
    const periods=runs.filter(g=>g.regime===key).reverse()
    const current=periods.find(r=>r.start===state.period)||periods[0]
    const keys=list=>list.map(x=>[x.id,x.name])
    const origin=state.archived?select('origin',[['public','공개 데이터'],['archive','기기 보관본 포함 · 비공개']],archive?'archive':'public','자료 범위'):''
    const selected=origin+select('group',keys(styles),group.id,'스타일 · 시장')+(factor?select('factor',keys(factors),factor.id,'팩터'):'')
    const studying=group.id==='study'||factor?.id==='studyPairs'
    const registry=state.study?(studying?'장기 연구는 현재 구성 종목을 과거까지 추적해 생존편향이 있습니다. 미수정 종가·동일가중 기준이며 실거래를 전제하지 않습니다.':
      state.w==='ew'?'스타일·팩터 선택에서 현재 표본 장기 연구를 볼 수 있습니다.':'장기 연구는 구성군·팩터에서 동일가중을 선택하면 확인할 수 있습니다.'):''
    const market=group.id==='index'?'두 시장의 지수 전략입니다. ':''
    const stock=groups.find(x=>x.id==='price')
    const available=stock?.list.some(a=>rows.some(r=>r.regime&&a.values.has(r.month)))
    const pending=available||studying?'':'일별 시세 기반 전종목 스타일은 국면과 겹치는 완결월이 0개입니다. 시세 '+safe(data.market?.asOf||'기준일 확인 중')+' · 직전 및 다음 거래월이 있는 전체 월만 반영합니다. '
    const body='<div class="epForm">'+selected+'</div>'+
      (warning||pending||registry?note(warning+market+pending+registry):'')+
      buttons('stat',Object.entries(stats),state.metric)+
      (state.metric==='both'?'<div class="epForm">'+select('by',[['mean','절대수익률'],['excess','초과수익률']],state.by,'국면 열 정렬')+'<small>열을 누르면 내림차순 → 오름차순 → 기본순 · 롱숏은 스프레드 기준</small></div>':'')+
      matrix(group,runs,b,rf,state.metric,last.regime,benchmark.name,state.by)+
      (factor?matrix(factor,runs,b,rf,state.metric,last.regime,benchmark.name):note('월별 롱숏 표본이 없습니다.'))+
      note('12개월 미만은 표본 부족, 12~35개월은 제한적 연구입니다. 발생 구간은 관측월이 있는 연속 국면 단위로 셉니다. 같은 달의 확정 자료를 연결한 사후 분석입니다. '+benchmark.name+' 대비 월간 차이를 사용하며 표본 수는 통계적 유의성을 보장하지 않습니다.')+
      note('샤프는 같은 월의 '+(rf.size?'기기 보관 RF를 차감합니다.':'RF가 없어 매수 전략에 표시하지 않습니다.')+' 롱숏은 0을 기준으로 합니다. 샤프와 IR은 월평균을 표본 표준편차로 나눈 뒤 √12를 곱합니다. MDD는 2개월 이상 연속 구간 기준입니다. <a href="/methodology.html#metrics">산출 기준과 한계 ↗</a>')+
      compareSeries([group,factor],state,runs,b,rf,benchmark.name)
    let breakdown=buttons('phase',phaseKeys.map(k=>[k,phases[k]]),key),plotData=null
    if(current){
      const label=group.id==='index'?'시장 전략':'스타일'
      const top=(r,g)=>rankRun(r,g,b,rf)[0]
      const winner=o=>o?safe(o.name)+' '+fmt(o.total):'표본 부족'
      breakdown+=table('연속 발생 구간',['기간 · 선택','월수','코스피','최고 '+label,benchmark.name+' 대비',...factor?[factor.id==='official'?'최고 팩터':'최고 스프레드']:[]],periods.map(r=>{
        const best=top(r,group)
        return [anchor(r,(r===current?'● ':'')+term(r)),r.rows.length,fmt(growth(r.rows.map(o=>bm[0].values.get(o.month)))),winner(best),fmt(best?.activeTotal,'excess'),...factor?[winner(top(r,factor))]:[]]
      }))
      const g=current,rank=rankRun(g,group,b,rf),ff=rankRun(g,factor,b,rf)
      const signals=g.rows[0]?.z&&g.rows.at(-1)?.z?g.rows:raw.filter(x=>x.month>=g.start&&x.month<=g.end)
      const prev=raw.find(x=>serialMonth(x.month)===serialMonth(g.start)-1)
      const end=signals.at(-1)
      breakdown+='<div id="epDetails" class="epHead"><h3>'+phase(key)+'　'+term(g)+'</h3>'+select('order',[['total','절대수익률순'],['activeTotal','초과수익률순']],state.order,'정렬')+'</div>'
      if(rank.length){
        const column=(label,a)=>'<div><h4>'+label+'</h4>'+a.map(t=>'<span>'+safe(t.name)+'<b class="'+tone(t.total)+'">'+fmt(t.total)+'</b></span>').join('')+'</div>'
        const n=Math.min(3,rank.length)
        breakdown+='<div class="epRanks">'+column('상위 '+n,rank.slice(0,n))+column('하위 '+n,rank.slice(-n).reverse())+'</div>'+
          note(safe(group.name)+' · 구간 누적 기준 · '+rank.length+'개 비교'+(rank.length<2*n?' · 상하위 중복 가능':'')+' · '+formatBand(g.rows.length))
      }
      if(prev?.z&&end?.z)breakdown+='<div class="epSignals">'+['OECD CLI','코스피 수익률','반도체 수출금액지수 전년비','장단기 금리 차'].map((n,i)=>'<div>'+n+'<strong>'+signed(prev.z[i])+' → '+signed(end.z[i])+'</strong></div>').join('')+'</div><p class="epNote">구간 직전월부터 종료월까지 원지수 입력의 표준점수 변화</p>'
      const lines=[...rank.slice(0,2),...ff.slice(0,1)].filter(o=>o.id!==benchmark.id)
      if(g.rows.every(x=>b.has(x.month)))lines.push(benchmark)
      if(lines.length&&g.rows.length>1){
        const r=g.rows.map((x,i)=>({date:x.month,baseDate:i?g.rows[i-1].month:prev?.month||'시작',values:lines.map(a=>a.values.get(x.month))}))
        if(r.every(t=>t.values.every(v=>Number.isFinite(v)&&v>-1))){plotData=[r,lines.map(a=>a.name)];breakdown+='<div id="epPlot"></div>'}
      }
      breakdown+=detailTable(g,group,b,rf,state.order)+detailTable(g,factor,b,rf,'total')+'<p class="epNote">누적 순위는 구간 전체를 관측한 대상만 비교합니다. 누적 초과는 두 복리수익률의 차이입니다. 1개월 위험 통계와 분모가 0인 통계는 N/A입니다. 배당은 원천 정의를 따르며 비용·대차료를 추가 반영하지 않았습니다.</p>'
    }else breakdown+='<p>선택 기간에 발생한 구간이 없습니다.</p>'
    const quilt=runs.toReversed().map(r=>[anchor(r,term(r)),phase(r.regime),...rankRun(r,group,b,rf).slice(0,3).map(a=>'<span class="epTile '+tone(a.total)+'">'+safe(a.name)+' '+fmt(a.total)+'</span>')])
    const tiles=quilt.filter(x=>x.length>2),n=Math.min(3,group.list.length)
    const quiltTable=tiles.length?'<details><summary>전체 구간별 상위 '+n+'개 순위</summary>'+table('연속 국면별 성과 순위',['기간','국면',...['1위','2위','3위'].slice(0,n)],tiles.map(r=>[...r,...Array(2+n-r.length).fill('표본 부족')]))+'</details>':''
    root.innerHTML=section('history','한국 국면 연표',runs.length+'개 구간 · 월을 누르면 상세 분석으로 이동',filters+hist(rows,runs,current?.start))+
      section('performance','국면별 동월 성과',phase(last.regime)+' · '+last.end+'까지',body)+section('periods','연속 구간별 성과','구간 누적 · 실제 경로',breakdown+quiltTable)
    if(plotData)plot(root.querySelector('#epPlot'),...plotData,{days:0,unit:'개월',intervals:[0],id:'phase-'+current.start})
  }
  const serialMonth=s=>Number(s.slice(0,4))*12+Number(s.slice(5))
  root.onchange=e=>{
    const k=e.target.dataset.ep
    if(!k)return
    state[k]=e.target.value
    if(['group','factor','w','origin'].includes(k))state.asset=''
    if(k==='group'&&state.group==='study')state.factor='studyPairs'
    if(k==='factor'&&state.factor==='studyPairs')state.group='study'
    if(k==='w'&&state.w==='ew'&&!state.group&&!state.factor){state.group='study';state.factor='studyPairs'}
    if(k==='w'&&state.w==='vw'){
      if(state.group==='study')state.group=''
      if(state.factor==='studyPairs')state.factor=''
    }
    if(k==='origin')state.group=state.factor=''
    if(['model','from','to'].includes(k)){state.period='';state.focus=''}
    draw()
  }
  root.onclick=e=>{
    const el=e.target.closest('button')
    if(!el)return
    const {period,phase,stat}=el.dataset
    if(el.dataset.exportEp){
      saveGraph(root.querySelector('svg[data-ep-svg="'+el.dataset.exportEp+'"]'))
      return
    }
    if(period){
      const rows=state.model==='raw'?raw:kalmanSeries(raw)
      state.focus=rows.find(r=>r.month===period)?.regime||'';state.period=period
    }else if(phase){state.focus=phase;state.period=''}
    else if(stat)state.metric=stat
    else return
    draw()
    if(period)root.querySelector('#periods')?.scrollIntoView({block:'start'})
  }
  draw()
  if(typeof location!=='undefined'&&['#history','#performance','#periods'].includes(location.hash))root.querySelector(location.hash)?.scrollIntoView()
  if(!state.loaded)local().then(([a,b])=>{
    if(state.version!==version)return
    state.bundle=a;state.weights=b;state.loaded=true
    state.archived=!!(a?.indices||a?.portfolio||a?.dg||b?.vw?.length||b?.ew?.length)
    if(state.archived)draw()
  })
  if(!state.study)loadHistory().catch(()=>null).then(snapshot=>{
    if(state.version!==version)return
    state.study=checkedStudy(snapshot?.study)
    if(state.study)draw()
  })
}
