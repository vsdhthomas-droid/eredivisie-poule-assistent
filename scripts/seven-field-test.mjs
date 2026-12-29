import assert from 'node:assert/strict'
import {context,forecasts,noShot,codes} from '../seven-core.mjs'
import {fieldSource,playersOf} from './seven-field.mjs'
import {applyXI} from './seven-publish.mjs'
import {nextCheck} from './seven-watch.mjs'
import {lock,countLocks} from '../seven-ranking.mjs'
const t=Date.UTC(2026,11,18,19,45),now=t-600000,hash='b'.repeat(64)
const xi=['A','B'].map(team=>Array.from({length:11},(_,n)=>team+n))
const players=xi.flatMap((list,i)=>list.map((id,j)=>[id,i?'B':'A',90,.14,.12,0,j?null:.12,1]))
players.push(['sub','A',12,.1,.1,0,null,1])
const data=Object.fromEntries(['home','away'].map((side,i)=>[side,{starters:xi[i].map((id,j)=>({
 player_id:id,position_id:j?30:11,pitch_x:j?j/11:.5,pitch_y:!j ? .05 : j<5 ? .25 : j<9 ? .52 : .83,
 name:id==='A1'?'Jan Janssen':'Other Player',shirt_number:j+1
}))}]))
const startersMeta=playersOf(data)
assert.equal(startersMeta[0].role,'verdediging')
assert.equal(startersMeta.at(-1).role,'aanval')
const recovery={roles:startersMeta,values:[]}
const history=Array.from({length:34},(_,n)=>({id:'m_'+n,h:n%2?'B':'A',a:n%2?'A':'B',t:t-86400000*(n+1),
 year:2026,g:[2,1],x:[1.65,1.31],ot:[1.45,1.6],keepers:[.12,.12],players:structuredClone(players)}))
const run=(rows,c='A5',extra=recovery)=>forecasts(context(rows,c,['A','B']),'A','B',xi,2026,extra)
const gap=(rows,id,shots=null)=>rows.forEach(r=>{const p=r.players.find(v=>v[0]===id);p[3]=p[4]=null;p[7]=shots})
const rows=structuredClone(history)
gap(rows.slice(0,5),'A1')
const before=JSON.stringify(rows)
const res=run(rows)
assert.ok(res.rates[6]&&res.rates[7])
assert.deepEqual(res.estimate,{position:'verdediging',side:0,peers:3})
assert.equal(run(rows,'A10').estimate,undefined)
assert.equal(run(rows,'A5',{}).rates[6],undefined)
assert.equal(run(rows,'A5',{roles:[startersMeta[0]]}).rates[6],undefined)
assert.equal(JSON.stringify(rows),before)
for(const c of codes){
 const base=forecasts(context(history,c,['A','B']),'A','B',xi,2026)
 assert.deepEqual(run(history,c).rates,base.rates)
}
const two=structuredClone(rows)
gap(two,'B2')
assert.equal(run(two).rates[6],undefined)
gap(two,'B2',0)
assert.equal(run(two).field.zero,5)
assert.equal(run(two).estimate.side,0)
gap(two,'A1',0)
assert.equal(run(two).field.zero,10)
assert.equal(run(two).estimate,undefined)
for(const [k,v] of [[2,0],[4,.3],[5,1],[7,null],[7,2],[6,0]]){
 const p=two[0].players[1].slice();p[k]=v;assert.equal(noShot(p),false)
}
const keeperGap=structuredClone(rows)
keeperGap.forEach(r=>r.players[0][6]=null)
assert.equal(run(keeperGap).rates[6],undefined)
const teamGap=structuredClone(rows)
teamGap[0].keepers[0]=null
assert.ok(run(teamGap).rates[6]&&!run(teamGap).rates[7])
const g={id:'fixture',home:'A',away:'B',t,status:'not_started',locked:{}}
const pack={seasons:[{matches:rows.map(r=>({id:r.id,home_team:{id:r.h,name:r.h},away_team:{id:r.a,name:r.a}}))}]}
const entry={g,league:'nl',pack,contexts:[context(rows,'A5',['A','B'])],source:now-5000,batchHash:hash}
const event={id:81,home_team_id:9,away_team_id:10,league_id:1,status:'finished',home_score:2,away_score:1,
 event_date:new Date(rows[0].t).toISOString(),home_team:'A',away_team:'B'}
const stat={player_id:42,team_id:9,event_id:81,minutes_played:90,player_name:'Jan Janssen',expected_goals:.32,total_shots:1}
async function probe(change={},mode='',at=now){
 const sheet={xi,startersMeta,at:now-100}
 const calls=[]
 const request=async url=>{
  calls.push(url)
  const data=url.includes('leagues/')?[{name:'Eredivisie',id:1}]:url.includes('events/?')?[event]:
   url.includes('player-stats')?[{...stat,...change}]:url.endsWith('/stats/')?{event_id:81,
    shotmap:[{player_id:90,min:12,pos:{x:1,y:2},home:true}],stats:{home:{total_shots:mode==='short'?2:1},away:{total_shots:0}}}:null
  return {ok:mode!=='quota',status:mode==='quota'?429:200,json:async()=>data}
 }
 await fieldSource('offline',request,()=>at)(entry,sheet)
 assert.equal(calls.some(s=>s.includes(new Date(rows[5].t).toISOString().slice(0,10))),false)
 if(mode==='quota')assert.equal(calls.length,1)
 if(at>=t)assert.equal(calls.length,0)
 return sheet
}
const sheet=await probe()
assert.equal(sheet.recovery.values.length,1)
assert.equal(run(rows,'A5',sheet.recovery).field.bzz,1)
assert.equal(run(rows,'A5',sheet.recovery).estimate,undefined)
for(const a of [{team_id:10},{minutes_played:89},{event_id:87},{xg_estimated:true},{player_name:'Other'},{total_shots:0},{expected_goals:null}]){
 assert.equal((await probe(a)).recovery.values.length,0)
}
const zero={expected_goals:null,total_shots:null}
assert.equal((await probe(zero)).recovery.values[0].x,0)
assert.equal((await probe(zero,'short')).recovery.values.length,0)
await probe({},'quota')
await probe({},'',t)
const real=Date.now
try{
 Date.now=()=>now
 const audit=()=>({status:'ok',phase:'final',at:now,proof:[{at:now-500,hash},{at:now,hash}],
  checks:[now-300,now-100].map(at=>({status:'ok',at,hash,sides:xi.map(()=>({confirmed:true,n:11,keepers:1}))}))})
 g.xiChecks=[{...audit(),coverage:{A5:[]}}]
 assert.equal(nextCheck(g,now),now)
 const proof=applyXI(entry,audit(),{...sheet,recovery},2026)
 assert.ok(proof&&lock(g,'6A5').estimate&&lock(g,'7A5').estimate)
 assert.equal(nextCheck(g,now),Infinity)
 assert.equal(countLocks(g),0)
 assert.ok(!JSON.stringify(g).includes('Janssen'))
 const first=structuredClone(g.locked)
 applyXI(entry,audit(),sheet,2026)
 assert.deepEqual(g.locked,first)
 g.locked={}
 applyXI(entry,audit(),sheet,2026)
 assert.equal(countLocks(g),2)
 Date.now=()=>t;g.locked={}
 applyXI(entry,audit(),sheet,2026)
 assert.equal(countLocks(g),0)
}finally{Date.now=real}
console.log('Field recovery passed: window isolation, identity, quota, shot evidence, one estimate, keeper, timing, archive, ranking')

{
 const calls=[]
 const source=fieldSource('mock',async url=>{
  calls.push(url)
  const data=url.includes('leagues/')?[{name:'Eredivisie',id:1}]:url.includes('events/?')?[event]:[stat]
  return {ok:true,status:200,json:async()=>data}
 },()=>now)
 const both=[{xi,startersMeta},{xi,startersMeta}]
 await Promise.all(both.map(s=>source(entry,s)))
 assert.equal(new Set(calls).size,calls.length)
 for(const s of both)assert.equal(s.recovery.values.length,1)
 assert.notEqual(both[0].recovery.values,both[1].recovery.values)
}
