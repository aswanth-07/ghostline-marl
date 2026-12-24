// What people can see and hear. Nobody is told anything: every fact in a head
// came in through here, or through somebody else's mouth.
import { wrap, veiled } from './building.js';
import { Exact } from '../level/exact.js';

const { atan2, hypot } = Exact;

export const SECURITY = { guard: true, sentry: true, captain: true, hound: true, drone: true, worker: false, cleaner: false };
export const RADIO = { guard: true, sentry: true, captain: true, drone: true, hound: false, worker: false, cleaner: false };

// How wrong it looks that you are here at all.
export function odd(sim) {
  const p = sim.player, r = p.room, access = r < 0 ? 'hall' : sim.level.rooms[r].access;
  let v = access === 'public' ? 0.6 : access === 'staff' ? 0.9 : access === 'hall' ? 0.85 : 1.2;
  if (p.dash || p.carrying !== null) v = Math.max(v, 1.4); else if (p.holdKind) v = Math.max(v, 1.2); if (p.blow) v = Math.max(v, 1.4); else if (p.weapon) v = Math.max(v, p.weapon === 'stun' ? 1.25 : 1.1); // nobody carries one of those to the coffee machine
  const phase = sim.alarm.phase; if (phase >= 2) v = Math.max(v, 1.4); else if (phase === 1) v = Math.max(v, 1.05);
  return v;
}

// How well this person sees the runner right now: 0 not at all, 1 plain as day.
// a.eye remembers why not, for anyone drawing or debugging it.
export function sight(sim, a) {
  const p = sim.player, T = sim.T; if (p.hidden) return 0;
  const dx = p.x - a.x, dy = p.y - a.y, d2 = dx * dx + dy * dy, reach = T.range * a.sharp;
  if (d2 > reach * reach * 1.45) return 0;
  const d = Math.sqrt(d2), off = Math.abs(wrap(atan2(dy, dx) - a.facing - a.glance));
  // Clear in the middle, a feeling of movement at the edge, nothing behind.
  let side = off < T.cone ? 1 : off < T.cone + 0.45 ? 1 - (off - T.cone) / 0.45 * 0.72 : off < 1.75 ? 0.18 : 0;
  if (a.awareness > 0.5) side = Math.max(side, off < 1.9 ? 0.6 : 0); // already looking for it
  if (side === 0) return d < 26 && !p.sneaking && d > 0 ? 0.35 : 0;
  const pace = p.dash ? 1.2 : p.sneaking ? 0.78 : p.vx * p.vx + p.vy * p.vy < 60 ? 0.86 : 1;
  const far = reach * (0.42 + 0.62 * p.light) * pace * (side < 1 ? 0.35 + 0.65 * side : 1) * (sim.alarm.phase >= 2 ? 1.08 : 1);
  if (d > far) return 0;
  const w = sim.world; if (!w.clear(a.x, a.y, p.x, p.y, sim.shut)) return 0;
  if (sim.clouds.length && a.kind !== 'drone' && a.kind !== 'hound' && veiled(sim, a.x, a.y, p.x, p.y)) return 0;
  if (p.sneaking && a.kind !== 'drone' && w.covered(a.x, a.y, p.x, p.y)) return 0;
  const near = 1 - d / far; let s = side * (0.45 + 0.55 * Math.min(1, near * 1.8));
  if (d < 60) s = Math.max(s, side * 0.95);
  if (p.crowd >= 2 && !p.sneaking && !p.dash && p.carrying === null && d > 48 && a.awareness < 1) s *= 0.34; // one more face
  return s;
}


// A sound goes out once. Walls muffle it, tired people miss it, dogs do not.
export function carry(sim, x, y, radius, kind, by = -1) {
  const T = sim.T;
  for (let i = 0; i < sim.actors.length; i++) {
    const a = sim.actors[i]; if (a.down || a.gone || a.kind === 'drone' || i === by) continue;
    const dx = x - a.x, dy = y - a.y, d = hypot(dx, dy); let R = radius * T.hearing * a.ears * (a.mode === 'chat' ? 0.75 : a.mode === 'sleep' ? 0.6 : 1); if (d > R) continue;
    const thick = !sim.world.clear(a.x, a.y, x, y, sim.shut); if (thick) R *= 0.62; if (d > R) continue;
    sim.hear(a, x, y, 1 - d / R, kind, thick);
  }
}
