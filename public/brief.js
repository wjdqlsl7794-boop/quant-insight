import {localRegime,phase,node,ranks,pct,factor,tint,spark} from './research.js'
import {readWeights,trailing} from './quant-stats.js'
import {readResearch} from './rotation-store.js'
import {trailingRank,spread,monthId} from './rotation.js'
const brief=document.getElementById('brief')

// Show 12 consecutive monthly observations of the measure in the headline.
// An absent month must not appear as a flat reading.
function trend(rows,measure){
  const last=rows.length
  if(last<12)return []
  const values=rows.slice(-12).map((row,i)=>measure(row,last-12+i+1))
  const months=rows.slice(-12).map(row=>monthId(row.month??row.date))
  return months.every((m,i)=>m===months[0]+i)?values:[]
}
function item(page,title,[name,detail,value,points,caption]){
  const a=node('a')
  a.href='/'+page+'.html'
  const label=node('small',title)
  const lead=node('strong',name)
  if(value)lead.append(node('b',value[0],tint(value[1])))
  a.append(label,lead,node('span',detail))
  if(points?.length){
    const chart=spark(points).querySelector('svg')
    if(chart){
      const box=node('div','','micro')
      box.title=caption+' · 최근 12개월'
      box.setAttribute('role','img')
      box.setAttribute('aria-label',box.title)
      box.append(chart)
      a.append(box)
    }
  }
  return a
}
async function update(){
  const series=localRegime(),current=series.at(-1)
  let style,leader
  try{
    const {indices}=await readResearch(['indices'])
    if(indices){
      const best=trailingRank(indices,3)[0]
      if(Number.isFinite(best?.value)){
        const {rows,benchmark}=indices
        style=[best.name,rows.at(-1).date+' · 코스피 대비',[pct(best.value,'%p'),best.value],
          trend(rows,(_,n)=>spread(rows.slice(0,n),best.id,benchmark,3)),best.name+' 3개월 초과수익률']
      }
    }
  }catch{}
  try{
    const {vw}=await readWeights()
    const stats=trailing(vw,3),top=ranks(stats)[0]
    if(top)leader=[factor[top],vw.at(-1).date+' · 롱숏 시가총액가중',[pct(stats[top]),stats[top]],
      trend(vw,(_,n)=>trailing(vw.slice(Math.max(0,n-3),n),3)[top]),factor[top]+' 3개월 롱숏']
  }catch{}
  brief.replaceChildren(
    item('regime','경기국면',current?[phase[current.regime]??'미판정',current.month+' · 국면 지수 '+current.level.toFixed(3),null,
      trend(series,row=>row.level),'미국 국면 지수']:['경기 사이클','미국 거시지표 11개 · 국면별 성과']),
    item('styles',style?'한국 스타일 3M 1위':'스타일 · ETF',style??['규모별 수익률','대형 · 중형 · 소형주와 ETF 비교']),
    item('factors',leader?'한국 팩터 3M 1위':'한국 팩터',leader??['롱숏 분석','시가총액가중 · 동일가중 비교']))
  show()
}
function show(){brief.hidden=location.protocol==='file:'||['#portfolio','#watch'].includes(location.hash)}
addEventListener('hashchange',show)
addEventListener('pageshow',e=>{if(e.persisted)update()})
update()
