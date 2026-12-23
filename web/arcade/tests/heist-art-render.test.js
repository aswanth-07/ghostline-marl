// The renderer: it draws any building in any style, only ever reads the game,
// loads without holding a frame up, and never puts one label over another.
import assert from 'node:assert/strict';
import test from 'node:test';
import { THEME_IDS as THEMES } from '../src/heist/art/themes.js';
import { EVENTS } from '../src/heist/contract.js';
import { generateLevel } from '../src/heist/level/index.js';
import { HeistRenderer } from '../src/heist/render/index.js';
import { HeistSim } from '../src/heist/sim/index.js';
import { createCanvas, drawn } from './heist-art-canvas.js';

const STILL = { moveX: 0, moveY: 0, sneak: 0, dash: 0, interact: 0, tool: null, aimX: 0, aimY: 0 }, RUN = { ...STILL, moveX: 0.7, moveY: 0.7 };
const screen = createCanvas(1280, 720).getContext('2d');
const copy = (v) => { const up = []; return JSON.stringify(v, function keep(key, x) { if (typeof x === 'function') return undefined; if (x && typeof x === 'object') { while (up.length && up.at(-1) !== this) up.pop(); if (up.includes(x)) return '(loop)'; up.push(x); if (x instanceof Map || x instanceof Set) return [...x].length; } return x; }); };
const seen = (level, sim) => copy([level.rooms, level.props, level.lights, level.doors, sim.player, sim.actors, sim.doors, sim.lights, sim.cameras, sim.objectives, sim.alarm, sim.goal]);
const start = (seed, difficulty, theme) => { const level = { ...generateLevel(seed, difficulty) }; if (theme) level.theme = theme; return { level, sim: new HeistSim(level, { difficulty, seed }) }; };

test('a night is drawn in every style without touching the game', () => {
  for (const [i, theme] of THEMES.entries()) {
    const { level, sim } = start(3 + i, 1 + i, theme), r = new HeistRenderer({ createCanvas });
    r.setLevel(level, sim); assert.equal(r.ready, true, 'loads at once when nobody is watching');
    for (let n = 0; n < 24; n++) {
      sim.step(n < 12 ? RUN : STILL); const before = seen(level, sim), opts = n % 8 === 5 ? { sight: true } : n % 8 === 6 ? { title: true } : n % 8 === 7 ? { reducedMotion: true } : {}, calls = drawn.calls;
      r.ingest(sim.events, sim); r.update(1 / 60, sim, opts); r.draw(screen, 1280, 720, sim, opts);
      assert.equal(seen(level, sim), before, `${theme}: drawing changed the game`); assert.ok(drawn.calls - calls > 20, `${theme}: nothing was drawn`);
    }
    assert.ok(Number.isInteger(r.camera.zoom) && r.camera.zoom >= 1, 'the zoom is a whole number');
  }
});

test('every event in the game can be drawn', () => {
  const { level, sim } = start(5, 4), r = new HeistRenderer({ createCanvas }); r.setLevel(level, sim); const { x, y } = sim.player;
  for (const type of EVENTS) for (const id of [-1, 0, 2]) { r.ingest([{ type, x, y, id, loud: 0.8, text: 'dodge' }], sim); r.update(1 / 60, sim, {}); r.draw(screen, 1280, 720, sim, {}); }
  for (let i = 0; i < 200; i++) r.update(1 / 20, sim, {}); assert.equal(r.fx.bits.length + r.fx.rings.length + r.fx.words.length + r.fx.rays.length + (r.fx.shine?.length ?? (r.fx.shine ? 1 : 0)), 0, 'effects die away');
});

test('a building loads a little each frame in the browser, and at once the second time', () => {
  let clock = 0; const now = () => (clock += 0.4), r = new HeistRenderer({ createCanvas, now, live: true }), { level, sim } = start(7, 3);
  r.setLevel(level, sim); assert.equal(r.ready, false); let frames = 0; while (!r.ready && frames < 5000) { r.update(1 / 60, sim, {}); r.draw(screen, 1280, 720, sim, {}); frames++; }
  assert.ok(r.ready && frames > 3, `ready after ${frames} frames`); const again = new HeistSim(level, { difficulty: 3, seed: 7 }); r.setLevel(level, again); assert.equal(r.ready, true, 'the same building is not built twice');
});

test('labels make room for each other', () => {
  const { level, sim } = start(3, 3), r = new HeistRenderer({ createCanvas }); r.setLevel(level, sim); for (let i = 0; i < 5; i++) sim.step(STILL); const p = sim.player;
  p.prompt = { kind: 'key', id: 0, x: p.x + 8, y: p.y - 6, need: 1 }; for (const [i, a] of sim.actors.slice(0, 3).entries()) { a.x = p.x - 20 + i * 18; a.y = p.y + i * 4; a.say = 'End of the line.'; }
  for (let i = 0; i < 30; i++) { r.update(1 / 60, sim, {}); r.draw(screen, 1280, 720, sim, {}); } const { taken } = r.marks; assert.equal(taken.length, 4);
  for (const [i, a] of taken.entries()) for (const b of taken.slice(0, i)) assert.ok(a.x >= b.x + b.w || b.x >= a.x + a.w || a.y >= b.y + b.h || b.y >= a.y + a.h, 'two labels overlap');
});
