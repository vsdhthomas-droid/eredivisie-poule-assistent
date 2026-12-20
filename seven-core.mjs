import {lineupPoints} from './lineup-model.mjs'
export const version='2.0.0'
export const codes=['A5','A10','A15','AW','T5','T10','T15','TW']
export const models=[
 ["Thomas’ wijsheid","Gemaakte en geïncasseerde goals van beide teams, gemiddeld per duel."],
 ["Expected Goals","Kansen voor en tegen (xG en xGA), zonder afrondingscorrectie."],
 ["Team Strength","Aanval en verdediging ten opzichte van de competitie. De sterkte van eerdere tegenstanders telt mee."],
 ["Expected Team Strength","Dezelfde tegenstandercorrectie op basis van xG en xGA."],
 ["Finishing & Goalkeeping","Kansen voor en tegen, schotplaatsing, goals en voorkomen doelpunten van de keepers."],
 ["Player Strength","Bevestigde basiself. Aanval per 90 minuten, keeper en een schatting van de defensieve bijdrage op basis van team-xGA tijdens de wedstrijden waarin de speler meedeed."],
 ["Line-up Impact","Het verschil tussen de basiself en de gebruikelijke, naar minuten gewogen bezetting boven op Expected Team Strength."],
 ["Pure Odds","Alleen quoteringen voor thuis, gelijk, uit en boven of onder 2,5 goals. De marge wordt verwijderd. De scorekansen worden op beide markten afgestemd."]]
export const keys=models.flatMap((_,i)=>i===7?['8']:codes.map(c=>i+1+c))
export const keyFor=(n,c)=>n===8?'8':n+c
export const fmt=n=>n>=5?'5+':String(n)
export const shown=p=>fmt(p[0])+' – '+fmt(p[1])
export const size=c=>c.endsWith('W')?15:Number(c.slice(1))
const finite=Number.isFinite, clamp=(x,a=.05,b=8)=>Math.min(b,Math.max(a,x))
const sum=a=>a.reduce((s,v)=>s+v,0)
const round=n=>+n.toFixed(7)
const avg=(v,w)=>sum(v.map((a,i)=>a*w[i]))/sum(w)
const flip=(v,i)=>[v[i],v[1-i]]
export function windowOf(rows,id,role,c){
 const n=size(c)
 return rows.filter(r=>c[0]==='T'?r[role]===id:(r.h===id||r.a===id)).sort((a,b)=>b.t-a.t).slice(0,n).map((r,j)=>{
  const i=Number(r.a===id)
  return {r,i,w:c.endsWith('W')?[.5,.3,.2][Math.floor(j/5)]/5:1/n,opp:i?r.h:r.a}
 })
}
function values(items,type){
 if(!items.length||items.some(({r})=>!r[type]?.every(finite)))return null
 return [0,1].map(side=>sum(items.map(({r,i,w})=>r[type][i^side]*w))/sum(items.map(x=>x.w)))
}
// Fit each team's for/against rates jointly. Use only its own window, reduce
// small samples toward the league rate, estimate opponent ratings from that league.
function ratings(sets,type,separate){
 const base=[0,0],weights=[0,0]
 for(const [key,items] of sets)for(const {r,i,w} of items){
  if(!r[type]?.every(finite))continue
  base[i]+=w*r[type][i];weights[i]+=w
 }
 if(!weights.every(x=>x>0))return null
 const mu=base.map((v,i)=>Math.max(.15,v/weights[i]))
 let map=new Map()
 for(let step=0;step<7;step++){
  let update=new Map()
  for(let [key,items] of sets){
   let count=0,ratios=[0,0]
   for(const {r,i,w,opp} of items){
    if(!r[type]?.every(finite))continue
    const opposition=map.get(opp+(separate?(i?'h':'a'):''))||[1,1]
    for(let d=0;d<2;d++)ratios[d]+=w*r[type][i^d]/mu[i^d]/opposition[1-d]
    count+=w
   }
   const prior=3/items.length
   if(count)update.set(key,ratios.map(x=>clamp((x+prior)/(count+prior),.2,4)))
  }
  map=update
 }
 return {mu,map}
}
export function context(rows,c,teamIds){
 const sep=c[0]==='T',sets=new Map()
 for(let team of teamIds)for(let role of sep?['h','a']:['h']){
  const items=windowOf(rows,team,role,c)
  if(items.length)sets.set(team+(sep?role:''),items)
 }
 const lookup=(team,i)=>team+(sep?(i?'a':'h'):'')
 const out={c,sets,lookup}
 for(const t of ['g','x'])out[t]=ratings(sets,t,sep)
 return out
}
function pair(ctx,ids,items,type,strong){
 const fit=ctx[type],v=items.map(s=>values(s,type))
 if(!fit||v.some(x=>!x))return null
 const {mu,map}=fit,league=sum(mu)/2
 if(strong){
  const r=ids.map((id,i)=>map.get(ctx.lookup(id,i)))
  if(r.some(x=>!x))return null
  return [0,1].map(i=>mu[i]*r[i][0]*r[1-i][1])
 }
 return [0,1].map(i=>(v[i][0]+v[1-i][1])/2*(ctx.c[0]==='A'?mu[i]/league:1))
}
// A zero is usable only with a verified historical starting keeper. Never alter the individual profile.
function inferZero(r,i){
 return r.keepers?.[i]==null&&r.zero5?.[i]?.minutes===90&&r.g?.[1-i]===0&&r.ot?.[1-i]===0
}
function keeper(items,model5=false){
 const kp=items.map(({r,i})=>model5&&inferZero(r,i)?0:r.keepers?.[i])
 return kp.every(finite)?clamp(sum(items.map(({w},j)=>w*kp[j]))*.5,-.35,.35):null
}
function finishing(base,a){
 if(!base)return null
 const stats=a.map(v=>[values(v,'g'),values(v,'x'),values(v,'ot'),keeper(v,true)])
 if(stats.some(([g,x,o,k])=>!g||!x||!o||!finite(k)))return null
 return stats.map(([g,x,o,k],i)=>{
  const opp=stats[1-i]
  // Residual after xGOT conceded includes the keeper; do not count it twice.
  return base[i]+.20*(o[0]-x[0])+.10*(g[0]-o[0])+.10*(opp[2][1]-opp[1][1])-
    (opp[3]*.75+.125*(opp[2][1]-opp[0][1]))
 })
}
function playerProfile(items,id,goalie,mu){
 let minutes=0,x=0,ot=0,g=0,prevented=0,exposure=0,post=0,def=0
 for(const {r,i,w} of items){
  const p=r.players?.find(p=>p[0]===id&&p[1]===(i?r.a:r.h))
  if(!p)continue
  const factor=w*items.length, m=factor*p[2]/90
  if(goalie){
   if(!finite(p[6]))continue
   prevented+=factor*p[6]
  }else{
   if(!finite(p[3])||!r.x?.every(finite))continue
   x+=factor*p[3];def+=m*r.x[1-i];exposure+=m
   if(finite(p[4])&&finite(p[5])){ot+=factor*(p[4]-p[3]);g+=factor*(p[5]-p[4]);post+=m}
  }
  minutes+=m
 }
 if(!minutes)return null
 if(goalie)return {stop:clamp(.5*prevented/(minutes+6),-.35,.35),minutes}
 return {atk:(x+3*mu[0]/10)/(minutes+3)+(.2*ot+.1*g)/(post+3),
  def:clamp((def+5*mu[1])/(exposure+5)/Math.max(.15,mu[1]),.6,1.4),minutes,post}
}
export function noShot(p){
 return p[2]>0&&p[3]==null&&p[6]==null&&p[7]===0&&[p[4],p[5]].every(x=>x==null||x===0)
}
// Rebuild each XI window in isolation. Never modify the history used by other models.
export function fieldWindow(items,xi,recovery){
 const counts={zero:0,bzz:0}
 const rows=items.map(item=>{
  const {r,i}=item
  if(!r.players)return item
  const players=r.players.map(p=>{
   if(p[1]!==[r.h,r.a][i]||!xi.slice(1).includes(p[0])||p[3]!=null||p[6]!=null||!(p[2]>0))return p
   const extra=recovery.values?.find(v=>v.match===r.id&&v.team===p[1]&&v.id===p[0]&&v.minutes===p[2])
   const zero=noShot(p)
   if(!zero&&!(extra&&finite(extra.x)&&extra.x>=0&&(extra.x>0||extra.shots===0)))return p
   const copy=p.slice()
   copy[3]=zero?0:extra.x
   if(zero||extra.shots===0)counts.zero++
   if(!zero)counts.bzz++
   return copy
  })
  return {...item,r:{...r,players}}
 })
 return {rows,counts}
}
function teamXI(items,xi,recovery,options,extra){
 const mu=values(items,'x')
 if(!mu||!xi||xi.length!==11||new Set(xi).size!==11||items.some(s=>!s.r.players))return null
 const list=xi.slice(1).map(id=>playerProfile(items,id,false,mu)),kp=playerProfile(items,xi[0],true,mu)
 if(!kp)return null
 let extended=0
 if(extra.length)for(const [i,profile] of list.entries()){
  if(profile)continue
  const older=playerProfile(extra,xi[i+1],false,mu)
  if(older){list[i]=older;extended++}
 }
 if(list.filter(p=>!p).length>1)return null
 let estimate
 const missing=list.indexOf(null)
 if(missing>=0){
  const role=id=>recovery?.roles?.find(v=>v.id===id)?.role
  const position=role(xi[missing+1])
  if(!position)return null
  const peers=list.filter((p,j)=>p&&role(xi[j+1])===position)
  if(!peers.length)return null
  const mean=k=>avg(peers.map(p=>p[k]),peers.map(p=>p.minutes))
  list[missing]={atk:mean('atk'),def:mean('def'),minutes:0,post:0}
  estimate={position,peers:peers.length}
 }
 const ids=new Set(items.flatMap(({r,i})=>r.players.filter(p=>p[1]===(i?r.a:r.h)&&!finite(p[6])).map(p=>p[0])))
 const ref=[...ids].map(id=>playerProfile(items,id,false,mu)).filter(Boolean)
 const typical=key=>ref.length>=10?avg(ref.map(p=>p[key]),ref.map(p=>p.minutes)):null
 return {extended,estimate,atk:sum(list.map(p=>p.atk)),def:sum(list.map(p=>p.def))/10,stop:kp.stop,
  normal:typical('atk')==null?null:10*typical('atk'),normalDef:typical('def'),normalKeeper:keeper(items,options?.keeperProof===true),
  partial:list.some(p=>p.post<p.minutes)}
}
export function forecasts(ctx,h,a,xi,year,recovery,options){
 const ids=[h,a],items=ids.map((id,i)=>ctx.sets.get(ctx.lookup(id,i))||[])
 const count=items.map(s=>s.length),prev=items.map(s=>s.filter(x=>x.r.year!==year).length)
 const out={count,prev,rates:{}}
 if(Math.min(...count)<size(ctx.c))return out
 const add=(id,v)=>{if(v?.every(finite))out.rates[id]=v.map(x=>round(clamp(x)))}
 const x=pair(ctx,ids,items,'x',false),strength=pair(ctx,ids,items,'x',true)
 add(1,pair(ctx,ids,items,'g',false));add(2,x);add(3,pair(ctx,ids,items,'g',true));add(4,strength);add(5,finishing(x,items))
 if(out.rates[5])out.derived=items.map(v=>v.filter(({r,i})=>inferZero(r,i)).length)
 if(xi&&x){
  const windows=items.map((s,i)=>recovery&&xi[i]?fieldWindow(s,xi[i],recovery):{rows:s})
  const longer=options?.history?.find(other=>other.c===ctx.c[0]+'15')
  const t=windows.map(({rows},i)=>{
   const previous=longer?.sets.get(longer.lookup(ids[i],i))||[]
   const oldest=rows.at(-1)?.r.t
   const older=previous.filter(v=>v.r.t<oldest&&!rows.some(x=>x.r.id===v.r.id))
    .map(v=>({...v,w:1/previous.length}))
   const extra=older.length&&recovery?fieldWindow(older,xi[i],recovery).rows:older
   return teamXI(rows,xi[i],recovery,options,extra)
  })
  if(t.every(Boolean)&&t.filter(v=>v.estimate).length<=1){
   if(recovery){
    const side=t.findIndex(v=>v.estimate)
    out.field={method:'2.1.3',zero:sum(windows.map(w=>w.counts.zero)),bzz:sum(windows.map(w=>w.counts.bzz))}
    if(side>=0)out.estimate={side,...t[side].estimate}
   }
   if(t.some(v=>v.extended)){
    out.field??={method:'2.1.7'}
    out.field.extended=t.map(v=>v.extended)
   }
   if(options?.keeperProof)out.proven=items.map(v=>v.filter(({r,i})=>inferZero(r,i)).length)
   const mu=ctx.x.mu
   add(6,t.map((p,i)=>p.atk*t[1-i].def*(ctx.c[0]==='A'?mu[i]/(sum(mu)/2):1)-t[1-i].stop))
   if(t.every(v=>finite(v.normal)&&finite(v.normalKeeper))&&strength)
    add(7,t.map((p,i)=>strength[i]+p.atk-p.normal+strength[i]*(t[1-i].def-t[1-i].normalDef)-(t[1-i].stop-t[1-i].normalKeeper)))
   out.partial=t.some(v=>v.partial)
  }
 }
 return out
}
function poisson(l){
 const p=[Math.exp(-l)]
 for(let i=1;i<=35;i++)p.push(p[i-1]*l/i)
 return p
}
export function marketParams(odds){
 if(odds?.length!==5||!odds.every(v=>finite(v)&&v>1))return null
 const norm=a=>{let b=a.map(v=>1/v);return b.map(v=>v/sum(b))}
 const [h,d,a]=norm(odds.slice(0,3)),[over]=norm(odds.slice(3))
 let lo=0,hi=16
 for(let i=0;i<48;i++){
  const t=(lo+hi)/2
  if(1-Math.exp(-t)*(1+t+t*t/2)<over)lo=t;else hi=t
 }
 let pct=h/(a+h)
 return [lo*pct,lo*(1-pct),h,d,a,over].map(round)
}
export function distribution(rates){
 const [x,y,h,d,a,over]=rates,p=poisson(x),q=poisson(y),cells=[]
 for(let i=0;i<p.length;i++)for(let j=0;j<q.length;j++)if(p[i]*q[j]>1e-14)cells.push([i,j,p[i]*q[j]])
 if(rates.length===6){
  const groups=[[h,d,a],[over,1-over]]
  for(let k=0;k<32;k++)for(let g=0;g<2;g++){
   const group=([i,j])=>g?Number(i+j<3):1-Math.sign(i-j),s=[0,0,0]
   for(let c of cells)s[group(c)]+=c[2]
   for(let c of cells)c[2]*=groups[g][group(c)]/Math.max(1e-16,s[group(c)])
  }
 }
 const mass=sum(cells.map(c=>c[2]))
 for(let c of cells)c[2]/=mass
 return cells
}
export function choose(rates,rule=5){
 let cells=distribution(rates),best,mode,probs=[0,0,0],goals=[0,0]
 for(let c of cells){
  let [i,j,z]=c
  if(!mode||z>mode[2])mode=c
  probs[1-Math.sign(i-j)]+=z;goals[0]+=i*z;goals[1]+=j*z
 }
 const evaluate=(a,b)=>{
  let e=0,hit=0
  for(const [h,k,z] of cells){
   let pts=lineupPoints(rule,a,b,h,k)
   e+=pts*z
   if(pts===10)hit+=z
  }
  return [a,b,e,hit]
 }
 for(let a=0;a<=5;a++)for(let b=0;b<=5;b++){
  let p=evaluate(a,b)
  if(!best||p[2]>best[2]||p[2]===best[2]&&p[3]>best[3])best=p
 }
 return {best,exact:evaluate(Math.min(mode[0],5),Math.min(mode[1],5)),mode,probs,goals,cells}
}
