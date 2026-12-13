// Read-only cross-provider audit. No raw payloads, player names or predictions are written.
import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {normalizeOdds} from './bzzoiro-reserve-probe.mjs'
const now=Date.now(), norm=s=>String(s??'').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().replace(/[^a-z0-9]/g,'')
const name=x=>typeof x==='string'?x:x?.name??x?.full_name
const list=x=>Array.isArray(x)?x:Array.isArray(x?.results)?x.results:[]
const fin=x=>typeof x==='number'&&Number.isFinite(x)
const time=x=>typeof x==='string'&&/(Z|[+-]\d\d:\d\d)$/.test(x)?Date.parse(x):NaN
const label=s=>String(s??'').replace(/[^\p{L}\p{N} .&'-]/gu,'').slice(0,60)
const aliases=[['AZ Alkmaar','AZ'],['NEC Nijmegen','NEC'],['ADO Den Haag','ADO'],['Bayern München','Bayern Munich','FC Bayern München'],['Werder Bremen','SV Werder Bremen'],['Bayer Leverkusen','Bayer 04 Leverkusen'],['Eintracht Frankfurt','Eintracht Frankfurt'],['Willem II','Willem 2','Willem II Tilburg'],['Telstar','SC Telstar'],['Sevilla','Sevilla FC'],['Racing Santander','Racing de Santander','Real Racing Club'],['Barcelona','FC Barcelona'],['Real Sociedad','Real Sociedad de Fútbol']].map(g=>g.map(norm))
const club=x=>aliases.find(g=>g.includes(norm(x)))?.[0]??norm(x)
const eventName=(e,s)=>name(e?.[s+'_team'])??e?.[s+'_team_name']
const exactTeam=(a,b)=>!!norm(a)&&club(a)===club(b)
const leagueNames={nl:'Eredivisie',de:'Bundesliga',es:'La Liga'}
const countries={nl:'Netherlands',de:'Germany',es:'Spain'}
let calls=0,stopped=false
async function get(provider,path){
 if(stopped||calls>=30)return null
 const b=provider==='b',secret=process.env[b?'BZZOIRO_API_KEY':'PITCHAPI_KEY'];if(!secret)throw Error('Missing API credential for '+provider)
 calls++
 try{
  const res=await fetch((b?'https://sports.bzzoiro.com/api/v2/':'https://api.pitchapi.dev/v1/')+path,{headers:b?{Authorization:'Token '+secret,Accept:'application/json'}:{'X-API-KEY':secret,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(10000)})
  if([401,403,429].includes(res.status))stopped=true
  if(!res.ok){console.log(provider,'HTTP',res.status);return null}
  const x=await res.json();return b?x:x.data
 }catch(e){console.log(provider,'network',e.name);return null}
}
const b=path=>get('b',path),p=path=>get('p',path)
const q=x=>new URLSearchParams(x).toString()
async function upcoming(){
 const state=JSON.parse(await readFile('seven.json','utf8')), totals={sample:0,matched:0,complete:0}
 for(const code of Object.keys(leagueNames)){
  const fixtures=state.leagues[code].games.filter(g=>g.t>now&&!g.void&&g.status==='not_started'&&g.odds!==5).sort((a,b)=>a.t-b.t).slice(0,2)
  const leagues=list(await b('leagues/?'+q({country:countries[code],is_women:'false',limit:'200'}))).filter(l=>norm(l.name)===norm(leagueNames[code])&&Number.isSafeInteger(l.id))
  const id=leagues.length===1?leagues[0].id:null
  const days=fixtures.map(g=>new Date(g.t).toISOString().slice(0,10)).sort()
  const events=id&&days.length?list(await b('events/?'+q({league_id:String(id),date_from:days[0],date_to:days.at(-1),status:'upcoming',limit:'200'}))):[]
  const stats={sample:fixtures.length,matched:0,complete:0}
  for(const g of fixtures){
   const same=events.filter(e=>e.league_id===id&&Number.isSafeInteger(e.id)&&time(e.event_date)===g.t&&['upcoming','not_started','notstarted'].includes(e.status))
   const hits=same.filter(e=>exactTeam(g.h,eventName(e,'home'))&&exactTeam(g.a,eventName(e,'away')))
   if(hits.length!==1){
    const plausible=same.filter(e=>same.length===1||exactTeam(g.h,eventName(e,'home'))||exactTeam(g.a,eventName(e,'away')))
    console.log('UNMATCHED',code,label(g.h),label(g.a),'candidate count',same.length,'public fixture labels',JSON.stringify(plausible.map(e=>[label(eventName(e,'home')),label(eventName(e,'away'))])))
    continue
   }
   stats.matched++
   if(normalizeOdds(g,hits[0],await b('events/'+hits[0].id+'/odds/'),Date.now()))stats.complete++
  }
  for(const k in stats)totals[k]+=stats[k]
  console.log('ODDS',code,JSON.stringify(stats))
 }
 console.log('ODDS TOTAL',JSON.stringify(totals))
}
function pm(row,k){
 for(const group of row?.stats??[])for(const item of Object.values(group.stats??{}))if(item?.key===k){
  const v=item.stat?.value
  if(v!=null&&v!==''&&Number.isFinite(+v))return +v
 }
 return null
}
function playerRows(x){
 if(Array.isArray(x))return x
 for(const k of ['results','players','player_stats','stats'])if(Array.isArray(x?.[k]))return x[k]
 return []
}
const pName=r=>name(r?.player)??r?.player_name
const bName=r=>name(r?.player)??r?.player_name??r?.name??r?.full_name??r?.player_full_name??r?.display_name??r?.short_name??r?.player_short_name
const playerKey=(s,n)=>norm(n)?s+'|'+norm(n):null
function lineupNames(bl,e){
 const one=bl?.lineups?.home?.players?.[0]
 console.log('LINEUP STRUCTURE',JSON.stringify({confirmed:bl?.lineup_status==='confirmed',betaIsFalse:bl?.beta===false,eventIdMatch:bl?.event_id===e.id,homeIdMatch:bl?.lineups?.home?.team_id===e.home_team_id,playerKeys:Object.keys(one??{}),nestedPlayerKeys:Object.keys(typeof one?.player==='object'?one.player??{}:{}),idType:typeof one?.player_id,playerType:typeof one?.player,nameType:typeof bName(one)}))
 const byId=new Map(), conflicts=new Set()
 if(bl?.lineup_status!=='confirmed'||bl?.beta!==false||bl?.event_id!==e.id)return byId
 function visit(x,side=null){
  if(!x||typeof x!=='object')return
  if(Array.isArray(x)){for(const v of x)visit(v,side);return}
  const team=x.team_id??x.team?.id
  if(team===e.home_team_id)side='h'
  else if(team===e.away_team_id)side='a'
  const id=x.player_id??x.player?.id??(Number.isSafeInteger(x.player)?x.player:null)??(Object.hasOwn(x,'position')&&Object.hasOwn(x,'jersey_number')?x.id:null)
  const n=bName(x)
  if(Number.isSafeInteger(id)&&n&&side){
   const key=playerKey(side,n)
   if(byId.has(id)&&byId.get(id)!==key)conflicts.add(id)
   byId.set(id,key)
  }
  for(const [k,v] of Object.entries(x))visit(v,k==='home'?'h':k==='away'?'a':side)
 }
 if(bl.lineups?.home?.team_id!==e.home_team_id||bl.lineups?.away?.team_id!==e.away_team_id)return new Map()
 visit(bl.lineups)
 for(const id of conflicts)byId.delete(id)
 return byId
}
function uniquePairs(a,b){
 const map=(rows)=>{const m=new Map();for(const r of rows){if(!r.key)continue;const l=m.get(r.key)??[];l.push(r);m.set(r.key,l)}return m}
 const x=map(a),y=map(b)
 return [...x].flatMap(([k,l])=>l.length===1&&y.get(k)?.length===1?[[l[0],y.get(k)[0]]]:[])
}
assert.equal(uniquePairs([{key:'h|ab'}],[{key:'h|ab'},{key:'h|ab'}]).length,0)
assert.equal(uniquePairs([{key:'h|ab'}],[{key:'a|ab'}]).length,0)
assert.equal(uniquePairs([{key:'h|ab'}],[{key:'h|ab'}]).length,1)
assert.ok(!exactTeam('',''))
function compareMetric(pv,bv,eps=.005){
 const paired=pv.filter((v,i)=>fin(v)&&fin(bv[i]))
 let equal=0,delta=0
 for(let i=0;i<pv.length;i++)if(fin(pv[i])&&fin(bv[i])){equal+=+(Math.abs(pv[i]-bv[i])<=eps);delta+=Math.abs(pv[i]-bv[i])}
 return {paired:paired.length,equal,mae:paired.length?+(delta/paired.length).toFixed(4):null,missingPrimaryReserveNonzero:pv.filter((v,i)=>!fin(v)&&fin(bv[i])&&bv[i]!==0).length}
}
async function historical(){
 const raw=await p('leagues/l_4H43wr/matches?season=2026%2F2027&status=all')
 const matches=Array.isArray(raw)?raw:raw?.matches??[]
 const first=matches.filter(m=>m.status==='finished'&&String(m.time_utc).startsWith('2026-08-08')&&exactTeam(name(m.home_team),'AZ')&&exactTeam(name(m.away_team),'ADO'))
 const next=matches.filter(m=>m.status==='finished'&&time(m.time_utc)<now&&[m.home_team,m.away_team].some(t=>exactTeam(name(t),'AZ'))).sort((a,b)=>time(b.time_utc)-time(a.time_utc)).slice(0,1)
 const fixtures=[...first.slice(0,1),...next].filter((m,i,a)=>a.findIndex(v=>v.id===m.id)===i)
 console.log('HISTORICAL primary fixtures',fixtures.length)
 for(const m of fixtures){
  const day=new Date(time(m.time_utc)).toISOString().slice(0,10)
  const events=list(await b('events/?'+q({team_name:name(m.home_team),date_from:day,date_to:day,status:'finished',limit:'100'})))
  const same=events.filter(e=>e.status==='finished'&&time(e.event_date)===time(m.time_utc)&&exactTeam(name(m.home_team),eventName(e,'home'))&&exactTeam(name(m.away_team),eventName(e,'away'))&&Number(e.home_score)===Number(m.score_home)&&Number(e.away_score)===Number(m.score_away)&&e.home_score!=null&&e.away_score!=null)
  if(same.length!==1){console.log('HISTORICAL identity not verified',day,'count',same.length);continue}
  const e=same[0],root='events/'+e.id+'/'
  const ps=await p('matches/'+m.id+'/players')
  const bs=await b(root+'player-stats/')
  const pl=await p('matches/'+m.id+'/lineups')
  const bl=await b(root+'lineups/')
  const pr=playerRows(ps).filter(r=>pm(r,'minutes_played')>0)
  const br=playerRows(bs).filter(r=>r.minutes_played>0)
  const pside=r=>r.team_id===m.home_team.id?'h':r.team_id===m.away_team.id?'a':null
  const bside=r=>r.team_id===e.home_team_id?'h':r.team_id===e.away_team_id?'a':null
  const pa=pr.map(r=>({key:pside(r)&&playerKey(pside(r),pName(r)),r}))
  const ids=lineupNames(bl,e)
  const ba=br.map(r=>{const key=ids.get(r.player_id);return {key:key?.startsWith(bside(r)+'|')?key:null,r}})
  console.log('LINEUP MAP',day,JSON.stringify({namedIds:ids.size,shape:Object.keys(bl?.lineups??{}),homeKeys:Object.keys(bl?.lineups?.home??{}),awayKeys:Object.keys(bl?.lineups?.away??{})}))
  const pairs=uniquePairs(pa,ba)
  const res={day,pitchPlayed:pr.length,bzzPlayed:br.length,exactUniqueNamePairs:pairs.length,pitchNameAvailable:pa.filter(v=>v.key).length,bzzNameAvailable:ba.filter(v=>v.key).length}
  console.log('HISTORICAL',JSON.stringify(res))
  console.log('SCHEMA',JSON.stringify({pitchPlayer:Object.keys(pr[0]?.player??{}),bzzPlayer:Object.keys(br[0]??{}),pitchXI:Object.keys(pl??{}),bzzXI:Object.keys(bl??{}),bzzRowNameKeys:Object.keys(br[0]?.player??{}),bzzHome:Object.keys(bl?.home??{}),pitchHome:Object.keys(pl?.home??{})}))
  const confirmed=pl?.home?.confirmed===true&&pl?.away?.confirmed===true&&bl?.lineup_status==='confirmed'
  const pKeepers=new Set([...(pl?.home?.starters??[]),...(pl?.away?.starters??[])].filter(r=>r.position_id===11).map(r=>r.player_id))
  const keeperPairs=pairs.filter(([a])=>pKeepers.has(a.r.player?.id))
  console.log('STARTER KEEPER MATCH',day,JSON.stringify({confirmed,pitchStartingKeepers:pKeepers.size,paired:keeperPairs.length,primaryMissingReserveNonzero:keeperPairs.filter(([a,b])=>!fin(pm(a.r,'goals_prevented'))&&fin(b.r.goals_prevented)&&b.r.goals_prevented!==0).length,bothNumeric:keeperPairs.filter(([a,b])=>fin(pm(a.r,'goals_prevented'))&&fin(b.r.goals_prevented)).length}))
  for(const k of ['minutes_played','expected_goals','expected_goals_on_target','goals_prevented','goals','total_shots']){
   const pv=pairs.map(([a])=>pm(a.r,k)??(k==='expected_goals_on_target'?pm(a.r,'expected_goals_on_target_variant'):null))
   const bv=pairs.map(([,b])=>b.r[k])
   console.log('METRIC',day,k,JSON.stringify(compareMetric(pv,bv)))
  }
  console.log('KEEPER INPUT',day,JSON.stringify({pitchPlayersNumeric:pr.filter(r=>fin(pm(r,'goals_prevented'))).length,bzzPlayersNumeric:br.filter(r=>fin(r.goals_prevented)).length,bzzPlayersNonzero:br.filter(r=>fin(r.goals_prevented)&&r.goals_prevented!==0).length,bzzAbove90:br.filter(r=>r.minutes_played>90).length,pitchConfirmed:pl?.home?.confirmed===true&&pl?.away?.confirmed===true,bzzConfirmed:bl?.lineup_status==='confirmed'}))
 }
}
if(process.argv.includes('--odds'))await upcoming()
await historical()
console.log('REQUESTS',calls,'of 30; no writes or predictions')
