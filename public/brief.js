import {localRegime,phase,node,ranks,pct,factor,tint} from './research.js'
import {readWeights,trailing} from './quant-stats.js'
import {readResearch} from './rotation-store.js'
import {trailingRank} from './rotation.js'
const brief=document.getElementById('brief')
async function update(){
  const current=localRegime().at(-1)
  let style,latest,top,stats
  try{
    const {indices}=await readResearch(['indices'])
    if(indices){
      const best=trailingRank(indices,3)[0]
      if(Number.isFinite(best?.value))style=[best.name+' '+pct(best.value,'%p'),indices.rows.at(-1).date+' · 코스피 대비',tint(best.value)]
    }
  }catch{}
  try{
    const {vw}=await readWeights()
    latest=vw.at(-1)
    stats=trailing(vw,3)
    top=ranks(stats)[0]
  }catch{}
  function item(page,title,[value,note,cls]){
    const a=node('a')
    a.href='/'+page+'.html'
    a.append(node('small',title+'　↗'),node('strong',value,cls),node('span',note))
    return a
  }
  brief.replaceChildren(
    item('regime','01　경기국면',current?[phase[current.regime]??'미판정',current.month+' · 국면 지수 '+current.level.toFixed(3)]:['경기 사이클','미국 거시지표 11개 · 국면별 성과']),
    item('styles','02　스타일 · ETF',style??['규모별 수익률','대형 · 중형 · 소형주와 ETF 비교']),
    item('factors','03　한국 팩터',top?[factor[top]+' '+pct(stats[top]),latest.date+' · 3M 롱숏 1위 · 시총가중',tint(stats[top])]:['롱숏 분석','시가총액가중 · 동일가중 비교']))
  if(style)brief.children[1].querySelector('small').textContent='02　한국 스타일 3M 1위　↗'
  show()
}
function show(){brief.hidden=location.protocol==='file:'||['#portfolio','#watch'].includes(location.hash)}
addEventListener('hashchange',show)
addEventListener('pageshow',e=>{if(e.persisted)update()})
update()
