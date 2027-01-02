// Same-origin Vercel API. Only the configured Render service receives the session.
export async function relay(req,res,op) {
  res.setHeader('Cache-Control','private, no-store')
  const error = (status,code) => res.status(status).json({error:code})
  const isData=op==='insights',readOnly=isData||op==='research'||op==='etf'
  const protectedOp=['market','styles','style-history'].includes(op)
  if(protectedOp){
    res.setHeader('CDN-Cache-Control','no-store')
    res.setHeader('Vercel-CDN-Cache-Control','no-store')
    res.setHeader('Cross-Origin-Resource-Policy','same-origin')
    res.setHeader('Vary','Cookie')
    if(req.headers['sec-fetch-site']&&!['same-origin','none'].includes(req.headers['sec-fetch-site']))return error(403,'FORBIDDEN')
  }
  const privateView=op==='market'&&Object.hasOwn(req.query??{},'view')
  if(privateView&&req.method!=='GET')return error(405,'METHOD')
  if(privateView&&(req.query.view!=='research'||Object.keys(req.query).length!==1))return error(400,'VIEW')
  const origin = process.env.RENDER_ORIGIN?.trim() || (['etf','insights','research','styles','style-history','market'].includes(op)?'https://port-kr-market.onrender.com':null)
  if (!/^https:\/\/[a-z0-9-]+\.onrender\.com\/?$/i.test(origin || '')) return error(503,'SETUP')
  const method = req.method
  if (!(op === 'refresh' || readOnly || op === 'styles' || op === 'style-history' ? ['GET'] : ['GET','POST','DELETE']).includes(method)) return error(405,'METHOD')
  if (op === 'refresh' && process.env.CRON_SECRET &&
      req.headers.authorization !== 'Bearer ' + process.env.CRON_SECRET) return error(401,'LOGIN')
  if (method !== 'GET' && (!req.headers['content-type']?.startsWith('application/json') ||
      req.headers['sec-fetch-site'] === 'cross-site')) return error(403,'FORBIDDEN')
  const id=isData?req.query?.source:null
  if (isData && !['fred','ecos','dart','regime'].includes(id)) return error(400,'SOURCE')
  const cookie = protectedOp && req.headers.cookie?.split(';').map(s=>s.trim()).find(s=>s.startsWith('port_sid='))
  if(privateView&&!cookie)return error(401,'LOGIN')
  const body = method === 'POST' ? JSON.stringify(req.body || {}) : undefined
  if (body?.length > 1024) return error(413,'SIZE')
  try {
    // Only idempotent reads may be replayed. Keep auth, quota and provider
    // responses intact. A platform wake page can be HTML even with status 200.
    const recovery=method==='GET'&&(protectedOp||op==='refresh')
    const deadline=Date.now()+(privateView?18000:140000)
    const attempts=recovery?4:readOnly?7:1
    const path='/api/'+op+(isData?'?source='+id:privateView?'?view=research':'')
    let r,payload
    for(let i=0;i<attempts;i++){
      if(i){
        const wait=Math.min(15000,(recovery?1000:3000)*2**(i-1))
        if(Date.now()+wait>=deadline)break
        await new Promise(resolve=>setTimeout(resolve,wait))
      }
      const left=deadline-Date.now()
      if(left<=0)break
      r=null
      try{
        const budget=recovery&&i<attempts-1?Math.min(left,privateView?4000:35000):left
        const upstream=await fetch(new URL(path,origin),{
          method,redirect:'error',signal:AbortSignal.timeout(budget),
          headers:{'Content-Type':'application/json','Accept':'application/json',cookie:cookie||''},body
        })
        const transient=[502,503,504].includes(upstream.status)
        if(!upstream.headers.get('content-type')?.includes('application/json')){
          await upstream.body?.cancel()
          if(!transient&&upstream.status!==200)return error(503,'COLD')
          continue
        }
        payload=await upstream.json()
        if(recovery&&transient&&(!payload?.error||payload.error==='COLD'))continue
        r=upstream
        break
      }catch{ /* bounded by the shared wall-clock deadline */ }
    }
    if(!r)return error(503,'COLD')
    const session = r.headers.get('set-cookie')
    if (op==='market' && method!=='GET' && session?.startsWith('port_sid=')) res.setHeader('Set-Cookie',session)
    if(privateView){
      if(!r.ok)return error(r.status,r.status===401?'LOGIN':'UNAVAILABLE')
      if(payload?.schema!=='qp.admin.1')return error(503,'UNAVAILABLE')
    }
    return res.status(r.status).json(payload)
  } catch { return error(502,'COLD') }
}
