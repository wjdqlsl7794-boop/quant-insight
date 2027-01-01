import {remoteArchive,publicationStatus} from '../archive.mjs'
export default async (req,res)=>{
  if(req.method!=='GET')return res.status(405).json({error:'METHOD'})
  if(req.query?.runs==='1'){
    res.setHeader('Vercel-CDN-Cache-Control','public, s-maxage=300, stale-while-revalidate=600')
    return res.status(200).json(await publicationStatus())
  }
  const result=await remoteArchive()
  if(!result)return res.status(503).json({error:'COLD'})
  res.setHeader('Vercel-CDN-Cache-Control','public, s-maxage=120, stale-while-revalidate=600')
  return res.status(200).json({...result,warning:'ARCHIVE'})
}
