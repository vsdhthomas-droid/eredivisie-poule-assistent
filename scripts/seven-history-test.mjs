import assert from 'node:assert/strict'
import {attach,historyGaps,freeze} from './seven-publish.mjs'
import {playerRows,repairHistory,verifiedHistory} from './seven-history.mjs'
import {collectKeeperProof,zeroEvidence} from './seven-keeper.mjs'
import {nextCheck} from './seven-watch.mjs'
import {context,forecasts,codes} from '../seven-core.mjs'
const now=Date.now(),day=86400000,t=now+15*60000
const ids=['Alpha','Bravo'],hash='a'.repeat(64),newHash='f'.repeat(64)
const xi=ids.map(id=>Array.from({length:11},(_,i)=>id+i))
const all=xi.flatMap((team,j)=>team.map((id,i)=>[id,ids[j],90,.12,.1,0,i?null:.12,1]))
const past={id:'m_old',t:now-7*day,h:ids[0],a:ids[1],g:[1,1],year:2026}
const fixture={id:'m_future',home_team:{id:ids[0]},away_team:{id:ids[1]},status:'not_started',time_utc:new Date(t).toISOString()}
const old={...fixture,id:past.id,status:'finished',time_utc:new Date(past.t).toISOString()}
const packs=[{seasons:[{matches:[fixture,old]}]}]
const raw={s:{at:past.t+day,hash,v:[[1.3,1.1],[1.2,1.1]]},p:{at:past.t+day,hash,v:structuredClone(all)}}
raw.p.v[0][6]=null
const response=()=>({at:now,hash:newHash,data:all.map(([id,team_id,min,x,ot,g,k,shots])=>({
 match_id:past.id,player:{id},team_id,stats:[{stats:Object.entries({minutes_played:min,expected_goals:x,
 expected_goals_on_target:ot,goals:g,goals_prevented:k,total_shots:shots}).map(([key,value])=>({key,stat:{value}}))}]
}))})
const attempt=async(change=()=>{},d=structuredClone(raw),limit=12,inputs=packs)=>{
 const reply=response();change(reply)
 let calls=0
 const result=await repairHistory(inputs,{m_old:d},async url=>{
  assert.equal(url,'matches/m_old/players');calls++;return reply
 },()=>limit,()=>now)
 assert.equal(calls,result.checked)
 return {d,result}
}
const {d,result}=await attempt()
assert.equal(result.restored,1)
assert.deepEqual(d.p,raw.p)
assert.equal((await attempt(undefined,d)).result.checked,0)
assert.equal(verifiedHistory(past,d,now-1).p.v[0][6],null)
assert.equal(verifiedHistory({...past,a:'else'},d).p.v[0][6],null)
assert.equal(verifiedHistory(past,{...d,p:{...d.p,hash:newHash}}).p.v[0][6],null)
const from=cache=>attach([past],{m_old:cache})[0]
const restored=from(d),missing=from(raw)
assert.deepEqual(restored.players,raw.p.v)
assert.deepEqual(restored.keepers,[.12,.12]);assert.equal(restored.keeperProof.hash,newHash)
const zero=await attempt(v=>v.data[0].stats[0].stats[4].stat.value=0)
assert.equal(from(zero.d).keepers[0],0)
for(const value of [null,'',' ',false,'N/A']){
 const m=await attempt(v=>v.data[0].stats[0].stats[4].stat.value=value)
 assert.equal(m.result.restored,0)
}
for(const change of [r=>r.at=now+1,r=>r.at=past.t,r=>r.hash='bad',r=>r.data.pop(),
 r=>r.data[0].team_id='wrong',r=>r.data[0].player.id='other',r=>r.data[0].match_id='m_other',
 r=>r.data[11].stats[0].stats[4].stat.value=.5,r=>r.data[0].stats[0].stats[0].stat.value=87,
 r=>r.data.push({...r.data[0],team_id:ids[1]}),r=>r.data[0].stats[0].stats.push({key:'goals_prevented',stat:{value:.9}})]){
 const rejected=await attempt(change)
 assert.equal(rejected.result.restored,0)
 assert.equal(from(rejected.d).keepers[0],null)
}
const duplicate=response().data
duplicate.push(structuredClone(duplicate[1]))
assert.equal(playerRows(duplicate,past).length,22)
assert.equal((await attempt(undefined,undefined,0)).result.checked,0)
const recent=structuredClone(raw);recent.p.at=now-60000
assert.equal((await attempt(undefined,recent)).result.checked,0)
for(const change of [f=>f.status='finished',f=>f.time_utc=new Date(now).toISOString(),f=>f.time_utc=new Date(now+8*day).toISOString()]){
 const input=structuredClone(packs);change(input[0].seasons[0].matches[0])
 assert.equal((await attempt(undefined,undefined,12,input)).result.checked,0)
}
const rows=Array.from({length:34},(_,n)=>({...restored,players:all,id:'fixture'+n,h:ids[n%2],a:ids[1-n%2],t:past.t-(n+1)*day}))
const game={home:ids[0],away:ids[1],t,status:'not_started',locked:{}}
for(const code of codes){
 const ctx=r=>context([r,...rows],code,ids)
 const calc=r=>forecasts(ctx(r),...ids,xi,2026)
 const before=calc(missing),after=calc(restored)
 assert.equal(before.rates[5],undefined);assert.equal(before.rates[7],undefined)
 assert.deepEqual(historyGaps(ctx(missing),game),[{keeper5:1,keeper7:1},{}])
 assert.deepEqual(historyGaps(ctx(restored),game),[{},{}])
 assert.ok(after.rates[5]&&after.rates[7])
 for(const n of [1,2,3,4,6])assert.deepEqual(after.rates[n],before.rates[n])
 const absent={...missing,players:null,ot:null,x:null}
 assert.deepEqual(historyGaps(ctx(absent),game)[0],{keeper5:1,keeper7:1,players:1,xg:1,xgot:1})
}
const saved={at:now-1,input:hash}
game.locked['5AW']=saved
assert.equal(freeze(game,'5AW',[1,1],now,newHash,now),false)
assert.equal(game.locked['5AW'],saved)
assert.equal(freeze({...game,t:now},'7AW',[1,1],now,newHash,now),false)
const gaps={AW:[{keeper7:1},{}]}
game.xiChecks=[{phase:'final',status:'ok',at:now-5,historyGaps:gaps,fieldMethod:'2.1.3'}]
game.historyGaps=gaps
assert.equal(nextCheck(game,now),Infinity)
game.historyGaps={}
assert.equal(nextCheck(game,now),now)
assert.equal(nextCheck(game,t),Infinity)
game.locked['7AW']=saved
assert.equal(nextCheck(game,now),Infinity)
const clean={...past,g:[1,0]},proof=structuredClone(raw)
proof.s.v[1][1]=0
proof.xi5={sides:[null,null],at:now-4*day}
const side=i=>({confirmed:true,substitutes:[],starters:xi[i].map((player_id,j)=>({player_id,position_id:j?30:11}))})
const read=async()=>({at:now,hash,data:{match_id:past.id,home_team:old.home_team,away_team:old.away_team,home:side(0),away:side(1)}})
await collectKeeperProof([clean],{m_old:proof},read,true)
assert.ok(zeroEvidence(clean,proof,0))
const inferred=attach([clean],{m_old:proof})[0]
assert.equal(inferred.keepers[0],null)
const c=context([inferred,...rows],'AW',ids)
assert.deepEqual(historyGaps(c,game)[0],{})
assert.ok(forecasts(c,...ids,xi,2026,{values:[]},{keeperProof:true}).rates[7])
for(const gap of ['players','xg']){
 const prior={AW:[{[gap]:1},{}]}
 game.xiChecks[0].historyGaps=prior
 game.historyGaps=prior
 assert.equal(nextCheck(game,now),Infinity)
 game.historyGaps={}
 assert.equal(nextCheck(game,now),now)
 game.locked['6AW']=saved
 assert.equal(nextCheck(game,now),Infinity)
 delete game.locked['6AW']
}
const rates=forecasts(c,...ids,xi,2026).rates
assert.ok(rates[5]);assert.equal(rates[7],undefined)
console.log('History passed · measured recovery for M5/M7, eight windows, identity, quota, clock, keeper proof and immutable locks')

import {xiContext} from './seven-publish.mjs'
{
 const fixture={home:ids[0],away:ids[1],t}
 const base=context([restored],'A5',ids)
 const read=c=>c.sets.get(c.lookup(ids[0],0))[0].r.players[0][6]
 assert.equal(read(xiContext(base,fixture,xi,now)),.12)
 assert.equal(read(base),null)
 assert.equal(read(xiContext(base,fixture,xi,now-1)),null)
 assert.equal(read(xiContext(base,fixture,xi,t)),null)
 assert.equal(read(xiContext(base,fixture,[['other'],xi[1]],now)),null)
 assert.equal(read(xiContext(context([missing],'A5',ids),fixture,xi,now)),null)
}
