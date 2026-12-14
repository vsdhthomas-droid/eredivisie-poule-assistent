// One diagnostic on immutable seven.json. No forecasts, raw output, persistent state or writes.
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import assert from 'node:assert/strict'
const raw=readFileSync('seven.json')
assert.equal(createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex'),'cbf10132de5058e5323b2ce2c81c27ed5a0e9141')
const feed=JSON.parse(raw), codes=['nl','de','en','ch','es','it','fr'],sides=['home','away']
const regions=['Netherlands','Germany','England','England','Spain','Italy','France']
const apiIds=[88,78,39,40,140,135,61]
const day=t=>new Date(t).toISOString().slice(0,10)
const num=x=>typeof x==='number'&&Number.isFinite(x)?x:typeof x==='string'&&x.trim()&&Number.isFinite(+x)?+x:null
const val=x=>num(x)!==null&&num(x)>=0
const both=fn=>sides.every((s,i)=>!!fn(s,i)),list=x=>Array.isArray(x)?x:Array.isArray(x?.results)?x.results:[]
const players=x=>[x,x?.results,x?.players,x?.player_stats,x?.stats].find(Array.isArray)??[]
const norm=x=>String(x??'').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().replace(/[^a-z0-9]/g,'')
const name=x=>typeof x==='string'?x:x?.name
const aliases=[['Hoffenheim','TSG Hoffenheim','1899 Hoffenheim'],['Wolverhampton Wanderers','Wolves'],['Lyon','Olympique Lyonnais'],['Marseille','Olympique Marseille'],['Rennes','Stade Rennais'],['Monaco','AS Monaco'],['Osasuna','CA Osasuna'],['Getafe','Getafe CF'],['Napoli','SSC Napoli'],['Parma','Parma Calcio 1913'],['Fiorentina','ACF Fiorentina'],['Ajax','AFC Ajax'],['Espanyol','RCD Espanyol'],['West Bromwich Albion','West Brom'],['Manchester United','Man Utd'],['AZ Alkmaar','AZ'],['NEC Nijmegen','NEC'],['Deportivo A Coruña','Deportivo La Coruña','Deportivo de La Coruña','RC Deportivo'],['PSV Eindhoven','PSV'],['FC Twente','Twente'],['Cambuur','SC Cambuur'],['Werder Bremen','SV Werder Bremen'],['Bayer Leverkusen','Bayer 04 Leverkusen'],['Willem II','Willem 2','Willem II Tilburg'],['Telstar','SC Telstar'],['Sevilla','Sevilla FC'],['Racing Santander','Racing de Santander','Real Racing Club'],['Barcelona','FC Barcelona'],['Real Sociedad','Real Sociedad de Fútbol'],['Bayern München','Bayern Munich','FC Bayern München'],['Athletic Bilbao','Athletic Club'],['Inter','Inter Milan','Internazionale'],['Milan','AC Milan'],['Celta Vigo','Celta de Vigo'],['Atlético Madrid','Atletico de Madrid'],['Paris Saint-Germain','PSG']].map(g=>g.map(norm))
const club=x=>aliases.find(g=>g.includes(norm(x)))?.[0]??norm(x)
const leagueNames={nl:['Eredivisie'],de:['Bundesliga'],en:['Premier League'],ch:['Championship','EFL Championship'],es:['La Liga','LaLiga'],it:['Serie A'],fr:['Ligue 1']}
const labels=['fixture','XI','teamXG','teamXGOT','minutes','playerXG','playerXGOT','keepers','shots']
const count=()=>Object.fromEntries(labels.map(k=>[k,0]))
// Per-match presence, aggregated in memory. Historical XI never qualify as pre-kickoff.
let slot=0
const present={P:new Set(),B:new Set(),A:new Set()}
const goalCoverage={P:new Set(),B:new Set(),A:new Set()}
const teamCoverage={P:new Set(),B:new Set(),A:new Set()}
function difference(k,prior,sets){
 return [...sets[k]].filter(x=>prior.every(j=>!sets[j].has(x)))
}
function gains(order){
 const prior=[]
 for(const k of order){
  const add=difference(k,prior,present),breakdown={}
  for(const item of add){const field=item.split('/')[1];breakdown[field]=(breakdown[field]||0)+1}
  console.log('SOURCES addition',prior.join('')||'none',k,'net',add.length,'fields',JSON.stringify(breakdown),'keeperSides',difference(k,prior,goalCoverage).length,'minutesSides',difference(k,prior,teamCoverage).length)
  prior.push(k)
 }
}
const totals={P:count(),B:count(),A:count()},byLeague={},odds={P:0,B:0,A:0}
const details={P:{},B:{},A:{}},called={P:0,B:0,A:0},halt={},fail={}
const keys={P:process.env.PITCHAPI_KEY,B:process.env.BZZOIRO_API_KEY,A:process.env.API_FOOTBALL_KEY||process.env.API_FOOTBALL_API_KEY}
const endpoint={P:'https://api.pitchapi.dev/v1/',B:'https://sports.bzzoiro.com/api/v2/',A:'https://v3.football.api-sports.io/'}
const limits={P:100,B:100,A:100}
const time=x=>typeof x==='string'&&/(Z|[+-]\d\d:\d\d)$/.test(x)?Date.parse(x):NaN
async function get(k,path){
 if(!keys[k]||halt[k]||called[k]>=limits[k])return null
 await wait(k==='A'?6300:175)
 called[k]++
 try{
  const header=k==='B'?{Authorization:'Token '+keys.B}:k==='P'?{'X-API-KEY':keys.P}:{'x-apisports-key':keys.A}
  const r=await fetch(endpoint[k]+path,{headers:{...header,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(7000)})
  if([401,402,403,429].includes(r.status))halt[k]=true
  if(!r.ok)throw Error()
  const b=await r.json()
  if(k==='A'&&Object.keys(b.errors??{}).length){halt.A=true;throw Error()}
  return k==='B'?b:k==='P'?b.data:b.response
 }catch{fail[k]=(fail[k]||0)+1;return null}
}
function record(k,c,fields){
 let n=0
 for(const [i,l] of labels.entries())if(fields[i]){totals[k][l]++;present[k].add(slot+'/'+l);n++}
 byLeague[c][k]+=n
}
const tick=(k,key,n)=>{details[k][key]=(details[k][key]||0)+n}
const identity=(g,h,a,dt,x,y)=>club(h)===club(g.h)&&club(a)===club(g.a)&&dt===g.t&&
 (!g.result||(num(x)===g.result[0]&&num(y)===g.result[1]))
const unique=a=>a.length===1?a[0]:null
const prices=a=>a.length===5&&a.every(v=>num(v)>1)
const playerFields=(k,p,squad)=>{
 const squads=sides.map((s,i)=>p.filter(r=>r.side===i&&r.min>0))
 const enough=both((s,i)=>squads[i].length>=11)&&p.every(r=>r.id!=null)&&new Set(p.map(v=>v.id)).size===p.length
 const onBoth=f=>both((s,i)=>squads[i].some(f))
 const valid=(r,f)=>val(r[f])&&(k!=='B'||r[f]>0)
 const goalies=both((s,i)=>squads[i].some(r=>squad[i]!=null&&r.id===squad[i]&&Number.isFinite(r.gp)&&(k!=='B'||r.gp!==0)))
 for(const [i,v] of squads.entries()){
  if(v.length>=11&&new Set(v.map(r=>r.id).filter(Boolean)).size===v.length)teamCoverage[k].add(slot+'/'+i)
  if(squad[i]!=null&&v.some(r=>r.id===squad[i]&&Number.isFinite(r.gp)&&(k!=='B'||r.gp!==0)))goalCoverage[k].add(slot+'/'+i)
 }
 const active=squads.flat()
 tick(k,'appeared',active.length)
 tick(k,'explicitOrPositiveXG',active.filter(r=>valid(r,'x')).length)
 tick(k,'positiveXG',active.filter(r=>r.x>0).length)
 tick(k,'keeperValues',active.filter(r=>squad[r.side]!=null&&r.id===squad[r.side]&&Number.isFinite(r.gp)&&(k!=='B'||r.gp!==0)).length)
 return [enough,onBoth(r=>valid(r,'x')),onBoth(r=>valid(r,'ot')),goalies]
}
const ps=(r,k)=>num((r.stats??[]).flatMap(g=>Object.values(g.stats??{})).find(a=>a?.key===k)?.stat?.value)
async function pitch(g,c,matches){
 const m=unique(matches.filter(m=>m.id===g.id&&m.home_team?.id===g.home&&m.away_team?.id===g.away&&m.status==='finished'&&time(m.time_utc)===g.t&&num(m.score_home)===g.result[0]&&num(m.score_away)===g.result[1]))
 if(!m||!/^m_[\w-]+$/.test(g.id))return
 const read=path=>get('P','matches/'+g.id+'/'+path)
 const l=await read('lineups'),st=await read('stats'),pl=await read('players'),shots=await read('shots')
 const match=d=>d?.match_id===g.id&&both(s=>d[s+'_team']?.id===g[s])
 const xi=match(l)&&both(s=>l[s]?.confirmed===true&&l[s].starters?.length===11&&new Set(l[s].starters.map(p=>p.player_id).filter(Boolean)).size===11)
 const ids=sides.map(s=>unique((l?.[s]?.starters??[]).filter(p=>p.position_id===11))?.player_id)
 const fields=st?.periods?.find(v=>v.period==='All')?.groups?.flatMap(g=>g.items)??[]
 const metric=(s,k)=>num(fields.find(r=>r.key===k)?.[s])
 const x=match(st)&&both(s=>val(metric(s,'expected_goals')))
 const o=match(st)&&both(s=>val(metric(s,'expected_goals_on_target')??metric(s,'expected_goals_on_target_variant')))
 const people=players(pl).map(r=>({id:r.player?.id,side:sides.findIndex(s=>g[s]===r.team_id),min:ps(r,'minutes_played'),x:ps(r,'expected_goals'),ot:ps(r,'expected_goals_on_target_variant')??ps(r,'expected_goals_on_target'),gp:ps(r,'goals_prevented'),shots:ps(r,'total_shots')}))
 const attempts=Array.isArray(shots)?shots:Array.isArray(shots?.shots)?shots.shots:[]
 const known=attempts.length>0&&new Set(attempts.map(v=>v.id).filter(Boolean)).size===attempts.length&&attempts.every(v=>v.player?.id&&[g.home,g.away].includes(v.team_id)&&val(v.expected_goals))
 const full=known&&match(st)&&both(s=>metric(s,'total_shots')===attempts.filter(v=>v.team_id===g[s]).length)&&attempts.every(v=>people.some(r=>r.id===v.player.id&&r.min>0&&g[sides[r.side]]===v.team_id))
 const gaps=people.filter(p=>p.min>0&&p.x===null&&!ids.includes(p.id)&&p.side>=0)
 tick('P','completeShotCounts',+full)
 tick('P','missingFieldPlayerXG',gaps.length)
 tick('P','noMatchingShotWhenComplete',full?gaps.filter(r=>!attempts.some(v=>v.player.id===r.id)).length:0)
 tick('P','matchingShotWhenComplete',full?gaps.filter(r=>attempts.some(v=>v.player.id===r.id)).length:0)
 record('P',c,[true,xi,x,o,...playerFields('P',people,xi?ids:[]),known])
}
const keeper=p=>['g','gk','goalkeeper','keeper'].includes(norm(p?.position))
async function bzz(g,c,id,events){
 const e=unique(events.filter(v=>(v.league_id??v.league?.id)===id&&Number.isSafeInteger(v.id)&&v.status===(g.result?'finished':'upcoming')&&identity(g,name(v.home_team)??v.home_team_name,name(v.away_team)??v.away_team_name,time(v.event_date),v.home_score,v.away_score)))
 if(!e)return
 const read=path=>get('B','events/'+e.id+'/'+path+'/')
 if(!g.result){
  const q=await read('odds'),ts=time(q?.last_update_at)
  if(q?.event_id===e.id&&ts>0&&ts<=Date.now()&&Date.now()<g.t&&prices(['home_win','draw','away_win','over_25_goals','under_25_goals'].map(k=>q.odds?.[k]))){odds.B++;present.B.add(slot+'/odds')}
  return
 }
 const l=await read('lineups'),st=await read('stats'),pl=await read('player-stats')
 const xi=l?.event_id===e.id&&l?.lineup_status==='confirmed'&&l.beta===false&&both(s=>l.lineups?.[s]?.team_id===e[s+'_team_id']&&l.lineups?.[s]?.players?.length===11&&new Set(l.lineups[s].players.map(p=>p.id??p.player_id).filter(Boolean)).size===11)
 const ids=sides.map(s=>{const p=unique((l?.lineups?.[s]?.players??[]).filter(keeper));return p?.id??p?.player_id})
 tick('B','recognizableStartingKeepers',ids.filter(Boolean).length)
 const metric=(s,k)=>{let v=st?.stats?.[s]?.[k];return v?.estimated===true?null:num(v?.actual??v)}
 const x=st?.event_id===e.id&&st.xg_estimated!==true&&both(s=>(metric(s,'xg')??metric(s,'expected_goals'))>0)
 const o=st?.event_id===e.id&&both(s=>(metric(s,'xgot')??metric(s,'expected_goals_on_target'))>0)
 const people=players(pl).filter(r=>r.event_id===e.id).map(r=>({id:r.player_id,side:sides.findIndex(s=>e[s+'_team_id']===r.team_id),min:num(r.minutes_played),x:num(r.expected_goals),ot:num(r.expected_goals_on_target),gp:num(r.goals_prevented)}))
 const a=Array.isArray(st?.shotmap)?st.shotmap:[],known=st?.event_id===e.id&&a.length>0&&a.every(r=>r.player_id&&typeof r.home==='boolean'&&r.xg_estimated!==true&&st.xg_estimated!==true&&num(r.xg)>0)
 tick('B','completeShotCounts',+(known&&both((s,i)=>metric(s,'total_shots')===a.filter(v=>v.home===!i).length)))
 record('B',c,[true,xi,x,o,...playerFields('B',people,xi?ids:[]),known])
}
async function api(g,c,i){
 const league=apiIds[i]
 const found=await get('A','fixtures?season=2026&league='+league+'&date='+day(g.t))
 const h=unique((found??[]).filter(v=>v.league?.id===league&&v.fixture?.status?.short===(g.result?'FT':'NS')&&identity(g,v.teams?.home?.name,v.teams?.away?.name,time(v.fixture?.date),v.goals?.home,v.goals?.away)))
 if(!Number.isSafeInteger(h?.fixture?.id))return
 const id=h.fixture.id
 if(!g.result){
  const f=await get('A','odds?fixture='+id)
  const yes=f?.some(v=>v.fixture?.id===id&&time(v.update)<=Date.now()&&Date.now()<g.t&&v.bookmakers?.some(b=>{
   const market=(bet,values)=>values.map(k=>b.bets?.find(x=>x.id===bet)?.values.find(x=>x.value===k)?.odd)
   return prices([...market(1,['Home','Draw','Away']),...market(5,['Over 2.5','Under 2.5'])])
  }))
  if(yes){odds.A++;present.A.add(slot+'/odds')}
  return
 }
 const f=(await get('A','fixtures?id='+id))?.find(v=>v.fixture?.id===id)
 const getSide=(field,s)=>f?.[field]?.find(v=>v.team?.id===h.teams[s].id)
 const xi=both(s=>getSide('lineups',s)?.startXI?.length===11&&new Set(getSide('lineups',s).startXI.map(r=>r.player?.id).filter(Boolean)).size===11)
 const metric=(s,k)=>getSide('statistics',s)?.statistics?.find(r=>r.type===k)?.value
 const p=sides.flatMap((s,side)=>(getSide('players',s)?.players??[]).map(r=>({id:r.player?.id,side,min:num(r.statistics?.[0]?.games?.minutes),x:num(r.statistics?.[0]?.expected_goals),ot:num(r.statistics?.[0]?.expected_goals_on_target),gp:num(r.statistics?.[0]?.goals_prevented)})))
 const ids=sides.map(s=>getSide('lineups',s)?.startXI?.find(r=>r.player?.pos==='G')?.player?.id)
 record('A',c,[true,xi,both(s=>val(metric(s,'expected_goals'))),both(s=>val(metric(s,'expected_goals_on_target'))),...playerFields('A',p,xi?ids:[]),false])
}
async function audit(){
 let upcoming=0
 if(keys.A){
  const a=await get('A','status')
  const rem=Number(a?.requests?.limit_day)-Number(a?.requests?.current)
  if(a?.subscription?.plan?.toLowerCase()!=='free'||a?.subscription?.active!==true||!(rem>=41))halt.A=true
  else limits.A=Math.min(100,rem)
 }
 for(const [i,c] of codes.entries()){
  const data=feed.leagues[c]
  const last=data.last.slice(0,2)
  assert.equal(last.length,2)
  assert.ok(last.every(g=>g.result&&g.t<feed.updated))
  const next=data.games.filter(g=>g.status==='not_started'&&!g.void&&!g.result&&g.t>feed.updated).sort((a,b)=>a.t-b.t)[0]
  if(next)upcoming++
  const sample=[...last,...(next?[next]:[])]
  byLeague[c]={P:0,B:0,A:0}
  const p=await get('P','leagues/'+data.source+'/matches?season=2026%2F2027&status=all')
  const leagues=await get('B','leagues/?'+new URLSearchParams({country:regions[i],is_women:'false',limit:200}))
  const id=unique(list(leagues).filter(v=>v.is_women!==true&&leagueNames[c].map(norm).includes(norm(v.name))))?.id
  for(const g of sample){
   slot++
   const safe=async(k,fn)=>{try{await fn()}catch{tick(k,'schemaRejected',1)}}
   const d=day(g.t)
   const events=Number.isSafeInteger(id)?list(await get('B','events/?'+new URLSearchParams({league_id:id,date_from:d,date_to:d,status:g.result?'finished':'upcoming',limit:200}))):[]
   await Promise.all([g.result?safe('P',()=>pitch(g,c,Array.isArray(p)?p:p?.matches??[])):null,safe('B',()=>bzz(g,c,id,events)),keys.A&&!halt.A?safe('A',()=>api(g,c,i)):null])
  }
 }
 console.log('SOURCES denominators',14,labels.length,'odds',upcoming)
 for(const k of ['P','B','A']){
  const status=!keys[k]?'unavailable':halt[k]?'stopped':'measured'
  console.log('SOURCES',k,status,'reads',called[k],'errors',fail[k]??0)
  if(status==='measured'){
   console.log('SOURCES',k,'counts',JSON.stringify(totals[k]),'odds',odds[k],'sum',Object.values(totals[k]).reduce((a,b)=>a+b,0)+odds[k])
   console.log('SOURCES',k,'past by league NL DE EN CH ES IT FR',codes.map(c=>byLeague[c][k]).join(','),'detail',JSON.stringify(details[k]))
  }
 }
 const ranked=['P','B','A'].filter(k=>keys[k]&&!halt[k]&&present[k].size>0).sort((a,b)=>present[b].size-present[a].size)
 console.log('SOURCES aggregate order',ranked.join('>'))
 gains(ranked)
 if(ranked.length>1)gains([...ranked].reverse())
}
await audit().catch(()=>{console.log('SOURCES validation blocked');process.exitCode=1})
