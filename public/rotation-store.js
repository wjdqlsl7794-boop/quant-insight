// All sources are user-selected files. One transaction per validated change set.
// Keep the private raw exports separate from the in-memory analytical panels.
import {parseLegs,verifyLegs} from './leg-data.js'
import {dgNames,parseIndices} from './rotation.js'
import {readWeights} from './quant-stats.js'
const labels={indices:'한국 스타일 지수',dg:'FnGuide 모멘텀',portfolio:'규모별 구성',quintile:'5분위'}
function transaction(mode,work){
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('quantport.research.files',1)
    request.onupgradeneeded=()=>request.result.createObjectStore('files')
    request.onerror=()=>reject(request.error)
    request.onsuccess=()=>{
      const db=request.result,tx=db.transaction('files',mode)
      let result,issue
      db.onversionchange=()=>db.close()
      tx.oncomplete=()=>{db.close();resolve(result)}
      tx.onabort=()=>{db.close();reject(issue??tx.error)}
      const store=tx.objectStore('files')
      const query=store.get('bundle')
      query.onsuccess=()=>{
        try{result=work(query.result||{},store)}
        catch(e){issue=e;tx.abort()}
      }
    }
  })
}
export function decode(text){
  const head=text.replace(/^\uFEFF/,'').split(/\r?\n/,1)[0]
  if(head.startsWith('eom,'))return parseLegs(text)
  if(head.startsWith('date,FI00.WLT.MMT,'))return {kind:'dg',...parseIndices(text,dgNames,'I.001')}
  return {kind:'indices',...parseIndices(text)}
}
function unpack(bundle,only){
  const out={}
  for(const [kind,raw] of Object.entries(bundle)){
    if(only&&!only.includes(kind))continue
    const d=decode(raw.text)
    if(kind!==d.kind)throw Error('원본 식별 오류')
    out[kind]=d
  }
  return out
}
export const readResearch=only=>transaction('readonly',b=>unpack(b,only))
export function dataNote(bundle){
  return Object.entries(bundle).map(([key,d])=>labels[key]+' '+d.rows.length+'개월 · '+d.rows.at(-1).date).join('  /  ')
}
export async function saveResearch(files){
  if(!files.length||files.length>4)throw Error('파일은 한 종류에 하나씩, 최대 4개를 선택하세요.')
  const next={}
  for(const file of files){
    if(!/\.csv$/i.test(file.name)||!file.size||file.size>6*1024*1024)throw Error('6MB 이하의 CSV 파일을 선택하세요.')
    const text=await file.text(),d=decode(text)
    if(next[d.kind])throw Error(labels[d.kind]+' 파일이 중복됩니다.')
    if(d.kind==='portfolio'){
      const pair=await readWeights()
      if(pair.vw.length)verifyLegs(d.rows,pair)
    }
    next[d.kind]={text,first:d.rows[0].date,last:d.rows.at(-1).date,count:d.rows.length}
  }
  const state=await transaction('readonly',b=>Object.fromEntries(Object.entries(b).map(([k,f])=>[k,f.time])))
  const changes=Object.keys(next).filter(k=>state[k])
  if(changes.length&&!confirm(changes.map(k=>labels[k]).join(', ')+' 자료를 새 원본으로 교체할까요?'))return
  return transaction('readwrite',(bundle,store)=>{
    for(const [key,file] of Object.entries(next)){
      const old=bundle[key]
      if(old?.time!==state[key])throw Error('다른 창에서 갱신했습니다. 다시 확인하세요.')
      if(old&&(old.last>file.last||old.first<file.first||old.count>file.count))throw Error('이전 표본이 줄어들어 기존 자료를 유지했습니다.')
      bundle[key]={...file,time:new Date().toISOString()}
    }
    const parsed=unpack(bundle)
    store.put(bundle,'bundle')
    return parsed
  })
}
export const clearResearch=()=>transaction('readwrite',(_,store)=>{store.delete('bundle')})
