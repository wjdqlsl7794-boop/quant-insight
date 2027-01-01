// A dated quote is evidence of observation, not of membership in a mandate.
import {DatabaseSync} from 'node:sqlite'
import {mkdirSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {setTimeout as sleep} from 'node:timers/promises'
import {createHash} from 'node:crypto'
import {download,validDay,todayKst,codeOK} from '../history-source.mjs'
import {archiveCSV,indexSeries} from '../market-intel-feed.mjs'

const pattern='https://aikstockdata.com/data/public/daily/quotes_{YYYYMMDD}.csv'
const allowed=id=>/^aiksd-public-1\.[12]$/.test(id)
const requireOK=(condition,message)=>{if(!condition)throw Error(message)}
const hash=rows=>createHash('sha256').update(JSON.stringify(rows)).digest('hex')
const source='AIK_FSC'
const rights='NONCOMMERCIAL_RESEARCH_ONLY'
export function openUniverse(path){
  const db=new DatabaseSync(path)
  db.exec(`PRAGMA busy_timeout=6000; PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS observations_v5(
      day TEXT NOT NULL, version INTEGER NOT NULL, received TEXT NOT NULL, source TEXT NOT NULL,
      license TEXT NOT NULL, usage TEXT NOT NULL, digest TEXT NOT NULL, n INTEGER NOT NULL,
      PRIMARY KEY(day,version), UNIQUE(day,received));
    CREATE TABLE IF NOT EXISTS members_v5(
      day TEXT NOT NULL, version INTEGER NOT NULL, code TEXT NOT NULL, market TEXT NOT NULL,
      name TEXT NOT NULL, close INTEGER NOT NULL, change INTEGER NOT NULL, rate REAL NOT NULL,
      shares INTEGER NOT NULL, cap INTEGER NOT NULL, volume INTEGER NOT NULL, traded INTEGER NOT NULL,
      PRIMARY KEY(day,version,code), FOREIGN KEY(day,version) REFERENCES observations_v5(day,version));
    CREATE INDEX IF NOT EXISTS by_member_v5 ON members_v5(code,day,version);
    CREATE VIEW IF NOT EXISTS current_v5 AS SELECT m.* FROM members_v5 m JOIN
      (SELECT day,max(version) version FROM observations_v5 GROUP BY day) a USING(day,version);
    CREATE TABLE IF NOT EXISTS errors_v5(checked TEXT NOT NULL, day TEXT NOT NULL, reason TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS checkpoint_v5(code TEXT PRIMARY KEY, first_day TEXT NOT NULL,last_day TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS identity_history_v5(
      code TEXT NOT NULL, valid_from TEXT NOT NULL, valid_until TEXT, known_at TEXT NOT NULL,
      issuer_id TEXT NOT NULL, security_id TEXT NOT NULL, listed TEXT, delisted TEXT, type TEXT,
      sector_code TEXT, sector_source TEXT, suspended INTEGER, restricted INTEGER, terminal_return REAL,
      source TEXT NOT NULL, usage TEXT NOT NULL, PRIMARY KEY(code,valid_from,known_at));
    CREATE TABLE IF NOT EXISTS events_v5(
      security_id TEXT NOT NULL, effective TEXT NOT NULL, event TEXT NOT NULL, known_at TEXT NOT NULL,
      source TEXT NOT NULL, terms TEXT NOT NULL, PRIMARY KEY(security_id,effective,event,known_at));`)
  return db
}
export function parseQuotes(csv,date,license,now){
  requireOK(allowed(license?.id)&&validDay(date),'SCOPE')
  const parsed=archiveCSV(csv,date.replaceAll('-',''),license,now)
  // The source's final two fields are exact shares and market capitalization.
  // Derive neither amount by applying today's shares to earlier prices.
  const lines=csv.trim().split(/\r?\n/)
  requireOK(lines.shift().endsWith(',lstgStCnt,mrktTotAmt'),'SHARES_SCHEMA')
  const shares=new Map()
  for(const line of lines){
    const m=/^\d{8},([0-9A-Z]{6}),.*,(\d+),\d+$/.exec(line)
    requireOK(m&&!shares.has(m[1]),'MALFORMED_ISSUE')
    shares.set(m[1],Number(m[2]))
  }
  return parsed.stocks.map(({code,market,name,close,change,rate,cap,volume,value})=>
    ({code,market,name,close,change,rate,shares:shares.get(code),cap,volume,traded:value}))
}
export function recordDay(db,day,rows,license,received=new Date().toISOString()){
  requireOK(allowed(license)&&validDay(day)&&day<=todayKst(new Date(received))&&
    new Date(received).toISOString()===received,'SCOPE')
  const ordered=[...rows].sort((a,b)=>a.code.localeCompare(b.code))
  requireOK(ordered.length>0&&ordered.every((r,i)=>codeOK(r.code)&&(!i||r.code!==ordered[i-1].code)&&
    ['KOSPI','KOSDAQ'].includes(r.market)&&typeof r.name==='string'&&r.name.trim()&&
    [r.shares,r.close,r.cap,r.volume,r.traded].every(x=>Number.isSafeInteger(x)&&x>=0)&&
    Number.isSafeInteger(r.change)&&Number.isFinite(r.rate)&&r.rate>=-100&&r.shares>0&&r.shares*r.close===r.cap),'INVALID_MEMBER')
  const tuples=ordered.map(r=>[r.code,r.market,r.name,r.close,r.change,r.rate,r.shares,r.cap,r.volume,r.traded])
  const digest=hash(tuples)
  db.exec('BEGIN IMMEDIATE')
  try{
    const last=db.prepare('SELECT * FROM observations_v5 WHERE day=? ORDER BY version DESC LIMIT 1').get(day)
    const version=(last?.version??0)+1
    if(last){
      if(digest===last.digest&&last.license===license){db.exec('COMMIT');return {added:0,version:last.version}}
      requireOK(received>last.received,'OUT_OF_ORDER')
      const codes=new Set(ordered.map(r=>r.code))
      const previous=db.prepare('SELECT code FROM members_v5 WHERE day=? AND version=?').all(day,last.version)
      requireOK(previous.every(r=>codes.has(r.code)),'INCOMPLETE_REVISION')
    }
    db.prepare('INSERT INTO observations_v5 VALUES(?,?,?,?,?,?,?,?)').run(day,version,received,source,license,rights,digest,tuples.length)
    const write=db.prepare('INSERT INTO members_v5 VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
    const check=db.prepare(`INSERT INTO checkpoint_v5 VALUES(?,?,?) ON CONFLICT(code) DO UPDATE SET
      first_day=min(first_day,excluded.first_day), last_day=max(last_day,excluded.last_day)`)
    for(const values of tuples){write.run(day,version,...values);check.run(values[0],day,day)}
    db.exec('COMMIT')
    return {added:ordered.length,version}
  }catch(error){db.exec('ROLLBACK');throw error}
}
// An as-known query cannot see a later correction or an archive acquired subsequently.
export function availableOn(db,day,knownAt){
  const cutoff=new Date(knownAt).toISOString()
  requireOK(validDay(day)&&day<=todayKst(new Date(cutoff)),'FUTURE_OBSERVATION')
  return db.prepare(`SELECT m.*,o.received FROM members_v5 m JOIN observations_v5 o USING(day,version)
    WHERE m.day=? AND m.version=(SELECT max(version) FROM observations_v5 WHERE day=? AND received<=?) ORDER BY code`).all(day,day,cutoff)
}
export function adjacent(previous,current){
  const before=new Map(previous.map(r=>[r.code,r])),after=new Map(current.map(r=>[r.code,r]))
  const changes={entered:[],absent:[],renamed:[],moved:[],sharesChanged:[],baseChanged:[]}
  for(const r of previous){
    const next=after.get(r.code)
    if(!next){changes.absent.push(r.code);continue}
    if(next.name!==r.name)changes.renamed.push(r.code)
    if(next.market!==r.market)changes.moved.push(r.code)
    if(next.shares!==r.shares)changes.sharesChanged.push(r.code)
    if(next.close-next.change!==r.close)changes.baseChanged.push(r.code)
  }
  for(const r of current)if(!before.has(r.code))changes.entered.push(r.code)
  return changes
}
// No implied cash exit for a missing identifier, zero trade or an unresolved corporate action.
export function observedReturn(previous,current){
  if(!previous||!current||previous.code!==current.code||!validDay(previous.day)||!validDay(current.day)||
    current.day<=previous.day||previous.market!==current.market||previous.name!==current.name||
    ![previous,current].every(r=>r.close>0&&r.traded>0&&r.volume>0&&r.shares>0)||
    previous.shares!==current.shares||previous.close!==current.close-current.change)return null
  const value=current.close/previous.close-1
  return Math.abs(value)>.305?null:value
}
export function summary(db){
  const totals=db.prepare(`SELECT count(*) n,count(distinct code) names,count(distinct day) sessions,min(day) first,max(day) last,
    sum(volume=0) noVolume,sum(traded=0) noTrade,sum(cap<>shares*close) capMismatch FROM current_v5`).get()
  const days=db.prepare('SELECT DISTINCT day FROM observations_v5 ORDER BY day').all()
  const get=db.prepare('SELECT * FROM current_v5 WHERE day=? ORDER BY code')
  let previous
  const events={}
  for(const {day} of days){
    const current=get.all(day)
    if(previous){
      for(const [key,codes] of Object.entries(adjacent(previous,current)))events[key]=(events[key]??0)+codes.length
    }
    previous=current
  }
  const corrections=db.prepare('SELECT count(*) n FROM observations_v5 WHERE version>1').get().n
  return {...totals,lastNames:previous?.length,corrections,events,identityVerified:false}
}
async function requestQuotes(date,fetchImpl){
  const url=pattern.replace('{YYYYMMDD}',date.replaceAll('-',''))
  for(let retry=0;retry<3;retry++){
    const r=await fetchImpl(url,{signal:AbortSignal.timeout(13000),redirect:'error',credentials:'omit'}).catch(()=>null)
    if(r?.ok){
      const body=await r.text()
      requireOK(Buffer.byteLength(body)<=2e6,'EXCESS_LENGTH')
      return body
    }
    if(r&&r.status<500)throw Error('PAUSE')
    if(retry<2)await sleep(750*2**retry)
  }
  throw Error('UPSTREAM')
}
export async function syncUniverse(db,{fetchImpl=fetch,now=new Date(),recheck=false}={}){
  const catalog=await download('index.json',fetchImpl)
  const archive=catalog.daily_archive
  const keys=archive?.quotes_available_dates
  requireOK(allowed(catalog.license?.id)&&archive?.quotes_csv_pattern===pattern&&Array.isArray(keys)&&
    keys.length>0&&keys.length<=366&&keys.every((v,i)=>/^20\d{6}$/.test(v)&&(!i||v>keys[i-1])),'BAD_CATALOG')
  const days=keys.map(day=>day.replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3'))
  const market=indexSeries(await download('market_index_history.json',fetchImpl),todayKst(now))
  const available=market.filter(r=>r.date>=days[0]&&r.date<=days.at(-1))
  requireOK(available.length===days.length&&days.every((day,i)=>day===available[i].date),'CALENDAR_GAP')
  const known=new Set(db.prepare('SELECT DISTINCT day FROM observations_v5').all().map(r=>r.day))
  let added=0
  for(const day of days){
    if(!recheck&&known.has(day)&&day<days.at(-2))continue
    try{
      const parsed=parseQuotes(await requestQuotes(day,fetchImpl),day,catalog.license,now)
      added+=recordDay(db,day,parsed,catalog.license.id).added
    }catch(e){
      db.prepare('INSERT INTO errors_v5 VALUES(?,?,?)').run(new Date().toISOString(),day,e.message.slice(0,80))
      throw e
    }
    await sleep(250)
  }
  return {added,...summary(db)}
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  const path=process.env.QP_CACHE_DIR||'data/research'
  mkdirSync(path,{recursive:true})
  const db=openUniverse(path+'/universe-v5.sqlite')
  try{console.log(process.argv.includes('--offline')?summary(db):await syncUniverse(db,{recheck:process.argv.includes('--recheck')}))}
  finally{db.close()}
}
