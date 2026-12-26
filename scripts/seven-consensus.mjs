import {align,digest,field,gk,jersey,matchShirt,positive,timestamp} from './seven-cross.mjs'
const sides=['home','away']
const id=x=>/^\d+$/.test(String(x))&&positive(Number(x))?Number(x):null
const eligible=v=>v?.confirmed===true&&[undefined,null,'','standard'].includes(v.lineup_type)||
 v?.confirmed===false&&v.lineup_type==='predicted'
const provisional=v=>v?.predicted===true||v?.projected===true||v?.confirmed===false||
 /predicted|projected|probable|unconfirmed/i.test(v?.lineupStatus??v?.lineupType??v?.lineup_status??v?.lineup_type??'')
export function espnLineup(data,market,m){
 const event=id(market?.event),h=data?.header,c=h?.competitions?.[0]
 if(!event||id(h?.id)!==event||id(c?.id)!==event||h.competitions.length!==1||
    timestamp(c.date)!==Date.parse(m.time_utc)||c.status?.type?.state!=='pre'||c.competitors?.length!==2||
    !Array.isArray(data.rosters)||data.rosters.length!==2||provisional(data)||provisional(c))return null
 const e={id:event},b={event_id:event,lineup_status:'confirmed',beta:false,status:'upcoming',lineups:{}}
 for(const [i,s] of sides.entries()){
  const team=id(market.teams?.[i]),comp=c.competitors.find(z=>z.homeAway===s)
  const roster=data.rosters.find(v=>id(v.team?.id)===team)
  if(!team||id(comp?.team?.id??comp?.id)!==team||!roster||roster.homeAway&&roster.homeAway!==s||
   !Array.isArray(roster.roster)||provisional(roster)||provisional(comp))return null
  const starters=roster.roster.filter(p=>p.starter===true)
  if(starters.length!==11||starters.some(provisional))return null
  const players=starters.map(p=>{
   const pos=p.position??p.athlete?.position
   const abbr=String(pos?.abbreviation??pos?.name??pos??'').toUpperCase()
   const position=['GK','G','GOALKEEPER'].includes(abbr)?'G':
    /^(?:D|M|F|A|FW|MF|DF|CB|LB|RB|CD|CM|RM|LM|CF|LF|RF|AM|DM|LW|RW|WB|LWB|RWB|ST|DEFENDER|MIDFIELDER|FORWARD|ATTACKER)(?:[- ].*)?$/.test(abbr)?'M':''
   return {id:id(p.athlete?.id??p.id),name:p.athlete?.displayName??p.athlete?.fullName,number:jersey(p)??jersey(p.athlete??{}),position}
  })
  e[s+'_team_id']=team
  b.lineups[s]={team_id:team,players}
 }
 if(e.home_team_id===e.away_team_id)return null
 return {e,b}
}
export function espnSource(request=fetch,clock=Date.now){
 let calls=0,halt=false
 return async(market,m,code)=>{
  const t=Date.parse(m.time_utc),now=clock(),event=id(market?.event)
  if(!event||!code||!/^\w+\.\d+$/.test(code)||!Number.isFinite(t)||m.status!=='not_started'||
    market.date!==t||!positive(market.at)||market.at>now||now>=t||t-now>3600000||halt||calls>=48)return null
  calls++
  try{
   const res=await request('https://site.api.espn.com/apis/site/v2/sports/soccer/'+code+'/summary?event='+event,
    {cache:'no-store',redirect:'error',signal:AbortSignal.timeout(Math.min(t-now,3500))})
   if([401,402,403,429].includes(res.status))halt=true
   if(!res.ok)return null
   const data=await res.json(),at=clock(),source=espnLineup(data,market,m)
   return source&&at<t?{...source,at,hash:digest(data)}:null
  }catch{return null}
 }
}
// A non-Pitch pair can choose a replacement only if it resolves to an existing
// Pitch player ID on that team's match sheet. No shirt-based historical lookup.
function externalPair(p,z,e,trace,byNumber=false){
 const players={}
 for(const s of sides){
  const pool=p[s],line=z.b.lineups?.[s]?.players,other=e.b.lineups?.[s]?.players
  if(!Array.isArray(line)||line.length!==11||!Array.isArray(other)||other.length!==11)return null
  const all=[...(pool?.starters??[]),...(pool?.substitutes??pool?.bench??pool?.subs??[])]
  const starters=[]
  for(const a of line){
   const b=other.find(v=>byNumber?positive(jersey(a))&&jersey(a)===jersey(v):matchShirt(a,v))
   if(!b||gk(a)!==gk(b)||!gk(a)&&(!field(a)||!field(b)))return null
   const hits=all.filter(v=>jersey(v)===jersey(a))
   if(hits.length!==1||!byNumber&&(!matchShirt(hits[0],a)||!matchShirt(hits[0],b)))return null
   const v=hits[0],start=pool.starters?.includes(v)
   if(start?gk(a)!==(v.position_id===11):gk(a)?v.position_id!==0:![1,2,3].includes(v.position_id))return null
   starters.push(start?v:{...v,position_id:gk(a)?11:30,position:['G','D','M','F'][v.position_id]})
  }
  players[s]={starters}
 }
 const bz=align(players,z.e,z.b,trace,byNumber),es=align(players,e.e,e.b,trace,byNumber)
 return bz&&es?{...bz,players,espnLinks:es.links,espnUnmatched:es.unmatched,espnTrusted:es.trusted}:null
}
// Only a previously corroborated provider ID can veto or confirm a historical identity.
// The registry lives in the existing encrypted cache. Never learn from a shirt alone.
export function rememberXI(book,links){
 for(const [key,value] of links)if(!Object.hasOwn(book,key))book[key]=value
}
export async function agreeXI(p,m,code,bzz,espn,clock=Date.now,registry={}){
 const t=Date.parse(m.time_utc),now=clock()
 if(!Number.isFinite(t)||now>=t||t-now>3600000||m.status!=='not_started'||p?.match_id!==m.id||
  m.home_team.id===m.away_team.id||sides.some(s=>!m[s+'_team'].id||p[s+'_team']?.id!==m[s+'_team'].id))return {reason:'identity'}
 const trace={},canVote=sides.every(s=>eligible(p[s])&&p[s].confirmed===true)
 const z=await bzz().catch(()=>null)
 if(clock()>=t)return {reason:'time'}
 const vote=(source,match,a,b)=>{
  const at=clock()
  const votes=[a,b].filter(Boolean)
  if(at>=t||votes.some(v=>!positive(v.at)||v.at>at||v.at<now))return {reason:'time'}
  const events=votes.map(v=>v.e.id)
  const verified=[],learn=[],unresolved=new Set()
  for(const [provider,rows,missing,trusted] of [
   [a?'bzz':'espn',match.links,match.unmatched,match.trusted],['espn',match.espnLinks??[],match.espnUnmatched,match.espnTrusted]
  ]){
   for(const [s,pid,ext,gk] of rows){
    const scope=[code,registry.year,m[s+'_team'].id,provider]
    const pk=digest([...scope,'pitch',pid]),ek=digest([...scope,'external',ext])
    const book=registry.book??{}
    if((book[pk]&&book[pk]!==ek)||(book[ek]&&book[ek]!==pk))return {reason:'mismatch',conflict:{side:s,reason:'identity'}}
    const named=!missing.includes(pid)
    if(trusted.includes(pid))learn.push([pk,ek],[ek,pk])
    if(!named)unresolved.add(pid)
    if(provider==='bzz'&&(named||book[pk]===ek&&book[ek]===pk))verified.push([s,pid,ext,gk])
   }
  }
  const shirts=unresolved.size
  const mapping=digest([code,m.id,t,m.home_team.id,m.away_team.id,source,events,verified,learn,shirts,
   votes.map(v=>[v.league,v.e.home_team_id,v.e.away_team_id]),match.links,match.espnLinks,
   sides.map(s=>(match.players??p)[s].starters.map(v=>[v.player_id,jersey(v)]).sort())])
  return {xi:match.xi,links:a?verified:undefined,players:match.players,learn,
   identities:[match.links,match.espnLinks],
   proof:{provider:source,shirts,confirmed:true,at,events,times:votes.map(v=>v.at),hashes:votes.map(v=>v.hash??digest(v.b)),
    eventHashes:votes.map(v=>digest(v.e)),mapping,matched:22,keepers:2}}
 }
 const bz=canVote&&z?.b&&align(p,z.e,z.b,trace)
 if(bz)return vote('pitch+bzz',bz,z,null)
 const e=await espn().catch(()=>null)
 if(clock()>=t)return {reason:'time'}
 const other={}
 const es=canVote&&e?.b&&align(p,e.e,e.b,other)
 if(es)return vote('pitch+espn',es,null,e)
 const pair=z?.b&&e?.b&&externalPair(p,z,e,{})
 if(pair)return vote('bzz+espn',pair,z,e)
 // Prefer a complete named pair. Only fall back to two sets of 11 unique shirts
 // in the same fixture, on the same side, with the same two goalkeepers.
 const fallback={}
 const byBzz=canVote&&z?.b&&align(p,z.e,z.b,fallback,true)
 if(byBzz)return vote('pitch+bzz',byBzz,z,null)
 const byEspn=canVote&&e?.b&&align(p,e.e,e.b,fallback,true)
 if(byEspn)return vote('pitch+espn',byEspn,null,e)
 const external=z?.b&&e?.b&&externalPair(p,z,e,fallback,true)
 if(external)return vote('bzz+espn',external,z,e)
 if(fallback.reason)Object.assign(trace,fallback)
 return {sources:{pitch:canVote?'confirmed':'unconfirmed',bzz:z?.b?'confirmed':z?.reason||'unavailable',espn:e?.b?'confirmed':'unavailable'},reason:!canVote&&(!z?.b||!e?.b)?'single':z?.b||e?.b?'mismatch':z?.reason||'unavailable',conflict:trace.reason?trace:other.reason?other:undefined}
}
