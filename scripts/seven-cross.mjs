// Existing P-08 team aliases and strict event lookup. Only free football endpoints.
import {createHash} from 'node:crypto'
export {club,name,norm,leagueNames,country,list,samePlayer,positive,timestamp,date,field,digest}
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
const norm=x=>String(x??'').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().replace(/[^a-z0-9]/g,'')
const name=x=>typeof x==='string'?x:x?.name
const aliases=[['AZ Alkmaar','AZ'],['NEC Nijmegen','NEC'],['Deportivo A Coruña','Deportivo La Coruña','Deportivo de La Coruña','RC Deportivo'],['PSV Eindhoven','PSV'],['FC Twente','Twente'],['Cambuur','SC Cambuur'],['Werder Bremen','SV Werder Bremen'],['Bayer Leverkusen','Bayer 04 Leverkusen'],['Willem II','Willem 2','Willem II Tilburg'],['Telstar','SC Telstar'],['Sevilla','Sevilla FC'],['Racing Santander','Racing de Santander','Real Racing Club'],['Barcelona','FC Barcelona'],['Real Sociedad','Real Sociedad de Fútbol'],['Bayern München','Bayern Munich','FC Bayern München'],['Athletic Bilbao','Athletic Club'],['Inter','Inter Milan','Internazionale'],['Milan','AC Milan'],['Celta Vigo','Celta de Vigo'],['Atlético Madrid','Atletico de Madrid'],['Paris Saint-Germain','PSG']].map(g=>g.map(norm))
const club=x=>aliases.find(g=>g.includes(norm(x)))?.[0]??norm(x)
const leagueNames={nl:['Eredivisie'],de:['Bundesliga'],en:['Premier League'],ch:['Championship','EFL Championship'],es:['La Liga','LaLiga'],it:['Serie A'],fr:['Ligue 1']}
const timestamp=x=>typeof x==='string'&&/(Z|[+-]\d\d:\d\d)$/.test(x)?Date.parse(x):NaN
export function matchEvent(g,league,items,verifiedLeagueId){
 if(!Number.isSafeInteger(verifiedLeagueId)||!leagueNames[league]||!club(g.h)||!club(g.a)||club(g.h)===club(g.a))return null
 const hits=items.filter(e=>Number.isSafeInteger(e?.id)&&e.id>0&&timestamp(e.event_date)===g.t&&
 ['upcoming','notstarted','not_started'].includes(e.status)&&
 (e.league_id??e.league?.id)===verifiedLeagueId&&
 club(name(e.home_team)??e.home_team_name)===club(g.h)&&club(name(e.away_team)??e.away_team_name)===club(g.a))
 return hits.length===1?hits[0]:null
}
const country={nl:'Netherlands',de:'Germany',en:'England',ch:'England',es:'Spain',it:'Italy',fr:'France'}
function list(v){
 if(Array.isArray(v))return v
 if(!Array.isArray(v?.results)||v.next||v.count>v.results.length)return []
 return v.results
}
const date=g=>new Date(g.t).toISOString().slice(0,10)
const sides=['home','away']
const positive=n=>Number.isSafeInteger(n)&&n>0
const clean=s=>typeof s==='string'?s.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase()
 .replace(/['’]/g,'').replace(/[^\p{L}]+/gu,' ').trim():''
const jersey=p=>{
 const v=p.shirt_number??p.jersey_number??p.number??p.shirtNumber??p.jersey
 if(v==null||v==='')return null
 return /^[1-9]\d{0,2}$/.test(String(v))?Number(v):NaN
}
function samePlayer(a,b){
 const x=clean(a.name??a.player_name),y=clean(b.name??b.player_name??b.full_name)
 const n=jersey(a),m=jersey(b)
 if(!x||!y||Number.isNaN(n)||Number.isNaN(m)||n&&m&&n!==m)return false
 if(x===y&&x.includes(' ')&&x.split(' ')[0].length>1)return true
 if(!n||n!==m)return false
 if(x===y)return true
 // Allow "J. de Jong" vs "Jan de Jong" only with matching jersey + full surname.
 const [i,...rest]=x.split(' '),[j,...tail]=y.split(' ')
 return rest.length>0&&rest.join(' ')===tail.join(' ')&&i[0]===j[0]&&(i.length===1||j.length===1)
}
const gk=p=>['g','gk','goalkeeper','keeper'].includes(norm(p.position))
const field=p=>['d','m','f','a','df','mf','fw','defender','midfielder','forward','attacker'].includes(norm(p.position))
const distinct=items=>new Set(items).size===items.length
export function align(p,e,b){
 if(!e||!positive(e.id)||b?.event_id!==e.id||b.lineup_status!=='confirmed'||b.beta!==false||
  (b.status!=null&&b.status!=='upcoming')||e.home_team_id===e.away_team_id)return null
 const links=[],xi=[]
 for(const s of sides){
  const team=b.lineups?.[s],a=p[s]?.starters,z=team?.players
  if(!positive(team?.team_id)||team.team_id!==e[s+'_team_id']||
   !Array.isArray(a)||!Array.isArray(z)||a.length!==11||z.length!==11||
   a.some(v=>typeof v?.player_id!=='string'||!v.player_id.trim()||!positive(v.position_id))||z.some(v=>!positive(v?.id??v?.player_id))||
   a.filter(x=>x.position_id===11).length!==1||z.filter(gk).length!==1)return null
  for(const rows of [a,z]){
   const names=rows.map(v=>clean(v.name??v.player_name??v.full_name))
   if(names.some(n=>!n)||!distinct(names)||!distinct(rows.map(jersey).filter(n=>n!=null)))return null
  }
  for(const player of a){
   const hits=z.filter(v=>samePlayer(player,v))
   if(hits.length!==1)return null
   const other=hits[0],keeper=player.position_id===11
   if(keeper?!gk(other):!field(other))return null
   links.push([s,player.player_id,other.id??other.player_id,keeper])
  }
  xi.push([a.find(v=>v.position_id===11).player_id,...a.filter(v=>v.position_id!==11).map(v=>v.player_id).sort()])
 }
 if(!distinct(xi.flat())||!distinct(links.map(v=>v[2])))return null
 links.sort((a,b)=>String(a[1]).localeCompare(String(b[1])))
 return {xi,links}
}
export function crossSource(key,request=fetch,clock=Date.now){
 let calls=0,halt=false
 const catalogue=new Map()
 async function get(route,end){
  const left=end-clock()
  if(!key||halt||calls>=48||left<=0)return null
  calls++
  try{
   const r=await request('https://sports.bzzoiro.com/api/v2/'+route,{redirect:'error',cache:'no-store',
    headers:{Authorization:'Token '+key,Accept:'application/json'},signal:AbortSignal.timeout(Math.min(3500,left))})
   if([401,402,403,429].includes(r.status))halt=true
   if(!r.ok)return null
   const data=await r.json()
   return clock()<end?data:null
  }catch{return null}
 }
 return async (p,m,code)=>{
  const t=Date.parse(m.time_utc),g={t,h:m.home_team.name,a:m.away_team.name},now=clock()
  if(!key||halt||calls>=48)return {reason:'unavailable'}
  if(!country[code]||!Number.isFinite(t)||now>=t||t-now>3600000||m.status!=='not_started')return {reason:'time'}
  const end=Math.min(t,now+9000)
  if(!catalogue.has(code)){
   const items=list(await get('leagues/?'+new URLSearchParams({country:country[code],is_women:'false',limit:200}),end))
   const hits=items.filter(v=>positive(v?.id)&&v.is_women!==true&&leagueNames[code].some(n=>norm(n)===norm(v.name)))
   if(hits.length!==1)return {reason:'league'}
   catalogue.set(code,hits[0].id)
  }
  const id=catalogue.get(code)
  const events=list(await get('events/?'+new URLSearchParams({league_id:id,date_from:date(g),date_to:date(g),status:'upcoming',limit:200}),end))
  const e=matchEvent(g,code,events,id)
  if(!e||events.filter(v=>v?.id===e.id).length!==1)return {reason:'event'}
  const b=await get('events/'+e.id+'/lineups/',end),at=clock()
  if(!b||at>=end)return {reason:'unavailable'}
  if(b.lineup_status!=='confirmed'||b.beta!==false)return {reason:'pending'}
  const match=align(p,e,b)
  if(!match)return {reason:'mismatch'}
  const mapping=digest([code,m.id,t,m.home_team.id,m.away_team.id,id,e.id,e.home_team_id,e.away_team_id,match.links])
  return {...match,proof:{provider:'bzzoiro',confirmed:true,at,league:id,event:e.id,eventHash:digest(e),
   hash:digest(b),mapping,matched:22,keepers:2}}
 }
}
