import {gzipSync} from 'node:zlib'
import {equityWindow} from '../market-intel-feed.mjs'

// Never accepts URLs, tickers or portfolio inputs. A short memory cache keeps
// overlapping requests from fetching the same public days more than once.
export function windowHandler(get=equityWindow,now=Date.now){
  let last,pending,retry=0
  return async function prices(req,res){
    const fail=(status,error)=>{
      res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'})
      res.end(JSON.stringify({error}))
    }
    if(req.method!=='GET')return fail(405,'METHOD')
    if(now()>=retry){
      pending??=Promise.resolve().then(()=>get()).then(data=>{
        if(last&&last.asOf>data.asOf)throw Error('older')
        const body=gzipSync(JSON.stringify(data),{level:5})
        if(body.length>4100000)throw Error('size')
        last={body,asOf:data.asOf,time:now()}
        retry=now()+1800000
      }).catch(()=>{retry=now()+90000}).finally(()=>{pending=null})
      await pending
    }
    if(!last||now()-last.time>86400000)return fail(503,'INCOMPLETE_HISTORY')
    res.statusCode=200
    res.setHeader('Content-Type','application/json; charset=utf-8')
    res.setHeader('Content-Encoding','gzip')
    res.setHeader('Cache-Control','public, max-age=90')
    res.setHeader('Vercel-CDN-Cache-Control','public, s-maxage=900, stale-while-revalidate=600')
    res.setHeader('X-Price-Date',last.asOf)
    res.end(last.body)
  }
}
export default windowHandler()
