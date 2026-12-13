import assert from 'node:assert/strict'
import {codes,context,forecasts,keys,choose,windowOf,marketParams} from '../seven-core.mjs'
import {freeze,starters,reconcile,joinOdds,readXI} from './seven-publish.mjs'
import {lineupPoints} from '../lineup-model.mjs'
const ids=['Alpha','Bravo'],now=Date.now(),xi=ids.map(t=>Array.from({length:11},(_,i)=>t+i))
const players=xi.flatMap((list,t)=>list.map((id,i)=>[id,ids[t],90,.14,.12,0,i?null:.12,1]))
const rows=Array.from({length:34},(_,i)=>({id:i,h:ids[i%2],a:ids[1-i%2],t:now-86400000*(i+1),year:i<7?2026:2025,g:[2,1],x:[1.65,1.31],ot:[1.45,1.6],keepers:[.12,.12],players}))
const approx=(a,b)=>assert.ok(Math.abs(a-b)<1e-5)
assert.equal(new Set(keys).size,57)
for(const c of codes){
 const ctx=context(rows,c,ids)
 assert.equal(Object.keys(forecasts(ctx,...ids,xi,2026).rates).length,7)
 assert.deepEqual(Object.keys(forecasts(ctx,...ids,null,2026).rates),['1','2','3','4','5'])
 assert.deepEqual(forecasts(context(rows.slice(0,4),c,ids),...ids,xi,2026).rates,{})
}
const sample=windowOf(rows.reverse(),'Alpha','h','TW')
assert.ok(sample.every(x=>x.r.h==='Alpha'))
assert.deepEqual([sample[0].r.id,sample.at(-1).r.id],[0,28])
assert.deepEqual([sample[0].w,sample[5].w,sample[10].w],[.1,.06,.04])
assert.deepEqual(forecasts(context(rows,'TW',ids),...ids,xi,2026).prev,[11,11])
assert.equal(marketParams([2,4,4]),null)
const q=choose(marketParams([2,4,4,2,2]))
q.probs.forEach((v,i)=>approx(v,[.5,.25,.25][i]))
approx(q.cells.filter(([a,b])=>a+b>=3).reduce((s,c)=>s+c[2],0),.5)
for(const out of [q,choose([1.5,1.1]),choose([6.7,5.1])]){
 approx(out.cells.reduce((s,c)=>s+c[2],0),1)
 assert.ok(out.best[2]>=out.exact[2])
 for(const [a,b,e] of [out.best,out.exact])approx(e,out.cells.reduce((s,[x,y,p])=>s+p*lineupPoints(5,a,b,x,y),0))
}
const game={locked:{},id:1,t:now+3600000,home:'A',away:'B'}
const attempt=(key,at,source=now-1000)=>freeze(game,key,[1.6,1.2],at,'test',source)
assert.ok(attempt('2A5',now))
assert.ok(!attempt('2A5',now+1)&&!attempt('3A5',game.t)&&!attempt('4T5',now,now+1))
const m={id:1,time_utc:new Date(game.t).toISOString(),home_team:{id:'A',name:'Alpha'},away_team:{id:'B',name:'Bravo'}}
assert.ok(reconcile([game],[{...m,status:'postponed'}],now)[0].void)
assert.equal(reconcile([game],[],now)[0].status,'missing')
const entry={date:game.t,names:[['Alpha'],['Bravo']]}
assert.equal(joinOdds(m,[entry]),entry)
assert.equal(joinOdds(m,[entry,entry]),null)
const side=i=>({confirmed:true,starters:xi[i].map((player_id,j)=>({player_id,position_id:j?30:11}))})
const sheet={...m,match_id:1,home:side(0),away:side(1)}
assert.ok(starters(sheet,m))
sheet.home.confirmed=false
assert.equal(starters(sheet,m),null)
console.log('Model checks passed · 57 variants, periods, market, XI, scoring, time guards')
const testXI=async (...items)=>{
 let n=0
 const {audit,sheet:confirmed}=await readXI(m,async()=>{
  const data=items[n++]
  if(!data)throw Error('status 429')
  return {data,at:Date.now(),hash:'test'+n}
 })
 assert.equal(!!confirmed,audit.status==='ok')
 assert.equal(n,items.length)
 return audit.status
}
assert.equal(await testXI(sheet),'unconfirmed')
sheet.home.confirmed=true
assert.equal(await testXI(sheet,sheet),'ok')
sheet.home.lineup_type=sheet.away.lineup_type='standard'
assert.equal(await testXI(sheet,sheet),'ok')
assert.equal(await testXI({...sheet,away:{...sheet.away,confirmed:false}}),'unconfirmed')
for(const t of ['lastStarting11','other','STANDARD'])assert.equal(await testXI({...sheet,away:{...sheet.away,lineup_type:t}}),'type_conflict')
assert.equal(await testXI({...sheet,match_id:2}),'identity')
assert.equal(await testXI({...sheet,home:{...sheet.home,lineup_type:'predicted'}}),'type_conflict')
assert.equal(await testXI({...sheet,away:{...sheet.away,starters:[]}}),'incomplete')
assert.equal(await testXI(sheet,null),'http_429')
const swapped=structuredClone(sheet)
swapped.away.starters[1].player_id='changed'
assert.equal(await testXI(sheet,swapped),'changed')
swapped.away.starters[1].player_id=sheet.home.starters[0].player_id
assert.equal(await testXI(swapped),'duplicates')
swapped.away.starters[1].position_id=11
assert.equal(await testXI(swapped),'keeper')
console.log('XI checks passed')

import {attach} from './seven-publish.mjs'
import {collectKeeperProof,zeroEvidence,rule5} from './seven-keeper.mjs'
{
 const past={id:'m_old',h:ids[0],a:ids[1],t:now-15*86400000,g:[2,0],year:2025}
 const raw={p:{v:structuredClone(players)},s:{v:[[1.2,1.3],[.4,0]]}}
 raw.p.v[0][6]=null
 const historical=i=>({...side(i),lineup_type:'standard',substitutes:[{player_id:'backup'+i,position_id:0}]})
 const data={match_id:past.id,home_team:{id:past.h},away_team:{id:past.a},home:historical(0),away:historical(1)}
 const cache={m_old:raw}
 const proof=async (d=raw,body=data,match=past)=>{
  const copy=structuredClone(d)
  delete copy.xi5
  const mock={m_old:copy}
  let count=0
  const read=async path=>{
   count++
   assert.equal(path,'matches/m_old/lineups')
   return {data:body,at:now,hash:'f'.repeat(64)}
  }
  await collectKeeperProof([match],mock,read)
  if(copy.xi5){
   await collectKeeperProof([match],mock,read)
   assert.equal(count,1)
  }
  return copy
 }
 cache.m_old=await proof()
 const [withProof]=attach([past],cache)
 assert.equal(withProof.keepers[0],null)
 assert.equal(withProof.zero5[0].player,xi[0][0])
 assert.equal(withProof.zero5[0].rule,rule5)
 assert.equal(withProof.zero5[1],null)
 for(const change of [
  d=>d.p.v[0][2]=89,d=>d.p.v[0][0]='unknown',d=>d.s.v[1][1]=null,
  d=>d.s.v[1][1]=.01,d=>d.p.v.push(['backup0',ids[0],1]),
  d=>d.p.v[0][6]=0,d=>d.p.v[0][6]=-.17,d=>d.xi5.teams.reverse()
 ]){
  const copy=structuredClone(cache.m_old)
  change(copy)
  assert.equal(zeroEvidence(past,copy,0),null)
 }
 for(const change of [
  v=>v.home.confirmed=false,v=>v.home.starters[0].subbed_out=true,
  v=>v.home.substitutes[0].subbed_in=true,v=>v.home.starters.pop(),
  v=>v.match_id='m_other',v=>v.away_team.id='wrong',v=>delete v.home.substitutes
 ]){
  const altered=structuredClone(data)
  change(altered)
  assert.equal(zeroEvidence(past,await proof(raw,altered),0),null)
 }
 assert.equal(zeroEvidence({...past,g:[2,1]},cache.m_old,0),null)
 const away={...past,g:[0,1]},rev=structuredClone(raw)
 rev.s.v.reverse()
 rev.p.v[0][6]=.12
 rev.p.v[11][6]=null
 assert.equal(zeroEvidence(away,await proof(rev,data,away),1).player,xi[1][0])
 for(const c of codes){
  const calc=row=>forecasts(context(rows.map(r=>r.id===14?row:r),c,ids),...ids,xi,2026)
  const before=calc({...withProof,zero5:undefined})
  const after=calc(withProof)
  const measured=calc({...withProof,zero5:undefined,keepers:[0,.12]})
  const affected=['A15','AW','T10','T15','TW'].includes(c)
  assert.equal(!!before.rates[5],!affected)
  assert.ok(after.rates[5])
  assert.deepEqual(after.rates[5],measured.rates[5])
  assert.deepEqual(after.derived,[Number(affected),0])
  for(const n of [1,2,3,4,6])assert.deepEqual(before.rates[n],after.rates[n])
  assert.equal(!!before.rates[7],!affected)
  assert.ok(after.rates[7])
  assert.deepEqual(after.rates[7],measured.rates[7])
  const invalid=calc({...withProof,ot:[1.3,.01]})
  if(affected)assert.equal(invalid.rates[7],undefined)
 }
 console.log('Keeper checks passed · direct evidence, substitutions, strict coverage, all periods, model 7 verified zero parity; other models unchanged')
}
