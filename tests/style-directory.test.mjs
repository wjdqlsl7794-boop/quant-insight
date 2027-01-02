import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
const src=readFileSync(new URL('../public/board-v8.js',import.meta.url),'utf8')
const code=src.slice(src.indexOf("let sessionState="),src.indexOf("if(!factor){\n  window.addEventListener('pagehide'"))
function directory(status,body={},hostname='quantport.vercel.app'){
  const requests=[]
  const ctx={location:{hostname},source:(_,name)=>name,tab:'master',factor:false,render(){},
    AbortSignal,setTimeout:()=>1,clearTimeout(){},
    async fetch(url,opts){requests.push({url,opts});return {status,ok:status===200,json:async()=>body}}}
  vm.runInNewContext(code,ctx)
  return {...ctx,requests}
}
test('one styles entry for actual KRX and WiseIndex metadata, no private feed',()=>{
  assert.match(src,/master:'MasterDB 장기지수'/)
  assert.doesNotMatch(src,/fn:'FnIndex'|wise:'WiseIndex'/)
  const html=directory().longStyles()
  for(const name of ['WMI500 순수가치','WMI500 순수성장','WISE 로우볼','WISE 스마트베타 Quality','KOSPI200 고배당','KOSPI','KOSDAQ','대형주','중형주','소형주'])assert.ok(html.includes(name))
  assert.doesNotMatch(html,/LICENSE_PENDING|iframe|<table|<svg|\.xlsx|\.sqlite/)
  assert.match(html,/rel="noreferrer noopener" href="http:\/\/127.0.0.1:3718\/open-styles"/)
})
test('verified same-origin session grants a status badge only',async()=>{
  const page=directory(200,{authenticated:true,sessionTTL:30000})
  await page.checkAdmin()
  assert.equal(page.requests.length,1)
  assert.equal(page.requests[0].url,'/api/market?view=session')
  assert.equal(page.requests[0].opts.cache,'no-store')
  assert.equal(page.requests[0].opts.credentials,'same-origin')
  assert.match(page.longStyles(),/웹 관리자 로그인 완료/)
  page.dropSession()
  assert.doesNotMatch(page.longStyles(),/로그인 완료/)
})
test('guest, offline, invalid and expired status do not show admin',async()=>{
  for(const [status,auth,ttl] of [[401,true,100],[503,true,100],[200,true,0],[200,0,3000],[200,true,undefined]]){
    const page=directory(status,{authenticated:auth,sessionTTL:ttl})
    await page.checkAdmin()
    assert.doesNotMatch(page.longStyles(),/로그인 완료/)
    assert.ok(page.longStyles().includes(status===401?'공개 화면':'웹 인증 연결 지연'))
  }
})
test('on-device directory keeps pairing local and never calls out',async()=>{
  const page=directory(200,{},'127.0.0.1')
  await page.checkAdmin()
  assert.equal(page.requests.length,0)
  assert.match(page.longStyles(),/href="\/admin#master"/)
})
