import {readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {seal, unseal} from './protected-data.mjs';

// The same historical season used to consume 307 requests every half hour.
// Share it within a UTC day, leaving the live season and all model inputs fresh.
const target = join(process.env.RUNNER_TEMP, 'pitch-xg.json');
const cache = join(process.env.RUNNER_TEMP, 'history.enc');
const purpose = 'pitch-history/' + process.env.HISTORY_DAY;
let restored = false;
try {
  const bytes = unseal(await readFile(cache), purpose);
  if (Object.keys(JSON.parse(bytes)).length >= 300) {
    await writeFile(target, bytes);
    restored = true;
    console.log('Validated daily historical xG cache');
  }
} catch (error) {
  if (error.code !== 'ENOENT') console.warn('Invalid historical cache, refreshing');
}
if (!restored) {
  await import('./pitchapi-private.mjs');
  await writeFile(cache, seal(await readFile(target),purpose));
}
