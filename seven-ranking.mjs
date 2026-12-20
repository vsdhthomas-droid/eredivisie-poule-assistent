import {keys} from './seven-core.mjs'
import {lineupPoints} from './lineup-model.mjs'

const score=(p,max=Infinity)=>Array.isArray(p)&&p.length===2&&p.every(n=>Number.isSafeInteger(n)&&n>=0&&n<=max)
const stamp=t=>Number.isSafeInteger(t)&&t>0
const hash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s)
function validConsensus(g,a,source,early=false){
 if(a.phase!==(early?'early':'final')||a.status!=='ok'||a.checks?.length!==2||a.proof?.length!==2||
  !stamp(source)||source>=g.t)return false
 const [first,second]=a.checks,[before,after]=a.proof
 if(![before,after].every(v=>stamp(v?.at)&&hash(v.hash))||before.at>first?.at||
    after.at>source||after.at<second?.cross?.at)return false
 return a.checks.every(c=>{
  const z=c?.cross,pair=z?.provider
  const n=pair==='bzz+espn'?2:1
  if(!['pitch+bzz','pitch+espn','bzz+espn'].includes(pair)||c.status!=='ok'||!stamp(c.at)||c.at<g.t-(early?3600000:1800000)||
    !hash(c.hash)||!stamp(z.at)||z.at<c.at||z.at>source||z.confirmed!==true||
    z.matched!==22||z.keepers!==2||!hash(z.mapping)||!Array.isArray(z.events)||z.events.length!==n||
    !Array.isArray(z.times)||z.times.length!==n||!z.times.every(t=>stamp(t)&&t>=c.at&&t<=z.at)||
    !z.events.every(stamp)||![z.hashes,z.eventHashes].every(v=>Array.isArray(v)&&v.length===n&&v.every(hash)))return false
  return n===2||c.sides?.length===2&&c.sides.every(s=>s.n===11&&s.keepers===1&&
   (s.confirmed===true?[null,'','standard'].includes(s.label):s.confirmed===false&&s.label==='predicted'))
 })&&first.cross.at<second.at&&first.cross.mapping===second.cross.mapping&&first.cross.provider===second.cross.provider&&
 first.cross.events.every((v,i)=>v===second.cross.events[i])
}
// The display can bridge a late final check. This predicate never authorizes a lock.
export function earlyChoice(g,k,now=Date.now()){
 const v=g.preview?.[k],a=g.xiChecks?.at(-1),source=a?.proof?.[1]?.at
 if(!/^[67](A|T)(5|10|15|W)$/.test(k)||!v?.provisional||!v.early||!stamp(g.t)||g.t<=now||
    g.status!=='not_started'||g.void||g.result||g.locked?.[k]||a?.verification!=='consensus-v1'||
    !Array.isArray(v.r)||v.r.length!==2||!v.r.every(Number.isFinite)||!(source<=now)||
    !validConsensus(g,a,source,true)||a.checks[0].at>=g.t-1800000||
    !a.checks.every(c=>c.cross.provider==='bzz+espn'||c.sides?.every(v=>v.confirmed===true)))return null
 return v
}
export function validCrossXI(g,a,source){
 if(a?.verification==='consensus-v1')return validConsensus(g,a,source)
 if(a?.verification!=='cross-v1'||a.phase!=='final'||a.status!=='ok'||a.checks?.length!==2||
    !stamp(source)||source>=g.t||a.proof?.length!==2)return false
 const [first,second]=a.checks
 const [before,after]=a.proof
 if(![before,after].every(p=>stamp(p?.at)&&hash(p.hash))||before.at>first?.at||
    after.at>source||after.at<second?.cross?.at)return false
 return a.checks.every(c=>{
  const z=c?.cross
  return c?.status==='ok'&&c.pitchStatus==='unconfirmed'&&hash(c.hash)&&stamp(c.at)&&
   c.at>=g.t-1800000&&c.sides?.length===2&&c.sides.every(s=>s?.n===11&&s.keepers===1&&
    (s.confirmed===true?[null,'','standard'].includes(s.label):s.confirmed===false&&s.label==='predicted'))&&
   c.sides.some(s=>!s.confirmed)&&z?.provider==='bzzoiro'&&z.confirmed===true&&
   z.keepers===2&&z.matched===22&&stamp(z.at)&&z.at>=c.at&&z.at<=source&&
   stamp(z.event)&&stamp(z.league)&&hash(z.hash)&&hash(z.mapping)&&hash(z.eventHash)
 })&&first.cross.at<second.at&&first.cross.event===second.cross.event&&
  first.cross.league===second.cross.league&&first.cross.mapping===second.cross.mapping
}
export function lock(g,k){
 const q=g.locked?.[k]
 if(!q||q.provisional||!stamp(g.t)||!stamp(q.source)||!stamp(q.at)||q.source>q.at||q.at>=g.t||g.t-q.at>86400000)return null
 if(!score(q.b,5)||!score(q.e,5)||!hash(q.input)||!Array.isArray(q.r)||q.r.length!==(k==='8'?6:2)||!q.r.every(Number.isFinite))return null
 if(/^[67]/.test(k)){
  // A later poll can fail. The two confirmations leading to this lock are decisive.
  if(q.rules==='2.1.8'&&q.verification!=='consensus-v1')return null
  if(q.verification!=null){
   if(q.rules==='2.1.8'&&!g.xiChecks?.some(a=>a.verification==='consensus-v1'&&a.input===q.input&&
     a.added?.includes(k)&&validConsensus(g,a,q.source)&&a.checks.every(c=>Number.isSafeInteger(c.cross.shirts)&&
       c.cross.shirts>=0&&c.cross.shirts<=22&&c.cross.shirts===a.checks[0].cross.shirts)))return null
   if(['2.1.7','2.1.8'].includes(q.rules)&&!g.xiChecks?.some(a=>a.verification==='consensus-v1'&&a.input===q.input&&
     a.added?.includes(k)&&validConsensus(g,a,q.source)&&a.checks.every(c=>c.cross.provider==='bzz+espn'||
       c.sides?.every(v=>v.confirmed===true))))return null
   if(!['cross-v1','consensus-v1'].includes(q.verification)||!g.xiChecks?.some(a=>a.verification===q.verification&&a.added?.includes(k)&&a.input===q.input&&validCrossXI(g,a,q.source)))return null
   return q
  }
  const proof=g.xiChecks?.some(a=>!a.verification&&a.status==='ok'&&a.added?.includes(k)&&a.checks?.length===2&&
    a.checks.every(c=>c.status==='ok'&&hash(c.hash)&&stamp(c.at)&&c.at<=q.source&&g.t-c.at<=35*60000&&
     c.sides?.length===2&&c.sides.every(s=>s.confirmed===true&&s.n===11&&s.keepers===1)))
  if(!proof)return null
 }
 return q
}
export const completed=(g,now=Date.now())=>!!g.id&&!g.void&&g.status==='finished'&&stamp(g.t)&&g.t<now&&score(g.result)
const strict=(g,k)=>{const q=lock(g,k);return q&&!q.estimate}
export const covered=g=>keys.every(k=>strict(g,k))
export const eligible=(g,now=Date.now())=>completed(g,now)&&covered(g)
export const countLocks=g=>keys.filter(k=>strict(g,k)).length
export function results(pools,method,now=Date.now()){
 const all=[],seen=new Set()
 for(const [idLeague,p] of pools)for(const g of p.games){
  if(!completed(g,now))continue
  const key=idLeague+'|'+g.id
  if(seen.has(key))continue
  seen.add(key)
  all.push({...g,idLeague})
 }
 const common=all.filter(covered)
 const rows=common.length?keys.map(k=>{
  const totals=new Map()
  let pts=0,exact=0,draws=0
  for(const g of common){
   const q=g.locked[k][method],p=lineupPoints(5,...q,...g.result)
   pts+=p;exact+=Number(p===10);draws+=Number(q[0]===q[1])
   const o=totals.get(g.idLeague)??{s:0,n:0}
   o.s+=p;o.n++;totals.set(g.idLeague,o)
  }
  const macro=[...totals.values()].reduce((s,v)=>s+v.s/v.n,0)/totals.size
  return {k,pts,exact,draws,n:common.length,per:pts/common.length,macro}
 }).sort((a,b)=>b.pts-a.pts):[]
 return {rows,all,common}
}
