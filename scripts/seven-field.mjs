// Private pre-match evidence. Never persist secondary data in the shared history.
import {club,name,norm,leagueNames,country,list,samePlayer,positive,timestamp,date,field,digest} from './seven-cross.mjs'
import {noShot,size} from '../seven-core.mjs'
const sides=['home','away']
const roles={verdediging:['d','df','defender'],middenveld:['m','mf','midfielder'],aanval:['a','f','fw','forward','attacker']}
const role=p=>Object.keys(roles).find(k=>roles[k].includes(norm(p.position??p.position_name)))
export function playersOf(data){
 return sides.flatMap(side=>{
  const players=data[side].starters,keeper=players.find(p=>p.position_id===11)
  const out=players.filter(p=>p!==keeper)
  // PitchAPI uses a slot for starters. Find the depth axis from the keeper.
  const axes=['pitch_x','pitch_y'].filter(k=>players.every(p=>Number.isFinite(p[k])&&p[k]>=0&&p[k]<=1)&&
   (out.every(p=>p[k]>keeper[k]+.04)||out.every(p=>p[k]<keeper[k]-.04)))
  const depth=p=>Math.abs(p[axes[0]]-keeper[axes[0]])
  const lines=axes.length===1?[...new Set(out.map(depth))].sort((a,b)=>a-b):[]
  return out.map(p=>{
   const line=lines.indexOf(depth(p))
   const group=lines.length>=3&&lines.length<=6?
    (line===0?'verdediging':line===lines.length-1?'aanval':'middenveld'):null
   return {id:p.player_id,name:p.name??p.player_name,shirt_number:p.shirt_number??p.jersey_number,role:role(p)??group}
  })
 })
}
const num=x=>typeof x==='number'&&Number.isFinite(x)?x:typeof x==='string'&&/^\d+(\.\d+)?$/.test(x)?Number(x):null
const measured=x=>x&&['estimated','xg_estimated','is_estimated'].every(k=>x[k]==null||x[k]===false)
function targetGames({g,contexts},sheet,now){
 const games=new Map()
 for(const ctx of contexts)for(const [i,team] of [g.home,g.away].entries()){
  const items=ctx.sets.get(ctx.lookup(team,i))||[]
  if(items.length<size(ctx.c)||items.some(({r})=>!r.players||!r.x?.every(Number.isFinite)||!(r.t<now)))continue
  for(const id of sheet.xi[i].slice(1)){
   const appearances=items.map(({r})=>({r,p:r.players.find(p=>p[0]===id&&p[1]===team&&p[2]>0&&p[6]==null)})).filter(a=>a.p)
   if(appearances.some(({p})=>Number.isFinite(p[3])||noShot(p)))continue
   for(const {r,p} of appearances){
    if(!games.has(r.id))games.set(r.id,{r,wanted:new Map()})
    games.get(r.id).wanted.set(id,p)
   }
  }
 }
 return [...games.values()].sort((a,b)=>b.r.t-a.r.t)
}
export function eventFor(events,r,m,league){
 if(!m||m.home_team.id!==r.h||m.away_team.id!==r.a||!club(m.home_team.name)||!club(m.away_team.name))return
 const hits=events.filter(e=>positive(e?.id)&&e.status==='finished'&&(e.league_id??e.league?.id)===league&&
  timestamp(e.event_date)===r.t&&e.home_score===r.g[0]&&e.away_score===r.g[1]&&
  sides.every(k=>positive(e[k+'_team_id'])&&club(name(e[k+'_team'])??e[k+'_team_name'])===club(m[k+'_team'].name))&&
  e.home_team_id!==e.away_team_id)
 if(hits.length===1&&events.filter(v=>v.id===hits[0].id).length===1)return hits[0]
}
function link(p,sheet,rows,event,side,line){
 const meta=sheet.startersMeta.find(v=>v.id===p[0])
 const id=sheet.links?.find(v=>v[1]===p[0]&&!v[3])?.[2]
 if(!meta||(!id&&sheet.startersMeta.some(v=>v.id!==p[0]&&samePlayer(meta,v))))return
 const team=event[side+'_team_id']
 const roster=line?.event_id===event.id&&line.lineup_status==='confirmed'&&line.beta===false&&line.lineups?.[side]
 const candidates=roster?.team_id===team?[...roster.players,...(roster.substitutes??[])].filter(v=>samePlayer(meta,v)):[]
 const byName=rows.filter(v=>v.team_id===team&&samePlayer(meta,v))
 const linked=id??(byName.length===1?byName[0].player_id:candidates.length===1&&field(candidates[0])?candidates[0].player_id??candidates[0].id:null)
 if(!positive(linked)||byName.some(v=>v.player_id!==linked)||candidates.some(v=>(v.player_id??v.id)!==linked))return
 const found=rows.filter(v=>v.player_id===linked)
 const v=found[0]
 if(found.length!==1||!measured(v)||v.position!=null&&['g','gk','goalkeeper','keeper'].includes(norm(v.position))||v.team_id!==team||num(v.minutes_played)!==p[2]||v.event_id!==event.id)return
 return v
}
function shotsFromMap(stats,e,side,player){
 const a=stats?.shotmap
 if(stats?.event_id!==e.id||!Array.isArray(a)||!a.length||!a.every(x=>positive(x.player_id)&&typeof x.home==='boolean'&&
  !x.is_own_goal&&!/own|autogoal/i.test(x.type)&&x.min!=null&&x.pos?.x!=null&&x.pos?.y!=null))return null
 if(new Set(a.map(x=>JSON.stringify([x.home,x.player_id,x.min,x.pos.x,x.pos.y]))).size!==a.length)return null
 for(const s of sides){
  const n=stats.stats?.[s]?.total_shots
  if(n?.estimated===true||num(n?.actual??n)!==a.filter(x=>x.home===(s==='home')).length)return null
 }
 const shots=a.filter(x=>x.player_id===player)
 return shots.every(x=>x.home===(side==='home'))?shots.length:null
}
export function fieldSource(key,request=fetch,clock=Date.now){
 let calls=0,halt=false
 const catalogue=new Map(),historyReads=new Map()
 return async(entry,sheet)=>{
  const {g,league:code,pack}=entry
  const recovery=sheet.recovery={roles:sheet.startersMeta.map(({id,role})=>({id,role})),values:[],proof:[],at:clock()}
  const end=Math.min(g.t-3500,clock()+12000)
  const get=async path=>{
   // Only historical endpoints. Keep each sheet's original source time and proof.
   const scope=JSON.stringify([code,g.t,path])
   if(clock()>=end)return
   if(!historyReads.has(scope)){
    if(!key||halt||calls>=48)return
    const fetchHistory=async()=>{
     const left=end-clock()
     if(left<=0)return
     calls++
     const res=await request('https://sports.bzzoiro.com/api/v2/'+path,{redirect:'error',cache:'no-store',
      headers:{Authorization:'Token '+key,Accept:'application/json'},signal:AbortSignal.timeout(Math.min(2500,left))})
     if([401,402,403,429].includes(res.status))halt=true
     if(!res.ok)return
     return {body:await res.json(),at:clock()}
    }
    historyReads.set(scope,fetchHistory().catch(()=>undefined))
   }
   const answer=await historyReads.get(scope)
   if(!answer){historyReads.delete(scope);recovery.incomplete=true;return}
   const {body,at}=answer
   if(at>=end||clock()>=end)return
   recovery.at=Math.max(recovery.at,at)
   recovery.proof.push({path,at,hash:digest(body)})
   return body
  }
  try{
   if(!key||!country[code]||g.status!=='not_started'||clock()>=end||g.t-clock()>1800000)return
   const games=targetGames(entry,sheet,clock())
   if(!games.length)return
   if(!catalogue.has(code)){
    const leagues=list(await get('leagues/?'+new URLSearchParams({country:country[code],is_women:'false',limit:200})))
    const hits=leagues.filter(v=>positive(v?.id)&&v.is_women!==true&&leagueNames[code].some(n=>norm(n)===norm(v.name)))
    if(hits.length!==1)return
    catalogue.set(code,hits[0].id)
   }
   const league=catalogue.get(code),fixtures=pack.seasons.flatMap(s=>s.matches)
   recovery.league=league
   const processGame=async({r,wanted})=>{
    const d=date(r)
    const events=list(await get('events/?'+new URLSearchParams({league_id:league,date_from:d,date_to:d,status:'finished',limit:200})))
    const e=eventFor(events,r,fixtures.find(m=>m.id===r.id),league)
    if(!e)return
    const read=k=>get('events/'+e.id+'/'+k+'/')
    const pl=await read('player-stats')
    if(!measured(pl)||pl.next||pl.event_id!=null&&pl.event_id!==e.id)return
    const rows=[pl,pl.results,pl.players,pl.player_stats,pl.stats].find(Array.isArray)
    if(!rows?.length||pl.count>rows.length||rows.some(v=>v?.event_id!==e.id))return
    let line,stats
    const values=[]
    for(const p of wanted.values()){
     const side=p[1]===r.h?'home':'away'
     let v=link(p,sheet,rows,e,side,line)
     if(!v&&line===undefined){
      line=await read('lineups')??null
      v=link(p,sheet,rows,e,side,line)
     }
     if(!v)continue
     let x=num(v.expected_goals),shots=num(v.total_shots??v.shots)
     if((x==null||x===0)&&shots==null){
      if(stats===undefined)stats=await read('stats')??null
      shots=shotsFromMap(stats,e,side,v.player_id)
     }
     if(shots==null&&(v.total_shots??v.shots)!=null)continue
     if(shots!=null&&(!Number.isSafeInteger(shots)||shots<0||p[7]!=null&&p[7]!==shots))continue
     if(x==null&&v.expected_goals!=null)continue
     if(x==null||x===0){
      if(shots!==0||[p[4],p[5],v.goals,v.expected_goals_on_target].some(n=>n!=null&&num(n)!==0))continue
      x=0
     }else if(x<0||shots===0||x>(shots??p[7]??Infinity))continue
     values.push({match:r.id,team:p[1],id:p[0],minutes:p[2],event:e.id,player:v.player_id,x,shots})
    }
    if(new Set(values.map(v=>v.player)).size===values.length)recovery.values.push(...values)
   }
   // Bound concurrency and abandon slow secondary requests before the final status check.
   const worker=async()=>{while(games.length&&clock()<end&&calls<48&&!halt){
    try{await processGame(games.shift())}catch{recovery.incomplete=true}
   }}
   await Promise.all([worker(),worker()])
   recovery.incomplete=!!(recovery.incomplete||games.length||halt||calls>=48)
  }catch{recovery.incomplete=true}
 }
}
