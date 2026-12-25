// What hands are for. A shove always; a baton or a stun gun once you have taken
// one off somebody; smoke and glue out of your pockets. None of it wins a fight
// from the front: whoever is steady on their feet and facing you takes a blow on
// the arm. They have to have missed, be looking elsewhere, or be met just as they
// swing. And all of it can be heard.
import { NOISE, PACE } from './tuning.js';
import { fade, secs, wrap } from './building.js';
import { SECURITY } from './senses.js';
import { Exact } from '../level/exact.js';

const { atan2, cos, hypot, sin } = Exact;

// Ticks to bring it round, ticks it lands in, ticks in all; how far, how wide,
// breath, the step that goes with it, and how early it still meets a swing.
export const ARMS = Object.freeze({
  shove: { up: 4, on: 4, n: 17, reach: 35, arc: 1.15, cost: 0.17, step: 205, early: 11 },
  baton: { up: 6, on: 5, n: 22, reach: 43, arc: 1.4, cost: 0.13, step: 165, early: 15 },
  stun: { up: 8, on: 1, n: 25, reach: 240, arc: 0.75, cost: 0, step: 0, early: 0 },
});
export const HITS = 4, DARTS = 3, SMOKE = 70, GLUE = 34, SHOT = 430; // a baton's life, the most a gun holds, how wide they spread, units a second
const LATE = 5, EASE = 1 - fade(18 / 60);
export const WEAPON = { baton: 1, stun: 1 };

export function makeArms(sim) {
  sim.darts = []; sim.clouds = []; sim.puddles = []; const { level, world } = sim;
  // The guards' own room has a spare baton by the screens, some nights.
  const room = level.rooms.find((r) => r.kind === 'security'); if (!room || sim.rand() >= sim.T.spare) return; const s = level.spots.find((q) => q.room === room.id) || { ...sim.somewhere(room.id), facing: 0 };
  const c = world.nearOpen(sim.nav, s.x + cos(s.facing + 1.57) * 30, s.y + sin(s.facing + 1.57) * 30, 5); if (c < 0) return;
  lay(sim, 'baton', HITS, (c % world.nw + 0.5) * 8, (((c / world.nw) | 0) + 0.5) * 8, 0, 0);
}
function lay(sim, kind, ammo, x, y, dx, dy) { sim.things.push({ id: sim.nextThing++, kind, ammo, x0: x, y0: y, x1: x + dx, y1: y + dy, x, y, z: 0, t: 0, n: 14, state: dx || dy ? 'air' : 'down', until: sim.tick + 24, next: 0 }); }

// ------------------------------------------------------------- the runner's
const kindOf = (p) => (p.weapon && p.ammo > 0 ? p.weapon : 'shove');
export const canStrike = (p) => p.stagger === 0 && p.dash < LATE && p.carrying === null && p.hide < 0 && !p.duct && (p.blow === '' || p.blowT >= ARMS[p.blow].n - LATE) && p.energy >= ARMS[kindOf(p)].cost;
// Who is it meant for? Whoever is nearest to where you point, or to where you are going.
function mark(sim, p, at, reach, arc) {
  let best = null, bs = Infinity; for (const a of sim.actors) {
    if (a.down || a.gone || a.floor > sim.tick || !SECURITY[a.kind]) continue; const dx = a.x - p.x, dy = a.y - p.y, d = hypot(dx, dy); if (d > reach) continue;
    const off = Math.abs(wrap(atan2(dy, dx) - at)); if (off > arc && d > 30) continue; const s = d * (1 + off * 0.6); if (s < bs && sim.world.clear(p.x, p.y, a.x, a.y, sim.shut)) { bs = s; best = a; }
  } return best;
}
export function strike(sim, p, mx, my, push, input) {
  const ax = +input.aimX || 0, ay = +input.aimY || 0, aimed = ax !== 0 || ay !== 0; let at = aimed ? atan2(ay - p.y, ax - p.x) : push > 0.2 ? atan2(my, mx) : p.facing, kind = kindOf(p);
  if (kind === 'stun' && mark(sim, p, at, 36, 1.3)) kind = 'shove'; // no room to raise it
  let B = ARMS[kind]; const a = mark(sim, p, at, kind === 'stun' ? B.reach : B.reach + 22, aimed ? 0.5 : 1.3);
  const box = a ? null : sim.hides.find((h) => h.blown <= sim.tick && h.actor < 0 && hypot(h.sx - p.x, h.sy - p.y) < 36);
  if (box) { // nobody to hit, and a locker to hand: slam it, and be somewhere else when they come to look
    kind = 'shove'; at = atan2(box.y - p.y, box.x - p.x); sim.stats.slams++; sim.emit('door_close', box.x, box.y, box.id, 1, 'locker'); p.noise = 1; sim.noise(box.sx, box.sy, NOISE.slam, 'slam');
  }
  if (a) { const t = kind === 'stun' ? hypot(a.x - p.x, a.y - p.y) / SHOT * 0.85 + 0.13 : 0.07; at = atan2(a.y + a.vy * t - p.y, a.x + a.vx * t - p.x); }
  p.blow = kind; p.blowT = 0; p.blowA = at; p.struck = false; p.wantStrike = 0; p.dash = 0; p.recover = 0; p.sneaking = false; B = ARMS[kind]; p.energy -= B.cost; p.prompt = null; sim.stats.strikes++;
  sim.emit(kind === 'stun' ? 'raise' : 'swing', p.x, p.y, -1, kind === 'stun' ? 0.3 : 0.25, kind);
}
// One tick of it: where the body wants to go. True while the hands are busy.
export function striking(sim, p, mx, my) {
  const B = ARMS[p.blow], n = ++p.blowT, c = cos(p.blowA), s = sin(p.blowA), go = n <= B.up + B.on ? B.step : 0, free = PACE.walk * (n <= B.up + B.on ? 0.3 : 0.7);
  p.vx += (c * go + mx * free - p.vx) * EASE; p.vy += (s * go + my * free - p.vy) * EASE; p.facing = p.blowA;
  if (p.blow === 'stun') { if (n === B.up + 1) fire(sim, p, c, s); }
  else if (n > B.up && n <= B.up + B.on && !p.struck) { const a = met(sim, p, B); if (a) { p.struck = true; blowLands(sim, p, a, p.blow); } }
  if (p.blow && n >= B.n) p.blow = '';
}
function met(sim, p, B) {
  let best = null, bd = Infinity; for (const a of sim.actors) {
    if (a.down || a.gone || a.floor > sim.tick) continue; const dx = a.x - p.x, dy = a.y - p.y, d = hypot(dx, dy); if (d > B.reach || d >= bd || (d > 14 && Math.abs(wrap(atan2(dy, dx) - p.blowA)) > B.arc) || !sim.world.clear(p.x, p.y, a.x, a.y, sim.shut)) continue; bd = d; best = a;
  } return best;
}
// What a blow does depends on how they stand, never on luck.
export function footing(sim, a, x, y, kind) {
  if (a.open > sim.tick || a.mode === 'sleep') return 'open';
  if (a.mode === 'strike' && (a.form === 'aim' ? a.step === 0 : (a.step === 1 || (a.step === 0 && a.until - sim.tick <= ARMS[kind].early)) && (a.form === 'swing' || kind === 'baton'))) return 'met';
  const faced = Math.abs(wrap(atan2(y - a.y, x - a.x) - a.facing)) < 1.25; if (faced) return a.awareness > 0.3 ? 'steady' : 'open'; return a.awareness < 0.75 ? 'open' : 'side';
}
function blowLands(sim, p, a, kind) {
  const dx = a.x - p.x, dy = a.y - p.y, d = hypot(dx, dy) || 1, ux = dx / d, uy = dy / d, T = sim.T, club = kind === 'baton'; let loud = club ? NOISE.club : NOISE.shove;
  if (!SECURITY[a.kind]) { sim.reel(a, ux, uy, 130, secs(0.7)); sim.stats.rude++; sim.emit('thump', a.x, a.y, a.id, 0.3, kind); make(sim, p, loud); return; }
  if (a.kind === 'drone') { if (club) { wear(sim, p); a.down = true; a.upAt = sim.tick + secs(9); a.awareness = 0; a.walking = false; a.vx = a.vy = 0; } else { a.vx += ux * 260; a.vy += uy * 260; } sim.emit(club ? 'floor' : 'thump', a.x, a.y, a.id, 0.5, kind); make(sim, p, loud); return; }
  if (a.kind === 'hound') { // a stick! The best thing that has happened all night
    make(sim, p, loud); if (club) { p.weapon = null; p.ammo = 0; a.fx = a.x + ux * 60; a.fy = a.y + uy * 60; sim.enter(a, 'fetch', 'stick! stick!'); a.awareness = 0; a.coolAt = sim.tick + secs(8); sim.emit('fetch', a.x, a.y, a.id, 0.3, 'He took your baton. He is very happy.'); }
    else { sim.reel(a, ux, uy, 210, secs(0.9)); sim.emit('thump', a.x, a.y, a.id, 0.3, kind); } return;
  }
  const how = footing(sim, a, p.x, p.y, kind); if (club) wear(sim, p);
  if (how === 'open') { floor(sim, a, ux, uy, club ? 250 : 215, T.floor * (club ? 1.25 : 1), kind); loud += 25; }
  else if (how === 'met') { // caught it on the way in
    sim.reel(a, ux, uy, 150, secs(T.recover * 1.1)); p.energy = Math.min(1, p.energy + 0.25); p.safe = Math.max(p.safe, 8); sim.stats.parries++; sim.emit('parry', a.x, a.y, a.id, 0.6, kind); sim.close(p.x, p.y, a.id, 0.5, 'parry');
  } else if (how === 'side') { sim.reel(a, ux, uy, club ? 170 : 150, secs(T.recover * (club ? 1 : 0.7))); sim.emit('thump', a.x, a.y, a.id, 0.4, kind); }
  else { // steady, and looking at you: it goes nowhere
    p.vx = -ux * (club ? 120 : 190); p.vy = -uy * (club ? 120 : 190); a.vx += ux * (club ? 130 : 70); a.vy += uy * (club ? 130 : 70); if (!club) { p.blow = ''; p.stagger = 9; } sim.stats.blocks++;
    if (a.mode !== 'strike') sim.hold(a, 'block', club ? 20 : 13); a.awareness = 1; a.seenT = sim.tick; a.fx = p.x; a.fy = p.y; sim.emit('block', (a.x + p.x) / 2, (a.y + p.y) / 2, a.id, 0.5, kind); loud += 20;
  }
  make(sim, p, loud);
}
const make = (sim, p, r) => { p.noise = Math.max(p.noise, Math.min(1, r / 330)); sim.noise(p.x, p.y, r, 'takedown'); };
function wear(sim, p) { if (p.weapon !== 'baton' || --p.ammo > 0) return; p.weapon = null; p.ammo = 0; sim.emit('snap', p.x, p.y, -1, 0.3, 'The baton is done for.'); }
// Off their feet, and whatever they had goes with a clatter.
export function floor(sim, a, ux, uy, power, time, kind) {
  if (!sim.reel(a, ux, uy, power, secs(time), true)) return; a.floored = true; sim.stats.floored++; sim.emit('floor', a.x, a.y, a.id, 0.6, kind);
  const what = a.armed ? 'stun' : a.bare ? null : 'baton'; if (!what || a.kind === 'hound' || a.kind === 'drone') return; if (what === 'stun') a.armed = false; else a.bare = true;
  const side = a.id % 2 ? 1 : -1; lay(sim, what, what === 'stun' ? Math.max(1, Math.min(DARTS, Math.floor(sim.T.charge + sim.rand()))) : HITS, a.x, a.y, ux * 16 - uy * 26 * side, uy * 16 + ux * 26 * side);
}

function fire(sim, p, c, s) {
  p.ammo--; sim.stats.shots++; sim.darts.push({ id: sim.nextShot++, by: -1, x: p.x + c * 14, y: p.y + s * 14, vx: c * SHOT, vy: s * SHOT, t: 0, z: 16, kind: 'dart' });
  p.vx -= c * 70; p.vy -= s * 70; sim.emit('zap', p.x, p.y, -1, 0.9); p.noise = 1; sim.noise(p.x, p.y, NOISE.zap, 'zap');
  // The quick ones saw it coming up, and are not where it goes.
  for (const a of sim.actors) {
    if (a.down || a.gone || sim.tick - a.seenT > 30 || a.awareness < 0.7 || !DUCKS[a.kind] || a.mode === 'reel' || a.mode === 'strike' || a.floor > sim.tick) continue; const dx = a.x - p.x, dy = a.y - p.y, on = dx * c + dy * s, off = dx * -s + dy * c;
    if (on < 85 || on > 300 || Math.abs(off) > 26 || sim.rand() >= sim.T.duck) continue; a.duck = sim.tick + Math.max(1, Math.round((on / SHOT - 0.2) * 60)); a.side2 = off < 0 ? -1 : 1;
  }
  if (p.ammo <= 0) p.weapon = null;
}
const DUCKS = { guard: 1, sentry: 1, captain: 1 };
function fly(sim) {
  for (let i = sim.darts.length - 1; i >= 0; i--) {
    const q = sim.darts[i]; let gone = ++q.t > 40;
    for (let k = 0; k < 2 && !gone; k++) {
      const x = q.x + q.vx / 120, y = q.y + q.vy / 120; if (!sim.world.clear(q.x, q.y, x, y, sim.shut)) { gone = true; sim.emit('clink', q.x, q.y, -1, 0.15); break; } q.x = x; q.y = y;
      for (const a of sim.actors) {
        if (a.down || a.gone || a.floor > sim.tick || Math.abs(a.x - x) > 16 || Math.abs(a.y - y) > 16 || hypot(a.x - x, a.y - y) > a.size + 4) continue; gone = true; const v = hypot(q.vx, q.vy), ux = q.vx / v, uy = q.vy / v;
        if (a.kind === 'drone') { a.down = true; a.upAt = sim.tick + secs(9); a.awareness = 0; a.walking = false; a.vx = a.vy = 0; sim.emit('floor', a.x, a.y, a.id, 0.5, 'stun'); }
        else if (a.kind === 'hound') { sim.reel(a, ux, uy, 180, secs(1.6)); sim.emit('thump', a.x, a.y, a.id, 0.4, 'stun'); }
        else if (!SECURITY[a.kind]) { sim.reel(a, ux, uy, 90, secs(1.4), true); sim.stats.rude++; sim.emit('floor', a.x, a.y, a.id, 0.5, 'stun'); }
        else floor(sim, a, ux, uy, 120, sim.T.floor * 1.5, 'stun'); break;
      }
    } if (gone) sim.darts.splice(i, 1);
  }
}

// ------------------------------------------------- what lies and hangs about
export function burst(sim, t) { // a capsule has landed
  if (t.kind === 'smoke') { sim.clouds.push({ id: t.id, x: t.x, y: t.y, r: 8, t: 0, until: sim.tick + secs(sim.T.smokeFor) }); sim.emit('smoke', t.x, t.y, t.id, 0.4); sim.noise(t.x, t.y, NOISE.smoke, 'clink'); sim.addEvidence('smoke', t.id, t.x, t.y, 0.9); return; }
  const g = { id: t.id, x: t.x, y: t.y, r: GLUE, t: 0, until: sim.tick + secs(sim.T.glueFor), known: 0 }; sim.puddles.push(g); sim.emit('splat', t.x, t.y, t.id, 0.3); sim.noise(t.x, t.y, NOISE.smoke * 0.7, 'step'); wise(sim, g);
}
// Whoever watched it land, or somebody go down in it, minds their step.
function wise(sim, g) { for (const a of sim.actors) if (!a.down && !a.gone && hypot(a.x - g.x, a.y - g.y) < 230 && Math.abs(wrap(atan2(g.y - a.y, g.x - a.x) - a.facing)) < 1 && sim.rand() < sim.T.duck + 0.25 && sim.world.clear(a.x, a.y, g.x, g.y, sim.shut)) g.known |= 1 << (a.id & 31); }
export function stepArms(sim) {
  if (sim.darts.length) fly(sim); const p = sim.player;
  if (sim.clouds.length || sim.puddles.length) {
    p.mire = 1; for (const a of sim.actors) a.mire = 1;
    for (let i = sim.clouds.length - 1; i >= 0; i--) {
      const c = sim.clouds[i]; c.t++; const left = c.until - sim.tick; c.r = Math.min(SMOKE, 8 + c.t * 3.2) * Math.min(1, 0.55 + left / 130); if (left <= 0) { sim.clouds.splice(i, 1); sim.clearEvidence('smoke', c.id); continue; }
      for (const a of sim.actors) if (!a.gone && a.kind !== 'drone' && a.kind !== 'hound' && Math.abs(a.x - c.x) < c.r && Math.abs(a.y - c.y) < c.r && hypot(a.x - c.x, a.y - c.y) < c.r - 6) { a.mire = 0.62; if (!a.down && (sim.tick + a.id * 13) % 90 === 0) sim.say(a, 'cough', null, true); }
    }
    for (let i = sim.puddles.length - 1; i >= 0; i--) {
      const g = sim.puddles[i]; g.t++; if (sim.tick >= g.until) { sim.puddles.splice(i, 1); continue; }
      if (p.hide < 0 && !p.duct && hypot(p.x - g.x, p.y - g.y) < g.r) p.mire = 0.45;
      for (const a of sim.actors) {
        if (a.down || a.gone || a.kind === 'drone' || Math.abs(a.x - g.x) > g.r || Math.abs(a.y - g.y) > g.r || hypot(a.x - g.x, a.y - g.y) > g.r) continue; const v = hypot(a.vx, a.vy), bit = 1 << (a.id & 31); a.mire = 0.36;
        if (v < 96 || g.known & bit || a.mode === 'reel') continue; g.known |= bit; sim.reel(a, a.vx / v, a.vy / v, v * 0.85, secs(0.5 + 0.45 * sim.T.recover)); sim.stats.trips++; sim.emit('trip', a.x, a.y, a.id, 0.5); if (hypot(a.x - p.x, a.y - p.y) < 220 && !p.hidden) sim.close(a.x, a.y, a.id, 0.3, 'trip'); wise(sim, g);
      }
    }
    if (!sim.clouds.length && !sim.puddles.length) { p.mire = 1; for (const a of sim.actors) a.mire = 1; }
  }
  if (sim.tick % 3) return;
  for (let i = sim.things.length - 1; i >= 0; i--) {
    const t = sim.things[i]; if (!WEAPON[t.kind] || t.state !== 'down' || sim.tick < t.until) continue;
    if (p.hide < 0 && !p.duct && p.carrying === null && (!p.weapon || (p.weapon === t.kind && p.ammo < (t.kind === 'baton' ? HITS : DARTS))) && hypot(t.x - p.x, t.y - p.y) < 19) { arm(sim, p, t); continue; }
    for (const a of sim.actors) if (wants(a, t) && !a.down && !a.gone && a.floor <= sim.tick && a.mode !== 'reel' && Math.abs(t.x - a.x) < 17 && Math.abs(t.y - a.y) < 17) { if (t.kind === 'stun') { a.armed = true; a.shotAt = Math.max(a.shotAt, sim.tick + secs(2)); } else a.bare = false; sim.emit('arm', t.x, t.y, a.id, 0.2); drop(sim, t.id); break; }
  }
}
const drop = (sim, id) => { const i = sim.things.findIndex((t) => t.id === id); if (i >= 0) sim.things.splice(i, 1); };
export const wants = (a, t) => (a.kind === 'guard' || a.kind === 'sentry' || a.kind === 'captain') && (t.kind === 'baton' ? a.bare : !a.armed && a.floored);
export function arm(sim, p, t) {
  if (p.weapon && p.weapon !== t.kind) lay(sim, p.weapon, p.ammo, p.x, p.y, cos(p.facing + 2.6) * 24, sin(p.facing + 2.6) * 24);
  p.ammo = p.weapon === t.kind ? Math.min(t.kind === 'baton' ? HITS : DARTS, p.ammo + t.ammo) : t.ammo; p.weapon = t.kind; sim.emit('arm', t.x, t.y, -1, 0.2, t.kind === 'stun' ? `Stun gun, ${p.ammo} left` : 'A baton. Good for a few blows'); drop(sim, t.id);
}
// Somebody sound asleep has no use for theirs. One thing off the belt, and the belt is empty when they wake.
export const kit = (a) => (a.down && !a.gone && !a.seat && a.hide < 0 && (a.kind === 'guard' || a.kind === 'sentry' || a.kind === 'captain') ? (a.armed ? 'stun' : a.bare ? null : 'baton') : null);
export function disarm(sim, p, a) {
  const kind = kit(a); if (!kind) return; const ammo = kind === 'stun' ? Math.max(1, Math.min(DARTS, Math.floor(sim.T.charge + sim.rand()))) : HITS;
  a.armed = false; a.bare = a.floored = true; sim.stats.disarms++; arm(sim, p, { id: -1, kind, ammo, x: a.x, y: a.y });
}
// Their own weapon on the floor, close enough to go for?
export function gear(sim, a) { let best = null, bd = 95; for (const t of sim.things) if (WEAPON[t.kind] && t.state === 'down' && wants(a, t)) { const d = hypot(t.x - a.x, t.y - a.y); if (d < bd && sim.world.clear(a.x, a.y, t.x, t.y, sim.shut)) { bd = d; best = t; } } return best; }
