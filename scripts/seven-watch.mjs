// Plan from kickoff, not from the scheduler's arrival time. All times in ms.
const minute=60000
export function nextCheck(g,now){
 if(g.void||g.result||g.status!=='not_started'||!Number.isSafeInteger(g.t)||now>=g.t)return Infinity
 const last=g.xiChecks?.at(-1)
 const target=g.t-30*minute
 if(!last)return Math.max(now,g.t-60*minute)
 // Allow one new double check before kickoff when an older release left gaps.
 if(last.status==='ok'&&last.phase==='final'&&last.coverage&&!last.fieldMethod)return now
 // A repaired reference can unlock M7 only with a fresh pre-kickoff double check.
 if(last.status==='ok'&&last.phase==='final'&&last.historyGaps&&g.historyGaps&&
  Object.entries(last.historyGaps).some(([c,gaps])=>{
   const unresolved6=!g.locked?.['6'+c],unresolved7=!g.locked?.['7'+c]
   const needed=unresolved6||unresolved7?['players','xg']:[]
   if(unresolved7)needed.push('keeper7')
   return needed.some(key=>gaps.some(s=>s[key])&&!g.historyGaps[c]?.some(s=>s[key]))
  }))return now
 if(last.status==='ok')return last.phase==='early'||last.at<target?Math.max(now,target):Infinity
 // A previous run's failure may be retried, but not repeatedly within seconds.
 const due=last.at+5*minute
 return Math.max(now,last.at<target?Math.min(due,target):due)
}
export function identify(rows,g){
 if(!Array.isArray(rows))return null
 const hits=rows.filter(m=>m.id===g.id)
 const m=hits[0]
 return hits.length===1&&m.status==='not_started'&&Date.parse(m.time_utc)===g.t&&
  m.home_team?.id===g.home&&m.away_team?.id===g.away?m:null
}
export async function watch(entries,{clock=Date.now,sleep,remaining,calendar,read,prepare,save,flush,until}){
 const stopped=new Set(),deferred=new Map()
 const target=e=>e.g.t-30*minute
 const scheduled=(e,now)=>Math.max(nextCheck(e.g,now),deferred.get(e)??0)
 // The first check in the final window needs two calendars and two XI reads.
 // An unconfirmed retry in another league must not use that last block of four.
 const pending=(e,now)=>target(e)<=until&&Number.isFinite(nextCheck(e.g,now))&&
  !e.g.xiChecks?.some(a=>a.checks?.[0]?.at>=target(e))
 const priority=(e,now)=>pending(e,now)&&now>=target(e)
 const active=()=>entries.filter(e=>!stopped.has(e))
 while(remaining()>=4){
  const now=clock()
  const plan=active().map(e=>({e,due:scheduled(e,now)})).filter(({e,due})=>due<e.g.t&&due<=until)
  // Group slightly staggered retries without bringing a read forward.
  for(const p of plan){
   const last=p.e.g.xiChecks?.at(-1)
   if(!last||last.status==='ok'||p.due===target(p.e)||p.due>=p.e.g.t-60000)continue
   const candidates=plan.filter(q=>q.e.league===p.e.league&&q.e.g.t===p.e.g.t&&
    q.due>p.due&&q.due<=now+20000&&q.due<=p.due+20000&&q.due<p.e.g.t-60000&&
    q.due<=last.at+5*minute+20000)
   if(candidates.length)p.due=Math.max(...candidates.map(q=>q.due))
  }
  const next=Math.min(...plan.map(p=>p.due))
  if(!Number.isFinite(next)||next>now+30*minute)return
  if(next>now){await sleep(next-now);continue}
  if(clock()>until)return
  // One pair of status checks per league and pass, shared by simultaneous games.
  const ready=plan.filter(p=>p.due<=now).map(p=>p.e)
   .sort((a,b)=>Number(priority(b,now))-Number(priority(a,now))||target(a)-target(b))
  const due=[]
  let available=remaining()
  const reserved=active().filter(e=>pending(e,now)&&target(e)>now)
  // Reserve two follow-ups after T-30 for concurrent fixtures. Only defer
  // repeat early reads. Keep the first early read and urgent checks intact.
  const groups=new Map()
  for(const item of reserved){
   const key=JSON.stringify([item.league,item.g.t])
   groups.set(key,(groups.get(key)||0)+1)
  }
  const reserve=[...groups.values()].reduce((total,n)=>total+(n>1?3*(2+2*n):4),0)
  // Schedule urgent checks first. A group in one league shares its two calendar reads.
  for(const e of ready){
   const cost=due.some(q=>q.league===e.league)?2:4
   if(now<target(e)&&e.g.xiChecks?.length&&reserved.includes(e)&&
      groups.get(JSON.stringify([e.league,e.g.t]))>1&&available-cost<reserve){
    deferred.set(e,target(e))
    continue
   }
   if(!priority(e,now)&&reserved.length&&available-cost<4*reserved.length){
    deferred.set(e,Math.min(...reserved.map(target)))
    continue
   }
   if(available>=cost){available-=cost;due.push(e)}
  }
  if(!due.length)continue
  let dirty=false
  for(const league of new Set(due.map(e=>e.league))){
   const group=due.filter(e=>e.league===league)
   if(remaining()<4)break
   const before=await calendar(league)
   const results=[],eventLists=[new Map(),new Map()]
   for(const e of group){
    const g=e.g,m=identify(before?.rows,g)
    if(!m||clock()>=g.t){stopped.add(e);continue}
    if(remaining()<3)break
    const early=clock()<g.t-30*minute
    const {audit,sheet,tentative}=await read(m,league,eventLists)
    if(clock()>=g.t){stopped.add(e);continue}
    if(['identity','budget','http_401','http_403','http_429'].includes(audit.status))stopped.add(e)
    results.push({e,audit,sheet,early,tentative})
   }
   if(!results.length)continue
   if(prepare)await Promise.all(results.map(async({e,audit,sheet,early})=>{
    if(!early&&sheet&&audit.status==='ok'&&clock()<e.g.t)await prepare(e,sheet)
   }))
   const after=await calendar(league)
   for(const {e,audit,sheet,early,tentative} of results){
    const g=e.g
    if(!identify(after?.rows,g)||clock()>=g.t){stopped.add(e);continue}
    // An early confirmation can be displayed but cannot enter the ranking.
    const final=!early&&audit.status==='ok'&&sheet&&audit.checks.length===2&&
     audit.checks.every(c=>c.status==='ok'&&c.at>=g.t-30*minute&&c.at<g.t)
    const phase=final?'final':early?'early':'check'
    const proof=[before,after].map(({at,hash})=>({at,hash}))
    await save(e,{...audit,phase,proof},final?sheet:null,early&&sheet?sheet:tentative)
    dirty=true
   }
  }
  if(dirty)await flush()
  if(!dirty&&remaining()<4)return
 }
}
