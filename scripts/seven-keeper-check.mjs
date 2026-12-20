import {country,leagueNames,norm,list,positive,digest,gk,date} from './seven-cross.mjs'
import {eventFor} from './seven-field.mjs'
import {measuredKeeper,verifiedHistory} from './seven-history.mjs'
import {zeroEvidence} from './seven-keeper.mjs'
const sides=['home','away']
const value=n=>n?.estimated===true?null:n?.actual??n
// Use a second measurement for the team only. Never assign a cross-provider ID
// to the current keeper, infer a missing zero, or count own goals as saves.
export function corroborated(m,side,against,e,stats,line,pl){
 if(!positive(e?.id)||e.status!=='finished'||e.home_score!==m.g[0]||e.away_score!==m.g[1]||
   stats?.event_id!==e.id||stats.xg_estimated!==false||line?.event_id!==e.id||
   line.lineup_status!=='confirmed'||line.beta!==false||!pl||pl.next||pl.estimated||
   pl.event_id!=null&&pl.event_id!==e.id||!Number.isFinite(against)||against<0)return null
 const a=stats.shotmap
 if(!Array.isArray(a)||!a.length||a.some(s=>s.xg_estimated!==false||s.is_own_goal||
  !['goal','save','miss','block','post'].includes(s.type)||typeof s.home!=='boolean'||!positive(s.player_id)||
  !Number.isFinite(s.min)||!Number.isFinite(s.pos?.x)||!Number.isFinite(s.pos?.y))||
  new Set(a.map(s=>digest([s.home,s.player_id,s.min,s.pos.x,s.pos.y,s.type]))).size!==a.length)return null
 let faced
 for(const [i,s] of sides.entries()){
  const shots=a.filter(v=>v.home===(i===0)),on=shots.filter(v=>['goal','save'].includes(v.type))
  if(value(stats.stats?.[s]?.total_shots)!==shots.length||value(stats.stats?.[s]?.shots_on_target)!==on.length||
     shots.filter(v=>v.type==='goal').length!==m.g[i])return null
  if(i!==side)faced=on
 }
 if(!faced.length||faced.some(v=>!Number.isFinite(v.xgot)||v.xgot<0||v.xgot>1))return null
 const xgot=faced.reduce((s,v)=>s+v.xgot,0)
 if(Math.abs(xgot-against)>.011)return null
 const team=e[sides[side]+'_team_id'],xi=line.lineups?.[sides[side]]
 if(!positive(team)||xi?.team_id!==team||xi.players?.length!==11||xi.players.filter(gk).length!==1)return null
 const id=xi.players.find(gk).player_id??xi.players.find(gk).id
 const rows=[pl,pl.results,pl.players,pl.player_stats,pl.stats].find(Array.isArray)
 if(!positive(id)||!rows||pl.count>rows.length||rows.some(p=>p.event_id!==e.id)||
  rows.filter(v=>v.player_id===id).length!==1)return null
 const p=rows.find(v=>v.player_id===id)
 if(p.team_id!==team||p.minutes_played!==90||p.estimated||p.is_estimated||
  rows.some(v=>v.team_id===team&&v.player_id!==id&&gk(v)&&v.minutes_played>0))return null
 const gp=p.goals_prevented
 if(!Number.isFinite(gp)||gp===0||Math.abs(gp-(xgot-m.g[1-side]))>.011||
  Math.abs(gp-(against-m.g[1-side]))>.011)return null
 return {gp,xgot,id,event:e.id,hash:digest([e,stats,line,pl])}
}
export const signature=(m,d)=>digest([m.id,m.t,m.h,m.a,m.g,d?.p?.hash,d?.s?.hash])
export async function keeperCheck(packs,cache,history,key,read=fetch,clock=Date.now){
 const start=clock(),end=start+5500,requests=new Map(),targets=new Map()
 if(!key)return
 let halted=false
 const get=async path=>{
  if(requests.has(path))return requests.get(path)
  if(halted||clock()>=end||requests.size>=15)return
  requests.set(path,null)
  const res=await read('https://sports.bzzoiro.com/api/v2/'+path,{redirect:'error',cache:'no-store',
   signal:AbortSignal.timeout(Math.max(1,Math.min(1800,end-clock()))),headers:{Authorization:'Token '+key}})
  if([401,402,403,429].includes(res.status))halted=true
  if(!res.ok)return
  const body=await res.json()
  requests.set(path,body)
  return body
 }
 for(const pack of packs){
  const past=history(pack,start)
  for(const f of pack.seasons[0].matches){
   const t=Date.parse(f.time_utc)
   if(f.status!=='not_started'||!(t>start&&t-start<86400000))continue
   for(const [i,id] of [f.home_team.id,f.away_team.id].entries()){
    const rows=past.filter(m=>m.h===id||m.a===id)
    for(const m of new Set([...rows.slice(0,15),...rows.filter(r=>(i?r.a:r.h)===id).slice(0,15)])){
     const d=verifiedHistory(m,cache[m.id]),side=Number(m.a===id)
     if(!d?.p?.v||!Number.isFinite(d.s?.v?.[1-side]?.[1])||zeroEvidence(m,d,side)||
      measuredKeeper(d.p.v,id)!=null||d.p.v.some(p=>p[1]===id&&p[6]!=null)||start-d.keeperTried<86400000)continue
     if(!targets.has(m.id))targets.set(m.id,{m,pack,t,sides:new Set()})
     const target=targets.get(m.id);target.sides.add(side);target.t=Math.min(target.t,t)
    }
   }
  }
 }
 let count=0
 for(const {m,pack,t,sides:need} of [...targets.values()].sort((a,b)=>a.t-b.t)){
  if(halted||clock()>=end||requests.size>=15)break
  const d=cache[m.id],code=pack.code
  try{
   const leagues=list(await get('leagues/?'+new URLSearchParams({country:country[code],is_women:'false',limit:200})))
   const matches=leagues.filter(l=>positive(l.id)&&l.is_women!==true&&leagueNames[code].some(k=>norm(k)===norm(l.name)))
   if(matches.length!==1)continue
   const league=matches[0].id
   const events=list(await get('events/?'+new URLSearchParams({league_id:league,date_from:date(m),date_to:date(m),status:'finished',limit:200})))
   const e=eventFor(events,m,pack.seasons.flatMap(s=>s.matches).find(x=>x.id===m.id),league)
   if(!e)continue
   const [stats,line,pl]=await Promise.all(['stats','lineups','player-stats'].map(k=>get('events/'+e.id+'/'+k+'/')))
   const at=clock()
   if(!stats||!line||!pl||at>=end||at>=t)continue
   d.keeperTried=at
   for(const i of need){
    const proof=corroborated(m,i,d.s.v[1-i][1],e,stats,line,pl)
    if(!proof)continue
    d.teamProof??={}
    d.teamProof[i]={...proof,at,signature:signature(m,d)}
    count++
   }
  }catch{continue}
 }
 console.log('Secondary keeper history',targets.size,'matches checked or queued,',count,'verified sides')
}
