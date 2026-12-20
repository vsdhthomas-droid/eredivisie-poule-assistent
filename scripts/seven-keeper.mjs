// Model 5 only. A derived zero never replaces a measurement in the player cache.
export const rule5='full-match-zero-1'
const teams=m=>[m.h,m.a]
function candidate(m,d,i){
 const id=teams(m)[i],opponent=1-i
 const players=d?.p?.v?.filter(p=>p[1]===id)
 return m.g?.[opponent]===0 && d?.s?.v?.[opponent]?.[1]===0 &&
  players?.length>=11 && players.every(p=>p[6]==null) &&
  players.some(p=>p[2]===90)
}

// Only the historical starting keeper and possible replacement keepers are needed.
function keepers(side){
 if(side?.confirmed!==true||![undefined,null,'','standard'].includes(side.lineup_type)||
   !Array.isArray(side.starters)||side.starters.length!==11)return null
 if(side.starters.some(p=>!p?.player_id)||new Set(side.starters.map(p=>p.player_id)).size!==11)return null
 const first=side.starters.filter(p=>p.position_id===11)
 if(first.length!==1||!first[0].player_id||first[0].subbed_out||first[0].sub_out_minute>0)return null
 const bench=side.substitutes??side.bench??side.subs
 if(!Array.isArray(bench))return null
 const subs=bench.filter(p=>p.position_id===0)
 if(subs.some(p=>!p.player_id||p.subbed_in||p.sub_in_minute>0))return null
 return {starter:first[0].player_id,reserves:subs.map(p=>p.player_id)}
}

export async function collectKeeperProof(rows,cache,read,retry=false){
 let retried=0
 let queried=0,failed=0,verified=0,noBench=0,unverified=0
 for(const m of rows){
  const d=cache[m.id]
  if(!d||!/^m_[\w-]+$/.test(m.id)||![0,1].some(i=>candidate(m,d,i)))continue
  if(d.xi5){
   // A previous response may have lacked a confirmed bench. Never replace valid proof.
   if(!retry||retried>=2||[0,1].some(i=>zeroEvidence(m,d,i))||
      Date.now()-d.xi5.at<72*3600000||![0,1].some(i=>candidate(m,d,i)&&!d.xi5.sides?.[i]))continue
   retried++
  }
  try{
   queried++
   const {data,at,hash}=await read('matches/'+m.id+'/lineups')
   if(data?.match_id!==m.id||data.home_team?.id!==m.h||data.away_team?.id!==m.a||
     !Number.isSafeInteger(at)||at<=m.t||!/^[a-f0-9]{64}$/.test(hash)){failed++;continue}
   const sides=[data.home,data.away]
   d.xi5={at,hash,teams:teams(m),sides:sides.map(keepers)}
   sides.forEach((s,i)=>{
    if(!candidate(m,d,i))return
    if(zeroEvidence(m,d,i))verified++
    else if(!Array.isArray(s?.substitutes??s?.bench??s?.subs))noBench++
    else unverified++
   })
  }catch(e){
   if(e.message==='budget')break
   if(++failed>=10)break
  }
 }
 return {queried,failed,verified,noBench,unverified,retried}
}

export function zeroEvidence(m,d,i){
 const sheet=d?.xi5,side=sheet?.sides?.[i],id=teams(m)[i]
 if(!side||!candidate(m,d,i)||sheet.teams?.[i]!==id||sheet.teams?.[1-i]!==teams(m)[1-i])return null
 const players=d.p.v.filter(p=>p[1]===id)
 const keeper=players.find(p=>p[0]===side.starter)
 if(keeper?.[2]!==90||players.some(p=>side.reserves.includes(p[0])&&p[2]>0))return null
 return {rule:rule5,player:side.starter,minutes:90,at:sheet.at,hash:sheet.hash}
}
