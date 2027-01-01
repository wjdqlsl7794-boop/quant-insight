import {phaseKeys,panels,segments,summary,growth,rankRun} from './episode-math.js'
import {kalmanSeries} from './kalman.js'
import {phases} from './style-math.js'
import {readResearch} from './rotation-store.js'
import {readWeights} from './quant-stats.js'
import {plot,percent,safe,signed,tone,buttons} from './terminal-chart.js'
const fmt=(v,k)=>!Number.isFinite(v)?'<small>N/A</small>':k==='n'?String(v):['ir','sharpe'].includes(k)?signed(v):percent(v)+(k==='excess'?'p':'')
const color=k=>'var(--phase-'+k.toLowerCase()+')'
const phase=k=>'<span class="epPhase" style="color:'+color(k)+'">'+phases[k]+'</span>'
const cell=(v,k,title='')=>'<span title="'+safe(title)+'" class="epCell '+tone(v)+'" style="background:color-mix(in srgb,currentColor '+Math.min(22,Math.abs(v||0)*(['sharpe','ir'].includes(k)?6:360))+'%,transparent)">'+fmt(v,k)+'</span>'
const table=(name,h,b)=>'<div class="epScroll"><table aria-label="'+safe(name)+'"><thead><tr>'+h.map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+b.map(r=>'<tr>'+r.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'
const select=(key,list,pick,label)=>'<label>'+label+'<select data-ep="'+key+'">'+list.map(([k,v])=>'<option value="'+safe(k)+'" '+(k===pick?'selected':'')+'>'+safe(v)+'</option>').join('')+'</select></label>'
const section=(name,title,subtitle,html)=>'<section id="'+name+'" class="termCard"><div class="epHead"><h2>'+title+'</h2><span>'+subtitle+'</span></div>'+html+'</section>'
const stats={mean:'월평균 절대',excess:'월평균 초과',sharpe:'샤프',ir:'IR',worst:'최악 MDD',avgDD:'평균 MDD',n:'표본 수'}
const benchKeys=['excess','ir']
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
function matrix(g,all,bench,rf,metric,latest){
  const groups=phaseKeys.map(k=>[k,all.filter(r=>r.regime===k)]).filter(x=>x[1].length)
  const factor=g.list[0].spread
  if(factor&&benchKeys.includes(metric))return '<p class="epNote">'+g.name+'은 시장 초과 또는 무자본 매수·매도 수익률입니다. 주가지수 대비 초과수익과 IR은 적용하지 않습니다.</p>'
  const ranked=g.list.map(a=>({a,b:Object.fromEntries(groups.map(([k,r])=>[k,summary(r,a,bench,rf)]))}))
  const val=s=>s?.[metric]
  const rows=ranked.filter(o=>Object.values(o.b).some(x=>Number.isFinite(val(x))))
  if(!rows.length)return '<p class="epNote">'+g.name+' · '+(metric==='sharpe'&&!factor&&!rf.size?'같은 월의 무위험수익률이 필요합니다.':'해당 지표의 유효 표본이 부족합니다.')+'</p>'
  rows.sort((a,b)=>(val(b.b[latest])??-Infinity)-(val(a.b[latest])??-Infinity))
  const hdr=groups.map(([k,g])=>phase(k)+' · '+g.reduce((n,x)=>n+x.rows.length,0)+'개월')
  return '<div class="epHead"><h3>'+g.name+'</h3><small>'+g.label+'</small></div>'+table(g.name,[stats[metric],...hdr],rows.map(({a,b})=>[safe(a.name),...groups.map(([k])=>{
    const o=b[k],m=benchKeys.includes(metric)?o.nExcess:metric==='sharpe'?o.nSharpe:o.n
    const tip=m+'개월 · MDD 유효 구간 '+o.paths+'개 · 평균 표준오차 '+fmt(o.se,'mean').replace(/<[^>]*>/g,'')
    return metric==='n'?String(m):cell(val(o),metric,tip)
  })]))
}
const detailTable=(run,g,b,rf,order)=>{
  const ranked=rankRun(run,g,b,rf)
  if(!ranked.length)return ''
  const spread=g.list[0].spread
  const ordered=[...ranked].sort((x,y)=>((y[order]??y.total)-(x[order]??x.total)))
  const rank=(a,key)=>ranked.filter(x=>x[key]>a[key]).length+1
  const fmtRank=(a,key)=>Number.isFinite(a[key])?rank(a,key)+'위 · '+fmt(a[key],key==='activeTotal'?'excess':'total'):'N/A'
  return '<h3>'+g.name+'</h3>'+table(g.name+' 구간별 순위',['대상','누적 순위',...spread?[]:['누적 초과 순위'],'월평균','샤프',...spread?[]:['IR'],'MDD','월수'],ordered.map(a=>[safe(a.name),fmtRank(a,'total'),...spread?[]:[fmtRank(a,'activeTotal')],fmt(a.mean),fmt(a.sharpe,'sharpe'),...spread?[]:[fmt(a.ir,'ir')],fmt(a.worst),a.n]))
}
const memo=new WeakMap()
const local=()=>Promise.all([readResearch(['indices','dg','portfolio']).catch(()=>({})),readWeights().catch(()=>({}))])
export function renderHistory(root,data,raw){
  if(!root||!raw?.length)return
  const state=memo.get(root)??{model:'raw',w:'vw',metric:'mean',group:'',factor:'',bench:'kospi',order:'total',from:'',to:'',focus:'',period:''}
  memo.set(root,state)
  const version=Symbol()
  state.version=version
  function draw(){
    const history=state.model==='raw'?raw:kalmanSeries(raw)
    const rows=history.filter(x=>(!state.from||x.month>=state.from)&&(!state.to||x.month<=state.to))
    const runs=segments(rows),last=runs.at(-1)
    const {groups,bm,rf}=panels(data,state.bundle||{},state.weights||{},state.w)
    const benchmark=bm.find(b=>b.id===state.bench)
    const b=benchmark?.values||new Map(),styles=groups.filter(x=>!x.list[0].spread),factors=groups.filter(x=>x.list[0].spread)
    const pick=(list,key)=>list.find(x=>x.id===state[key])||list[0]
    const group=pick(styles,'group'),factor=pick(factors,'factor')
    const range=[[ '', '전체' ],...history.map(x=>[x.month,monthName(x.month)])]
    const filters='<div class="epForm">'+select('model',[['raw','한국 원지수 · 기준'],['kalman','한국 칼만 · 연구']],state.model,'국면')+select('from',range,state.from,'시작월')+select('to',range,state.to,'종료월')+select('bench',bm.map(x=>[x.id,x.name]),state.bench,'벤치마크')+select('w',[['vw','시가총액가중'],['ew','동일가중']],state.w,'구성군·팩터')+'</div>'
    if(!last||!group){root.innerHTML=section('history','한국 국면 연표','사후 분석',filters+'<p>분류된 공통월이 있는 기간을 선택하세요.</p>');return}
    const key=state.focus||last.regime
    const periods=runs.filter(g=>g.regime===key).reverse()
    const current=periods.find(r=>r.start===state.period)||periods[0]
    const keys=list=>list.map(x=>[x.id,x.name])
    const selected=select('group',keys(styles),group.id,'스타일 · 시장')+(factor?select('factor',keys(factors),factor.id,'팩터'):'')
    const msg=group.id==='index'?'두 시장 간 비교입니다. 종목 스타일은 온전한 월이 쌓인 뒤 표시합니다.':'지수 고유 가중은 전환 대상에서 제외합니다.'
    const body='<div class="epForm">'+selected+'</div>'+buttons('stat',Object.entries(stats),state.metric)+matrix(group,runs,b,rf,state.metric,last.regime)+
      (factor?matrix(factor,runs,b,rf,state.metric,last.regime):'<p class="epNote">자체 롱숏의 월별 표본이 부족합니다. <a href="/factors.html">기기에 보관한 6팩터 확인 →</a></p>')+
      '<p class="epNote">'+msg+' 분류와 수익률은 같은 달에 연결합니다. 샤프와 IR은 연율, MDD는 2개월 이상 완결된 연속 구간 기준입니다. '+(!rf.size?'기기 보관 RF가 없어 지수 샤프를 산출하지 않습니다. ':'')+'<a href="/methodology.html#metrics">산출 기준과 한계 ↗</a></p>'
    let breakdown=buttons('phase',phaseKeys.map(k=>[k,phases[k]]),key),plotData=null
    if(current){
      const label=group.id==='index'?'시장 전략':'스타일'
      const top=(r,g)=>rankRun(r,g,b,rf)[0]
      const winner=o=>o?safe(o.name)+' '+fmt(o.total):'표본 부족'
      breakdown+=table('연속 발생 구간',['기간 · 선택','월수','코스피','최고 '+label,benchmark.name+' 대비',...factor?['최고 팩터']:[]],periods.map(r=>{
        const best=top(r,group)
        return [anchor(r,(r===current?'● ':'')+term(r)),r.rows.length,fmt(growth(r.rows.map(o=>bm[0].values.get(o.month)))),winner(best),fmt(best?.activeTotal,'excess'),...factor?[winner(top(r,factor))]:[]]
      }))
      const g=current,rank=rankRun(g,group,b,rf),ff=rankRun(g,factor,b,rf)
      const signals=g.rows[0]?.z&&g.rows.at(-1)?.z?g.rows:raw.filter(x=>x.month>=g.start&&x.month<=g.end)
      const prev=raw.find(x=>serialMonth(x.month)===serialMonth(g.start)-1)
      const end=signals.at(-1)
      breakdown+='<div id="epDetails" class="epHead"><h3>'+phase(key)+'　'+term(g)+'</h3>'+select('order',[['total','절대수익률순'],['activeTotal','초과수익률순']],state.order,'정렬')+'</div>'
      if(prev?.z&&end?.z)breakdown+='<div class="epSignals">'+['OECD CLI','코스피 수익률','반도체 수출 전년비','장단기 금리 차'].map((n,i)=>'<div>'+n+'<strong>'+signed(prev.z[i])+' → '+signed(end.z[i])+'</strong></div>').join('')+'</div><p class="epNote">구간 직전월부터 종료월까지 원지수 입력의 표준점수 변화</p>'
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
    if(['model','from','to'].includes(k)){state.period='';state.focus=''}
    draw()
  }
  root.onclick=e=>{
    const el=e.target.closest('button')
    if(!el)return
    const {period,phase,stat}=el.dataset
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
  if(!state.loaded)local().then(([a,b])=>{
    if(state.version!==version)return
    state.bundle=a;state.weights=b;state.loaded=true;draw()
    if(['#history','#performance','#periods'].includes(location.hash))root.querySelector(location.hash)?.scrollIntoView()
  })
}
