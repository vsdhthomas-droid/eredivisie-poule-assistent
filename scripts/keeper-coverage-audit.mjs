// Aggregate-only audit of existing history cache. No forecasts, cache changes or new variants.
import {readFile} from 'node:fs/promises'
import {unseal} from './protected-data.mjs'
import {fixtures,history} from './seven-data.mjs'
import {attach} from './seven-publish.mjs'
import {codes,size,windowOf} from '../seven-core.mjs'
const now=Date.now(), cache=JSON.parse(unseal(await readFile('seven-cache.enc'),'seven-v2-history'))
const finite=Number.isFinite
const packs=await fixtures()
const totals={history:0,withPlayers:0,noPlayers:0,missingKeeper:0,missingNoValue:0,missingMinutes:0,missingOneSide:0,missingBothSides:0,missingSides:0,zeroCandidateSides:0,verifiedZeroSides:0,missingAfterModel5:0,missingAfterModel5Sides:0}
const wt={fixtures:0,windows:0,short:0,sufficient:0,blockedKeeper7:0,blockedKeeper5:0,blockedNoPlayers:0,blockedKeeperWithPlayers:0,blockedXgot:0,blockedXg:0,fixturesKeeper7:0,fixturesKeeper5:0,fixturesShort:0,fixturesNoPlayers:0}
const sum=(a,b)=>{for(const k of Object.keys(a))a[k]+=b[k]??0}
for(const pack of packs){
 const all=history(pack,now)
 const ids=new Set(pack.seasons[0].matches.flatMap(m=>[m.home_team.id,m.away_team.id]))
 const needed=new Set()
 for(const id of ids)for(const role of ['h','a'])for(const m of all.filter(m=>m[role]===id).slice(0,15))needed.add(m.id)
 const rows=attach(all.filter(m=>needed.has(m.id)),cache)
 const s=Object.fromEntries(Object.keys(totals).map(k=>[k,0]))
 for(const r of rows){
  s.history++
  if(!Array.isArray(r.players)){s.noPlayers++;continue}
  s.withPlayers++
  const missing=[0,1].filter(i=>!finite(r.keepers?.[i]))
  if(missing.length){s.missingKeeper++;s.missingSides+=missing.length;if(missing.length===1)s.missingOneSide++;else s.missingBothSides++}
  let noValue=false,shortMinutes=false,unresolved=0
  for(const i of missing){
   const ks=r.players.filter(p=>p[1]===[r.h,r.a][i]&&finite(p[6]))
   if(!ks.length)noValue=true;else shortMinutes=true
   if(r.g?.[1-i]===0&&cache[r.id]?.s?.v?.[1-i]?.[1]===0)s.zeroCandidateSides++
   if(r.zero5?.[i]?.minutes===90&&r.g?.[1-i]===0&&r.ot?.[1-i]===0)s.verifiedZeroSides++;else unresolved++
  }
  s.missingNoValue+=+noValue;s.missingMinutes+=+shortMinutes
  s.missingAfterModel5+=+(unresolved>0);s.missingAfterModel5Sides+=unresolved
 }
 const w=Object.fromEntries(Object.keys(wt).map(k=>[k,0]))
 const unique=(items,fn)=>items.some(({r,i})=>fn(r,i))
 for(const m of pack.seasons[0].matches.filter(m=>m.status==='not_started'&&Date.parse(m.time_utc)>now&&Date.parse(m.time_utc)<now+7*86400000)){
  w.fixtures++;const flags=new Set()
  for(const c of codes){
   w.windows++
   const h=windowOf(rows,m.home_team.id,'h',c),a=windowOf(rows,m.away_team.id,'a',c)
   if(Math.min(h.length,a.length)<size(c)){w.short++;flags.add('Short');continue}
   w.sufficient++
   const v=[...h,...a]
   const missingPlayers=unique(v,r=>!Array.isArray(r.players))
   const keeper7=unique(v,(r,i)=>!finite(r.keepers?.[i]))
   const keeper5=unique(v,(r,i)=>!finite(r.keepers?.[i])&&!(r.zero5?.[i]?.minutes===90&&r.g?.[1-i]===0&&r.ot?.[1-i]===0))
   const keeperWithPlayers=unique(v,(r,i)=>Array.isArray(r.players)&&!finite(r.keepers?.[i]))
   for(const [k,b] of Object.entries({Keeper7:keeper7,Keeper5:keeper5,NoPlayers:missingPlayers,KeeperWithPlayers:keeperWithPlayers,Xgot:unique(v,r=>!r.ot?.every(finite)),Xg:unique(v,r=>!r.x?.every(finite))})){
    if(b){w['blocked'+k]++;flags.add(k)}
   }
  }
  for(const k of ['Keeper7','Keeper5','Short','NoPlayers'])if(flags.has(k))w['fixtures'+k]++
 }
 sum(totals,s);sum(wt,w)
 console.log('LEAGUE',pack.code,JSON.stringify(s),'WINDOWS',JSON.stringify(w))
}
console.log('CACHE RECORDS',Object.keys(cache).length,'LEAGUES',packs.length)
console.log('HISTORY TOTAL',JSON.stringify(totals))
console.log('WINDOW TOTAL',JSON.stringify(wt))
console.log('NOTE: missing reasons overlap; no prediction or raw records written. Counts cover active historical windows and fixtures next seven days.')
