// Repair only the history of teams about to play. Keep original input and evidence.
const day=86400000
const number=v=>typeof v==='number'&&Number.isFinite(v)?v:
 typeof v==='string'&&v.trim()&&Number.isFinite(Number(v))?Number(v):null
const digest=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s)
const valid=(r,m,now)=>Number.isSafeInteger(r.at)&&r.at>m.t&&r.at<=now&&digest(r.hash)
export function playerRows(data,m){
 if(!Array.isArray(data))throw Error('player list')
 const rows=new Map()
 for(const row of data){
  const values=new Map()
  for(const group of row.stats??[])for(const item of Object.values(group.stats??{})){
   if(!item?.key)continue
   const value=number(item.stat?.value)
   if(value==null)continue
   if(item.key==='goals_prevented'&&values.has(item.key)&&values.get(item.key)!==value)throw Error('keeper conflict')
   values.set(item.key,value)
  }
  const get=k=>values.get(k)??null
  if(!(get('minutes_played')>0))continue
  const p=[row.player?.id,row.team_id,get('minutes_played'),get('expected_goals'),
   get('expected_goals_on_target_variant')??get('expected_goals_on_target'),get('goals'),get('goals_prevented'),get('total_shots')]
  if(!p[0]||![m.h,m.a].includes(p[1])||row.match_id!=null&&row.match_id!==m.id)throw Error('player identity')
  const old=rows.get(p[0])
  if(old&&old.some((v,i)=>v!==p[i]))throw Error('duplicate conflict')
  rows.set(p[0],p)
 }
 const players=[...rows.values()]
 if([m.h,m.a].some(id=>players.filter(p=>p[1]===id).length<11))throw Error('player coverage')
 return players
}
export function measuredKeeper(players,id){
 const keep=players?.filter(p=>p[1]===id&&Number.isFinite(p[6]))??[]
 return keep.length&&keep.reduce((n,p)=>n+p[2],0)>=88?keep.reduce((n,p)=>n+p[6],0):null
}
export function verifiedHistory(m,d,now=Date.now()){
 const patch=d?.repair,rows=d?.p?.v
 if(!patch||!rows||!valid(patch,m,now)||patch.at<=d.p.at||patch.original!==d.p.hash||
   patch.match!==m.id||patch.home!==m.h||patch.away!==m.a)return d
 const v=rows.map(p=>{
  const extra=patch.values.find(q=>q[0]===p[0]&&q[1]===p[1]&&q[2]===p[2])
  if(p[6]!=null||!extra||!Number.isFinite(extra[3]))return p
  const copy=p.slice();copy[6]=extra[3];return copy
 })
 return {...d,p:{...d.p,v}}
}
function recover(m,d,reply,now){
 if(!valid(reply,m,now)||!digest(d.p.hash)||!(reply.at>d.p.at))return 0
 const players=playerRows(reply.data,m)
 const base=verifiedHistory(m,d,now).p.v
 if(players.length!==base.length||new Set(base.map(p=>p[0])).size!==base.length)return 0
 const additions=[]
 for(const p of base){
  const q=players.find(v=>v[0]===p[0])
  if(!q||q[1]!==p[1]||q[2]!==p[2]||p[6]!=null&&p[6]!==q[6])return 0
  if(p[6]==null&&Number.isFinite(q[6])&&measuredKeeper(base,p[1])==null){
   const keep=players.filter(v=>v[1]===p[1]&&Number.isFinite(v[6]))
   if(keep.reduce((n,v)=>n+v[2],0)===90)additions.push([p[0],p[1],p[2],q[6]])
  }
 }
 if(!additions.length)return 0
 const prior=verifiedHistory(m,d,now)===d?[]:d.repair.values
 d.repair={at:reply.at,hash:reply.hash,original:d.p.hash,match:m.id,home:m.h,away:m.a,values:[...prior,...additions]}
 return additions.length
}
// Limit retries, reserve the live XI budget and do not postpone a due check.
export async function repairHistory(packs,cache,read,remaining,clock=Date.now){
 const start=clock(),targets=new Map()
 for(const {seasons} of packs){
  const past=seasons.flatMap(s=>s.matches).filter(m=>m.status==='finished'&&Date.parse(m.time_utc)<start)
   .sort((a,b)=>Date.parse(b.time_utc)-Date.parse(a.time_utc))
  for(const fixture of seasons[0].matches){
   const t=Date.parse(fixture.time_utc)
   if(fixture.status!=='not_started'||!(t>start&&t<=start+7*day))continue
   for(const side of ['home_team','away_team']){
    const team=fixture[side].id
    const relevant=past.filter(m=>m.home_team.id===team||m.away_team.id===team)
    const matches=new Set([...relevant.slice(0,15),...relevant.filter(m=>m[side].id===team).slice(0,15)])
    for(const match of matches){
     const m={id:match.id,h:match.home_team.id,a:match.away_team.id,t:Date.parse(match.time_utc)}
     const d=cache[m.id]
     if(!/^m_[\w-]+$/.test(m.id)||!d?.p?.v||!valid(d.p,m,start)||
        measuredKeeper(verifiedHistory(m,d,start).p.v,team)!=null)continue
     const last=Math.max(d.p.at,d.lastKeeperCheck||0)
     if(start-last<(start-m.t<2*day?6:72)*3600000)continue
     if(!targets.has(m.id)||t<targets.get(m.id).t)targets.set(m.id,{m,t,last})
    }
   }
  }
 }
 const stats={due:targets.size,checked:0,restored:0,failed:0}
 for(const {m} of [...targets.values()].sort((a,b)=>a.t-b.t||a.last-b.last||b.m.t-a.m.t)){
  if(remaining()<1||stats.checked>=12||clock()-start>=5000)break
  const d=cache[m.id]
  try{
   stats.checked++
   const reply=await read('matches/'+m.id+'/players')
   d.lastKeeperCheck=clock()
   stats.restored+=recover(m,d,reply,clock())
  }catch(error){
   if(error.message==='budget')break
   stats.failed++
   if(stats.failed>=3)break
  }
 }
 return stats
}
