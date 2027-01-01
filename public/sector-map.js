// KSIC industry as observed in the DART company profile, not index membership.
// Use the last version published STRICTLY BEFORE the signal date (KST).
import {releases} from './sector-data.js'
const groups={
  '농림·어업':['01','02','03'],'음식료·담배':['10','11','12'],'섬유·의복':['13','14','15'],
  '목재·종이':['16','17','18'],'정유·화학':['19','20','22'],'제약·의약품':['21'],
  '비금속 광물':['23'],'철강·금속':['24','25'],'반도체':['261'],'전자부품':['262'],
  '컴퓨터·통신장비':['263','264','265','266'],'정밀·의료기기':['27'],'전기장비':['28'],
  '기계장비':['29'],'자동차':['30'],'기타 운송장비':['31'],'생활제품':['32','33'],
  '전력·환경':['35','36','37','38','39'],'건설':['41','42'],'유통':['45','46','47'],
  '운송·물류':['49','50','51','52'],'숙박·외식':['55','56'],'미디어·문화':['581','59','60','90','91'],
  '소프트웨어·정보':['582','62','63'],'통신':['61'],'금융·보험':['64','65','66'],'부동산':['68'],
  '연구·기술서비스':['70','71','72','73'],'사업서비스':['74','75','76'],'교육·생활서비스':['85','95','96']
}
const groupsByCode=new Map(Object.entries(groups).flatMap(([name,keys])=>keys.map(k=>[k,name])))
export const sectorGroups=groups
export const sectorCredit='<a href="https://www.data.go.kr/data/15034604/openapi.do">금융감독원 Open DART 기업개황</a> · <a href="https://huggingface.co/datasets/eddmpython/dartlab-data">dartlab</a> (<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>) · QuantPort 업종 가공'
let ledger=releases
const samePrefix=(incoming,base)=>incoming.length>=base.length&&JSON.stringify(incoming.slice(0,base.length))===JSON.stringify(base)
export function validSectors(incoming){
  try{
    if(!Array.isArray(incoming)||incoming.length>500||JSON.stringify(incoming).length>200000||!samePrefix(incoming,releases))return false
    const current=new Map(),seen=new Set()
    const ceiling=new Date(Date.now()+9*3600000).toISOString().slice(0,10)
    let previous=''
    for(const row of incoming){
      if(!Array.isArray(row)||row.length!==4)return false
      const [day,rev,sha,diff]=row
      if(typeof day!=='string'||!/^20\d\d-\d\d-\d\d$/.test(day)||day<=previous||day>ceiling||
          new Date(day).toISOString().slice(0,10)!==day||typeof rev!=='string'||!/^[a-f0-9]{40}$/.test(rev)||
          seen.has(rev)||typeof sha!=='string'||!/^[a-f0-9]{64}$/.test(sha)||!Array.isArray(diff)||previous&&diff.length>100)return false
      let last=''
      for(const delta of diff){
        if(!Array.isArray(delta)||delta.length!==2)return false
        const [code,value]=delta
        if(typeof code!=='string'||!/^[0-9A-Z]{6}$/.test(code)||code<=last||current.get(code)===value)return false
        if(value===null){if(!current.delete(code))return false}
        else{
          if(typeof value!=='string'||!/^[KY]\d{2,5}$/.test(value))return false
          current.set(code,value)
        }
        last=code
      }
      if(current.size<2300||current.size>3500)return false
      seen.add(rev);previous=day
    }
    return true
  }catch{return false}
}
const cache=new Map()
export function acceptSectors(incoming){
  if(!validSectors(incoming)||!samePrefix(incoming,ledger))return false
  if(incoming.length>ledger.length)ledger=JSON.parse(JSON.stringify(incoming))
  return true
}
export function sectorRelease(signal){
  const idx=ledger.findLastIndex(([d])=>d<signal)
  if(idx<0)return null
  const [day,rev]=ledger[idx]
  // Expire old classifications when the publication ledger has not been renewed.
  if(!(Date.parse(signal)-Date.parse(day)<=45*86400000))return null
  if(cache.has(rev))return cache.get(rev)
  const codes={}
  for(let i=0;i<=idx;i++)for(const [code,value] of ledger[i][3]){
    if(value)codes[code]=value
    else delete codes[code]
  }
  const version=Object.freeze({day,rev,codes:Object.freeze(codes)})
  if(cache.size>=40)cache.delete(cache.keys().next().value)
  cache.set(rev,version)
  return version
}
export function industry(code,signal,market){
  const entry=sectorRelease(signal)?.codes[code]
  if(!entry||market&&(entry[0]==='Y'?'KOSPI':'KOSDAQ')!==market)return null
  return entry.slice(1)
}
export function sectorMap(signal,stocks){
  const out={},v=sectorRelease(signal)
  if(!v)return out
  for(const {code,market} of stocks){
    const entry=v.codes[code]
    if(!entry||(entry[0]==='Y'?'KOSPI':'KOSDAQ')!==market)continue
    const label=groupsByCode.get(entry.slice(1,4))??groupsByCode.get(entry.slice(1,3))
    if(label)out[code]=label
  }
  return out
}
