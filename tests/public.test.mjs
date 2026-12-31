import {test} from 'node:test'
import assert from 'node:assert/strict'
import {app} from '../server.mjs'
import {openFeed,normalizePublic} from '../open-feed.mjs'
import {Readable} from 'node:stream'

const date=new Date('2026-12-30T18:11Z')
const sample=()=>({
  license:{id:'aiksd-public-1.1'},as_of:'20261229',basDt:'20261229',
  items:Array.from({length:2200},(_,i)=>({
    종목명:'공개 종목',종목코드:String(i).padStart(6,'0'),mrktCtg:i<800?'KOSPI':'KOSDAQ',
    basDt:'20261229',clpr:10250,vs:250,fltRt:'2.50',trqu:0,trPrc:0,mrktTotAmt:'12,345,678,900'
  }))
})
test('public data validated independently of the private KRX feed',()=>{
  const raw=sample()
  raw.items.push({mrktCtg:'KONEX'})
  const out=normalizePublic(raw,date)
  assert.equal(out.stocks.length,2200)
  assert.equal(out.stocks[0].code,'000000')
  assert.equal(out.stocks[0].rate,2.5)
  assert.equal(out.asOf,'2026-12-29')
  for(const corrupt of [x=>x.license.id='other',x=>x.items[0].basDt='20261228',
    x=>x.items[0].clpr=null,x=>x.items[1].종목코드='000000',x=>x.items.pop()&&x.items.splice(600)]){
    const row=sample()
    corrupt(row)
    assert.throws(()=>normalizePublic(row,date))
  }
})
test('public fetch sends no credentials, shares requests, keeps valid quotes if provider fails',async()=>{
  let calls=0,now=date
  const feed=openFeed({clock:()=>now,fetchImpl:async(url,opts)=>{
    calls++
    assert.equal(url,'https://aikstockdata.com/data/public/quotes.json')
    assert.equal(opts.credentials,'omit')
    assert.equal(opts.redirect,'error')
    assert.deepEqual(Object.keys(opts.headers),['Accept'])
    return calls===1?Response.json(sample()):new Response(null,{status:502})
  }})
  const [a,b]=await Promise.all([feed.get(),feed.get()])
  assert.equal(a.snapshot.source,'AIK')
  assert.equal(a.snapshot,b.snapshot)
  assert.equal(calls,1)
  now=new Date(now.getTime()+31*60000)
  assert.deepEqual(await feed.get(),{snapshot:a.snapshot,error:'UPSTREAM'})
  assert.equal(calls,2)
})
test('public access works with no password and rejects every private fallback',async t=>{
  let raw=normalizePublic(sample(),date),privateCalls=0
  const server=await app({env:{KRX_API_KEY:'test-key',PORT_PASSWORD:'short'},load:async()=>{privateCalls++},
    publicFeed:{get:async()=>({snapshot:raw})}})
  t.after(()=>server.emit('close'))
  async function call(url,method='GET'){
    const req=Object.assign(Readable.from([]),{url,method,headers:{}})
    const out={}
    await server.listeners('request')[0](req,{
      setHeader(k){assert.notEqual(k,'Set-Cookie')},writeHead(s){out.code=s},end(raw){out.body=JSON.parse(raw)}
    })
    return out
  }
  assert.equal((await call('/api/public')).body.stocks.length,2200)
  assert.equal((await call('/api/public','POST')).code,405)
  assert.equal((await call('/api/market')).code,503)
  raw={...raw,source:'KRX'}
  assert.deepEqual(await call('/api/public?admin=1'),{code:503,body:{error:'UPSTREAM'}})
  assert.equal(privateCalls,0)
})
test('accept reviewed AIK terms v1.2 but keep schema guards and reject future terms',()=>{
  const raw=sample()
  raw.license.id='aiksd-public-1.2'
  assert.equal(normalizePublic(raw,date).stocks.length,2200)
  raw.items[1].종목코드='000000'
  assert.throws(()=>normalizePublic(raw,date))
  const changed=sample()
  changed.license.id='aiksd-public-1.3'
  assert.throws(()=>normalizePublic(changed,date))
})
