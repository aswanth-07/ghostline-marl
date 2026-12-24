import { readFileSync, existsSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

export const HERE = dirname(fileURLToPath(import.meta.url));
export const ARCADE = join(HERE, '..');
export const REPO = join(ARCADE, '..', '..');

export function loadFixture(name) {
  const path = join(HERE, 'fixtures', `${name}.json.gz`);
  if (!existsSync(path)) return null;
  return JSON.parse(gunzipSync(readFileSync(path)).toString('utf8'));
}

const view = new DataView(new ArrayBuffer(8));

export function hexToF64(hex) {
  for (let i = 0; i < 8; i++) view.setUint8(i, parseInt(hex.slice(2 * i, 2 * i + 2), 16));
  return view.getFloat64(0, true);
}

export function hexToF32(hex) {
  for (let i = 0; i < 4; i++) view.setUint8(i, parseInt(hex.slice(2 * i, 2 * i + 2), 16));
  return view.getFloat32(0, true);
}

export function sha256(text, length = 64) {
  return createHash('sha256').update(text).digest('hex').slice(0, length);
}

export function sha256Bytes(bytes, length = 64) {
  return createHash('sha256').update(bytes).digest('hex').slice(0, length);
}
