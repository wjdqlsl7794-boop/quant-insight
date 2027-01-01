// Shared navigation. Theme storage is separate from all investment data.
const html=document.documentElement,nav=document.querySelector('header nav')
try{html.dataset.theme=localStorage.getItem('quantport.theme')==='light'?'light':'dark'}catch{}
if(document.body.classList.contains('desk-lab')){
  const toggle=document.querySelector('#theme')
  function apply(){
    const dark=html.dataset.theme==='dark'
    toggle.querySelector('use').setAttribute('href',dark?'#sun':'#moon')
    toggle.title=dark?'라이트 모드':'다크 모드'
    toggle.setAttribute('aria-label',toggle.title)
    document.querySelector('meta[name="theme-color"]').content=dark?'#0b1018':'#f5f7fa'
  }
  toggle.onclick=()=>{html.dataset.theme=html.dataset.theme==='dark'?'light':'dark';apply()
    try{localStorage.setItem('quantport.theme',html.dataset.theme)}catch{}}
  apply()
}
function selected(){
  const target=nav?.querySelector('[aria-current]')
  if(target&&nav.scrollWidth>nav.clientWidth)nav.scrollLeft=target.offsetLeft-nav.offsetLeft-nav.clientWidth/2+target.offsetWidth/2
}
if(nav){
  for(const [page,after,label] of [['indices','styles','QP 지수'],['etf','stocks','ETF']]){
    if(nav.querySelector('a[href="/'+page+'.html"]'))continue
    const a=document.createElement('a')
    a.href='/'+page+'.html';a.textContent=label
    if(location.pathname===a.pathname)a.setAttribute('aria-current','page')
    nav.querySelector('a[href="/'+after+'.html"]')?.after(a)
  }
  const dialog=document.createElement('dialog')
  dialog.id='quickJump'
  dialog.setAttribute('aria-label','메뉴 빠른 이동')
  dialog.innerHTML='<div><input type="search" autocomplete="off" aria-label="화면 찾기" placeholder="메뉴 검색"><button aria-label="닫기">Esc</button></div><section></section>'
  document.body.append(dialog)
  const input=dialog.querySelector('input'),list=dialog.querySelector('section')
  const extra=[['관심 종목','/#watch'],['종목 탐색','/#explorer'],['한국 국면 연표','/regime.html#history'],['국면별 성과','/regime.html#performance'],['구간별 성과','/regime.html#periods'],['조건부 수익률','/lab.html#conditions']]
  const links=[...[...nav.querySelectorAll('a')].map(a=>[a.textContent,a.href]),...extra]
  const draw=()=>{
    const found=links.filter(([label])=>label.replaceAll(' ','').includes(input.value.trim().replaceAll(' ','')))
    list.replaceChildren(...found.map(([label,href])=>{
      const a=document.createElement('a');a.href=href;a.textContent=label;a.onclick=()=>dialog.close()
      return a
    }))
    if(!found.length)list.textContent='일치하는 메뉴가 없습니다.'
  }
  const trigger=document.createElement('button')
  trigger.className='jumpKey';trigger.setAttribute('aria-label','메뉴 빠른 이동');trigger.title='빠른 이동 · ⌘ K'
  trigger.innerHTML='<svg viewBox="0 0 24 24"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg><kbd>⌘ K</kbd>'
  document.querySelector('.topright').prepend(trigger)
  trigger.onclick=()=>{input.value='';draw();dialog.showModal();input.focus()}
  dialog.querySelector('button').onclick=()=>dialog.close()
  input.oninput=draw
  input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)list.querySelector('a')?.click()}
  document.addEventListener('keydown',e=>{
    if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'&&!document.querySelector('dialog[open]')){
      e.preventDefault();trigger.click()
    }
  })
  selected()
  window.addEventListener('hashchange',selected)
  window.addEventListener('resize',selected)
}

import {observeTables} from './sort-v5.js'
observeTables()
