// Prospective only. No imports from this file in the application or ranking.
import {choose,fieldWindow,noShot,size} from '../seven-core.mjs'
import {validCrossXI,completed} from '../seven-ranking.mjs'
import {recorded} from '../seven-standings.mjs'
import {lineupPoints} from '../lineup-model.mjs'
const finite=Number.isFinite
const sum=v=>v.reduce((a,b)=>a+b,0)
const clamp=(v,l,h)=>Math.max(l,Math.min(v,h))
const rule='xi-minutes-1'
function squad(items,xi,team,recovery,source){
 if(!items?.length||items.length!==15||new Set(items.map(x=>x.r.id)).size!==15)return
 const pool=new Map()
 let minutes=0,stops=0,teamX=0
 const {rows}=fieldWindow(items,xi,recovery??{})
 for(const {r,i,w} of rows){
  if(!(r.t<source&&r.x?.every(finite)&&r.players&&[r.h,r.a][i]===team))return
  const factor=w*rows.length
  teamX+=r.x[i]*w
  const seen=new Set()
  for(const p of r.players){
   if(p[1]!==team)continue
   if(!p[0]||seen.has(p[0])||!(p[2]>0&&p[2]<=120))return
   seen.add(p[0])
   const units=factor*p[2]/90
   // Individual keeper observations must be measured and identify this keeper.
   const patch=r.keeperProof?.values?.find(q=>q[0]===p[0]&&q[1]===team&&q[2]===p[2])
   const measured=p[6]??(r.keeperProof?.at<=source?patch?.[3]:null)
   if(p[0]===xi[0]){
    if(finite(measured)){minutes+=units;stops+=factor*measured}
    continue
   }
   if(finite(measured)||r.zero5?.[i]?.player===p[0])continue
   const x=p[3]??(noShot(p)?0:null)
   if(!finite(x)||x<0){
    // Missing minutes would selectively remove unproductive appearances.
    if(xi.includes(p[0]))return
    continue
   }
   const a=pool.get(p[0])??{x:0,m:0}
   a.x+=factor*x;a.m+=units;pool.set(p[0],a)
  }
 }
 if(!minutes||pool.size<10||xi.slice(1).some(id=>!pool.has(id)))return
 // Equivalent to three full matches at the club's field-player mean.
 const all=[...pool.values()],total=sum(all.map(p=>p.m))
 const mean=sum(all.map(p=>p.x))/total
 if(!(mean>0&&teamX>0))return
 const rate=p=>(p.x+3*mean)/(p.m+3)
 const typical=10*sum(all.map(p=>p.m*rate(p)))/total
 const starting=sum(xi.slice(1).map(id=>rate(pool.get(id))))
 return {ratio:starting/typical,stop:clamp(.5*stops/(minutes+6),-.35,.35)}
}
function baseline(items){
 if(!items?.length)return
 let goals=0,against=0,stop=0
 for(const {r,i,w} of items){
  if(!r.x?.every(finite))return
  goals+=w*r.x[i];against+=w*r.x[1-i]
  const zero=r.zero5?.[i]?.minutes===90&&r.g?.[1-i]===0&&r.ot?.[1-i]===0
  stop+=w*(r.keepers?.[i]??(zero?0:NaN))
 }
 return {goals,against,stop:finite(stop)?clamp(.5*stop,-.35,.35):null}
}
export function trial({g,contexts,league},audit,proof,clock=Date.now){
 const sheet=proof?.details?.sheet,source=Math.max(proof?.observed??0,sheet?.at??0,sheet?.recovery?.at??0,...(audit.proof??[]).map(p=>p.at))
 const now=clock()
 if(!Number.isSafeInteger(source)||!Number.isSafeInteger(now)||!sheet||!league||!g.id||g.result||g.void||g.status!=='not_started'||!(now<g.t&&source<=now)||
    audit.verification!=='consensus-v1'||!validCrossXI(g,audit,source)||proof.input!==audit.input||
    !audit.checks.every(c=>c.cross.provider==='bzz+espn'||c.sides?.every(v=>v.confirmed===true))||
    sheet.xi?.length!==2||sheet.xi.some(x=>x.length!==11||x.some(id=>!id))||new Set(sheet.xi.flat()).size!==22)return
 const ids=[g.home,g.away],variants={},profiles=new Map()
 const list=ctx=>ids.map((id,i)=>ctx.sets.get(ctx.lookup(id,i)))
 for(const ctx of contexts){
  const c=ctx.c
  if(size(c)<10||!audit.added?.some(k=>k==='6'+c||k==='7'+c))continue
  const ref=recorded(g,'4'+c)
  if(!ref||ref.at>now||!ctx.x?.mu?.every(finite))continue
  const window=c.endsWith('10')?c[0]+'15':c
  const longer=contexts.find(v=>v.c===window)
  if(!longer)continue
  if(!profiles.has(window))profiles.set(window,list(longer).map((rows,i)=>squad(rows,sheet.xi[i],ids[i],sheet.recovery,source)))
  const players=profiles.get(window),sets=list(ctx)
  if(!players.every(Boolean)||sets.some(v=>v?.length!==size(c)||v.some(({r})=>!(r.t<source))))continue
  const team=sets.map(baseline)
  if(!team.every(Boolean))continue
  for(const n of [6,7]){
   const k=n+c,original=recorded(g,k)
   if(!original||original.input!==proof.input||original.at>now||original.source>source||!audit.added.includes(k))continue
   if(n===7&&team.some(v=>!finite(v.stop)))continue
   const r=players.map((v,i)=>{
    const other=1-i
    // Use observed team defence. Full-match xGA is not an individual on-pitch metric.
    const home=c[0]==='A'?2*ctx.x.mu[i]/sum(ctx.x.mu):1
    const base=home*(team[i].goals*v.ratio+team[other].against)/2
    const x=n===6?base-players[other].stop:
     ref.r[i]*v.ratio-(players[other].stop-team[other].stop)
    return +clamp(x,.05,8).toFixed(7)
   })
   if(!r.every(finite)||clock()>=g.t)return
   const pick=choose(r)
   variants[k]={r,b:pick.best.slice(0,2),e:pick.exact.slice(0,2),cells:pick.cells,ref:ref.input}
  }
 }
 const at=clock()
 if(!Number.isSafeInteger(at)||at>=g.t||at<now||!Object.keys(variants).length)return
 return {rule,league,id:g.id,t:g.t,at,source,input:proof.input,variants}
}
// Compare only the originally frozen intersection. Never reconstruct a pick from a result.
export function evaluateTrial(entries,pools,k,method='b',now=Date.now()){
 if(!['b','e'].includes(method)||!/^([67])([AT])(10|15|W)$/.test(k))throw Error('Unknown trial selection')
 const seen=new Set(),rows=[]
 for(const x of entries){
  const matches=pools[x.league]?.games.filter(g=>g.id===x.id&&g.t===x.t&&!g.void)
  if(matches?.length!==1)continue
  const g=matches[0],v=x.variants?.[k],id=JSON.stringify([x.league,x.id,x.t])
  const base=recorded(g,'4'+k.slice(1)),old=recorded(g,k)
  if(!completed(g,now)||!v||!Number.isSafeInteger(x.at)||!Number.isSafeInteger(x.source)||x.rule!==rule||!base||!old||base.input!==v.ref||old.input!==x.input||
    !(x.source<=x.at&&x.at<x.t&&x.at>=old.at&&x.at>=base.at)||seen.has(id))continue
  const picks=[v,old,base].map(q=>q[method])
  if(!picks.every(p=>p?.length===2&&p.every(i=>Number.isInteger(i)&&i>=0&&i<=5)))continue
  seen.add(id)
  rows.push(picks.map(([a,b])=>({pts:lineupPoints(5,a,b,...g.result),draw:a===b})))
 }
 if(!rows.length)return null
 const summary=rows[0].map((_,i)=>({points:sum(rows.map(r=>r[i].pts)),exact:rows.filter(r=>r[i].pts===10).length,draws:rows.filter(r=>r[i].draw).length}))
 const margins=[1,2].map(i=>{
  const diff=rows.map(r=>r[0].pts-r[i].pts)
  return {gain:sum(diff),withoutBest:rows.length>1?sum(diff)-Math.max(...diff):null}
 })
 return {n:rows.length,trial:summary[0],original:summary[1],m4:summary[2],versusOriginal:margins[0],versusM4:margins[1]}
}
