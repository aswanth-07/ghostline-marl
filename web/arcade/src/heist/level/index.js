// generateLevel(seed, difficulty, theme): a building, drawn, furnished, checked.
import { CONTRACT_VERSION, clampDifficulty, rng } from '../contract.js';
import { ROOMS } from './catalog.js';
import { connect } from './connect.js';
import { Field } from './field.js';
import { Fit, finish } from './finish.js';
import { furnish } from './furnish.js';
import { bounds } from './geom.js';
import { Plan, reached, routes } from './plan.js';
import { depths, programme } from './program.js';
import { keyhole, stitch } from './walls.js';
import skyline from './styles/skyline.js';

export const STYLES = { skyline };
export const THEMES = Object.freeze(Object.keys(STYLES));
const MARGIN = 44, two = (v) => Math.round(v * 100) / 100;

// One item per turn, in a new order every round and never the same twice running.
function bag(items, turn, label) {
  const order = (k) => { const r = rng(k * 7919 + 17).fork(label), list = items.slice(); for (let i = list.length - 1; i > 0; i--) { const j = r.int(i + 1); [list[i], list[j]] = [list[j], list[i]]; } return list; };
  const n = items.length, k = Math.floor(turn / n), list = order(k);
  if (n > 2 && k > 0) { const last = order(k - 1); if (list[0] === last[n - 1]) [list[0], list[1]] = [list[1], list[0]]; }
  return list[turn - k * n];
}

// Rooms, doors and routes, without furniture.
export function draft(style, type, r, d, theme) {
  const p = new Plan(r, d, theme);
  style.plans[type](p);
  const turn = r.fork('site'), quarter = turn() < (style.turn ?? 0.25) ? Math.PI / 2 : 0, a = quarter + (turn() < 0.5 ? Math.PI : 0) + (turn() < 0.35 ? turn.range(-0.22, 0.22) : 0), flip = turn() < 0.5 ? -1 : 1, c = Math.cos(a), s = Math.sin(a);
  const f = ([x, y]) => [(x * c - y * s) * flip, x * s + y * c], [x0, y0] = bounds(p.shell.flat().map(f));
  p.transform((q) => { const [x, y] = f(q); return [Math.round((x - x0 + MARGIN) * 64) / 64, Math.round((y - y0 + MARGIN) * 64) / 64]; }, flip < 0);
  p.resolve();
  const big = (cell) => p.find(cell).sort((q, u) => u.area - q.area)[0];
  p.front = big(p.front); p.vault = big(p.vault); p.names = style.rooms;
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
  const n = p.rooms.length, ways = (q) => routes(p.doors, p.front, q, 3);
  const loops = p.doors.length - n + 1, vault = ways(p.vault), keys = p.keys.map(ways), dead = p.rooms.filter((q) => q.doors.length < 2 && !['wc', 'store', 'mail', 'stair'].includes(q.use)).length;
  const huge = p.rooms.reduce((s, q) => s + (q.role === 'hall' ? 0 : Math.max(0, q.area - 62000) / 30000), 0), kinds = new Set(p.rooms.map((q) => q.use)).size;
  return loops * 0.5 + vault * 2 + keys.reduce((s, k) => s + k, 0) / Math.max(1, keys.length) * 2 - dead * 0.35 - huge * 1.5 + kinds * 0.35 - p.lost.length * 3 + Math.min(4, p.exits.length);
}

export function generateLevel(seed = 1, difficulty = 3, theme) {
  const d = clampDifficulty(difficulty), n = Math.abs(Math.floor(seed)), named = STYLES[theme] ? theme : null, look = named || bag(THEMES, n, 'theme'), style = STYLES[look];
  const turn = named ? n : Math.floor(n / THEMES.length), root = rng((n * 2654435761) >>> 0).fork(look), types = Object.keys(style.plans);
  // Three drafts of this seed's plan type, best first. Should none work out, other types get a turn.
  for (let k = 0; k < 30;) {
    const found = [], most = k ? k + 2 : 8, want = k ? 1 : 3;
    for (; k < most && found.length < want; k++) {
      const type = k < 8 ? bag(types, turn, look) : types[k % types.length], p = draft(style, type, root.fork(`plan${k}`), d, look);
      if (p) { p.type = type; p.score = judge(p); found.push(p); }
    }
    found.sort((a, b) => b.score - a.score);
    for (const p of found) { const level = furnishPlan(p, { seed, d, root, style, look }); if (level) return level; }
  }
  throw new Error(`no building for seed ${seed} at ${difficulty} (${look})`);
}

function furnishPlan(plan, { seed, d, root, style, look }) {
  const [, , x1, y1] = bounds(plan.shell.flat()), width = Math.ceil(x1 + MARGIN), height = Math.ceil(y1 + MARGIN);
  const glass = plan.panes.map((o) => ({ a: o.p0.map(two), b: o.p1.map(two) }));
  const field = new Field(plan.floor, glass, plan.rooms, width, height), site = { plan, field, d, t: plan.t, theme: look, exits: plan.exits, r: root.fork('fit') };
  site.fits = plan.rooms.map((p) => new Fit(site, p));
  for (const f of site.fits) if (!furnish(f)) return null;
  const extra = finish(site);
  if (!extra) return null;
  const access = ['public', 'staff', 'secure'], doors = plan.doors.filter((o) => o.kind !== 'open');
  doors.forEach((o, i) => { o.id = i; });
  return {
    version: CONTRACT_VERSION, seed, difficulty: d, theme: look, name: root.fork('name').pick(style.names), plan: plan.type, width, height,
    floor: plan.floor.map((l) => l.map((q) => [two(q[0]), two(q[1])])), glass,
    rooms: plan.rooms.map((p) => ({ id: p.id, name: p.name, kind: p.use, polygon: keyhole(p.loops).map((q) => [two(q[0]), two(q[1])]), floor: p.floor || ROOMS[p.use].floor, access: access[p.level], light: two(p.light), x: two(p.hub[0]), y: two(p.hub[1]) })),
    doors: doors.map((o) => ({ id: o.id, a: o.p0.map(two), b: o.p1.map(two), rooms: [o.a.id, o.b.id], kind: o.kind, lock: o.lock })),
    links: plan.doors.map((o) => ({ rooms: [o.a.id, o.b.id], x: two(o.at[0]), y: two(o.at[1]), door: o.id ?? null })),
    outline: plan.shell.map((l) => l.map((q) => [two(q[0]), two(q[1])])),
    ...extra,
  };
}
export { reached };
