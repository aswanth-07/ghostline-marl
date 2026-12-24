// The buildings: sound, reachable at the player's real size, reproducible and varied.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { ACTOR_RADIUS, checkLevel, inLoop } from '../src/heist/contract.js';
import { PROPS } from '../src/heist/level/catalog.js';
import { Exact } from '../src/heist/level/exact.js';
import { EVENTS, STYLES, THEMES, freshSeed, generateLevel, identity, likeness, signature } from '../src/heist/level/index.js';
import { ground, reachable, strict } from './heist-level-ground.js';

const PAIRS = THEMES.flatMap((theme, i) => [[11 + i, 1], [23 + i, 2.7], [37 + i, 4.4], [58 + i, 6]].map(([seed, d]) => ({ theme, seed, d })));
const LEVELS = PAIRS.map((q) => ({ ...q, tag: `${q.theme} ${q.seed} at ${q.d}`, level: generateLevel(q.seed, q.d, q.theme) }));
const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;

// How many ways lead from one room to another without using the same doorway twice (up to three).
// An archway two people can pass in side by side, nobody can block, so it counts as two.
function ways(level, from, to) {
  const used = new Map(), links = level.links.flatMap((l) => (l.door === null && l.w >= 100 ? [l, l] : [l]));
  let n = 0;
  for (; n < 3; n++) {
    const back = new Map([[from, null]]), queue = [from];
    for (const at of queue) links.forEach((l, i) => {
      const next = l.rooms[0] === at ? l.rooms[1] : l.rooms[1] === at ? l.rooms[0] : -1;
      if (next < 0 || back.has(next) || used.get(i) === at) return;
      back.set(next, [at, i]); queue.push(next);
    });
    if (!back.has(to)) break;
    for (let at = to; back.get(at);) { const [prev, i] = back.get(at); if (used.has(i)) used.delete(i); else used.set(i, prev); at = prev; }
  }
  return n;
}

test('every building passes the shared contract', () => {
  for (const { tag, level } of LEVELS) assert.deepEqual(checkLevel(level), [], tag);
});

test('keys, prizes, the vault, exits and spots can be reached at the player\'s real size', () => {
  for (const { tag, level } of LEVELS) assert.deepEqual(strict(level), [], tag);
  // Buildings from the first version that left too little room beside a key.
  for (const [seed, d] of [[100005, 1.5], [100181, 3.8], [100168, 2.5], [100004, 1], [100012, 1]]) assert.deepEqual(strict(generateLevel(seed, d)), [], `seed ${seed} at ${d}`);
});

test('no key or prize sits beside a hiding place', () => {
  for (const { tag, level } of LEVELS) for (const o of level.objectives) if (o.kind !== 'vault') for (const p of level.props) {
    if (p.hide) assert.ok(Math.hypot(p.x - o.x, p.y - o.y) >= 40, `${tag}: ${o.kind} ${o.id} by a ${p.kind}`);
  }
});

test('the vault has two separate ways in, and sealed doors never cut anything off', () => {
  for (const { tag, level } of LEVELS) {
    const vault = level.objectives.find((o) => o.kind === 'vault'), front = level.exits[0].room;
    assert.ok(ways(level, front, vault.room) >= 2, `${tag}: one way to the vault`);
    const g = ground(level, { shut: (door) => door.lock === 'alarm' }), far = reachable(g, level.spawn.x, level.spawn.y);
    const near = (o, reach) => { for (let v = -reach; v <= reach; v += g.cell) for (let u = -reach; u <= reach; u += g.cell) if (far[Math.floor((o.y + v) / g.cell) * g.w + Math.floor((o.x + u) / g.cell)] >= 0) return true; return false; };
    for (const o of level.objectives) assert.ok(near(o, 26), `${tag}: the alarm locks away ${o.kind} ${o.id}`);
    assert.ok(level.exits.some((e) => near(e, ACTOR_RADIUS)), `${tag}: the alarm locks every exit`);
  }
});

test('a seed always gives the same building, whatever was built before it', () => {
  for (const { theme, seed, d, level } of LEVELS.filter((_, i) => i % 5 === 0)) assert.equal(JSON.stringify(generateLevel(seed, d, theme)), JSON.stringify(level));
  const who = identity(77), level = generateLevel(77, 3);
  assert.deepEqual([level.theme, level.plan, level.name], [who.theme, who.plan, who.name]);
});

// Every browser sorts and rounds a little differently. None of that may reach a building.
const SAMPLE = LEVELS.filter((_, i) => i % 3 === 0), same = (why) => { for (const { theme, seed, d, tag, level } of SAMPLE) assert.equal(JSON.stringify(generateLevel(seed, d, theme)), JSON.stringify(level), `${tag}: ${why}`); };

test('a building does not depend on how the browser sorts', () => {
  const own = Array.prototype.sort, imul = Math.imul;
  let calls = 0, comparing = false;
  // Another honest sort that keeps ties in order: it compares other pairs, from the back, and more of them.
  Array.prototype.sort = function (compare = (a, b) => (String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0)) {
    const ask = (a, b) => { calls++; comparing = true; try { return compare(a, b); } finally { comparing = false; } };
    for (let end = this.length - 1; end > 0; end--) for (let i = 0; i < end; i++) if (ask(this[i], this[i + 1]) > 0) [this[i], this[i + 1]] = [this[i + 1], this[i]];
    return this;
  };
  // rng() steps with Math.imul, so a random draw inside a comparison stops here.
  Math.imul = (a, b) => { if (comparing) throw new Error('a comparison draws a random number'); return imul(a, b); };
  try { same('another sort gives another building'); } finally { Array.prototype.sort = own; Math.imul = imul; }
  assert.ok(calls > 1000, 'the other sort was used');
});

test('a building uses no maths that browsers round differently', () => {
  const loose = ['acos', 'acosh', 'asin', 'asinh', 'atan', 'atan2', 'atanh', 'cbrt', 'cos', 'cosh', 'exp', 'expm1', 'hypot', 'log', 'log10', 'log1p', 'log2', 'pow', 'random', 'sin', 'sinh', 'tan', 'tanh'], own = Object.fromEntries(loose.map((k) => [k, Math[k]]));
  for (const k of loose) Math[k] = () => { throw new Error(`Math.${k} in the level code: use Exact from level/exact.js`); };
  try { same('it changed'); } finally { Object.assign(Math, own); }
  // The power sign is the same loose maths, and can't be caught while running.
  const dir = new URL('../src/heist/level/', import.meta.url);
  for (const file of readdirSync(dir, { recursive: true })) if (file.endsWith('.js')) assert.ok(!/\*\*(?!\/)/.test(readFileSync(new URL(file, dir), 'utf8')), `${file}: write x * x in place of **`);
});

test('the shared maths is as good as the built-in one', () => {
  for (let i = -900; i <= 900; i++) {
    const x = i / 71, y = (i * 37) % 101, near = (name, ...a) => assert.ok(Math.abs(Exact[name](...a) - Math[name](...a)) <= 1e-15 * Math.max(1, Math.abs(Math[name](...a))), `${name} of ${a}`);
    near('sin', x); near('cos', x); near('atan2', y, x); near('atan2', x, y); near('hypot', x, y); near('asin', i / 900); near('tan', i / 700);
    if (i > 0) near('log', x);
  }
  for (const [y, x] of [[0, 1], [0, -1], [1, 0], [-1, 0], [0, 0], [-0, -1]]) assert.equal(Exact.atan2(y, x), Math.atan2(y, x));
});

test('levels are plain data that survive being saved', () => {
  for (const { tag, level } of LEVELS) assert.deepEqual(JSON.parse(JSON.stringify(level)), level, tag);
});

test('walls run at many angles', () => {
  const slanted = LEVELS.filter(({ level }) => {
    let off = 0, all = 0;
    for (const loop of level.floor) loop.forEach((a, i) => {
      const b = loop[(i + 1) % loop.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]), turn = Math.abs(Math.atan2(b[1] - a[1], b[0] - a[0])) % (Math.PI / 2);
      all += l; if (Math.min(turn, Math.PI / 2 - turn) > 0.03) off += l;
    });
    return off > all * 0.15;
  });
  assert.ok(slanted.length >= LEVELS.length * 0.6, `${slanted.length} of ${LEVELS.length}`);
});

test('furniture keeps to its catalogue and never overlaps', () => {
  const loose = new Set(['boulder', 'hedge']); // heaps and hedgerows grow into each other
  const corners = (p) => { const c = Math.cos(p.angle), s = Math.sin(p.angle); return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [p.x + (u * p.w * c - v * p.h * s) / 2, p.y + (u * p.w * s + v * p.h * c) / 2]); };
  const apart = (p, q) => {
    const a = corners(p), b = corners(q);
    return [p.angle, p.angle + Math.PI / 2, q.angle, q.angle + Math.PI / 2].some((t) => {
      const on = ([x, y]) => x * Math.cos(t) + y * Math.sin(t), u = a.map(on), v = b.map(on);
      return Math.max(...u) <= Math.min(...v) + 2.5 || Math.max(...v) <= Math.min(...u) + 2.5;
    });
  };
  for (const { tag, level } of LEVELS) {
    const solid = level.props.filter((p) => p.solid);
    for (const p of level.props) assert.ok(PROPS[p.kind], `${tag}: unknown ${p.kind}`);
    solid.forEach((p, i) => { for (const q of solid.slice(i + 1)) if (!(loose.has(p.kind) && p.kind === q.kind) && Math.hypot(p.x - q.x, p.y - q.y) < 200) assert.ok(apart(p, q), `${tag}: ${p.kind} ${p.id} in ${q.kind} ${q.id}`); });
  }
});

test('no camera takes in the start, wherever it swings and whatever door is open', () => {
  const side = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
  const wall = (level, p, q) => level.floor.some((l) => l.some((a, i) => { const b = l[(i + 1) % l.length]; return side(p, q, a) * side(p, q, b) < 0 && side(a, b, p) * side(a, b, q) < 0; }));
  for (const { tag, level } of LEVELS) {
    const { spawn } = level, near = [[spawn.x, spawn.y]];
    for (let i = 0; i < 8; i++) { const p = [spawn.x + 24 * Math.cos(i * Math.PI / 4), spawn.y + 24 * Math.sin(i * Math.PI / 4)]; if (!wall(level, near[0], p)) near.push(p); }
    assert.ok(level.cameras.length >= 4, `${tag}: ${level.cameras.length} cameras`);
    for (const c of level.cameras) for (const [x, y] of near) {
      const turn = Math.atan2(y - c.y, x - c.x) - c.facing, off = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)));
      assert.ok(Math.hypot(x - c.x, y - c.y) >= c.range || off >= c.sweep + 0.42 || wall(level, [c.x, c.y], [x, y]), `${tag}: camera ${c.id} sees the start`);
    }
  }
});

test('air ducts come in pairs between different rooms', () => {
  for (const { tag, level } of LEVELS) {
    const ends = new Map();
    for (const p of level.props) if (p.kind === 'vent') ends.set(p.link, [...(ends.get(p.link) || []), level.rooms.findIndex((q) => inLoop(q.polygon, p.x, p.y))]);
    for (const [link, rooms] of ends) assert.ok(rooms.length === 2 && rooms[0] !== rooms[1] && !rooms.includes(-1), `${tag}: duct ${link}`);
  }
});

test('the slider shapes a building without steps', () => {
  const at = (d) => THEMES.flatMap((theme) => [1, 2, 3].map((k) => generateLevel(400 + k, d, theme)));
  const [low, mid, high] = [1, 3.5, 6].map(at), count = (list, f) => mean(list.map(f));
  for (const [what, f] of Object.entries({
    keys: (l) => l.objectives.filter((o) => o.kind === 'key').length,
    size: (l) => l.width * l.height,
    cameras: (l) => l.cameras.length,
    seals: (l) => l.doors.filter((o) => o.lock === 'alarm').length,
  })) assert.ok(count(low, f) < count(mid, f) && count(mid, f) < count(high, f), `${what}: ${[low, mid, high].map((l) => count(l, f).toFixed(1))}`);
  assert.equal(generateLevel(9, 99, 'core').difficulty, 6);
  assert.equal(generateLevel(9, -4, 'core').difficulty, 1);
});

test('nights have events, and each can be asked for', () => {
  const kinds = new Set(Array.from({ length: 48 }, (_, i) => identity(i + 1).event));
  assert.deepEqual([...kinds].sort(), [...new Set(EVENTS)].sort());
  // A building that can't hold an event gets another, so look at a few.
  for (const kind of new Set(EVENTS)) {
    const got = [12, 13, 14, 15].map((seed) => generateLevel(seed, 3, 'skyline', { event: kind }).event);
    if (kind === 'quiet') assert.ok(got.every((e) => e === null));
    else for (const e of got) assert.ok(e.text.length > 20 && e.rooms.length);
    if (kind !== 'quiet') assert.ok(got.some((e) => e.kind === kind), kind);
  }
});

test('seeds in a row differ in plan, and names never repeat soon', () => {
  for (const theme of THEMES) {
    const types = Object.keys(STYLES[theme].plans).length, run = Array.from({ length: 60 }, (_, i) => identity(i, theme));
    assert.ok(types >= 4, theme);
    for (let i = 0; i + types <= 60; i += types) assert.equal(new Set(run.slice(i, i + types).map((w) => w.plan)).size, types, `${theme} from ${i}`);
    assert.equal(new Set(run.map((w) => w.name)).size, 60, `${theme} repeats a name within 60 seeds`);
  }
  assert.equal(new Set(Array.from({ length: 6 }, (_, i) => identity(i).theme)).size, 6);
});

test('three nights in a row in one kind of building show three different buildings', () => {
  for (const theme of THEMES) for (const plan of Object.keys(STYLES[theme].plans)) {
    const run = Array.from({ length: 40 }, (_, i) => i + 1).filter((i) => identity(i, theme).plan === plan).slice(0, 3).map((i) => signature(generateLevel(i, 3, theme)));
    for (let i = 1; i < run.length; i++) for (let j = 0; j < i; j++) assert.ok(likeness(run[j], run[i]) < 0.86, `${theme} ${plan} ${j} and ${i}: ${likeness(run[j], run[i]).toFixed(2)}`);
  }
});

test('a turned or mirrored copy counts as the same building', () => {
  const { level } = LEVELS[1], seen = signature(level), other = signature(LEVELS[9].level);
  for (const [turn, flip] of [[0, -1], [0.7, 1], [2.1, -1], [Math.PI / 2, 1]]) {
    const c = Math.cos(turn), s = Math.sin(turn), copy = { rooms: level.rooms.map((q) => ({ ...q, polygon: q.polygon.map(([x, y]) => [(x * c - y * s) * flip + 5000, x * s + y * c + 5000]) })) };
    assert.ok(likeness(seen, signature(copy)) > 0.88, `turned ${turn}, mirrored ${flip < 0}: ${likeness(seen, signature(copy)).toFixed(2)}`);
  }
  assert.ok(likeness(seen, other) < 0.7);
});

test('the next seed steers away from the last nights', () => {
  let n = 0;
  const random = () => (n = (n * 16807 + 11) % 2147483647) / 2147483647, recent = [];
  for (let i = 0; i < 12; i++) recent.push(freshSeed(random, recent.slice(-4)));
  for (let i = 1; i < 12; i++) assert.notEqual(identity(recent[i]).theme, identity(recent[i - 1]).theme);
});
