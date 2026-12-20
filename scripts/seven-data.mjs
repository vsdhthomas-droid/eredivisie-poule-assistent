import {keeperCheck} from './seven-keeper-check.mjs'
import {readFile,writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {playerRows,repairHistory} from './seven-history.mjs'
import {collectKeeperProof} from './seven-keeper.mjs'
import {seal,unseal} from './protected-data.mjs'
import {setTimeout as wait} from 'node:timers/promises'
import {pathToFileURL} from 'node:url'
export const leagues=[
 ['nl','Eredivisie','Netherlands','ned.1',34],
 ['de','Bundesliga','Germany','ger.1',34],
 ['en','Premier League','England','eng.1',38],
 ['ch','Championship','England','eng.2',46],
 ['es','LaLiga','Spain','esp.1',38],
 ['it','Serie A','Italy','ita.1',38],
 ['fr','Ligue 1','France','fra.1',34]]
export const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex')
const path='seven-cache.enc', purpose='seven-v2-history'
let requests=0, next=0,halt=false,failures=0
export async function pitch(route){
 if(halt||requests>=Number(process.env.SEVEN_LIMIT||180))throw Error('budget')
 requests++
 const turn=next=Math.max(next+155,Date.now())
 await wait(turn-Date.now())
 if(halt)throw Error('budget')
 const r=await fetch('https://api.pitchapi.dev/v1/'+route,{redirect:'error',headers:{'X-API-KEY':process.env.PITCHAPI_KEY},signal:AbortSignal.timeout(11000)})
 if([401,403,429].includes(r.status))halt=true
 if(!r.ok)throw Error('status '+r.status)
 const data=(await r.json()).data
 if(!data)throw Error('empty')
 return {data,at:Date.now(),hash:hash(data)}
}
const norm=v=>String(v||'').toLowerCase().replace(/[^a-z0-9]/g,'')
const num=v=>v!=null&&v!==''&&Number.isFinite(+v)?+v:null
const valid=id=>/^l_[\w-]+$/.test(id)
export async function fixtures(){
 const cat=(await pitch('leagues')).data, list=Array.isArray(cat)?cat:cat.leagues
 if(!Array.isArray(list))throw Error('league schema '+Object.keys(cat).join(','))
 const packs=[]
 const now=new Date(),yr=now.getUTCFullYear()-(now.getUTCMonth()<6?1:0)
 for(const [code,name,country,espn,rounds] of leagues){
  const found=list.filter(l=>norm(l.name)===norm(name))
  const countries={nl:['nl','nld','ned'],de:['de','deu','ger'],en:['uk','gb','eng','gbr','gbeng'],ch:['uk','gb','eng','gbr','gbeng'],es:['es','esp'],it:['it','ita'],fr:['fr','fra']}
  const candidates=found.filter(l=>countries[code].includes(norm(l.country_code))||norm(l.country?.name??l.country??l.country_name)===norm(country))
  const id=(candidates.length===1?candidates[0]:found.length===1?found[0]:null)?.id
  if(!valid(id)){
   console.log(code,'unmapped',found.length,JSON.stringify(found.map(l=>[l.name,l.country_code,l.id])).slice(0,320),Object.keys(list[0]||{}))
   continue
  }
  try{
   const seasons=[]
   for(const year of [yr,yr-1]){
    let r=await pitch('leagues/'+id+'/matches?season='+year+'%2F'+(year+1)+'&status=all')
    let items=Array.isArray(r.data)?r.data:r.data.matches
    if(!Array.isArray(items))throw Error('missing season')
    const rows=items.filter(m=>Number.isFinite(Date.parse(m.time_utc))&&m.home_team?.id&&m.away_team?.id&&m.id)
      .sort((a,b)=>Date.parse(a.time_utc)-Date.parse(b.time_utc))
    const regular=rows.filter(m=>!(/play.?off|relegation|qualification/i.test(JSON.stringify([m.stage,m.round,m.phase]))) &&
       !(Number.isInteger(+m.round)&&+m.round>rounds))
    // Championship and Dutch post-season games are outside the league schedule.
    const teams=new Set(),counts=new Map()
    const matches=regular.filter(m=>{
     if(['cancelled','postponed'].includes(m.status))return false
     let keys=['H'+m.home_team.id,'A'+m.away_team.id]
     if(keys.some(k=>(counts.get(k)||0)>=rounds/2))return false
     for(let k of keys)counts.set(k,(counts.get(k)||0)+1)
     teams.add(m.home_team.id);teams.add(m.away_team.id);return true
    }).slice(0,rounds*(rounds/2+1)/2)
    if(!matches.length||teams.size>rounds/2+1)throw Error('unexpected division')
    seasons.push({year,matches,at:r.at,hash:r.hash})
   }
   console.log(code,id,'schedule',...seasons.map(s=>s.matches.length),'upcoming',seasons[0].matches.filter(m=>m.status==='not_started').length)
   packs.push({code,id,espn,seasons})
  }catch(e){console.log(code,'calendar',String(e.message).slice(0,48))}
 }
 return packs
}
export function history(pack,now){
 return pack.seasons.flatMap(s=>s.matches.filter(m=>m.status==='finished'&&Date.parse(m.time_utc)<now&&[m.score_home,m.score_away].every(v=>Number.isInteger(num(v))&&+v>=0)).map(m=>({
  id:m.id,t:Date.parse(m.time_utc),h:m.home_team.id,a:m.away_team.id,g:[+m.score_home,+m.score_away],year:s.year
 }))).sort((a,b)=>b.t-a.t)
}
export async function cached(){
 try{return JSON.parse(unseal(await readFile(path),purpose))}catch(e){if(e.code!=='ENOENT')throw Error('cache unreadable');return {}}
}
export async function saveCache(cache){
 await writeFile(path,seal(JSON.stringify(cache),purpose))
}
// Keep jobs in the existing budget. Prioritize clubs by next kickoff, then recency.
export function priorHistory(pack,now){
 const next=new Map()
 for(const m of pack.seasons[0].matches){
  const t=Date.parse(m.time_utc)
  if(m.status!=='not_started'||!(t>now&&t<=now+7*86400000))continue
  for(const id of [m.home_team.id,m.away_team.id])next.set(id,Math.min(t,next.get(id)??Infinity))
 }
 const due=r=>Math.min(next.get(r.h)??Infinity,next.get(r.a)??Infinity)
 return (a,b)=>due(a)-due(b)||b.t-a.t
}
async function gather(m,cache,players){
 const field=players?'p':'s', key=m.id
 if(cache[key]?.[field])return
 if(!/^m_[\w-]+$/.test(key))throw Error('format')
 const r=await pitch('matches/'+key+(players?'/players':'/stats'))
 let v
 if(!players){
  if(r.data.match_id!==key||r.data.home_team?.id!==m.h||r.data.away_team?.id!==m.a)throw Error('ids')
  const stats=r.data.periods.find(p=>p.period==='All')?.groups.flatMap(g=>g.items)??[]
  const get=(k,side)=>num(stats.find(s=>s.key===k)?.[side])
  v=['home','away'].map(side=>[get('expected_goals',side),get('expected_goals_on_target',side)??get('expected_goals_on_target_variant',side)])
 }else{
  v=playerRows(r.data,m)
 }
 cache[key]??={}
 cache[key][field]={v,at:r.at,hash:r.hash}
}
export async function enrich(packs,cache,players=false,repair=false){
 const selected=[]
 const byLeague=packs.map(pack=>{
  const rows=history(pack,Date.now()),ids=new Set(pack.seasons[0].matches.flatMap(m=>[m.home_team.id,m.away_team.id]))
  const need=new Set()
  for(let id of ids)for(let k of ['h','a'])for(let m of rows.filter(z=>z[k]===id).slice(0,15))need.add(m.id)
  const recent=rows.filter(m=>need.has(m.id)).sort(priorHistory(pack,Date.now()))
  if(players)selected.push(...recent)
  return recent.filter(m=>!cache[m.id]?.[players?'p':'s'])
 })
 const todo=[]
 for(let i=0;i<Math.max(0,...byLeague.map(v=>v.length));i++)for(const g of byLeague)if(g[i])todo.push(g[i])
 console.log(players?'player history':'team history',todo.length,'missing')
 let i=0
 await Promise.all(Array.from({length:6},async()=>{
  while(i<todo.length&&!halt&&failures<32&&requests<Number(process.env.SEVEN_LIMIT||180)){
   let m=todo[i++]
   try{await gather(m,cache,players)}catch(e){if(++failures<=3)console.log('input skipped',e.message.slice(0,45))}
  }
 }))
 if(players&&!halt)console.log('Keeper proof',JSON.stringify(await collectKeeperProof(selected,cache,pitch,repair)))
 if(players&&repair&&!halt&&remaining()>0)
  console.log('History repair',JSON.stringify(await repairHistory(packs,cache,pitch,remaining)))
 if(players&&repair&&!halt)await keeperCheck(packs,cache,history,process.env.BZZOIRO_API_KEY)
 const all=Object.values(cache)
 console.log('Calls',requests,'teams',all.filter(c=>c.s?.v.every(v=>v[0]!=null)).length,'xgot',all.filter(c=>c.s?.v.every(v=>v[1]!=null)).length,'players',all.filter(c=>c.p).length,'errors',failures)
 await saveCache(cache)
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const packs=await fixtures(),cache=await cached()
 if(packs.length!==7)console.log('Incomplete catalogue',packs.length)
 if(packs.length){await enrich(packs,cache);await enrich(packs,cache,true)}
}

export function remaining(){
 return halt?0:Math.max(0,Number(process.env.SEVEN_LIMIT||180)-requests)
}
