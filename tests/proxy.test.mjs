import test from 'node:test'
import assert from 'node:assert/strict'
import {relay} from '../proxy.mjs'
test('gateway rejects alternate hosts, filters cookies, never follows redirects',async t=>{
  const original=process.env.RENDER_ORIGIN
  t.after(()=>{if(original===undefined)delete process.env.RENDER_ORIGIN;else process.env.RENDER_ORIGIN=original})
  const req={method:'GET',headers:{cookie:'other=private; port_sid=test; token=private'}}
  const res={setHeader(){},status(v){this.code=v;return this},json(body){this.data=body}}
  process.env.RENDER_ORIGIN='https://port.onrender.com.example.org'
  await relay(req,res,'market')
  assert.equal(res.code,503)
  process.env.RENDER_ORIGIN='https://port.onrender.com'
  let args
  t.mock.method(globalThis,'fetch',async (...call)=>{args=call;return Response.json({ok:true})})
  await relay(req,res,'market')
  assert.equal(res.code,200)
  assert.equal(args[0].toString(),'https://port.onrender.com/api/market')
  assert.equal(args[1].headers.cookie,'port_sid=test')
  assert.equal(args[1].redirect,'error')
})
