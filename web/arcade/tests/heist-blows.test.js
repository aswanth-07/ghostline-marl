// The red ground must tell the truth: whoever stands still outside it is safe
// from a swing, and whoever stands well inside it is not.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sampleLevel } from '../src/heist/sample-level.js';
import { HeistSim } from '../src/heist/sim/index.js';
import { generateLevel } from '../src/heist/level/index.js';
import { blow, reflex, tell } from '../src/heist/sim/mind.js';
import { blowOf, inside } from '../src/heist/render/blows.js';
import { BlendedView } from '../src/heist/shell/loop.js';

const none = { moveX: 0, moveY: 0, sneak: false, dash: false, interact: false, tool: null, aimX: 0, aimY: 0 };
test('the red ground is where a swing lands', () => {
  const sim = new HeistSim(sampleLevel(), { difficulty: 3, seed: 5 }), w = sim.world; for (let i = 0; i < 30; i++) sim.step(none); const start = sim.snapshot();
  let spot = null; for (let x = 0; x < sim.level.width; x += 24) for (let y = 0; y < sim.level.height; y += 24) { let free = 0; for (let k = 0; k < 24; k++) if (w.strideClear(sim.nav, x, y, x + Math.cos(k / 24 * 6.283) * 90, y + Math.sin(k / 24 * 6.283) * 90)) free++; if (!spot || free > spot.free) spot = { x, y, free }; }
  assert.ok(spot.free > 18); let hits = 0, misses = 0;
  for (let u = -30; u <= 96; u += 7) for (let v = -56; v <= 56; v += 7) {
    sim.restore(start); const p = sim.player, a = sim.actors.find((q) => q.kind === 'guard'); for (const q of sim.actors) if (q !== a) q.gone = true; a.x = spot.x; a.y = spot.y; a.facing = 0; p.x = a.x + u; p.y = a.y + v; p.vx = p.vy = p.safe = p.ghost = 0; if (!w.strideClear(sim.nav, a.x, a.y, p.x, p.y)) continue;
    blow(sim, a, 'swing', ''); a.until = sim.tick + 1; tell(sim, a); a.facing = 0; const q = blowOf(a), red = inside(q, u, v, 3), deep = inside(q, u, v, -6), h = p.health; for (let i = 0; i < 20 && a.step !== 3; i++) { sim.tick++; reflex(sim, a); }
    const hit = p.health < h; if (hit) { hits++; assert.ok(red, `hit at ${u}, ${v}, where nothing was red`); } else { misses++; assert.ok(!deep || Math.hypot(u, v) < 14, `red at ${u}, ${v}, but it missed`); }
  }
  assert.ok(hits > 20 && misses > 60, `${hits} hits, ${misses} misses`);
});
test('darts are drawn between two ticks, like everybody else', () => {
  const sim = { tick: 0, player: { x: 0, y: 0, facing: 0 }, actors: [], shots: [{ id: 1, x: 60, y: 30, vx: 60, vy: -120, kind: 'dart' }] }, v = new BlendedView(sim); assert.deepEqual([v.at(1).shots[0].x, v.at(1).shots[0].y], [60, 30]); const half = v.at(0.5).shots[0]; assert.ok(Math.abs(half.x - 59.5) < 1e-9 && Math.abs(half.y - 31) < 1e-9); sim.shots.length = 0; assert.equal(v.at(0.5).shots.length, 0);
});

test('the display shows how nervous the vault is, and says when it calls for help', async () => {
  const { readHud } = await import('../src/heist/shell/parts.js'), { News } = await import('../src/heist/shell/hud.js');
  const sim = new HeistSim(generateLevel(5, 3), { difficulty: 3, seed: 5 }), V = sim.vault, news = new News();
  Object.assign(sim.player, { x: V.x + 20, y: V.y }); assert.equal(readHud(sim).nerves, -1, 'nothing to show before anyone touches it');
  V.shake = 0.5; let h = readHud(sim); assert.equal(h.nerves, 0.5); news.read([], h); assert.equal(news.now, null);
  V.shake = 1; V.called = 9; h = readHud(sim); news.read([], h); assert.match(news.now.text, /calling for help/);
  news.clear(); news.read([], h); assert.equal(news.now, null, 'it is said once');
  V.taken = true; h = readHud(sim); assert.equal(h.called, false); assert.equal(h.nerves, -1);
});
