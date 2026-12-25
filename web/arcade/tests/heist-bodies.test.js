// Somebody is asleep on the floor. Where they can go, how long that buys, and
// who comes looking for them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { HeistSim } from '../src/heist/sim/index.js';
import { generateLevel } from '../src/heist/level/index.js';
import { NO_INPUT } from '../src/heist/contract.js';
import { enter, reel, startSearch } from '../src/heist/sim/mind.js';
import { roomy } from '../src/heist/sim/bodies.js';

const levels = [];
const level = (n) => (levels[n] ||= generateLevel(300 + n, 3));
// A night with nobody about but the guards asked for.
function night(want, n = 0, crew = 1) {
  for (; ; n++) {
    assert.ok(n < 12, 'a building that has one'); const sim = new HeistSim(level(n), { difficulty: 3, seed: 7 }), spot = want(sim); if (!spot) continue;
    const g = sim.actors.filter((a) => a.kind === 'guard'); if (g.length < crew) continue; for (const a of sim.actors) if (g.indexOf(a) < 0 || g.indexOf(a) >= crew) { a.gone = true; a.x = a.y = -999; }
    sim.cameras.length = 0; sim.things.length = 0; sim.roll = null; sim.rollAt = 0; return { sim, p: sim.player, a: g[0], b: g[1], spot };
  }
}
const run = (sim, n, input = NO_INPUT) => { const seen = []; for (let i = 0; i < n && !sim.done; i++) { sim.step(typeof input === 'function' ? input(i) : input); for (const e of sim.events) seen.push({ ...e }); } return seen; };
const press = (sim) => { const s = run(sim, 2, { ...NO_INPUT, interact: true }); return [...s, ...run(sim, 14)]; };
// Asleep at your feet with nothing on the belt worth taking, and your feet right beside the spot.
function asleep(sim, a, x, y) { const p = sim.player; p.x = x; p.y = y; p.vx = p.vy = 0; a.x = x; a.y = y; a.armed = false; a.bare = a.floored = true; sim.knockOut(a.id); a.upAt = sim.tick + 60 * 40; run(sim, 8); assert.equal(p.prompt?.kind, 'drag'); press(sim); assert.equal(p.carrying, a.id); }
const kind = (k) => (sim) => sim.hides.find((h) => h.kind === k) || null, deep = (sim) => sim.hides.find((h) => roomy(h) && Math.hypot(h.sx - h.x, h.sy - h.y) < 60) || null;

test('every building has a chute and plenty of other places, all of them within reach', () => {
  for (const d of [1, 6]) for (let s = 0; s < 8; s++) {
    const sim = new HeistSim(generateLevel(900 + s, d), { difficulty: d, seed: s }), w = sim.world, home = w.field(w.open, sim.level.spawn.x, sim.level.spawn.y);
    assert.ok(sim.chutes.length >= 1, `${s} at ${d}: a chute`); assert.ok(sim.chutes.length + sim.hides.length >= 5, `${s} at ${d}: ${sim.hides.length} hides`);
    for (const c of sim.chutes) { const i = w.nearOpen(w.open, c.sx, c.sy, 2); assert.ok(i >= 0 && home[i] !== 65535, 'you can walk up to it'); }
  }
});
test('a skip takes two, you hear it, and the first one out climbs over the edge', () => {
  const { sim, p, a, b, spot: h } = night(deep, 0, 2); asleep(sim, a, h.sx, h.sy); assert.equal(p.prompt.kind, 'stash'); assert.equal(p.prompt.id, h.id); const up = a.upAt, seen = press(sim);
  assert.ok(seen.some((e) => e.type === 'stash' && e.text === 'deep')); assert.equal(p.carrying, null); assert.equal(a.hide, h.id); assert.equal(h.under, a.id); assert.equal(h.actor, -1, 'there is room for one more'); assert.ok(a.upAt > up + 60 * 20); assert.ok(!sim.evidence.some((e) => e.kind === 'body'));
  asleep(sim, b, h.sx, h.sy); press(sim); assert.equal(h.actor, b.id); assert.equal(sim.stats.tucked, 2); a.upAt = sim.tick; run(sim, 8); assert.equal(a.down, false); assert.equal(h.under, b.id); assert.equal(h.actor, -1); assert.ok(Math.hypot(a.x - h.sx, a.y - h.sy) < 30);
});
test('down the chute is loud, and it is a long way round', () => {
  const { sim, p, a, spot: c } = night((s) => s.chutes[0]); asleep(sim, a, c.sx, c.sy); const up = a.upAt; assert.equal(p.prompt.kind, 'chute'); const seen = press(sim);
  assert.ok(seen.some((e) => e.type === 'chute')); assert.ok(a.gone && a.fell); assert.ok(a.upAt >= up + 60 * 50); assert.equal(p.carrying, null); p.x = c.sx; run(sim, 60); assert.ok(a.gone);
  a.upAt = sim.tick; run(sim, 8); const e = sim.frontDoor(); assert.ok(!a.gone && !a.down); assert.ok(Math.hypot(a.x - e.x, a.y - e.y) < 80, 'back in by the door');
});
test('on a sofa they pass for asleep, until somebody is right there', () => {
  const { sim, p, a, b, spot: s } = night((q) => q.seats.find((t) => q.hides.every((h) => Math.hypot(h.sx - t.x, h.sy - t.y) > 60) && q.chutes.every((h) => Math.hypot(h.sx - t.x, h.sy - t.y) > 60)), 0, 2);
  asleep(sim, a, s.x, s.y); assert.equal(p.prompt.kind, 'seat'); press(sim); assert.equal(a.seat, true); assert.equal(a.pose, 'sit'); assert.equal(sim.spotBy[s.id], a.id, 'the seat is taken'); const e = sim.evidence.find((q) => q.kind === 'body'); assert.equal(e.nap, true);
  p.hidden = true; b.ref = a.id; b.x = a.x; b.y = a.y; enter(sim, b, 'help', ''); const seen = run(sim, 60 * 4); assert.equal(a.down, false); assert.equal(a.seat, false); assert.equal(b.mode === 'call', false, 'nobody radios in a nap'); assert.ok(!seen.some((q) => q.type === 'alarm_up'));
  const two = night((q) => q.seats[0]); asleep(two.sim, two.a, two.spot.x, two.spot.y); press(two.sim); if (two.a.seat) { run(two.sim, 8); assert.notEqual(two.p.prompt?.kind, 'drag', 'a second press does not undo it'); two.a.upAt = two.sim.tick; run(two.sim, 8); assert.equal(two.a.seat, false); assert.equal(two.a.down, false); }
});
test('a guard who opens the lid finds who is in there, and gets them up', () => {
  const { sim, p, a, b, spot: h } = night(deep, 0, 2); asleep(sim, a, h.sx, h.sy); press(sim); p.x = p.y = 30; p.hidden = true; b.x = h.sx; b.y = h.sy; startSearch(sim, b, h.sx, h.sy, 1);
  b.places = [{ x: h.sx, y: h.sy, hide: h.id, face: h.face, sure: true }]; b.at = 0; const seen = run(sim, 60 * 5); assert.equal(a.hide, -1); assert.equal(h.under, -1); assert.equal(a.down, false); assert.ok(seen.some((e) => e.type === 'say' && e.text.includes(a.name)));
});
test('somebody who has gone quiet is looked for where they were meant to be, not where they are', () => {
  const { sim, p, a, b, spot: h } = night(deep, 0, 2); a.dueX = b.x; a.dueY = b.y; asleep(sim, a, h.sx, h.sy); press(sim); a.dueX = b.x; a.dueY = b.y; a.upAt = 1e9; p.hidden = true; b.act = null; b.nerves = 0; b.mode = 'routine';
  assert.equal(sim.missing(b), null, 'not yet'); a.outAt = sim.tick - 60 * 200; const e = sim.missing(b); assert.equal(e.kind, 'seek'); assert.equal(e.x, a.dueX); assert.ok(a.sought); assert.equal(sim.missing(b), null, 'one goes, not all of them');
  sim.seek(b, a.id); assert.equal(b.mode, 'search'); assert.equal(b.seek, a.id); b.places = []; const seen = run(sim, 60 * 6); assert.ok(seen.some((q) => q.type === 'radio' || q.type === 'say')); assert.equal(sim.stats.reports > 0, true, 'and it goes out on the radio');
});
test('put to sleep from as far as a hand reaches, the next press takes hold of them', () => {
  const { sim, p, a, spot: h } = night(deep), way = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => (k * Math.PI) / 4).find((q) => sim.world.clear(h.sx, h.sy, h.sx + Math.cos(q) * 44, h.sy + Math.sin(q) * 44, sim.shut)); assert.ok(way !== undefined);
  p.x = h.sx; p.y = h.sy; p.vx = p.vy = 0; a.pocket = null; a.armed = false; for (let i = 0; i < 6; i++) { a.x = p.x + Math.cos(way) * 30; a.y = p.y + Math.sin(way) * 30; a.facing = a.face = way; sim.step(NO_INPUT); } assert.equal(p.prompt?.kind, 'takedown'); press(sim); assert.equal(a.down, true); run(sim, 20);
  assert.equal(p.prompt?.kind, 'arm', 'first what is on their belt'); run(sim, 30, { ...NO_INPUT, interact: true }); assert.equal(p.weapon, 'baton'); run(sim, 14);
  assert.equal(p.prompt?.kind, 'drag', 'lying there with nothing to press'); press(sim); assert.equal(p.carrying, a.id);
});
test('shoved into an open skip, they stay there for a bit', () => {
  const { sim, p, a, spot: h } = night(deep); p.x = p.y = 30; p.hidden = true; const dx = h.x - h.sx, dy = h.y - h.sy, l = Math.hypot(dx, dy); a.x = h.sx; a.y = h.sy; enter(sim, a, 'routine', ''); reel(sim, a, dx / l, dy / l, 220, 40); const seen = run(sim, 20);
  assert.ok(seen.some((e) => e.type === 'dunk')); assert.equal(a.hide, h.id); run(sim, 60 * 7); assert.equal(a.down, false); assert.equal(a.hide, -1);
});
test('a night with sleepers in every kind of place comes back the same from a snapshot', () => {
  const { sim, a, b, spot: h } = night((s) => (s.chutes.length ? deep(s) : null), 0, 2); asleep(sim, a, h.sx, h.sy); press(sim); asleep(sim, b, sim.chutes[0].sx, sim.chutes[0].sy); press(sim); const s = sim.snapshot(), one = run(sim, 60 * 100).length, x = JSON.stringify(sim.actors.map((q) => [q.x, q.y, q.mode])); sim.restore(s); assert.equal(run(sim, 60 * 100).length, one); assert.equal(JSON.stringify(sim.actors.map((q) => [q.x, q.y, q.mode])), x);
});
