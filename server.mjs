import {serviceEnvironments} from './service-environment.mjs'
import {etfFeed} from './etf-feed.mjs'
import historyAPI from './api/history.js'
import prices from './api/prices.js'
import {pipeline} from './pipeline.mjs'
import {forLedger,validateArchive,publicationStatus} from './archive.mjs'
import {collectPulse} from './public-macro.mjs'
import {styleFeed,styleHistory} from './style-feed.mjs'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {privateWeb} from './private-web10.mjs'
import {randomBytes, timingSafeEqual} from 'node:crypto'
import {loadMarket} from './feed.mjs'
import {marketStore} from './market-store.mjs'
import {benchmarkApi} from './benchmark-status.mjs'
import {benchmarkProvider} from './benchmark-provider.mjs'
import {insightsStore} from './insights.mjs'
import {openFeed} from './open-feed.mjs'

const publicFiles = new Map([
  ...['indices','etf'].flatMap(id=>[['/'+id+'.html',[id+'.html','text/html']],['/'+id+'.css',[id+'.css','text/css']]]),
  ...['indices','etf','etf-v6','index-v6','screen-v6','financial-v6','analysis-v6','scenario-v6','basket-v8','comparison-v8','public-summary-v8','board-v8'].map(id=>['/'+id+'.js',[id+'.js','text/javascript']]),
  ...['replay-v5', 'definitions-v5', 'replay-engine-v5', 'sector-map', 'risk-snapshot', 'sectors', 'confirmation-v5', 'sector-data', 'screen-v5', 'risk-v5', 'fundamental-v5', 'sector-engine', 'financial-snapshot', 'sort-v5', 'desk-v5', 'route-v5'].map(id=>['/'+id+'.js',[id+'.js','text/javascript']]),
  ['/sectors.html',['sectors.html','text/html']],['/sectors.css',['sectors.css','text/css']],['/desk-v5.css',['desk-v5.css','text/css']],
  ...['stocks','backtest','methodology','calendar'].map(id=>['/'+id+'.html',[id+'.html','text/html']]),
  ...['stocks','stock-engine','backtest','backtest-engine','session-basis','factor-lab10','factor-lab10-view','methodology','calendar','calendar-engine','price-cache','study-snapshot','study-view','long-history','kalman','kalman-view','episodes','episode-math'].map(id=>['/'+id+'.js',[id+'.js','text/javascript']]),
  ...['stocks','backtest','guide','kalman','episodes','board-v8'].map(id=>['/'+id+'.css',[id+'.css','text/css']]),
  ['/lab.html',['lab.html','text/html']],['/terminal.css',['terminal.css','text/css']],
  ...['terminal','overview','lab','lab-math','kr-model','index-strategies','terminal-chart','intelligence','macro-desk','initial-edition','style-math','style-lab'].map(id=>['/'+id+'.js',[id+'.js','text/javascript']]),
  ...['intelligence','macro-desk','style-lab'].map(id=>['/'+id+'.css',[id+'.css','text/css']]),
  ['/', ['index.html','text/html']], ['/admin', ['index.html','text/html']], ['/app.js', ['app.js','text/javascript']],
  ['/ui.css', ['ui.css','text/css']], ['/logo.svg', ['logo.svg','image/svg+xml']], ['/cover.svg', ['cover.svg','image/svg+xml']],
  ['/data.html', ['data.html','text/html']], ['/data.css', ['data.css','text/css']],
  ['/data.js', ['data.js','text/javascript']], ['/history.js', ['history.js','text/javascript']],
  ['/factors.html', ['factors.html','text/html']], ['/factors.css', ['factors.css','text/css']],
  ...['factors','factor-store','factor-stats','factor-csv'].map(id=>['/'+id+'.js',[id+'.js','text/javascript']]),
  ['/regime.html', ['regime.html','text/html']], ['/regime.css',['regime.css','text/css']],
  ...['regime','regime-model','regime-input'].map(id=>['/'+id+'.js',[id+'.js','text/javascript']]),
  ['/styles.html',['styles.html','text/html']], ['/research.css',['research.css','text/css']],
  ...['research','styles','style-names','quant-stats','style-stats','brief','rotation','rotation-store','rotation-view','leg-data','leg-view'].map(id=>['/'+id+'.js',[id+'.js','text/javascript']]),
  ['/model.js', ['model.js','text/javascript']]
])
const safeEqual = (a, b) => {
  const x = Buffer.from(a), y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}
const minAdminPasswordLength = 9
const sessionAge = 12 * 3600
// One Render process. A revoked cookie is unusable immediately, even if copied.
// A restart signs out all browsers. Neither passwords nor IDs are logged or persisted.
function adminSessions(clock){
  const active=new Map()
  const current=id=>(active.get(id)??0)>clock()
  const read=cookie=>/(?:^|;\s*)port_sid=([a-f0-9]{64})(?:;|$)/.exec(cookie||'')?.[1]
  function renew(previous){
    active.delete(previous)
    const now=clock()
    for(const [id,end] of active)if(end<=now)active.delete(id)
    if(active.size>=128)active.delete(active.keys().next().value)
    const id=randomBytes(32).toString('hex')
    active.set(id,now+sessionAge*1000)
    return id
  }
  return {read,current,renew,revoke:id=>active.delete(id),remaining:id=>Math.max(0,(active.get(id)??0)-clock())}
}
function session(id,secure) {
  return 'port_sid='+id+'; HttpOnly; SameSite=Strict; Path=/; Max-Age='+(id?sessionAge:0)+(secure?'; Secure':'')
}
export async function app(options={}) {
  const {general:env,benchmark:benchmarkEnv} = serviceEnvironments(options.env ?? process.env)
  const {load = now => loadMarket({env,now}), publicFeed=openFeed(), research=pipeline({env,feed:publicFeed}),
    insights=insightsStore({env}), styles=styleFeed({env,log:console.info}), history=styleHistory({env})} = options
  const pass = env.PORT_PASSWORD || ''
  const clock=options.sessionClock??Date.now
  const sessions=adminSessions(clock)
  const etfs=etfFeed({env})
  const feedReady = !!(env.KRX_API_KEY?.trim() || env.DATA_GO_KR_KEY?.trim())
  const trimmedPass = pass.trim()
  const tooShort = Array.from(trimmedPass).length < minAdminPasswordLength
  const loginReady = !tooShort && trimmedPass !== benchmarkEnv.BENCHMARK_FSC_CONTROL_KEY?.trim() && !['BENCHMARK_SERVICE_TOKEN','FINANCE_API_KEY','KRX_API_KEY','DATA_GO_KR_KEY','CUSTOMS_API_KEY','FRED_API_KEY',
    'ECOS_API_KEY','BOK_API_KEY','DART_API_KEY','OPEN_DART_API_KEY','OPENDART_API_KEY'].some(name=>trimmedPass===env[name]?.trim())
  const store = await marketStore({load, directory: env.DATA_DIR})
  const benchmark = benchmarkApi(() => store.peek())
  const privateBenchmark = benchmarkProvider({env:benchmarkEnv, readCachedMarket:() => store.peek(), readComparisonMarket:() => store.peek().snapshot})
  const failures = new Map()
  let pulse,requests=[]
  async function riskNow(){
    if(pulse)return pulse
    requests=requests.filter(t=>Date.now()-t<60000)
    if(requests.length>=2)return []
    requests.push(Date.now())
    pulse=collectPulse({env}).catch(()=>[]).finally(()=>{pulse=null})
    return pulse
  }
  const web = createServer(async (req,res) => {
    const json = (status,data) => {
      res.writeHead(status, {'Content-Type':'application/json; charset=utf-8'})
      res.end(JSON.stringify(data))
    }
    res.setHeader('Cache-Control','private, no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
    try {
      const {pathname:path,searchParams} = new URL(req.url, 'http://localhost')
      const {method,headers} = req
      if (path.startsWith('/api/benchmark/')) {
        const reply = await privateBenchmark(method, path, searchParams, headers.authorization) ?? benchmark(method, path, searchParams)
        return json(reply.status, reply.body)
      }
      if (method === 'GET' && path === '/healthz') return json(200,{ok:true})
      // Admin read readiness. Keep liveness independent of data availability.
      // This never calls the upstream API or exposes holdings/configuration.
      if (method === 'GET' && path === '/readyz') {
        const {snapshot,error}=store.peek()
        const ok=Boolean(feedReady && loginReady && snapshot?.stocks?.length)
        return json(ok?200:503,{ok,degraded:!ok||Boolean(error)})
      }
      if (['GET','HEAD'].includes(method) && publicFiles.has(path)) {
        const [file,mime] = publicFiles.get(path)
        const data = await readFile(new URL('./public/' + file,import.meta.url))
        res.writeHead(200, {'Content-Type': mime+'; charset=utf-8'})
        return res.end(method === 'HEAD' ? undefined : data)
      }
      if(path==='/api/etf'){
        if(method!=='GET')return json(405,{error:'METHOD'})
        return json(200, await etfs.get())
      }
      if (path==='/api/history')return await historyAPI(req,res)
      if (path==='/api/prices')return await prices(req,res)
      if (path==='/api/research'||path==='/api/edition'){
        if(method!=='GET')return json(405,{error:'METHOD'})
        if(path==='/api/edition'&&searchParams.get('runs')==='1')return json(200,await publicationStatus())
        const archive=path==='/api/edition'||searchParams.get('edition')==='1'
        const result=path==='/api/edition'?await research.read():await research.get({archive})
        if(!result)return json(503,{error:'COLD'})
        if(archive){
          const edition=forLedger(result)
          return validateArchive(edition)?json(200,edition):json(503,{error:'INVALID'})
        }
        // Only relative levels on style observation dates are needed in the browser.
        const dates=new Set(result.market.styles.flatMap(style=>style.series.flatMap(r=>[r.baseDate,r.date])))
        const matched=(result.market.kospi||[]).filter(r=>dates.has(r.date)&&Number.isFinite(r.value)&&r.value>0)
        const kospi=matched.map(r=>({date:r.date,value:r.value/matched[0].value*100}))
        const view={...result,market:{...result.market,kospi}}
        const risk=result.macro?.risk??[]
        if(!risk.some(r=>r.source==='FRED')&&env.FRED_API_KEY){
          const rows=await riskNow()
          return json(200,{...view,macro:{...result.macro,risk:[...risk,...rows]}})
        }
        return json(200,view)
      }
      if (path === '/api/insights') {
        if (method !== 'GET') return json(405,{error:'METHOD'})
        const result=await insights.get(searchParams.get('source'))
        return json(result.error==='SOURCE'?400:200,result)
      }
      // The public feed has no access to the private store, credentials or sessions.
      if (path === '/api/public') {
        if (method !== 'GET') return json(405,{error:'METHOD'})
        const {snapshot,error} = await publicFeed.get()
        if (snapshot?.source !== 'AIK') return json(503,{error:'UPSTREAM'})
        return json(200,{...snapshot,warning:error || null})
      }
      if (!['/api/market','/api/refresh','/api/styles','/api/style-history'].includes(path)) return json(404,{error:'NOT_FOUND'})
      if(path!=='/api/refresh'){
        res.setHeader('CDN-Cache-Control','no-store')
        res.setHeader('Vercel-CDN-Cache-Control','no-store')
        res.setHeader('Cross-Origin-Resource-Policy','same-origin')
        res.setHeader('Vary','Cookie')
        if(headers['sec-fetch-site']&&!['same-origin','none'].includes(headers['sec-fetch-site']))return json(403,{error:'FORBIDDEN'})
      }
      // Authentication and approved research have no live-quote dependency.
      const marketRoute=path==='/api/market'
      const sessionView=marketRoute&&searchParams.get('view')==='session'
      const researchView=marketRoute&&searchParams.get('view')==='research'
      const logout=marketRoute&&method==='DELETE'&&!searchParams.has('view')
      if(sessionView&&searchParams.size!==1)return json(400,{error:'VIEW'})
      if(sessionView&&!['GET','POST'].includes(method))return json(405,{error:'METHOD'})
      if (!feedReady&&!sessionView&&!researchView&&!logout) return json(503,{error:'SETUP'})
      if (path === '/api/refresh' && method === 'GET') {
        if (import.meta.main) void insights.warm()
      if(env.RENDER && env.DATA_GO_KR_KEY?.trim())void etfs.get().catch(()=>console.warn('etf_failed','UPSTREAM'))
        const {error,snapshot} = await store.get()
        if (error || !snapshot) return json(503, {ok:false,error:error || 'UPDATE'})
        const {source,asOf,fetchedAt,stocks} = snapshot
        return json(200,{ok:true,source,asOf,fetchedAt,count:stocks.length})
      }
      if (!loginReady) return json(503,{error:'ACCESS_SETUP'})
      let sid=sessions.read(headers.cookie)
      const loginRequired=()=>json(401,{error:'LOGIN'})
      if(marketRoute&&searchParams.has('view')&&!sessionView){
        if(method!=='GET')return json(405,{error:'METHOD'})
        if(!sessions.current(sid))return loginRequired()
        if(searchParams.size!==1||!researchView)return json(400,{error:'VIEW'})
        const result=await privateWeb({directory:env.DATA_DIR,market:feedReady?store.peek():{},clock})
        return sessions.current(sid)?json(200,{...result,sessionTTL:sessions.remaining(sid)}):loginRequired()
      }
      if (path === '/api/styles' || path === '/api/style-history') {
        if (method !== 'GET') return json(405,{error:'METHOD'})
        if(!sessions.current(sid))return loginRequired()
        const {snapshot,error}=await (path==='/api/style-history'?history:styles).get()
        if(!sessions.current(sid))return loginRequired()
        return snapshot ? json(200,{...snapshot,warning:error||null}) : json(503,{error:error||'UPSTREAM'})
      }
      if (!marketRoute || !['GET','POST','DELETE'].includes(method)) return json(405,{error:'METHOD'})
      if (method !== 'GET' && (!headers['content-type']?.startsWith('application/json') ||
          headers['sec-fetch-site'] === 'cross-site')) return json(403,{error:'FORBIDDEN'})
      const secure = !!(env.RENDER || env.NODE_ENV === 'production' || headers['x-forwarded-proto'] === 'https')
      if (method === 'DELETE') {
        sessions.revoke(sid)
        res.setHeader('Set-Cookie',session('', secure))
        return json(200,{ok:true})
      }
      let manual = false
      if (method === 'POST') {
        let raw = ''
        for await (const chunk of req) {
          raw += chunk.toString()
          if (raw.length > 1024) return json(413,{error:'SIZE'})
        }
        let payload
        try { payload = JSON.parse(raw) } catch { return json(400,{error:'JSON'}) }
        if(sessionView&&(typeof payload?.password!=='string'||Object.keys(payload).length!==1))return json(400,{error:'JSON'})
        if (typeof payload?.password === 'string') {
          const client = req.socket.remoteAddress
          const now = Date.now()
          for (const [key,f] of failures) if (now >= f.until) failures.delete(key)
          const tries = failures.get(client) || {until: now+60000,count:0}
          if (tries.count >= 8) return json(429,{error:'LIMIT'})
          if (!safeEqual(payload.password, pass)) {
            tries.count++
            failures.set(client, tries)
            return json(401,{error:'PASSWORD'})
          }
          sid=sessions.renew(sid)
          failures.delete(client)
          res.setHeader('Set-Cookie',session(sid,secure))
        }
        manual = payload?.refresh === true
      }
      if(!sessions.current(sid))return loginRequired()
      if(sessionView)return json(200,{authenticated:true,sessionTTL:sessions.remaining(sid)})
      const {error, snapshot, checkedAt} = await store.get(manual)
      if(!sessions.current(sid))return loginRequired()
      if (!snapshot) return json(503,{error:error || 'UPSTREAM'})
      const {populationControl, ...view} = snapshot
      return json(200,{...view, warning:error || null, checkedAt, sessionTTL:sessions.remaining(sid)})
    } catch {
      if (!res.headersSent) json(500,{error:'SERVER'})
      else res.end()
    }
  })
  // Scheduled checks and cold starts collect independently of browser authentication.
  web.once('listening', () => {
    if (!feedReady) console.warn('feed_setup_required')
    if (!loginReady) console.info('admin_disabled', !trimmedPass ? 'unset' : tooShort ? 'too_short' : 'use_distinct_password')
  })
  if (import.meta.main) {
    // The existing Render service can prefetch independently of the admin UI.
    // Style reads share the KST cache and never block market or macro responses.
    const warmResearch=()=>{
      void insights.warm()
      if(env.RENDER && env.DATA_GO_KR_KEY?.trim())void etfs.get().catch(()=>console.warn('etf_failed','UPSTREAM'))
      if (env.RENDER && env.KRX_API_KEY?.trim()) {
        void styles.get().catch(()=>console.warn('style_failed','UPSTREAM'))
      }
    }
    const timer=setInterval(warmResearch,15*60000)
    timer.unref()
    web.once('close',()=>clearInterval(timer))
    web.once('listening',warmResearch)
  }
  if (feedReady) {
    const interval = setInterval(()=>store.get(), 60000)
    interval.unref()
    web.once('close',()=>clearInterval(interval))
    web.once('listening',()=>store.get())
  }
  return web
}
if (import.meta.main) {
  const server = await app()
  const port = Number(process.env.PORT || 3100)
  server.listen(port, process.env.RENDER ? '0.0.0.0' : '127.0.0.1', () => console.log('Port listening on', port))
}
