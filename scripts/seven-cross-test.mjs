import assert from 'node:assert/strict'
import {align,crossSource} from './seven-cross.mjs'
import {applyXI,readXI} from './seven-publish.mjs'
import {watch} from './seven-watch.mjs'
import {context,codes,keys} from '../seven-core.mjs'
import {countLocks,eligible} from '../seven-ranking.mjs'
const t=Date.UTC(2026,1,1,20),real=Date.now,hash='a'.repeat(64)
const m={id:'m_test',time_utc:new Date(t).toISOString(),status:'not_started',
 home_team:{id:'A',name:'AZ Alkmaar'},away_team:{id:'B',name:'NEC Nijmegen'}}
const event={id:101,league_id:1,event_date:m.time_utc,status:'upcoming',
 home_team:'AZ',away_team:'NEC',home_team_id:9,away_team_id:10}
const p={match_id:m.id,home_team:m.home_team,away_team:m.away_team}
const b={event_id:101,beta:false,lineup_status:'confirmed',lineups:{}}
const players=[]
for(const [i,s] of ['home','away'].entries()){
 const team=m[s+'_team'].id
 const starters=Array.from({length:11},(_,n)=>({name:'René '+team+'man'+String.fromCharCode(97+n),
  shirt_number:n+1,player_id:team+n,position_id:n?30:11}))
 p[s]={starters,confirmed:false,lineup_type:'predicted'}
 b.lineups[s]={team_id:9+i,players:starters.map((v,n)=>({id:100*i+n+1,
  name:v.name.replace('René',n%2?'R.':'Rene'),number:n+1,position:n?'M':'G'})).reverse()}
 players.push(...starters.map((v,n)=>[v.player_id,team,90,.14,.12,0,n?null:.12,1]))
}
assert.equal(align(p,event,b).links.length,22)
for(const fn of [
 x=>x.beta=true,x=>x.lineup_status='predicted',x=>x.event_id++,x=>x.lineups.home.team_id++,
 x=>x.lineups.home.players.pop(),x=>x.lineups.home.players[0].name='Other Player',
 x=>x.lineups.home.players[0].position='G',x=>x.lineups.away.players[10].position='D',
 x=>x.lineups.away.players[10].id=1,x=>x.lineups.home.players[0].number=33,
 x=>x.lineups.home.players[0].name=x.lineups.home.players[2].name
]){
 const bad=structuredClone(b);fn(bad);assert.equal(align(p,event,bad),null)
}
const hist=Array.from({length:34},(_,n)=>({id:n,h:n%2?'A':'B',a:n%2?'B':'A',t:t-86400000*(n+1),
 year:2026,g:[2,1],x:[1.65,1.31],ot:[1.45,1.6],keepers:[.12,.12],players}))
const contexts=codes.map(c=>context(hist,c,['A','B']))
let now
async function exercise(mode){
 now=t-20*60000
 let calls=0,primary=0,sheets=0,flushes=0
 const g={id:m.id,t,status:m.status,home:'A',away:'B',locked:{}}
 const stub={source:now-5,at:now-1,input:hash,b:[1,1],e:[1,1],r:[1,1]}
 for(const k of keys.filter(k=>!/^[67]/.test(k)))g.locked[k]={...stub,r:k==='8'?[1,1,.4,.3,.3,.5]:[1,1]}
 const backup=JSON.stringify(g.locked)
 const verify=crossSource(mode==='missing'?'':'fake',async(url,opt)=>{
  assert.ok(url.startsWith('https://sports.bzzoiro.com/api/v2/'))
  assert.equal(opt.redirect,'error')
  calls++;now+=100
  if(mode==='quota')return {status:429,ok:false}
  let data
  if(url.includes('/leagues/?'))data=[{id:1,name:'Eredivisie',is_women:false}]
  else if(url.includes('/events/?')){
   data=[{...event}]
   if(mode==='ambiguous')data.push({...event,id:102})
   if(mode==='wrong')data[0].event_date=new Date(t+1000).toISOString()
   if(mode==='wrongTeam')data[0].away_team='FC Twente'
  }else{
   assert.ok(url.endsWith('/events/101/lineups/'))
   sheets++
   data=structuredClone(b)
   if(mode==='late')now=t
   if(mode==='changed'&&sheets===2)data.lineups.home.players[0].id=555
   if(mode==='predicted')data.lineup_status='predicted'
  }
  return {status:200,ok:true,json:async()=>data}
 })
 const read=async()=>{
  primary++
  const data=structuredClone(p)
  if(mode==='old')data.home.lineup_type='lastStarting11'
  if(mode==='official')for(const s of ['home','away'])Object.assign(data[s],{confirmed:true,lineup_type:'standard'})
  return {at:++now,hash,data}
 }
 await watch([{g,contexts,fixture:m,batchHash:hash,league:'nl',source:now}],{
  clock:()=>now,until:now+20000,remaining:()=>10,sleep:async()=>assert.fail(),
  calendar:async()=>({rows:[m],hash,at:++now}),read:(v,code)=>readXI(v,read,(data,f)=>verify(data,f,code)),
  save:async(e,audit,sheet)=>{applyXI(e,audit,sheet,2026)},flush:async()=>flushes++
 })
 assert.equal(JSON.stringify(Object.fromEntries(Object.entries(g.locked).filter(([k])=>!/^[67]/.test(k)))),backup)
 if(mode==='ok'||mode==='official'){
  assert.equal(countLocks(g),57);assert.equal(primary,2);assert.equal(flushes,1)
  assert.equal(calls,mode==='official'?0:5)
  assert.equal(eligible({...g,result:[1,1],status:'finished'},t+1),true)
 }else assert.equal(countLocks(g),41,mode)
 if(['missing','old'].includes(mode))assert.equal(calls,0)
 if(mode==='quota')assert.equal(calls,1)
 return g
}
try{
 Date.now=()=>now
 const good=await exercise('ok')
 assert.ok(good.xiChecks[0].checks.every(c=>c.sides.every(s=>s.confirmed===false)))
 for(const tamper of [a=>a.checks.pop(),a=>delete a.checks[0].cross,a=>a.checks[1].cross.at=t,
  a=>a.checks[1].cross.mapping='b'.repeat(64),a=>a.checks[1].cross.confirmed=false,
  a=>a.checks[0].cross.matched=21,a=>a.input=hash,a=>a.phase='early']){
  const altered=structuredClone(good);tamper(altered.xiChecks[0]);assert.equal(countLocks(altered),41)
 }
 for(const mode of ['official','predicted','missing','quota','wrong','wrongTeam','ambiguous','changed','late','old'])await exercise(mode)
 console.log('Cross-source XI passed: 41 to 57, original route, identity, conflicts, timestamp, quota, tampering')
}finally{Date.now=real}
