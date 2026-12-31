import {test} from 'node:test'
import assert from 'node:assert/strict'
import {fetchDart} from '../dart.mjs'

const now=new Date('2026-12-30T16:00:00Z')
const key='X'.repeat(40)
const env={DART_API_KEY:key}
const event={name:'테스트기업',market:'KOSDAQ',title:'[기재정정]단일판매ㆍ공급계약체결',rcept_no:'20261230000001',rcept_dt:'20261230',receipt_time:'09:01'}
const feed={as_of:'20261230',license:{id:'aiksd-public-1.1'},events:[event]}
const api={status:'000',list:[{corp_cls:'Y',corp_name:event.name,report_nm:event.title,rcept_dt:event.rcept_dt,rcept_no:event.rcept_no}]}
const read=(data,env={})=>fetchDart({env,now,fetchImpl:async()=>Response.json(data)})

test('DART public feed checks license and dates, sorts by time, keeps corrections and only canonical links',async()=>{
  const later={...event,rcept_no:'20261230000200',receipt_time:'11:00',market:'KOSPI',url:'https://example.org/'}
  const data=await fetchDart({now,env:{KRX_API_KEY:key},fetchImpl:async(url,options)=>{
    assert.equal(url,'https://aikstockdata.com/data/public/disclosures.json')
    assert.equal(options.redirect,'error')
    assert.equal(options.credentials,'omit')
    return Response.json({...feed,events:[event,later,later,{...event,market:'KONEX'}]})
  }})
  assert.equal(data.mode,'feed')
  assert.equal(data.asOf,'2026-12-30')
  assert.equal(data.items.length,2)
  assert.deepEqual(data.items[0],{label:event.name,value:event.title,date:data.asOf,url:'https://dart.fss.or.kr/dsaf001/main.do?rcpNo='+later.rcept_no})
  assert.match(data.credit,/한국주식데이터/)
  for (const row of [{rcept_dt:'20261231'},{rcept_dt:'20260230'},{name:'<script>'},{rcept_no:'1234&x=1'}])
    await assert.rejects(read({...feed,events:[{...event,...row}]}),{code:'INVALID'})
  await assert.rejects(read({...feed,license:{id:'unknown'}}),{code:'INVALID'})
  await assert.rejects(read({...feed,events:[]}),{code:'EMPTY'})
})

test('OpenDART sends only its key to the official API for the last seven KST dates',async()=>{
  for (const field of ['DART_API_KEY','OPEN_DART_API_KEY','OPENDART_API_KEY']) {
    const result=await fetchDart({now,env:{[field]:key},fetchImpl:async(url,options)=>{
      const u=new URL(url)
      assert.equal(u.origin+u.pathname,'https://opendart.fss.or.kr/api/list.json')
      assert.equal(u.searchParams.get('crtfc_key'),key)
      assert.equal(u.searchParams.get('bgn_de'),'20261225')
      assert.equal(u.searchParams.get('end_de'),'20261231')
      assert.equal(options.redirect,'error')
      return Response.json(api)
    }})
    assert.equal(result.mode,'api')
    assert.equal(result.items[0].value,event.title)
    assert.ok(!JSON.stringify(result).includes(key))
  }
})

test('DART failure responses never expose keys, provider messages or unlicensed data',async()=>{
  for (const [status,code] of [['010','AUTH'],['012','AUTH'],['013','EMPTY'],['020','LIMIT'],['800','UPSTREAM']]) {
    await assert.rejects(read({status,message:key},env),{code,message:code})
  }
  await assert.rejects(fetchDart({now,env,fetchImpl:async url=>{throw Error(url)}}),{code:'UPSTREAM',message:'UPSTREAM'})
  await assert.rejects(read({...api,list:[{...api.list[0],report_nm:key}]},env),{code:'INVALID'})
  await assert.rejects(fetchDart({now,fetchImpl:async()=>new Response('not json')}),{code:'INVALID'})
})
