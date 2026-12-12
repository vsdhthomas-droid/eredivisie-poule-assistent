import {createHash} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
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
  return {data, source: {url, observedAt: stamp(), sha256: hash(bytes)}};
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
    shots: get('total_shots'), onTarget: get('ShotsOnTarget'),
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
  const xg = stats.data.periods.find(p => p.period === 'All')?.groups
    .flatMap(g => g.items).find(i => i.key === 'expected_goals');
  const home = numeric(xg?.home), away = numeric(xg?.away);
  if (stats.data.match_id !== match.id || home === null || away === null ||
      stats.data.home_team.id !== match.home_team.id || stats.data.away_team.id !== match.away_team.id) {
    throw Error('Onvolledige teamstatistieken ' + match.id);
  }
  const rows = players.data.map(readPlayer);
  const shots = await read(path + '/shots');
  const periods = shots.data.periods;
  const attempts = periods.find(p => p.period === 'All')?.shots ?? periods.flatMap(p => p.shots);
  if (match.id !== shots.data.match_id) throw Error('Verkeerd schotbestand');
  const matchStats = stats.data.periods.find(p=>p.period === 'All').groups.flatMap(g=>g.items);
  const shotCount = matchStats.find(i=>i.key === 'total_shots');
  if (!shotCount) console.log('Checked available keys:',matchStats.map(s=>s.key).join(','));
  for (const side of ['home','away']) {
    const teamId = match[side + '_team'].id;
    const team = rows.filter(p => p.team === teamId);
    const teamShots = attempts.filter(s=>s.team_id === teamId && !s.is_own_goal);
    const count = numeric(shotCount?.[side]);
    const valid = count !== null && teamShots.length === count &&
      teamShots.every(s=>Number.isFinite(s.expected_goals) && team.some(p=>p.id === s.player?.id));
    if (!valid) console.log('Check shot totals:',match.id,teamShots.length,count);
    for (const player of team) {
      // Only a reconciled event list can show that a missing player line means no attempts.
      if (valid) {
        const own = teamShots.filter(s=>s.player.id === player.id);
        if (player.shots !== null && player.shots !== own.length) continue;
        player.xg ??= own.reduce((sum,s)=>sum+s.expected_goals,0);
        const onTarget = own.filter(s=>s.is_on_target && !s.is_blocked);
        if (onTarget.every(s=>Number.isFinite(s.expected_goals_on_target))) {
          player.xgot ??= onTarget.reduce((sum,s)=>sum+s.expected_goals_on_target,0);
        }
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
  const statsSource = games.at(-1).sources[1];
  return {teamMatches:games.length, teamXg:games.reduce((s,g)=>s+g.xg,0),
    teamXga:games.reduce((s,g)=>s+g.xga,0), players, keeper, lineupSource,
    statsSource, statsCutoff:statsSource.observedAt};
}

async function checkFeed() {
  const now = Date.now();
  const {matches} = await seasonMatches(now);
  const next = matches.filter(m => m.status === 'not_started' && Date.parse(m.time_utc) > now)
    .sort((a,b) => Date.parse(a.time_utc)-Date.parse(b.time_utc))[0];
  console.log('Season:', matches.length, 'clubs:', [...new Set(matches.map(m => m.home_team.name))].join(', '));
  if (!next) return;
  console.log('Checked next kickoff:',next.time_utc,next.home_team.name,next.away_team.name);
  const sheet = await read('matches/' + next.id + '/lineups');
  for (const side of ['home','away']) {
    const team = next[side + '_team'];
    const games = await history(matches,team.id,now);
    const rows = games.flatMap(g=>g.players);
    console.log('Checked appearances:',rows.length,'0 shots:',rows.filter(p=>p.shots===0).length,
      'unknown shots:',rows.filter(p=>p.shots===null).length,'missing xG:',rows.filter(p=>p.xg===null).length,
      'unknown on target:',rows.filter(p=>p.onTarget===null).length);
    console.log('Checked field availability:',rows.filter(p=>p.goals!==null).length, 'goals;',rows.filter(p=>p.goalsPrevented!==null).length,'keeper values');
    const players = new Set(games.flatMap(g => g.players.map(p => p.id)));
    const totalsByPlayer = [...players].map(id=>totals(games,id,['xg','xgot','goalsPrevented']));
    console.log('Coverage:',team.name,'games', games.length, 'players',players.size,
      'xG',totalsByPlayer.filter(p=>p.xg!==null).length,'xGOT',totalsByPlayer.filter(p=>p.xgot!==null).length,
      'keepers',totalsByPlayer.filter(p=>p.goalsPrevented!==null).length,'confirmed',sheet.data[side]?.confirmed);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href && process.argv[2] === '--check') {
  await checkFeed();
}
