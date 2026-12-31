import {fetchDart} from './dart.mjs'
import {fetchFred,fetchEcos} from './macro.mjs'

const readers = {fred:fetchFred,ecos:fetchEcos,dart:fetchDart}
const ttl = {dart:900000,ecos:3600000}
const errors = new Set(['AUTH','KEY_REQUIRED','UPSTREAM','INVALID','EMPTY','LIMIT'])

// Each provider has its own timeout, cooldown and single in-flight operation.
// Keep no FRED series on the server. Scheduled checks only warm the Korean feeds.
export function insightsStore({env={},load=readers,clock=Date.now}={}) {
  const pending=new Map(), cache=new Map(), requests=[]
  async function get(id) {
    if (!Object.hasOwn(readers,id)) return {error:'SOURCE'}
    if (pending.has(id)) return pending.get(id)
    const start=clock()
    const last=cache.get(id)
    if (last && start<last.until) return last.result
    if (id==='fred') {
      while(requests.length && requests[0]<=start-60000) requests.shift()
      if (requests.length>=20) return {error:'LIMIT'}
      requests.push(start)
    }
    const run=Promise.resolve().then(async()=>{
      try {
        const result=await load[id]({env,now:new Date(start)})
        const completed=clock()
        const payload={...result,checkedAt:new Date(completed).toISOString()}
        if (ttl[id]) cache.set(id,{until:completed+ttl[id],result:payload})
        else cache.delete(id)
        return payload
      } catch (err) {
        const code=errors.has(err?.code)?err.code:'UPSTREAM'
        const end=clock()
        const expiry=Date.parse(last?.result.checkedAt)+86400000
        const result=last?.result.items && !['AUTH','KEY_REQUIRED'].includes(code) &&
            end<expiry
          ? {...last.result,warning:code} : {error:code}
        cache.set(id,{until:result.warning?Math.min(expiry,end+120000):end+120000,result})
        return result
      } finally {pending.delete(id)}
    })
    pending.set(id,run)
    return run
  }
  return {get,warm:()=>Promise.all(['ecos','dart'].map(get))}
}
