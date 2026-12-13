import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash,randomBytes} from 'node:crypto';
import {lineupForecast,readLineupSnapshots} from '../lineup-model.mjs';
import {eligible,refresh,totals,freeze} from './lineup-feed.mjs';
import {unseal} from './protected-data.mjs';

const cwd = process.cwd();
const dir = await mkdtemp(join(tmpdir(),'lineup-test-'));
const date = Date.now()+30*60000;
const fixture = {h:'Testclub A',a:'Testclub B',date,done:false};
const home_team = {id:'h',name:fixture.h};
const away_team = {id:'a',name:fixture.a};
const next = {home_team,away_team,id:'next',time_utc:new Date(date).toISOString(),status:'not_started'};
const previous = {...next,id:'old',time_utc:new Date(date-604800000).toISOString(),status:'finished'};
const side = id => ({confirmed:true,starters:Array.from({length:11},(_,i)=>({
  position_id:i ? 30+i : 11,player_id:id+i
}))});
const sheet = {home_team,away_team,match_id:'next',home:side('h'),away:side('a')};
const players = ['h','a'].flatMap(id=>Array.from({length:11},(_,i)=>({
  team_id:id,player:{id:id+i},stats:[{key:'top_stats',stats:{
    Minutes:{key:'minutes_played',stat:{value:90}},Goals:{key:'goals',stat:{value:0}}
  }}]
})));
const match = {match_id:'old',home_team,away_team};
const stats = {...match,periods:[{period:'All',groups:[{items:[
  {key:'expected_goals',home:'0.3',away:'0.3'},
  {key:'total_shots',home:1,away:1}
]}]}]};
const shots = {...match,periods:[{period:'FirstHalf',shots:['h','a'].map(id=>({
  team_id:id,player:{id:id+2},expected_goals:0.3,is_on_target:true
}))}]};
let requests = 0;
const originalFetch = globalThis.fetch;
const oldKey = process.env.PITCHAPI_KEY;
process.env.PITCHAPI_KEY = randomBytes(32).toString('hex');
globalThis.fetch = async url => {
  requests++;
  const data = url.includes('/leagues/') ? [next,previous] : {
    lineups:sheet,players,stats,shots
  }[url.split('/').at(-1)];
  assert.ok(data);
  return Response.json({data});
};
const get = async () => JSON.parse(await readFile('lineup-snapshots.json'));
const reason = async () => Object.values((await get()).checks)[0].status;
try {
  process.chdir(dir);
  await writeFile('live-data.json',JSON.stringify({matches:[fixture]}));
  await writeFile('lineup-snapshots.json',JSON.stringify({schemaVersion:1,records:[]}));
  assert.equal(eligible(fixture,new Map(),date),false);
  assert.equal(eligible(fixture,new Map(),date-36*60000),false);
  assert.equal(eligible({...fixture,done:true},new Map(),date-1000),false);
  assert.equal(totals([{players:[{id:'p',xg:null}]}],'p',['xg']).xg,null);
  next.status='postponed';
  await refresh();
  assert.equal(await reason(),'schedule');
  next.status='not_started';
  sheet.away.lineup_type=sheet.home.lineup_type='standard';
  sheet.away.confirmed=false;
  await refresh();
  assert.equal(await reason(),'unconfirmed');
  sheet.away.confirmed=true;
  for(const label of ['lastStarting11','unknown']){
    sheet.away.lineup_type=label;
    await refresh();
    assert.equal(await reason(),'unconfirmed');
  }
  sheet.away.lineup_type='standard';
  stats.periods[0].groups[0].items[1].home=2;
  await refresh();
  assert.equal(await reason(),'coverage');
  assert.equal((await get()).records.length,0);
  stats.periods[0].groups[0].items[1].home=1;
  await refresh();
  const data = await get();
  assert.equal(data.records.length,1);
  assert.deepEqual(data.checks,{});
  const q = lineupForecast(readLineupSnapshots(data),fixture,5);
  assert.deepEqual(q.coverage,{home:10,away:10,keepers:0,complete:18});
  const hash = data.records[0].evidenceSha256;
  const bytes = await readFile('lineup-evidence/'+hash+'.enc');
  const log = JSON.parse(unseal(bytes,'lineup-v1'));
  assert.equal(createHash('sha256').update(log.bytes).digest('hex'),hash);
  const proof = JSON.parse(log.bytes);
  assert.equal(proof.pick.e,q.e);
  assert.throws(()=>freeze(proof.snapshot,proof.proof,date));
  for (const source of proof.proof) {
    assert.equal(createHash('sha256').update(log.raw[source.sha256]).digest('hex'),source.sha256);
  }
  const count = requests;
  await refresh();
  assert.equal(requests,count);
  assert.deepEqual(await get(),data);
  console.log('Automated lineup tests passed');
} finally {
  process.chdir(cwd);
  globalThis.fetch=originalFetch;
  if (oldKey === undefined) delete process.env.PITCHAPI_KEY;
  else process.env.PITCHAPI_KEY=oldKey;
  await rm(dir,{recursive:true,force:true});
}
