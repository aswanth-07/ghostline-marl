// generateLevel(seed, difficulty, theme): a building, drawn, furnished, checked.
import { CONTRACT_VERSION, clampDifficulty, rng } from '../contract.js';
import { Exact } from './exact.js';
import { ROOMS } from './catalog.js';
import { connect } from './connect.js';
import { Field } from './field.js';
import { Fit, finish } from './finish.js';
import { furnish } from './furnish.js';
import { bounds } from './geom.js';
import { Plan, reached, routes, walk } from './plan.js';
import { plot, EVENTS } from './events.js';
import { depths, programme } from './program.js';
import { bag, likeness, signature, title } from './variety.js';
import { keyhole, stitch } from './walls.js';
import skyline from './styles/skyline.js';
import neon from './styles/neon.js';
import greenhouse from './styles/greenhouse.js';
import cryo from './styles/cryo.js';
import foundry from './styles/foundry.js';
import core from './styles/core.js';

export const STYLES = { skyline, neon, greenhouse, cryo, foundry, core };
export const THEMES = Object.freeze(Object.keys(STYLES));
const MARGIN = 44, two = (v) => Math.round(v * 100) / 100 + 0; // + 0: never -0

// Rooms, doors and routes, without furniture.
export function draft(style, type, r, d, theme, choice = (_, n) => r.int(n)) {
  const p = new Plan(r, d, theme);
  p.choice = choice;
  style.plans[type](p);
  const turn = r.fork('site'), quarter = turn() < (style.turn ?? 0.25) ? Math.PI / 2 : 0, a = quarter + (turn() < 0.5 ? Math.PI : 0) + (turn() < 0.35 ? turn.range(-0.22, 0.22) : 0), flip = turn() < 0.5 ? -1 : 1, c = Exact.cos(a), s = Exact.sin(a);
  const f = ([x, y]) => [(x * c - y * s) * flip, x * s + y * c], [x0, y0] = bounds(p.shell.flat().map(f));
  p.transform((q) => { const [x, y] = f(q); return [Math.round((x - x0 + MARGIN) * 64) / 64, Math.round((y - y0 + MARGIN) * 64) / 64]; }, flip < 0);
  p.resolve();
  const big = (cell) => p.find(cell).sort((q, u) => u.area - q.area)[0];
  p.front = big(p.front); p.vault = big(p.vault); p.names = style.rooms; p.floors = style.floors || {};
  if (!p.front || !p.vault || p.front === p.vault || !p.front.outer.length) return null;
  depths(p, p.front, p.vault);
  programme(p, style.programme);
  if (!connect(p) || p.lost.length > 1) return null;
  p.floor = stitch(p.rooms, [...p.doors, ...p.exits, ...p.panes]);
  p.turn = a;
  return p.floor && p;
}

// Higher is better: loops, two honest ways to everything, things far apart.
function judge(p) {
  const all = p.rooms.filter((q) => q.role !== 'void'), n = all.length, ways = (q) => routes(p.doors, p.front, q, 3);
  const loops = p.doors.length - n + 1, vault = ways(p.vault), keys = p.keys.map(ways), dead = all.filter((q) => q.doors.length < 2 && !['wc', 'store', 'mail', 'stair'].includes(q.use)).length;
  const huge = all.reduce((s, q) => s + (q.role === 'hall' ? 0 : Math.max(0, q.area - 62000) / 30000), 0), kinds = new Set(all.map((q) => q.use)).size;
  let from = p.front, trip = 0; // the walk: in, round the keys, to the vault
  for (const left = new Set([...p.keys, p.vault]); left.size;) {
    const far = walk(from), next = [...left].filter((q) => left.size === 1 || q !== p.vault).sort((a, b) => far.get(a) - far.get(b))[0];
    trip += far.get(next); left.delete(next); from = next;
  }
  return trip / 450 + loops * 0.5 + vault * 2 + keys.reduce((s, k) => s + k, 0) / Math.max(1, keys.length) * 2 - dead * 0.35 - huge * 1.5 + kinds * 0.35 - p.lost.length * 3 + Math.min(4, p.exits.length);
}

// What a seed will be, without building it: cheap enough to choose between many.
export function identity(seed, theme) {
  const n = Math.abs(Math.floor(seed)), named = STYLES[theme] ? theme : null, look = named || bag(THEMES, n, 'theme'), turn = named ? n : Math.floor(n / THEMES.length), types = Object.keys(STYLES[look].plans);
  return { theme: look, plan: bag(types, turn, look), name: title(STYLES[look].names, turn, look), event: bag(EVENTS, turn + THEMES.indexOf(look), 'event'), n, turn, types };
}
// A seed for the next night: the one that is least like the nights just played.
// `random` is any source of numbers from 0 to 1, `recent` the last seeds, newest last.
export function freshSeed(random, recent = [], theme) {
  const past = recent.map((s) => identity(s, theme)).reverse();
  let top = 1, ts = -Infinity;
  for (let i = 0; i < 24; i++) {
    const seed = 1 + Math.floor(random() * 999999), a = identity(seed, theme);
    const s = -past.reduce((sum, b, k) => sum + ((a.theme === b.theme ? 1 : 0) + (a.theme === b.theme && a.plan === b.plan ? 3 : 0) + (a.event === b.event ? 0.6 : 0)) / (k + 1), 0);
    if (s > ts) { ts = s; top = seed; }
  }
  return top;
}

// `recent`: signatures of buildings this one should not look like (optional).
export function generateLevel(seed = 1, difficulty = 3, theme, { recent = [], event = null } = {}) {
  const d = clampDifficulty(difficulty), who = identity(seed, theme), { theme: look, n, turn, types } = who, style = STYLES[look], root = rng((n * 2654435761) >>> 0).fork(look);
  // Three drafts of this seed's plan type, best first. Should none work out, other types get a turn.
  for (let k = 0; k < 30;) {
    const found = [], most = k ? k + 2 : 8, want = k ? 1 : 3;
    for (; k < most && found.length < want; k++) {
      const type = k < 8 ? bag(types, turn, look) : types[k % types.length], round = Math.floor(turn / types.length) + (k < 4 ? 0 : k * 31), choice = (label, n) => bag(Array.from({ length: n }, (_, i) => i), round, look + type + label), p = draft(style, type, root.fork(`plan${k}`), d, look, choice);
      if (p) { p.type = type; p.score = judge(p) - 12 * Math.max(0, ...recent.map((q) => likeness(q, look_(p)))); found.push(p); }
    }
    found.sort((a, b) => b.score - a.score);
    for (const p of found) { const level = furnishPlan(p, { seed, d, root, style, look, event: EVENTS.includes(event) ? event : who.event, name: who.name }); if (level) return level; }
  }
  throw new Error(`no building for seed ${seed} at ${difficulty} (${look})`);
}

const outlineOf = (p) => ({ kind: p.role === 'hall' ? 'hall' : p.use, access: ['public', 'staff', 'secure'][p.level], polygon: keyhole(p.loops) });
const look_ = (p) => signature({ rooms: p.rooms.map(outlineOf) });

function furnishPlan(plan, { seed, d, root, style, look, event, name }) {
  const tonight = plot(plan, root.fork('event'), event);
  plan.floor = plan.floor.map((l) => l.map((q) => [two(q[0]), two(q[1])]));
  const [, , x1, y1] = bounds(plan.shell.flat()), width = Math.ceil(x1 + MARGIN), height = Math.ceil(y1 + MARGIN);
  const glass = plan.panes.map((o) => ({ a: o.p0.map(two), b: o.p1.map(two) }));
  const field = new Field(plan.floor, glass, plan.rooms, width, height), site = { plan, field, d, t: plan.t, theme: look, exits: plan.exits, r: root.fork('fit') };
  if (!plan.rooms.every((p) => field.roomy(p))) return null;
  site.fits = plan.rooms.map((p) => new Fit(site, p));
  for (const f of site.fits) if (!furnish(f)) return null;
  const extra = finish(site);
  if (!extra) return null;
  const access = ['public', 'staff', 'secure'], doors = plan.doors.filter((o) => o.kind !== 'open');
  doors.forEach((o, i) => { o.id = i; });
  return {
    version: CONTRACT_VERSION, seed, difficulty: d, theme: look, name, plan: plan.type, event: tonight, width, height,
    floor: plan.floor, glass,
    rooms: plan.rooms.map((p) => ({ id: p.id, name: p.name, kind: p.use, polygon: keyhole(p.loops).map((q) => [two(q[0]), two(q[1])]), floor: plan.floors[p.use] || ROOMS[p.use].floor, access: access[p.level], light: two(p.light), x: two(p.hub[0]), y: two(p.hub[1]) })),
    doors: doors.map((o) => ({ id: o.id, a: o.p0.map(two), b: o.p1.map(two), rooms: [o.a.id, o.b.id], kind: o.kind, lock: o.lock })),
    links: plan.doors.map((o) => ({ rooms: [o.a.id, o.b.id], x: two(o.at[0]), y: two(o.at[1]), w: two(o.w), door: o.id ?? null })),
    outline: plan.shell.map((l) => l.map((q) => [two(q[0]), two(q[1])])), holes: plan.outside.map((l) => l.map((q) => [two(q[0]), two(q[1])])),
    ...extra,
  };
}
export { EVENTS, reached, likeness, signature };
