// The renderer: it draws any building in any style, only ever reads the game,
// loads without holding a frame up, and never puts one label over another.
import { Senses } from '../src/heist/render/senses.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { dirOf } from '../src/heist/art/actors.js';
import { THEME_IDS as THEMES } from '../src/heist/art/themes.js';
import { EVENTS } from '../src/heist/contract.js';
import { generateLevel } from '../src/heist/level/index.js';
import { Blows, KINDS, SHOTS, blowOf, due, inside } from '../src/heist/render/blows.js';
import { HeistRenderer } from '../src/heist/render/index.js';
import { HeistSim } from '../src/heist/sim/index.js';
import { createCanvas, drawn } from './heist-art-canvas.js';

const STILL = { moveX: 0, moveY: 0, sneak: 0, dash: 0, interact: 0, tool: null, aimX: 0, aimY: 0 }, RUN = { ...STILL, moveX: 0.7, moveY: 0.7 };
const screen = createCanvas(1280, 720).getContext('2d');
const copy = (v) => { const up = []; return JSON.stringify(v, function keep(key, x) { if (typeof x === 'function') return undefined; if (x && typeof x === 'object') { while (up.length && up.at(-1) !== this) up.pop(); if (up.includes(x)) return '(loop)'; up.push(x); if (x instanceof Map || x instanceof Set) return [...x].length; } return x; }); };
const seen = (level, sim) => copy([level.rooms, level.props, level.lights, level.doors, sim.player, sim.actors, sim.doors, sim.lights, sim.cameras, sim.objectives, sim.alarm, sim.goal]);
const start = (seed, difficulty, theme) => { const level = generateLevel(seed, difficulty, theme); return { level, sim: new HeistSim(level, { difficulty, seed }) }; };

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
  for (let i = 0; i < 30; i++) { r.update(1 / 60, sim, {}); r.draw(screen, 1280, 720, sim, {}); } const { taken } = r.marks; assert.ok(taken.length >= 3, 'the key to press and at least two voices');
  for (const [i, a] of taken.entries()) for (const b of taken.slice(0, i)) assert.ok(a.x >= b.x + b.w || b.x >= a.x + a.w || a.y >= b.y + b.h || b.y >= a.y + a.h, 'two labels overlap');
  // the strip the shell keeps for its own words stays free, and a title picture is silent
  r.draw(screen, 1280, 720, sim, { keep: { top: 200 } }); const top = 200 / r.camera.zoom; for (const q of r.marks.taken.slice(1)) assert.ok(q.y >= top, 'a voice behind the message bar'); r.draw(screen, 1280, 720, sim, { title: true, focus: { x: p.x, y: p.y } }); assert.equal(r.marks.taken.length, 0);
});
test('a lamp keeps its old picture while a door swings', () => {
  const { level, sim } = start(3, 3), r = new HeistRenderer({ createCanvas, live: true }); r.setLevel(level, sim); while (!r.ready) r.update(1 / 60, sim, {}); r.iris = Infinity; const step = () => { r.update(1 / 60, sim, {}); r.draw(screen, 1280, 720, sim, {}); };
  for (let i = 0; i < 400; i++) step(); const lit = r.lamps.filter((q) => q.pic); assert.ok(lit.length > 1, 'lamps near the runner are drawn'); const key = lit.map((q) => q.key); for (const d of level.doors) d.open = !d.open; for (const d of sim.doors || []) if (d !== level.doors[d.id]) d.open = !d.open;
  for (let i = 0; i < 400; i++) { step(); assert.ok(lit.every((q) => q.pic), 'a lamp went out'); } assert.ok(lit.some((q, i) => q.key !== key[i]), 'the light follows the door');
});
test('the agent’s view is drawn from its own numbers, and hides what is not in them', () => {
  const { level, sim } = start(3, 3), r = new HeistRenderer({ createCanvas }); r.setLevel(level, sim); r.iris = Infinity; const p = sim.player, other = sim.actors[0], rows = 32;
  const fields = [['walls', rows, ['free distance to walk', 'closed door', 'hiding place', 'glass', 'low furniture']], ['people', 2, ['present', 'in view now', 'seconds since seen', 'dx', 'dy', 'awareness of me']], ['danger', 9, ['in a cone']]]; let size = 0; const layout = fields.map(([name, n, columns]) => { const l = { name, at: size, rows: n, cols: columns.length, columns }; size += n * columns.length; return l; });
  const data = new Float32Array(size); for (let i = 0; i < rows; i++) data[i * 5] = 0.2; const senses = { Lens: Senses, data, layout, view: 440, x: p.x, y: p.y, choice: [3, 0, 0] }; other.x = p.x + 60; other.y = p.y; const keep = copy([sim.player, sim.actors]);
  const frame = (o) => { for (let i = 0; i < 40; i++) { r.update(1 / 60, sim, o); r.draw(screen, 1280, 720, sim, o); } }; const veil = (x, y) => { const s = r.senses, w = s.c.width, X = Math.floor(r.view.X), Y = Math.floor(r.view.Y); return s.d[(Math.round(y) - Y) * w + Math.round(x) - X] >>> 24; };
  frame({ senses }); assert.ok(veil(p.x, p.y + 30) < 40, 'what it sees stays bright'); for (const [x, y] of [[0, -110], [110, 0], [-110, 20], [0, 120]]) assert.ok(veil(p.x + x, p.y + y) > 180, 'the rest is dark'); assert.equal(r.senses.known(sim).size, 0, 'nobody is marked who is not in the numbers');
  const k = layout[1].at; data.set([1, 1, 0, 60 / 440, 0, 0.5], k); frame({ senses }); assert.ok(r.senses.known(sim).has(other)); assert.equal(copy([sim.player, sim.actors]), keep, 'the game was changed'); frame({}); assert.equal(r.senses.k, 0, 'and it goes away again');
});
const guard = (o) => ({ kind: 'guard', pose: 'windup', facing: 0, attack: 'swing', attackIn: 0.2, attackFor: 0.5, attackReach: 72, attackArc: 1.2, ...o });
test('a blow shows on the floor before it lands, and where', () => {
  assert.equal(blowOf(guard({ attack: '', attackIn: 0 })), null); assert.equal(blowOf({ kind: 'guard', pose: 'run', facing: 0 }), null); const told = blowOf(guard({ attack: 'lunge', attackReach: 116, attackIn: 0.25 })); assert.deepEqual([told.shape, told.reach, told.k], ['lane', 116, 0.5]);
  const swing = blowOf(guard()); for (const [x, y, hit] of [[50, 0, 1], [40, 24, 1], [-30, 0, 0], [95, 0, 0], [40, 44, 0]]) assert.equal(inside(swing, x, y), !!hit, `swing at ${x},${y}`); assert.ok(inside(told, 105, 10)); assert.ok(!inside(told, 60, 40)); assert.ok(due(told, 100, 0) > due(told, 30, 0), 'it takes a moment to get there');
  const { level, sim } = start(3, 3), r = new HeistRenderer({ createCanvas }), p = sim.player, a = sim.actors[0]; r.setLevel(level, sim); a.x = p.x - 30; a.y = p.y; a.facing = 0; const step = (n) => { while (n-- > 0) { r.update(1 / 60, sim, {}); r.draw(screen, 1280, 720, sim, {}); } }; step(30);
  for (const kind of Object.keys(KINDS)) {
    Object.assign(a, guard({ kind: a.kind, attack: kind, pose: kind === 'aim' ? 'point' : 'windup' })); const before = copy([p, sim.actors]); step(2); assert.ok(r.blows.closing?.left > 0, `the runner stands in a ${kind}`); assert.equal(copy([p, sim.actors]), before, 'the game was changed');
    a.attack = ''; r.ingest([{ type: 'strike', x: a.x, y: a.y, id: a.id, loud: 0.5, text: kind }], sim); step(1); assert.equal(r.blows.closing, null); assert.equal(r.blows.smears.length, kind === 'aim' ? 0 : 1, kind); step(30); assert.equal(r.blows.smears.length, 0);
  }
  assert.equal(r.actors.tick('windup', 0.6, 0), r.actors.tick('windup', 5, 0), 'a wind-up is held, not begun again');
});
test('every blow and every shot that the game knows has a drawing', () => {
  const code = readFileSync(new URL('../src/heist/sim/mind.js', import.meta.url), 'utf8'), blows = new Set([...code.matchAll(/\bblow\(sim, a, '(\w+)'/g)].map((m) => m[1])), shots = new Set([...code.matchAll(/shots\.push\(\{[^}]*kind: '(\w+)'/g)].map((m) => m[1]));
  for (const k of blows) assert.ok(KINDS[k], `no drawing for the blow "${k}"`); for (const k of shots) assert.ok(SHOTS.test(k), `no drawing for the shot "${k}"`);
  const look = (o) => new Blows(createCanvas).pose(guard(o)), poses = ['swing', 'lunge', 'aim'].map((k) => look({ attack: k, pose: k === 'aim' ? 'point' : 'windup' })); assert.equal(new Set(poses).size, 3, 'each wind-up looks different'); assert.equal(look({ attack: '', mode: 'strike', blow: 'aim', pose: 'point' }), 'shoot'); assert.equal(look({ attack: '', pose: 'point' }), 'point');
});
test('a dart is followed to its end, and a numbed runner shows it', () => {
  const { level, sim } = start(3, 3), r = new HeistRenderer({ createCanvas }), p = sim.player; r.setLevel(level, sim); const step = () => { r.update(1 / 60, sim, {}); r.draw(screen, 1280, 720, sim, {}); }, z = { id: 7, by: 1, x: p.x - 60, y: p.y, z: 16, vx: 430, vy: 0, t: 0, kind: 'dart' }; step(); sim.shots = [z];
  for (let i = 0; i < 5; i++) { z.x += 7; z.t++; step(); } assert.ok(r.fx.darts.has(7)); assert.ok(r.fx.bits.length > 2, 'it leaves a trail'); assert.ok(r.blows.closing, 'and the runner is warned'); z.y += 60; step(); assert.equal(r.blows.closing, null, 'not of one that goes by');
  const n = r.fx.rays.length; sim.shots = []; step(); assert.equal(r.fx.darts.size, 0); assert.equal(r.fx.rays.length, n + 1, 'it breaks on the wall'); sim.shots = [{ ...z, id: 8, x: p.x - 8, y: p.y }]; step(); sim.shots = []; p.slow = 60; r.ingest([{ type: 'hit', x: p.x, y: p.y, id: 1, loud: 0.5, text: 'dart' }], sim); assert.equal(r.fx.words.at(-1).text, 'Stunned'); assert.equal(r.fx.darts.size, 0); step();
});

test('a vent is one move: a leap in, a crawl and a climb out, with no jump anywhere', () => {
  let level, sim, seed = 4; do ({ level, sim } = start(seed++, 3, 'skyline')); while (!sim.vents.length && seed < 40); assert.ok(sim.vents.length, 'some building has ducts');
  const r = new HeistRenderer({ createCanvas }), p = sim.player, v = sim.vents[0]; r.setLevel(level, sim); p.x = v.outX; p.y = v.outY; let ticks = 0, most = 0; const step = (press) => { sim.step({ ...STILL, interact: press }); r.ingest(sim.events, sim); r.update(1 / 60, sim, {}); r.draw(screen, 1280, 720, sim, {}); };
  for (let i = 0; i < 90 && !p.duct; i++) step(1); assert.ok(p.duct, 'the runner climbs in');
  const n = p.duct.n, seen = [], him = () => r.stage(sim, () => true, r.time).find((it) => it.id === 'player'), eye = () => [r.duct.cx, r.duct.cy]; let was = eye(), far = 0, feet = him();
  while (r.duct && ticks++ < 400) {
    const d = r.duct, now = eye(), it = him(); far = Math.max(far, Math.hypot(now[0] - was[0], now[1] - was[1])); was = now; assert.ok(d.u >= most); most = d.u; assert.ok(d.s1 > -9 && d.s1 < d.far + 1, 'never past the end of the duct');
    seen.push(d.body ? d.body.pose : 'crawl'); assert.equal(Boolean(it), Boolean(d.body), 'in the duct they are not among the furniture'); assert.ok(it || d.show > 0.5, 'and never out of sight'); if (it && feet) assert.ok(Math.hypot(it.x - feet.x, it.at - feet.at) < 9, 'no jump in one frame'); feet = it; step(0);
  }
  assert.deepEqual(seen.filter((q, i) => q !== seen[i - 1]), ['dive', 'crawl', 'climb']); assert.ok(seen.filter((q) => q === 'climb').length > 12); assert.ok(far < 8, `the eye never leaps (${far.toFixed(1)})`); assert.ok(seen.length > n);
  assert.ok(most > 0.9); step(0); assert.equal(r.duct, null); assert.equal(r.vents.tin, null, 'and it is forgotten afterwards'); assert.deepEqual(r.vents.lids, [], 'both gratings are shut'); assert.ok(him(), 'back on their feet');
});

test('somebody knocked out falls, lies, is hauled by the shoulders and gets back up', () => {
  const { level, sim } = start(4, 2, 'skyline'), r = new HeistRenderer({ createCanvas }), p = sim.player, a = sim.actors.find((q) => q.kind === 'guard'); r.setLevel(level, sim);
  for (const q of sim.actors) q.gone = q !== a; p.x = a.x - 18; p.y = a.y; a.facing = 1; const pose = () => r.stance(a, false, r.walk.get(a.id), sim)[0], step = (n, input = STILL) => { for (let i = 0; i < n; i++) { sim.step(input); r.ingest(sim.events, sim); r.update(1 / 60, sim, {}); } };
  step(1); sim.knockOut(a.id); a.upAt = 1e9; step(4); assert.equal(pose(), 'fall'); step(40); assert.equal(pose(), 'down'); assert.equal(r.walk.get(a.id).lies.at, 1, 'as they fell');
  p.carrying = a.id; a.dragged = true; step(30, { ...STILL, moveX: -1 }); if (p.carrying !== null) { const [mine, look] = r.stance(p, true, r.walk.get('player'), sim), to = Math.atan2(a.y - p.y, a.x - p.x); assert.equal(mine, 'haul'); assert.ok(Math.cos(look - to) > 0.99, 'facing them'); assert.ok(Math.cos(r.walk.get(a.id).lies.at - to) > 0.9, 'head toward the runner'); }
  p.carrying = null; a.dragged = false; p.x += 4000; const was = r.walk.get(a.id).lies.at; a.upAt = sim.tick; step(12); assert.equal(pose(), 'rise'); assert.equal(r.walk.get(a.id).lies.at, was, 'no spinning on the floor'); step(40); assert.equal(a.mode, 'wake'); assert.equal(pose(), 'brace');
});

test('a dog sleeps curled up with its face in view, a frightened cleaner hides their head, and a dog at heel still sits', () => {
  const { level, sim } = start(3, 3, 'skyline'), r = new HeistRenderer({ createCanvas }); r.setLevel(level, sim); const as = (kind, mode, id = 2) => r.stance({ id, kind, mode, pose: 'sit', facing: 1, mood: 'calm' }, false, {}, sim);
  for (let id = 0; id < 9; id++) { const [pose, look] = as('hound', 'sleep', id); assert.equal(pose, 'nap'); assert.ok(dirOf(look) >= 9 && dirOf(look) <= 12); }
  assert.equal(as('hound', 'routine')[0], 'sit'); assert.equal(as('cleaner', 'cower')[0], 'cower'); assert.equal(as('worker', 'routine')[0], 'sit');
});

test('the words over a thing step aside while a blow is coming, and the progress stays', () => {
  const { level, sim } = start(3, 3, 'skyline'), r = new HeistRenderer({ createCanvas }); r.setLevel(level, sim);
  const p = { x: 100, y: 100, vx: 0, vy: 0, hold: 0.4, prompt: { kind: 'vault', id: 1, x: 110, y: 90, need: 3 } }, calm = r.marks.ask(r, p, {}, 0, 0); assert.ok(calm.word);
  r.blows.closing = blowOf(guard()); const tense = r.marks.ask(r, p, {}, 0, 0); assert.equal(tense.word, undefined); assert.equal(tense.hold, 0.4); assert.ok(tense.y > p.y - 20, 'under the feet');
  r.update(1 / 60, sim, {}); assert.equal(r.blows.closing, null, 'forgotten once the blow has gone');
});

test('no speech stands on the runner or on the warning of a blow, and it is nearly always still said', () => {
  const { level, sim } = start(4, 5, 'skyline'), r = new HeistRenderer({ createCanvas }), p = sim.player, men = sim.actors.filter((a) => a.kind === 'guard').slice(0, 3); r.setLevel(level, sim);
  const over = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h, SAY = ['Stop right there!', 'Got you!', 'Over here, by the vault!', 'Nowhere left to run!']; let said = 0, asked = 0;
  for (const a of sim.actors) { a.gone = !men.includes(a); a.say = ''; }
  for (let n = 0; n < 48; n++) {
    men.forEach((a, i) => { const f = (n * Math.PI) / 8 + i * 2.1, d = 30 + (n % 5) * 8; Object.assign(a, { x: p.x + Math.cos(f) * d, y: p.y + Math.sin(f) * d, facing: f + Math.PI, pose: i ? 'run' : 'windup', mode: 'strike', mood: 'hunting', awareness: 1, attack: i ? null : ['swing', 'lunge', 'aim'][n % 3], attackIn: 0.3, attackFor: 0.5, say: i > n % 3 ? '' : SAY[(n + i) % 4] }); });
    for (let k = 0; k < 6; k++) { r.update(1 / 60, sim, {}); r.camera.x = p.x; r.camera.y = p.y; r.draw(screen, 1280, 720, sim, { zoom: 2 }); }
    const c = r.marks, X = c.at.X, Y = c.at.Y, me = { x: p.x - X - 9, y: p.y - Y - 42, w: 18, h: 44 }; asked += men.filter((a) => a.say).length; said += c.said.length;
    for (const v of c.said) {
      assert.ok(!over(v, me), `words over the runner, turn ${n}`);
      for (const a of men) { const q = blowOf(a); if (q) for (let u = 14; u < q.reach; u += 10) assert.ok(!over(v, { x: a.x + Math.cos(a.facing) * u - X - 3, y: a.y + Math.sin(a.facing) * u - Y - 3, w: 6, h: 6 }), `words over a ${q.kind}, turn ${n}`); }
    }
  }
  assert.ok(said > asked * 0.9, `only ${said} of ${asked} said`);
});

test('the key to press never covers the runner, from any side of the vault', () => {
  const { level, sim } = start(4, 5, 'skyline'), r = new HeistRenderer({ createCanvas }), p = sim.player, v = sim.objectives.find((o) => o.kind === 'vault'); r.setLevel(level, sim); for (const a of sim.actors) a.gone = true;
  for (let n = 0; n < 24; n++) for (const d of [12, 26, 40]) { const f = (n * Math.PI) / 12; p.x = v.x + Math.cos(f) * d; p.y = v.y + Math.sin(f) * d; p.prompt = { kind: 'vault', id: v.id ?? 0, x: v.x, y: v.y, need: 5 }; p.hold = 0.4; r.update(1 / 60, sim, {}); r.camera.x = p.x; r.camera.y = p.y; r.draw(screen, 1280, 720, sim, { zoom: 2 });
    const c = r.marks, q = c.taken[0], x = p.x - c.at.X, y = p.y - c.at.Y; assert.ok(q.word, 'no prompt'); assert.ok(q.x > x + 9 || q.x + q.w < x - 9 || q.y + q.h < y - 42 || q.y > y, `over the runner from ${n}, ${d}`); }
});

test('no mark over a head stands on the runner, and it is nearly always still shown', () => {
  const { level, sim } = start(4, 5, 'skyline'), r = new HeistRenderer({ createCanvas }), p = sim.player, men = sim.actors.filter((a) => a.kind === 'guard').slice(0, 3); r.setLevel(level, sim); for (const a of sim.actors) { a.gone = !men.includes(a); a.say = ''; }
  const over = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h; let shown = 0, asked = 0;
  for (let n = 0; n < 64; n++) {
    men.forEach((a, i) => { const f = (n * Math.PI) / 16 + i * 2.1, d = 14 + (n % 5) * 7, hot = (n + i) % 3; Object.assign(a, { x: p.x + Math.cos(f) * d, y: p.y + Math.sin(f) * d, facing: f + Math.PI, pose: hot ? 'run' : 'idle', mode: hot ? 'chase' : 'look', mood: hot ? 'hunting' : 'calm', awareness: hot ? 1 : 0.6, sees: true }); });
    for (let k = 0; k < 3; k++) { r.update(1 / 60, sim, {}); r.camera.x = p.x; r.camera.y = p.y; r.draw(screen, 1280, 720, sim, { zoom: 2 });
      const c = r.marks, me = { x: p.x - c.at.X - 9, y: p.y - c.at.Y - 42, w: 18, h: 44 }; asked += 3; shown += c.taken.length; for (const v of c.taken) assert.ok(!over(v, me), `a mark over the runner, turn ${n}`); }
  }
  assert.ok(shown > asked * 0.95, `only ${shown} of ${asked} shown`);
});

test('the dial of the vault never covers the runner, with or without a key to press', () => {
  const { level, sim } = start(4, 5, 'skyline'), r = new HeistRenderer({ createCanvas }), p = sim.player, v = sim.objectives.find((o) => o.kind === 'vault'); r.setLevel(level, sim); for (const a of sim.actors) a.gone = true; v.shake = 0.6;
  for (const key of [true, false]) for (let n = 0; n < 24; n++) for (const d of [8, 20, 32, 44, 56]) { const f = (n * Math.PI) / 12; p.x = v.x + Math.cos(f) * d; p.y = v.y + Math.sin(f) * d; p.prompt = key ? { kind: 'vault', id: v.id ?? 0, x: v.x, y: v.y, need: 5 } : null; p.hold = key ? 0.4 : 0; r.update(1 / 60, sim, {}); r.camera.x = p.x; r.camera.y = p.y; r.draw(screen, 1280, 720, sim, { zoom: 2 });
    const c = r.marks, q = c.taken.find((o) => o.k !== undefined), x = p.x - c.at.X, y = p.y - c.at.Y; assert.ok(q, 'no dial'); assert.ok(q.x > x + 9 || q.x + q.w < x - 9 || q.y + q.h < y - 42 || q.y > y, `over the runner from ${n}, ${d}`); }
});
test('a lamp at rest lies in the picture of the floor once, and one that goes out leaves it', () => {
  const { level, sim } = start(3, 3), r = new HeistRenderer({ createCanvas }); r.setLevel(level, sim); r.iris = Infinity; let by = []; const step = () => { r.update(1 / 60, sim, {}); by = []; const g = r.Lg, own = g?.drawImage; if (g) g.drawImage = (c, ...at) => { const q = r.lamps.find((v) => v.pic?.c === c); if (q) by.push(q); own(c, ...at); }; r.draw(screen, 1280, 720, sim, {}); if (g) g.drawImage = own; };
  for (let i = 0; i < 40; i++) step(); assert.equal(by.length, 0, 'no lamp is drawn by itself once they rest'); const at = r.lamps.findIndex((q) => q.still && q.on === 1), q = r.lamps[at], holds = () => [...r.base.tiles.values()].filter((v) => v.sum && r.gather(v) === v.sum && v.key.split(',').includes(String(q.rev))).length; assert.ok(at >= 0 && holds() > 0, 'a lamp near the runner lights its squares');
  const live = sim.lights[at], was = live.on; live.on = false; step(); assert.deepEqual(by, [q], 'it fades by itself, and only it'); assert.equal(holds(), 0, 'and is in no square meanwhile'); for (let i = 0; i < 40; i++) step(); assert.equal(by.length, 0); assert.equal(holds(), 0, 'dark'); live.on = was || true; for (let i = 0; i < 60; i++) step(); assert.ok(holds() > 0, 'and it comes back');
});
test('the sky is drawn wherever the building leaves a hole, and nowhere when it leaves none', () => {
  const { level, sim } = start(4, 3), r = new HeistRenderer({ createCanvas }); r.setLevel(level, sim); const b = r.base, W = 300, H = 180; let none = 0, some = 0;
  for (let i = 0; i < 160; i++) { const x = -200 + ((i * 197) % (b.w + 200)), y = -200 + ((i * 131) % (b.h + 200)), box = b.bare(x, y, W, H, true); if (box) some++; else none++;
    for (let v = 2; v < H; v += 29) for (let u = 2; u < W; u += 29) { let q = null; b.each(x + u, y + v, 1, 1, (t) => { if (x + u >= t.x && y + v >= t.y && x + u < t.x + t.w && y + v < t.y + t.h) q = t; }); if (!q?.full) assert.ok(box && u >= box[0] && v >= box[1] && u < box[0] + box[2] && v < box[1] + box[3], 'a hole with no sky behind it'); } }
  assert.ok(some > 10, 'the edge of the building shows the sky'); assert.ok(none + some === 160);
});
test('the torches of a chase are made before it starts', () => {
  const { level, sim } = start(5, 5), r = new HeistRenderer({ createCanvas, live: true }), step = () => { r.update(1 / 60, sim, {}); r.draw(screen, 1280, 720, sim, {}); }; r.setLevel(level, sim); for (let i = 0; i < 6000 && !(r.ready && r.warmed === r.base); i++) step(); assert.ok(r.ready && r.warmed === r.base, 'all is painted in the end');
  const made = () => [...r.lights.kept.keys()].filter((k) => /^t\d/.test(k)).length, had = made(); assert.ok(had >= 8, 'torches, cameras and the alarm'); const p = sim.player; for (const [i, a] of sim.actors.entries()) if (['guard', 'sentry', 'captain', 'drone'].includes(a.kind)) { a.x = p.x + (i % 5) * 9; a.y = p.y; a.down = false; a.pose = 'run'; a.mode = 'pursue'; a.mood = 'hunting'; }
  sim.alarm.phase = 3; for (let i = 0; i < 40; i++) step(); assert.equal(made(), had, 'nothing is made in the chase');
});
