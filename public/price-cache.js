import {acceptSectors,validSectors} from './sector-map.js'
import {acceptRisk} from './risk-v5.js'
// Cache validated, public responses only. Never persist portfolio or session data.
import {study as bundled} from './study-snapshot.js'
const requests=new Map()
async function read(path,check){
  const now=Date.now(),prev=requests.get(path)
  if(prev&&now-prev.at<300000)return prev.promise
  const promise=(async()=>{
    const store=await globalThis.caches?.open('qp-public-v4').catch(()=>null)
    let cached
    try{
      cached=await (await store?.match(path))?.json()
      if(!check(cached))cached=null
    }catch{cached=null}
    if(cached&&!cached.stale&&Date.now()-cached.cacheTime<120000)return cached
    try{
      const response=await fetch(path,{credentials:'omit',signal:AbortSignal.timeout(35000)})
      if(!response.ok)throw Error('UPSTREAM')
      const data=await response.json()
      if(!check(data))throw Error('INVALID_PUBLIC_DATA')
      if(cached&&(data.stale||cached.asOf>data.asOf||cached.study?.asOf>data.study?.asOf||
        cached.sectorReleases&&JSON.stringify(data.sectorReleases?.slice(0,cached.sectorReleases.length))!==JSON.stringify(cached.sectorReleases)||
        cached.releases?.length>data.releases?.length||cached.runs?.[0]?.start>data.runs?.[0]?.start))
        return {...cached,stale:true}
      if(store&&!data.stale)await store.put(path,new Response(JSON.stringify({...data,cacheTime:Date.now()}),{headers:{'Content-Type':'application/json'}})).catch(()=>{})
      return data
    }catch(error){
      requests.delete(path)
      if(cached)return {...cached,stale:true}
      throw error
    }
  })()
  requests.set(path,{at:now,promise})
  return promise
}
export const loadPrices=()=>read('/api/prices',d=>Array.isArray(d?.days)&&d.days.length>1)
export async function loadHistory(){
  const d=await read('/api/history',d=>Array.isArray(d?.releases)&&Array.isArray(d?.runs)&&
    (d.sectorReleases===undefined||validSectors(d.sectorReleases))).catch(()=>({runs:[],releases:[],stale:true}))
  if(d.sectorReleases&&!acceptSectors(d.sectorReleases))d.stale=true
  if(!d.stale)acceptRisk(d.risk)
  return {...d,study:d.study?.version===bundled.version&&d.study.asOf>=bundled.asOf?d.study:bundled}
}
