// Pictures of a training game in Node, on @napi-rs/canvas (no browser, no screen).
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { drawSchematic } from './schematic.js';
import { drawSenses } from './overlay.js';
import { OBS_SIZE } from './observe.js';

export function canvasKit() {
  const require = createRequire(import.meta.url);
  for (const p of ['@napi-rs/canvas', ...(process.env.GHOSTLINE_CANVAS ? [join(process.env.GHOSTLINE_CANVAS, '@napi-rs/canvas')] : []), ...(process.env.NODE_PATH || '').split(':').filter(Boolean).map((d) => join(d, '@napi-rs/canvas')), join(process.cwd(), 'node_modules/@napi-rs/canvas')]) { try { return require(p); } catch { /* next place */ } }
  throw new Error('drawing in Node needs @napi-rs/canvas: npm i @napi-rs/canvas');
}
const kept = new WeakMap();
// RGBA bytes of what a player would see around the runner. look 'plan' is the bare
// floor plan, quick to draw; 'game' is the game's own art, for videos.
export async function renderEnv(env, width = 640, height = 360, { look = 'plan', zoom = look === 'game' ? 2 : height / 460, senses = look !== 'game' } = {}) {
  let k = kept.get(env); if (!k || k.c.width !== width || k.c.height !== height) { const { createCanvas } = canvasKit(), c = createCanvas(width, height); kept.set(env, (k = { c, createCanvas, x: c.getContext('2d'), o: new Float32Array(OBS_SIZE) })); }
  const { sim } = env, p = sim.player; k.x.setTransform(1, 0, 0, 1, 0, 0);
  if (look === 'game') {
    if (k.sim !== sim) { k.art ||= new (await import('../render/index.js')).HeistRenderer({ createCanvas: k.createCanvas }); k.art.setLevel(env.level, sim); k.sim = sim; k.time = sim.time; }
    k.art.ingest(sim.events, sim); k.art.update(Math.min(0.1, Math.max(0.001, sim.time - k.time)), sim, { zoom, reducedMotion: false, prompt: false }); k.time = sim.time; k.art.draw(k.x, width, height, sim, { zoom, prompt: false });
    if (senses) { const v = k.art.view; env.observe(k.o); k.x.setTransform(v.Z, 0, 0, v.Z, -v.X * v.Z, -v.Y * v.Z); drawSenses(k.x, k.o, p.x, p.y, { line: 1.1 }); }
  } else {
    const view = drawSchematic(k.x, env, { x: 0, y: 0, w: width, h: height, zoom });
    if (senses) { env.observe(k.o); drawSenses(k.x, k.o, p.x, p.y); } view.done();
  }
  return Buffer.from(k.x.getImageData(0, 0, width, height).data.buffer);
}
