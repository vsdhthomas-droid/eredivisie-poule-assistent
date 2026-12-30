import assert from 'node:assert/strict'
import {watch} from './seven-watch.mjs'
const t=Date.UTC(2026,11,30,19,30),min=60000
async function simulate(n,spent,start){
 let now=t-start*min
 const entries=Array.from({length:n},(_,i)=>({league:'en',g:{id:'g'+i,t,home:'h'+i,away:'a'+i,status:'not_started',xiChecks:[]}}))
 const rows=entries.map(({g})=>({id:g.id,time_utc:new Date(t).toISOString(),home_team:{id:g.home},away_team:{id:g.away},status:'not_started'}))
 await watch(entries,{clock:()=>now,until:now+65*min,remaining:()=>75-spent,sleep:async x=>{assert(x>0);now+=x},
 calendar:async()=>{spent++;return {rows,at:now,hash:'a'.repeat(64)}},
 read:async()=>{const ok=now>=t-20*min,status=ok?'ok':'unconfirmed';spent+=2
 return {sheet:ok?{}:null,audit:{status,checks:[{at:now,status},{at:++now,status}],at:now}}},
 save:async(e,a)=>e.g.xiChecks.push(a),flush:async()=>{}})
 assert(spent<=75)
 const times=entries.map(e=>e.g.xiChecks.map(a=>Math.round((t-a.at)/min)))
 console.log({n,spent,times})
 return entries.every(e=>e.g.xiChecks.at(-1)?.phase==='final')
}
const a=await simulate(5,17,74),b=await simulate(2,27,57)
assert(a&&b)
