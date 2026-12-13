// Read-only audit for one saved input. Do not write decrypted material or run models.
import {readFile} from 'node:fs/promises'
import {gunzipSync} from 'node:zlib'
import {unseal} from './protected-data.mjs'
import {hash,pitch} from './seven-data.mjs'
import {windowOf} from '../seven-core.mjs'
const finite=Number.isFinite
const clean=s=>typeof s==='string'&&/^[\p{L}\p{M} .'\u2019-]{1,55}$/u.test(s)?s:null
const count=v=>v==null||v===''||!finite(+v)?null:+v
const out=x=>console.log('M5 '+JSON.stringify(x))
function requireOK(ok,reason){if(!ok)throw new Error(reason)}
const prefix='m_1IbtoV'
async function main(){
 const fixture=JSON.parse(await readFile('seven.json','utf8')).leagues.nl.games.find(g=>g.id===prefix)
 const reference=fixture.locked['5A10']
 const {base,evidence}=JSON.parse(gunzipSync(unseal(await readFile('proof/nl.enc'),'seven-v2-proof')))
 const item=evidence.find(e=>e.input===reference.input&&e.details.fixture.id===prefix)
 requireOK(item&&item.details.batchHash===hash(base)&&item.input===hash(item.details),'provenance')
 requireOK(base.league==='nl'&&reference.at<fixture.t&&item.locks['5A10'].at===reference.at,'timing')
 const {home,away}=item.details.fixture
 requireOK(home===fixture.home&&away===fixture.away,'teams')
 out({verified:true,at:new Date(reference.at),rows:base.data.length})
 const bad=new Map()
 for(const c of ['A5','A10','A15','AW','T5','T10','T15','TW']){
  const summary=[]
  for(const [id,role,club] of [[home,'h','AZ'],[away,'a','NEC']]){
   const rows=windowOf(base.data,id,role,c)
   let missing=0,incomplete=0
   for(const [j,{r,i}] of rows.entries()){
    if(!['g','x','ot'].every(k=>r[k]?.length===2&&r[k].every(finite)))incomplete++
    if(finite(r.keepers?.[i]))continue
    missing++
    const key=r.id+club
    if(!bad.has(key))bad.set(key,{club,id,r,i,positions:[]})
    bad.get(key).positions.push(c+'#'+(j+1))
   }
   summary.push({club,n:rows.length,missing,other:incomplete})
  }
  out({period:c,summary})
 }
 for(const {club,id,r,i,positions} of bad.values()){
  const source=base.inputs.find(row=>row[0]===r.id)
  const players=r.players?.filter(p=>p[1]===id)??[]
  const reported=players.filter(p=>finite(p[6]))
  const minutes=reported.reduce((n,p)=>n+p[2],0)
  const detail={club,day:new Date(r.t).toISOString().slice(0,10),venue:i?'away':'home',positions,teamRows:players.length,reported:reported.length,minutes,opponentXgotZero:r.ot?.[1-i]===0,playerInput:!!source?.[4]}
  out(detail)
  if(!/^m_[a-zA-Z0-9_-]+$/.test(r.id))continue
  // Only for affected historical matches. Never replace frozen values.
  const path='matches/'+r.id
  const side=i?'away':'home'
  const pull=async endpoint=>{try{return await pitch(path+'/'+endpoint)}catch{return null}}
  const feed=await pull('players')
  const sheet=(await pull('lineups'))?.data
  const starter=sheet?.match_id===r.id&&sheet[side+'_team']?.id===id?sheet[side]?.starters?.find(s=>s.position_id===11):null
  const same=!!feed&&feed.hash===source?.[4]
  out({club,day:detail.day,identicalPlayers:same,rowsNow:Array.isArray(feed?.data)?feed.data.length:null,starterKnown:!!starter})
  if(!Array.isArray(feed?.data))continue
  for(const row of feed.data.filter(row=>row.team_id===id)){
   const stats=new Map()
   for(const group of row.stats??[])for(const v of Object.values(group.stats??{}))if(v.key)stats.set(v.key,v.stat?.value)
   const player=row.player, original=players.find(p=>p[0]===player.id)
   const asStarter=!!starter&&starter.player_id===player.id
   if(!asStarter&&!(count(stats.get('minutes_played'))>0&&['goals_prevented','saves','keeper_saves','xgot_faced','expected_goals_on_target_faced','goals_conceded'].some(k=>stats.has(k))))continue
   const name=clean(player.name)??clean(player.full_name)??clean(player.short_name)??clean(starter?.player_name)
   const raw=k=>stats.has(k)?count(stats.get(k))===null?'null or invalid':count(stats.get(k))===0?'zero':'present':'absent'
   out({club,day:detail.day,name,asStarter,storedMinutes:original?.[2]??null,storedPrevented:finite(original?.[6])?'present':'missing',minutesNow:count(stats.get('minutes_played')),preventedNow:raw('goals_prevented'),facedNow:raw('expected_goals_on_target_faced'),savesNow:raw('saves')})
  }
 }
 out({checked:bad.size})
}
main().catch(e=>{out({failure:['provenance','timing','teams'].includes(e.message)?e.message:'unable to verify'});process.exitCode=1})
