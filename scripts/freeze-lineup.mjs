import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {LINEUP_VERSION, predictLineup, readLineupSnapshots} from '../lineup-model.mjs';

const path=process.argv[2];
if(!path||process.argv.length!==3)throw Error('Gebruik: node scripts/freeze-lineup.mjs /pad/naar/prive-snapshot.json');
const bytes=await fs.readFile(path);
const raw=JSON.parse(bytes);
if(raw.kind!=='snapshot')throw Error('Vereist één privé snapshot met brondata');
const row=readLineupSnapshots({schemaVersion:1,records:[raw]}).get(raw.match);
const now=Date.now();
if(now<Date.parse(row.recordedAt)||now>=Date.parse(row.actualKickoff??row.scheduledKickoff))throw Error('Vastleggen kan alleen vóór aftrap, met reeds geobserveerde brondata');
const registered=JSON.parse(await fs.readFile(new URL('../lineup-snapshots.json',import.meta.url)));
if(readLineupSnapshots(registered).has(row.match))throw Error('Wedstrijd al vastgelegd: '+row.match);
const q=predictLineup(row,5);
const forecast={
  match:row.match,kind:'forecast',version:LINEUP_VERSION,scheduledKickoff:row.scheduledKickoff,recordedAt:new Date(now).toISOString(),
  ...(row.actualKickoff?{actualKickoff:row.actualKickoff,kickoffSource:row.kickoffSource}:{}),
  homeXg:q.homeXg,awayXg:q.awayXg,coverage:q.coverage,evidenceSha256:createHash('sha256').update(bytes).digest('hex'),
  sources:[row.home.lineupSource,row.away.lineupSource,row.home.statsSource,row.away.statsSource].map(({url,observedAt})=>({url,observedAt}))
};
readLineupSnapshots({schemaVersion:1,records:[forecast]});
console.log(JSON.stringify(forecast,null,2));
