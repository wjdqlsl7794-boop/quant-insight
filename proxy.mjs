// Same-origin Vercel API. Only the configured Render service receives the session.
export async function relay(req,res,op) {
  res.setHeader('Cache-Control','private, no-store')
  const error = (status,code) => res.status(status).json({error:code})
  const isData=op==='insights',readOnly=isData||op==='research'||op==='etf'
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
  const cookie = !readOnly && req.headers.cookie?.split(';').map(s=>s.trim()).find(s=>s.startsWith('port_sid='))
  const body = method === 'POST' ? JSON.stringify(req.body || {}) : undefined
  if (body?.length > 1024) return error(413,'SIZE')
  try {
    const deadline=Date.now()+140000
    const attempts=readOnly?7:1
    let r
    for(let i=0;i<attempts;i++){
      if(i)await new Promise(resolve=>setTimeout(resolve,Math.min(15000,3000*2**(i-1))))
      if(Date.now()>=deadline)break
      try{
        r = await fetch(new URL('/api/'+op+(isData?'?source='+id:''),origin), {
      method, redirect:'error', signal:AbortSignal.timeout(Math.max(1,deadline-Date.now())),
      headers:{'Content-Type':'application/json', 'Accept':'application/json', cookie:cookie || ''}, body
    })
        if(r.headers.get('content-type')?.includes('application/json'))break
        if(!readOnly||![200,502,503,504].includes(r.status))return error(503,'COLD')
        await r.body?.cancel()
        r=null
      }catch{r=null}
    }
    if(!r)return error(503,'COLD')
    const session = r.headers.get('set-cookie')
    if (!readOnly && session?.startsWith('port_sid=')) res.setHeader('Set-Cookie',session)
    return res.status(r.status).json(await r.json())
  } catch { return error(502,'COLD') }
}
