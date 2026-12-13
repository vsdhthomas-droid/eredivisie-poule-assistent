import assert from 'node:assert/strict'
import {classicRows,references,lineupKey} from '../classic-comparison.mjs'
const t=Date.UTC(2026,1,1,13),now=t+60000
const match=lineupKey({h:'Team A',a:'Team B',date:t})
const rec={match,kind:'archived',scheduledKickoff:new Date(t).toISOString(),recordedAt:new Date(t-600000).toISOString(),pick:[1,1]}
const table=Object.fromEntries(references.map(k=>[k,{a:1,b:1}]))
const game={match,kickoff:t,generated:t-1000,result:[2,2],forecasts:{5:table,6:table}}
const records=new Map([[match,rec]])
assert.equal(references.length,11)
for(const threshold of [5,6]){
 const filter=(g,r=records)=>classicRows([g,g],r,threshold,now)
 const rows=filter(game)
 assert.equal(rows.length,1)
 assert.equal(Object.keys(rows[0].scores).length,12)
 assert.ok(Object.values(rows[0].scores).every(v=>v===6))
 for(const k of references){
  const copy=structuredClone(game)
  delete copy.forecasts[threshold][k]
  assert.equal(filter(copy).length,0)
 }
 assert.equal(filter(game,new Map()).length,0)
 for(const change of [{generated:t},{result:null},{void:true},{kickoff:t+1},{postponed:true}])assert.equal(filter({...game,...change}).length,0)
 const late=new Map([[match,{...rec,recordedAt:new Date(t).toISOString()}]])
 assert.equal(filter(game,late).length,0)
}
console.log('Strict 12-model classic coverage passed')
