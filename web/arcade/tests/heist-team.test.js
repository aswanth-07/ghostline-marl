// The guards' own minds: asking changes nothing, nobody is told what they could
// not know, every order can be carried out, and a night with a team in it can be
// played back and gone back to.
import test from 'node:test';
import assert from 'node:assert/strict';
import { HeistSim } from '../src/heist/sim/index.js';
import { generateLevel } from '../src/heist/level/index.js';
import { Pilot } from '../src/heist/rl/pilot.js';
import { plan } from '../src/heist/rl/tasks.js';
import { rng } from '../src/heist/contract.js';
import { CTX, Echo, ROW, ROWS, TeamMind } from '../src/heist/rl/team/mind.js';
import { CTX_NAMES, ROW_NAMES } from '../src/heist/rl/team/observe.js';
import { TYPES, optionsFor } from '../src/heist/rl/team/options.js';
import { listening } from '../src/heist/sim/orders.js';

const levels = new Map();
function night(d, i, brain, { until = 9e9, each = null, runner = 'skilled' } = {}) {
  const p = plan({ rung: 3 + d, seed: 100000 + i }), key = `${p.levelSeed}@${p.levelDifficulty}`; if (!levels.has(key)) levels.set(key, generateLevel(p.levelSeed, p.levelDifficulty));
  const level = levels.get(key), sim = new HeistSim(level, { difficulty: p.difficulty, seed: p.simSeed }), pilot = new Pilot(runner).reset(sim, level), team = brain === undefined ? null : new TeamMind(brain).attach(sim);
  const g = { sim, level, pilot, team, go(end = until) { while (!sim.done && sim.tick < end) { sim.step(pilot.act(sim)); pilot.after(); const id = team ? team.after() : -1; if (each && each(g, id) === false) break; } return g; }, sum: () => `${pilot.env.checksum()}:${sim.tick}` }; return g;
}
const anything = (seed) => { const R = rng(seed); return { choose: (c, r, mask) => { const ok = []; for (let i = 0; i < ROWS; i++) if (mask[i]) ok.push(i); return ok[Math.floor(R() * ok.length)]; } }; };

test('a team that always carries on plays the scripted night to the bit', () => {
  for (const [d, i] of [[1, 3], [3, 1], [4.5, 0], [6, 2]]) { const plain = night(d, i).go(9000).sum(), asked = night(d, i, { choose: () => 0 }).go(9000); assert.equal(asked.sum(), plain, `difficulty ${d}`); if (d > 1) assert.ok(asked.team.asks > 20, `${asked.team.asks} questions at ${d}`); }
});

test('nobody is told what they could not know', () => {
  const R = rng(5), size = (n) => new Float32Array(n), A = [size(CTX), size(ROWS * ROW), new Uint8Array(ROWS)], B = [size(CTX), size(ROWS * ROW), new Uint8Array(ROWS)]; let looked = 0, alone = 0;
  const each = ({ sim, team }, id) => {
    if (id < 0) return; const h = team.know.byId[id], a = h.a; if (looked++ % 3 && h.live) return; team.observe(id, ...A); const keep = [sim.snapshot(), sim.actors, sim.player, sim.objectives, sim.hides], p = sim.player;
    // Move the runner across the building, empty their pockets, and scramble every note the sim keeps for itself.
    p.x = R() * sim.level.width; p.y = R() * sim.level.height; p.vx = R() * 90; p.vy = R() * 90; p.health = 1; p.energy = R(); p.hide = -1; p.hidden = R() < 0.5; p.sneaking = R() < 0.5; p.room = 0;
    for (let i = 0; i < sim.likely.length; i++) { sim.likely[i] = R(); sim.roomClaim[i] = R() * 99999; sim.roomSeen[i] = R() * 9999; } sim.claims = [{ x: a.x, y: a.y, by: -5, until: 9e9 }]; sim.goal.keys = 3; sim.goal.exit = !sim.goal.exit; sim.seenAt = sim.hotAt = sim.tick; sim.evidence = []; sim.scent = []; sim.shots = []; sim.alarm.quiet = 7; sim.thefts = 9;
    for (const o of sim.objectives) if (!h.on.gone[o.id] && o.kind !== 'vault') o.taken = !o.taken; for (const q of sim.hides) { q.actor = R() < 0.5 ? 3 : -1; q.blown = R() < 0.5 ? 9e9 : 0; }
    for (const b of sim.actors) if (b !== a && (!h.live || !team.know.byId[b.id])) { b.x = R() * sim.level.width; b.y = R() * sim.level.height; b.mode = 'pursue'; b.sees = true; b.down = !b.down; } if (!h.live) { alone++; sim.lastReport = { kind: 'seen', x: 1, y: 2, vx: 3, vy: 4, sure: 1, by: 0, room: 0, tick: sim.tick }; }
    team.options = optionsFor(team.know, h); team.observe(id, ...B); assert.deepEqual(B, A, `guard ${id} at ${sim.tick}`);
    sim.restore(keep[0]); for (const q of team.know.heads) q.a = sim.actors[q.id];
  };
  for (const [d, i] of [[2, 1], [4, 1], [5, 3]]) { const g = night(d, i, null, { until: 7200, each: (n, id) => { if (n.sim.tick === 1500) for (const a of n.sim.actors) if (a.kind === 'guard' && a.id % 2) { a.mute = true; a.missAt = n.sim.tick + 3000; } return each(n, id); } }).go(); assert.ok(g.team.asks > 30); }
  assert.ok(looked > 200, `${looked} questions`); assert.ok(alone > 10, `${alone} of them from somebody without a radio`);
});

test('every order on offer can be carried out, and can be read before it happens', () => {
  const MODE = { point: 'respond', room: 'respond', hide: 'search', door: 'hold', exit: 'hold', vault: 'hold', key: 'hold', listen: 'hold', call: 'call' }, count = {};
  for (const [d, i] of [[2, 0], [4, 1], [5.5, 2]]) night(d, i, { choose: (c, r, mask, team, id) => {
    let row = 0, low = Infinity; for (let k = 1; k < ROWS; k++) if (mask[k] && !team.options[k].mine) { const n = count[TYPES[team.options[k].type]] || 0; if (n < low) { low = n; row = k; } }
    const o = team.options[row], a = team.sim.actors[id], t = TYPES[o.type]; assert.ok(listening(team.sim, a)); if (!row) return 0; count[t] = (count[t] || 0) + 1;
    const saved = team.sim.snapshot(), was = a.mode; assert.ok(team.sim.direct(id, o.order), `${t} from ${was}`); if (MODE[t]) assert.equal(a.mode, MODE[t]); else assert.ok(a.mode === 'pursue' || a.mode === 'challenge');
    if (MODE[t] === 'respond' || MODE[t] === 'search' || (MODE[t] === 'hold' && t !== 'listen')) { assert.ok(a.frozen >= 6, 'a beat first'); assert.ok(a.thought.length > 3); } team.sim.restore(saved); for (const q of team.know.heads) q.a = team.sim.actors[q.id]; return row; } }, { until: 9000 }).go();
  for (const t of TYPES.slice(1)) assert.ok(count[t] > 0, `nobody was ever offered: ${t}`);
});

test('a night with a team in it plays back from its log, and goes on the same from a kept moment', () => {
  const one = night(4, 1, anything(11)).go(8000), two = night(4, 1, new Echo(one.team.log)).go(8000); assert.ok(one.team.log.length > 40); assert.equal(two.sum(), one.sum());
  const g = night(4, 2, { choose: (c, r, mask, team) => { const ok = []; for (let i = 0; i < ROWS; i++) if (mask[i]) ok.push(i); return ok[(team.sim.tick / 6) % ok.length | 0]; } }).go(4000), sim = g.sim.snapshot(), mind = g.team.snapshot(), idle = { moveX: 0, moveY: 0 };
  const on = () => { const s = []; for (let t = 0; t < 2400 && !g.sim.done; t++) { g.sim.step(idle); g.team.after(); if (t % 60 === 0) for (const a of g.sim.actors) s.push(a.x, a.y, a.mode); } return s; };
  const first = on(); g.sim.restore(sim); g.team.restore(mind); assert.deepEqual(on(), first);
});

test('the numbers have names, stay in range, and most of them get used', () => {
  assert.equal(CTX_NAMES.length, CTX); assert.equal(ROW_NAMES.length, ROW); assert.equal(new Set(CTX_NAMES).size, CTX); const used = new Set();
  night(5, 1, null, { until: 9000, each: ({ team }, id) => { if (id < 0) return; team.observe(id, team.ctx, team.rows, team.mask); assert.equal(team.mask[0], 1); team.ctx.forEach((v, i) => { assert.ok(v >= -2 && v <= 2, `${CTX_NAMES[i]} is ${v}`); if (v) used.add(i); }); for (const v of team.rows) assert.ok(v >= -2 && v <= 2); } }).go();
  assert.ok(used.size > CTX * 0.8, `${used.size} of ${CTX}`);
});
