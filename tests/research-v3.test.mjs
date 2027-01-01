import test from 'node:test'
import assert from 'node:assert/strict'
import {gunzipSync} from 'node:zlib'
import {readFileSync} from 'node:fs'
import {schedule,kst,marketDay} from '../public/calendar-engine.js'
import {segments,summary,panels,growth} from '../public/episode-math.js'
import {windowHandler} from '../api/prices.js'
import {initial} from '../public/initial-edition.js'
import {koreaModel} from '../public/kr-model.js'

const close=(x,y)=>assert.ok(Number.isFinite(x)&&Math.abs(x-y)<1e-11,x+' vs '+y)
const rows=['Recovery','Recovery','Expansion','Recovery','Recovery'].map((regime,i)=>({regime,month:'2024-0'+(i+1)}))
const series=x=>new Map(x.map((r,i)=>[rows[i].month,r]))
const intervals=segments(rows).filter(g=>g.regime==='Recovery')
test('동월 실현·초과·RF 차감과 구간별 최대 낙폭 검산',()=>{
  const a=series([.1,-.2,1,-.1,.05]),b=series([0,.01,.03,-.02,.02]),rf=series([.001,.001,.001,.001,.001])
  const s=summary(intervals,{values:a},b,rf)
  assert.equal(s.n,4)
  close(s.mean,-.0375)
  close(s.excess,-.04)
  close(s.sharpe,-.0385*Math.sqrt(12)/Math.sqrt((.1375**2+.1625**2+.0625**2+.0875**2)/3))
  close(s.ir,-.04*Math.sqrt(12)/Math.sqrt((.14**2+.17**2+.04**2+.07**2)/3))
  close(s.worst,-.2)
  close(s.avgDD,-.15)
  assert.equal(s.total,null)
  close(summary([intervals[0]],{values:a},b,rf).activeTotal,-.13)
  const l=summary(intervals,{values:a,spread:true},b,rf)
  close(l.sharpe,s.sharpe*.0375/.0385)
  assert.equal(l.excess,null)
  assert.equal(l.ir,null)
})
test('미관측치·0분산·한 달·날짜 공백·중복 구분',()=>{
  const a=series([.1,.1]),empty=new Map()
  const s=summary(intervals,{values:a},a,empty)
  assert.equal(s.sharpe,null)
  assert.equal(s.ir,null)
  assert.equal(s.paths,1)
  assert.equal(summary([segments(rows)[1]],{values:series([1,1,.2])},empty,empty).worst,null)
  assert.equal(growth([.03,null,.01]),null)
  assert.equal(segments([rows[0],rows[3]]).length,2)
  assert.throws(()=>segments([rows[1],rows[1]]))
})
test('한국 원지수와 같은 달만 연결하며 보유하지 않은 원본은 생성하지 않음',()=>{
  const kr=koreaModel(initial.macro)
  const p=panels(initial,{},null,'vw')
  assert.equal(p.groups.some(g=>g.id==='official'),false)
  const g=p.groups.find(g=>g.id==='index')
  const b=p.bm.find(i=>i.id==='kospi').values
  const s=summary(segments(kr.series),g.list.find(x=>x.id==='kospi'),b,p.rf)
  close(s.excess,0)
  assert.equal(s.n,kr.series.filter(r=>r.regime&&b.has(r.month)).length)
  assert.ok(s.n>=40)
})
test('KST 기준 예약 시간과 한국·미국 휴장일 구분',()=>{
  const friday=schedule(new Date('2026-12-31T21:30Z'))
  assert.equal(friday.next.when,'2027-01-01 06:50')
  assert.deepEqual(friday.week.map(x=>x.count),[12,1,0,12,12,12,12])
  // Two new closing checks are additive. Keep the complete earlier schedule.
  assert.deepEqual(friday.events.filter(e=>e.when.startsWith(friday.today)).map(e=>e.when.slice(-5)),
    ['06:00','06:30','06:50','07:00','08:20','13:35','15:45','16:00','16:15','17:00','18:00','18:45'])
  assert.equal(schedule(new Date('2027-01-01T23:20Z')).next.when,'2027-01-04 06:00')
  assert.equal(kst('2026-12-31T15:00:00Z'),'2027-01-01 00:00')
  assert.equal(marketDay('2026-12-31','KR'),'연말 휴장')
  assert.equal(marketDay('2027-01-18','US'),'휴장')
  const yml=readFileSync(new URL('../.github/workflows/port-refresh.yml',import.meta.url),'utf8')
  const cron=[...yml.matchAll(/cron: '([^']+)'/g)].map(x=>x[1].split(' '))
  for(const day of friday.week){
    const times=[]
    for(let hour=0;hour<24;hour++)for(const [mm,hh,,,days] of cron){
      const time=day.date+' '+String(hour).padStart(2,'0')+':'+mm.padStart(2,'0')
      const utc=new Date(time.replace(' ','T')+':00+09:00'),[a,b]=days.split('-').map(Number)
      if(utc.getUTCDay()>=a&&utc.getUTCDay()<=b&&hh.split(',').map(Number).includes(utc.getUTCHours()))times.push(time)
    }
    assert.deepEqual(times,friday.events.filter(x=>x.when.startsWith(day.date)).map(x=>x.when))
  }
})
test('공개 가격 응답 압축, 동시 요청 병합과 후퇴·실패 시 마지막 정상본 보호',async()=>{
  let now=1000,n=0
  const handler=windowHandler(async()=>{
    n++
    if(n>2)throw Error('provider')
    return {asOf:n===1?'2026-12-29':'2026-12-28',days:[]}
  },()=>now)
  async function call(method='GET'){
    const res={setHeader(){},writeHead(n){this.statusCode=n},end(body){this.body=body}}
    await handler({method},res)
    return res.statusCode===200?JSON.parse(gunzipSync(res.body)):res.statusCode
  }
  assert.equal(await call('POST'),405)
  await Promise.all([call(),call()])
  assert.equal(n,1)
  now+=2000000
  assert.equal((await call()).asOf,'2026-12-29')
  now+=2000000
  assert.equal((await call()).asOf,'2026-12-29')
  now+=86400000
  assert.equal(await call(),503)
})
