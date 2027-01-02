import assert from 'node:assert/strict'
import test from 'node:test'
import {researchMarkets,researchRooms} from '../public/model.js'
test('Local routes are fixed navigation destinations and unknown or conflicting access fails closed',()=>{
 const grant={id:'master',license:'LOCAL_ONLY',link:'invalid',filename:'private'}
 const rooms=researchRooms([grant])
 assert.equal(rooms.length,12)
 assert.equal(rooms[0].link,'http://127.0.0.1:3717/#admin')
 assert.equal(rooms.filter(r=>r.link).length,2)
 for(const license of ['RESTRICTED','LICENSE_PENDING','PRIVATE_WEB_ALLOWED','unknown']){
   const rule={...grant,license}
   assert.equal(researchRooms([rule])[0].link,null)
   assert.equal(researchRooms([rule,grant])[0].link,null)
 }
 assert.equal(researchRooms([{id:'factor',license:'PRIVATE_WEB_ALLOWED',quality:'PASS'}])[8].link,'#approved-factor')
})
test('Market breadth and median require matching, fresh source identifiers and ignore missing rates',()=>{
 const stocks=[1,3,-2,0,null].map(rate=>({market:'KOSPI',rate}))
 const feed={id:'KRX',receivedAt:'A',end:'D',rows:5},data={stocks,fetchedAt:'A',source:'KRX',asOf:'D'}
 assert.deepEqual(researchMarkets(data,feed),[{market:'KOSPI',count:4,up:2,down:1,median:.5,share:.5}])
 for(const delta of [{id:'AIK'},{receivedAt:'B'},{rows:4},{end:'E'}])assert.deepEqual(researchMarkets(data,{...feed,...delta}),[])
})
