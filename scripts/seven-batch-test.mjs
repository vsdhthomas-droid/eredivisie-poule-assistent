import assert from 'node:assert/strict'
import {crossSource} from './seven-cross.mjs'
const now=Date.UTC(2026,11,26,14,30),time_utc=new Date(now+1800000).toISOString()
const teams=Array.from({length:14},(_,i)=>({id:i+1,league_id:i<4?1:2,status:'upcoming',event_date:time_utc,home_team:'Team'+i,away_team:'Away'+i}))
const matches=teams.map(e=>({id:e.id,home_team:{name:e.home_team},away_team:{name:e.away_team},time_utc,status:'not_started'}))
async function simulate(shared){
 let calls=0,lists=0,sheets=0,success=0
 const cross=crossSource('mock',async url=>{
  calls++
  let value
  if(url.includes('leagues/?'))value=[{name:'Premier League',id:1},{name:'Championship',id:2}]
  else if(url.includes('events/?')){lists++;value=teams.filter(e=>e.league_id===Number(new URL(url).searchParams.get('league_id')))}
  else{assert.ok(url.endsWith('/lineups/'));value={lineup_status:'confirmed',beta:false,serial:++sheets}}
  return {ok:true,status:200,json:async()=>value}
 },()=>now)
 async function round(games){
  const pair=[new Map(),new Map()]
  for(const m of games){
   for(const map of pair){
    const r=await cross(null,m,m.id<=4?'en':'ch',true,shared?map:undefined)
    if(!r.b)break
    assert.equal(r.e.id,m.id)
    assert.equal(r.b.serial,++success)
   }
  }
 }
 await round(matches)
 const first={calls,lists,sheets}
 await round(matches.slice(4,9))
 return {first,calls,lists,sheets}
}
const old=await simulate(false),batch=await simulate(true)
assert.deepEqual(old.first,{calls:48,lists:23,sheets:23})
assert.deepEqual(batch.first,{calls:34,lists:4,sheets:28})
assert.equal(batch.calls,46)
assert.equal(batch.sheets,38)
console.log({old,batch})
