import {indexSet,matrix,forward,groups} from './lab-math.js'
import {decisionModel} from './analysis-v6.js'
import {koreaModel,episodes} from './kr-model.js'
import {initial} from './initial-edition.js'
import {phases,publicPairs,styleLabels,pairMetrics,monthlyStyles,styleRows} from './style-math.js'
import {plot,safe,percent,tone,buttons,signed} from './terminal-chart.js'
import {readWeights,closed} from './quant-stats.js'
import {readResearch} from './rotation-store.js'
import {sidePanel} from './rotation.js'
const $=s=>document.querySelector(s)
const finite=Number.isFinite
const root=$('#lab')
const labels={'MKT-RF':'시장 초과',SMB:'규모',HML:'가치',RMW:'수익성',CMA:'보수적 투자',MOM:'모멘텀'}
let data=initial,local={},ff={},source='index',lag=0,metric='mean',w='vw',asset='momentum',event='current',pair='규모',busy=false
const select=(name,list,current,label)=>'<select data-key="'+name+'" aria-label="'+label+'">'+Object.entries(list).map(([k,v])=>'<option value="'+safe(k)+'" '+(k===current?'selected':'')+'>'+safe(v)+'</option>').join('')+'</select>'
const table=(heading,rows,title)=>'<div class="scroll reportGrid"><table aria-label="'+safe(title)+'"><thead><tr>'+heading.map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'
const toggle=()=>buttons('weight',[['vw','시가총액가중'],['ew','동일가중']],w)
function panels(series){
  const out={}
  const raw=data.market.indexMonths?.length>=initial.market.indexMonths.length?data.market.indexMonths:initial.market.indexMonths
  const index=indexSet(raw)
  if(index)out.index={...index,label:'코스피·코스닥 전략',note:'두 지수의 월말 가격으로 다음 달 보유 시장을 정합니다. 강세는 과거 6개월 누적 수익률 상위 시장, 저변동은 12개월 월 수익률 표준편차 하위 시장입니다. 동률은 반반 배분합니다. 배당과 거래비용은 제외합니다.'}
  const add=(id,label,p,note,type='local')=>{
    if(!p?.rows?.length)return
    const complete=p.rows.filter((r,i)=>closed(r,i===p.rows.length-1)).map(r=>({...r,month:r.date.slice(0,7)}))
    const names=Object.fromEntries(p.list.filter(a=>complete.some(r=>finite(r[a.id]))).map(a=>[a.id,a.name]))
    const panel={label,names,rows:complete,benchmark:p.benchmark,note,type}
    if(Object.keys(names).length&&matrix(panel,series,lag).matched.length)out[id]=panel
  }
  if(local.indices)add('local','보관 스타일 지수',local.indices,'이 기기에 저장한 WMI·WISE·KRX 계열 지수의 공통 관측월입니다. 지수별 고유 가중 방식을 적용합니다.')
  if(local.dg)add('dg','보관 FnGuide 모멘텀',local.dg,'이 기기에 저장한 FnGuide 모멘텀과 코스피를 비교합니다.')
  if(local.portfolio?.rows)add('legs','보관 스타일 매수·매도군',sidePanel(local.portfolio.rows,w),'KoreaFactors 구성군 · 각 특성별 두 그룹의 개별 수익률입니다. 기기에 저장된 자료만 사용합니다.')
  if(ff?.[w])add('ff','보관 6팩터',{list:Object.entries(labels).map(([id,name])=>({id,name})),rows:ff[w]},'이 기기의 KoreaFactors 공표 수익률입니다. 시장 초과와 롱숏의 샤프지수는 월평균 ÷ 표본 표준편차 × √12로 계산하며 RF를 다시 차감하지 않습니다.','factor')
  const styles=styleRows(data.market.styles,w).map(s=>({...s,monthly:monthlyStyles(s.rows)})).filter(s=>s.monthly.length)
  const market=styles.find(s=>s.id==='market')
  if(market){
    const rows=market.monthly.map(r=>({date:r.date,complete:true,...Object.fromEntries(styles.map(s=>[s.id,s.monthly.find(t=>t.date===r.date)?.r]))}))
    add('price','국내 종목 스타일',{list:styles.filter(s=>s.id!=='market').map(s=>({id:s.id,name:s.label})),rows,benchmark:'market'},'전 거래일 시총으로 분류한 공개 종목 스타일입니다. 벤치마크는 동일 모집단의 전체 시장입니다.')
  }
  return out
}
function matrixBody(p,series,last){
  const stats={mean:'월평균',...(p.benchmark?{excess:'초과수익률'}:{}),hit:'적중률',sd:'월 변동성',...(p.type==='factor'?{sharpe:'연율 샤프'}:{}),se:'평균 표준오차',n:'표본 수'}
  if(!Object.hasOwn(stats,metric))metric='mean'
  const relative=metric==='excess',key=relative?'mean':metric
  const {keys,columns,matched}=matrix(p,series,lag,relative)
  const cols=columns.filter(c=>c.n)
  if(!cols.length)return '<p>국면과 수익률의 공통월이 없습니다.</p>'
  const now=cols.find(c=>c.id===last.regime)
  const ranking=[...keys].sort((a,b)=>now?now.stats[b].mean-now.stats[a].mean:0)
  const summary=now&&ranking.length>1?'<div class="readout">'+phases[last.regime]+' '+(lag?'다음 달':'동월')+' 평균　<strong>'+safe(p.names[ranking[0]])+' '+percent(now.stats[ranking[0]].mean)+'</strong>　/　'+safe(p.names[ranking.at(-1)])+' '+percent(now.stats[ranking.at(-1)].mean)+'　·　'+now.n+'개월'+(now.n<12?' · 표본이 적습니다':'')+'</div>':''
  const cell=(s)=>{
    const v=s[key]
    if(!finite(v))return '<span class="labCaption">표본 부족</span>'
    const centered=key==='hit'?v-.5:v,neutral=['sd','se','n'].includes(key)
    const style='background:color-mix(in srgb, var(--'+(neutral?'accent':centered<0?'down':'up')+') '+Math.min(39,Math.abs(centered)*(key==='hit'?115:key==='sharpe'?9:key==='n'?2:425))+'%, transparent)'
    const text=key==='n'?v:key==='sharpe'?signed(v):['sd','se','hit'].includes(key)?(v*100).toFixed(2)+'%':percent(v)+(relative?'p':'')
    return '<span class="labValue" style="'+style+'" title="월평균 '+percent(s.mean)+' · 적중 '+(s.hit*100).toFixed(1)+'% · '+s.n+'개월">'+text+'</span>'
  }
  const display=ranking.filter(k=>cols.some(c=>finite(c.stats[k][key])))
  const bench=source==='legs'?'시장 포트폴리오':source==='price'?'전체 시장':'코스피'
  const sheet=display.length?table(['전략 · '+stats[metric],...cols.map(c=>'<span class="'+(c.id===last.regime?'now':'')+'">'+phases[c.id]+' · '+c.n+'개월</span>')],display.map(k=>[safe(p.names[k]),...cols.map(c=>cell(c.stats[k]))]),'국면별 전략 성과'):'표본이 2개월 이상인 국면이 필요합니다.'
  return '<div class="labRow">'+select('metric',stats,metric,'통계 선택')+buttons('lag',[[0,'같은 달'],[1,'다음 달 · 사후']],lag)+'</div>'+summary+sheet+
    '<p class="labCaption">'+matched[0]+' ~ '+matched.at(-1)+' · 공통 '+matched.length+'개월 · '+(relative?bench+' 대비 월별 차이 · ':'')+'적중률은 양의 수익률 비중입니다. 표준오차는 월 표본 표준편차 ÷ √N으로 자기상관을 조정하지 않았습니다.</p>'
}
function explorer(p,series,last){
  const signals=[['semiYoY','반도체 수출지수 전년비','개선','둔화'],['ktb3','국고채 3년 금리','상승','하락'],['fx20','원·달러 20관측일','상승','하락']]
  const options={current:'최근 국면 · '+(phases[last.regime]||'경계'),...phases}
  const filters={current:r=>r.regime===last.regime&&!!last.regime}
  for(const k of groups)filters[k]=r=>r.regime===k
  for(const [id,label,up,down] of signals)for(const d of [1,-1]){
    const test=r=>r.signals?.[id]===d
    if(series.some(test)){options[id+d]=label+' '+(d>0?up:down);filters[id+d]=test}
  }
  if(!filters[event])event='current'
  if(!Object.hasOwn(p.names,asset))asset=Object.keys(p.names)[0]
  const showBench=p.benchmark&&asset!==p.benchmark
  const ref=(p.names[p.benchmark]|| (source==='price'?'전체 시장':source==='legs'?'시장':'코스피'))
  const rows=[1,3,6].flatMap(n=>{
    const f=forward(p,series,filters[event],asset,n)
    if(!f)return []
    return [[n+'M',f.n+'회',percent(f.mean),percent(f.median),(f.hit*100).toFixed(1)+'%',...(showBench?[percent(f.bench),percent(f.excess)+'p']:[]),percent(f.dd)]]
  })
  return '<div class="labRow">'+select('event',options,event,'역사적 조건')+select('asset',p.names,asset,'분석 대상')+'</div>'+
    (rows.length?table(['이후','표본','평균','중앙값','상승 비율',...(showBench?[ref,'초과']:[]),'최악 낙폭'],rows,'관측월 이후 조건부 수익률'):'<p>이 조건 이후 완결된 월 수익률이 없습니다.</p>')+
    '<p class="labCaption">조건월 다음 달부터 복리 누적합니다. 최악 낙폭은 각 구간의 월말 자산가치 기준 최대낙폭 중 최저값입니다. 구간은 중첩될 수 있습니다. '+(Object.keys(options).length<11?'검증된 변화 이력이 있는 조건만 표시합니다.':'')+'</p>'
}
function draw(){
  const kr=decisionModel(data.macro),series=kr?.series||[],last=series.at(-1)
  if(!last){root.textContent='한국 국면 기준월을 확인 중입니다.';return}
  const all=panels(series)
  const p=Object.hasOwn(all,source)?all[source]:all.index
  if(!p){root.textContent='두 시장의 공통 이력이 필요합니다.';return}
  if(!all[source])source='index'
  const near=episodes(series),pairs=publicPairs(data.market.styles,w)
  const active=pairs.find(x=>x.label===pair)||pairs[0]
  const available=Object.fromEntries(Object.entries(all).map(([k,v])=>[k,v.label]))
  const panel=(id,title,caption,content)=>'<section class="termCard" id="'+id+'"><div class="termHead"><h2>'+title+'</h2><span>'+safe(caption)+'</span></div>'+content+'</section>'
  const header='<div class="labRow labSources">'+select('source',available,source,'비교 자료')+(['price','legs','ff'].includes(source)?toggle():'')+'</div>'
  const footer='<p class="labCaption">'+safe(p.note)+' 한국 칼만 · 월말 기준 최신 개정치로 계산한 사후 통계입니다. 발표 시점의 투자 가능 성과를 의미하지 않습니다.</p>'
  const info=near.nearest.map(x=>safe(x.month)).join(' · ')
  root.innerHTML=panel('matrix','한국 국면별 성과 · 사후 분석',last.month+' · '+(phases[last.regime]||'경계')+' '+near.duration+'개월째',header+matrixBody(p,series,last)+footer+
     '<p class="labCaption">'+(info?'지수 수준과 전월차가 비슷했던 이전 국면　'+info+'　':'')+(!all.price?'종목별 스타일은 완결월이 부족해 일별 비교에서 제공합니다. ':'')+'보관 자료는 이 브라우저에 유효한 공통월이 있을 때만 선택할 수 있습니다.</p>')+
     panel('conditions','조건부 수익률',p.label,explorer(p,series,last))+
     (active?panel('pairs','팩터 페어 비교','QuantPort · 가격 기반',
       '<div class="labRow">'+select('pair',Object.fromEntries(pairs.map(x=>[x.label,styleLabels[x.long]+' 매수 · '+styleLabels[x.short]+' 매도'])),active.label,'팩터 페어')+toggle()+'</div><div id="pairPlot"></div><div class="labCaption">전체 '+active.rows.length+'거래일 · 롱숏 최대낙폭 '+percent(pairMetrics(active.rows).mdd)+' · 숏 바스켓은 매도 전 기초군 수익률입니다. 거래비용과 대차료는 제외합니다.</div>'):'')
  if(active)plot($('#pairPlot'),active.rows.map(r=>({...r,values:[r.r,r.long,r.short]})),['롱숏',styleLabels[active.long],styleLabels[active.short]],{id:'pair-'+w,days:0})
}
root.onchange=e=>{
  const k=e.target.dataset.key,v=e.target.value
  if(k==='metric')metric=v
  if(k==='event')event=v
  if(k==='asset')asset=v
  if(k==='source'){source=v;metric='mean'}
  if(k==='pair')pair=v
  draw()
}
root.onclick=e=>{
  const b=e.target.closest('[data-weight],[data-lag]')
  if(!b)return
  if(b.dataset.weight)w=b.dataset.weight
  if(b.dataset.lag)lag=+b.dataset.lag
  draw()
}
async function load(){
  if(busy)return
  busy=true
  $('#progress').textContent='확인 중 · 저장본'
  try{
    const r=await fetch('/api/research',{credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(150000)})
    if(!r.ok)throw Error()
    const x=await r.json()
    if(koreaModel(x.macro)?.series?.at(-1)?.month>=koreaModel(initial.macro).series.at(-1).month&&x.market.asOf>=initial.market.asOf){
      data=x
      $('#progress').textContent='관측 '+koreaModel(x.macro).series.at(-1).month+' · 종가 '+x.market.asOf
      draw()
    }else throw Error()
  }catch{$('#progress').textContent='최근 검증본 · '+data.market.asOf}
  finally{busy=false}
}
$('#refresh').onclick=load
draw()
Promise.all([readResearch().catch(()=>({})),readWeights().catch(()=>({}))]).then(([a,b])=>{local=a||{};ff=b||{};draw()})
load()
