import {scenario} from './analysis-v6.js'
import {screenV6,definitionsV6,financialV6,factorsV6} from './screen-v6.js'
import {loadPrices,loadHistory} from './price-cache.js'
import {buildTape} from './stock-engine.js'
import {readRoute} from './route-v5.js'
import {safe,signed,percent,tone} from './terminal-chart.js'
const root=document.querySelector('#researchScenario')
async function mount(){
 const [prices,,d]=await Promise.all([loadPrices(),loadHistory(),fetch('/api/history?financials=1',{signal:AbortSignal.timeout(20000),credentials:'omit'}).then(r=>r.ok?r.json():null).catch(()=>null)])
 const tape=buildTape(prices.days),route=readRoute()
 const select=(k,label,items,value)=>'<label>'+label+'<select name="'+k+'">'+items.map(([id,name])=>'<option value="'+safe(id)+'" '+(value===id?'selected':'')+'>'+safe(name)+'</option>').join('')+'</select></label>'
 const field=(k,name,value,max)=>'<label>'+name+'<input name="'+k+'" value="'+value+'" type="number" min="0" max="'+max+'" step="0.1" required></label>'
 const opts=Object.entries(definitionsV6).filter(([k])=>factorsV6.includes(k)).map(([k,x])=>[k,x.name])
 root.innerHTML='<section class="d5panel"><div class="d5head"><div><small>RESEARCH　/　'+tape.at(-2).date+' 신호</small><h2>코어와 전술 비중 설계</h2></div><b>연구 시나리오</b></div><form class="d5filters">'+
  select('factor','스타일',opts,route.factor||'value')+select('mode','전술', [['long','Q1 매수'],['pair','Q1 매수 · Q5 매도']], 'long')+
  select('w','전술 가중',[['ew','동일가중'],['vw','시총가중']],route.w||'ew')+field('core','코어 %',70,100)+field('limit','개별 상한 %',10,100)+
  field('budget','총노출 한도 %',130,300)+field('score','목표 Z 변화',0.1,10)+field('tilt','선택 업종 목표 초과비중 %p',0,100)+
  '<label>전술 대상 업종<select name="sector"></select></label><button>비중 계산</button></form><div role="status"></div><p class="d5fine">비교 기준과 코어는 해당 스타일 점수 유효군의 시총가중입니다. 전술은 남은 자본을 활용하며 양방향은 매수와 매도 각각 전술 비중을 적용합니다. 시장 순위 후 업종을 선택합니다. 한도 초과분은 순매수·순매도 그룹 내 원비중 비례로 재배분합니다. 실계좌와 무관한 목표치이며 실제 주문·예측 수익률·위험 추정은 포함하지 않습니다. 한국주식데이터 · 금융위원회 · Open DART · dartlab CC BY 4.0 가공</p></section>'
 const form=root.querySelector('form'),out=root.querySelector('[role=status]')
 function run(e){
   e?.preventDefault()
   const input=Object.fromEntries(new FormData(form))
   try{
     if(!form.checkValidity())throw Error('입력 범위 확인')
     if(financialV6(input.factor)&&(!d?.rows||d.stale))throw Error('공시 원장 확인 필요')
     const a=screenV6(tape,{factor:input.factor,financials:d?.rows,scope:'market'})
     const sectors=[...new Set(a.scores.map(r=>r.sector).filter(Boolean))].sort()
     const pick=input.sector||route.sector
     form.elements.sector.innerHTML='<option value="ALL">전체</option>'+sectors.map(s=>'<option '+(s===pick?'selected':'')+'>'+safe(s)+'</option>').join('')
     const p=scenario(a.scores,{core:+input.core/100,limit:+input.limit/100,mode:input.mode,w:input.w,sector:form.elements.sector.value})
     const table=(label,rows)=>'<div class="d5Scroll"><table data-sortable><thead><tr><th>'+label+'</th><th>비교 기준</th><th>조정 후</th><th>초과 비중</th></tr></thead><tbody>'+rows.map(r=>'<tr><td>'+safe(r.name)+'</td><td>'+percent(r.before)+'</td><td>'+percent(r.after)+'</td><td class="'+tone(r.after-r.before)+'">'+signed(1e4*(r.after-r.before),1)+'bp</td></tr>').join('')+'</tbody></table></div>'
     const rank=rows=>rows.toSorted((a,b)=>Math.abs(b.after-b.before)-Math.abs(a.after-a.before))
     const sz=p.sectors.find(row=>row.name===form.elements.sector.value)
     const sectorCheck=sz?'　·　선택 업종 '+signed(100*(sz.after-sz.before),2)+'%p · 목표 '+(100*(sz.after-sz.before)+1e-8>=+input.tilt?'충족':'미달'):''
     out.innerHTML='<div class="d5foot"><b>전술 '+(100-input.core).toFixed(1)+'%　·　총노출 '+percent(p.gross)+'　순노출 '+percent(p.net)+'　현금 '+percent(p.cash)+'</b><b>양방향 회전율 '+percent(p.turnover)+'</b></div>'+
      '<p>선호 Z　'+signed(p.scoreBefore)+' → '+signed(p.scoreAfter)+'　·　목표 '+(p.scoreAfter-p.scoreBefore>=+input.score?'충족':'미달')+'　·　총노출 한도 '+(p.gross>+input.budget/100+1e-9?'초과':'이내')+sectorCheck+'</p>'+
      '<div class="d5pair">'+table('업종',rank(p.sectors))+table('변화 상위 20개',rank(p.target).slice(0,20))+'</div>'
   }catch(err){out.textContent='계산 보류 · '+err.message}
 }
 form.onsubmit=run;form.onchange=run;run()
}
if(root)mount().catch(()=>{root.textContent='시세와 공시 확인 후 시나리오를 제공합니다.'})
