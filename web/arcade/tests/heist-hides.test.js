// The signs on hiding places: green where the runner may hide, red with the
// reason beside it where they were found, and nothing over the runner.
import assert from 'node:assert/strict';
import test from 'node:test';
import { generateLevel } from '../src/heist/level/index.js';
import { HeistRenderer } from '../src/heist/render/index.js';
import { HeistSim } from '../src/heist/sim/index.js';
import { createCanvas } from './heist-art-canvas.js';

const screen = createCanvas(1280, 720).getContext('2d'), IDLE = { moveX: 0, moveY: 0, sneak: false, dash: false, interact: false, tool: null, aimX: 0, aimY: 0 };

test('a hiding place says whether it is any use, from every side, and never over the runner', () => {
  const level = generateLevel(4, 3), sim = new HeistSim(level, { difficulty: 3, seed: 4, cameras: 0 }), r = new HeistRenderer({ createCanvas }), p = sim.player, h = sim.hides[0]; r.setLevel(level, sim); const [guard] = sim.actors; for (const a of sim.actors) a.gone = a !== guard;
  const look = () => { r.update(1 / 60, sim, {}); r.camera.x = p.x; r.camera.y = p.y; r.draw(screen, 1280, 720, sim, { zoom: 2 }); return r.rims(sim, p, {}).get(h.prop); };
  p.x = h.sx; p.y = h.sy; Object.assign(guard, { x: h.sx + 200, y: h.sy }); p.prompt = { kind: 'hide', id: h.id, x: h.x, y: h.y, need: 0 }; const good = look(); assert.ok(good && good.a === 1, 'the one the key is for'); assert.equal(r.marks.taken[0].word, 'Hide');
  p.prompt = null; assert.ok(look().a <= 0.6, 'others near it are fainter'); guard.x += 400; assert.equal(look(), undefined, 'and with nobody about there is no need'); sim.step(IDLE);
  h.blown = sim.tick + 600; h.blownFor = 1200; p.prompt = null; const bad = look(); assert.notEqual(bad.v, good.v, 'not the same colour');
  for (let n = 0; n < 24; n++) {
    const f = (n * Math.PI) / 12, c = Math.cos(h.angle), s = Math.sin(h.angle), u = Math.cos(f) * (h.w / 2 + 12), v = Math.sin(f) * (h.h / 2 + 12); p.x = h.x + u * c - v * s; p.y = h.y + u * s + v * c; p.prompt = null; look();
    const m = r.marks, q = m.taken[0], x = p.x - m.at.X, y = p.y - m.at.Y; assert.equal(q?.word, 'They know this spot'); assert.ok(Math.abs(q.hold - 0.5) < 0.01, 'half the time is left'); assert.ok(q.x > x + 9 || q.x + q.w < x - 9 || q.y + q.h < y - 42 || q.y > y, `over the runner from ${n}`);
  }
  h.blown = sim.tick; assert.notEqual(look()?.v, bad.v, 'gone when it is over'); assert.ok(!r.marks.taken.some((q) => q.known));
});
