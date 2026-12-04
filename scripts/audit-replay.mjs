import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {MODEL_VERSION,MODEL_KEYS,score,matchKey,cutoffFor,eligibleHistory,forecastModels,trainML,html,day,fingerprintInputs} from './model-core.mjs';
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const rows=JSON.parse(await fs.readFile('results.json','utf8')).sort((a,b)=>a.date-b.date);
const odds=JSON.parse(html.match(/const historicalOdds=(\{[\s\S]*?\});/)[1]);
const live=JSON.parse(await fs.readFile('live-data.json','utf8'));
const now=Date.now(),seasonStart=Date.UTC(2026,7,1),seasonEnd=Date.UTC(2027,6,1);
const resultKeys=new Set();
for(const m of rows){if(!m.h||!m.a||m.h===m.a||!Number.isFinite(m.date)||![m.x,m.y].every(x=>Number.isInteger(x)&&x>=0))throw Error('Invalid result');const k=matchKey(m);if(resultKeys.has(k))throw Error('Duplicate result '+k);resultKeys.add(k)}
const replay=[],cache=new Map();
for(const m of rows.filter(z=>z.date>=seasonStart&&z.date<seasonEnd&&z.date<now)){
 const cutoff=cutoffFor(m),past=eligibleHistory(rows,cutoff);
 if(!past.length)continue;
 if(past.some(z=>z.date+day>cutoff))throw Error('Future data');
 if(!cache.has(cutoff))cache.set(cutoff,trainML(past,cutoff,.01,365));
 const o=odds[matchKey(m)],market=Array.isArray(o)?o.slice(0,3):null;
 const result=forecastModels(past,m,market,cache.get(cutoff)),scores={};
 for(const t of [5,6])scores[t]=Object.fromEntries(Object.entries(result.forecasts[t]).map(([k,v])=>[k,score(t,v.a,v.b,m.x,m.y)]));
 replay.push({match:matchKey(m),cutoff,scores,historyCount:past.length});
}
const strictKeys=MODEL_KEYS.filter(k=>!['standard','marketFull'].includes(k));
function ranking(matches,keys,t){let common=matches.filter(m=>keys.every(k=>Number.isFinite(m.scores?.[t]?.[k])));return {common:common.length,models:keys.map(k=>({model:k,points:common.reduce((n,m)=>n+m.scores[t][k],0),available:matches.filter(m=>Number.isFinite(m.scores?.[t]?.[k])).length})).sort((a,b)=>b.points-a.points)}}
let ledger=[];try{ledger=JSON.parse(await fs.readFile('audit-live.json','utf8')).ledger}catch(e){if(e.code!=='ENOENT')throw e}
const versionHash=hash(await fs.readFile('scripts/model-core.mjs','utf8'));
const observed=Date.parse(live.updated),liveNow=Date.now();
for(const m of live.matches.filter(z=>!z.done&&z.date>liveNow&&z.date-liveNow<=day&&z.date>=seasonStart&&z.date<seasonEnd)){
 if(!Number.isFinite(observed)||observed>liveNow||liveNow-observed>3*3600000||observed>=m.date)continue;
 const k=matchKey(m);if(resultKeys.has(k)||ledger.some(v=>v.match===k))continue;
 const cutoff=cutoffFor(m),past=eligibleHistory(rows,cutoff);
 if(!past.length)continue;
 const f=forecastModels(past,m,m.market,trainML(past,cutoff,.01,365));
 const generated=Date.now();if(generated>=m.date)continue;
 ledger.push({match:k,kickoff:m.date,generated,oddsObserved:observed,cutoff,modelVersion:MODEL_VERSION,versionHash,historyHash:hash(fingerprintInputs(past)),market:m.market,historyCount:past.length,xgCoverage:f.xgCoverage,forecasts:f.forecasts});
}
for(const v of ledger){if(v.generated>=v.kickoff)throw Error('Late forecast');const m=rows.find(z=>matchKey(z)===v.match);if(!m||m.date>=now||v.kickoff>=now)continue;if(v.scores&&v.result?.[0]===m.x&&v.result?.[1]===m.y)continue;v.result=[m.x,m.y];v.scores={};for(const t of [5,6])v.scores[t]=Object.fromEntries(Object.entries(v.forecasts[t]).map(([k,q])=>[k,score(t,q.a,q.b,m.x,m.y)]))}
await fs.writeFile('audit-live.json',JSON.stringify({updated:new Date().toISOString(),ledger,ranking:{5:ranking(ledger,MODEL_KEYS,5),6:ranking(ledger,MODEL_KEYS,6)},note:'Independent ledger: first run within 24h before kickoff; no historical fills.'},null,2));
await fs.writeFile('audit-backtest.json',JSON.stringify({updated:new Date().toISOString(),modelVersion:MODEL_VERSION,versionHash,matches:replay,strict:{5:ranking(replay,strictKeys,5),6:ranking(replay,strictKeys,6)},marketScenario:{5:ranking(replay,MODEL_KEYS,5),6:ranking(replay,MODEL_KEYS,6)},note:'Retrospective: historical odds lack observation timestamps and are scenario only; date-only results use conservative 24h availability delay; season previously inspected.'},null,2));
console.log('Audited replay',replay.length,'independent forecasts',ledger.length);
