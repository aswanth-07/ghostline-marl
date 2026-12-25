// The runner of the two-sided game is told nothing about where things are. The
// proof is blunt: everything that stands out of its sight is moved somewhere
// else, and not one of its numbers may change. What counts as out of sight is
// worked out here, wall by wall, without the code under test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rng } from '../src/heist/contract.js';
import { Uses } from '../src/heist/rl/team/uses.js';
import { HeistSim } from '../src/heist/sim/index.js';
import { generateLevel } from '../src/heist/level/index.js';
import { Geometry } from '../src/heist/rl/geom.js';
import { HeistEnv, LevelBank } from '../src/heist/rl/env.js';
import { HANDS, MASK_SIZE, mayPress } from '../src/heist/rl/team/hands.js';
import { canSlam } from '../src/heist/rl/adapter.js';
import { MOVES, OBS_SIZE } from '../src/heist/rl/observe.js';
import { TeamBatch } from '../src/heist/rl/team/batch.js';
import { fighter } from '../src/heist/rl/team/fighter.js';
import { SIGNALS } from '../src/heist/rl/team/life.js';
import { runner } from '../src/heist/rl/team/players.js';
import { SENSES, SENSE_SIZE, Senses, senseSlot } from '../src/heist/rl/team/sense.js';

const bank = new LevelBank((s, d) => generateLevel(s, d), 40);
// Every wall, tall thing and shut door the eye cannot get past, tried one by one.
function blockers(sim) {
  const { level } = sim, out = []; for (const loop of level.floor) loop.forEach((a, i) => out.push([a, loop[(i + 1) % loop.length]]));
  for (const q of level.props) if (q.solid && q.tall) { const c = Math.cos(q.angle), s = Math.sin(q.angle), k = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [q.x + (u * q.w * c - v * q.h * s) / 2, q.y + (u * q.w * s + v * q.h * c) / 2]); k.forEach((a, i) => out.push([a, k[(i + 1) % 4]])); }
  level.doors.forEach((d, i) => { if (sim.shut[i] === 1) out.push([d.a, d.b]); }); return out;
}
// How far the eye gets from (x, y) towards (u, v), as a share of the way.
function reach(walls, x, y, u, v) {
  let best = 1; const dx = u - x, dy = v - y;
  for (const [a, b] of walls) { const ex = b[0] - a[0], ey = b[1] - a[1], den = dx * ey - dy * ex; if (Math.abs(den) < 1e-9) continue; const t = ((a[0] - x) * ey - (a[1] - y) * ex) / den, r = ((a[0] - x) * dy - (a[1] - y) * dx) / den; if (t >= 0 && t < best && r >= 0 && r <= 1) best = t; }
  return best;
}
const eye = (sim) => { const p = sim.player; return p.hide >= 0 ? [p.outX, p.outY] : [p.x, p.y]; };
// Out of sight: too far off, or with something in the way more than `slack` units short of it (things on a wall stand in it).
// Smoke hides as well: more than a hand's breadth of it on the way, and nothing nearer than an arm's length.
const unseen = (sim, walls, x, y, slack = 20) => { const [ex, ey] = eye(sim), d = Math.hypot(x - ex, y - ey); if (sim.player.duct || d > 445 || (1 - reach(walls, ex, ey, x, y)) * d > slack) return true; if (d <= 35 || smoke(sim, ex, ey, x, y) <= 27) return false; behindSmoke++; return true; };
let behindSmoke = 0;
// The longest stretch of the way that runs through one cloud, paced out in small steps.
function smoke(sim, x, y, u, v) { const d = Math.hypot(u - x, v - y), n = Math.ceil(d / 0.25); let most = 0; for (const c of sim.clouds) { let k = 0; for (let i = 0; i < n; i++) { const t = (i + 0.5) / n; if (Math.hypot(x + (u - x) * t - c.x, y + (v - y) * t - c.y) < c.r) k++; } most = Math.max(most, (k / n) * d); } return most; }
// Nothing of a round patch can be seen: the eye reaches no spot of it in any direction.
const patchUnseen = (sim, walls, x, y, r) => { const [ex, ey] = eye(sim); if (sim.player.duct) return true; for (let i = 0; i < 256; i++) { const a = (i / 256) * Math.PI * 2, far = Math.min(446, reach(walls, ex, ey, ex + Math.cos(a) * 1000, ey + Math.sin(a) * 1000) * 1000 + 14), t = Math.max(0, Math.min(far, (x - ex) * Math.cos(a) + (y - ey) * Math.sin(a))); if (Math.hypot(ex + Math.cos(a) * t - x, ey + Math.sin(a) * t - y) < r + 6) return false; } return true; };
// Litter the building with all that a fight leaves behind, some of it right by the runner.
function litter(sim, R) {
  const spot = () => { const p = sim.player; if (R() < 0.45) { const a = R() * 6.28, d = 30 + R() * 260; return [p.x + Math.cos(a) * d, p.y + Math.sin(a) * d]; } return [R() * sim.level.width, R() * sim.level.height]; }, id = () => sim.nextThing++;
  for (let i = 0; i < 2; i++) { const [x, y] = spot(); sim.clouds.push({ id: id(), x, y, r: 8, t: 0, until: sim.tick + 420 }); }
  for (let i = 0; i < 2; i++) { const [x, y] = spot(); sim.puddles.push({ id: id(), x, y, r: 34, t: 0, until: sim.tick + 600, known: 0 }); }
  for (const kind of ['baton', 'stun']) { const [x, y] = spot(); if (sim.things.filter((t) => t.kind === kind).length < 6) sim.things.push({ id: id(), kind, ammo: 1 + Math.floor(R() * 3), x0: x, y0: y, x1: x, y1: y, x, y, z: 0, t: 0, n: 14, state: 'down', until: 0, next: 0 }); }
}
const elsewhere = (sim, walls, R) => { for (let i = 0; i < 400; i++) { const x = R() * sim.level.width, y = R() * sim.level.height; if (unseen(sim, walls, x, y, 30)) return [x, y]; } throw new Error('nowhere is out of sight'); };

function night(d, seed, name) {
  const env = new HeistEnv({ Sim: HeistSim, bank }), old = new Float32Array(OBS_SIZE); env.reset({ rung: 3 + d, seed }); const eyes = new Senses(); eyes.reset(env.sim, env.geo);
  const play = runner(name, env, seed, old), watch = env.onTick; env.onTick = (e) => { if (watch) watch(e); eyes.tick(1 / 60); };
  return { env, eyes, old, next() { env.observe(old); const a = play(); env.decide(...a); while (!env.tick()); env.settle(); eyes.look(); } };
}
const numbers = (env, eyes, out = new Float32Array(SENSE_SIZE)) => { env.clock.limit = env.limit; env.clock.left = Math.max(0, env.limit - (env.sim.time - env.startTime)); eyes.write(out, 0, null, null, env.clock); return out; };
// look() also counts the steps taken since the last look, so looking again has to start from the same place.
const again = (eyes) => { const x = eyes.lastX - eyes.stepX, y = eyes.lastY - eyes.stepY; eyes.lastX = x; eyes.lastY = y; eyes.look(); };
const differ = (a, b) => { let n = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++; return n; };
const nameOf = (i) => { const l = SENSES.findLast((q) => q.at <= i); return `${l.name} ${Math.floor((i - l.at) / l.cols)}: ${l.columns[(i - l.at) % l.cols]}`; };

test('everything out of sight can be moved, opened, locked or taken and not one number changes', () => {
  const R = rng(77), moved = {}; let moments = 0, shown = 0, before = 0; const count = (k) => { moved[k] = (moved[k] || 0) + 1; };
  for (const [d, seed, name] of [[1, 700001, 'expert'], [2.5, 700002, 'skilled'], [4, 700003, 'expert'], [5, 700004, 'skilled'], [6, 700005, 'expert'], [3, 700006, 'random'], [6, 700007, 'random']]) {
    const g = night(d, seed, name), { env, eyes } = g, sim = env.sim;
    for (let t = 0; t < 1500 && !env.done; t++) {
      if (t % 70 === 20) litter(sim, R); g.next(); if (env.done || t % 4) continue; const was = numbers(env, eyes); again(eyes); assert.equal(differ(numbers(env, eyes), was), 0, 'looking twice shows the same'); moments++;
      const wasOld = env.observe(new Float32Array(OBS_SIZE)), keep = [], walls = blockers(sim), set = (o, k, v) => { keep.push([o, k, o[k]]); o[k] = v; }, shift = (o, kind, x = 'x', y = 'y') => { const [u, v] = elsewhere(sim, walls, R); set(o, x, u); set(o, y, v); count(kind); };
      let vaultSeen = false;
      for (const o of sim.objectives) { if (o.taken) continue; if (!unseen(sim, walls, o.x, o.y)) { shown++; if (o.kind === 'vault') vaultSeen = true; continue; } shift(o, o.kind); if (o.kind !== 'vault' && R() < 0.3) set(o, 'taken', true); }
      for (const d of sim.doors) if (d.lock === 'key' && !unseen(sim, walls, d.x, d.y, 14)) vaultSeen = true;
      if (!vaultSeen) { set(sim.goal, 'need', sim.goal.need + 1 + (t % 3)); count('number of keys'); }
      for (const e of sim.exits) if (unseen(sim, walls, e.x, e.y)) { shift(e, 'exit'); set(e, 'open', !e.open); } else shown++;
      for (const h of sim.hides) if (unseen(sim, walls, h.sx, h.sy, 2)) { shift(h, 'hiding place', 'sx', 'sy'); set(h, 'blown', sim.tick + 900); } else shown++;
      for (const s of [...sim.switches, ...sim.consoles, ...sim.vents]) if (unseen(sim, walls, s.x, s.y)) shift(s, 'switch, console or vent');
      for (const c of sim.cameras) if (unseen(sim, walls, c.x, c.y, 40)) { shift(c, 'camera'); set(c, 'look', R() * 6); }
      for (const a of sim.actors) if (unseen(sim, walls, a.x, a.y, 2)) { shift(a, 'person'); set(a, 'facing', R() * 6); set(a, 'awareness', R()); set(a, 'down', !a.down); set(a, 'open', sim.tick + 40); set(a, 'floor', sim.tick + 40); set(a, 'armed', !a.armed); set(a, 'bare', !a.bare); } else shown++;
      for (const q of sim.things) if (q.state === 'down' && (q.kind === 'baton' || q.kind === 'stun')) { if (unseen(sim, walls, q.x, q.y, 2)) { shift(q, 'weapon on the floor'); set(q, 'ammo', q.ammo + 1); } else shown++; }
      for (const q of sim.puddles) if (unseen(sim, walls, q.x, q.y, 2)) shift(q, 'puddle'); else shown++;
      const door = (d) => [0, 0.25, 0.5, 0.75, 1].every((k) => unseen(sim, walls, d.a[0] + (d.b[0] - d.a[0]) * k, d.a[1] + (d.b[1] - d.a[1]) * k, 14));
      sim.doors.forEach((d, i) => { if (!door(d)) { shown++; return; } const [u, v] = elsewhere(sim, walls, R); set(d, 'a', [u - 20, v]); set(d, 'b', [u + 20, v]); set(d, 'locked', !d.locked); keep.push([sim.shut, i, sim.shut[i]]); sim.shut[i] = 1 - sim.shut[i]; count('door'); });
      const spots = sim.clouds.map((c) => { if (!patchUnseen(sim, walls, c.x, c.y, c.r)) { shown++; return null; } for (let i = 0; i < 40; i++) { const x = R() * sim.level.width, y = R() * sim.level.height; if (patchUnseen(sim, walls, x, y, c.r)) return [x, y]; } return null; });
      sim.clouds.forEach((c, i) => { if (spots[i]) { set(c, 'x', spots[i][0]); set(c, 'y', spots[i][1]); count('cloud of smoke'); } });
      again(eyes); const now = numbers(env, eyes); if (differ(now, was)) assert.fail(`difficulty ${d}, decision ${t}: ${[...now].map((v, i) => (v !== was[i] ? nameOf(i) : '')).filter(Boolean).join('; ')}`);
      env.mission.goals.forEach((q) => { if (q.kind !== 'exit') { q.wx = q.x; q.wy = q.y; } }); before += differ(env.observe(new Float32Array(OBS_SIZE)), wasOld) > 0 ? 1 : 0;
      for (const [o, k, v] of keep.reverse()) o[k] = v; again(eyes); assert.equal(differ(numbers(env, eyes), was), 0, 'everything is back in its place');
    }
  }
  assert.ok(moments > 600, `${moments} moments`); assert.ok(shown > 5000, `only ${shown} things were in view, so the test proves little`); for (const k of ['key', 'vault', 'exit', 'hiding place', 'person', 'door', 'camera', 'number of keys', 'weapon on the floor', 'puddle', 'cloud of smoke']) assert.ok(moved[k] > 300, `${k}: moved only ${moved[k]} times`);
  assert.ok(behindSmoke > 1000, `only ${behindSmoke} things were hidden by smoke alone`);
  console.log(`# ${moments} moments, ${behindSmoke} times smoke alone hid something, moved while out of sight: ${Object.entries(moved).map(([k, n]) => `${k} ${n}`).join(', ')}; ${shown} things were in view and stayed`);
});

test('moving a thing that is in clear sight does change the numbers', () => {
  const R = rng(5); let tried = 0, noticed = 0;
  for (const [d, seed] of [[2, 710001], [4, 710002]]) {
    const g = night(d, seed, 'expert'), { env, eyes } = g, sim = env.sim;
    for (let t = 0; t < 1200 && !env.done; t++) {
      g.next(); if (env.done || t % 4 || sim.player.duct) continue; if (t % 60 === 0) { sim.things = sim.things.filter((q) => !q.ammo); sim.puddles.length = 0; litter(sim, R); sim.clouds.length = 0; } const walls = blockers(sim), was = numbers(env, eyes), [ex, ey] = eye(sim);
      for (const o of [...sim.objectives.filter((q) => !q.taken && q.kind !== 'loot'), ...sim.exits, ...sim.puddles, ...sim.things.filter((q) => q.state === 'down' && q.ammo).slice(-2)]) if (Math.hypot(o.x - ex, o.y - ey) < 430 && reach(walls, ex, ey, o.x, o.y) === 1) { const { x, y } = o; [o.x, o.y] = elsewhere(sim, walls, R); again(eyes); tried++; if (differ(numbers(env, eyes), was)) noticed++; o.x = x; o.y = y; }
      again(eyes);
    }
  }
  assert.ok(tried > 60, `${tried} tries`); assert.equal(noticed, tried);
});

test('the same walk feels the same until something that lies elsewhere comes into sight', () => {
  // Two copies of one empty building with the keys, the vault, the prizes and the ways out in other places.
  let same = 0, parted = 0;
  for (let k = 0; k < 24; k++) {
    const seed = 720001 + (k % 6), one = generateLevel(seed, 3), two = structuredClone(one), R = rng(seed * 31 + k), any = () => { const r = one.rooms[Math.floor(R() * one.rooms.length)].polygon; return r.reduce((s, q) => [s[0] + q[0] / r.length, s[1] + q[1] / r.length], [R() * 20, R() * 20]); };
    for (const o of [...two.objectives, ...two.exits]) [o.x, o.y] = any(); const start = any(), secret = (sim) => { const walls = blockers(sim); return [...sim.objectives, ...sim.exits].every((o) => unseen(sim, walls, o.x, o.y, 30)); };
    const runs = [one, two].map((level) => { const sim = new HeistSim(level, { difficulty: 3, seed: 9, people: 0, cameras: 0 }), geo = new Geometry(level).fork(), eyes = new Senses(); [sim.player.x, sim.player.y] = start; eyes.reset(sim, geo); return { sim, geo, eyes, out: new Float32Array(SENSE_SIZE) }; });
    const clock = { left: 1, limit: 1 }, roam = rng(seed + 1 + k); let move = 1, n = 0;
    for (let t = 0; t < 900; t++) {
      if (!runs.every((r) => secret(r.sim))) { if (t) parted++; break; } if (n-- <= 0) { n = 4 + roam.int(14); move = roam.int(8); } const u = Math.cos(move * Math.PI / 4), v = Math.sin(move * Math.PI / 4);
      for (const r of runs) { for (let i = 0; i < 6; i++) { r.sim.step({ moveX: u, moveY: v, sneak: false, dash: i === 0 && t % 11 === 0, interact: t % 5 < 2, tool: null, aimX: 0, aimY: 0 }); r.eyes.tick(1 / 60); } r.eyes.syncDoors(); r.eyes.look(); r.eyes.write(r.out, 0, null, null, clock); }
      if (!runs.every((r) => secret(r.sim))) continue; const i = [...runs[0].out].findIndex((q, j) => q !== runs[1].out[j]); assert.equal(i, -1, i < 0 ? '' : `seed ${seed}, decision ${t}: ${nameOf(i)}`); same++;
    }
  }
  assert.ok(same > 100, `${same} moments apart`); console.log(`# ${same} moments the same, ${parted} walks went on until something came into sight`);
});

test('every goal is in clear sight from where it can be used, and the number of keys is read off the vault', () => {
  let checked = 0;
  for (let i = 0; i < 24; i++) {
    const d = 1 + (i % 6), env = new HeistEnv({ Sim: HeistSim, bank }).reset({ rung: 3 + d, seed: 730000 + i }), { sim } = env, eyes = new Senses(), p = sim.player; eyes.reset(sim, env.geo); eyes.syncDoors();
    const near = (x, y) => { const c = env.routes.nearest(x, y, true); return [((c % env.routes.w) + 0.5) * env.routes.cell, (((c / env.routes.w) | 0) + 0.5) * env.routes.cell]; };
    for (const [list, kind] of [[sim.objectives.filter((o) => o.kind === 'key'), 'key'], [sim.objectives.filter((o) => o.kind === 'vault'), 'vault'], [sim.exits, 'exit']]) for (const o of list) {
      [p.x, p.y] = near(o.x, o.y); again(eyes); const out = numbers(env, eyes); let row = -1; for (let r = 0; r < 4; r++) if (out[senseSlot('things', `is ${kind}`, r)] && Math.abs(out[senseSlot('things', 'dx', r)] * 440 - (o.x - p.x)) < 0.01) row = r;
      assert.ok(row >= 0, `building ${730000 + i}: the ${kind} cannot be seen from beside it`); checked++; if (kind === 'vault') assert.equal(Math.round(out[senseSlot('things', 'locks still shut /4', row)] * 4), sim.goal.need);
    }
  }
  assert.ok(checked > 120, `${checked}`); assert.ok(MASK_SIZE > 0);
});

test('the new buttons do what they say: a blow is on offer only with a guard or a locker in reach, smoke and glue only while there are some', () => {
  let blows = 0, clouds = 0, puddles = 0, felled = 0; const R = rng(41), mask = new Uint8Array(MASK_SIZE), at = MASK_SIZE - HANDS.length;
  for (const seed of [730001, 730002, 730003, 730004, 730005, 730006]) {
    const g = night(4, seed, 'skilled'), { env, eyes, old } = g, { sim } = env, play = runner('skilled', env, seed, old); sim.player.tools.smoke = sim.player.tools.glue = 2;
    for (let t = 0; t < 1500 && !env.done; t++) {
      env.observe(old); let [move, pace, act] = play(); mayPress(env, eyes, mask, 0); const { strikes } = sim.stats, near = [...eyes.seen.values()].some((m) => Math.hypot(m.x - sim.player.x, m.y - sim.player.y) < 270 && m.m !== 3);
      const can = HANDS.map((_, i) => mask[at + i]); assert.ok(!can[5] || sim.player.tools.smoke > 0); assert.ok(!can[6] || sim.player.tools.glue > 0); if (can[7]) assert.ok(near || canSlam(sim), 'a blow at nobody, and no locker to slam'); let pick = -1;
      if (can[7]) pick = 7; else if (near && R() < 0.03) pick = can[5] ? 5 : can[6] ? 6 : -1; if (pick >= 0) { act = pick; pace = 0; } const { smoke, glue } = sim.player.tools;
      env.decide(move, pace, act); while (!env.tick()); env.settle(); eyes.look();
      if (pick === 7) blows += sim.stats.strikes - strikes; if (pick === 5 && sim.player.tools.smoke < smoke) clouds++; if (pick === 6 && sim.player.tools.glue < glue) puddles++;
    }
    felled += sim.stats.floored + sim.stats.trips + sim.stats.parries;
  }
  assert.ok(blows > 20 && clouds > 2 && puddles > 1 && felled > 2, `${blows} blows, ${clouds} smoke, ${puddles} glue, ${felled} guards put off their feet`);
});

test('a way is off the list only when pushing that way gets the runner nowhere', () => {
  const R = rng(43), mask = new Uint8Array(MASK_SIZE); let off = 0, open = 0, held = 0;
  for (const seed of [100047, 730002, 730004, 730006]) {
    const env = new HeistEnv({ Sim: HeistSim, bank }).reset({ rung: 3, seed }), { sim } = env, eyes = new Senses(); eyes.reset(sim, env.geo); let way = 1;
    const goes = (m) => { const keep = sim.snapshot(), p = sim.player, { x, y } = p; p.vx = p.vy = 0; for (let i = 0; i < 6; i++) sim.step({ moveX: MOVES[m][0], moveY: MOVES[m][1] }); const far = Math.hypot(sim.player.x - x, sim.player.y - y); sim.restore(keep); return far; };
    for (let t = 0; t < 1500 && !env.done; t++) {
      eyes.look(); mayPress(env, eyes, mask, 0); assert.equal(mask[0], 1);
      const shut = [1, 2, 3, 4, 5, 6, 7, 8].filter((m) => !mask[m]); assert.ok(shut.length < 8, 'nowhere left to go');
      for (const m of shut) { off++; assert.ok(goes(m) < 3, `building ${seed}, moment ${t}: way ${m} does lead somewhere`); }
      if (t % 25 === 0) for (let m = 1; m < 9; m++) if (mask[m]) { open++; if (goes(m) < 0.5) held++; }
      if (R() < 0.05 || !mask[way]) { const free = [1, 2, 3, 4, 5, 6, 7, 8].filter((m) => mask[m]); way = free[Math.floor(R() * free.length)]; } env.decide(way, 0, 0); while (!env.tick()); env.settle();
    }
  }
  assert.ok(off > 300 && held < open * 0.06, `${off} ways off the list; of ${open} on it ${held} led nowhere`);
});

// The script the runner learns to fight from. All it is ever handed is the list of what the runner senses,
// so one moment written down by hand is enough to see what it makes of it.
test('the sparring partner meets a swing, rolls through a lunge and finishes whoever is down, all from the senses alone', () => {
  const STRIKE = HANDS.indexOf('strike'), GRAB = HANDS.indexOf('interact');
  const moment = (person, self = {}, hands = []) => {
    const o = new Float32Array(SENSE_SIZE), put = (field, list) => { for (const [k, v] of Object.entries(list)) o[senseSlot(field, k)] = v; };
    for (let i = 0; i < 32; i++) { o[senseSlot('walls', 'free distance to walk', i)] = 1; o[senseSlot('sight', 'clear distance to look', i)] = 1; }
    put('self', { energy: 1, health: 1, 'can dash': 1, 'takedowns left /3': 1, ...self }); put('people', { present: 1, closeness: 1, 'is guard': 1, 'mood hunting': 1, ...person }); for (const h of hands) o[senseSlot('hands', h)] = 1; return fighter()(1, o)();
  };
  const near = { dx: 40 / 440 }, east = 1;
  assert.deepEqual(moment({ ...near, 'about to strike': 1, 'seconds until the blow': 0.2, 'how far it reaches': 0.3, 'blow is a swing': 1 }), [east, 0, STRIKE]);
  assert.equal(moment({ ...near, 'about to strike': 1, 'seconds until the blow': 0.4, 'how far it reaches': 0.3, 'blow is a swing': 1 })[2], 0, 'too early for a shove');
  assert.equal(moment({ dx: 60 / 440, 'about to strike': 1, 'seconds until the blow': 0, 'how far it reaches': 0.4, 'blow is a lunge': 1 })[1], 2, 'a lunge is rolled through');
  assert.deepEqual(moment({ ...near, 'off balance': 1 }), [east, 0, STRIKE]);
  assert.deepEqual(moment({ dx: 15 / 440, 'on the floor': 1 }, {}, ['interact would: takedown']), [0, 0, GRAB]);
});

test('the sparring partner gets through guarded buildings it knows nothing about', () => {
  const night = new TeamBatch({ Sim: HeistSim, bank, envs: 1, judge: false }), ends = [];
  night.add(Array.from({ length: 6 }, (_, i) => ({ id: i, runner: 'fighter', team: 'script', setup: { rung: 4, seed: 700_000 + i } }))); night.start();
  while (night.slots[0].night) { night.step([0, 0, 0], [0]); ends.push(...night.ends.map((e) => e.outcome)); }
  assert.ok(ends.filter((e) => e === 'escaped').length >= 5, ends.join(' '));
});

test('the quiet sparring partner gets away too, is made out far less often, and what its tools were good for is counted', () => {
  const nights = (name, rung = 4, length = 8) => {
    const night = new TeamBatch({ Sim: HeistSim, bank, envs: 1, judge: false }), ends = [], paid = { 'made out': 0, watched: 0 };
    night.add(Array.from({ length }, (_, i) => ({ id: i, runner: name, team: 'script', setup: { rung, seed: 700_000 + i } }))); night.start();
    while (night.slots[0].night) { night.step([0, 0, 0], [0]); ends.push(...night.ends); for (const k in paid) paid[k] += night.signals[SIGNALS.indexOf(k)]; }
    const sum = (k) => ends.reduce((a, e) => a + e.life[k], 0); return { away: ends.filter((e) => e.outcome === 'escaped').length, sum, paid, ends };
  };
  const loud = nights('fighter'), quiet = nights('shade'), busy = nights('shade', 5, 2);
  assert.ok(quiet.away >= 7, `${quiet.away} of 8`);
  assert.ok(quiet.sum('watched') < 0.8 * loud.sum('watched') && quiet.sum('spotted') < 0.8 * loud.sum('spotted'), `in sight ${quiet.sum('watched')} s against ${loud.sum('watched')}, spotted ${quiet.sum('spotted')} against ${loud.sum('spotted')}`);
  for (const r of [loud, quiet]) {
    for (const k of ['coins', 'ringers', 'pulses', 'smokes', 'glues']) assert.ok(r.sum(`${k}_worked`) <= r.sum(k), k);
    assert.equal(['coins', 'ringers', 'pulses', 'smokes', 'glues'].reduce((a, k) => a + r.sum(k), 0), r.sum('tools'), 'every tool that left the pocket is counted once');
    for (const e of r.ends) assert.equal(e.life.clean, e.life.spotted + e.life.screamed + e.life.on_camera ? 0 : 1);
    assert.equal(r.paid['made out'], r.sum('spotted') + r.sum('screamed') + r.sum('on_camera'), 'the signal says every time it was made out, once');
  }
  assert.ok(quiet.sum('coins') + quiet.sum('ringers') > 0 && quiet.sum('guards_sent') > 0, 'something it threw had a guard go and look');
  assert.ok(busy.sum('slams_worked') > 0 && busy.sum('slams_worked') <= busy.sum('slams'), 'a locker it slammed had a guard go and look in that locker');
  assert.ok(loud.sum('disarms') + quiet.sum('disarms') > 0, 'took a weapon off somebody it put to sleep');
  assert.equal(loud.sum('hauled') + quiet.sum('hauled'), 0, 'nobody saw it hide, so nobody pulled it out');
});

test('somebody who cries out over and over is one cry, not hundreds', () => {
  const night = new TeamBatch({ Sim: HeistSim, bank, envs: 1, judge: false }); night.add([{ id: 0, runner: 'shade', team: 'script', setup: { rung: 4, seed: 700_000 } }]); night.start();
  const { sim } = night.slots[0].env, uses = new Uses().reset(sim), cry = (n) => { let made = 0; for (let i = 0; i < n; i++) { sim.stats.screams++; made += uses.look(0.1, false); } return made; };
  assert.equal(cry(200), 1); sim.tick += 400; assert.equal(cry(1), 1); assert.equal(uses.t.screamed, 2);
});
