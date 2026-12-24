// Where to go next: what a person at the screen is told, and nobody else.
import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/heist/shell/mind.js'; // here at once, where the page fetches it
import { makeBot } from '../src/heist/sim/bots.js';
import { makeLevel, makeSim } from '../src/heist/shell/parts.js';
import { Guide } from '../src/heist/shell/guide.js';
import { Run } from '../src/heist/shell/run.js';

const start = (seed, difficulty) => { const level = makeLevel(seed, difficulty), sim = makeSim(level, { difficulty, seed }), guide = new Guide(); guide.reset(sim); return { level, sim, guide }; };
const walkable = (sim, open, { path }) => { let x = sim.player.x, y = sim.player.y; for (let i = 0; i < path.length; i += 2) { const n = Math.ceil(Math.hypot(path[i] - x, path[i + 1] - y) / 6); for (let k = 1; k < n; k++) assert.ok(sim.world.nearOpen(open, x + ((path[i] - x) * k) / n, y + ((path[i + 1] - y) * k) / n, 2) >= 0, 'the way runs through a wall'); x = path[i]; y = path[i + 1]; } };

test('there is always one next thing, on a way that can be walked, in every kind of building', () => {
  for (const [seed, difficulty] of [[1, 1], [2, 2.5], [3, 3], [4, 4], [5, 5], [6, 6]]) {
    const { sim, guide, level } = start(seed, difficulty), p = sim.player, order = []; for (let i = 0; i <= sim.goal.need + 1; i++) {
      sim.tick += 10; guide.tick(); const n = guide.next; assert.ok(n, `${level.name}: nothing to do`); order.push(n.kind); assert.ok(n.room && n.m > 0 && !n.forced); walkable(sim, guide.open, n); assert.ok(Math.hypot(n.path.at(-2) - n.x, n.path.at(-1) - n.y) < 60, 'the way does not get there');
      if (n.kind === 'key') for (const o of sim.objectives) if (o.kind === 'key' && !o.taken) assert.ok(n.far <= guide.walk(guide.open, 0, o).far + 1, 'a nearer key');
      p.x = n.x; p.y = n.y; if (n.kind === 'exit') break; const o = sim.objectives[n.id]; o.taken = true; if (o.kind === 'key') { sim.goal.keys++; if (sim.goal.keys === sim.goal.need) for (const d of sim.doors) if (d.lock === 'key') d.locked = false; } else { sim.goal.vault = true; for (const e of sim.exits) e.open = true; }
    }
    assert.deepEqual(order, [...Array(sim.goal.need).fill('key'), 'vault', 'exit']);
  }
});
test('a sealed door sends you round, and says so; with no way round it says to force it', () => {
  let round = 0, force = 0; for (let seed = 1; seed < 9 && !(round && force); seed++) {
    const { sim, guide } = start(seed, 4); guide.tick(); const far = guide.next.far, doors = sim.doors.filter((d) => d.lock === 'alarm');
    for (const d of doors) d.locked = true; sim.tick += 10; guide.tick(); assert.ok(guide.next, 'lost for good'); if (!guide.next.forced && guide.next.far > far + 120) { round++; assert.match(guide.news.join(), /sealed/); }
    for (const d of sim.doors) { d.lock ||= 'alarm'; d.locked = true; } sim.tick += 10; guide.news.length = 0; guide.tick(); if (guide.next.forced) { force++; assert.match(guide.news.join(), /Force/); } for (const c of doors.flatMap((d) => [...sim.world.doorCells[d.id]])) assert.equal(guide.open[c], 0);
  }
  assert.ok(force, 'never had to force one');
});
test('with somebody in tow it leads to the nearest place that takes them, and then back to the job', () => {
  const kinds = new Set(); for (let seed = 1; seed < 9; seed++) {
    const { sim, guide } = start(seed, 1 + (seed % 6)), p = sim.player, a = sim.actors.find((q) => q.kind === 'guard'); guide.tick(); const job = guide.next; sim.knockOut(a.id); a.x = p.x; a.y = p.y; p.carrying = a.id;
    guide.tick(); const n = guide.next; assert.equal(n.kind, 'tuck'); assert.ok(n.name && n.m >= 0); walkable(sim, guide.open, n); kinds.add(n.what); const c = sim.world.nearOpen(guide.open, n.x, n.y, 6); [p.x, p.y] = n.path.length ? n.path.slice(-2) : [p.x, p.y]; assert.ok(c >= 0);
    const q = sim.tuck(p); assert.ok(q, `${n.what}: nothing to press at the end of the way`); assert.equal(`${q.kind}${q.id}`.length > 4, true); p.carrying = null; guide.tick(); assert.equal(guide.next.kind, job.kind);
  }
  assert.ok(kinds.size > 1, 'always the same kind of place');
});
test('it only watches: a night goes the same with it and without, and an agent has none', () => {
  const night = (on) => { const r = new Run({ seed: 11, difficulty: 3 }), b = makeBot('average', 1); b.reset(r.sim); if (!on) r.guide.tick = () => {}; for (let i = 0; i < 2400 && !r.over; i++) r.tick(b.act(r.sim)); assert.equal(Boolean(r.guide.next), on); return JSON.stringify([r.sim.player, r.sim.actors, r.sim.score, r.sim.rand()]); };
  assert.equal(night(true), night(false));
  const bot = makeBot('average', 1), r = new Run({ seed: 11, difficulty: 3 }, { driver: { reset: (s) => bot.reset(s), act: (s) => bot.act(s), after() {} } }); for (let i = 0; i < 60; i++) r.tick(null); assert.equal(r.guide, null); r.takeOver(); r.tick({ moveX: 0, moveY: 0 }); assert.ok(r.guide.next, 'a person who takes over is shown the way');
});
test('marks somebody is looking at turn red, and those behind a wall are heard instead', () => {
  const { sim, guide } = start(3, 3), p = sim.player, a = sim.actors.find((q) => q.kind === 'guard'), r = sim.world; for (const o of sim.actors) if (o !== a) o.gone = true; for (const c of sim.cameras) c.off = Infinity;
  let spot = null; for (let i = 0; i < 24 && !spot; i++) { const x = p.x + Math.cos(i * 0.2618) * 70, y = p.y + Math.sin(i * 0.2618) * 70; if (r.clear(p.x, p.y, x, y, sim.shut)) spot = { x, y }; } assert.ok(spot, 'no room to stand');
  const look = () => { sim.tick += 6 - (sim.tick % 6); guide.listen([]); }, mid = [(p.x + spot.x) / 2, (p.y + spot.y) / 2];
  Object.assign(a, spot, { facing: Math.atan2(p.y - spot.y, p.x - spot.x), glance: 0, mode: 'post' }); look(); assert.ok(guide.watched(...mid)); assert.equal(guide.red, true);
  a.facing += Math.PI; look(); assert.equal(guide.watched(...mid), false, 'behind their back'); assert.equal(guide.red, false); assert.equal(guide.prints.length, 0, 'in plain sight needs no footprints');
  let wall = null; for (let i = 0; i < 48 && !wall; i++) for (const d of [120, 180, 240]) { const x = p.x + Math.cos(i * 0.131) * d, y = p.y + Math.sin(i * 0.131) * d; if (!r.clear(p.x, p.y, x, y, sim.shut)) wall = { x, y }; } Object.assign(a, wall);
  look(); assert.equal(guide.watched(...mid), false, 'through a wall'); guide.listen([{ type: 'step', id: a.id }]); assert.equal(guide.prints.at(-1).id, a.id); const n = guide.prints.length; assert.ok(n > 0);
  Object.assign(a, spot); look(); assert.equal(guide.prints.length, 0, 'come into sight'); Object.assign(a, wall); guide.listen([{ type: 'step', id: a.id }]); assert.equal(guide.prints.length, 1);
  a.x += 4000; for (let i = 0; i < 40; i++) look(); assert.equal(guide.prints.length, 0, 'they fade'); guide.listen([{ type: 'step', id: a.id }]); assert.equal(guide.prints.length, 0, 'out of earshot');
});
test('once they lose you it shows where they think you are, and only then', () => {
  let shown = 0, wrong = 0; for (const seed of [5, 7, 9]) {
    const r = new Run({ seed, difficulty: 2 }), b = makeBot('person', seed); b.reset(r.sim); for (let i = 0; i < 2400 && !r.over; i++) {
      r.tick(b.act(r.sim)); const q = r.guide.ghost, { sim } = r; if (!q || sim.tick % 6) continue; shown++; if (sim.actors.some((a) => !a.gone && !a.down && a.floor <= sim.tick && a.mode !== 'sleep' && a.sees && a.awareness >= 1)) wrong++;
      assert.ok(sim.actors.some((a) => a.fx === q.x && a.fy === q.y), 'a place somebody has in mind');
    }
  }
  assert.ok(shown > 20, `shown ${shown}`); assert.equal(wrong, 0);
});
