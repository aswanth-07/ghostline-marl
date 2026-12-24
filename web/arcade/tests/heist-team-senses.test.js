// The runner of the two-sided game is told nothing about where things are. The
// proof is blunt: everything that stands out of its sight is moved somewhere
// else, and not one of its numbers may change. What counts as out of sight is
// worked out here, wall by wall, without the code under test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rng } from '../src/heist/contract.js';
import { HeistSim } from '../src/heist/sim/index.js';
import { generateLevel } from '../src/heist/level/index.js';
import { Geometry } from '../src/heist/rl/geom.js';
import { HeistEnv, LevelBank, MASK_SIZE } from '../src/heist/rl/env.js';
import { OBS_SIZE } from '../src/heist/rl/observe.js';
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
const unseen = (sim, walls, x, y, slack = 20) => { const [ex, ey] = eye(sim), d = Math.hypot(x - ex, y - ey); return !!sim.player.duct || d > 445 || (1 - reach(walls, ex, ey, x, y)) * d > slack; };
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
    const g = night(d, seed, name), { env, eyes, old } = g, sim = env.sim;
    for (let t = 0; t < 1500 && !env.done; t++) {
      g.next(); if (env.done || t % 4) continue; const was = numbers(env, eyes); again(eyes); assert.equal(differ(numbers(env, eyes), was), 0, 'looking twice shows the same'); moments++;
      const wasOld = env.observe(new Float32Array(OBS_SIZE)), keep = [], walls = blockers(sim), set = (o, k, v) => { keep.push([o, k, o[k]]); o[k] = v; }, shift = (o, kind, x = 'x', y = 'y') => { const [u, v] = elsewhere(sim, walls, R); set(o, x, u); set(o, y, v); count(kind); };
      let vaultSeen = false;
      for (const o of sim.objectives) { if (o.taken) continue; if (!unseen(sim, walls, o.x, o.y)) { shown++; if (o.kind === 'vault') vaultSeen = true; continue; } shift(o, o.kind); if (o.kind !== 'vault' && R() < 0.3) set(o, 'taken', true); }
      for (const d of sim.doors) if (d.lock === 'key' && !unseen(sim, walls, d.x, d.y, 14)) vaultSeen = true;
      if (!vaultSeen) { set(sim.goal, 'need', sim.goal.need + 1 + (t % 3)); count('number of keys'); }
      for (const e of sim.exits) if (unseen(sim, walls, e.x, e.y)) { shift(e, 'exit'); set(e, 'open', !e.open); } else shown++;
      for (const h of sim.hides) if (unseen(sim, walls, h.sx, h.sy, 2)) { shift(h, 'hiding place', 'sx', 'sy'); set(h, 'blown', sim.tick + 900); } else shown++;
      for (const s of [...sim.switches, ...sim.consoles, ...sim.vents]) if (unseen(sim, walls, s.x, s.y)) shift(s, 'switch, console or vent');
      for (const c of sim.cameras) if (unseen(sim, walls, c.x, c.y, 40)) { shift(c, 'camera'); set(c, 'look', R() * 6); }
      for (const a of sim.actors) if (unseen(sim, walls, a.x, a.y, 2)) { shift(a, 'person'); set(a, 'facing', R() * 6); set(a, 'awareness', R()); set(a, 'down', !a.down); } else shown++;
      const door = (d) => [0, 0.25, 0.5, 0.75, 1].every((k) => unseen(sim, walls, d.a[0] + (d.b[0] - d.a[0]) * k, d.a[1] + (d.b[1] - d.a[1]) * k, 14));
      sim.doors.forEach((d, i) => { if (!door(d)) { shown++; return; } const [u, v] = elsewhere(sim, walls, R); set(d, 'a', [u - 20, v]); set(d, 'b', [u + 20, v]); set(d, 'locked', !d.locked); keep.push([sim.shut, i, sim.shut[i]]); sim.shut[i] = 1 - sim.shut[i]; count('door'); });
      again(eyes); const now = numbers(env, eyes); if (differ(now, was)) assert.fail(`difficulty ${d}, decision ${t}: ${[...now].map((v, i) => (v !== was[i] ? nameOf(i) : '')).filter(Boolean).join('; ')}`);
      env.mission.goals.forEach((q) => { if (q.kind !== 'exit') { q.wx = q.x; q.wy = q.y; } }); before += differ(env.observe(new Float32Array(OBS_SIZE)), wasOld) > 0 ? 1 : 0;
      for (const [o, k, v] of keep.reverse()) o[k] = v; again(eyes); assert.equal(differ(numbers(env, eyes), was), 0, 'everything is back in its place');
    }
  }
  assert.ok(moments > 600, `${moments} moments`); assert.ok(shown > 5000, `only ${shown} things were in view, so the test proves little`); for (const k of ['key', 'vault', 'exit', 'hiding place', 'person', 'door', 'camera', 'number of keys']) assert.ok(moved[k] > 300, `${k}: moved only ${moved[k]} times`);
  console.log(`# ${moments} moments, moved while out of sight: ${Object.entries(moved).map(([k, n]) => `${k} ${n}`).join(', ')}; ${shown} things were in view and stayed`);
});

test('moving a thing that is in clear sight does change the numbers', () => {
  const R = rng(5); let tried = 0, noticed = 0;
  for (const [d, seed] of [[2, 710001], [4, 710002]]) {
    const g = night(d, seed, 'expert'), { env, eyes } = g, sim = env.sim;
    for (let t = 0; t < 1200 && !env.done; t++) {
      g.next(); if (env.done || t % 4 || sim.player.duct) continue; const walls = blockers(sim), was = numbers(env, eyes), [ex, ey] = eye(sim);
      for (const o of [...sim.objectives.filter((q) => !q.taken && q.kind !== 'loot'), ...sim.exits]) if (Math.hypot(o.x - ex, o.y - ey) < 430 && reach(walls, ex, ey, o.x, o.y) === 1) { const { x, y } = o; [o.x, o.y] = elsewhere(sim, walls, R); again(eyes); tried++; if (differ(numbers(env, eyes), was)) noticed++; o.x = x; o.y = y; }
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
