import {keys} from './seven-core.mjs'
import {lineupPoints} from './lineup-model.mjs'

const score=(p,max=Infinity)=>Array.isArray(p)&&p.length===2&&p.every(n=>Number.isSafeInteger(n)&&n>=0&&n<=max)
const stamp=t=>Number.isSafeInteger(t)&&t>0
const hash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s)
export function lock(g,k){
 const q=g.locked?.[k]
 if(!q||!stamp(g.t)||!stamp(q.source)||!stamp(q.at)||q.source>q.at||q.at>=g.t||g.t-q.at>86400000)return null
 if(!score(q.b,5)||!score(q.e,5)||!hash(q.input)||!Array.isArray(q.r)||q.r.length!==(k==='8'?6:2)||!q.r.every(Number.isFinite))return null
 if(/^[67]/.test(k)){
  // A later poll can fail. The two confirmations leading to this lock are decisive.
  const proof=g.xiChecks?.some(a=>a.status==='ok'&&a.added?.includes(k)&&a.checks?.length===2&&
    a.checks.every(c=>c.status==='ok'&&hash(c.hash)&&stamp(c.at)&&c.at<=q.source&&g.t-c.at<=35*60000&&
     c.sides?.length===2&&c.sides.every(s=>s.confirmed===true&&s.n===11&&s.keepers===1)))
  if(!proof)return null
 }
 return q
}
export const completed=(g,now=Date.now())=>!!g.id&&!g.void&&g.status==='finished'&&stamp(g.t)&&g.t<now&&score(g.result)
export const covered=g=>keys.every(k=>lock(g,k))
export const eligible=(g,now=Date.now())=>completed(g,now)&&covered(g)
export const countLocks=g=>keys.filter(k=>lock(g,k)).length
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
