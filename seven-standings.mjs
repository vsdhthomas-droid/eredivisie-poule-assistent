// Display only. Read frozen choices, never recalculate a prediction or use a preview.
import {keys} from './seven-core.mjs'
import {completed,lock,results} from './seven-ranking.mjs?v=2.1.3'
import {lineupPoints} from './lineup-model.mjs'

export function recorded(g,k){
 const q=lock(g,k)
 return q&&!q.estimate?q:null
}
export function pointsFor(g,k,method,now=Date.now()){
 const q=completed(g,now)&&recorded(g,k)
 return q?lineupPoints(5,...q[method],...g.result):null
}
function summarize(k,games,method){
 const n=games.length,byLeague=new Map()
 let pts=0,exact=0,draws=0
 const scores=games.map(g=>{
  const pick=g.locked[k][method],p=lineupPoints(5,...pick,...g.result)
  pts+=p
  if(p===10)exact++
  if(pick[0]===pick[1])draws++
  const group=byLeague.get(g.idLeague)??{n:0,pts:0}
  group.n++;group.pts+=p
  byLeague.set(g.idLeague,group)
  return p
 })
 const macro=n?[...byLeague.values()].reduce((s,v)=>s+v.pts/v.n,0)/byLeague.size:null
 return {k,n,pts,exact,draws,per:n?pts/n:null,macro,games,scores}
}
export function standings(pools,method,mode='general',selected=[],now=Date.now()){
 if(!['b','e'].includes(method)||!['general','models','individual'].includes(mode))throw Error('Unknown ranking')
 const base=results(pools,method,now)
 const {all}=base
 if(mode==='general')return base
 const paired=mode==='models'
 const wanted=paired?keys.filter(k=>selected.includes(k)):keys
 const common=paired&&wanted.length>=2?all.filter(g=>wanted.every(k=>recorded(g,k))):[]
 const rows=[],missing=[]
 for(const k of wanted){
  const games=paired?common:all.filter(g=>recorded(g,k))
  if(games.length)rows.push(summarize(k,games,method))
  else missing.push(k)
 }
 // Compare unrounded means. An unavailable choice never adds a zero or a game.
 rows.sort((a,b)=>b.pts*a.n-a.pts*b.n||b.n-a.n||b.exact-a.exact)
 let withoutBest=null
 if(paired&&rows.length===2&&common.length>1){
  const [first,second]=rows
  const gap=first.pts-second.pts
  if(gap>0)withoutBest=gap-Math.max(...first.scores.map((s,i)=>s-second.scores[i]))
 }
 return {all,common,rows,missing,withoutBest}
}
