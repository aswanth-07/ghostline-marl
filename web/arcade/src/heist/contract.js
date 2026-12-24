// The shared contract of the new Ghostline ("heist") game.
//
// Pure, deterministic, DOM-free. The map generator, the simulation, the
// renderer, the audio and the training environment all build against this file
// and nothing else of each other's. Additions are fine; a change to a name or a
// meaning needs a look at every part that reads it, because five do.
//
// Units: 1 world unit = 1 art pixel. Characters stand about 40 units tall and
// collide as circles of radius ACTOR_RADIUS. +x right, +y down, angles in
// radians with 0 = +x. The screen shows art pixels at an integer zoom.

export const CONTRACT_VERSION = 1;
export const HZ = 60;
export const DT = 1 / HZ;
export const ACTOR_RADIUS = 9;
export const DOOR_WIDTH = 44;

// ---------------------------------------------------------------- difficulty
// One continuous dial replaces the six tiers. Every rule that gets harder reads
// its number through dial(), so 3.4 is a real difficulty between 3 and 4.
export const DIFFICULTY_MIN = 1;
export const DIFFICULTY_MAX = 6;
export const DIFFICULTY_STEP = 0.1; // the slider's step; the rules accept any float
export const clampDifficulty = (d) => Math.min(DIFFICULTY_MAX, Math.max(DIFFICULTY_MIN, Number.isFinite(d) ? d : 1));
// dial(3.5, [a1, a2, a3, a4, a5, a6]) interpolates between the six anchors.
export function dial(d, anchors) {
  const x = clampDifficulty(d) - 1, i = Math.min(anchors.length - 2, Math.floor(x));
  return anchors[i] + (anchors[i + 1] - anchors[i]) * (x - i);
}
// Whole things (guards, keys) step up by seeded chance instead of rounding, so
// 3.4 means "four guards on 40% of seeds", never a cliff at one slider value.
export const dialCount = (d, anchors, roll) => Math.floor(dial(d, anchors) + roll);

// ------------------------------------------------------------------- random
// Seeded stream; `fork(label)` gives an independent stream, so adding a prop
// roll never reshuffles the guards.
export function rng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.int = (n) => Math.floor(next() * n);
  next.range = (lo, hi) => lo + (hi - lo) * next();
  next.pick = (list) => list[Math.floor(next() * list.length)];
  next.fork = (label) => {
    let h = (seed ^ 0x811c9dc5) >>> 0;
    for (const c of String(label)) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0;
    return rng(h);
  };
  return next;
}

// -------------------------------------------------------------------- level
// What generateLevel(seed, difficulty, theme) returns. Plain JSON data.
/**
 * @typedef {[number, number]} Vec
 * @typedef {Object} Level
 * @property {number} version  CONTRACT_VERSION
 * @property {number} seed
 * @property {number} difficulty  1.0 to 6.0
 * @property {string} theme  skyline | neon | greenhouse | cryo | foundry | core
 * @property {string} name  the building's own name, e.g. "Halcyon Tower"
 * @property {number} width
 * @property {number} height
 * @property {Vec[][]} floor  walkable region: closed loops, even-odd filled. Every
 *   loop edge is a wall, at any angle; curves are runs of short edges.
 * @property {{a:Vec,b:Vec}[]} glass  thin panes: block walking, not sight; can break
 * @property {{id:number,name:string,kind:string,polygon:Vec[],floor:string,access:'public'|'staff'|'secure',light:number}[]} rooms
 *   labels and materials over the floor; light 0 dark to 1 bright
 * @property {{id:number,a:Vec,b:Vec,rooms:[number,number],kind:'slide'|'swing'|'vault',lock:null|'key'|'alarm'}[]} doors
 *   a segment across an opening; blocks walking and sight while shut
 * @property {{id:number,kind:string,x:number,y:number,angle:number,w:number,h:number,solid:boolean,tall:boolean,hide:boolean}[]} props
 *   oriented boxes; solid blocks walking, tall also blocks sight, hide = you can hide in it
 * @property {{id:number,x:number,y:number,radius:number,color:string,kind:string,switch:number|null}[]} lights
 * @property {{id:number,kind:string,x:number,y:number,facing:number,room:number}[]} spots
 *   places people have a reason to be: desk, coffee, window, chat, smoke, console, post, bench, sink, shelf ...
 * @property {{id:number,x:number,y:number,facing:number,sweep:number,range:number}[]} cameras  candidate mounts
 * @property {{x:number,y:number,facing:number}} spawn
 * @property {{id:number,x:number,y:number,radius:number,kind:string}[]} exits
 * @property {{id:number,kind:'key'|'vault'|'loot',x:number,y:number,room:number}[]} objectives
 */

// ---------------------------------------------------------------- simulation
// class HeistSim { constructor(level, { difficulty, seed }); step(input) }
// step advances exactly one DT tick. After it, read:
//   player  { x, y, vx, vy, facing, pose, poseT, energy, health, hidden, light, noise, tools, carrying }
//   actors  [{ id, kind, name, x, y, vx, vy, facing, pose, poseT, mood, awareness, sees, say, room }]
//   cameras, doors, lights, objectives: the level's lists with live state added
//   alarm { phase: 0..3, t }, time, score, done, outcome: null | 'escaped' | 'caught' | 'timeout'
//   events  this tick's list, cleared by the next step
export const NO_INPUT = Object.freeze({ moveX: 0, moveY: 0, sneak: false, dash: false, interact: false, tool: null, aimX: 0, aimY: 0, strike: false });

export const ACTOR_KINDS = Object.freeze(['guard', 'worker', 'sentry', 'hound', 'drone', 'captain', 'cleaner']);
export const POSES = Object.freeze(['idle', 'walk', 'run', 'sneak', 'dash', 'hide', 'peek', 'interact', 'hack', 'carry', 'throw',
  'sit', 'type', 'drink', 'smoke', 'chat', 'yawn', 'phone', 'inspect', 'look', 'startle', 'point', 'radio', 'windup', 'strike', 'stunned', 'down', 'caught', 'cheer', 'stumble', 'brace', 'rise', 'shove', 'swing', 'shoot', 'block']);
export const MOODS = Object.freeze(['calm', 'curious', 'wary', 'alarmed', 'hunting', 'tired', 'scared']);

// Every event is { type, x, y, ... }. Sound and effects are driven by these
// alone. loud (0 to 1) is how far it carries; id names the actor or thing.
export const EVENTS = Object.freeze([
  'step', 'dash', 'land', 'bump', 'hide', 'unhide', 'throw', 'clink', 'distract', 'pulse', 'takedown',
  'door_open', 'door_close', 'door_locked', 'vault_open', 'glass_break', 'light_off', 'light_on', 'vent',
  'key', 'loot', 'hack_start', 'hack_tick', 'hack_done', 'hack_cancel', 'exit_open', 'escape',
  'notice', 'spot', 'lost', 'search', 'give_up', 'say', 'radio', 'windup', 'strike', 'hit', 'caught', 'bark', 'near_miss',
  'swing', 'raise', 'zap', 'thump', 'block', 'parry', 'floor', 'snap', 'arm', 'fetch', 'smoke', 'splat', 'trip',
  'stash', 'chute', 'seat', 'dunk',
  'camera_notice', 'camera_lock', 'alarm_up', 'alarm_down', 'lockdown', 'backup', 'start', 'timeout',
]);

// ----------------------------------------------------------------- geometry
export function segments(level) {
  const out = [];
  for (const loop of level.floor) for (let i = 0; i < loop.length; i++) out.push([loop[i], loop[(i + 1) % loop.length]]);
  return out;
}
export function inLoop(loop, x, y) {
  let hit = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [xi, yi] = loop[i], [xj, yj] = loop[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}
export function onFloor(level, x, y) {
  let hit = false;
  for (const loop of level.floor) if (inLoop(loop, x, y)) hit = !hit;
  return hit;
}
export function segDistance(ax, ay, bx, by, x, y) {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
  const t = l ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / l)) : 0;
  return Math.hypot(x - ax - dx * t, y - ay - dy * t);
}
export function inProp(p, x, y, pad = 0) {
  const c = Math.cos(p.angle), s = Math.sin(p.angle), u = (x - p.x) * c + (y - p.y) * s, v = (y - p.y) * c - (x - p.x) * s;
  return Math.abs(u) <= p.w / 2 + pad && Math.abs(v) <= p.h / 2 + pad;
}
// Where a circle of `radius` can stand, on a grid of `cell` units. This is for
// routing and checks only: nobody moves or is drawn on this grid.
export function walkable(level, { cell = 8, radius = ACTOR_RADIUS, doors = true } = {}) {
  const w = Math.ceil(level.width / cell), h = Math.ceil(level.height / cell), open = new Uint8Array(w * h);
  const at = (cx, cy) => [(cx + 0.5) * cell, (cy + 0.5) * cell];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [px, py] = at(x, y); open[y * w + x] = onFloor(level, px, py) ? 1 : 0; }
  const near = (ax, ay, bx, by) => {
    const x0 = Math.max(0, Math.floor((Math.min(ax, bx) - radius) / cell)), x1 = Math.min(w - 1, Math.floor((Math.max(ax, bx) + radius) / cell));
    const y0 = Math.max(0, Math.floor((Math.min(ay, by) - radius) / cell)), y1 = Math.min(h - 1, Math.floor((Math.max(ay, by) + radius) / cell));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const [px, py] = at(x, y); if (segDistance(ax, ay, bx, by, px, py) < radius) open[y * w + x] = 0; }
  };
  for (const [a, b] of segments(level)) near(a[0], a[1], b[0], b[1]);
  for (const g of level.glass || []) near(g.a[0], g.a[1], g.b[0], g.b[1]);
  if (!doors) for (const d of level.doors) near(d.a[0], d.a[1], d.b[0], d.b[1]);
  for (const p of level.props) if (p.solid) {
    const r = Math.hypot(p.w, p.h) / 2 + radius;
    for (let y = Math.max(0, Math.floor((p.y - r) / cell)); y <= Math.min(h - 1, Math.floor((p.y + r) / cell)); y++)
      for (let x = Math.max(0, Math.floor((p.x - r) / cell)); x <= Math.min(w - 1, Math.floor((p.x + r) / cell)); x++) {
        const [px, py] = at(x, y); if (inProp(p, px, py, radius)) open[y * w + x] = 0;
      }
  }
  return { cell, w, h, open };
}
export function flood(nav, x, y) {
  const seen = new Int32Array(nav.w * nav.h).fill(-1), s = nearestOpen(nav, x, y);
  if (s < 0) return seen;
  const q = [s]; seen[s] = 0;
  for (let i = 0; i < q.length; i++) {
    const c = q[i], cx = c % nav.w, cy = (c / nav.w) | 0;
    for (const [nx, ny] of [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]]) {
      if (nx < 0 || ny < 0 || nx >= nav.w || ny >= nav.h) continue;
      const n = ny * nav.w + nx;
      if (nav.open[n] && seen[n] < 0) { seen[n] = seen[c] + 1; q.push(n); }
    }
  }
  return seen;
}
export function nearestOpen(nav, x, y, reach = 3) {
  const cx = Math.floor(x / nav.cell), cy = Math.floor(y / nav.cell); let best = -1, bd = Infinity;
  for (let j = -reach; j <= reach; j++) for (let i = -reach; i <= reach; i++) {
    const u = cx + i, v = cy + j;
    if (u < 0 || v < 0 || u >= nav.w || v >= nav.h || !nav.open[v * nav.w + u]) continue;
    if (i * i + j * j < bd) { bd = i * i + j * j; best = v * nav.w + u; }
  }
  return best;
}

// Problems that make a level unplayable; an empty list means it is sound.
export function checkLevel(level) {
  const bad = [], need = ['version', 'seed', 'difficulty', 'theme', 'name', 'width', 'height', 'floor', 'glass', 'rooms', 'doors', 'props', 'lights', 'spots', 'cameras', 'spawn', 'exits', 'objectives'];
  for (const k of need) if (level[k] === undefined) bad.push(`missing ${k}`);
  if (bad.length) return bad;
  const nav = walkable(level), dist = flood(nav, level.spawn.x, level.spawn.y);
  const reach = (o) => { const n = nearestOpen(nav, o.x, o.y); return n >= 0 && dist[n] >= 0; };
  for (const o of level.objectives) if (!reach(o)) bad.push(`objective ${o.id} (${o.kind}) unreachable`);
  for (const o of level.exits) if (!reach(o)) bad.push(`exit ${o.id} unreachable`);
  for (const o of level.spots) if (!reach(o)) bad.push(`spot ${o.id} (${o.kind}) unreachable`);
  if (!level.objectives.some((o) => o.kind === 'vault')) bad.push('no vault');
  if (!level.exits.length) bad.push('no exit');
  return bad;
}
