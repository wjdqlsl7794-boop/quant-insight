// The ephemeral Actions token is only used with the same repository's contents API.
import {forLedger,validateArchive,windowOf} from '../archive.mjs'
const service='https://port-kr-market.onrender.com'
const repo='wjdqlsl7794-boop/quant-insight'
const branch='port-observations'
async function collect(path){
  for(let n=0;n<3;n++){
    try{
      const r=await fetch(service+path,{signal:AbortSignal.timeout(98000),redirect:'error',headers:{Accept:'application/json'}})
      if(r.ok&&r.headers.get('content-type')?.includes('application/json'))return await r.json()
    }catch{}
    console.warn('Research edition unavailable. Attempt',n+1,'of 3')
    if(n<2)await new Promise(resolve=>setTimeout(resolve,15000))
  }
  throw Error('Service unavailable')
}
// A newer end date alone cannot prove completeness. A cold server may have
// reconstructed just part of the public archive while the repository has more.
export function assertCoverage(old,next){
  if(Date.parse(old.checkedAt)>Date.parse(next.checkedAt)||old.market.asOf>next.market.asOf)
    throw Error('Refusing older update')
  function preserve(before,after,key,limit,label){
    const byDate=new Map(after.map(row=>[row[key],row]))
    // Only discard an expired prefix of an already full storage window.
    const first=after.length===limit?after[0][key]:null
    for(const row of before){
      if(first&&row[key]<first)continue
      const replacement=byDate.get(row[key])
      if(!replacement||['vw','ew'].some(k=>Number.isFinite(row[k])&&!Number.isFinite(replacement[k])))
        throw Error('Incomplete '+label+' at '+row[key])
    }
  }
  preserve(old.market.history,next.market.history,'date',300,'market history')
  preserve(old.market.indexMonths??[],next.market.indexMonths??[],'month',Infinity,'monthly indices')
  for(const style of old.market.styles){
    const incoming=next.market.styles.find(s=>s.id===style.id)
    if(!incoming)throw Error('Incomplete style '+style.id)
    preserve(style.series,incoming.series,'date',320,'style '+style.id)
  }
  for(const id of ['kr','us','krProxy']){
    // Model windows are not truncated by forLedger.
    preserve(old.macro[id]?.series??[],next.macro[id]?.series??[],'month',Infinity,'model '+id)
  }
}
async function store(x){
  const url='https://api.github.com/repos/'+repo+'/contents/latest.json'
  const headers={Authorization:'Bearer '+process.env.GITHUB_TOKEN,Accept:'application/vnd.github+json'}
  const r=await fetch(url+'?ref='+branch,{headers,redirect:'error'})
  if(r.status===404){
    const created=await fetch('https://api.github.com/repos/'+repo+'/git/refs',{method:'POST',headers,redirect:'error',
      body:JSON.stringify({ref:'refs/heads/'+branch,sha:process.env.GITHUB_SHA})})
    if(![201,422].includes(created.status))throw Error('Cannot initialize public editions '+created.status)
  } else if(!r.ok)throw Error('Cannot read current edition '+r.status)
  const file=r.ok?await r.json():{}
  if(r.ok){
    if(!file.sha||!file.content)throw Error('Unreadable existing edition')
    const old=JSON.parse(Buffer.from(file.content,'base64').toString())
    if(!validateArchive(old))throw Error('Invalid existing edition')
    assertCoverage(old,x)
    if(old.checkedAt===x.checkedAt)return console.log('Already published',old.run.id)
  }
  const content=Buffer.from(JSON.stringify(x)).toString('base64')
  const saved=await fetch(url,{method:'PUT',headers:{...headers,'Content-Type':'application/json'},redirect:'error',
    body:JSON.stringify({branch,content,sha:file.sha,message:'QuantPort '+x.run.id+' KST · '+x.market.asOf+' [skip ci]'})})
  if(!saved.ok)throw Error('Archive update failed '+saved.status)
  console.log('Saved version',(await saved.json()).commit.sha)
}
if(process.argv[1]?.endsWith("publish.mjs")){
  if(process.env.GITHUB_REPOSITORY!==repo||process.env.GITHUB_REF!=='refs/heads/main')throw Error('Wrong repository or ref')
  const data=await collect('/api/research?edition=1')
  const x=forLedger(data)
  if(!validateArchive(x)||x.run.id!==windowOf(new Date()).id||JSON.stringify(x)!==JSON.stringify(data))throw Error('Invalid or obsolete edition')
  console.log('Validated',x.run.id,x.checkedAt,x.validation)
  await store(x)
}
