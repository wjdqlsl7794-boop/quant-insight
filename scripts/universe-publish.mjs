// The branch pointer is the only publication boundary. A stale parent can
// never replace the winner. Neither a new ref nor a force-push is permitted.
import {setTimeout as sleep} from 'node:timers/promises'
import {validateArchive,forLedger} from '../archive.mjs'
import {validBook} from '../api/history.js'
import {assertCoverage} from './publish.mjs'
const base='https://api.github.com/repos/wjdqlsl7794-boop/quant-insight'
const branch='port-observations'
function sha(v){if(!/^[a-f0-9]{40}$/.test(v))throw Error('INVALID_OBJECT');return v}
function safeEdition(x){
  if(!validateArchive(x)||JSON.stringify(x)!==JSON.stringify(forLedger(x)))throw Error('INVALID_EDITION')
  return x
}
export function branchStore({fetchImpl=fetch,token=process.env.GITHUB_TOKEN,pause=sleep}={}){
  if(!token)throw Error('MISSING_WORKFLOW_TOKEN')
  const headers={Authorization:'Bearer '+token,Accept:'application/vnd.github+json','Content-Type':'application/json'}
  async function request(path,body,method=body?'POST':'GET'){
    for(let n=0;n<3;n++){
      let response
      try{response=await fetchImpl(base+path,{method,headers,redirect:'error',signal:AbortSignal.timeout(14000),
        ...(body?{body:JSON.stringify(body)}:{})})}catch{}
      if(response?.ok)return response.json()
      if([409,422].includes(response?.status))throw Error('BRANCH_CONFLICT')
      if(response?.status<500||method==='PATCH')break
      if(n<2)await pause(500*2**n)
    }
    throw Error('OBSERVATIONS_UNAVAILABLE')
  }
  const head=async()=>sha((await request('/git/ref/heads/'+branch)).object.sha)
  async function read(){
    const parent=await head()
    const load=async path=>{
      const file=await request('/contents/'+path+'?ref='+parent)
      if(file.encoding!=='base64'||!file.content)throw Error('INVALID_BLOB')
      return JSON.parse(Buffer.from(file.content,'base64').toString())
    }
    const [book,edition,commit]=await Promise.all([load('research-v4.json'),load('latest.json'),request('/git/commits/'+parent)])
    if(!validBook(book))throw Error('JOURNAL_INVALID')
    if(!validateArchive(edition))throw Error('ARCHIVE_INVALID')
    return {parent,tree:sha(commit.tree.sha),book,edition}
  }
  async function write(state,book,edition){
    const log=book?.runs?.[0]
    if(!validBook(book)||!log||!log.id||Buffer.byteLength(JSON.stringify(book))>900000)throw Error('JOURNAL_INVALID')
    if(state.book.runs.some(r=>r.id===log.id&&r.attempt===log.attempt))throw Error('DUPLICATE_RUN')
    const tree=[{path:'research-v4.json',mode:'100644',type:'blob',content:JSON.stringify(book)}]
    if(edition){
      safeEdition(edition)
      assertCoverage(state.edition,edition)
      if(!log.published||!log.newEdition||log.asOf!==edition.market.asOf||log.observed!==edition.checkedAt)
        throw Error('UNMATCHED_EDITION')
      tree.push({path:'latest.json',mode:'100644',type:'blob',content:JSON.stringify(edition)})
    }else if(log.newEdition)throw Error('MISSING_EDITION')
    if(await head()!==state.parent)throw Error('BRANCH_CONFLICT')
    const update=await request('/git/trees',{base_tree:sha(state.tree),tree})
    const commit=await request('/git/commits',{message:'QuantPort V5 checks '+log.id+' [skip ci]',
      tree:sha(update.sha),parents:[sha(state.parent)]})
    const target=sha(commit.sha)
    try{
      const ref=await request('/git/refs/heads/'+branch,{sha:target,force:false},'PATCH')
      if(ref.object?.sha!==target)throw Error('UNCONFIRMED_PUBLICATION')
    }catch(e){
      // An interrupted connection can hide a successful PATCH. Never
      // reissue it blindly or mark the run successful on a different head.
      if(e.message==='BRANCH_CONFLICT'||await head()!==target)throw e
    }
    return target
  }
  return {read,write}
}
