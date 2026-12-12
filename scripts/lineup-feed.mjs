import {createHash} from 'node:crypto';
import {parseArgs} from 'node:util';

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

async function checkFeed() {
  const {matches} = await seasonMatches(Date.now());
  const finished = matches.filter(m => m.status === 'finished').sort((a,b) => b.date.localeCompare(a.date));
  const next = matches.filter(m => m.status === 'not_started').sort((a,b) => a.date.localeCompare(b.date))[0];
  console.log('Season:', matches.length, 'finished:', finished.length, 'next:', next?.date, next?.time_utc, next?.home_team.name, next?.away_team.name);
  if (!finished.length) return;
  const path = 'matches/' + finished[0].id;
  const {data: lineup} = await read(path + '/lineups');
  console.log('Lineup schema:', Object.keys(lineup.home), 'slots:', lineup.home.starters.map(p => p.position_id).join(','));
  const {data: players} = await read(path + '/players');
  console.log('Player count:', players.length);
  const first = lineup.home.starters.slice(0,2);
  for (const starter of first) {
    const row = players.find(p => p.player.id === starter.player_id);
    if (!row) throw Error('Cannot link player to starter');
    console.log('Position:', row.player.position_id, 'statistics:', JSON.stringify(row.stats, (key, value) => (typeof value === 'number' || typeof value === 'string' && !['key','type'].includes(key)) ? typeof value : value).slice(0,2000));
  }
  if (next) {
    const sheet = await read('matches/' + next.id + '/lineups');
    console.log('Upcoming confirmed flags:', sheet.data.home?.confirmed, sheet.data.away?.confirmed);
  }
}

const {values} = parseArgs({options: {check: {type: 'boolean'}}});
if (values.check) await checkFeed();
