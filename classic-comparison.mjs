export * from './lineup-model.mjs'
import {lineupForecast,lineupKey,lineupPoints} from './lineup-model.mjs'
export const references=['standard','thomas','pureStrength','fixedEnsemble','arithmetic60','arithmetic120','arithmetic240','marketFull','ml','ensemble','xg120']
const valid=v=>Number.isSafeInteger(v)&&v>=0
const pick=q=>q&&[q.a,q.b].every(v=>valid(v)&&v<=5)
export function classicRows(ledger,records,t,now=Date.now()){
 const rows=[],seen=new Set()
 if(!Array.isArray(ledger)||!records)return rows
 for(const v of ledger){
  if(v.void||v.postponed||!Array.isArray(v.result)||v.result.length!==2||!v.result.every(valid))continue
  if(!valid(v.kickoff)||v.kickoff>=now||!valid(v.generated)||!v.generated||v.generated>=v.kickoff)continue
  if(!records.has(v.match)||seen.has(v.match))continue
  const record=records.get(v.match)
  if(Date.parse(record.scheduledKickoff)!==v.kickoff)continue
  const [h,a]=v.match.split('|'),m={h,a,date:v.kickoff,result:v.result}
  if(lineupKey(m)!==v.match)continue
  const forecasts=v.forecasts?.[t]
  if(!references.every(k=>pick(forecasts?.[k])))continue
  const q=lineupForecast(records,m,t,now,true)
  if(!pick(q)||!(Date.parse(q.recordedAt)<Date.parse(record.actualKickoff??record.scheduledKickoff)))continue
  const scores=Object.fromEntries(references.map(k=>[k,lineupPoints(t,forecasts[k].a,forecasts[k].b,...v.result)]))
  scores.lineup=lineupPoints(t,q.a,q.b,...v.result)
  rows.push({m,q,scores,points:scores.lineup,match:v.match,date:v.kickoff})
  seen.add(v.match)
 }
 return rows.sort((a,b)=>a.date-b.date)
}
