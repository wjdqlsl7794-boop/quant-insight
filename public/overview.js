import {decisionModel} from './analysis-v6.js'
import {initial} from './initial-edition.js'
import {koreaModel,episodes} from './kr-model.js'
import {phases,stylePerformance,styleRows,publicPairs} from './style-math.js'
import {plot,sparkline,safe,percent,tone,buttons,signed} from './terminal-chart.js'

const root=document.querySelector('#overviewDesk')
let data=initial,weight='vw',term='1W',dirty=true
const styleName=w=>w==='vw'?'시가총액가중':'동일가중'
const value=r=>'<b class="'+tone(r)+'">'+percent(r)+'</b>'
function summary(m){
  const q=m.metrics
  const metric=(label,display,note,series,color)=>'<div><span>'+label+'</span><strong>'+display+'</strong>'+sparkline(series,color)+'<small>'+note+'</small></div>'
  const h=m.history.slice(-21)
  return '<div class="dailyStrip">'+[
    metric((weight==='vw'?'시총가중':'동일가중')+' 수익률',value(q[weight]),weight==='vw'?'동일가중 '+percent(q.ew):'시총가중 '+percent(q.vw),h.map(x=>x[weight]),'var(--phase-recovery)'),
    metric('상승 종목 비율',(q.breadth*100).toFixed(1)+'%','상승 '+q.up.toLocaleString()+' · 하락 '+q.down.toLocaleString(),h.map(x=>x.breadth),'var(--accent)'),
    metric('상위 10종목 비중',(q.top10*100).toFixed(1)+'%','제외 수익률 '+percent(q.exTop10),h.map(x=>x.top10),'var(--gold)'),
    metric('종목별 등락률 중앙값',value(q.median),'등락률 표준편차 '+(q.dispersion*100).toFixed(2)+'%',h.map(x=>x.median),'var(--purple)')
  ].join('')+'</div>'
}
function regime(m,label){
  const p=m?.series?.at(-1)
  if(!p)return '<p>'+label+' 공통 관측월 확인 중</p>'
  const duration=episodes(m.series).duration
  return '<div class="stage"><div><strong>'+label+'</strong><span>'+safe(p.month)+' 관측</span></div><div><strong class="'+safe(p.regime)+'">'+(phases[p.regime]||'경계')+'</strong> <b>'+signed(p.level,3)+'</b><span>전월차 '+signed(p.delta,3)+'</span></div><div class="stageBars">'+m.series.slice(-12).map(s=>'<i class="'+safe(s.regime)+'" title="'+safe(s.month)+' · '+(phases[s.regime]||'경계')+' '+signed(s.level,3)+'"></i>').join('')+'</div><small>최근 12개월　·　'+(duration?duration+'개월째':'국면 전환 경계')+'</small></div>'
}
const panel=(title,href,detail,body,cls='')=>'<section class="termCard '+cls+'"><div class="termHead"><h2>'+title+'</h2><a href="'+href+'">'+detail+' ↗</a></div>'+body+'</section>'
function performance(m){
  const stats=stylePerformance(m.styles,weight,term).filter(x=>x.id!=='market'&&Number.isFinite(x.values[term]))
  const max=Math.max(.001,...stats.map(x=>Math.abs(x.values[term])))
  const list=stats.slice(0,8).map((s,i)=>{
    const v=s.values[term]
    return '<div class="rankBar"><small>'+(i+1)+'</small><span>'+safe(s.label)+'</span><div><i class="'+tone(v)+'" style="'+(v<0?'right':'left')+':50%;width:'+Math.abs(v)/max*49+'%"></i></div>'+value(v)+'</div>'
  }).join('')
  return buttons('term',[['1D','1일'],['1W','1주'],['1M','1개월']],term)+'<div class="ranks">'+list+'</div><div class="termFoot">'+styleName(weight)+' · 기간 전체 관측 '+stats.length+'개 스타일</div>'
}
function factors(m){
  const pairs=publicPairs(m.styles,weight).filter(s=>s.rows.length>=5&&s.label!=='단기 반전')
  const data=pairs.map(s=>({label:s.label,r:s.rows.slice(-5).reduce((a,b)=>a*(1+b.r),1)-1,rows:s.rows})).sort((a,b)=>b.r-a.r)
  return '<div class="spreadList">'+data.map(s=>'<div><span>'+safe(s.label)+'</span>'+sparkline(s.rows.slice(-10).map(x=>x.r),'var(--muted)')+value(s.r)+'</div>').join('')+'</div><div class="termFoot">최근 5거래일 · 일별 매수군과 매도군 수익률 차이를 복리로 누적</div>'
}
function draw(){
  if(root.hidden||!dirty)return
  dirty=false
  const m=data.market,q=m.metrics
  const line=q.vw>0&&q.breadth>.5&&q.exTop10>0?'시총 상위 10종목을 제외해도 상승':q.vw<0&&q.breadth<.5?'하락 종목이 절반을 넘은 시장':q.vw>0&&q.breadth<.5?'시장 상승에도 하락 종목 우세':'시가총액과 종목별 등락 비교'
  const tick='<div class="overviewLine"><div><b>'+line+'</b><span>코스피·코스닥 '+q.n.toLocaleString()+'종목　·　'+safe(m.asOf)+' 종가'+(m.stale||data===initial||data.warning?'　·　지연 자료':'')+'</span></div>'+buttons('w',[['vw','시가총액가중'],['ew','동일가중']],weight)+'</div>'
  const workbench=root.querySelector('#v5Dashboard')||document.createElement('div')
  workbench.id='v5Dashboard'
  root.innerHTML=tick+summary(m)+'<div class="overviewGrid">'+
    panel('규모별 누적 수익률','/styles.html','스타일 분석','<div id="sizePlot"></div><div class="termFoot">'+styleName(weight)+' · 전일 시총 기준 3등분 · 종가 수익률 · 배당 제외</div>')+
    panel('경기국면','/regime.html','국면 분석',regime(decisionModel(data.macro),'한국 칼만')+regime(data.macro.us,'미국')+'<a class="labJump" href="/regime.html#performance">국면별 성과 비교 <b>동월 분석 →</b></a>')+
    panel('스타일 상대강도 · V4','/styles.html','전체 순위',performance(m))+
    panel('팩터 롱숏 · V4','/factors.html','독립 분석',factors(m))+
    '</div><div class="deskRead"><a href="/#market">시장 브리핑과 종목 탐색 →</a><span>전일 대비 지표는 각 공급원의 최종 거래일을 기준으로 합니다.</span></div>'+
    '<p class="termFoot">자료　한국주식데이터 · 금융위원회 공공데이터포털 · OECD · 한국은행 ECOS · FRED®　<a href="/data.html">관측일 및 출처 확인 ↗</a></p>'
  root.prepend(workbench)
  document.dispatchEvent(new CustomEvent('qp-dashboard',{detail:data}))
  const group=styleRows(m.styles,weight).filter(s=>['large','mid','small'].includes(s.id))
  const timeline=(group[0]?.rows||[]).map((x,i)=>({...x,values:group.map(s=>s.rows[i].r)}))
  const series=timeline.slice(timeline.findLastIndex(x=>!x.values.every(Number.isFinite))+1)
  plot(root.querySelector('#sizePlot'),series,group.map(s=>s.label),{id:'size-'+weight})
}
if(root&&location.protocol!=='file:'&&!location.pathname.startsWith('/admin')){
  root.addEventListener('click',e=>{
    const b=e.target.closest('[data-w],[data-term]')
    if(!b)return
    weight=b.dataset.w||weight;term=b.dataset.term||term;dirty=true;draw()
  })
  document.addEventListener('qp-edition',e=>{
    if(!e.detail?.market?.metrics)return
    if(e.detail.checkedAt!==data.checkedAt||e.detail.market.styles.length!==data.market.styles.length){
      data=e.detail;dirty=true;draw()
    }
  })
  window.addEventListener('hashchange',draw)
  draw()
}
