// Pictures of a training game in Node, on @napi-rs/canvas (no browser, no screen).
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { drawSchematic } from './schematic.js';
import { drawSenses } from './overlay.js';
import { OBS_SIZE } from './observe.js';

export function canvasKit() {
  const require = createRequire(import.meta.url);
  for (const p of ['@napi-rs/canvas', ...(process.env.NODE_PATH || '').split(':').filter(Boolean).map((d) => join(d, '@napi-rs/canvas')), join(process.cwd(), 'node_modules/@napi-rs/canvas'), '/opt/node-tools/node_modules/@napi-rs/canvas']) { try { return require(p); } catch { /* next place */ } }
  throw new Error('drawing in Node needs @napi-rs/canvas: npm i @napi-rs/canvas');
}
const kept = new WeakMap();
// RGBA bytes of what a player would see around the runner.
export async function renderEnv(env, width = 640, height = 360, { zoom = height / 460, senses = true } = {}) {
  let k = kept.get(env); if (!k || k.c.width !== width || k.c.height !== height) { const c = canvasKit().createCanvas(width, height); kept.set(env, (k = { c, x: c.getContext('2d'), o: new Float32Array(OBS_SIZE) })); }
  k.x.setTransform(1, 0, 0, 1, 0, 0); const view = drawSchematic(k.x, env, { x: 0, y: 0, w: width, h: height, zoom });
  if (senses) { env.observe(k.o); drawSenses(k.x, k.o, env.sim.player.x, env.sim.player.y); } view.done();
  return Buffer.from(k.x.getImageData(0, 0, width, height).data.buffer);
}
