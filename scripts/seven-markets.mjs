import {norm,country,list,leagueNames,matchEvent,timestamp,digest,positive,club} from './seven-cross.mjs'
const hour=3600000,day=24*hour
const num=v=>typeof v==='number'?v:typeof v==='string'&&/^\d+(\.\d+)?$/.test(v.trim())?Number(v):NaN
const complete=a=>a.length===5&&a.every(v=>Number.isFinite(v)&&v>1)
const american=v=>{
 const n=Number(String(v?.close?.odds??v?.odds??v).trim().replace('−','-'))
 return Number.isFinite(n)&&Math.abs(n)>=100?(n>0?1+n/100:1+100/-n):NaN
}
export function espnPrices(offers){
 let partial={}
 for(const [index,o] of (Array.isArray(offers)?offers:[]).entries()){
  if(!o||o.live===true||o.isLive===true)continue
  const m=o.moneyline,t=o.total
  const a=[m?.home??o.homeTeamOdds?.moneyLine,m?.draw??o.drawOdds?.moneyLine,m?.away??o.awayTeamOdds?.moneyLine].map(american)
  if(!a.every(v=>Number.isFinite(v)&&v>1))continue
  const meta={via:'ESPN',book:String(o.provider?.name??o.provider?.id??'').slice(0,60),index}
  if(!partial.market)partial={market:a,...meta}
  const lines=[o.overUnder,t?.over?.close?.line,t?.under?.close?.line,t?.over?.line,t?.under?.line].filter(v=>v!=null)
  if(!lines.length||!lines.every(v=>Number(String(v).trim().replace(/^[ou]\s*/i,''))===2.5))continue
  const market=[...a,american(t?.over?.close?.odds??t?.over?.odds??o.overOdds),american(t?.under?.close?.odds??t?.under?.odds??o.underOdds)]
  if(complete(market))return {market,...meta}
 }
 return partial
}
export function consensus(body,event,at,kick){
 const q=body?.odds,updated=timestamp(body?.last_update_at)
 if(!q||!positive(event?.id)||body.event_id!==event.id||!Number.isFinite(updated)||updated>at||
  at>=kick||at-updated>(kick-at>day?12:4)*hour||body.live===true)return null
 const market=[q.home_win,q.draw,q.away_win,q.over_25_goals,q.under_25_goals].map(num)
 return complete(market)?{market,via:'Bzzoiro',updated,at,quoteId:event.id,proof:digest([event,body])}:null
}
const divisions={nl:'N1',de:'D1',en:'E0',ch:'E1',es:'SP1',it:'I1',fr:'F1'}
const uk=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
const aliases=[['Go Ahead Eagles','Go Ahead'],['PSV Eindhoven','PSV'],['FC Groningen','Groningen'],['PEC Zwolle','Zwolle'],['FC Twente','Twente'],['SC Cambuur','Cambuur'],['Union Berlin','1. FC Union Berlin'],['Borussia Mönchengladbach','Mgladbach'],['SC Freiburg','Freiburg'],['VfB Stuttgart','Stuttgart'],['Brighton & Hove Albion','Brighton'],['Ipswich Town','Ipswich'],['Newcastle United','Newcastle'],['Manchester City','Man City'],['Manchester United','Man United'],['Cardiff City','Cardiff'],['Sheffield United','Sheffield Utd'],['Deportivo A Coruña','La Coruna','Deportivo La Coruna'],['Real Madrid','Real Madrid CF'],['West Ham United','West Ham'],['Wolverhampton Wanderers','Wolves'],['Leeds United','Leeds'],['West Bromwich Albion','West Brom'],['Nottingham Forest','Nottm Forest']].map(g=>g.map(club))
const canon=s=>aliases.find(g=>g.includes(club(s)))?.[0]??club(s)
export function csvQuotes(text,updated,at){
 if(!Number.isFinite(updated)||updated>at||at-updated>72*hour)return []
 const [header,...lines]=text.replace(/^\uFEFF/,'').trim().split(/\r?\n/)
 const columns=header.split(',').map(s=>s.trim().replace(/^"|"$/g,''))
 const fields=['Div','HomeTeam','AwayTeam','Date','Time','AvgH','AvgD','AvgA','Avg>2.5','Avg<2.5']
 if(fields.some(k=>columns.filter(c=>c===k).length!==1))return []
 return lines.flatMap(line=>{
  const parts=line.split(',').map(s=>s.trim().replace(/^"|"$/g,''))
  if(parts.length!==columns.length||parts.some(s=>s.includes('"')))return []
  const row=Object.fromEntries(columns.map((k,i)=>[k,parts[i]]))
  if(row.FTHG||row.FTAG||row.FTR||!row.HomeTeam||!row.AwayTeam)return []
  const market=fields.slice(5).map(k=>num(row[k]))
  return [{div:row.Div,stamp:row.Date+', '+row.Time.padStart(5,'0'),h:row.HomeTeam,a:row.AwayTeam,
   market,updated,at,via:'Football-Data.co.uk',proof:digest([header,line])}]
 })
}
export function csvMatch(rows,code,g){
 const found=rows.filter(q=>q.div===divisions[code]&&q.stamp===uk.format(g.t)&&q.at<g.t&&
  canon(q.h)===canon(g.h)&&canon(q.a)===canon(g.a)&&canon(q.h)!==canon(q.a))
 return found.length===1&&complete(found[0].market)?found[0]:null
}
const csvUrl='https://football-data.co.uk/fixtures.csv'
export function reserveMarkets(key,request=fetch,clock=Date.now){
 let csv,calls=0,halt=false
 const memo=new Map()
 const get=async path=>{
  if(!key||halt||calls>=30)return null
  calls++
  try{
   const r=await request('https://sports.bzzoiro.com/api/v2/'+path,{redirect:'error',cache:'no-store',
    headers:{Authorization:'Token '+key,Accept:'application/json'},signal:AbortSignal.timeout(2400)})
   if([401,402,403,429].includes(r.status))halt=true
   return r.ok?await r.json():null
  }catch{return null}
 }
 const once=path=>{if(!memo.has(path))memo.set(path,get(path));return memo.get(path)}
 const loadCSV=async()=>{
  try{
   const res=await request(csvUrl,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(3000)})
   if(!res.ok)return []
   const updated=Date.parse(res.headers.get('last-modified')),bytes=await res.arrayBuffer()
   if(bytes.byteLength>1500000)return []
   return csvQuotes(new TextDecoder('windows-1252').decode(bytes),updated,clock())
  }catch{return []}
 }
 return async(code,g,espn)=>{
  if(espn?.market?.length===5||!country[code]||!Number.isFinite(g.t)||g.t<=clock())return espn
  csv??=loadCSV()
  const catalogue=list(await once('leagues/?'+new URLSearchParams({country:country[code],is_women:'false',limit:200})))
  const ls=catalogue.filter(v=>positive(v?.id)&&v.is_women!==true&&leagueNames[code].some(k=>norm(k)===norm(v.name)))
  let q
  if(ls.length===1&&clock()<g.t){
   const id=ls[0].id,date=new Date(g.t).toISOString().slice(0,10)
   const events=list(await once('events/?'+new URLSearchParams({league_id:id,date_from:date,date_to:date,status:'upcoming',limit:200})))
   const candidates=events.map(v=>({...v,
    home_team:canon(v.home_team?.name??v.home_team_name??v.home_team),
    away_team:canon(v.away_team?.name??v.away_team_name??v.away_team)}))
   const e=matchEvent({...g,h:canon(g.h),a:canon(g.a)},code,candidates,id)
   if(e&&events.filter(v=>v?.id===e.id).length===1&&clock()<g.t){
    const body=await get('events/'+e.id+'/odds/')
    q=consensus(body,e,clock(),g.t)
   }
  }
  q??=csvMatch(await csv,code,g)
  if(!q||clock()>=g.t)return espn
  return {...espn,...q,date:g.t,url:q.via==='Bzzoiro'?'https://sports.bzzoiro.com/api/v2/events/'+q.quoteId+'/odds/':csvUrl,
   book:undefined,index:undefined,espnAt:espn?.at}
 }
}
