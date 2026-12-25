// The thief. Quick to answer, gentle to steer, never stuck on a corner. Every
// loud thing is a choice, and every hold can be let go of.
import { ACTOR_RADIUS, DT, HZ } from '../contract.js';
import { NOISE, PACE } from './tuning.js';
import { blockDoor, fade, lightAt, pushDoor, secs, setRoomLight, shutDoor, turnTo, wrap } from './building.js';
import { DARTS, HITS, WEAPON, arm, canStrike, disarm, kit, strike, striking } from './arms.js';
import { Exact } from '../level/exact.js';

const { atan2, cos, hypot, sin } = Exact;

const EASE_IN = 1 - fade(18 * DT), EASE_OUT = 1 - fade(21 * DT), BUFFER = 12;
// The roll, tick by tick: a push off, the top of it at once, and out of it at something near a run, so the next step is already there.
const ROLL = [340, 410, 415, 395, 370, 343, 317, 292, 268, 246, 226, 207, 190, 174, 160];
export const CUT = 7; // the last ticks of being thrown about, which a roll can cut short
const GHOST = [13, 10, 7], CHAIN = 46; // nothing lands on you for the first ticks of a roll, and for fewer of them the sooner it follows the last
export const DASH_COST = 0.34;
const REACH = 30, THROW = 230;
const THROWN = { coin: 1, ringer: 1, pulse: 1, smoke: 1, glue: 1 };
export const POCKET = 1000; // a 'loot' prompt with an id from here up is a hand in the pocket of actor id - POCKET
const PROBE = [7, -7, 13, -13, 19, -19];

export function makeRunner(sim) {
  const s = sim.level.spawn, T = sim.T, count = (a) => Math.floor(a + sim.rand());
  sim.player = {
    x: s.x, y: s.y, vx: 0, vy: 0, facing: s.facing, pose: 'idle', poseT: 0, energy: 1, health: 3, maxHealth: 3, hidden: false, light: 0, noise: 0,
    tools: { coin: count(T.coins), ringer: count(T.ringers), pulse: count(T.pulses), patch: count(T.patches), smoke: count(T.smokes), glue: count(T.glues) }, carrying: null, weapon: null, ammo: 0,
    room: -1, sneaking: false, keys: 0, loot: 0,
    dash: 0, dashX: 0, dashY: 0, chain: 0, rolled: -999, recover: 0, stagger: 0, safe: 0, stride: 0, quiet: 0,
    wantDash: 0, wantUse: 0, usedDash: false, usedUse: false, usedTool: null, held: false,
    prompt: null, hold: 0, holdKind: null, holdId: -1, hide: -1, hideT: 0, inX: 0, inY: 0, outX: 0, outY: 0, burst: 0, grab: 0, give: 0, grabBy: -1, jam: false,
    blow: '', blowT: 0, blowA: 0, struck: false, wantStrike: 0, usedStrike: false, mire: 1,
    crowd: 0, seen: 0, heat: 0, duct: null, slow: 0, mend: 0, ghost: 0,
  };
}
const setPose = (p, pose) => { if (p.pose !== pose) { p.pose = pose; p.poseT = 0; } };

export function stepRunner(sim, input) {
  const p = sim.player, { world } = sim; p.poseT++;
  // Buttons are remembered for a moment, so a press just too early still counts.
  if (input.dash && !p.usedDash) p.wantDash = BUFFER; else if (p.wantDash > 0) p.wantDash--;
  if (input.interact && !p.usedUse) p.wantUse = BUFFER; else if (p.wantUse > 0) p.wantUse--;
  if (input.strike && !p.usedStrike) p.wantStrike = BUFFER; else if (p.wantStrike > 0) p.wantStrike--;
  const tool = input.tool && input.tool !== p.usedTool ? input.tool : null; // once per press
  p.usedDash = !!input.dash; p.usedUse = !!input.interact; p.usedStrike = !!input.strike; p.usedTool = input.tool || null;
  let mx = +input.moveX || 0, my = +input.moveY || 0; const ml = hypot(mx, my); if (ml > 1) { mx /= ml; my /= ml; }
  const push = Math.min(1, ml);
  if (p.safe > 0) p.safe--; if (p.burst > 0) p.burst--; if (p.slow > 0) p.slow--; if (p.ghost > 0) p.ghost--;
  p.noise = Math.max(0, p.noise - 0.035);
  if (p.duct) return inDuct(sim, p);
  if (p.hide >= 0) return inside(sim, p, input, mx, my, push);
  // A roll comes first. It lets go of whatever the hands are on, and gets you up early from a blow.
  if (p.wantDash && canRoll(p)) roll(sim, p, mx, my, push);
  if (p.wantStrike && canStrike(p)) { letGo(p); strike(sim, p, mx, my, push, input); } // out of the end of a roll, too
  if (p.dash > 0) return rolling(sim, p, mx, my, push, tool, input);
  if (p.stagger > 0) { p.stagger--; p.vx *= 0.88; p.vy *= 0.88; shift(sim, p, p.vx * DT, p.vy * DT, false); after(sim, p, 0); return; }

  if (p.blow) { const kind = p.blow; striking(sim, p, mx, my); const hit = shift(sim, p, p.vx * DT, p.vy * DT, true); setPose(p, kind === 'baton' ? 'swing' : kind === 'stun' ? 'shoot' : 'shove'); after(sim, p, hypot(p.vx, p.vy) * (hit > 0.5 ? 0 : 1)); return; }

  // What is in reach, and is a hand on it?
  p.sneaking = !!input.sneak;
  if (sim.tick % 3 === 0 || p.wantUse === BUFFER) p.prompt = reach(sim, p);
  const busy = use(sim, p, input), glide = busy && (p.holdKind === 'key' || p.holdKind === 'loot' || p.holdKind === 'arm'), shadow = busy && p.holdId >= POCKET && p.holdKind === 'loot'; if (shadow) p.sneaking = true; // walk in their footsteps while you do it
  if (busy && !shadow && !glide) { p.vx *= 1 - EASE_OUT; p.vy *= 1 - EASE_OUT; shift(sim, p, p.vx * DT, p.vy * DT, false); after(sim, p, 0); return; }
  if (tool && !busy) useTool(sim, p, tool, +input.aimX || 0, +input.aimY || 0);

  if (p.recover > 0) p.recover--;

  const weight = p.carrying !== null ? PACE.drag : (p.sneaking ? PACE.sneak : PACE.walk) * (1 - 0.03 * Math.min(4, p.loot)) * (p.slow > 0 ? 0.58 : 1) * p.mire, pace = weight * push * (glide && !shadow ? 0.45 : 1) * (p.recover ? 0.75 : 1);
  const ux = push > 0.01 ? mx / push : 0, uy = push > 0.01 ? my / push : 0, tx = ux * pace, ty = uy * pace;
  const k = push > 0.01 ? EASE_IN : EASE_OUT; p.vx += (tx - p.vx) * k; p.vy += (ty - p.vy) * k;
  if (push < 0.01 && p.vx * p.vx + p.vy * p.vy < 9) { p.vx = 0; p.vy = 0; }
  shift(sim, p, p.vx * DT, p.vy * DT, push > 0.1);
  const speed = hypot(p.vx, p.vy);
  if (glide && !shadow) { orbit(sim, p); after(sim, p, speed); return; }
  if (push > 0.1) p.facing = turnTo(p.facing, atan2(my, mx), 0.34);
  if (p.carrying !== null) dragBody(sim, p);
  setPose(p, p.carrying !== null ? 'carry' : speed < 8 ? (p.sneaking ? 'peek' : 'idle') : p.sneaking ? 'sneak' : 'walk');
  after(sim, p, speed);
}

// ----------------------------------------------------------------- the roll
export const canRoll = (p) => p.dash === 0 && p.stagger <= CUT && p.energy >= DASH_COST;
function roll(sim, p, mx, my, push) {
  if (p.hold > 0.05 && p.holdKind === 'vault') sim.emit('hack_cancel', p.x, p.y, p.holdId, 0.1);
  letGo(p); drop(sim, p); p.prompt = null; p.wantDash = 0; p.stagger = 0; p.recover = 0; p.blow = ''; p.energy -= DASH_COST; p.dash = PACE.dashTicks; p.sneaking = false;
  p.chain = sim.tick - p.rolled < CHAIN ? Math.min(2, p.chain + 1) : 0; p.rolled = sim.tick; p.ghost = GHOST[p.chain];
  if (push > 0.2) { p.dashX = mx / push; p.dashY = my / push; } else if (!wayOut(sim, p)) { p.dashX = cos(p.facing); p.dashY = sin(p.facing); }
  sim.emit('dash', p.x, p.y, -1, 0.7); make(sim, p, NOISE.dash, 'dash'); sim.stats.dashes++;
}
// Hands off the stick and something coming: sideways out of anything that comes down a line, back out of a sweep.
function wayOut(sim, p) {
  let soon = 0.7, bx = 0, by = 0, line = false, side = 1;
  for (const a of sim.actors) {
    if (!a.attack || a.attackIn > soon) continue; const dx = p.x - a.x, dy = p.y - a.y, d = hypot(dx, dy) || 1; if (d > a.attackReach + 20) continue;
    soon = a.attackIn; bx = dx / d; by = dy / d; line = a.attack !== 'swing'; side = cos(a.facing) * dy - sin(a.facing) * dx < 0 ? -1 : 1;
  }
  for (const q of sim.shots) { const dx = p.x - q.x, dy = p.y - q.y, v = hypot(q.vx, q.vy) || 1, on = (dx * q.vx + dy * q.vy) / v, off = (q.vx * dy - q.vy * dx) / v; if (on < 0 || on / v > soon || Math.abs(off) > 24) continue; soon = on / v; bx = q.vx / v; by = q.vy / v; line = true; side = off < 0 ? -1 : 1; }
  if (soon === 0.7) return false;
  const ways = line ? [[-by * side, bx * side], [by * side, -bx * side], [bx, by]] : [[bx, by], [-by * side, bx * side], [by * side, -bx * side]];
  for (const [x, y] of ways) { const u = p.x + x * 46, v = p.y + y * 46; if (sim.world.clear(p.x, p.y, u, v, sim.shut) && !sim.world.resolve(u, v, ACTOR_RADIUS, sim.shut, sim.pane)) { p.dashX = x; p.dashY = y; return true; } }
  p.dashX = ways[0][0]; p.dashY = ways[0][1]; return true;
}
// It bends to the stick, more the further it has come, and runs along a wall it meets at a slant.
function rolling(sim, p, mx, my, push, tool, input) {
  const n = PACE.dashTicks - p.dash; let v = ROLL[n] * (p.mire < 1 ? 0.8 : 1), to = atan2(p.dashY, p.dashX); if (tool) useTool(sim, p, tool, +input.aimX || 0, +input.aimY || 0);
  if (push > 0.2) {
    const off = wrap(atan2(my, mx) - to);
    if (Math.abs(off) > 2.35) v *= 0.82; // pulling back on it only shortens it
    else if (off !== 0) { to = turnTo(to, to + off, 0.05 + 0.006 * n); p.dashX = cos(to); p.dashY = sin(to); }
  }
  p.vx = p.dashX * v; p.vy = p.dashY * v; p.dash--; p.facing = turnTo(p.facing, to, 0.55);
  const hit = shift(sim, p, p.vx * DT, p.vy * DT, true);
  if (hit > 0.86) { p.dash = 0; p.recover = 8; p.vx *= -0.12; p.vy *= -0.12; sim.emit('bump', p.x, p.y, -1, 0.4); make(sim, p, NOISE.bump, 'step'); }
  else {
    if (hit > 0.05) { const l = p.dashX * wallX + p.dashY * wallY; if (l < 0) { const x = p.dashX - wallX * l, y = p.dashY - wallY * l, m = hypot(x, y); if (m > 0.1) { p.dashX = x / m; p.dashY = y / m; p.vx = p.dashX * v; p.vy = p.dashY * v; } } }
    if (p.dash === 0) { sim.emit('land', p.x, p.y, -1, 0.35); make(sim, p, NOISE.land, 'step'); }
  }
  setPose(p, 'dash'); after(sim, p, 1);
}

let wallX = 0, wallY = 0; // the last wall 'shift' met
// Moves the body, slides it along whatever it meets and tucks it round corners.
// Returns how squarely it hit something, 0 to 1.
function shift(sim, p, dx, dy, assist) {
  const { world } = sim, step = hypot(dx, dy); if (step < 1e-4) return 0;
  const n = step > 5 ? 2 : 1, x0 = p.x, y0 = p.y; let square = 0, touched = false;
  for (let i = 0; i < n; i++) {
    const ox = p.x, oy = p.y; doorsAhead(sim, p, dx / step, dy / step, step * HZ);
    if (world.resolve(p.x + dx / n, p.y + dy / n, ACTOR_RADIUS, sim.shut, sim.pane)) { touched = true; wallX = world.nx; wallY = world.ny; square = Math.max(square, -(world.nx * dx + world.ny * dy) / step); }
    p.x = world.px; p.y = world.py;
    if (assist && square > 0.45 && hypot(p.x - ox, p.y - oy) < step / n * 0.45) {
      // Nearly round the corner? Then help it round instead of stopping dead.
      const ux = dx / step, uy = dy / step;
      for (let j = 0; j < PROBE.length; j++) {
        const o = PROBE[j], sx = p.x - uy * o, sy = p.y + ux * o;
        if (world.resolve(sx, sy, ACTOR_RADIUS - 1, sim.shut, sim.pane) || world.resolve(sx + ux * 9, sy + uy * 9, ACTOR_RADIUS - 1, sim.shut, sim.pane)) continue;
        const q = Math.sign(o) * Math.min(Math.abs(o), step / n * 0.8);
        world.resolve(p.x - uy * q, p.y + ux * q, ACTOR_RADIUS, sim.shut, sim.pane); p.x = world.px; p.y = world.py; square *= 0.3; break;
      }
    }
  }
  if (square > 0 && p.dash === 0) { const l = world.nx * p.vx + world.ny * p.vy; if (l < 0) { p.vx -= world.nx * l; p.vy -= world.ny * l; } }
  // Between two walls that leaves a push along the first: nobody is faster than the ground they cover.
  if (touched && p.dash === 0) { const v = hypot(p.vx, p.vy), m = hypot(p.x - x0, p.y - y0) * HZ; if (m < v) { p.vx *= m / v; p.vy *= m / v; } }
  return square;
}
function doorsAhead(sim, p, ux, uy, speed) {
  const i = sim.world.doorAt(p.x, p.y); if (i < 0) return;
  const m = sim.world.door[i], side = (p.x - m.x) * m.nx + (p.y - m.y) * m.ny, along = Math.abs((p.x - m.x) * m.dx + (p.y - m.y) * m.dy) / m.l;
  if (along > m.l / 2 + 4 || Math.abs(side) > 30 || (ux * m.nx + uy * m.ny) * side > 0) return; // walking past, or away
  const d = sim.doors[i];
  if (d.locked && d.lock === 'key' && sim.goal.keys >= sim.goal.need) { d.locked = false; blockDoor(sim, i, false); }
  if (!pushDoor(sim, i, -1, p.dash ? 300 : speed) && Math.abs(side) < 16 && sim.tick > d.until + 60) { d.until = sim.tick; sim.emit('door_locked', d.x, d.y, i, 0.25); }
}
export function make(sim, p, radius, kind) { p.noise = Math.max(p.noise, Math.min(1, radius / 330)); sim.noise(p.x, p.y, radius, kind); }

// What you walk on matters: carpet forgives, steel does not.
const HARD = { marble: 1.15, terrazzo: 1.1, grate: 1.45, plate: 1.4, steel: 1.35, metal: 1.4, checker: 1.05, tile: 1.1, ice: 1.1, brass: 1.15, glass: 1.15, brick: 1.05, paving: 1, concrete: 1, hazard: 1, dark: 1, deck: 0.95, planks: 0.95, parquet: 0.95, wood: 0.95, stage: 0.95, neon: 0.95, rubber: 0.65, carpet: 0.55, grass: 0.5, moss: 0.4, soil: 0.5, sand: 0.45, snow: 0.6 };
function after(sim, p, speed) {
  // Breath, footsteps, light.
  p.energy = Math.min(1, p.energy + (p.dash ? 0 : p.sneaking || speed < 8 ? 0.34 : 0.21) * DT);
  p.stride += speed * DT; p.quiet = speed < 8 || p.sneaking ? p.quiet + 1 : 0;
  if (p.stride > (p.sneaking ? 22 : 30)) {
    p.stride = 0; const floor = p.room >= 0 ? HARD[sim.level.rooms[p.room].floor] ?? 1 : 1;
    sim.emit('step', p.x, p.y, -1, p.sneaking ? 0.04 : 0.2 * floor);
    if (!p.sneaking && !p.dash) make(sim, p, NOISE.walk * floor * (p.carrying !== null ? 0.7 : 1), 'step');
  }
  if (sim.tick % 4 === 0) { p.light = lightAt(sim, p.x, p.y); p.room = sim.world.roomAt(p.x, p.y); }
}

// ----------------------------------------------------------- hands on things
// The one thing the interact button would do right now.
const NONE = null;
function reach(sim, p) {
  let best = NONE, score = Infinity; const { world } = sim;
  const offer = (kind, id, x, y, need, bias, far) => {
    const dx = x - p.x, dy = y - p.y, d = hypot(dx, dy); if (d > far) return;
    const s = d + bias + (d > 10 && Math.abs(wrap(atan2(dy, dx) - p.facing)) > 1.9 ? 14 : 0);
    if (s < score) { score = s; best = { kind, id, x, y, need }; }
  };
  if (p.carrying !== null) return sim.tuck(p) || { kind: 'drop', id: p.carrying, x: p.x, y: p.y, need: 0 };
  for (const a of sim.actors) {
    if (a.kind === 'hound' || a.kind === 'drone' || a.down || a.gone || Math.abs(a.x - p.x) > 32 || !(a.floor > sim.tick + 20 || behind(sim, p, a))) continue;
    // Out of patches, a guard still has a radio to lose. Staff have phones and small change.
    if (a.pocket && (a.pocket !== 'radio' || p.tools.patch < 1)) offer('loot', POCKET + a.id, a.x, a.y, sim.T.lift, -40, 32); else if (p.tools.patch > 0) offer('takedown', a.id, a.x, a.y, 0, -40, 32);
  }
  for (const o of sim.objectives) if (!o.taken && (o.kind !== 'vault' || sim.goal.keys >= sim.goal.need) && world.clear(p.x, p.y, o.x, o.y, sim.shut)) offer(o.kind, o.id, o.x, o.y, o.kind === 'vault' ? sim.T.crack * (sim.alarm.phase === 2 ? 2 : 1) : o.kind === 'key' ? sim.T.pick : 0.35, p.heat < 0.9 ? -60 : -20, o.kind === 'vault' ? 38 : REACH);
  for (const s of sim.consoles) if (s.until < sim.tick) offer('console', s.id, s.x, s.y, 1.5, 0, REACH);
  for (const h of sim.hides) { if (h.actor >= 0 || h.blown > sim.tick) continue; const d = boxGap(h, p.x, p.y); if (d < 20) offer('hide', h.id, p.x + (h.x - p.x) * 0.01, p.y + (h.y - p.y) * 0.01, 0, d - 6, 99); }
  for (const v of sim.vents) offer('vent', v.id, v.x, v.y, 0.45, -16, REACH + 6);
  for (const s of sim.switches) offer('switch', s.id, s.x, s.y, 0, 6, REACH);
  for (const a of sim.actors) if (a.down && !a.gone && !a.seat && a.hide < 0) offer('drag', a.id, a.x, a.y, 0, p.heat < 0.6 && (hypot(a.x - p.x, a.y - p.y) < 20 || sim.tick - a.outAt < 180) ? -30 : 4, 34), belt(p, a, offer); // the one at your feet, or just put to sleep, before the locker beside you, unless you need the locker
  if (p.weapon) for (const t of sim.things) if (WEAPON[t.kind] && t.kind !== p.weapon && t.state === 'down' && sim.tick >= t.until) offer('arm', t.id, t.x, t.y, 0, -20, REACH);
  const i = world.doorAt(p.x, p.y);
  if (i >= 0) { const d = sim.doors[i]; if (d.locked && d.lock === 'alarm') offer('pick', i, d.x, d.y, 2.2, 0, 34); else if (!d.locked) offer('door', i, d.x, d.y, 0, 12, 40); }
  return best;
}
// What a sleeper has on the belt: first of all with empty hands or for something better, and after dragging them off when it is only different.
function belt(p, a, offer) {
  const k = kit(a); if (!k || (p.weapon === k && p.ammo >= (k === 'stun' ? DARTS : HITS))) return; const better = !p.weapon || p.weapon === k || k === 'stun';
  offer('arm', POCKET + a.id, a.x, a.y, 0.4, better && p.heat < 0.9 ? -44 : -8, 34);
}
export function boxGap(h, x, y) {
  const c = cos(h.angle), s = sin(h.angle), u = Math.abs((x - h.x) * c + (y - h.y) * s) - h.w / 2, v = Math.abs((y - h.y) * c - (x - h.x) * s) - h.h / 2;
  return hypot(Math.max(0, u), Math.max(0, v)) - ACTOR_RADIUS;
}
function behind(sim, p, a) {
  const dx = p.x - a.x, dy = p.y - a.y, d = hypot(dx, dy); if (d > 32 || a.awareness > 0.75) return false;
  return (a.mode === 'sleep' || Math.abs(wrap(atan2(dy, dx) - a.facing)) > 1.75) && sim.world.clear(p.x, p.y, a.x, a.y, sim.shut);
}

function use(sim, p, input) {
  const q = p.prompt;
  if (p.hold > 0 || p.holdKind) { // a hand is on something already
    if (!input.interact || !q || q.kind !== p.holdKind || q.id !== p.holdId) { if (p.hold > 0.05 && q?.kind === 'vault') sim.emit('hack_cancel', p.x, p.y, p.holdId, 0.1); letGo(p); return false; }
    return work(sim, p, q, input.sneak);
  }
  if (!q || !(p.wantUse || (input.interact && q.need > 0)) ) return false;
  if (q.need > 0 && !input.interact) return false;
  p.wantUse = 0;
  if (q.need > 0) { p.holdKind = q.kind; p.holdId = q.id; if (q.kind === 'vault') sim.emit('hack_start', q.x, q.y, q.id, 0.2); return work(sim, p, q, input.sneak); }
  act(sim, p, q); return false;
}
// Taking something never nails your feet down: you keep moving round it for as long as your hand is on it.
function orbit(sim, p) {
  const q = p.prompt; if (!q) return; const dx = p.x - q.x, dy = p.y - q.y, d = hypot(dx, dy), far = REACH - 5; if (d <= far) return;
  sim.world.resolve(q.x + dx / d * far, q.y + dy / d * far, ACTOR_RADIUS, sim.shut, sim.pane); p.x = sim.world.px; p.y = sim.world.py;
}
const letGo = (p) => { p.hold = 0; p.holdKind = null; p.holdId = -1; };
// The vault can be done fast or it can be done quietly, and the good ones do a bit of both.
function work(sim, p, q, soft) {
  const total = Math.max(1, secs(q.need)); p.facing = turnTo(p.facing, atan2(q.y - p.y, q.x - p.x), 0.3);
  setPose(p, q.kind === 'vault' || q.kind === 'console' ? 'hack' : 'interact');
  const o = q.kind === 'vault' ? sim.objectives[q.id] : null;
  p.hold = o ? (o.progress += (soft ? 0.6 : 1) / total) : p.hold + 1 / total;
  if (o) {
    // It feels every blow. Fast work shakes it until it calls for help; quiet work lets it settle.
    o.shake = Math.max(0, o.shake + (soft ? -0.35 : 1) / secs(sim.T.shake)); if (o.shake >= 1 && !o.called) { o.called = sim.tick; sim.report({ kind: 'shake', x: q.x, y: q.y, vx: 0, vy: 0, sure: 0.7, by: -1 }); }
    if (sim.tick % 24 === 0) { sim.emit('hack_tick', q.x, q.y, q.id, soft ? 0.05 : 0.2); make(sim, p, soft ? NOISE.vaultSoft : NOISE.vault, 'vault'); } } else if (q.kind === 'pick' && sim.tick % 30 === 0) make(sim, p, NOISE.pick * 2, 'step');
  if (p.hold >= 1) { act(sim, p, q); letGo(p); p.prompt = null; }
  return true;
}
function act(sim, p, q) {
  switch (q.kind) {
    case 'key': case 'loot': case 'vault': if (q.id >= POCKET) sim.lift(q.id - POCKET); else sim.take(q.id); break;
    case 'door': { const d = sim.doors[q.id]; if (d.want) { let clear = true; const m = sim.world.door[q.id]; if (Math.abs((p.x - m.x) * m.nx + (p.y - m.y) * m.ny) < 14) clear = false; if (clear) shutDoor(sim, q.id, -1); } else { pushDoor(sim, q.id, -1, 40); d.until = sim.tick + 90; } break; }
    case 'pick': { const d = sim.doors[q.id]; d.locked = false; d.broken = true; pushDoor(sim, q.id, -1, 40); d.until = sim.tick + 60; break; }
    case 'switch': { const s = sim.switches[q.id]; setRoomLight(sim, s.room, !sim.roomLit[s.room], s.x, s.y, true); setPose(p, 'interact'); break; }
    case 'console': { const s = sim.consoles.find((c) => c.id === q.id); s.until = sim.tick + secs(60); for (const c of sim.cameras) c.off = sim.tick + secs(22); sim.intel = sim.tick + secs(25); sim.emit('hack_done', q.x, q.y, q.id, 0.25); break; }
    case 'hide': enter(sim, p, q.id); break;
    case 'vent': crawl(sim, p, q.id); break;
    case 'drag': p.carrying = q.id; sim.actors[q.id].dragged = true; break;
    case 'drop': drop(sim, p); break;
    case 'arm': { if (q.id >= POCKET) { disarm(sim, p, sim.actors[q.id - POCKET]); break; } const t = sim.things.find((k) => k.id === q.id); if (t) arm(sim, p, t); break; }
    case 'stash': case 'chute': case 'seat': { const a = sim.actors[p.carrying]; drop(sim, p); setPose(p, 'interact'); if (q.kind === 'stash') sim.stash(a, q.id); else if (q.kind === 'seat') sim.sit(a, q.id); else sim.drop(a, q.id); break; }
    case 'takedown': { p.tools.patch--; setPose(p, 'interact'); p.stagger = 16; p.vx = p.vy = 0; sim.knockOut(q.id); make(sim, p, NOISE.takedown, 'takedown'); break; }
  }
}
export function drop(sim, p) { if (p.carrying === null) return; const a = sim.actors[p.carrying]; if (a) a.dragged = false; p.carrying = null; }
function dragBody(sim, p) {
  const a = sim.actors[p.carrying]; if (!a || !a.down) { p.carrying = null; return; }
  const dx = a.x - p.x, dy = a.y - p.y, d = hypot(dx, dy) || 1; if (d > 20) { const k = 20 / d; sim.world.resolve(p.x + dx * k, p.y + dy * k, 7, sim.shut, sim.pane); a.x = sim.world.px; a.y = sim.world.py; sim.moveEvidence('body', a.id, a.x, a.y); }
  if (d > 46) drop(sim, p);
}

// ------------------------------------------------------------------- hiding
function enter(sim, p, id) {
  const h = sim.hides[id]; if (h.actor >= 0 || h.blown > sim.tick) return;
  drop(sim, p); p.blow = ''; p.hide = id; p.hideT = 0; p.inX = p.x; p.inY = p.y; p.outX = p.x; p.outY = p.y; p.vx = p.vy = 0; p.sneaking = false; setPose(p, 'hide');
  sim.emit('hide', p.x, p.y, id, 0.12); sim.stats.hides++; sim.sawHide(id);
}
function inside(sim, p, input, mx, my, push) {
  const h = sim.hides[p.hide]; p.hideT++; p.energy = Math.min(1, p.energy + 0.34 * DT); p.sneaking = true;
  const k = Math.min(1, p.hideT / 12); p.x = p.inX + (h.x - p.inX) * k * (2 - k); p.y = p.inY + (h.y - p.inY) * k * (2 - k);
  p.hidden = p.hideT >= 9; p.light = 0; p.prompt = p.hidden ? { kind: 'unhide', id: p.hide, x: h.x, y: h.y, need: 0 } : null;
  setPose(p, p.hidden && push > 0.3 ? 'peek' : 'hide'); if (push > 0.3) p.facing = turnTo(p.facing, atan2(my, mx), 0.2);
  if (p.grabBy >= 0) { // a hand on the door. Struggle too soon and they brace; push the moment it gives and you are past them, with no breath left
    if (!--p.grab || !sim.held()) { p.grab = 0; p.grabBy = -1; p.burst = 0; }
    else { if ((p.wantUse === BUFFER || p.wantDash === BUFFER) && p.grab > p.give + BUFFER) p.jam = true; p.burst = !p.jam && p.grab <= p.give ? p.grab : 0; if (!p.burst) return; }
  }
  if (p.hideT > 12 && (p.wantUse || p.wantDash)) { const shove = p.burst > 0, id = p.hide; climbOut(sim, p, shove); if (shove) { p.energy = Math.max(0, p.energy - DASH_COST * 2); sim.shoved(id); } }
}
export function climbOut(sim, p, fast) {
  const id = p.hide; p.hide = -1; p.hidden = false; p.wantUse = 0; p.x = p.outX; p.y = p.outY; p.vx = p.vy = 0; p.burst = p.grab = 0; p.grabBy = -1; setPose(p, 'idle');
  sim.world.resolve(p.x, p.y, ACTOR_RADIUS, sim.shut, sim.pane); p.x = sim.world.px; p.y = sim.world.py;
  p.light = lightAt(sim, p.x, p.y); p.room = sim.world.roomAt(p.x, p.y);
  sim.emit('unhide', p.x, p.y, id, fast ? 0.5 : 0.12); if (fast) p.safe = Math.max(p.safe, 26);
}
function crawl(sim, p, id) {
  // A duct has two ends: in here, out there. Slow, dark, and it creaks.
  const v = sim.vents[id], out = sim.vents[v.to]; if (!out) return; drop(sim, p);
  p.duct = { to: out.id, t: 0, n: secs(Math.min(4.5, Math.max(0.9, hypot(out.x - v.x, out.y - v.y) / 105))), x0: v.x, y0: v.y }; p.hidden = true; p.vx = p.vy = 0; p.sneaking = true; p.prompt = null; setPose(p, 'hide');
  sim.emit('vent', v.x, v.y, id, 0.2); make(sim, p, NOISE.vent, 'step'); sim.stats.vents++;
  // Whoever saw you go in knows ducts have two ends. The sharp ones go to the other.
  for (const a of sim.actors) if (!a.down && !a.gone && a.awareness > 0.6 && sim.tick - a.seenT < 26 && sim.rand() < sim.T.guess * 0.55) { a.fx = out.outX; a.fy = out.outY; a.fvx = a.fvy = 0; }
}
function inDuct(sim, p) {
  const c = p.duct, v = sim.vents[c.to], u = ++c.t / c.n; p.safe = Math.max(p.safe, 2); p.light = 0; p.energy = Math.min(1, p.energy + 0.2 * DT);
  p.x = c.x0 + (v.x - c.x0) * u; p.y = c.y0 + (v.y - c.y0) * u; p.facing = atan2(v.y - c.y0, v.x - c.x0); if (c.t % 24 === 0) sim.emit('step', p.x, p.y, -1, 0.08); if (u < 1) return;
  p.duct = null; p.hidden = false; p.x = v.outX; p.y = v.outY; p.stagger = 10; p.safe = Math.max(p.safe, 20); setPose(p, 'idle'); make(sim, p, NOISE.vent, 'step');
  sim.world.resolve(p.x, p.y, ACTOR_RADIUS, sim.shut, sim.pane); p.x = sim.world.px; p.y = sim.world.py; p.room = sim.world.roomAt(p.x, p.y); sim.emit('vent', p.x, p.y, v.id, 0.2);
}

// ------------------------------------------------------------------- pockets
function useTool(sim, p, tool, ax, ay) {
  if (!(p.tools[tool] > 0) || !THROWN[tool]) return;
  p.tools[tool]--; sim.stats.tools++;
  if (tool === 'pulse') { sim.pulse(p.x, p.y); p.noise = Math.max(p.noise, 0.3); setPose(p, 'interact'); return; }
  const max = tool === 'coin' ? THROW : 140, l = hypot(ax, ay), near = tool === 'smoke' ? 6 : tool === 'glue' ? -26 : max * 0.7; let dx = l > 0 ? ax - p.x : cos(p.facing) * near, dy = l > 0 ? ay - p.y : sin(p.facing) * near; // with nothing to aim at: smoke at your feet, glue behind you
  const d = hypot(dx, dy); if (d > max) { dx *= max / d; dy *= max / d; }
  // It flies over desks and stops at walls.
  const n = Math.ceil(hypot(dx, dy) / 6); let x = p.x, y = p.y;
  for (let i = 1; i <= n; i++) { const qx = p.x + dx * i / n, qy = p.y + dy * i / n; if (!sim.world.clear(p.x, p.y, qx, qy, sim.shut)) break; x = qx; y = qy; }
  sim.things.push({ id: sim.nextThing++, kind: tool, x0: p.x, y0: p.y, x1: x, y1: y, x: p.x, y: p.y, z: 0, t: 0, n: (tool === 'smoke' || tool === 'glue' ? 7 : 14) + Math.round(hypot(x - p.x, y - p.y) / 11), state: 'air', until: 0, next: 0 });
  if (l > 0 || near > 30) p.facing = atan2(dy, dx); setPose(p, 'throw'); sim.emit('throw', p.x, p.y, -1, 0.1);
}
export function hurt(sim, a) {
  const p = sim.player; if (p.safe > 0 || sim.done) return false; p.mend = 0;
  if (p.hide >= 0) climbOut(sim, p, false);
  drop(sim, p); p.health--; p.safe = secs(sim.T.mercy); p.slow = 0; p.stagger = 14; p.dash = 0; p.blow = ''; p.energy = Math.min(1, p.energy + 0.45); p.prompt = null; letGo(p);
  const dx = p.x - a.x, dy = p.y - a.y, d = hypot(dx, dy) || 1; p.vx = dx / d * 250; p.vy = dy / d * 250;
  setPose(p, 'stunned'); sim.emit('hit', p.x, p.y, a.id, 0.8); sim.stats.hits++;
  return true;
}
// A dart: no blood, but your legs are not your own for a second.
export function zap(sim, by) {
  const p = sim.player; if (p.safe > 0 || sim.done) return false; drop(sim, p); p.stagger = 15; p.slow = secs(1.25); p.dash = 0; p.blow = ''; p.energy = Math.max(0, p.energy - 0.34); p.prompt = null; letGo(p); p.vx *= 0.3; p.vy *= 0.3;
  setPose(p, 'stunned'); sim.emit('hit', p.x, p.y, by, 0.55, 'dart'); sim.stats.zaps++; return true;
}
// Out of sight, breath and nerve come back, and after a while a heart does too.
export function mend(sim, hunted) {
  const p = sim.player; if (p.health >= p.maxHealth || p.health <= 0) { p.mend = 0; return; }
  if (hunted || p.seen) return; p.mend += (p.hide >= 0 ? 1 : p.sneaking ? 0.5 : 0.3) / secs(sim.T.mend);
  if (p.mend >= 1) { p.mend = 0; p.health++; sim.stats.mends++; }
}
