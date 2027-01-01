// Rebased series only. Gaps stop compounding, no implicit zero returns.
export const safe=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';')
export const signed=(v,d=2)=>Number.isFinite(v)?(v>0?'+':'')+v.toFixed(d):'미산출'
export const percent=(r,d=2)=>Number.isFinite(r)?signed(r*100,d)+'%':'관측 부족'
export const tone=v=>v>0?'qpUp':v<0?'qpDown':''
export const buttons=(name,items,active)=>'<div class="qpChoice">'+items.map(([id,label])=>'<button data-'+name+'="'+safe(id)+'" aria-pressed="'+(active===id)+'">'+safe(label)+'</button>').join('')+'</div>'
export function sparkline(a,color='var(--accent)'){
  if(!a.every(Number.isFinite)||a.length<2)return ''
  const lo=Math.min(...a),hi=Math.max(...a)
  const points=a.map((v,i)=>(1+86*i/(a.length-1)).toFixed(1)+','+(hi===lo?15:29-(v-lo)*26/(hi-lo)).toFixed(1)).join(' ')
  return '<svg class="micro" viewBox="0 0 88 32" aria-hidden="true"><polygon points="1,32 '+points+' 87,32" fill="'+color+'" opacity=".1"/><polyline points="'+points+'" fill="none" stroke="'+color+'" stroke-width="1.7"/></svg>'
}
const colors=['#22bcae','#518cfa','#e1a44f','#be8bea','#ed7396']
export function plot(root,rows,labels,{days=21,unit='일',id='quantport',intervals=[5,10,21,0]}={}){
  let span=days,visible=new Set(labels.map((_,i)=>i))
  if(!rows.length){root.textContent='연속된 수익률이 확보되면 비교할 수 있습니다.';return}
  const periods=[...new Set([...intervals.filter(n=>n&&n<rows.length),0])]
  if(!periods.includes(span))span=0
  const paint=()=>{
    const scope=span?rows.slice(-span):rows
    const dates=[scope[0].baseDate,...scope.map(r=>r.date)]
    const paths=labels.map((label,i)=>{
      const a=[0]
      if(!scope.every(x=>Number.isFinite(x.values[i])&&x.values[i]>-1))return []
      for(const point of scope)a.push((1+a.at(-1))*(1+point.values[i])-1)
      return a
    })
    const points=paths.flatMap((p,i)=>visible.has(i)?p:[])
    if(!points.length){root.textContent='선택 구간의 공통 관측치가 부족합니다.';return}
    const mini=root.clientWidth<520
    const W=mini?385:780,H=mini?230:250,L=mini?52:61,R=W-19,B=H-28
    const lo=Math.min(...points,0),hi=Math.max(...points,0),range=hi-lo||.01
    const low=lo-range*.09,high=hi+range*.10
    const x=i=>L+i*(R-L)/(dates.length-1),y=v=>13+(high-v)/(high-low)*(B-13)
    const label=(px,py,v,align='end')=>'<text x="'+px+'" y="'+py+'" fill="var(--muted)" text-anchor="'+align+'">'+safe(v)+'</text>'
    let svg='<svg class="trace" role="img" tabindex="0" aria-label="'+safe(labels.join(' · ')+' 누적 수익률. 방향키로 시점 선택')+'" viewBox="0 0 '+W+' '+H+'"><defs><linearGradient id="'+id+'fill" x2="0" y2="1"><stop stop-color="'+colors[0]+'" stop-opacity=".21"/><stop offset="1" stop-color="'+colors[0]+'" stop-opacity=".005"/></linearGradient></defs>'
    for(let i=0;i<=4;i++){
      const v=low+(high-low)*i/4
      svg+='<path d="M'+L+' '+y(v)+' H'+R+'" stroke="var(--rule)"/>'+label(L-9,y(v)+4,(v*100).toFixed(1)+'%')
    }
    const ticks=Math.min(dates.length-1,mini?3:6)
    for(let j=0;j<=ticks;j++){
      const i=Math.round((dates.length-1)*j/ticks)
      svg+=label(x(i),H-5,dates[i]?.slice(unit==='일'?5:2).replace('-','.'),'middle')
    }
    svg+='<path d="M'+L+' '+y(0)+' H'+R+'" stroke="var(--quiet)" opacity=".72" stroke-dasharray="4 5"/>'
    paths.forEach((a,i)=>{
      if(!a.length||!visible.has(i))return
      const d=a.map((v,j)=>(j?'L':'M')+x(j).toFixed(1)+' '+y(v).toFixed(1)).join('')
      if(!i)svg+='<path d="'+d+'V'+B+'H'+L+'Z" fill="url(#'+id+'fill)"/>'
      svg+='<path d="'+d+'" stroke="'+colors[i]+'" stroke-width="2.4" stroke-linejoin="round"/><circle cx="'+R+'" cy="'+y(a.at(-1))+'" r="3.6" fill="'+colors[i]+'"/>'
    })
    svg+='<g class="cursor"></g></svg>'
    root.innerHTML='<div class="plotHead">'+buttons('span',periods.map(n=>[n,n?n+unit:'전체']),span)+'<button class="savePlot" title="차트 저장" aria-label="차트 SVG 저장"><svg viewBox="0 0 24 24"><path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/></svg></button></div><div class="plotLegend">'+labels.map((s,i)=>'<button data-path="'+i+'" aria-pressed="'+visible.has(i)+'" style="--swatch:'+colors[i]+'">'+safe(s)+' <b>'+percent(paths[i].at(-1))+'</b></button>').join('')+'</div><div class="plotArea">'+svg+'<div class="plotInfo" hidden></div></div>'
    const chart=root.querySelector('.trace'),target=chart.querySelector('.cursor'),tooltip=root.querySelector('.plotInfo')
    let idx=dates.length-1
    const show=i=>{
      idx=Math.max(0,Math.min(i,dates.length-1))
      target.innerHTML='<path d="M'+x(idx)+' 10V'+B+'" stroke="var(--quiet)" stroke-dasharray="3 3"/>'+paths.map((p,j)=>visible.has(j)&&p.length?'<circle cx="'+x(idx)+'" cy="'+y(p[idx])+'" r="4" fill="'+colors[j]+'"/>':'').join('')
      tooltip.hidden=false;tooltip.style.left=x(idx)/W<.53?'auto':'4%';tooltip.style.right=x(idx)/W<.53?'3%':'auto'
      tooltip.innerHTML='<b>'+safe(dates[idx])+'</b>'+paths.map((p,j)=>visible.has(j)&&p.length?'<div>'+safe(labels[j])+'　'+percent(p[idx])+'</div>':'').join('')
    }
    chart.onpointermove=e=>{const box=chart.getBoundingClientRect();show(Math.round(((e.clientX-box.left)*W/box.width-L)/(R-L)*(dates.length-1)))}
    chart.onkeydown=e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();show(idx+(e.key==='ArrowLeft'?-1:1))}}
    chart.onpointerleave=chart.onblur=()=>{target.replaceChildren();tooltip.hidden=true}
    root.querySelectorAll('[data-span]').forEach(b=>b.onclick=()=>{span=+b.dataset.span;paint()})
    root.querySelectorAll('[data-path]').forEach(b=>b.onclick=()=>{const j=+b.dataset.path
      if(!visible.has(j))visible.add(j);else if(visible.size>1)visible.delete(j)
      paint()})
    root.querySelector('.savePlot').onclick=()=>{
      const clone=chart.cloneNode(true)
      clone.querySelector('.cursor').remove()
      const vars=getComputedStyle(document.documentElement)
      const content=clone.innerHTML.replace(/var\((--[a-z-]+)\)/g,(_,k)=>vars.getPropertyValue(k))
      const key=labels.map((s,i)=>visible.has(i)?safe(s)+' '+percent(paths[i].at(-1)):'').filter(Boolean).join('   ·   ')
      const markup='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+Math.max(W,700)+' '+(H+72)+'" width="1200" fill="none" font-size="13" font-family="sans-serif"><rect width="100%" height="100%" fill="'+vars.getPropertyValue('--card')+'"/><text x="18" y="22" fill="'+vars.getPropertyValue('--ink')+'">QuantPort   /   '+safe(dates[0])+' – '+safe(dates.at(-1))+'</text><text x="18" y="44" fill="'+vars.getPropertyValue('--text')+'">'+key+'</text><g transform="translate(0 55)">'+content+'</g></svg>'
      const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([markup],{type:'image/svg+xml'}));a.download='QuantPort-'+id+'-'+dates.at(-1)+'.svg';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
    }
  }
  paint()
  let small=root.clientWidth<520
  const observer=new ResizeObserver(()=>{
    if(!root.isConnected){observer.disconnect();return}
    if(root.clientWidth&&small!==(root.clientWidth<520)){small=!small;paint()}
  })
  observer.observe(root)
}
