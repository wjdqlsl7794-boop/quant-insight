// Node 24. SQLite is an additive, local research cache, not the live portfolio DB.
import {DatabaseSync} from 'node:sqlite'
import {mkdirSync,writeFileSync,renameSync,readFileSync,existsSync,openSync,closeSync,unlinkSync} from 'node:fs'
import {setTimeout as sleep} from 'node:timers/promises'
import {codes,selectedOn} from './research-universe.mjs'
import {stockHistory,download,validDay} from '../history-source.mjs'
import {indexSeries} from '../market-intel-feed.mjs'
import {fileURLToPath} from 'node:url'

export function openResearch(path){
  const db=new DatabaseSync(path)
  db.exec(`PRAGMA busy_timeout=6000;
  CREATE TABLE IF NOT EXISTS daily_prices(code TEXT,day TEXT,close INTEGER,volume INTEGER,boundary INTEGER,ingested_at TEXT NOT NULL,source TEXT DEFAULT 'AIK_FSC',PRIMARY KEY(code,day));
  CREATE TABLE IF NOT EXISTS checkpoints(code TEXT PRIMARY KEY,updated TEXT,through TEXT,observations INTEGER,last_success TEXT);
  CREATE TABLE IF NOT EXISTS data_quality_log(code TEXT,ingested_at TEXT,issue TEXT);
  CREATE TABLE IF NOT EXISTS corrections(code TEXT,day TEXT,old_close INTEGER,old_volume INTEGER,old_boundary INTEGER,ingested_at TEXT);
  CREATE TABLE IF NOT EXISTS trading_calendar(day TEXT PRIMARY KEY,kospi REAL);
  CREATE TABLE IF NOT EXISTS regime_release_history(month TEXT PRIMARY KEY,available_at TEXT,ingested_at TEXT,source TEXT,raw TEXT,kalman TEXT,vintage TEXT);
  CREATE TABLE IF NOT EXISTS daily_market_cap(code TEXT,day TEXT,cap INTEGER,traded INTEGER,ingested_at TEXT,PRIMARY KEY(code,day));`)
  return db
}
export function ingest(db,data,at=new Date().toISOString()){
  const {code,series,asOf}=data
  const old=db.prepare('select * from daily_prices where code=? order by day').all(code)
  const keyed=new Map(series.map(s=>[s.date,s]))
  if(!series.length||keyed.size!==series.length||old.some(r=>!keyed.has(r.day))||asOf!==series.at(-1).date||
    series.some((r,i)=>!validDay(r.date)||i&&series[i-1].date>=r.date))throw Error('INCOMPLETE_WINDOW')
  const save=db.prepare('insert or replace into daily_prices(code,day,close,volume,boundary,ingested_at) values(?,?,?,?,?,?)')
  const revise=db.prepare('insert into corrections values (?,?,?,?,?,?)')
  const original=new Map(old.map(r=>[r.day,r]))
  db.exec('begin immediate')
  let added=0,corrected=0
  try{
    for(const {date,close,volume,break:boundary} of series){
      const old=original.get(date)
      if(old){
        if(old.close===close&&old.volume===volume&&old.boundary===+boundary)continue
        if(old.close>0&&!(close>0)||old.volume!==null&&volume===null)throw Error('LOST_QUOTE')
        revise.run(code,date,old.close,old.volume,old.boundary,at);corrected++
      }else added++
      save.run(code,date,close,volume,+boundary,at)
    }
    db.prepare('insert or replace into checkpoints values(?,?,?,?,?)').run(code,at,asOf,series.length,at)
    db.exec('commit')
    return {added,corrected}
  }catch(err){db.exec('rollback');throw err}
}
export async function collect(db,{limit=codes.length,force=false,deadline=Infinity}={}){
  if(Date.now()>=deadline)throw Error('BACKFILL_BUDGET')
  const index=await download('market_index_history.json'),now=new Date()
  const market=indexSeries(index,new Date(+now+32400000).toISOString().slice(0,10))
  const last=market.at(-1).date
  const save=db.prepare('insert or replace into trading_calendar values(?,?)')
  db.exec('begin')
  for(const d of market)save.run(d.date,d.value)
  db.exec('commit')
  const seen=db.prepare('select through,updated from checkpoints where code=?')
  const todo=codes.filter(c=>{
    const r=seen.get(c)
    return !r||force||r.through<last&&+now-Date.parse(r.updated)>8*3600000
  }).slice(0,limit)
  let done=0,failed=0,added=0,corrected=0
  for(let offset=0;offset<todo.length;offset+=10){
    const page=todo.slice(offset,offset+10)
    for(const code of page){
      if(Date.now()>=deadline)throw Error('BACKFILL_BUDGET')
      try{
        const diff=ingest(db,await stockHistory(code))
        added+=diff.added;corrected+=diff.corrected;done++
      }catch(e){
        db.prepare('insert into data_quality_log values(?,?,?)').run(code,new Date().toISOString(),e.message.slice(0,64));failed++
        if(e.message==='PAUSE'||failed>=10)throw Error('PROVIDER_PAUSED')
      }
      await sleep(215)
    }
    console.log({asOf:last,done,failed,added,corrected})
  }
  return {last,done,failed,added,corrected}
}
export function retainCaps(db,days,at){
  const put=db.prepare('insert or replace into daily_market_cap values(?,?,?,?,?)')
  db.exec('begin immediate')
  try{
    for(const d of days)for(const s of d.stocks)if(Number.isSafeInteger(s.cap)&&s.cap>0)put.run(s.code,d.date,s.cap,s.value,at)
    db.exec('commit')
  }catch(e){db.exec('rollback');throw e}
}
export function writeJSON(file,x){
  writeFileSync(file+'.part',JSON.stringify(x),{mode:0o600});renameSync(file+'.part',file)
}
async function main(){
  const dir=process.env.QP_CACHE_DIR||'data/research'
  mkdirSync(dir,{recursive:true})
  const lock=dir+'/backfill.lock'
  const fd=openSync(lock,'wx')
  try{
    const db=openResearch(dir+'/history.sqlite')
    try{
      if(process.env.QP_SNAPSHOT){
        const m=JSON.parse(readFileSync(process.env.QP_SNAPSHOT))
        retainCaps(db,m.days,m.checkedAt)
      }
      if(!process.argv.includes('--offline'))await collect(db,{force:process.argv.includes('--recheck')})
      const info=db.prepare('select count(*) as n,count(distinct code) as names,min(day) as start,max(day) as end,sum(boundary) as boundaries,sum(close is null) as missing from daily_prices').get()
      console.log(info)
      if(info.names!==codes.length)throw Error('PARTIAL_CHECKPOINT')
      const {generateStudy}=await import('./study.mjs')
      const study=generateStudy(db,codes,selectedOn)
      if(!study.rows.length)throw Error('NO_STUDY')
      writeJSON(dir+'/study.json',study)
      console.log(study.from,study.through,study.rows.length)
    }finally{db.close()}
  }finally{closeSync(fd);unlinkSync(lock)}
}
if(process.argv[1]===fileURLToPath(import.meta.url))await main()
