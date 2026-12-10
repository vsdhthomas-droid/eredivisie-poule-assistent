import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {score} from './model-core.mjs';
import {LINEUP_VERSION,lineupPoints,readLineupSnapshots,predictLineup,lineupForecast,lineupRanking} from '../lineup-model.mjs';

const scheduledKickoff='2026-12-05T19:00:00.000Z', recordedAt='2026-12-05T18:35:00.000Z';
const match='AZ Alkmaar|PSV Eindhoven|2026-12-05';
const fixture={h:'AZ Alkmaar',a:'PSV Eindhoven',date:Date.parse(scheduledKickoff)};
const source={url:'https://example.test/fixture',observedAt:'2026-12-05T18:32:00.000Z'};
const team=(prefix,teamXg,teamXga,goalsPrevented)=>({
  teamXg,teamXga,teamMatches:14,lineupSource:source,statsSource:source,statsCutoff:'2026-12-04T22:00:00.000Z',
  players:Array.from({length:10},(_,i)=>({id:prefix+i,minutes:1200,xg:teamXg/10,xgot:teamXg/10,goals:Math.round(teamXg/10)})),
  keeper:{id:prefix+'keeper',minutes:1260,xgotAgainst:7.5,goalsConceded:8,goalsPrevented}
});
const base={match,kind:'snapshot',version:LINEUP_VERSION,scheduledKickoff,recordedAt,home:team('h',28,20,-2),away:team('a',32,15,2)};
const data=row=>({schemaVersion:1,records:[row]});
const load=row=>readLineupSnapshots(data(row));
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-10);
const predict=load(base);
assert.equal(lineupForecast(predict,fixture,5,Date.parse(recordedAt)-1),null);
assert.equal(lineupForecast(predict,{...fixture,date:fixture.date+3600000},5,fixture.date),null);
assert.throws(()=>load({...base,recordedAt:scheduledKickoff}));
assert.throws(()=>load({...base,scheduledKickoff:'2026-13-05T19:00:00.000Z'}));
const invalid=structuredClone(base);
invalid.home.lineupSource={...source,observedAt:'2026-12-05T18:35:00.001Z'};
assert.throws(()=>load(invalid));
assert.throws(()=>readLineupSnapshots({schemaVersion:1,records:[base,base]}));

for(const t of [5,6])for(let a=0;a<=5;a++)for(let b=0;b<=5;b++)for(let h=0;h<=8;h++)for(let k=0;k<=8;k++)assert.equal(lineupPoints(t,a,b,h,k),score(t,a,b,h,k));
const est=predictLineup(base,5);
near(est.homeXg,1.1*(.8*10*((2.8+.1*(3-2.8)+.6)/(1200/90+3))+.2*2)*(.5+.5*15/14/1.45)-.05);
assert.deepEqual(est.coverage,{home:10,away:10,complete:20,keepers:2});
const derived={match,kind:'forecast',version:LINEUP_VERSION,scheduledKickoff,recordedAt,homeXg:est.homeXg,awayXg:est.awayXg,
  coverage:est.coverage,evidenceSha256:'a'.repeat(64),sources:[source,{...source,url:'https://example.test/statistics'}]};
const replay=lineupForecast(load(derived),fixture,5,fixture.date);
assert.deepEqual([replay.a,replay.b,replay.e,replay.exact],[est.a,est.b,est.e,est.exact]);
assert.throws(()=>load({...derived,awayXg:5.5}));
assert.throws(()=>load({...derived,evidenceSha256:'incomplete'}));

const missing=structuredClone(base);
missing.away.keeper.goalsPrevented=null;
for(let i=0;i<3;i++)missing.home.players[i].xg=null;
const reduced=predictLineup(load(missing).get(match),5);
assert.deepEqual(reduced.coverage,{home:7,away:10,complete:17,keepers:1});
assert.ok(reduced.homeXg>est.homeXg);
missing.home.players[3].xg=null;
assert.throws(()=>load(missing));

const archived={match,kind:'archived',version:'lineups-trial-2026-12-05',evidence:'Eerder bevroren proefvoorspelling',scheduledKickoff,
  actualKickoff:'2026-12-05T19:10:00.000Z',kickoffSource:'https://example.test/fixture',recordedAt:'2026-12-05T19:02:00.000Z',pick:[1,2]};
const archive=load(archived), end=Date.parse('2026-12-05T23:00:00.000Z');
assert.equal(lineupForecast(archive,fixture,5,end),null);
assert.equal(lineupForecast(archive,fixture,5,Date.parse(archived.recordedAt)+1,true),null);
assert.deepEqual([lineupForecast(archive,fixture,5,end,true).a,lineupForecast(archive,fixture,5,end,true).b],archived.pick);
assert.throws(()=>load({...archived,kickoffSource:null}));
assert.throws(()=>load({...archived,actualKickoff:'2026-12-05T19:01:00.000Z'}));
assert.equal(lineupRanking(archive,[fixture],[],5,end).total,0);
const completed={...fixture,result:[1,2]};
const old={match,generated:fixture.date-1,kickoff:fixture.date,forecasts:{5:{test:{a:2,b:2}}}};
const rank=lineupRanking(archive,[completed,completed], [old],5,end);
assert.equal(rank.rows.length,1);assert.equal(rank.archived,1);assert.equal(rank.total,10);
assert.deepEqual(rank.compare(['test','missing']),[{key:'test',matches:1,lineup:10,baseline:0},{key:'missing',matches:0,lineup:0,baseline:0}]);
assert.equal(lineupRanking(archive,[completed],[{...old,generated:fixture.date}],5,end).compare(['test'])[0].matches,0);
const real=readLineupSnapshots(JSON.parse(await fs.readFile(new URL('../lineup-snapshots.json',import.meta.url))));
console.log('Lineup tests passed: 5,832 score cases, data cutoff, postponed fixture, archived provenance, partial coverage and paired ranking. Production rows: '+real.size);
