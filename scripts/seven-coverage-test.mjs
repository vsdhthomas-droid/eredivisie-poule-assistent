import assert from 'node:assert/strict'
import {espnPrices,consensus,csvQuotes,csvMatch,reserveMarkets} from './seven-markets.mjs'
import {corroborated,keeperCheck} from './seven-keeper-check.mjs'
import {readXI,previewXI,attach,freeze} from './seven-publish.mjs'
import {context,forecasts,marketParams,codes} from '../seven-core.mjs'
import {countLocks,lock} from '../seven-ranking.mjs'
const t=Date.UTC(2026,11,20,13,30),now=t-1200000,hash='b'.repeat(64)
const g={t,h:'Feyenoord',a:'FC Twente',id:'m_new',home:'A',away:'B',status:'not_started',locked:{}}
const hda={moneyline:{home:{close:{odds:'+130'}},draw:{odds:'+220'},away:'+185'},provider:{name:'First'}}
const full={...hda,provider:{name:'Next'},overUnder:2.5,overOdds:-120,underOdds:110}
const espn=espnPrices([hda,full])
assert.ok(marketParams(espn.market))
assert.equal(espn.book,'Next')
assert.equal(espnPrices([hda,{overUnder:2.5,overOdds:-110,underOdds:110}]).market.length,3)
for(const v of [{overUnder:3.5},{underOdds:null},{total:{under:{close:{line:3.5}}}}])
 assert.equal(espnPrices([{...full,...v}]).market.length,3)
const e={id:100,league_id:1,home_team:'Feyenoord',away_team:'Twente',status:'notstarted',event_date:new Date(t).toISOString()}
const body={event_id:100,last_update_at:new Date(now-30000).toISOString(),
 odds:{home_win:2.1,draw:3.5,away_win:3.25,over_25_goals:'1.85',under_25_goals:2.08}}
assert.ok(marketParams(consensus(body,e,now,t).market))
for(const v of [{event_id:1},{last_update_at:new Date(now+5).toISOString()},{last_update_at:new Date(now-5*3600000).toISOString()},
 {odds:{...body.odds,over_25_goals:null}},{odds:{...body.odds,under_25_goals:1}}])
 assert.equal(consensus({...body,...v},e,now,t),null)
assert.equal(consensus(body,e,t,t),null)
const csv='Div,Date,Time,HomeTeam,AwayTeam,AvgH,AvgD,AvgA,Avg>2.5,Avg<2.5\r\nN1,20/12/2026,13:30,Feyenoord,Twente,2,3.7,3.5,1.98,1.91'
const rows=csvQuotes(csv,now-30000,now)
assert.ok(marketParams(csvMatch(rows,'nl',g).market))
assert.equal(csvMatch(rows,'de',g),null)
assert.equal(csvMatch([...rows,...rows],'nl',g),null)
assert.equal(csvMatch(rows,'nl',{...g,t:t+60000}),null)
assert.equal(csvMatch(rows,'nl',{...g,h:g.a,a:g.h}),null)
assert.equal(csvQuotes(csv,now-74*3600000,now).length,0)
const fake=async(url,opt)=>{
 assert.equal(opt.redirect,'error')
 if(url.includes('football-data.co.uk')){
  assert.equal(opt.headers,undefined)
  return {ok:true,headers:{get:()=>new Date(now-30000).toUTCString()},arrayBuffer:async()=>new TextEncoder().encode(csv).buffer}
 }
 assert.ok(url.startsWith('https://sports.bzzoiro.com/api/v2/'))
 return {ok:true,json:async()=>url.includes('leagues/')?[{id:1,name:'Eredivisie'}]:url.includes('events/?')?[e]:body}
}
const reserve=reserveMarkets('test',fake,()=>now)
const offer=await reserve('nl',g,{...espnPrices([hda]),event:'302',teams:['5','8'],at:now})
assert.equal(offer.via,'Bzzoiro')
assert.equal(offer.event,'302')
assert.deepEqual(offer.market,[2.1,3.5,3.25,1.85,2.08])
assert.equal((await reserveMarkets('',fake,()=>now)('nl',g,null)).via,'Football-Data.co.uk')
assert.equal((await reserve('nl',g,espn)),espn)
assert.equal(await reserveMarkets('test',fake,()=>t)('nl',g,null),null)
const xi=['A','B'].map(team=>Array.from({length:11},(_,n)=>team+n))
const players=xi.flatMap((list,i)=>list.map((id,j)=>[id,i?'B':'A',90,.14,.12,0,j?null:.12,1]))
const past=Array.from({length:16},(_,i)=>({id:'m_'+i,t:t-86400000*(i+1),h:'A',a:'B',year:2026,g:[1,0],
 x:[1.4,1.2],ot:[.65,.2],keepers:[.12,.12],players:structuredClone(players)}))
const m=past[0],ev={...e,status:'finished',event_date:new Date(m.t).toISOString(),home_score:1,away_score:0,home_team_id:9,away_team_id:10}
const stats={event_id:100,xg_estimated:false,stats:{home:{total_shots:1,shots_on_target:1},away:{total_shots:1,shots_on_target:1}},
 shotmap:[true,false].map((home,i)=>({home,min:30+i,type:i?'save':'goal',xgot:i?.2:.65,player_id:101+i,pos:{x:1,y:2},xg_estimated:false}))}
const line={event_id:100,lineup_status:'confirmed',beta:false,lineups:{home:{team_id:9,players:Array.from({length:11},(_,i)=>({id:i+1,position:i?'M':'G'}))}}}
const pl=[{event_id:100,team_id:9,player_id:1,goals_prevented:.2,minutes_played:90,position:'G'}]
assert.equal(corroborated(m,0,.2,ev,stats,line,pl).gp,.2)
for(const mutate of [s=>s.shotmap.pop(),s=>s.shotmap[1].is_own_goal=true,s=>s.shotmap[1].xgot=null,
 s=>s.shotmap[1].xgot=.8,s=>s.xg_estimated=true,s=>s.stats.home.total_shots=3]){
 const bad=structuredClone(stats);mutate(bad)
 assert.equal(corroborated(m,0,.2,ev,bad,line,pl),null)
}
for(const v of [{minutes_played:89},{goals_prevented:0},{player_id:8},{team_id:10}])
 assert.equal(corroborated(m,0,.2,ev,stats,line,[{...pl[0],...v}]),null)
const fixture={id:g.id,time_utc:new Date(t).toISOString(),status:'not_started',home_team:{id:'A',name:g.h},away_team:{id:'B',name:g.a}}
const pack={code:'nl',seasons:[{matches:[fixture,{...fixture,id:m.id,status:'finished'}]}]}
const cache={[m.id]:{s:{hash,v:[[1,.65],[1,.2]]},p:{hash,v:structuredClone(players)}}}
cache[m.id].p.v[0][6]=null
await keeperCheck([pack],cache,()=>[m],'test',async url=>({ok:true,json:async()=>url.includes('leagues/')?[{id:1,name:'Eredivisie'}]:
 url.includes('events/?')?[ev]:url.endsWith('player-stats/')?pl:url.endsWith('lineups/')?line:stats}),()=>now)
assert.equal(attach([m],cache,now)[0].keepers[0],.2)
assert.equal(cache[m.id].p.v[0][6],null)
assert.equal(attach([{...m,g:[2,0]}],cache,now)[0].keepers[0],null)
m.keepers[0]=null;m.ot[1]=0
m.zero5=[{player:'A0',minutes:90,rule:'full-match-zero-1',at:now-1,hash},null]
for(const r of past.slice(0,5))r.players[1][3]=null
past[0].players.push(['subA','A',12,.1,.1,0,null,1])
const history=codes.map(c=>context(past,c,['A','B']))
const base=forecasts(history[0],'A','B',xi,2026,{values:[],roles:[]})
const improved=forecasts(history[0],'A','B',xi,2026,{values:[],roles:[]},{history,keeperProof:true})
assert.ok(!base.rates[6]&&!base.rates[7])
assert.ok(improved.rates[6]&&improved.rates[7]&&!improved.estimate)
assert.deepEqual(improved.field.extended,[1,0])
assert.deepEqual(improved.proven,[1,0])
assert.equal(forecasts(history[0],'A','B',xi,2026,{values:[]},{history}).rates[7],undefined)
assert.equal(m.keepers[0],null)
assert.equal(m.players[1][3],null)
const real=Date.now
try{
 let clock=now;Date.now=()=>clock
 const side=i=>({confirmed:false,lineup_type:'predicted',starters:xi[i].map((player_id,j)=>({player_id,position_id:j?30:11}))})
 const data={...fixture,match_id:g.id,home:side(0),away:side(1)}
 const verify=Object.assign(async()=>({reason:'single'}),{consensus:true,preview:true})
 const r=await readXI(fixture,async()=>({data,hash,at:++clock}),verify)
 assert.ok(r.tentative&&!r.sheet)
 r.audit.proof=[{at:now},{at:++clock}]
 previewXI({g,contexts:history},r.audit,2026,r.tentative)
 assert.ok(g.preview['7AW'].provisional)
 assert.equal(countLocks(g),0)
 assert.ok(freeze(g,'8',marketParams(offer.market),clock,hash,now,{prices:{via:offer.via}}))
 assert.equal(countLocks(g),1)
 assert.equal(freeze(g,'8',marketParams(espn.market),clock,hash,now),false)
 assert.equal(lock(g,'8').prices.via,'Bzzoiro')
 clock=t
 previewXI({g,contexts:history},r.audit,2026,r.tentative)
 assert.equal(g.preview['7AW'],undefined)
}finally{Date.now=real}
console.log('Coverage passed · ESPN, Bzzoiro, CSV, shots, proof, player window, previews and locks')
