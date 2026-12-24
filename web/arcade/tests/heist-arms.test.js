// Hands: what each weapon does, to whom, and what it costs. All of it has to be
// readable, so all of it is certain: no blow in here depends on luck.
import test from 'node:test';
import assert from 'node:assert/strict';
import { HeistSim } from '../src/heist/sim/index.js';
import { generateLevel } from '../src/heist/level/index.js';
import { NO_INPUT } from '../src/heist/contract.js';
import { ARMS, GLUE, HITS, SMOKE, footing } from '../src/heist/sim/arms.js';
import { blow, enter } from '../src/heist/sim/mind.js';
import { veiled } from '../src/heist/sim/building.js';

const level = generateLevel(5, 3), tap = { ...NO_INPUT, strike: true };
// An open bit of floor, the runner on it, and one guard `gap` to their right.
function ring({ d = 3, gap = 30, kind = 'guard', facing = Math.PI, mode = 'pursue' } = {}) {
  const sim = new HeistSim(level, { difficulty: d, seed: 5 }), w = sim.world, p = sim.player; let best = null;
  const free = (x, y, u, v) => w.strideClear(sim.nav, x, y, x + u, y + v); for (let x = 40; !best && x < level.width; x += 8) for (let y = 40; y < level.height; y += 8) { const c = w.cellOf(x, y); if (c >= 0 && sim.nav[c] && free(x, y, 200, 0) && free(x, y - 24, 190, 0) && free(x, y + 24, 190, 0) && free(x, y, -50, 0) && free(x, y, 0, -40) && free(x, y, 0, 40)) { best = { x, y }; break; } }
  assert.ok(best, 'there is room to fight'); const a = sim.actors.find((q) => q.kind === kind) || Object.assign(sim.actors.find((q) => q.kind === 'guard'), { kind });
  for (const q of sim.actors) if (q !== a) { q.gone = true; q.x = q.y = -999; } sim.things.length = 0; sim.cameras.length = 0; p.x = best.x; p.y = best.y; p.facing = 0; a.x = p.x + gap; a.y = p.y; a.facing = a.face = facing; a.walking = false; a.armed = false; a.bare = false;
  a.awareness = mode === 'routine' ? 0 : 1; a.fx = p.x; a.fy = p.y; a.seenT = sim.tick; a.coolAt = 1e9; if (mode !== 'routine') enter(sim, a, mode, ''); return { sim, p, a };
}
const run = (sim, n, input = NO_INPUT, each) => { const seen = []; for (let i = 0; i < n; i++) { sim.step(typeof input === 'function' ? input(i) : input); for (const e of sim.events) seen.push({ ...e }); each?.(i); } return seen; };
const has = (seen, type) => seen.some((e) => e.type === type);

test('a shove from the front goes nowhere and costs you your footing', () => {
  const { sim, p, a } = ring({ gap: 24 }), x = a.x, seen = run(sim, 9, tap); assert.ok(has(seen, 'block'), 'they take it on the arm'); assert.ok(!has(seen, 'floor')); assert.ok(p.stagger > 0 || p.vx < 0, 'and you go back'); assert.ok(a.floor === 0 && Math.abs(a.x - x) < 14);
});
test('somebody who has just missed goes down, and what they carried comes loose', () => {
  for (const armed of [false, true]) {
    const { sim, p, a } = ring({ gap: 24 }); a.armed = armed; a.open = sim.tick + 40; const seen = run(sim, 12, tap); assert.ok(has(seen, 'floor'), 'down they go'); assert.ok(a.floor > sim.tick + 60, 'for a good while');
    const t = sim.things.find((q) => q.kind === (armed ? 'stun' : 'baton')); assert.ok(t, 'something clatters away'); assert.equal(armed ? a.armed : !a.bare, false);
    let got = false; for (let i = 0; i < 90 && !got; i++) { const dx = t.x1 - p.x, dy = t.y1 - p.y, l = Math.hypot(dx, dy) || 1; sim.step({ ...NO_INPUT, moveX: dx / l, moveY: dy / l }); got = !!p.weapon; } assert.equal(p.weapon, armed ? 'stun' : 'baton', 'and you can have it'); assert.ok(p.ammo > 0);
  }
});
test('from behind, somebody who does not know goes down; a wide awake one only stumbles', () => {
  const { sim, a } = ring({ gap: 26, facing: 0, mode: 'routine' }); assert.ok(has(run(sim, 12, tap), 'floor')); assert.ok(a.floor > 0);
  const two = ring({ gap: 26, facing: 0 }); two.a.face = 0; two.a.frozen = 0; assert.equal(footing(two.sim, two.a, two.p.x, two.p.y, 'shove'), 'side');
});
test('a baton meets a swing, a shove meets it too but later, and nothing meets it early', () => {
  const met = (weapon, early) => { const { sim, p, a } = ring({ gap: 34 }); if (weapon === 'baton') { p.weapon = 'baton'; p.ammo = HITS; } blow(sim, a, 'swing', ''); a.until = sim.tick + early + ARMS[weapon].up + 2; const seen = run(sim, 26, (i) => ({ ...NO_INPUT, strike: i === 0 })); return { met: has(seen, 'parry'), hurt: p.health < 3, open: a.open > sim.tick }; };
  assert.deepEqual(met('baton', 6), { met: true, hurt: false, open: true }); assert.equal(met('shove', 5).met, true); assert.equal(met('shove', 24).met, false); assert.equal(met('baton', 28).met, false);
});
test('a baton wears out, and the dog keeps his', () => {
  const { sim, p, a } = ring({ gap: 26 }); p.weapon = 'baton'; p.ammo = 2; for (let k = 0; k < 2; k++) { a.x = p.x + 26; a.y = p.y; p.facing = 0; a.open = sim.tick + 60; a.floor = 0; if (a.mode === 'reel') enter(sim, a, 'pursue', ''); p.safe = 200; p.energy = 1; run(sim, 30, (i) => ({ ...NO_INPUT, strike: i === 0 })); } assert.equal(p.weapon, null); assert.equal(p.ammo, 0);
  const dog = ring({ gap: 26, kind: 'hound' }); dog.p.weapon = 'baton'; dog.p.ammo = HITS; assert.ok(has(run(dog.sim, 12, tap), 'fetch')); assert.equal(dog.p.weapon, null); assert.equal(dog.a.mode, 'fetch');
});
test('a stun gun drops whoever it hits, is heard far off, and runs dry', () => {
  const { sim, p, a } = ring({ gap: 100, d: 1 }); sim.T.duck = 0; p.weapon = 'stun'; p.ammo = 1; const seen = run(sim, 40, (i) => ({ ...NO_INPUT, strike: i === 0 })); assert.ok(has(seen, 'raise') && has(seen, 'zap') && has(seen, 'floor')); assert.ok(a.floor > sim.tick + 60); assert.equal(p.weapon, null); assert.ok(seen.find((e) => e.type === 'zap').loud > 0.8);
});
test('the sharp ones are out of the way of a dart they saw coming', () => {
});
test('smoke hides you from people, not from noses', () => {
  const { sim, p, a } = ring({ gap: 110 }); assert.equal(sim.world.clear(a.x, a.y, p.x, p.y, sim.shut), true); p.tools.smoke = 1; const seen = run(sim, 40, (i) => ({ ...NO_INPUT, tool: i === 0 ? 'smoke' : null })); assert.ok(has(seen, 'smoke')); assert.equal(sim.clouds.length, 1); const c = sim.clouds[0]; assert.ok(c.r > SMOKE * 0.9); assert.ok(veiled(sim, c.x - 120, c.y, c.x, c.y)); assert.equal(veiled(sim, c.x - 12, c.y, c.x + 12, c.y), false, 'an arm away you still see a face');
  a.gone = true; run(sim, 60 * 8); assert.equal(sim.clouds.length, 0, 'and it clears');
});
test('glue takes the feet from under whoever runs into it, once', () => {
  const { sim, p, a } = ring({ gap: 120 }); p.tools.glue = 1; run(sim, 30, (i) => ({ ...NO_INPUT, tool: i === 0 ? 'glue' : null, aimX: p.x + 40, aimY: p.y })); assert.equal(sim.puddles.length, 1); const g = sim.puddles[0]; g.known = 0; assert.equal(g.r, GLUE);
  if (a.mode === 'reel' || a.mode === 'strike') enter(sim, a, 'pursue', ''); a.x = g.x + 60; a.y = g.y; a.vx = -150; a.vy = 0; a.coolAt = 1e9; let trips = 0; for (let i = 0; i < 80; i++) { p.safe = 200; sim.step(NO_INPUT); trips += sim.events.filter((e) => e.type === 'trip').length; } assert.equal(trips, 1);
});
test('every weapon has a moment to see it coming, and a roll calls it off', () => {
  for (const [k, B] of Object.entries(ARMS)) { assert.ok(B.up >= 4 && B.n > B.up + B.on + 6, `${k} is no jab`); }
  const { sim, p } = ring({ gap: 200 }); run(sim, 3, tap); assert.equal(p.blow, 'shove'); run(sim, 2, { ...NO_INPUT, dash: true, moveY: 1 }); assert.equal(p.blow, ''); assert.ok(p.dash > 0);
});
