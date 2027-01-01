// Reserved private adapter contract. Never imported by HTTP routes or public builds.
// Forward estimates must never participate in QP_SCREEN_V6 trailing ratios.
export const forwardFields=Object.freeze(['eps12m','forwardPER','forwardPBR','epsRevision','earningsMomentum','surprise','forwardGrowth','expectedDividendYield','smartConsensus'])
export async function estimatesAt(adapter,cutoff){
  if(!adapter||adapter.scope!=='internal'||!adapter.authorized||typeof adapter.vintages!=='function')throw Error('NO_ENTITLEMENT')
  const utc=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value
  if(!utc(cutoff))throw Error('INVALID_CUTOFF')
  const out=new Map(),keys=new Set()
  for(const r of await adapter.vintages({asOf:cutoff})){
    if(!r.issuer||!forwardFields.includes(r.field)||!r.vintage||!r.unit||!r.horizon||
      !utc(r.availableAt)||!utc(r.receivedAt)||!Number.isFinite(r.value))throw Error('INVALID_VINTAGE')
    const stamp=r.availableAt>r.receivedAt?r.availableAt:r.receivedAt
    if(stamp>cutoff)continue
    const k=JSON.stringify([r.issuer,r.field,r.horizon,r.unit]),id=k+stamp
    if(keys.has(id))throw Error('AMBIGUOUS_VINTAGE')
    keys.add(id)
    if(!out.has(k)||out.get(k).stamp<stamp)out.set(k,{...r,stamp})
  }
  return [...out.values()]
}
