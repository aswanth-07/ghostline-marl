// What one guard is told before they choose, in plain numbers: CTX about the
// moment, and ROW about each choice. Everything is laid out as they stand: x runs
// towards where they think you are, y to its side, so left and right mean the
// same in every building.
import { NO_WAY } from './floor.js';
import { ROWS, TYPES } from './options.js';
import { GROUPS, groupOf } from './know.js';
import { veiled } from '../../sim/building.js';
import { Exact } from '../../level/exact.js';

const { atan2, cos, hypot, sin } = Exact;
const SEC = 60, MATES = 5, CALLS = 3, MATE = 11, CALL = 6;
const EYES = { eye: 0 }, AIR = { radio: 2, told: 2 };
const SEEN = { seen: 0, camera: 0, vault: 1, theft: 1 };
const JOBS = { guard: 0, sentry: 1, captain: 2 };
const cap = (v, m = 1) => (v > m ? m : v < -m ? -m : v);

const NAMES = [];
const name = (...n) => NAMES.push(...n);
name(...Object.keys(JOBS), 'sent as backup', ...GROUPS, 'time at it', 'sees them', 'how sure of a face', 'legs left', 'nerves', 'tired', 'armed', 'radio is dead', 'nobody on the air',
  'has an idea', 'how far off', 'how long ago', 'how sure', 'saw it', 'heard it', 'was told', 'their speed along', 'their speed across', 'knows a locker', 'peace', 'uneasy', 'alarm', 'lockdown', 'time left', 'things missed', 'vault gone', 'keys still there', 'dial',
  'vault from here', 'vault from them', 'exit from here', 'exit from them', 'mates known', 'mates standing guard', 'mates after them', 'mates down', 'hands empty', 'they had a baton', 'they had a stun gun', 'they were slowed', 'smoke before them', 'asked before', 'since then', 'turned cos', 'turned sin', 'was at x', 'was at y');
for (let i = 0; i < MATES; i++) name(...['x', 'y', 'near', 'fresh', 'sees', 'chasing', 'standing', 'moving', 'bound x', 'bound y', 'there'].map((n) => `mate ${i} ${n}`));
for (let i = 0; i < CALLS; i++) name(...['x', 'y', 'fresh', 'sighting', 'theft', 'there'].map((n) => `call ${i} ${n}`));
export const CTX_NAMES = Object.freeze(NAMES), CTX = NAMES.length;
export const ROW_NAMES = Object.freeze([...TYPES, 'x', 'y', 'walk', 'from them', 'ahead of them', 'likely', 'looked at', 'mate near', 'mates bound', 'already', 'who is first', 'prize near', 'side', 'smoke before it', 'glue before it']);
export const ROW = ROW_NAMES.length;
const NT = TYPES.length;

// Where they stand and which way their picture of the floor is turned: towards
// where they think you are, or else towards the vault.
export function viewpoint(know, h) {
  const a = h.a, t = know.sim.tick, heard = a.ft > 0 && t - a.ft < 90 * SEC, bx = heard ? a.fx : a.x, by = heard ? a.fy : a.y, vault = know.floor.prizes.find((p) => p?.kind === 'vault');
  return { t, x: a.x, y: a.y, aim: hypot(bx - a.x, by - a.y) > 8 ? atan2(by - a.y, bx - a.x) : vault ? atan2(vault.y - a.y, vault.x - a.x) : 0 };
}
// A place in that picture. The trainer asks it where the runner really is, for an exercise; no guard is ever told.
export function pictured(s, x, y) { const c = cos(s.aim), z = sin(s.aim), dx = (x - s.x) / 500, dy = (y - s.y) / 500; return [cap(dx * c + dy * z, 2), cap(dy * c - dx * z, 2)]; }

// mask: 0 for what cannot be done now, 1 for a choice, 2 for the thing they are
// doing already. That last one is no choice of its own, since taking it is to
// carry on: a network counts it as part of row 0.
export function observe(know, h, options, ctx, rows, mask, at = 0) {
  const { sim, floor } = know, a = h.a, on = h.on, now = sim.tick, T = sim.T, heard = a.ft > 0 && now - a.ft < 90 * SEC;
  const bx = heard ? a.fx : a.x, by = heard ? a.fy : a.y, d = hypot(bx - a.x, by - a.y), vault = floor.prizes.find((p) => p?.kind === 'vault'), { aim } = viewpoint(know, h), c = cos(aim), s = sin(aim), was = h.stoodBefore;
  const X = (x, y) => cap(((x - a.x) * c + (y - a.y) * s) / 500, 2), Y = (x, y) => cap((-(x - a.x) * s + (y - a.y) * c) / 500, 2);
  let k = at * CTX; const end = k + CTX, put = (v) => { ctx[k++] = v; }; ctx.fill(0, k, end);
  for (const j in JOBS) put(a.kind === j ? 1 : 0); put(a.job === 'backup' ? 1 : 0); const g = groupOf(a); for (let i = 0; i < GROUPS.length; i++) put(i === g ? 1 : 0);
  put(cap((now - a.since) / (10 * SEC))); put(a.sees ? 1 : 0); put(a.awareness); put(cap(a.stamina / T.stamina)); put(a.nerves); put(a.tired); put(a.armed ? 1 : 0); put(a.mute && a.missAt === 0 ? 1 : 0);
  const mates = []; let quiet = 1, standing = 0, after = 0, down = 0;
  on.mates.forEach((m, i) => { if (!m || i === a.id) return; const age = (now - m.t) / SEC; if (age < 3) quiet = 0; if (age > 30) return; if (m.down) { down++; return; } if (m.group === 3) standing++; if (m.group === 5) after++; mates.push([hypot(m.x - a.x, m.y - a.y), m, age, i]); }); mates.sort((p, q) => p[0] - q[0] || p[3] - q[3]);
  put(quiet);
  const age = heard ? (now - a.ft) / SEC : 60, kind = EYES[a.fkind] ?? AIR[a.fkind] ?? 1, vx = heard ? a.fvx : 0, vy = heard ? a.fvy : 0, along = vx * c + vy * s, phase = know.phase(h), gone = know.knowsVault(h);
  put(heard ? 1 : 0); put(cap(d / 800, 2)); put(1 / (1 + age / 3)); put(heard ? a.sure : 0); for (let i = 0; i < 3; i++) put(heard && kind === i ? 1 : 0); put(cap(along / 150, 1.5)); put(cap((-vx * s + vy * c) / 150, 1.5)); put(a.hideId >= 0 ? 1 : 0);
  for (let i = 0; i < 4; i++) put(phase === i ? 1 : 0); let left = 0, keys = 0; for (const p of floor.prizes) if (p?.kind === 'key') { keys++; if (!on.gone[p.ref]) left++; }
  put(sim.goal.left / T.shift); put(cap((keys - left) / 3)); put(gone ? 1 : 0); put(gone ? 0 : left / 3); put(T.d / 6);
  const far = (p, x, y) => (p ? cap(floor.walk(p, x, y) / 1200, 2) : 2); let ex = 2, eb = 2; for (const p of floor.exits) { ex = Math.min(ex, far(p, a.x, a.y)); eb = Math.min(eb, far(p, bx, by)); }
  put(far(vault, a.x, a.y)); put(heard ? far(vault, bx, by) : 2); put(ex); put(heard ? eb : 2); put(mates.length / 6); put(standing / 3); put(after / 3); put(down / 3);
  const smoke = sim.clouds.filter((q) => sim.world.clear(a.x, a.y, q.x, q.y, sim.shut)), glue = sim.puddles.filter((q) => q.known & (1 << (a.id & 31))), fog = (x, y) => (smoke.length && veiled({ clouds: smoke }, a.x, a.y, x, y) ? 1 : 0);
  put(a.bare ? 1 : 0); put(h.hand === 1 ? 1 : 0); put(h.hand === 2 ? 1 : 0); put(h.limp ? 1 : 0); put(heard ? fog(bx, by) : 0);
  put(was ? 1 : 0); put(was ? cap((now - was.t) / (10 * SEC)) : 0); put(was ? cos(aim - was.aim) : 0); put(was ? sin(aim - was.aim) : 0); put(was ? X(was.x, was.y) : 0); put(was ? Y(was.x, was.y) : 0);
  for (let i = 0; i < MATES; i++) { const e = mates[i]; if (!e) { k += MATE; continue; } const m = e[1]; put(X(m.x, m.y)); put(Y(m.x, m.y)); put(1 / (1 + e[0] / 200)); put(1 / (1 + e[2])); put(m.sees ? 1 : 0); put(m.group === 5 ? 1 : 0); put(m.group === 3 ? 1 : 0); put(m.going ? 1 : 0); put(m.going ? X(m.gx, m.gy) : 0); put(m.going ? Y(m.gx, m.gy) : 0); put(1); }
  for (let i = 0; i < CALLS; i++) { const q = on.calls[i]; if (!q) { k += CALL; continue; } put(X(q.x, q.y)); put(Y(q.x, q.y)); put(1 / (1 + (now - q.t) / (5 * SEC))); put(SEEN[q.kind] === 0 ? 1 : 0); put(SEEN[q.kind] === 1 ? 1 : 0); put(1); }
  if (k !== end) throw new Error(`a guard's view is ${k - end + CTX} numbers, not ${CTX}`);

  const v = hypot(vx, vy), left2 = gone ? floor.exits : floor.prizes.filter((p) => p && !on.gone[p.ref] && (p.kind === 'key' || !left || p.kind === 'vault'));
  rows.fill(0, at * ROWS * ROW, (at + 1) * ROWS * ROW);
  for (let i = 0; i < ROWS; i++) {
    const o = options[i]; mask[at * ROWS + i] = !o || !o.ok ? 0 : i && o.mine ? 2 : 1; if (!o || !o.ok) continue; let r = (at * ROWS + i) * ROW; rows[r + o.type] = 1; r += NT;
    rows[r++] = X(o.x, o.y); rows[r++] = Y(o.x, o.y); rows[r++] = cap(Math.min(o.walk, NO_WAY) / 800, 2); rows[r++] = heard ? cap(Math.min(o.from, NO_WAY) / 800, 2) : 1;
    const ux = o.x - bx, uy = o.y - by, u = hypot(ux, uy); rows[r++] = v > 20 && u > 10 ? ((ux * vx + uy * vy) / (u * v)) * Math.min(1, v / 110) : 0;
    rows[r++] = o.room >= 0 ? h.likely[o.room] : 0; rows[r++] = o.room >= 0 ? cap((now - on.looked[o.room]) / (40 * SEC)) : 0;
    let near = 1500, bound = 0; for (const m of mates) { const q = m[1], e = hypot(q.x - o.x, q.y - o.y); if (e < near) near = e; if (q.going && hypot(q.gx - o.x, q.gy - o.y) < 90) bound++; } rows[r++] = near / 750; rows[r++] = cap(bound / 2);
    rows[r++] = o.mine ? 1 : 0; rows[r++] = heard && o.from < NO_WAY ? cap((o.from - o.walk) / 500, 2) : 0; let pr = 1500; for (const p of left2) pr = Math.min(pr, hypot(p.x - o.x, p.y - o.y)); rows[r++] = pr / 750; rows[r++] = o.side; rows[r++] = fog(o.x, o.y); rows[r++] = glue.some((q) => beside(q, a, o)) ? 1 : 0;
  }
}
// Does a straight walk there go through it?
function beside(q, a, o) { const dx = o.x - a.x, dy = o.y - a.y, l = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / l)); return hypot(a.x + dx * t - q.x, a.y + dy * t - q.y) < q.r + 8; }
