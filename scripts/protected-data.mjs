import {createCipheriv, createDecipheriv, hkdfSync, randomBytes} from 'node:crypto';

// Keep source inputs confidential even on a public Actions runner/artifact store.
function keyFor(purpose) {
  const key = process.env.PITCHAPI_KEY;
  if (!key) throw Error('PitchAPI key missing');
  return hkdfSync('sha256', key, 'eredivisie-poule-v1', purpose, 32);
}

export function seal(bytes, purpose) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyFor(purpose), iv);
  const body = Buffer.concat([cipher.update(bytes), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]);
}

export function unseal(bytes, purpose) {
  const cipher = createDecipheriv('aes-256-gcm', keyFor(purpose), bytes.subarray(0,12));
  cipher.setAuthTag(bytes.subarray(12,28));
  return Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]);
}
