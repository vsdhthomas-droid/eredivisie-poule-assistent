import assert from 'node:assert/strict'
import {watch,nextCheck,identify} from './seven-watch.mjs'
import {applyXI,readXI} from './seven-publish.mjs'
import {context,codes} from '../seven-core.mjs'
import {countLocks} from '../seven-ranking.mjs'

const min=60000,t=Date.UTC(2026,11,18,19),hash='c'.repeat(64)
const match={id:'m_test',status:'not_started',time_utc:new Date(t).toISOString(),
 home_team:{id:'A'},away_team:{id:'B'}}
const game=()=>({id:match.id,home:'A',away:'B',status:match.status,t,locked:{}})
const side=id=>({confirmed:true,starters:Array.from({length:11},(_,i)=>({player_id:id+i,position_id:i?30:11}))})
const xi={...match,match_id:match.id,home:side('A'),away:side('B')}
const players=['A','B'].flatMap(id=>side(id).starters.map(({player_id},i)=>[player_id,id,90,.14,.12,0,i?null:.12,1]))
const rows=Array.from({length:34},(_,i)=>({id:i,h:i%2?'A':'B',a:i%2?'B':'A',t:t-86400000*(i+1),
 year:2026,g:[2,1],x:[1.65,1.31],ot:[1.45,1.6],keepers:[.12,.12],players}))
const contexts=codes.map(c=>context(rows,c,['A','B']))
const real=Date.now
async function simulate(start,{valid=60,delay=0,postpone=false,budget=75,change=false}={}){
 let now=t-start*min,reads=0,cal=0,flushes=0
 Date.now=()=>now
 const g=game(),prior={prior:true}
 g.locked['1A5']=prior
 const e={g,contexts,fixture:match,league:'nl',source:t-100*min,batchHash:hash}
 const log=[]
 await watch([e],{clock:()=>now,until:now+65*min,sleep:async ms=>{assert.ok(ms>0);now+=ms},
  remaining:()=>budget-reads-cal,
  calendar:async()=>({at:now,hash,rows:[++cal===2&&postpone?{...match,status:'postponed'}:match]}),
  read:m=>readXI(m,async()=>{
   reads++
   const data=structuredClone(xi)
   if(now<t-valid*min)data.home.confirmed=false
   if(change&&reads%2===0)data.away.starters[1].player_id='replacement'
   now+=delay||1
   return {data,at:now,hash}
  }),
  save:async (entry,audit,sheet)=>{
   log.push([Math.round((t-now)/min),audit.phase,audit.status])
   const proof=applyXI(entry,audit,sheet,2026)
   if(audit.phase!=='final')assert.deepEqual(Object.keys(g.locked),['1A5'])
   if(proof)assert.equal(proof.input,g.locked['6A5'].input)
  },
  flush:async()=>{flushes++}
 })
 assert.equal(g.locked['1A5'],prior)
 assert.ok(reads+cal<=budget)
 assert.equal(log.length,flushes)
 return {log,g,reads}
}
try{
 Date.now=()=>t-min
 assert.equal((await readXI(match,async()=>({data:xi,at:t-min,hash}))).audit.status,'timing')
 assert.equal(identify([match,match],game()),null)
 assert.equal(identify([{...match,away_team:{id:'C'}}],game()),null)
 assert.equal(identify([{...match,time_utc:new Date(t+min).toISOString()}],game()),null)
 assert.equal(nextCheck({...game(),void:true},t-min),Infinity)
 assert.equal(nextCheck(game(),t),Infinity)
 const first=await simulate(75,{valid:55})
 assert.deepEqual(first.log,[[60,'early','unconfirmed'],[55,'early','ok'],[30,'final','ok']])
 assert.equal(countLocks(first.g),16)
 assert.equal(first.reads,5)
 assert.deepEqual((await simulate(37)).log,[[37,'early','ok'],[30,'final','ok']])
 assert.deepEqual((await simulate(27,{valid:22})).log,[[27,'check','unconfirmed'],[22,'final','ok']])
 assert.deepEqual((await simulate(1,{delay:min})).log,[])
 assert.deepEqual((await simulate(15,{postpone:true})).log,[])
 assert.equal((await simulate(20,{budget:3})).reads,0)
 assert.equal((await simulate(0)).reads,0)
 assert.equal((await simulate(10,{change:true})).log[0][2],'changed')
 assert.equal(countLocks((await simulate(10,{change:true})).g),0)
 assert.equal((await simulate(60,{valid:0})).reads,12)
 assert.equal((await simulate(91)).reads,0)
 console.log('XI watch passed: early, retry, final, late, change, calendar, budget, 16 locks, archive preservation')
}finally{Date.now=real}

// A run starts at T−67 with 24/75 requests spent. Another competition keeps retrying.
// The last four requests must survive until the T−30 check of the confirmed XI.
{
 let now=t-67*min,spent=24
 const other={...match,id:'other',time_utc:new Date(t-30*min).toISOString()}
 const nl={league:'nl',g:game()},de={league:'de',g:{...game(),id:'other',t:t-30*min}}
 const timeline=[]
 await watch([de,nl],{clock:()=>now,until:now+65*min,remaining:()=>75-spent,
  sleep:async n=>{assert.ok(n>0);now+=n},
  calendar:async league=>{spent++;return {at:now,hash,rows:[league==='nl'?match:other]}},
  read:async(m,league)=>{
   const ok=league==='nl'&&now>=t-45*min,status=ok?'ok':'unconfirmed'
   const checks=[{at:now,status},{at:++now,status}]
   spent+=2
   return {audit:{status,checks,at:now},sheet:ok?{}:null}
  },
  save:async(e,audit)=>{
   ;(e.g.xiChecks??=[]).push(audit)
   if(e===nl)timeline.push([Math.round((t-now)/min),audit.phase,audit.status])
  },flush:async()=>{}
 })
 assert.deepEqual(timeline,[[60,'early','unconfirmed'],[55,'early','unconfirmed'],[50,'early','unconfirmed'],[45,'early','ok'],[30,'final','ok']])
 assert.equal(spent,72)
 console.log('Final XI protected at T-30 within 75 requests across two leagues')
}
