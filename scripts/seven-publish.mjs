import {trial} from './seven-trial.mjs'
import {signature} from './seven-keeper-check.mjs'
import {fieldSource,playersOf} from './seven-field.mjs'
import {agreeXI,espnSource,rememberXI} from './seven-consensus.mjs'
import {crossSource} from './seven-cross.mjs'
import {earlyChoice,validCrossXI} from '../seven-ranking.mjs'
import {setTimeout as sleep} from 'node:timers/promises'
import {execFileSync} from 'node:child_process'
import {watch,nextCheck} from './seven-watch.mjs'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {gzipSync} from 'node:zlib'
import {pathToFileURL} from 'node:url'
import {remaining,leagues,fixtures,cached,saveCache,enrich,pitch,hash,history} from './seven-data.mjs'
import {verifiedHistory,measuredKeeper} from './seven-history.mjs'
import {zeroEvidence,rule5} from './seven-keeper.mjs'
import {seal} from './protected-data.mjs'
import {fieldWindow,version,codes,context,forecasts,marketParams,choose} from '../seven-core.mjs'
const day=86400000
import {espnPrices,reserveMarkets} from './seven-markets.mjs'
const norm=v=>(v||'').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().replace(/\b(sc|fc|cf|afc|ac|as|sv|vfl|vfb|calcio|rc|ud|club|bfc|afc|1899|1907|1909|1910|1900|1893|1848|04|05|09|1)\b/g,'').replace(/[^a-z0-9]/g,'')
const aliases=[['PSV','PSV Eindhoven'],['Twente','Twente Enschede'],['NEC','NEC Nijmegen','Nijmegen'],['AZ','AZ Alkmaar'],['Ajax','Ajax Amsterdam'],['Willem II','Willem 2'],['Excelsior','Excelsior Rotterdam'],['Cambuur','Cambuur Leeuwarden'],['Den Haag','ADO Den Haag','ADO','FC Den Haag'],['Leeds United','Leeds'],['Ipswich Town','Ipswich'],['Wolves','Wolverhampton Wanderers'],['Brighton','Brighton & Hove Albion'],['Tottenham Hotspur','Tottenham'],['West Ham','West Ham United'],['Newcastle United','Newcastle'],['Paris Saint Germain','PSG'],['Inter Milan','Inter','Internazionale'],['AC Milan','Milan'],['Bayern Munich','Bayern München'],['Koln','Cologne'],['Gladbach','Borussia Monchengladbach','Borussia M.Gladbach'],['Athletic Bilbao','Athletic Club'],['Alaves','Deportivo Alaves'],['Celta Vigo','Celta de Vigo'],['Real Betis','Real Betis Balompie'],['Real Sociedad','Real Sociedad de Futbol'],['Barcelona','Barcelona FC'],['Atletico Madrid','Atletico de Madrid']].map(g=>g.map(norm))
const nameKey=s=>aliases.find(g=>g.includes(norm(s)))?.[0]||norm(s)
export function joinOdds(m,all){
 const hits=all.filter(o=>o.date===Date.parse(m.time_utc)&&[m.home_team,m.away_team].every((t,i)=>o.names[i].some(s=>s&&nameKey(s)===nameKey(t.name))))
 return hits.length===1?hits[0]:null
}
async function markets(pack,now){
 const code=pack.espn
 const date=t=>new Date(t).toISOString().slice(0,10).replaceAll('-','')
 const dates=[...new Set(pack.seasons[0].matches.filter(m=>m.status==='not_started'&&Date.parse(m.time_utc)>now&&Date.parse(m.time_utc)<now+7*day).map(m=>date(Date.parse(m.time_utc))))]
 const entries=[]
 for(const d of dates){
 const url='https://site.api.espn.com/apis/site/v2/sports/soccer/'+code+'/scoreboard?dates='+d
 try{
  const result=await (await fetch(url,{signal:AbortSignal.timeout(11000)})).json()
  const at=Date.now()
  entries.push(...result.events.flatMap(e=>{
   const c=e.competitions[0]
   if(!c||c.status?.type?.state!=='pre'||Date.parse(e.date)<=at)return []
   const logos=['home','away'].map(side=>{
    const t=c.competitors.find(z=>z.homeAway===side)?.team
    return t?.logo||t?.logos?.[0]?.href||(t?.id?'https://a.espncdn.com/i/teamlogos/soccer/500/'+t.id+'.png':null)
   })
   const names=['home','away'].map(side=>{const t=c.competitors.find(z=>z.homeAway===side)?.team;return [t?.displayName,t?.name,t?.shortDisplayName]})
   const prices=espnPrices(c.odds)
   return [{date:Date.parse(e.date),names,...prices,at,url,logos,
    event:e.id,teams:['home','away'].map(s=>c.competitors.find(z=>z.homeAway===s)?.team?.id)}]
  }))
 }catch{console.log('Odds unavailable',pack.code,d)}
 }
 console.log('Odds',pack.code,'events',entries.length,'priced',entries.filter(e=>e.market).length)
 return entries
}
export function attach(rows,cache,now=Date.now()){
 return rows.map(m=>{
  let d=verifiedHistory(m,cache[m.id],now),r={...m}
  if(!d)return r
  if(d.s)r.x=d.s.v.map(v=>v[0])
  r.players=cache[m.id].p?.v
  let teams=[m.h,m.a].map(id=>r.players?.filter(p=>p[1]===id)??[])
  r.keepers=[m.h,m.a].map(id=>measuredKeeper(d.p?.v,id))
  if(d!==cache[m.id])r.keeperProof=d.repair
  for(const i of [0,1]){
   const proof=d.teamProof?.[i]
   if(!proof||r.keepers[i]!=null||proof.signature!==signature(m,d)||!Number.isFinite(proof.gp)||
    !(proof.at>m.t&&proof.at<=now)||!proof.gp||!d.p?.v||d.p.v.some(p=>p[1]===(i?m.a:m.h)&&p[6]!=null))continue
   r.keepers[i]=proof.gp
   r.secondary??={}
   r.secondary[i]=proof
  }
  const zero=[0,1].map(i=>zeroEvidence(m,d,i))
  if(zero.some(Boolean))r.zero5=zero
  r.ot=teams.map((t,i)=>d.s?.v[i][1]??(t.length>=11&&t.every(p=>p[4]!=null||p[7]===0)?t.reduce((n,p)=>n+(p[4]??0),0):null))
  return r
 })
}
const allowedType=v=>v==null||v===''||v==='standard'
export function starters(sheet,m){
 if(sheet?.match_id!==m.id)return null
 const ids=[]
 for(let side of ['home','away']){
  let s=sheet[side]
  if(!s?.confirmed||s.confirmed!==true||!allowedType(s.lineup_type)||s.starters?.length!==11||sheet[side+'_team']?.id!==m[side+'_team'].id)return null
  let keeper=s.starters.filter(p=>p.position_id===11)
  if(keeper.length!==1)return null
  ids.push([keeper[0].player_id,...s.starters.filter(p=>p.position_id!==11).map(p=>p.player_id).sort()])
 }
 return ids.flat().every(Boolean)&&new Set(ids.flat()).size===22?ids:null
}
export function inspectXI(data,m){
 const sides=['home','away'].map(k=>{
  const side=data?.[k],players=Array.isArray(side?.starters)?side.starters:[]
  const raw=side?.lineup_type
  const label=raw==null||raw===''?null:/^[a-zA-Z0-9 _-]{1,32}$/.test(String(raw))?String(raw):'other'
  return {confirmed:side?.confirmed===true,label,n:players.length,keepers:players.filter(p=>p?.position_id===11).length}
 })
 let status=data?.match_id!==m.id||['home','away'].some(k=>data?.[k+'_team']?.id!==m[k+'_team'].id)?'identity':
  sides.some(s=>!s.confirmed)?'unconfirmed':['home','away'].some(side=>!allowedType(data?.[side]?.lineup_type))?'type_conflict':sides.some(s=>s.n!==11)?'incomplete':
  sides.some(s=>s.keepers!==1)?'keeper':starters(data,m)?'ok':'duplicates'
 return {status,sides}
}
function possibleXI(data,m){
 if(data?.match_id!==m.id)return null
 const sides=['home','away']
 const normalized={...data}
 for(const s of sides){
  const v=data[s]
  if(v?.confirmed===false&&v.lineup_type==='predicted')normalized[s]={...v,confirmed:true,lineup_type:'standard'}
  else if(v?.confirmed!==true||!allowedType(v.lineup_type))return null
  if(v.starters?.some(p=>!Number.isSafeInteger(p.position_id)||p.position_id<=0||typeof p.player_id!=='string'))return null
 }
 return starters(normalized,m)
}
export async function readXI(m,read=pitch,verify=null){
 const audit={run:process.env.GITHUB_RUN_ID||null,event:process.env.GITHUB_EVENT_NAME||'offline',attempt:process.env.GITHUB_RUN_ATTEMPT||'1',checks:[],at:Date.now()}
 const result=(status,sheet)=>({audit:{...audit,status,at:Date.now()},sheet})
 let xi,links,startersMeta,details,learn,identities
 try{
  for(let i=0;i<2;i++){
   if(Date.now()>=Date.parse(m.time_utc))return result('late')
   const r=await read('matches/'+m.id+'/lineups')
   const check=inspectXI(r.data,m)
   const sample={...check,at:r.at,hash:r.hash}
   audit.checks.push(sample)
   const kick=Date.parse(m.time_utc)
   if(r.at>=kick||Date.now()>=kick)return result('late')
   if(i&&r.at<=(audit.checks[0].cross?.at??audit.checks[0].at))return result('timing')
   let ids
   if(verify?.consensus){
    if(['identity','duplicates'].includes(check.status))return result(check.status)
    const match=await verify(r.data,m)
    if(Date.now()>=kick)return result('late')
    if(!match?.proof){
     audit.crossReason=match?.reason||'unavailable'
     if(match?.sources)audit.sources=match.sources
     audit.conflict=match?.conflict
     if(i||!verify.preview)return result('unconfirmed')
     const first=possibleXI(r.data,m)
     if(!first)return result('unconfirmed')
     const again=await read('matches/'+m.id+'/lineups')
     if(again.at>=kick||Date.now()>=kick||again.at<=r.at)return result('late')
     if(JSON.stringify(first)!==JSON.stringify(possibleXI(again.data,m)))return result('changed')
     audit.checks.push({...inspectXI(again.data,m),at:again.at,hash:again.hash})
     return {...result('unconfirmed'),tentative:{xi:first,at:again.at,startersMeta:playersOf(again.data)}}
    }
    if(i&&match.proof.mapping!==audit.checks[0].cross.mapping)return result('changed')
    sample.pitchStatus=check.status
    sample.status='ok'
    sample.cross=match.proof
    audit.verification='consensus-v1'
    ids=match.xi;links=match.links;details=match.players;learn=match.learn;identities=match.identities
   }else if(verify&&check.status==='unconfirmed'&&['home','away'].every(s=>{
    const v=r.data[s]
    return v?.confirmed===false?v.lineup_type==='predicted':v?.confirmed===true&&allowedType(v.lineup_type)
   })){
    if(i&&!audit.verification)return result('changed')
    const match=await verify(r.data,m)
    if(Date.now()>=kick)return result('late')
    if(!match?.proof){audit.crossReason=match?.reason||'unavailable';return result('unconfirmed')}
    if(i&&match.proof.mapping!==audit.checks[0].cross.mapping)return result('changed')
    sample.pitchStatus=check.status
    sample.status='ok'
    sample.cross=match.proof
    audit.verification='cross-v1'
    ids=match.xi
    links=match.links
   }else{
    if(check.status!=='ok')return result(check.status)
    if(audit.verification)return result('changed')
    ids=starters(r.data,m)
   }
   if(i===1&&JSON.stringify(ids)!==JSON.stringify(xi))return result('changed')
   xi=ids
   if(i)startersMeta=playersOf(details??r.data)
  }
  return result('ok',{xi,links,learn,identities,startersMeta,at:audit.checks[1].cross?.at??audit.checks[1].at,hashes:audit.checks.map(c=>c.hash)})
 }catch(e){
  const msg=e?.message||''
  return result(msg==='budget'?'budget':/^status [0-9]{3}$/.test(msg)?'http_'+msg.slice(-3):'source')
 }
}
export function freeze(game,key,rates,at,input,source,flags={}){
 if(game.locked[key]||game.t<=at||game.t-at>day||!rates?.every(Number.isFinite)||source>at)return false
 const p=choose(rates)
 if(Date.now()>=game.t)return false
 game.locked[key]={at,input,source,r:rates,b:p.best.slice(0,2),e:p.exact.slice(0,2),...flags}
 return true
}
const info=m=>({id:m.id,t:Date.parse(m.time_utc),h:m.home_team.name,a:m.away_team.name,home:m.home_team.id,away:m.away_team.id})
export function reconcile(previous,season,now){
 const kept=[]
 for(const old of previous){
  const m=season.find(v=>v.id===old.id)
  if(old.void||old.result){kept.push(old);continue}
  if(!m){kept.push({...old,status:'missing'});continue}
  const current=info(m)
  if(current.t!==old.t||current.home!==old.home||current.away!==old.away||['postponed','cancelled','abandoned'].includes(m.status)){
   kept.push({...old,void:true,status:'void'});continue
  }
  const done=m.status==='finished'&&old.t<now&&[m.score_home,m.score_away].every(g=>g!==null&&g!==''&&Number.isInteger(+g)&&+g>=0)
  kept.push({...old,...(old.t<=now?{preview:{}}:{}),status:m.status,...(done?{result:[+m.score_home,+m.score_away]}:{})})
 }
 return kept
}
// Per club and period. Never expose player IDs or underlying match measurements.
function secondary(ctx,g){
 const counts=[g.home,g.away].map((id,i)=>(ctx.sets.get(ctx.lookup(id,i))||[]).filter(v=>v.r.secondary?.[v.i]).length)
 return counts.some(Boolean)?counts:undefined
}
export function historyGaps(ctx,game){
 return [game.home,game.away].map((id,i)=>{
  const items=ctx.sets.get(ctx.lookup(id,i))||[],gaps={}
  const add=key=>{gaps[key]=(gaps[key]||0)+1}
  for(const {r,i:side} of items){
   if(!r.x?.every(Number.isFinite))add('xg')
   if(!r.ot?.every(Number.isFinite))add('xgot')
   if(!r.players?.length)add('players')
   if(!Number.isFinite(r.keepers?.[side])){
    if(!(r.zero5?.[side]?.minutes===90&&r.g?.[1-side]===0&&r.ot?.[1-side]===0)){
     add('keeper7')
     add('keeper5')
    }
   }
  }
  return gaps
 })
}
// Coverage only. This does not change model eligibility or extrapolate missing players.
// attach() has verified the original hash, fixture and observation time.
 // Restore only a missing starting keeper profile using that player's measured value.
export function xiContext(ctx,g,xi,source){
 const sets=new Map(ctx.sets),restored=[]
 for(const [i,team] of [g.home,g.away].entries()){
  const key=ctx.lookup(team,i),items=sets.get(key),id=xi?.[i]?.[0]
  if(!id||!items||items.some(({r})=>r.players?.some(p=>p[0]===id&&p[1]===team&&p[2]>0&&Number.isFinite(p[6]))))continue
  sets.set(key,items.map(item=>{
   const {r}=item,q=r.keeperProof
   if(!q||q.match!==r.id||q.home!==r.h||q.away!==r.a||!(r.t<q.at&&q.at<=source&&source<g.t)||!r.players)return item
   const players=r.players.map(p=>{
    if(p[0]!==id||p[1]!==team||!(p[2]>0)||p[6]!=null)return p
    const hits=q.values.filter(v=>v[0]===id&&v[1]===team&&v[2]===p[2]&&Number.isFinite(v[3]))
    if(hits.length!==1)return p
    const copy=p.slice()
    copy[6]=hits[0][3]
    restored.push(i)
    return copy
   })
   return {...item,r:{...r,players}}
  }))
 }
 return restored.length?{...ctx,sets,restored}:ctx
}
function availability(ctx,game,xi,recovery){
 return [game.home,game.away].map((id,i)=>{
  const raw=ctx.sets.get(ctx.lookup(id,i))||[]
  const items=recovery?fieldWindow(raw,xi[i],recovery).rows:raw
  const all=items.map(({r,i})=>r.players?.filter(p=>p[1]===id)??[])
  const starts=xi[i].slice(1)
  const played=starts.filter(pid=>all.some(row=>row.some(p=>p[0]===pid))).length
  const usable=starts.filter(pid=>all.some((row,j)=>items[j].r.x?.every(Number.isFinite)&&row.some(p=>p[0]===pid&&Number.isFinite(p[3])))).length
  const keeper=all.some(row=>row.some(p=>p[0]===xi[i][0]&&Number.isFinite(p[6])))
  const references=new Set(all.flatMap((row,j)=>items[j].r.x?.every(Number.isFinite)?
   row.filter(p=>p[2]>0&&!Number.isFinite(p[6])&&Number.isFinite(p[3])).map(p=>p[0]):[])).size
  return {played,usable,keeper,references,missingGames:all.filter(a=>!a.length).length}
 })
}
async function publish(){
 const start=Date.now(),packs=await fixtures(),cache=await cached()
 if(!packs.length)throw Error('Missing schedules')
 let state={version,leagues:{}}
 try{state=JSON.parse(await readFile('seven.json','utf8'))}catch(e){if(e.code!=='ENOENT')throw e}
 if(state.version!==version)throw Error('Separate model archives required')
 const follow=process.env.SEVEN_WATCH==='1'
 const entries=[]
 const reserve=reserveMarkets(process.env.BZZOIRO_API_KEY)
 const oddsPromise=Promise.all(packs.map(async p=>{
  const list=await markets(p,start),byMatch=new Map()
  const dates=p.seasons[0].matches.filter(m=>m.status==='not_started'&&Date.parse(m.time_utc)>start&&Date.parse(m.time_utc)<start+7*day)
  await Promise.all(dates.map(async m=>{
   const g=info(m),first=joinOdds(m,list)
   const saved=state.leagues[p.code]?.games.find(v=>v.id===m.id&&v.t===g.t&&!v.void)
   let offer=first
   if(!saved?.locked?.['8']&&first?.market?.length!==5){
    try{offer=await reserve(p.code,g,first)}catch{console.log('Market reserve unavailable',p.code,m.id)}
   }
   byMatch.set(m.id,offer)
  }))
  return byMatch
 }))
 // Leave room for status and XI calls inside the existing per-run allowance.
 const limit=process.env.SEVEN_LIMIT
 const near=packs.some(p=>p.seasons[0].matches.some(m=>m.status==='not_started'&&
  Date.parse(m.time_utc)>start&&Date.parse(m.time_utc)<=start+90*60000))
 if(near)process.env.SEVEN_LIMIT=String(Math.max(0,Number(limit||180)-Math.min(48,remaining())))
 try{
  await enrich(packs,cache)
  const due=packs.some(pack=>pack.seasons[0].matches.some(m=>{
   const t=Date.parse(m.time_utc),now=Date.now()
   if(m.status!=='not_started'||t<=now||t>now+62*60000)return false
   const game=state.leagues[pack.code]?.games.find(g=>g.id===m.id&&g.t===t&&!g.void)
   return !game||nextCheck(game,now)<=now+20000
  }))
  await enrich(packs,cache,true,!due)
 }finally{
  if(limit==null)delete process.env.SEVEN_LIMIT
  else process.env.SEVEN_LIMIT=limit
 }
 const odds=await oddsPromise
 await mkdir('seven-evidence',{recursive:true})
 for(const [index,pack] of packs.entries()){
  const season=pack.seasons[0],now=Date.now()
  const before=state.leagues[pack.code]?.games??[]
  const games=reconcile(before,season.matches,now)
  const rows=attach(history(pack,start),cache)
  const teams=new Set(season.matches.flatMap(m=>[m.home_team.id,m.away_team.id]))
  const contexts=codes.map(c=>context(rows,c,teams))
  const used=new Set(contexts.flatMap(ctx=>[...ctx.sets.values()].flat().map(x=>x.r.id)))
  const data=rows.filter(m=>used.has(m.id))
  const observed=pack.seasons.map(s=>({at:s.at,hash:s.hash,season:s.year,league:pack.id}))
  const inputs=data.map(r=>[r.id,cache[r.id]?.s?.at,cache[r.id]?.s?.hash,cache[r.id]?.p?.at,cache[r.id]?.p?.hash])
  const derived=data.flatMap(r=>(r.zero5??[]).filter(Boolean))
  if(derived.length)console.log('Keeper zeros',pack.code,derived.length)
  const base={version,rules:'2.1.8',rule5,league:pack.code,observed,data,inputs}
  const batchHash=hash(base)
  let evidence=[]
  for(const m of season.matches.filter(m=>m.status==='not_started'&&Date.parse(m.time_utc)>now&&Date.parse(m.time_utc)<now+7*day)){
   const fixture=info(m)
   let game=games.find(g=>g.id===m.id&&g.t===fixture.t&&!g.void)
   if(!game){game={...fixture,status:m.status,locked:{}};games.push(game)}
   if(game.result||Date.now()>=game.t)continue
   const market=odds[index].get(m.id)
   const details={fixture,batchHash,market}
   const input=hash(details)
   const source=Math.max(...data.flatMap(r=>[r.keeperProof?.at||0,...Object.values(r.secondary||{}).map(v=>v.at)]),...derived.map(z=>z.at),...observed.map(s=>s.at),...inputs.flatMap(i=>[i[1]||0,i[3]||0]),market?.at||0)
   let fresh=0
   // Preserve only a verified two-source early XI across runs of this same fixture.
   game.preview=Object.fromEntries(Object.entries(game.preview??{}).filter(([k])=>earlyChoice(game,k,now)))
   game.windows={};game.historyGaps={};game.logos=market?.logos??game.logos;game.odds=market?.market?.length??0
   game.lineup=game.xiChecks?.at(-1)?.status??'later'
   const processRate=(key,r,flags={})=>{
    if(!r||game.locked[key])return
    const at=Date.now()
    if(freeze(game,key,r,at,input,source,flags))fresh++
    else if(game.t-at>day)game.preview[key]={r,...flags}
   }
   for(const ctx of contexts){
    const res=forecasts(ctx,game.home,game.away,undefined,season.year)
    game.windows[ctx.c]=[...res.count,...res.prev]
    const gaps=historyGaps(ctx,game)
    if(gaps.some(side=>Object.keys(side).length))game.historyGaps[ctx.c]=gaps
    for(const [k,r] of Object.entries(res.rates))processRate(k+ctx.c,r,{prev:res.prev,...(+k===5?{rule5,derived:res.derived,secondary:secondary(ctx,game)}:{}),...(+k>=6&&res.partial?{partial:true}:{})})
   }
   if(market?.market?.length===5&&market.at<=Date.now()&&market.at<game.t)
    processRate('8',marketParams(market.market),{prices:{via:market.via,book:market.book,at:market.at,updated:market.updated}})
   if(game.locked['8'])game.odds=5
   if(fresh)evidence.push({input,details,locks:game.locked})
   if(nextCheck(game,Date.now())<=start+65*60000)
    entries.push({g:game,league:pack.code,pack,contexts,base,fixture,batchHash,source,market})
   game.checked=Date.now()
  }
  if(evidence.length)await writeFile('seven-evidence/'+pack.code+'.enc',seal(gzipSync(JSON.stringify({base,evidence})),'seven-v2-proof'))
  const last=rows.filter(r=>r.year===season.year).slice(0,14).map(r=>{
   const m=season.matches.find(v=>v.id===r.id)
   return {...info(m),result:r.g,status:'finished',locked:{}}
  })
  const future=games.filter(g=>g.t>now&&!g.void&&g.status==='not_started')
  console.log('Market coverage',pack.code,JSON.stringify(future.map(g=>g.locked['8']?.prices?.via??(g.locked['8']?'prior':g.preview['8']?.prices?.via??'missing'))))
  const complete=data.filter(r=>r.x?.every(Number.isFinite)).length
  console.log('Summary',pack.code,'games',future.length,'history',data.length,'xg',complete,'xgot',data.filter(r=>r.ot?.every(Number.isFinite)).length,'markets',future.filter(g=>g.odds===5).length,'locks',future.reduce((n,g)=>n+Object.keys(g.locked).length,0))
  state.leagues[pack.code]={at:now,year:season.year,games,last,history:data.length,xg:complete,source:pack.id}
 }
 const flush=async()=>{
  state.updated=Date.now()
  await writeFile('seven.json',JSON.stringify(state))
  if(follow)execFileSync('bash',['scripts/seven-sync.sh'],{stdio:'inherit'})
 }
 const calendar=async code=>{
  const {source:id,year}=state.leagues[code]
  try{
   const {data,hash,at}=await pitch('leagues/'+id+'/matches?season='+year+'%2F'+(year+1)+'&status=all')
   return {rows:Array.isArray(data)?data:data.matches,hash,at}
  }catch(err){console.log('Calendar unavailable',code,err.message.slice(0,45));return null}
 }
 const book=(cache.xiRegistry??={})
 let registryDirty=false
 const save=async(e,audit,sheet,tentative)=>{
  const ld=state.leagues[e.league]
  const proof=applyXI(e,audit,sheet,ld.year)
  // Pre-kickoff research only. Never copy a trial choice to the public game.
  if(proof&&sheet){
   try{
    const candidate=trial(e,audit,proof)
    if(candidate)proof.trial=candidate
   }catch{console.log('Trial skipped',e.g.id)}
  }
  if(proof&&sheet?.learn?.length){
   rememberXI(book,sheet.learn)
   registryDirty=true
  }
  previewXI(e,audit,ld.year,tentative)
  if(proof)await writeFile('seven-evidence/'+e.league+'-'+hash(e.fixture)+'-'+audit.at+'.enc',
   seal(gzipSync(JSON.stringify({base:e.base,evidence:[proof]})),'seven-v2-proof'))
  ld.at=Date.now()
  console.log('XI check',e.g.id,audit.phase,audit.status,'added',audit.added.length)
 }
 let flushed=false
 if(!entries.some(e=>nextCheck(e.g,Date.now())<=Date.now())){await flush();flushed=true}
 const prepare=fieldSource(process.env.BZZOIRO_API_KEY)
 const cross=crossSource(process.env.BZZOIRO_API_KEY)
 const espn=espnSource()
 const read=(m,league,eventLists)=>{
  let pass=0
  const entry=entries.find(e=>e.league===league&&e.g.id===m.id&&e.g.t===Date.parse(m.time_utc))
  const verify=p=>agreeXI(p,m,league,()=>cross(p,m,league,true,eventLists?.[pass++]),()=>espn(entry?.market,m,entry?.pack.espn),Date.now,{book,year:entry?.pack.seasons[0].year})
  verify.consensus=true;verify.preview=true
  return readXI(m,pitch,verify)
 }
 await watch(entries,{sleep,remaining,calendar,read,prepare,save,flush:async()=>{await flush();flushed=true},
  until:follow?start+65*60000:Date.now()+1000})
 if(!flushed)await flush()
 if(registryDirty)await saveCache(cache)
}
export function previewXI(e,audit,year,tentative){
 const {g,contexts}=e
 for(const k of Object.keys(g.preview??{}))if(/^[67]/.test(k))delete g.preview[k]
 if(!tentative||!(audit.status==='unconfirmed'||audit.status==='ok'&&audit.phase==='early')||g.void||g.result||g.status!=='not_started'||
    audit.checks.length!==2||audit.proof.length!==2||audit.proof[1].at<tentative.at||
    audit.proof[0].at>audit.checks[0].at||(audit.checks[1].cross?.at??audit.checks[1].at)!==tentative.at||
    Date.now()>=g.t||Date.now()-tentative.at>360000)return
 const recovery={values:[],roles:tentative.startersMeta}
 for(const original of contexts){
  const ctx=xiContext(original,g,tentative.xi,tentative.at)
  const res=forecasts(ctx,g.home,g.away,tentative.xi,year,recovery,{history:contexts,keeperProof:true})
  for(const n of [6,7]){
   const key=n+ctx.c
   if(!res.rates[n]||g.locked[key]||Date.now()>=g.t)continue
   g.preview??={}
   g.preview[key]={r:res.rates[n],provisional:true,early:audit.status==='ok',observed:tentative.at,until:audit.status==='ok'?g.t:Math.min(g.t,tentative.at+360000),
     field:res.field,estimate:res.estimate,derived:n===7?res.proven:undefined,partial:res.partial}
  }
 }
}
export function applyXI(e,audit,sheet,year){
 const {g,contexts,fixture,batchHash,source,market}=e
 audit.added=[]
 if(Date.now()>=g.t||g.void||g.result||g.status!=='not_started')return
 const details={fixture,batchHash,market,sheet,audit:structuredClone(audit)}
 const input=hash(details)
 const observed=Math.max(source,...audit.proof.map(p=>p.at),sheet?.at||0,sheet?.recovery?.at||0)
 if(audit.verification&&audit.phase==='final'){
  if(!validCrossXI(g,audit,observed)){audit.status='invalid_proof';sheet=null}
  else audit.input=input
 }
 if(sheet&&audit.phase==='final'&&audit.checks.length===2&&
    audit.checks.every(c=>c.status==='ok'&&c.at>=g.t-1800000&&c.at<g.t)&&
    audit.checks[0].at<audit.checks[1].at&&audit.checks[1].at<=observed){
  if(sheet.recovery){
   audit.fieldMethod='2.1.3'
   audit.fieldSources={supplemented:sheet.recovery.values.length,limited:!!sheet.recovery.incomplete}
  }
  for(const original of contexts){
   const ctx=xiContext(original,g,sheet.xi,observed)
   if(ctx.restored)(audit.measuredKeepers??={})[ctx.c]=ctx.restored.length
   const res=forecasts(ctx,g.home,g.away,sheet.xi,year,sheet.recovery,{keeperProof:true,history:contexts})
   if(!res.rates[6]||!res.rates[7]){
    audit.coverage??={}
    audit.coverage[ctx.c]=availability(ctx,g,sheet.xi,sheet.recovery)
    audit.historyGaps??={}
    audit.historyGaps[ctx.c]=historyGaps(ctx,g)
   }
   for(const n of [6,7]){
    const key=n+ctx.c
    if(freeze(g,key,res.rates[n],Date.now(),input,observed,{...(audit.verification==='consensus-v1'?{rules:'2.1.8'}:{}),...(n===7?{secondary:secondary(ctx,g)}:{}),...(n===7&&res.proven?.some(Boolean)?{derived:res.proven,rule7:rule5}:{}),...(res.field?{field:res.field}:{}),...(res.estimate?{estimate:res.estimate}:{}),...(audit.verification?{verification:audit.verification}:{}),prev:res.prev,...(res.partial?{partial:true}:{})}))
     audit.added.push(key)
   }
  }
 }
 audit.recorded=Object.keys(g.locked).filter(k=>/^[67]/.test(k))
 g.xiChecks??=[]
 g.xiChecks.push(audit)
 g.lineup=audit.status
 return audit.added.length?{input,details,observed,locks:g.locked}:null
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)await publish()
