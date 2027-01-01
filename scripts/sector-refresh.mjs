// GitHub Actions only. No PyPI install on Render, Vercel or local machines.
// The file digest is PyPI's cp312-abi3 manylinux x86_64 DuckDB 2.0.1 wheel.
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {mkdtemp,writeFile,readFile,stat,rm,readdir} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {releases} from '../public/sector-data.js'
import {validSectors} from '../public/sector-map.js'
const run=promisify(execFile)
const project=fileURLToPath(new URL('../',import.meta.url))
const digest='39ffeb136abed770a496e5592a464f18a07b1543e7ddb1ff6453215e179f1647'
const allowed=['manual','18:00']
export function sectorRunnerAllowed(slot,env=process.env,platform=process.platform,arch=process.arch){
  return allowed.includes(slot)&&platform==='linux'&&arch==='x64'&&env.GITHUB_ACTIONS==='true'&&
    env.GITHUB_REPOSITORY==='wjdqlsl7794-boop/quant-insight'&&env.GITHUB_REF==='refs/heads/main'&&
    (slot==='manual'?env.GITHUB_EVENT_NAME==='workflow_dispatch':env.GITHUB_EVENT_NAME==='schedule'&&env.QP_SLOT==='0 9 * * 1-5')
}
export function sectorEnv(dir){
  // Explicit allowlist. Neither pip nor the data process receives the runner's environment.
  return {HOME:dir,TMPDIR:dir,PATH:'/usr/bin:/bin',LANG:'C.UTF-8',PIP_CONFIG_FILE:'/dev/null'}
}
async function python(){
  const root='/opt/hostedtoolcache/Python'
  const names=await readdir(root).catch(()=>[])
  for(const name of names.filter(n=>/^3\.12\.\d+$/.test(n)).sort((a,b)=>+b.split('.')[2]-a.split('.')[2])){
    const path=join(root,name,'x64','bin','python3')
    if((await stat(path).catch(()=>null))?.isFile())return path
  }
  return '/usr/bin/python3'
}
export async function collectSectorReleases(prior,slot){
  if(!sectorRunnerAllowed(slot)||!validSectors(prior))throw Error('SECTOR_DISABLED')
  const dir=await mkdtemp(join(tmpdir(),'qp-sector-'))
  const requirement=join(dir,'pinned.txt'),packages=join(dir,'packages')
  const before=join(dir,'prior.json'),after=join(dir,'output.json')
  const options={env:sectorEnv(dir),cwd:project,maxBuffer:32768,killSignal:'SIGKILL'}
  try{
    const bin=await python()
    await writeFile(requirement,'duckdb==2.0.1 --hash=sha256:'+digest+'\n',{mode:0o600})
    await writeFile(before,JSON.stringify(prior),{mode:0o600})
    try{
      await run(bin,['-I','-B','-m','pip','--isolated','--disable-pip-version-check','install','--no-cache-dir',
        '--no-input','--retries','1','--timeout','10','--require-hashes','--only-binary=:all:','--no-deps',
        '--index-url','https://pypi.org/simple','--target',packages,'-r',requirement],{...options,timeout:24000})
    }catch{throw Error('SECTOR_DEPENDENCY')}
    try{
      await run(bin,['-s','-P','-B','scripts/sector-profile.py',join(dir,'profiles'),'--prior',before,'--output',after],
        {...options,env:{...options.env,PYTHONPATH:packages},timeout:42000})
    }catch{throw Error('SECTOR_PROVIDER')}
    if((await stat(after)).size>200002)throw Error('SECTOR_VALIDATION')
    return JSON.parse(await readFile(after,'utf8'))
  }finally{await rm(dir,{recursive:true,force:true})}
}

// Only the append-only tail is stored. The fixed initial 24-release snapshot
// stays in the code bundle and consumes no room in the observations journal.
export async function updateSectors(book,log,collect,validate){
  const prior=[...releases,...(book.sectorUpdates||[])]
  if(!validSectors(prior))throw Error('SECTOR_PRIOR')
  if(!allowed.includes(log.slot)||!collect)return prior
  try{
    // Reserve a full minute for publishing after optional enrichment.
    if(Date.now()-Date.parse(log.start)>385000)throw Error('SECTOR_DEADLINE')
    const next=await collect(structuredClone(prior),log.slot)
    if(!validSectors(next)||JSON.stringify(next.slice(0,prior.length))!==JSON.stringify(prior))throw Error('SECTOR_VALIDATION')
    const sectorUpdates=next.slice(releases.length)
    const candidate={...book,sectorUpdates}
    if(!validate(candidate)||Buffer.byteLength(JSON.stringify(candidate))>865000)throw Error('SECTOR_BUDGET')
    log.profileDate=next.at(-1)[0]
    log.profileAdded=next.length-prior.length
    log.profileCheck=log.profileAdded?'updated':'unchanged'
    return next
  }catch(error){
    const code=error?.message
    log.profileCheck=['SECTOR_DEADLINE','SECTOR_PROVIDER','SECTOR_DEPENDENCY','SECTOR_BUDGET','SECTOR_VALIDATION'].includes(code)?code:'SECTOR_FAILURE'
    if(!log.issues.includes('sector'))log.issues.push('sector')
    return prior
  }
}
