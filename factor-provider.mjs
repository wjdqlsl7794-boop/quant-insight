// Private scheduler contract. No production transport, environment flag, route
// or cron is registered until the operator grants automated collection rights.
import {makeBatch} from './public/factor-csv.js'

export const koreaFactors=Object.freeze({
  id:'KoreaFactors',market:'KR',kind:'factor_returns',mode:'manual',
  publish:false,weight:'vw',timeZone:'Asia/Seoul',time:'09:00',
  daily:'https://data.koreafactors.com/ff/returns_daily.csv',
  monthly:'https://data.koreafactors.com/ff/returns_monthly.csv',
  methodology:'https://www.koreafactors.com/methodology.html'
})

// Future integrations use a distinct family and entity key, not an invented feed.
export const dataFamilies=Object.freeze({
  factor_returns:['source','market','frequency','weight','date','factor_code'],
  characteristics:['source','market','security_id','as_of','characteristic'],
  pit_financials:['source','security_id','period_end','available_at','field','revision'],
  regimes:['model_id','version','market','frequency','date','available_at']
})

const day=86400000
export const koreaSlot=now=>Math.floor(now.getTime()/day)*day // 00:00 UTC is 09:00 KST

// Only injected dependencies for isolated tests or a later licensed backend.
// commit must atomically upsert facts, original Blob, log and watermark for a frequency.
// Source publishes snapshots. Comparing the entire snapshot also detects old revisions.
export function createFactorJob({provider=koreaFactors,download,repository,clock=()=>new Date(),
  wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}) {
  let pending
  async function collect(frequency,slot) {
    if (await repository.completed(frequency,slot)) return 'current'
    for (let attempt=1;attempt<=3;attempt++) {
      let raw
      try {
        raw=await download(koreaFactors[frequency],{signal:AbortSignal.timeout(45000),redirect:'error',credentials:'omit'})
        if (!(raw instanceof Blob) || !raw.size || raw.size>24000000) throw Error('SIZE')
      } catch {
        await repository.log({frequency,slot,attempt,status:'download_failed'})
        if (attempt<3) await wait(3000*attempt)
        continue
      }
      let batch
      try {batch=makeBatch(await raw.text(),frequency,raw,clock())}
      catch {await repository.log({frequency,slot,attempt,status:'invalid'});return 'invalid'}
      try {await repository.commit(batch,slot);return 'updated'}
      catch {await repository.log({frequency,slot,attempt,status:'storage_failed'});return 'failed'}
    }
    return 'failed'
  }
  return {
    check(){
      if (provider.mode!=='licensed' || provider.id!==koreaFactors.id) return Promise.resolve({status:'disabled'})
      if (!pending) {
        const slot=koreaSlot(clock())
        pending=(async()=>({daily:await collect('daily',slot),monthly:await collect('monthly',slot)}))()
          .finally(()=>{pending=undefined})
      }
      return pending
    }
  }
}
