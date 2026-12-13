import {createHash} from 'node:crypto';
import {seal} from './protected-data.mjs';
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {LINEUP_VERSION, lineupKey, readLineupSnapshots, predictLineup} from '../lineup-model.mjs';

const base = 'https://api.pitchapi.dev/v1/';
const stamp = () => new Date().toISOString();
const hash = data => createHash('sha256').update(data).digest('hex');

async function read(path) {
  if (!process.env.PITCHAPI_KEY) throw Error('Missing PitchAPI key');
  const url = base + path;
  const response = await fetch(url, {
    headers: {'X-API-KEY': process.env.PITCHAPI_KEY},
    redirect: 'error', signal: AbortSignal.timeout(12000)
  });
  if (!response.ok) throw Error('PitchAPI HTTP ' + response.status + ' on ' + path);
  const bytes = await response.text();
  const data = JSON.parse(bytes).data;
  if (!data) throw Error('Empty PitchAPI data for ' + path);
  const sha256 = hash(bytes);
  rawInputs.set(sha256, bytes);
  return {data, source: {url, observedAt: stamp(), sha256}};
}

async function seasonMatches(now) {
  const date = new Date(now);
  const year = date.getUTCFullYear() - (date.getUTCMonth() < 6 ? 1 : 0);
  const response = await read('leagues/l_4H43wr/matches?season=' + year + '%2F' + (year+1) + '&status=all');
  const matches = Array.isArray(response.data) ? response.data : response.data.matches;
  if (!Array.isArray(matches) || !matches.length) throw Error('Season unavailable');
  return {matches, source: response.source};
}

const minute = 60_000;
const historyByMatch = new Map();
const rawInputs = new Map();

function numeric(v) {
  if (typeof v === 'string' && v.trim()) v = Number(v);
  return Number.isFinite(v) ? v : null;
}

function readPlayer(row) {
  const values = new Map();
  for (const group of row.stats ?? []) {
    for (const item of Object.values(group.stats ?? {})) {
      if (item.key) values.set(item.key, numeric(item.stat?.value));
    }
  }
  const get = key => values.get(key) ?? null;
  return {
    id: row.player.id, team: row.team_id, minutes: get('minutes_played'),
    shots: get('total_shots'),
    xg: get('expected_goals'), xgot: get('expected_goals_on_target_variant') ?? get('expected_goals_on_target'),
    goals: get('goals'), goalsPrevented: get('goals_prevented'),
    xgotAgainst: get('expected_goals_on_target_faced') ?? get('xgot_faced'),
    goalsConceded: get('goals_conceded')
  };
}

async function matchHistory(match) {
  const path = 'matches/' + match.id;
  const stats = await read(path + '/stats');
  const players = await read(path + '/players');
  const matchStats = stats.data.periods.find(p => p.period === 'All')?.groups.flatMap(g => g.items);
  const xg = matchStats?.find(i => i.key === 'expected_goals');
  const home = numeric(xg?.home), away = numeric(xg?.away);
  if (stats.data.match_id !== match.id || home === null || away === null ||
      stats.data.home_team.id !== match.home_team.id || stats.data.away_team.id !== match.away_team.id) {
    throw Error('Onvolledige teamstatistieken ' + match.id);
  }
  const rows = players.data.map(readPlayer);
  if (new Set(rows.map(p=>p.id)).size !== rows.length) throw Error('Dubbele speler in bron');
  const shots = await read(path + '/shots');
  const periods = shots.data.periods;
  const attempts = periods.find(p => p.period === 'All')?.shots ?? periods.flatMap(p => p.shots);
  if (match.id !== shots.data.match_id) throw Error('Verkeerd schotbestand');
  const shotCount = matchStats.find(i=>i.key === 'total_shots');
  for (const side of ['home','away']) {
    const teamId = match[side + '_team'].id;
    const team = rows.filter(p => p.team === teamId);
    const teamShots = attempts.filter(s=>s.team_id === teamId && !s.is_own_goal);
    const count = numeric(shotCount?.[side]);
    const valid = count !== null && teamShots.length === count &&
      teamShots.every(s=>Number.isFinite(s.expected_goals) && team.some(p=>p.id === s.player?.id));
    if (!valid) {
      console.warn('Geen aanvulling uit schotdata:', match.id, side);
      continue;
    }
    for (const player of team) {
      // Only a reconciled event list can show that a missing player line means no attempts.
      const own = teamShots.filter(s=>s.player.id === player.id);
      if (player.shots !== null && player.shots !== own.length) continue;
      player.xg ??= own.reduce((sum,s)=>sum+s.expected_goals,0);
      const onTarget = own.filter(s=>s.is_on_target && !s.is_blocked);
      if (onTarget.every(s=>Number.isFinite(s.expected_goals_on_target))) {
        player.xgot ??= onTarget.reduce((sum,s)=>sum+s.expected_goals_on_target,0);
      }
    }
  }
  for (const id of [match.home_team.id,match.away_team.id]) {
    const active = rows.filter(p => p.team === id && p.minutes > 0);
    if (new Set(active.map(p => p.id)).size < 11) throw Error('Onvoldoende spelersdata ' + match.id);
  }
  return {id:match.id, home, away, rows, sources:[stats.source, players.source, shots.source]};
}

async function history(matches, teamId, cutoff) {
  const past = matches.filter(m => m.status === 'finished' && Date.parse(m.time_utc) < cutoff &&
    [m.home_team.id,m.away_team.id].includes(teamId));
  if (new Set(past.map(m => m.id)).size !== past.length) throw Error('Dubbele wedstrijd in bron');
  if (!past.length) throw Error('Geen eerder gespeelde duels');
  const games = [];
  for (const m of past) {
    if (!historyByMatch.has(m.id)) historyByMatch.set(m.id, matchHistory(m));
    const game = await historyByMatch.get(m.id);
    const home = m.home_team.id === teamId;
    games.push({
      id:m.id, xg:home ? game.home : game.away, xga:home ? game.away : game.home,
      players:game.rows.filter(p => p.team === teamId && p.minutes > 0), sources:game.sources
    });
  }
  return games;
}

// A missing measurement in any appearance makes that season total unknown.
export function totals(games, id, fields) {
  const rows = games.flatMap(g => g.players.filter(p => p.id === id));
  const result = {id};
  for (const field of fields) {
    result[field] = rows.length && rows.every(p => Number.isFinite(p[field]))
      ? rows.reduce((sum,p) => sum + p[field],0) : null;
  }
  return result;
}

export function teamInput(games, starters, lineupSource) {
  const keepers = starters.filter(p => p.position_id === 11);
  if (starters.length !== 11 || keepers.length !== 1) throw Error('Onvolledige basiself of keeper onbekend');
  const players = starters.filter(p => p !== keepers[0]).map(p =>
    totals(games, p.player_id, ['minutes','xg','xgot','goals']));
  const keeper = totals(games, keepers[0].player_id, ['minutes','goalsPrevented','xgotAgainst','goalsConceded']);
  const statsSource = games.flatMap(g => g.sources).sort((a,b) => a.observedAt.localeCompare(b.observedAt)).at(-1);
  return {teamMatches:games.length, teamXg:games.reduce((s,g)=>s+g.xg,0),
    teamXga:games.reduce((s,g)=>s+g.xga,0), players, keeper, lineupSource,
    statsSource, statsCutoff:statsSource.observedAt};
}

const dataPath = 'lineup-snapshots.json';
const loadJSON = async path => JSON.parse(await readFile(path,'utf8'));

const aliases = new Map([
  ['FC Utrecht','Utrecht'], ['Fortuna Sittard','For Sittard'], ['NEC Nijmegen','Nijmegen'],
  ['SC Heerenveen','Heerenveen'], ['PEC Zwolle','Zwolle'], ['FC Groningen','Groningen'],
  ['ADO Den Haag','Den Haag'], ['FC Twente','Twente']
]);
const club = team => aliases.get(team.name) ?? team.name;

export function findFixture(matches, fixture) {
  const found = matches.filter(m => m.status === 'not_started' && Date.parse(m.time_utc) === fixture.date &&
    club(m.home_team) === fixture.h && club(m.away_team) === fixture.a);
  return found.length === 1 ? found[0] : null;
}

export function eligible(m, records, now) {
  return !m.done && m.date > now && m.date - now <= 35 * minute && !records.has(lineupKey(m));
}

function verified(sheet, m) {
  return sheet.match_id === m.id && ['home','away'].every(side =>
    sheet[side + '_team']?.id === m[side + '_team'].id &&
    sheet[side]?.confirmed === true && [undefined,null,'','standard'].includes(sheet[side].lineup_type) && sheet[side].starters?.length === 11 &&
    sheet[side].starters.filter(p=>p.position_id===11).length===1) &&
    new Set(['home','away'].flatMap(side=>sheet[side].starters.map(p=>p.player_id)).filter(Boolean)).size===22;
}

const lineupPath = fixture => 'matches/' + fixture.id + '/lineups';
const starterIds = sheet => JSON.stringify(['home','away'].map(side =>
  sheet[side].starters.map(p => [p.player_id,p.position_id]).sort()));

export function freeze(snapshot, proof, now) {
  const {match,scheduledKickoff,recordedAt,home,away} = snapshot;
  const rows = readLineupSnapshots({schemaVersion:1,records:[snapshot]});
  if (now >= Date.parse(scheduledKickoff) || now < Date.parse(recordedAt)) throw Error('Buiten tijdvenster');
  const pick = predictLineup(rows.get(match),5);
  const bytes = JSON.stringify({snapshot,proof,pick,modelCommit:process.env.GITHUB_SHA,threshold:5});
  const forecast = {
    kind:'forecast',version:LINEUP_VERSION,match,scheduledKickoff,recordedAt,
    homeXg:pick.homeXg,awayXg:pick.awayXg,coverage:pick.coverage,evidenceSha256:hash(bytes),
    sources:[home.lineupSource,home.statsSource,away.statsSource]
  };
  readLineupSnapshots({schemaVersion:1,records:[forecast]});
  return {forecast,bytes};
}

async function capture(fixture, season) {
  const match = lineupKey(fixture);
  const m = findFixture(season.matches,fixture);
  if (!m) return 'schedule';
  const first = await read(lineupPath(m));
  if (!verified(first.data,m)) return 'unconfirmed';
  const cutoff = Date.parse(season.source.observedAt);
  const homeGames = await history(season.matches,m.home_team.id,cutoff);
  const awayGames = await history(season.matches,m.away_team.id,cutoff);
  const latest = await seasonMatches(Date.now());
  if (findFixture(latest.matches,fixture)?.id !== m.id) return 'schedule';
  const sheet = await read(lineupPath(m));
  if (!verified(sheet.data,m) || starterIds(sheet.data) !== starterIds(first.data)) return 'unconfirmed';
  const home = teamInput(homeGames,sheet.data.home.starters,sheet.source);
  const away = teamInput(awayGames,sheet.data.away.starters,sheet.source);
  const covered = team => team.players.filter(p=>p.minutes !== null && p.xg !== null).length;
  if (covered(home) < 7 || covered(away) < 7) return 'coverage';
  const snapshot = {kind:'snapshot',version:LINEUP_VERSION,match,home,away,
    scheduledKickoff:new Date(fixture.date).toISOString(),recordedAt:stamp()};
  const proof = [season.source,first.source,latest.source,sheet.source,
    ...homeGames.flatMap(g=>g.sources), ...awayGames.flatMap(g=>g.sources)];
  if (Date.now() >= fixture.date) throw Error('Aftrap verstreken');
  const {forecast,bytes} = freeze(snapshot,proof,Date.now());
  const raw = Object.fromEntries(proof.map(s=>[s.sha256,rawInputs.get(s.sha256)]));
  const evidence = seal(JSON.stringify({bytes,raw}), 'lineup-v1');
  await mkdir('lineup-evidence',{recursive:true});
  await writeFile('lineup-evidence/' + forecast.evidenceSha256 + '.enc',evidence);
  return forecast;
}

async function checkFeed() {
  const now = Date.now();
  const {matches} = await seasonMatches(now);
  const next = matches.filter(m => m.status === 'not_started' && Date.parse(m.time_utc) > now)
    .sort((a,b) => Date.parse(a.time_utc)-Date.parse(b.time_utc))[0];
  if (!next) return;
  const fixture = (await loadJSON('live-data.json')).matches.find(f=>findFixture([next],f));
  if (!fixture) throw Error('Eerstvolgende wedstrijd wijkt af tussen ESPN en PitchAPI');
  console.log('Checked next kickoff:',next.time_utc,next.home_team.name,next.away_team.name);
  const sheet = await read(lineupPath(next));
  if (sheet.data.match_id !== next.id) throw Error('Verkeerd wedstrijdnummer');
  for (const side of ['home','away']) {
    const team = next[side + '_team'];
    if (sheet.data[side + '_team']?.id !== team.id) throw Error('Verkeerd team');
    const games = await history(matches,team.id,now);
    const players = new Set(games.flatMap(g => g.players.map(p => p.id)));
    const totalsByPlayer = [...players].map(id=>totals(games,id,['xg','xgot','goalsPrevented']));
    console.log('Coverage:',team.name,'games', games.length, 'players',players.size,
      'xG',totalsByPlayer.filter(p=>p.xg!==null).length,'xGOT',totalsByPlayer.filter(p=>p.xgot!==null).length,
      'keepers',totalsByPlayer.filter(p=>p.goalsPrevented!==null).length,'confirmed',sheet.data[side]?.confirmed);
  }
}

export async function refresh() {
  historyByMatch.clear();
  rawInputs.clear();
  const data = await loadJSON(dataPath);
  const records = readLineupSnapshots(data);
  const now = Date.now();
  const fixtures = (await loadJSON('live-data.json')).matches.filter(m=>eligible(m,records,now));
  if (!fixtures.length) return console.log('No matches in lineup window');
  const season = await seasonMatches(now).catch(error => {
    console.warn('Lineup feed:',error.message);
    return null;
  });
  data.checks ??= {};
  for (const fixture of fixtures) {
    if (!eligible(fixture,records,Date.now())) continue;
    const key = lineupKey(fixture);
    let result;
    try {
      result = season ? await capture(fixture,season) : 'source';
    } catch (error) {
      console.warn('Lineup feed:',key,error.message);
      result = 'source';
    }
    if (Date.now() >= fixture.date) {
      console.warn('Aftrap verstreken:',key);
      continue;
    }
    if (typeof result === 'string') {
      data.checks[key] = {status:result,checkedAt:stamp(),kickoff:fixture.date};
      console.log('Lineup feed:',key,result);
    } else {
      records.set(key,result);
      data.records.push(result);
      delete data.checks[key];
      console.log('Published lineup:',key,result.recordedAt,result.coverage);
    }
  }
  readLineupSnapshots(data);
  await writeFile(dataPath,JSON.stringify(data,null,2)+'\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === '--check') await checkFeed();
  else await refresh();
}
