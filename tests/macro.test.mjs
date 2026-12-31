import test from 'node:test'
import assert from 'node:assert/strict'
import {fetchEcos,fetchFred} from '../macro.mjs'

const now=new Date('2026-12-30T16:01:00Z') // Dec 31 KST
const env={FRED_API_KEY:'a'.repeat(32),ECOS_API_KEY:'localfixturekey'}

test('FRED CSV splits frequencies, uses header IDs and separate dates, skips non-observations',async()=>{
  let calls=0
  const result=await fetchFred({now,fetchImpl:async(url,options)=>{
    calls++
    assert.equal(options.credentials,'omit')
    assert.equal(options.redirect,'error')
    const query=new URL(url).searchParams
    if (query.get('id')==='DFF') {
      assert.equal(query.get('cosd'),'2026-12-01')
      return new Response('observation_date,DFF\n2026-12-28,4\n2026-12-29,.\n2026-12-30,4.02')
    }
    assert.equal(query.get('cosd'),'2026-12-01,2026-12-01')
    return new Response('observation_date,DGS2,DGS10\r\n2026-12-28,3,4.2\r\n2026-12-29,3.01,4.35\r\n2026-12-30,,.\r\n')
  }})
  assert.equal(calls,2)
  assert.equal(result.mode,'feed')
  assert.equal(result.source,'FRED')
  assert.equal(result.asOf,'2026-12-30')
  assert.deepEqual(result.items.map(i=>[i.value,i.prev,i.date]),[
    ['4.35%','4.20%','2026-12-29'],['3.01%','3.00%','2026-12-29'],['4.02%','4.00%','2026-12-30']
  ])
})

test('FRED API limits the observation window, supports zero and keeps API keys private',async()=>{
  const ids=[]
  const result=await fetchFred({now,env,fetchImpl:async(url,options)=>{
    const query=new URL(url).searchParams
    assert.equal(query.get('api_key'),env.FRED_API_KEY)
    assert.equal(query.get('observation_end'),'2026-12-31')
    assert.equal(options.cache,'no-store')
    ids.push(query.get('series_id'))
    return Response.json({observations:[{date:'2026-12-24',value:'0'},{date:'2026-12-23',value:'-0.03'}]})
  }})
  assert.deepEqual(ids,['DGS10','DGS2','DFF'])
  assert.equal(result.mode,'api')
  assert.equal(result.items[0].value,'0.00%')
  assert.equal(result.items[0].prev,'-0.03%')
  assert.match(result.credit,/not endorsed/)
  assert.ok(!JSON.stringify(result).includes(env.FRED_API_KEY))
})

test('FRED feed unavailable → independent Treasury rates, including prior month around New Year',async()=>{
  const days=['2027-01-04','2026-12-31']
  const feed=await fetchFred({now:new Date('2027-01-05'),fetchImpl:async url=>{
    if (url.startsWith('https://fred.')) return new Response('Unavailable',{status:503})
    const day=days.shift()
    assert.equal(new URL(url).searchParams.get('field_tdr_date_value_month'),day.replaceAll('-','').slice(0,6))
    return new Response('<feed><entry><m:properties><d:NEW_DATE m:type="Edm.DateTime">'+day+'T00:00:00</d:NEW_DATE><d:BC_10YEAR>4.18</d:BC_10YEAR><d:BC_2YEAR>3.7</d:BC_2YEAR></m:properties></entry></feed>')
  }})
  assert.equal(feed.source,'미국 재무부')
  assert.equal(feed.asOf,'2027-01-04')
  assert.deepEqual(feed.items.map(i=>i.prev),['4.18%','3.70%'])
})

test('ECOS uses daily series IDs, KST and a backend-only alias, formats the correct units',async()=>{
  const result=await fetchEcos({now,env:{BOK_API_KEY:env.ECOS_API_KEY},fetchImpl:async(url,options)=>{
    assert.equal(options.redirect,'error')
    const path=new URL(url).pathname.split('/')
    const [, , ,key, , , , ,table,cycle,start,end,id]=path
    assert.deepEqual([key,cycle,start,end],[env.ECOS_API_KEY,'D','20261201','20261231'])
    const value={'0101000':'2.5','010200000':'2.816','0000001':'1,450.5'}[id]
    return Response.json({StatisticSearch:{row:[{STAT_CODE:table,ITEM_CODE1:id,TIME:'20261230',DATA_VALUE:value}]}})
  }})
  assert.equal(result.source,'ECOS')
  assert.equal(result.asOf,'2026-12-30')
  assert.deepEqual(result.items.map(i=>i.value),['2.50%','2.816%','1,450.50원'])
  assert.ok(!JSON.stringify(result).includes(env.ECOS_API_KEY))
  assert.ok(!('prev' in result.items[0]))
})

test('ECOS rejects missing, sample or invalid keys and mismatched data',async()=>{
  await assert.rejects(fetchEcos({now}),{code:'KEY_REQUIRED'})
  await assert.rejects(fetchEcos({now,env:{ECOS_API_KEY:'sample'}}),{code:'AUTH'})
  for (const [data,code] of [
    [{RESULT:{CODE:'INFO-100'}},'AUTH'],[{RESULT:{CODE:'INFO-200'}},'EMPTY'],
    [{StatisticSearch:{row:[{STAT_CODE:'wrong',TIME:'20261230',DATA_VALUE:'1'}]}},'INVALID']
  ]) await assert.rejects(fetchEcos({now,env,fetchImpl:async()=>Response.json(data)}),{code})
})

test('Keyed errors are sanitized and never replaced by alternate sources',async()=>{
  for (const provider of [fetchEcos,fetchFred]) {
    await assert.rejects(provider({now,env,fetchImpl:async url=>{throw new Error(url)}}),{message:'UPSTREAM',code:'UPSTREAM'})
    await assert.rejects(provider({now,env,fetchImpl:async()=>new Response('',{status:429})}),{code:'LIMIT'})
  }
  await assert.rejects(fetchFred({now,env,fetchImpl:async()=>Response.json({error_message:'api_key '+env.FRED_API_KEY},{status:400})}),{message:'AUTH',code:'AUTH'})
  for (const row of [{date:'2027-01-01',value:'1'},{date:'2026-12-27',value:'invalid'}]) {
    await assert.rejects(fetchFred({now,env,fetchImpl:async()=>Response.json({observations:[row]})}),{code:'INVALID'})
  }
})
