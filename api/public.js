import {openFeed} from '../open-feed.mjs'

// No cookies, client inputs, Render session or KRX key go to the public provider.
const feed=openFeed()
export default async function publicQuotes(req,res) {
  res.setHeader('Cache-Control','no-store')
  if(req.method!=='GET')return res.status(405).json({error:'METHOD'})
  try {
    const {snapshot,error}=await feed.get()
    if(snapshot?.source!=='AIK')return res.status(503).json({error:'UPSTREAM'})
    if(!error)res.setHeader('Vercel-CDN-Cache-Control','public, s-maxage=300, stale-while-revalidate=120')
    return res.status(200).json({...snapshot,warning:error||null})
  } catch { return res.status(503).json({error:'UPSTREAM'}) }
}
