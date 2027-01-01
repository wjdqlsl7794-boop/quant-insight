// Keep the missing tail invariant in either direction. Displayed bps, percent,
// percentage points and KRW abbreviations are reduced to common units.
export function measure(s){
  const t=String(s??'').trim().replaceAll(',','').replace(/[−–]/g,'-').replace(/^[▲△]\s*/,'+').replace(/^[▼▽]\s*/,'-')
  if(!t||/^(?:N\/A|미산출|표본 부족|관측 부족|없음|보류|미확인|미분류|계산 불가|산출 불가|비공개|결측|—|-|·|해당 없음|이력 부족)/i.test(t)&&!/^-(?:\d|\.)/.test(t))return null
  if(/^\d{4}-\d\d(?:-\d\d)?$/.test(t))return t
  const m=t.match(/^([+-]?(?:\d+\.?\d*|\.\d+))\s*(%p?|bp[s]?|조|억|만|천|원|배|종목|개|개월|일|회|위|명|$)/i)
  if(!m)return t
  const divisor={'%':100,'%p':100,bp:10000,bps:10000}[m[2].toLowerCase()]
  if(divisor)return Number(m[1])/divisor
  return Number(m[1])*({'조':1e12,'억':1e8,'만':1e4,'천':1e3}[m[2].toLowerCase()]||1)
}
export function compareValue(a,b,desc){
  if(a==null||b==null)return Number(a==null)-Number(b==null)
  if(typeof a!==typeof b)return typeof a==='number'?-1:1
  return (desc?-1:1)*(typeof a==='number'?a-b:a.localeCompare(b,'ko',{numeric:true}))
}
export function orderRows(rows,i,desc,get){
  return rows.map((r,j)=>({r,j,x:measure(get(r,i)),name:String(get(r,0))})).sort((a,b)=>
    compareValue(a.x,b.x,desc)||a.name.localeCompare(b.name,'ko',{numeric:true})||a.j-b.j).map(x=>x.r)
}
const headerPattern=/[136]?\d[DWYM]|YTD|수익|비중|기여|손익|점수|백분위|종목 수|종목수|규모|시총|시가총액|거래|샤프|공시|관측|베타|변동|IR|MDD|Sharpe|기간|성과|상승|표본|초과|절대|회전|평균|듀레이션|배당|순위|위험|노출|지수|수준|저평가|PBR|PER|모멘텀|수익성|확장|후퇴|수축|회복|종가|성장|매수|매도|원지표|편차|상관|낙폭|익스포저/i
const storageKey=(t,h)=>'qp.v5.sort.'+location.pathname+'|'+(t.id||t.getAttribute('aria-label')||t.closest('[id]')?.id||'')+'|'+h.join('|')
const title=th=>th.dataset.sortLabel||th.textContent.trim()
const text=(r,i)=>r.cells[i]?.dataset.value??r.cells[i]?.innerText?.trim().split('\n')[0]??r.cells[i]?.textContent
const bound=new WeakMap()
export function nextSort(state,i){
  if(!state||state.i!==i)return true
  return state.desc?false:null
}
function decorate(t){
  const head=t.tHead?.rows,body=t.tBodies[0]
  if(head?.length!==1||bound.get(t)===head[0]||!body||!body.rows.length||t.closest('.guideCard,[data-fixed-order]')||t.querySelector('thead button:not(.qpSort),thead input'))return
  const ths=[...head[0].cells],h=ths.map(title)
  if(!ths.length||!h.some(x=>headerPattern.test(x))&&!t.hasAttribute('data-sortable')||
    [...body.rows].some(r=>r.cells.length!==ths.length))return
  const key=storageKey(t,h)
  bound.set(t,head[0])
  const original=[...body.rows]
  let state=null
  try{state=JSON.parse(sessionStorage.getItem(key))}catch{}
  function apply(i,desc){
    if(!ths[i]||!Number.isInteger(i))return
    state=desc===null?null:{i,desc}
    try{sessionStorage.setItem(key,JSON.stringify(state))}catch{}
    ths.forEach((th,j)=>{if(state&&j===i)th.setAttribute('aria-sort',desc?'descending':'ascending');else th.removeAttribute('aria-sort')})
    const event=new CustomEvent('qp-reorder',{bubbles:true,cancelable:true,detail:{i,desc}})
    if(!t.dispatchEvent(event))return
    const order=state===null?original.filter(row=>row.parentElement===body).concat([...body.rows].filter(r=>!original.includes(r))):orderRows([...body.rows],i,desc,(r,j)=>j===0&&r.dataset.id&&/^(순위|#|Rank)$/i.test(h[0])?r.dataset.id:text(r,j))
    const rank=h.findIndex(v=>/^(순위|#|Rank)$/i.test(v))
    if(rank>=0&&i!==rank)order.forEach((r,k)=>{if(!r.cells[rank].children.length&&/^\d+$/.test(r.cells[rank].textContent.trim()))r.cells[rank].textContent=k+1})
    body.replaceChildren(...order)
    t.dispatchEvent(new CustomEvent('qp-sorted',{bubbles:true,detail:{...state,keys:order.map(r=>r.dataset.id)}}))
  }
  ths.forEach((th,i)=>{
    if(!h[i]||th.querySelector('button,input,select,a')||th.hasAttribute('data-fixed')||h[i]==='순위'||h[i]==='#')return
    const button=document.createElement('button')
    button.className='qpSort';button.type='button';button.title=h[i]+' · 내림차순 → 오름차순 → 기본순'
    button.setAttribute('aria-label',h[i]+' 정렬')
    button.append(...th.childNodes)
    button.onclick=e=>apply(i,e.detail===2&&!t.hasAttribute('data-phase-grid')?true:nextSort(state,i))
    button.ondblclick=e=>{e.preventDefault();if(!t.hasAttribute('data-phase-grid')&&(!state?.desc||state.i!==i))apply(i,true)}
    th.replaceChildren(button)
  })
  if(state&&Number.isInteger(state.i)&&typeof state.desc==='boolean')apply(state.i,state.desc)
}
export function observeTables(root=document){
  const visit=n=>{
    if(n.nodeType!==1)return
    if(n.matches('table'))decorate(n)
    else if(n.matches('thead,tbody,tr,th,td')){const t=n.closest('table');if(t)decorate(t)}
    else n.querySelectorAll('table').forEach(decorate)
  }
  root.querySelectorAll('table').forEach(decorate)
  new MutationObserver(edits=>{
    for(const e of edits)for(const n of e.addedNodes)visit(n)
  }).observe(root,{childList:true,subtree:true})
}
