// Diagnostic adapter only; never imported by the live publisher.
import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {marketParams,choose} from '../seven-core.mjs'
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
const norm=x=>String(x??'').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().replace(/[^a-z0-9]/g,'')
const name=x=>typeof x==='string'?x:x?.name
const aliases=[['AZ Alkmaar','AZ'],['NEC Nijmegen','NEC'],['PSV Eindhoven','PSV'],['FC Twente','Twente'],['Cambuur','SC Cambuur'],['Werder Bremen','SV Werder Bremen'],['Bayer Leverkusen','Bayer 04 Leverkusen'],['Willem II','Willem 2','Willem II Tilburg'],['Telstar','SC Telstar'],['Sevilla','Sevilla FC'],['Racing Santander','Racing de Santander','Real Racing Club'],['Barcelona','FC Barcelona'],['Real Sociedad','Real Sociedad de Fútbol'],['Bayern München','Bayern Munich','FC Bayern München'],['Athletic Bilbao','Athletic Club'],['Inter','Inter Milan','Internazionale'],['Milan','AC Milan'],['Celta Vigo','Celta de Vigo'],['Atlético Madrid','Atletico de Madrid'],['Paris Saint-Germain','PSG']].map(g=>g.map(norm))
const club=x=>aliases.find(g=>g.includes(norm(x)))?.[0]??norm(x)
const leagueNames={nl:['Eredivisie'],de:['Bundesliga'],en:['Premier League'],ch:['Championship','EFL Championship'],es:['La Liga','LaLiga'],it:['Serie A'],fr:['Ligue 1']}
const validPrice=x=>typeof x==='number'&&Number.isFinite(x)&&x>1
const timestamp=x=>typeof x==='string'&&/(Z|[+-]\d\d:\d\d)$/.test(x)?Date.parse(x):NaN
export function matchEvent(g,league,items,verifiedLeagueId=null){
 const hits=items.filter(e=>Number.isSafeInteger(e.id)&&timestamp(e.event_date)===g.t&&
 ['upcoming','notstarted','not_started'].includes(e.status)&&
 (verifiedLeagueId!==null ? (e.league_id??e.league?.id)===verifiedLeagueId : leagueNames[league]?.some(l=>norm(l)===norm(name(e.league)??e.league_name)))&&
 club(name(e.home_team)??e.home_team_name)===club(g.h)&&club(name(e.away_team)??e.away_team_name)===club(g.a))
 return hits.length===1?hits[0]:null
}
export function normalizeOdds(g,e,p,at){
 const t=timestamp(p?.last_update_at)
 if(!e||p?.event_id!==e.id||!Number.isSafeInteger(at)||!Number.isFinite(t)||t>at||at>=g.t||t>=g.t)return null
 const market=['home_win','draw','away_win','over_25_goals','under_25_goals'].map(k=>p.odds?.[k])
 if(!market.every(validPrice))return null
 const rates=marketParams(market)
 if(!rates?.every(Number.isFinite))return null
 return {source:'Bzzoiro',eventId:e.id,at,sourceAt:t,hash:digest(p),market,rates}
}
// Existing prices always win; never merge different bookmakers' individual markets.
export function chooseMarket(primary,reserve){
 return Array.isArray(primary?.market)&&primary.market.length===5&&primary.market.every(validPrice)?primary:reserve
}
// Null is not zero. A zero from a default-filled player counter needs independent proof.
export function observedPlayerMetric(v,zeroVerified=false){
 return typeof v==='number'&&Number.isFinite(v)&&(v!==0||zeroVerified)?v:null
}
// Recheck incomplete cached records, but never overwrite an existing valid measurement.
export function mergeMissing(old,newer){
 return old.map((v,i)=>typeof v==='number'&&Number.isFinite(v)?v:typeof newer[i]==='number'&&Number.isFinite(newer[i])?newer[i]:null)
}
function test(){
 const t=Date.parse('2026-12-20T14:00:00Z'),at=t-3600000
 const g={h:'AZ Alkmaar',a:'NEC Nijmegen',t}
 const e={id:1,event_date:new Date(t).toISOString(),status:'notstarted',league:{name:'Eredivisie'},home_team:{name:'AZ'},away_team:{name:'NEC'}}
 const p={event_id:1,last_update_at:new Date(at-60000).toISOString(),odds:{home_win:2,draw:3.5,away_win:4,over_25_goals:1.9,under_25_goals:2}}
 assert.equal(matchEvent(g,'nl',[e]),e)
 assert.equal(matchEvent(g,'nl',[e],99),null)
 assert.equal(matchEvent(g,'nl',[{...e,league_id:99}],99)?.id,e.id)
 assert.equal(matchEvent(g,'nl',[{...e,league_id:98}],99),null)
 assert.equal(matchEvent(g,'nl',[e,e]),null)
 assert.equal(matchEvent(g,'de',[e]),null)
 assert.equal(matchEvent(g,'nl',[{...e,event_date:new Date(t+60000).toISOString()}]),null)
 assert.equal(matchEvent(g,'nl',[{...e,home_team:e.away_team,away_team:e.home_team}]),null)
 assert.equal(matchEvent(g,'nl',[{...e,status:'finished'}]),null)
 const r=normalizeOdds(g,e,p,at);assert.ok(r);assert.ok(choose(r.rates))
 assert.equal(normalizeOdds(g,e,p,t),null)
 assert.equal(normalizeOdds(g,e,{...p,event_id:2},at),null)
 assert.equal(normalizeOdds(g,e,{...p,last_update_at:null},at),null)
 assert.equal(normalizeOdds(g,e,{...p,last_update_at:new Date(at+1000).toISOString()},at),null)
 assert.equal(normalizeOdds(g,e,{...p,odds:{...p.odds,under_25_goals:null}},at),null)
 assert.equal(normalizeOdds(g,e,{...p,odds:{...p.odds,home_win:'2'}},at),null)
 assert.equal(chooseMarket({market:[2,3,4,2,2]},r).market[0],2)
 assert.equal(chooseMarket({market:[2,3,4]},r),r)
 assert.equal(observedPlayerMetric(0),null);assert.equal(observedPlayerMetric(0,true),0)
 assert.equal(observedPlayerMetric(null),null);assert.equal(observedPlayerMetric(-.3),-.3)
 assert.deepEqual(mergeMissing([0,null,1],[9,2,3]),[0,2,1])
 console.log('PASS 23 local assertions (identity, time, complete odds, primary priority, zeros, cache merge)')
}
async function probe(){
 const key=process.env.BZZOIRO_API_KEY;if(!key)throw Error('Missing secret')
 const state=JSON.parse(await readFile('seven.json','utf8')), now=Date.now()
 let count=0,halt=false
 async function get(path){
  if(halt||count>=30)return null
  count++
  try{
   const res=await fetch('https://sports.bzzoiro.com/api/v2/'+path,{headers:{Authorization:'Token '+key,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(10000)})
   if([401,403,429].includes(res.status))halt=true
   if(!res.ok){console.log('HTTP',res.status);return null}
   return await res.json()
  }catch(e){console.log('Network failure',e.name);return null}
 }
 const totals={sample:0,matched:0,complete:0,model8:0}
 const countries={nl:'Netherlands',de:'Germany',en:'England',ch:'England',es:'Spain',it:'Italy',fr:'France'},catalogues=new Map()
 for(const [league,p] of Object.entries(state.leagues)){
  const upcoming=p.games.filter(g=>g.t>now&&!g.void&&g.status==='not_started'&&g.odds!==5).sort((a,b)=>a.t-b.t)
  // Two missing-market fixtures per competition; 24 calls maximum for six populated leagues.
  const sample=upcoming.slice(0,2),s={sample:sample.length,matched:0,complete:0,model8:0}
  if(sample.length){
   const country=countries[league]
   if(!catalogues.has(country)){
    const q=new URLSearchParams({country,is_women:'false',limit:'200'})
    const response=await get('leagues/?'+q)
    catalogues.set(country,Array.isArray(response)?response:response?.results??[])
   }
   const rows=catalogues.get(country),ls=rows.filter(l=>leagueNames[league].some(n=>norm(n)===norm(l.name))&&Number.isSafeInteger(l.id))
   console.log(league,'league matches',ls.length)
   const id=ls.length===1?ls[0].id:null
   const dates=sample.map(g=>new Date(g.t).toISOString().slice(0,10)).sort()
   const query=new URLSearchParams({league_id:String(id),date_from:dates[0],date_to:dates.at(-1),status:'upcoming',limit:'200'})
   const list=id===null?null:await get('events/?'+query)
   const events=Array.isArray(list)?list:list?.results??[]
   console.log(league,'event rows',events.length,'shape',Object.keys(events[0]??{}).join(','))
  for(const g of sample){
   const e=id===null?null:matchEvent(g,league,events,id)
   if(!e){const byTime=events.filter(e=>timestamp(e.event_date)===g.t);console.log(league,'time matches',byTime.length,'home matches',byTime.filter(e=>club(name(e.home_team)??e.home_team_name)===club(g.h)).length,'away matches',byTime.filter(e=>club(name(e.away_team)??e.away_team_name)===club(g.a)).length)}
   if(!e){console.log(league,'identity not verified');continue}
   s.matched++
   const payload=await get('events/'+e.id+'/odds/')
   const candidate=normalizeOdds(g,e,payload,Date.now())
   if(candidate){s.complete++;if(choose(candidate.rates))s.model8++}
  }
  }
  for(const k in s)totals[k]+=s[k]
  console.log(league,JSON.stringify(s))
 }
 console.log('TOTAL',JSON.stringify(totals),'requests',count,'read-only; no forecast persisted')
}
test()
if(process.argv.includes('--probe'))await probe()
