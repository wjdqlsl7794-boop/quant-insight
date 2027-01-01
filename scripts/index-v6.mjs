// Local private SQLite target. Do not upload the database or source snapshots.
import {DatabaseSync} from 'node:sqlite'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {buildTape} from '../public/stock-engine.js'
import {indexDesk,indexFamily,indexVersion} from '../public/index-v6.js'

const check=(ok,message)=>{if(!ok)throw Error(message)}
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
export function openIndexStore(file){
  const db=new DatabaseSync(file)
  db.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS qp_index_day (
      series TEXT NOT NULL, day TEXT NOT NULL, revision INTEGER NOT NULL,
      model TEXT NOT NULL, reason TEXT NOT NULL, saved_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      signal TEXT NOT NULL, prior_close TEXT NOT NULL, rebalanced INTEGER NOT NULL,
      level REAL NOT NULL CHECK(level>0), daily REAL NOT NULL CHECK(daily>-1), benchmark REAL,
      turnover REAL NOT NULL, digest TEXT NOT NULL,
      PRIMARY KEY(series,day,revision), CHECK(signal < prior_close AND prior_close < day)
    );
    CREATE TABLE IF NOT EXISTS qp_index_member (
      series TEXT NOT NULL, day TEXT NOT NULL, revision INTEGER NOT NULL, code TEXT NOT NULL,
      name TEXT NOT NULL, sector TEXT, score REAL, weight REAL NOT NULL CHECK(weight>0 AND weight<=1),
      daily REAL NOT NULL, contribution REAL NOT NULL,
      PRIMARY KEY(series,day,revision,code),
      FOREIGN KEY(series,day,revision) REFERENCES qp_index_day(series,day,revision)
    );
    CREATE TABLE IF NOT EXISTS qp_index_checkpoint (
      series TEXT PRIMARY KEY, latest_day TEXT NOT NULL, revision INTEGER NOT NULL,
      FOREIGN KEY(series,latest_day,revision) REFERENCES qp_index_day(series,day,revision)
    );
  `)
  return db
}
export function saveIndices(db,paths,revisionReason=''){
  const previous=db.prepare('SELECT revision,digest FROM qp_index_day WHERE series=? AND day=? ORDER BY revision DESC LIMIT 1')
  const latest=db.prepare('SELECT latest_day FROM qp_index_checkpoint WHERE series=?')
  const daily=db.prepare('INSERT INTO qp_index_day (series,day,revision,model,reason,signal,prior_close,rebalanced,level,daily,benchmark,turnover,digest) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
  const member=db.prepare('INSERT INTO qp_index_member VALUES (?,?,?,?,?,?,?,?,?,?)')
  const checkpoint=db.prepare('INSERT INTO qp_index_checkpoint VALUES (?,?,?) ON CONFLICT(series) DO UPDATE SET latest_day=excluded.latest_day, revision=excluded.revision')
  let written=0,unchanged=0,revised=0,members=0,withheld=0
  db.exec('BEGIN IMMEDIATE')
  try{
    for(const p of paths){
      if(!p?.level||p.status!=='RESEARCH ONLY'){withheld++;continue}
      check(p.version===indexVersion&&p.rows?.at(-1)?.level===p.level&&p.rows.at(-1).date===p.date,'INVALID_PATH')
      const series=[p.version,p.signal,p.id,p.w,p.frequency,p.q,p.top].join('/')
      const last=latest.get(series)?.latest_day
      check(!last||p.date>=last&&p.rows.some(r=>r.date===last),'CHECKPOINT_REGRESSION')
      let level=1000,date=p.fill,rev=0
      for(const r of p.rows){
        const weight=r.positions.reduce((s,x)=>s+x.weight,0)
        const attributed=r.positions.reduce((s,x)=>s+x.impact,0)
        check(r.fill===date&&Math.abs(r.level-level*(1+r.r))<1e-8&&Math.abs(weight-1)<1e-9&&
          Math.abs(attributed-r.r)<1e-10&&r.positions.every(x=>Math.abs(x.weight*x.r-x.impact)<1e-12),'INVALID_ATTRIBUTION')
        date=r.date;level=r.level
        const prev=previous.get(series,date),digest=hash(r)
        rev=prev?.revision??0
        if(prev?.digest===digest){unchanged++;continue}
        if(prev){
          check(typeof revisionReason==='string'&&revisionReason.trim().length>=4,'REVISION_REASON_REQUIRED')
          rev++;revised++
        }
        daily.run(series,date,rev,p.version,prev?revisionReason:'initial',r.signal,r.fill,+r.rebalance,
          r.level,r.r,r.bm,r.turnover,digest)
        for(const s of r.positions){
          member.run(series,date,rev,s.code,s.name,s.sector??null,s.score??null,s.weight,s.r,s.impact)
          members++
        }
        written++
      }
      checkpoint.run(series,date,rev)
    }
    db.exec('COMMIT')
    return {written,unchanged,revised,members,withheld}
  }catch(error){db.exec('ROLLBACK');throw error}
}
if(fileURLToPath(import.meta.url)===process.argv[1]){
  const [dbPath,pricePath,filingPath,reason]=process.argv.slice(2)
  check(dbPath&&pricePath&&filingPath,'node scripts/index-v6.mjs local.sqlite prices.json filings.json [reason]')
  const read=f=>JSON.parse(readFileSync(f,'utf8'))
  const prices=read(pricePath),filings=read(filingPath)
  check(!prices.stale&&!filings.stale&&filings.rows?.length&&prices.asOf===prices.days?.at(-1)?.date,'STALE_OR_MISSING')
  const tape=buildTape(prices.days),desk=indexDesk(tape,{financials:filings.rows})
  const paths=indexFamily.flatMap(({id})=>['ew','vw'].map(w=>desk.run({id,w})))
  const db=openIndexStore(dbPath)
  try{console.log(saveIndices(db,paths,reason))}finally{db.close()}
}
