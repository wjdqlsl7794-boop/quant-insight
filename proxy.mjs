// Same-origin Vercel API. Only the configured Render service receives the session.
export async function relay(req,res,op) {
  res.setHeader('Cache-Control','private, no-store')
  const error = (status,code) => res.status(status).json({error:code})
  const isData=op==='insights'
  const origin = process.env.RENDER_ORIGIN?.trim() || (['insights','styles','style-history','market'].includes(op)?'https://port-kr-market.onrender.com':null)
  if (!/^https:\/\/[a-z0-9-]+\.onrender\.com\/?$/i.test(origin || '')) return error(503,'SETUP')
  const method = req.method
  if (!(op === 'refresh' || isData || op === 'styles' || op === 'style-history' ? ['GET'] : ['GET','POST','DELETE']).includes(method)) return error(405,'METHOD')
  if (op === 'refresh' && process.env.CRON_SECRET &&
      req.headers.authorization !== 'Bearer ' + process.env.CRON_SECRET) return error(401,'LOGIN')
  if (method !== 'GET' && (!req.headers['content-type']?.startsWith('application/json') ||
      req.headers['sec-fetch-site'] === 'cross-site')) return error(403,'FORBIDDEN')
  const id=isData?req.query?.source:null
  if (isData && !['fred','ecos','dart','regime'].includes(id)) return error(400,'SOURCE')
  const cookie = !isData && req.headers.cookie?.split(';').map(s=>s.trim()).find(s=>s.startsWith('port_sid='))
  const body = method === 'POST' ? JSON.stringify(req.body || {}) : undefined
  if (body?.length > 1024) return error(413,'SIZE')
  try {
    const r = await fetch(new URL('/api/'+op+(isData?'?source='+id:''),origin), {
      method, redirect:'error', signal:AbortSignal.timeout(150000),
      headers:{'Content-Type':'application/json', 'Accept':'application/json', cookie:cookie || ''}, body
    })
    if (!r.headers.get('content-type')?.includes('application/json')) return error(503,'COLD')
    const session = r.headers.get('set-cookie')
    if (!isData && session?.startsWith('port_sid=')) res.setHeader('Set-Cookie',session)
    return res.status(r.status).json(await r.json())
  } catch { return error(502,'COLD') }
}
