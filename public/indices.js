import {weighting,legWeights,blockedWeight,concentrationOf,researchWeight,driftReport} from './basket-v8.js'
import {loadPrices,loadHistory} from './price-cache.js'
import {buildTape} from './stock-engine.js'
import {definitionsV6} from './screen-v6.js'
import {indexDesk,indexFamily,indexVersion,costStudy,performance} from './index-v6.js'
import {safe,percent,signed,tone,plot,sparkline} from './terminal-chart.js'

const root=document.getElementById('indices'),badge=document.getElementById('progress')
const query=new URLSearchParams(location.search)
const state={id:query.get('factor')||'composite',w:null,frequency:1,start:20,top:0,slippage:0,loan:0}
if(!indexFamily.some(x=>x.id===state.id))state.id='composite'
const defaultWeight=()=>researchWeight(indexFamily.find(x=>x.id===state.id))
state.w=['cap10','cap5','ew','vw'].includes(query.get('w'))?query.get('w'):defaultWeight()
const finite=Number.isFinite
const pp=x=>signed(100*x)+'%p'
const fraction=x=>(100*x).toFixed(2)+'%'
const bp=x=>signed(10000*x)+'bp'
const fmt=x=>x.toLocaleString('ko-KR',{minimumFractionDigits:2,maximumFractionDigits:2})
const num=(v,f=percent,t=true)=>finite(v)?'<span class="'+(t?tone(v):'')+'">'+f(v)+'</span>':'<span class="na">N/A</span>'
const td=(x,f,t)=>'<td data-value="'+(finite(x)?x:'')+'">'+num(x,f,t)+'</td>'
const at=(a,days)=>a?.level&&a.rows.length>=days?a.level/(a.rows.at(-days-1)?.level??1000)-1:null
const block=(title,caption,html)=>'<section class="termCard"><div class="termHead"><h2>'+title+'</h2><small>'+caption+'</small></div>'+html+'</section>'
const table=(id,labels,body)=>'<div class="reportGrid"><table id="'+id+'" data-sortable><thead><tr>'+labels.map(s=>'<th scope="col">'+safe(s)+'</th>').join('')+'</tr></thead><tbody>'+body+'</tbody></table></div>'
const select=(key,label,items)=>'<label>'+label+'<select data-option="'+key+'">'+items.map(([k,n])=>'<option value="'+safe(k)+'" '+(state[key]===k?'selected':'')+'>'+safe(n)+'</option>').join('')+'</select></label>'
const card=(label,value,sub)=>'<div><span>'+label+'</span><strong>'+value+'</strong><small>'+sub+'</small></div>'
const worst=path=>Math.min(...path.rows.map(r=>r.drawdown))
const note=x=>'<p class="ixNotice">'+safe(x)+'</p>'
const closed=paths=>paths.every(x=>x.level)
let tape,desk,stale,financeReady
function correlation(x,y){
  const a=x.rows,b=y.rows
  if(!closed([x,y])||a.length<5||a.length!==b.length||a.some((r,i)=>r.date!==b[i].date))return null
  const center=rows=>{
    const mu=rows.reduce((s,x)=>s+x.r,0)/rows.length
    return rows.map(r=>r.r-mu)
  }
  const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0)
  const u=center(a),v=center(b),den=Math.sqrt(dot(u,u)*dot(v,v))
  return den>1e-14?dot(u,v)/den:null
}
function matrix(paths){
  const rows=paths.filter(p=>p.idx.factor!=='all'&&p.idx.size===undefined&&p.level)
  if(rows.length<2||rows[0].rows.length<5)return ''
  return block('스타일 간 상관관계','공통 '+rows[0].rows.length+'거래일 · 일별 가격수익률 · 단기 탐색',
    table('ixCorr',['스타일',...rows.map(x=>x.idx.name.slice(3))],rows.map(x=>'<tr><td>'+x.idx.name+'</td>'+rows.map(y=>{
      const r=correlation(x,y)
      return '<td data-value="'+(r??'')+'" style="background:color-mix(in srgb,var(--'+(r>0?'up':'down')+') '+Math.round(Math.abs(r||0)*27)+'%,var(--card))">'+num(r,x=>x.toFixed(2),false)+'</td>'
    }).join('')+'</tr>').join('')))
}
function directory(family){
  const fields=['지수','분류','가중 기준','편입 수','적격 시총 비중','지수값','1D','1W','1M','누적','코스피 대비','MDD','상태']
  const rows=family.map(x=>{
    const {idx,level}=x
    const stats=level?performance(x.rows):null
    return '<tr data-active="'+(state.id===idx.id)+'"><td><button class="ixPick" data-index="'+idx.id+'">'+idx.name+'</button></td><td>'+idx.group+'</td><td>'+weighting[x.w]+'</td>'+
      td(x.count,String,false)+td(x.share,fraction,false)+td(level,fmt,false)+td(at(x,1))+td(at(x,5))+td(at(x,21))+td(stats?.total)+td(stats?.excess,pp)+td(stats?.mdd)+
      '<td>'+safe(level?'연구용':x.stopped+' · '+x.reason)+'</td></tr>'
  })
  return block('지수별 성과',family.filter(x=>x.level).length+'개 완결 / '+family.length+'개 설계 · 지수명 선택 시 상세 전환',
    table('ixFamily',fields,rows.join(''))+'<p>시총 비중은 최근 선정 시점의 전체 적격 시총 대비 비중입니다. 누적과 MDD는 선택한 기준일부터 계산합니다. 1주 5일, 1개월 21일입니다. 더 긴 기간은 관측이 쌓이면 표시합니다.</p>')
}
function weightComparison(run){
  const rows=['cap10','cap5','vw','ew'].map(w=>{
    const path=run({w}),item=driftReport(path)
    const title='<tr><td>'+weighting[w]+(w===state.w?' · 선택':'')+'</td>'
    const risk=item?costStudy(path,null,{cost:10,slippage:state.slippage}):null
    return title+'<td>'+safe(item?item.name:path.reason||'원장 미완결')+'</td>'+
      td(item?.initial,fraction,false)+td(item?.before,fraction,false)+td(item?.drift,pp)+td(item?.close,fraction,false)+
      td(item?.hhi,x=>x.toFixed(4),false)+td(item?.effective,fmt,false)+td(item?.turnover,fraction,false)+
      td(path.level?path.level/1000-1:null)+td(risk?.total)+'</tr>'
  })
  return block('가중 방식별 집중도와 성과','동일 선정일·편입군 · 각 방식의 평가 직전 최대 비중 종목',
    table('ixWeights',['가중 방식','최대 종목 · 상태','최근 편입','평가 직전','비중 변화','평가 종가','HHI','유효 수','매매 비중','누적','비용 차감'],rows.join(''))+
    '<p>직전 비중은 평가일 손익에 적용한 비중입니다. 최근 편입과 평가 종가 열은 같은 종목을 추적합니다. 상한은 편입·정기 교체 때만 적용하며 이후 가격 변화로 초과할 수 있습니다. HHI와 유효 종목 수는 직전 비중 기준입니다. 비용 차감은 최초 진입부터 편도 10bp와 설정 슬리피지 '+state.slippage+'bp를 적용하며 만기 청산은 제외합니다.</p>')
}
function sensitivity(path,short){
  const test=(a,b,cost)=>a?.level&&(!b||b.level)?costStudy(a,b,{...state,cost}):null
  if(!path.level)return ''
  const body=[0,10,25,50].map(c=>{
    const result=test(path,null,c),pair=short?test(path,short,c):null
    return '<tr><td>'+c+'bp</td>'+td(result.total)+td(result.excess,pp)+td(result.mdd)+td(result.turnover,fraction,false)+
      (short?td(pair?.total)+td(pair?.mdd)+td(pair?.turnover,fraction,false):'')+'</tr>'
  }).join('')
  return block('비용 민감도','최초 진입 포함 · 만기 청산 제외',
    '<div class="ixCost">'+select('slippage','편도 슬리피지',[[0,'0bp'],[2,'2bp'],[5,'5bp'],[10,'10bp']])+
    (short?select('loan','연 대차료',[[0,'0%'],[1,'1%'],[3,'3%'],[5,'5%']]):'')+'</div>'+
    table('ixFee',['편도 비용','매수 순수익','코스피 대비','매수 MDD','매매 비중',...(short?['롱숏 순수익','롱숏 MDD','양방향 매매 비중']:[])],body)+
    '<p>매매 비중은 편입·편출 절대 비중 변화의 합입니다. 비용과 슬리피지는 매매 비중에, 대차료는 실제 경과일에 적용합니다. 세금·공매도 가능성·시장 충격을 확인하지 않은 가정별 비교입니다.</p>')
}
function buckets(groups){
  if(!groups.length)return ''
  if(!groups.some(g=>g.rows.length))return ''
  const ok=closed(groups)
  const hits=ok?groups.slice(1).filter((x,i)=>groups[i].level>=x.level).length:null
  const pair=groups[0].level&&groups[4].level?costStudy(groups[0],groups[4]):null
  const sold=groups[4].level?performance(groups[4].rows.map(x=>({r:-x.r,bm:0}))):null
  const cards=groups.map((x,i)=>'<tr><td>Q'+(i+1)+' 매수</td>'+td(x.count,String,false)+td(at(x,1))+td(at(x,5))+td(x.level?x.level/1000-1:null)+td(x.level?worst(x):null)+'<td>'+safe(x.reason||'연구용')+'</td></tr>').join('')
  const extra=(label,row)=>'<tr><td>'+label+'</td>'+td(null)+td(row?.rows.at(-1)?.r)+td(row?.rows.length>=5?performance(row.rows.slice(-5)).total:null)+td(row?.total)+td(row?.mdd)+'<td>이론 · 비용 전</td></tr>'
  return block('분위별 실현 성과',ok?'인접 분위 누적수익률 비증가 '+hits+'/4':'전 분위 완결 전까지 단조성 판정 보류',
    '<div id="ixGroupPlot"></div>'+table('ixBuckets',['전략','종목 수','1D','1W','누적','MDD','구분'],cards+
      extra('Q5 매도',sold?{...sold,rows:groups[4].rows.map(x=>({r:-x.r,bm:0}))}:null)+extra('Q1 − Q5',pair))+
    '<p>Q1은 점수 상위, Q5는 하위군입니다. Q5 매도는 매일 Q5 수익률에 음의 부호를 적용하고 복리로 연결합니다. 롱숏은 매일 Q1 매수와 Q5 매도에 각각 100%를 배분합니다. 대차 제약은 반영하지 않았습니다.</p>')
}
function methodology(idx){
  const def=definitionsV6[idx.factor]
  const formula=idx.factor==='all'?idx.count?'시총 내림차순 상위 '+idx.count+'종목':idx.market?idx.market+' 적격 보통주 전체':idx.size!==undefined?'적격 시총 순위 3등분 중 '+['상위','중위','하위'][idx.size]+'군':'적격 보통주 전체':
    idx.factor==='reversal'?'단기 약세는 최근 21일 누적수익률 하위군입니다. QP 단기 반전 지수는 약세군 매수 성과를 보며, 반전 팩터는 약세군 매수에서 강세군 매수 성과를 뺍니다.':def?.formula
  const set=desk.pick(state.end,idx,1,state.top)
  const targets=!set.reason&&legWeights(set.list,state.w)
  const latest=set.reason?note(set.reason):!targets?note(blockedWeight(set.list.length,state.w)):
    '<p>평가일 '+tape[state.end].date+' 종가로 새로 선별하면 '+set.n+'개 중 '+set.list.length+'개입니다. 실제 편입과 구분한 신규 신호이며 해당 일자의 과거 성과에 소급하지 않습니다.</p>'+
    '<details><summary>평가일 후보 상위 10개</summary>'+table('ixSignal',['종목','코드','점수','시총 (억원)','목표 비중'],set.list.slice(0,10).map((q,i)=>'<tr><td>'+safe(q.name)+'</td><td>'+safe(q.code)+'</td>'+
    td(idx.factor==='all'?null:q.score,v=>signed(v),false)+td(q.cap/1e8,x=>Math.round(x).toLocaleString('ko-KR'),false)+
    td(targets[i],fraction,false)+'</tr>').join(''))+'</details>'
  return '<div class="ixExplain" title="'+indexVersion+'"><b>'+safe(formula)+'</b>　'+safe(def?.window||'선정일 시가총액')+
    (idx.factor==='all'?'':' · '+(idx.size===undefined?'시장 기준':'규모군 내 시장 점수 순위')+' · '+(state.top?'상위 '+state.top+'개':'Q1 매수'))+latest+'</div>'
}
function detail(x,groups){
  const {idx}=x
  const stats=x.level?performance(x.rows):null
  const tip=x.reason?note(x.stopped+' · '+x.reason+' · 마지막 정상 관측 이후 수익률은 계산하지 않습니다.'):''
  const maxWeight=x.rows.length?Math.max(...x.rows.at(-1).positions.map(s=>s.weight)):null
  const warnings=[x.n<100?'유효군 100개 미만':'',x.count<5?'5종목 미만':x.count<20?'20종목 미만':'',maxWeight>.1?'단일 종목 비중 10% 초과':''].filter(Boolean)
  const headline='<div class="dailyStrip">'+card('지수값',num(x.level,fmt,false),'기준일 '+x.fill+' · 1,000')+
    card('누적 가격수익률',num(stats?.total),'배당·거래비용 제외')+
    card('KOSPI 대비',num(stats?.excess,pp),'동일 구간 누적 차이')+
    card('최대낙폭',num(stats?.mdd),x.rows.length+'일 관측 · 연율 통계 보류')+'</div>'
  const header='<div class="ixSummary"><h2>'+idx.name+' · '+weighting[state.w]+(state.top?' · Top '+state.top:'')+'</h2><span>신호 '+x.signal+'　→　진입 '+x.fill+'　→　평가 '+x.date+'</span></div>'
  const related=idx.size===undefined||idx.factor==='all'?idx.id:idx.factor
  const relatedURL='/etf.html?factor='+related+'&w='+state.w+'&date='+x.date
  const stockPath='/stocks.html?factor='+idx.factor+'&scope=market&sector=ALL&market=ALL&size=ALL&type=common&cut=quintiles&w='+state.w+'&date='+x.date
  const links='<div class="ixLinks"><a href="'+safe(relatedURL)+'">관련 ETF 확인 →</a>'+
    (idx.factor!=='all'&&idx.factor!=='dividend'?'<a href="'+safe(stockPath)+'">평가일 전일 기준 시장 5분위 →</a>':'')+
    '<a href="/methodology.html#dictionary">산식 보기 →</a></div>'
  const intro=header+tip+headline+methodology(idx)+links+(warnings.length?note(warnings.join(' · ')):'')
  const observed=x.rows.at(-1)
  const c=observed&&concentrationOf(observed.positions)
  const density=c?note('직전 보유 비중 · 최대 '+fraction(c.peak)+' · 상위 5개 '+fraction(c.five)+' · 상위 10개 '+fraction(c.ten)+' · HHI '+c.hhi.toFixed(4)+' · 유효 '+c.effective.toFixed(2)+'종목 · '+c.leader+' '+fraction(c.share)+' · 합계 '+fraction(c.weight)+(state.w.startsWith('cap')?' · 상한은 재선정 시 적용하며 이후 시세에 따라 달라집니다.':'')):''
  const chart=observed?block('누적 수익률','마지막 유효일 '+observed.date+' · 전일 보유 비중 적용','<div id="ixPlot"></div>'):''
  const daily=observed?block('일별 지수 원장','선정일 다음 거래일 종가 진입',
    table('ixHistory',['평가일','선정일','직전 종가일','지수값','수익률','코스피','낙폭','매매 비중'],x.rows.map(row=>
      '<tr><td>'+row.date+'</td><td>'+row.signal+'</td><td>'+row.fill+'</td>'+td(row.level,fmt,false)+td(row.r)+td(row.bm)+td(row.drawdown)+td(row.turnover,fraction,false)+'</tr>').join(''))+
      '<p>낙폭 경로 '+sparkline([0,...x.rows.map(row=>row.drawdown)],'var(--down)')+'　고점에서 현재 수준까지의 하락률</p>'):''
  const composition=observed?block('구성 종목 및 일별 기여','평가 '+observed.date+' · '+observed.positions.length+'개 · 합계 '+percent(observed.r),
    table('ixContrib',['종목','코드','섹터','선정 점수','직전 비중','1D','기여도'],[...observed.positions].sort((a,b)=>b.weight-a.weight).map(s=>'<tr><td>'+safe(s.name)+'</td><td>'+safe(s.code)+'</td><td>'+safe(s.sector||'미분류')+'</td>'+
    td(idx.factor==='all'?null:s.score,v=>signed(v),false)+td(s.weight,fraction,false)+td(s.r)+td(s.impact,bp)+'</tr>').join(''))):''
  return intro+(observed?'<div class="ixCols">'+chart+daily+'</div>':'')+buckets(groups)+sensitivity(x,groups[4])+density+composition
}
function render(){
  const idx=indexFamily.find(x=>x.id===state.id)
  if(idx.factor==='all')state.top=0
  const opts={w:state.w,frequency:state.frequency,start:state.start,end:state.end}
  const family=indexFamily.map(row=>{
    const w=row.id===state.id?state.w:row.factor==='all'||idx.factor==='all'?researchWeight(row):state.w
    return {...desk.run({...opts,id:row.id,w}),idx:row}
  })
  const run=(other={})=>({...desk.run({...opts,id:idx.id,top:state.top,...other}),idx})
  const x=state.top?run():family.find(r=>r.id===idx.id)
  const other=run({w:state.w==='vw'?'ew':'vw'})
  const groups=idx.factor==='all'||state.top?[]:[x,...[2,3,4,5].map(q=>run({q}))]
  const filters=select('id','QP 지수',indexFamily.map(x=>[x.id,x.name]))+select('w','편입 비중',Object.entries(weighting).filter(([k])=>k!=='score'))+
    select('frequency','정기 교체',[[1,'월간'],[3,'분기'],[6,'반기'],[12,'연간']])+
    select('start','최초 신호일',tape.map((x,i)=>[i,x.date]).slice(20,state.end-1))+
    select('end','평가일',tape.map((x,i)=>[i,x.date]).slice(state.start+2))+
    (idx.factor!=='all'?select('top','상세 연구',[[0,'기본 Q1'],...[10,20,30,50].map(n=>[n,'Top '+n])]):'')
  root.innerHTML='<div class="ixFilters">'+filters+'</div>'+
    '<div class="ixMeta"><span>기본 가중 · 시장·규모 순수 시총 / 스타일·복합 10% 상한 · 공개 일봉 '+tape.length+'일 · 초기 선정 후 다음 달력 구간 첫 거래일 재선정</span><a href="#ixFamily">전체 지수 비교 ↓</a></div>'+
    (stale?note('일부 원천의 갱신이 지연됐습니다. 표시된 관측일까지만 해석하세요.'):'')+
    (!financeReady?note('정정 확인 자료 지연으로 재무 지수 산출을 보류했습니다.'):'')+
    detail(x,groups)+weightComparison(run)+directory(family)+matrix(family)+
    block('설계와 표본 한계','독립 연구 지수 · 공식 거래소 지수와 구성 상이',
      '<p>편입 후보는 거래 가능한 보통주 중 시총 1,000억 원 이상, 20일 평균 거래대금 10억 원 이상, 거래 유효일 95% 이상입니다. 규모는 적격군 시총 순위로 3등분합니다. 스타일은 시장 기준 선호도 상위 분위, 교차 지수는 규모군 안에서 시장 점수를 다시 정렬합니다. Top N은 별도의 연구 전략이며 전체 지수 비교표는 기본 구성으로 유지합니다.</p>'+
      '<p>기준일마다 독립적으로 1,000에서 시작합니다. 이전 화면의 지수값과 이어 붙이지 않습니다. 무거래·기업행동·상장폐지 가격이 불확실하면 경로를 중단합니다. 저변동성 등 고정 표본 지수는 표본 선정일 이후만 허용합니다. 최초 공시·조정계수·배당·과거 편출입 원장이 미완성입니다. 공시 대조를 마친 권리락·배당락 당일은 직전 종가 대신 거래소 기준가 대비로 계산합니다.</p>'+
      '<p>현재 수익률 표본으로 1개월 이상 성과 및 12개월 이동 Sharpe·IR을 해석할 수 없습니다.</p>')
  if(x.rows.length){
    const labels=[weighting[state.w],state.w==='vw'?'동일가중':'시총가중','KOSPI']
    plot(root.querySelector('#ixPlot'),x.rows.map((r,i)=>({date:r.date,baseDate:r.fill,values:[r.r,other.rows[i]?.r,r.bm]})),labels,{id:'idxPrice',days:0})
  }
  if(groups.length){
    const valid=groups.filter(g=>g.level)
    const data=valid[0]?.rows.map((r,i)=>({date:r.date,baseDate:r.fill,values:valid.map(g=>g.rows[i].r)}))||[]
    if(valid.length)plot(root.querySelector('#ixGroupPlot'),data,valid.map(g=>'Q'+g.q),{id:'idxGroup',days:0})
  }
  const url=new URL(location.href)
  for(const key of ['frequency','top','slippage','loan'])url.searchParams.set(key,state[key])
  url.searchParams.set('signal',tape[state.start].date)
  url.searchParams.set('date',tape[state.end].date)
  url.searchParams.set('factor',state.id);url.searchParams.set('w',state.w)
  history.replaceState(history.state,'',url)
}
root.addEventListener('change',e=>{
  const key=e.target.dataset.option
  if(!key)return
  state[key]=['id','w'].includes(key)?e.target.value:Number(e.target.value)
  if(key==='id'){state.top=0;state.w=defaultWeight()}
  render()
  root.querySelector('[data-option="'+key+'"]')?.focus({preventScroll:true})
})
root.addEventListener('click',e=>{
  const target=e.target.closest('[data-index]')
  if(!target)return
  state.id=target.dataset.index;state.top=0;state.w=defaultWeight()
  render();root.scrollIntoView({block:'start'})
})
document.querySelector('#refresh').onclick=()=>{
  const url=new URL(location.href)
  url.searchParams.delete('signal');url.searchParams.delete('date')
  if(location.href===url.href)location.reload()
  else location.assign(url.href)
}
async function start(){
  try{
    const [prices,book,filings]=await Promise.all([loadPrices(),loadHistory(),fetch('/api/history?financials=1',{credentials:'omit',signal:AbortSignal.timeout(20000)}).then(r=>r.ok?r.json():null).catch(()=>null)])
    tape=buildTape(prices.days)
    if(tape.length<23){badge.textContent='거래일 '+tape.length+'개 · 최소 23일 필요';return}
    state.end=tape.length-1
    for(const [k,allowed] of Object.entries({frequency:[1,3,6,12],top:[0,10,20,30,50],slippage:[0,2,5,10],loan:[0,1,3,5]})){
      if(allowed.includes(Number(query.get(k))))state[k]=Number(query.get(k))
    }
    if(query.has('signal')||query.has('date')){
      const start=query.has('signal')?tape.findIndex(d=>d.date===query.get('signal')):state.start
      const end=query.has('date')?tape.findIndex(d=>d.date===query.get('date')):state.end
      if(start<20||end<start+2){
        badge.textContent='선택 기간의 원자료가 부족합니다.'
        root.innerHTML='<a href="/indices.html">현재 공개 관측구간 보기 →</a>'
        return
      }
      state.start=start;state.end=end
    }
    financeReady=Boolean(filings?.rows?.length&&!filings.stale&&filings.asOf>=tape[state.end].date)
    desk=indexDesk(tape,{financials:financeReady?filings.rows:null})
    stale=prices.stale||book.stale||Date.now()-Date.parse(tape.at(-1).date)>3*86400000
    badge.textContent=tape.at(-1).date+' 종가 기준'
    render()
  }catch{badge.textContent='지수 검증 보류 · 시세와 자료 기준일을 확인해 주세요.'}
}
start()
