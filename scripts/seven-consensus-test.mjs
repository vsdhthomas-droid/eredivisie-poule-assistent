import assert from 'node:assert/strict'
import {trial,evaluateTrial} from './seven-trial.mjs'
import {align,matchShirt,matchEvent} from './seven-cross.mjs'
import {previewXI,applyXI,readXI,joinOdds} from './seven-publish.mjs'
import {watch} from './seven-watch.mjs'
import {context,codes,keys} from '../seven-core.mjs'
import {earlyChoice,countLocks,eligible} from '../seven-ranking.mjs'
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
import {priorHistory} from './seven-data.mjs'
import {agreeXI,espnLineup,espnSource,rememberXI} from './seven-consensus.mjs'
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
 now=t-(mode==='early'?45:20)*60000
 let calls=0,reads=0,external=0,proof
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
  if(mode==='differentNumber')z.lineups.home.players[0].number=55
  if(mode==='changedNumber'&&calls===2)z.lineups.home.players[0].number=55
  if(mode==='changed'&&calls===2)z.lineups.home.players[0].id=901
  if(mode==='late')now=t
  return {e:event,b:z,at:++now}
 }
 const es=espnSource(async(url,opt)=>{
  external++
  assert.ok(url.endsWith('/ned.1/summary?event=123'))
  assert.equal(opt.redirect,'error')
  const d=structuredClone(data)
  if(['disagree','differentNumber','changedNumber'].includes(mode))d.rosters[0].roster[10].position.abbreviation='G'
  return {ok:mode!=='alone',status:mode==='alone'?429:200,json:async()=>d}
 })
 const verify=Object.assign(x=>agreeXI(x,m,'nl',bz,()=>es(market,m,'ned.1')),{consensus:true})
 await watch([{g,contexts,fixture:m,batchHash:hash,league:'nl',source:now}],{
  clock:()=>now,until:now+20000,remaining:()=>10,sleep:async()=>assert.fail(),
  calendar:async()=>({rows:[m],hash,at:++now}),read:v=>readXI(v,read,verify),
  save:async(e,audit,sheet,tentative)=>{
   proof=applyXI(e,audit,sheet,2026)
   previewXI(e,audit,2026,tentative)
  },flush:async()=>{}
 })
 assert.equal(JSON.stringify(Object.fromEntries(Object.entries(g.locked).filter(([k])=>!/^[67]/.test(k)))),backup)
 assert.equal(countLocks(g),pair?57:41,mode)
 if(pair){
  assert.equal(reads,2);assert.equal(calls,2);assert.equal(external,pair==='pitch+bzz'&&mode!=='disagree'?0:2)
  assert.equal(g.xiChecks[0].checks[0].cross.shirts,mode==='disagree'?1:0)
  assert.ok(g.xiChecks[0].checks.every(c=>c.cross.provider===pair))
  assert.ok(eligible({...g,result:[1,1],status:'finished'},t+1))
  for(const change of [a=>a.checks[1].cross.shirts++,a=>delete a.checks[0].cross.shirts,a=>a.checks.pop(),a=>a.checks[1].cross.at=t,a=>a.checks[0].cross.hashes=[],
   a=>a.checks[1].cross.mapping='b'.repeat(64),a=>a.checks[1].cross.matched=21,a=>a.proof.pop(),a=>a.checks[1].cross.times[0]=t]){
   const altered=structuredClone(g);change(altered.xiChecks[0]);assert.equal(countLocks(altered),41)
  }
 }
 if(mode==='early'){
  for(const k of ['6A15','7A15']){
   assert.equal(g.preview[k].until,t)
   assert.ok(earlyChoice(g,k,t-11*60000))
   assert.equal(earlyChoice(g,k,t),null)
   const prior=structuredClone(g)
   prior.preview[k].until=t-30*60000
   assert.ok(earlyChoice(prior,k,t-11*60000))
   for(const alter of [v=>v.void=true,v=>v.xiChecks[0].checks.pop(),v=>v.xiChecks[0].checks[1].cross.matched=21,
    v=>v.xiChecks.push({status:'changed'}),v=>v.xiChecks[0].checks[1].cross.mapping='0'.repeat(64)]){
    const changed=structuredClone(prior);alter(changed)
    assert.equal(earlyChoice(changed,k,t-11*60000),null)
   }
  }
  assert.equal(countLocks(g),41)
  assert.equal(countLocks({...g,status:'finished',result:[1,1]}),41)
 }
 if(mode==='ok'){
  const e={g,contexts,league:'nl'},audit=g.xiChecks[0],before=JSON.stringify(g)
  const x=trial(e,audit,proof,()=>now)
  assert.equal(Object.keys(x.variants).length,12)
  assert.ok(!x.variants['6A5']&&!x.variants['7T5'])
  const expected=+(1+.5*.12-.5*.12*15/(15+6)).toFixed(7)
  assert.deepEqual(x.variants['7AW'].r,[expected,expected])
  for(const v of Object.values(x.variants))assert.ok(Math.abs(v.cells.reduce((s,c)=>s+c[2],0)-1)<1e-10)
  assert.equal(JSON.stringify(g),before)
  assert.equal(trial(e,audit,proof,()=>t),undefined)
  assert.equal(trial(e,{...audit,phase:'early'},proof,()=>now),undefined)
  assert.equal(trial(e,audit,{...proof,observed:t},()=>now),undefined)
  assert.equal(trial({...e,g:{...g,result:[1,0]}},audit,proof,()=>now),undefined)
  const missing=structuredClone(proof)
  missing.details.sheet.xi[0][0]='absent'
  assert.equal(trial(e,audit,missing,()=>now),undefined)
  const incomplete=structuredClone(hist)
  incomplete[0].players[1][3]=null
  const windows=rows=>codes.map(c=>context(rows,c,['A','B']))
  assert.equal(trial({...e,contexts:windows(incomplete)},audit,proof,()=>now),undefined)
  const brief=structuredClone(hist)
  for(const row of brief)row.players=structuredClone(row.players)
  for(const row of brief.slice(1))row.players.splice(1,1)
  brief[0].players[1][2]=3
  const small=trial({...e,contexts:windows(brief)},audit,proof,()=>now)
  assert.ok(small.variants['6AW'].r[0]<x.variants['6AW'].r[0]+.2)
  const game={...g,status:'finished',result:[1,1]}
  const pools={nl:{games:[game]}}
  assert.equal(evaluateTrial([x],pools,'7AW','b',t-1),null)
  assert.equal(evaluateTrial([{...x,at:t}],pools,'7AW','b',t+1),null)
  const one=evaluateTrial([x,x],pools,'7AW','b',t+1)
  assert.equal(one.n,1);assert.equal(one.m4.points,10);assert.equal(one.versusOriginal.withoutBest,null)
  const second={...x,id:'m_second'}
  pools.nl.games.push({...game,id:second.id,result:[2,1]})
  const both=evaluateTrial([x,second],pools,'7AW','b',t+1)
  assert.equal(both.n,2);assert.ok(both.versusM4.withoutBest<=both.versusM4.gain/2)
  assert.equal(evaluateTrial([x],pools,'7AW','e',t+1).n,1)
  console.log('Private trial passed · 12 variants, pre-match only, frozen probabilities, paired controls')
 }
 if(mode==='identity')assert.equal(calls,0)
 if(mode==='changed')assert.equal(g.lineup,'changed')
}
try{
 Date.now=()=>now
 await run('early')
 await run('ok','pitch+bzz')
 await run('predicted','bzz+espn')
 await run('provisional')
 await run('official','pitch+bzz')
 await run('noBzz','pitch+espn')
 await run('conflict','pitch+espn')
 await run('bench','bzz+espn')
 // Two full number sets still agree when a third list is unusable.
 await run('disagree','pitch+bzz')
 for(const mode of ['unknown','ambiguous','differentNumber','changedNumber','alone','changed','late','identity'])await run(mode)
 console.log('Consensus passed, all three pairs, double check, 41 to 57, conflicts and archive protection')
}finally{Date.now=real}

const confirmed=structuredClone(p)
for(const s of sides)Object.assign(confirmed[s],{confirmed:true,lineup_type:'standard'})
const clock=()=>t-10000
const vote=(z=b,book={},pitch=confirmed,year=2026,other=null)=>agreeXI(pitch,m,'nl',
 async()=>({e:event,b:z,at:clock()}),async()=>other,clock,{book,year})
const alias=structuredClone(b)
alias.lineups.home.players[0].name='Unrelated Shortname'
const fromShirts=await vote(alias)
assert.equal(fromShirts.proof.shirts,1)
assert.equal(fromShirts.links.length,21)
assert.equal(fromShirts.learn.length,42)
assert.ok(!fromShirts.links.some(v=>v[1]==='A10'))
const book={}
rememberXI(book,(await vote()).learn)
assert.equal((await vote(alias,book)).links.length,22)
assert.equal((await vote(alias,book,confirmed,2027)).links.length,21)
const newId=structuredClone(alias);newId.lineups.home.players[0].id=999
assert.equal((await vote(newId,book)).conflict.reason,'identity')
const esSheet=espnLineup(data,market,m)
assert.equal((await vote(alias,{},p,2026,{...esSheet,at:clock()})).proof.provider,'bzz+espn')
assert.equal((await vote(alias,{},p)).proof,undefined)
for(const change of [a=>a[0].number=null,a=>a[0].number=a[1].number,a=>a[0].id=a[1].id,
 a=>a[0].number=99,a=>a[0].position='G',a=>a.pop(),a=>{a[0].position='G';a[10].position='M'},
 a=>a[0].name=confirmed.home.starters[1].name]){
 const z=structuredClone(alias);change(z.lineups.home.players)
 assert.ok(!(await vote(z)).proof,String(change))
}
const rows=[{h:'X',a:'Y',t:t-10001},{h:'B',a:'X',t:t-20000}]
assert.equal(rows.sort(priorHistory({seasons:[{matches:[m]}]},clock()))[0].h,'B')
console.log('Shirt-only XI passed · two sources, changed numbers, role, ID conflict, season, history isolation')
