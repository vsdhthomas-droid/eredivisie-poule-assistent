import assert from 'node:assert/strict'
import {align,matchShirt,matchEvent} from './seven-cross.mjs'
import {applyXI,readXI,joinOdds} from './seven-publish.mjs'
import {watch} from './seven-watch.mjs'
import {context,codes,keys} from '../seven-core.mjs'
import {countLocks,eligible} from '../seven-ranking.mjs'
const t=Date.UTC(2026,1,1,20),real=Date.now,hash='a'.repeat(64)
const m={id:'m_test',time_utc:new Date(t).toISOString(),status:'not_started',
 home_team:{id:'A',name:'NEC Nijmegen'},away_team:{id:'B',name:'ADO Den Haag'}}
const event={id:101,league_id:1,event_date:m.time_utc,status:'upcoming',
 home_team:'N.E.C.',away_team:'Den Haag',home_team_id:9,away_team_id:10}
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
const hist=Array.from({length:34},(_,n)=>({id:n,h:n%2?'A':'B',a:n%2?'B':'A',t:t-86400000*(n+1),
 year:2026,g:[2,1],x:[1.65,1.31],ot:[1.45,1.6],keepers:[.12,.12],players}))
const contexts=codes.map(c=>context(hist,c,['A','B']))
let now
import {agreeXI,espnLineup,espnSource} from './seven-consensus.mjs'
for(const alias of ['Den Haag','ADO','ADO Den Haag','FC Den Haag']){
 const g={h:m.home_team.name,a:m.away_team.name,t}
 assert.equal(matchEvent(g,'nl',[{...event,away_team:alias}],1)?.id,101)
 assert.ok(joinOdds(m,[{date:t,names:[['NEC'],[alias]]}]))
}
const testNames=(a,b)=>matchShirt({name:a,shirt_number:35},{name:b,jersey:'035'})
assert.ok(testNames('José van den Berg','J. Berg'))
assert.ok(testNames('Jamiro Gregory Monteiro Alvarenga','Jamiro Monteiro'))
assert.ok(testNames('Díaz-García','Diaz Garcia'))
assert.ok(testNames('Marco Garcia','Marco Garccia'))
assert.ok(!testNames('Marco Garcia','Marco Gorbia'))
assert.ok(testNames('García','Marco García'))
assert.ok(!testNames('Jan de Jong','P. de Jong'))
assert.ok(!testNames('Jan Pieters','Jan Jansen'))
assert.ok(!testNames('Jan','Jan Pieters'))
for(const number of [null,0,1,2.4,'11a']){
 const bad=structuredClone(b)
 bad.lineups.home.players[0].number=number
 assert.equal(align(p,event,bad),null)
}
const market={date:t,at:t-3600000,event:'123',teams:['5','6']}
const sides=['home','away']
const data={header:{id:'123',competitions:[{id:'123',date:m.time_utc,status:{type:{state:'pre'}},
 competitors:sides.map((homeAway,i)=>({homeAway,team:{id:market.teams[i]}}))}]},
 rosters:sides.map((homeAway,i)=>({homeAway,team:{id:market.teams[i]},roster:p[homeAway].starters.map((v,n)=>({
  athlete:{id:String(201+11*i+n),displayName:v.name},starter:true,jersey:String(n+1),
  position:{abbreviation:n?'CD-L':'G'}}))}))}
assert.ok(espnLineup(data,market,m))
for(const mutate of [x=>x.header.id='9',x=>x.header.competitions[0].status.type.state='in',
 x=>x.header.competitions[0].date=new Date(t+1000).toISOString(),x=>x.rosters[0].team.id='6',
 x=>x.rosters[0].projected=true,x=>x.rosters[0].roster[0].starter=false]){
 const bad=structuredClone(data);mutate(bad)
 assert.equal(espnLineup(bad,market,m),null)
}
async function run(mode,pair){
 now=t-20*60000
 let calls=0,reads=0,external=0
 const g={id:m.id,t,status:m.status,home:'A',away:'B',locked:{}}
 const stub={source:now-5,at:now-1,input:hash,b:[1,1],e:[1,1],r:[1,1]}
 for(const k of keys.filter(k=>!/^[67]/.test(k)))g.locked[k]={...stub,r:k==='8'?[1,1,.4,.3,.3,.5]:[1,1]}
 const backup=JSON.stringify(g.locked)
 const read=async()=>{
  reads++
  const data=structuredClone(p)
  if(mode==='identity')data.match_id='other'
  if(!['predicted','provisional'].includes(mode))for(const s of sides)Object.assign(data[s],{confirmed:true,lineup_type:'standard'})
  if(['bench','unknown','ambiguous'].includes(mode)){
   const v=data.home.starters[1]
   if(mode!=='unknown')data.home.substitutes=Array.from({length:mode==='bench'?1:2},()=>({...v,position_id:2}))
   data.home.starters[1]={...v,name:'Another Player',shirt_number:88,player_id:'other'}
  }
  return {at:++now,hash,data}
 }
 const bz=async()=>{
  calls++
  const z=structuredClone(b)
  if(['alone','noBzz','provisional'].includes(mode))return null
  if(mode==='conflict'||mode==='disagree')z.lineups.home.players[0].name='Different Player'
  if(mode==='changed'&&calls===2)z.lineups.home.players[0].id=901
  if(mode==='late')now=t
  return {e:event,b:z,at:++now}
 }
 const es=espnSource(async(url,opt)=>{
  external++
  assert.ok(url.endsWith('/ned.1/summary?event=123'))
  assert.equal(opt.redirect,'error')
  const d=structuredClone(data)
  if(mode==='disagree')d.rosters[0].roster[10].position.abbreviation='G'
  return {ok:mode!=='alone',status:mode==='alone'?429:200,json:async()=>d}
 })
 const verify=Object.assign(x=>agreeXI(x,m,'nl',bz,()=>es(market,m,'ned.1')),{consensus:true})
 await watch([{g,contexts,fixture:m,batchHash:hash,league:'nl',source:now}],{
  clock:()=>now,until:now+20000,remaining:()=>10,sleep:async()=>assert.fail(),
  calendar:async()=>({rows:[m],hash,at:++now}),read:v=>readXI(v,read,verify),
  save:async(e,audit,sheet)=>{applyXI(e,audit,sheet,2026)},flush:async()=>{}
 })
 assert.equal(JSON.stringify(Object.fromEntries(Object.entries(g.locked).filter(([k])=>!/^[67]/.test(k)))),backup)
 assert.equal(countLocks(g),pair?57:41,mode)
 if(pair){
  assert.equal(reads,2);assert.equal(calls,2);assert.equal(external,pair==='pitch+bzz'?0:2)
  assert.ok(g.xiChecks[0].checks.every(c=>c.cross.provider===pair))
  assert.ok(eligible({...g,result:[1,1],status:'finished'},t+1))
  for(const change of [a=>a.checks.pop(),a=>a.checks[1].cross.at=t,a=>a.checks[0].cross.hashes=[],
   a=>a.checks[1].cross.mapping='b'.repeat(64),a=>a.checks[1].cross.matched=21,a=>a.proof.pop(),a=>a.checks[1].cross.times[0]=t]){
   const altered=structuredClone(g);change(altered.xiChecks[0]);assert.equal(countLocks(altered),41)
  }
 }
 if(mode==='identity')assert.equal(calls,0)
 if(mode==='changed')assert.equal(g.lineup,'changed')
}
try{
 Date.now=()=>now
 await run('ok','pitch+bzz')
 await run('predicted','bzz+espn')
 await run('provisional')
 await run('official','pitch+bzz')
 await run('noBzz','pitch+espn')
 await run('conflict','pitch+espn')
 await run('bench','bzz+espn')
 for(const mode of ['unknown','ambiguous','disagree','alone','changed','late','identity'])await run(mode)
 console.log('Consensus passed, all three pairs, double check, 41 to 57, conflicts and archive protection')
}finally{Date.now=real}
