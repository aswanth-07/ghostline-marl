// How people move: they walk a path like someone who knows the building, slow
// for corners, open doors, step round each other and stop where they mean to.
// A body has weight. Nothing here puts anybody anywhere: whatever wants to move
// them asks for a velocity, legs can only change it so fast, and a foot that has
// slipped changes it hardly at all.
import { pushDoor, wrap } from './building.js';
import { Exact } from '../level/exact.js';

const { atan2, cos, hypot, sin } = Exact;

export const PATH = 48;
export function go(sim, a, x, y, pace, known = true) {
  a.goalX = x; a.goalY = y; a.pace = pace; a.known = known; a.stuck = 0; a.tries = 0; plot(sim, a);
  return a.walking;
}
export const stop = (a) => { a.walking = false; a.pathN = 0; };
function plot(sim, a) {
  const w = sim.world, n = a.known ? w.follow(sim.nav, sim.navKey, a.x, a.y, a.goalX, a.goalY, a.path) : w.route(sim.nav, a.x, a.y, a.goalX, a.goalY, a.path);
  a.pathN = Math.max(0, n); a.pathI = 0; a.walking = n > 0; a.noWay = n < 0;
}
// Keep heading for something that moves, without planning again every time.
export function chase(sim, a, x, y, pace) {
  a.pace = pace; const moved = hypot(x - a.goalX, y - a.goalY);
  if (!a.walking || moved > 26 || sim.tick - a.plotted > 40) { a.goalX = x; a.goalY = y; a.known = false; a.plotted = sim.tick; plot(sim, a); }
}
export const there = (a, r = 14) => { const dx = a.goalX - a.x, dy = a.goalY - a.y; return dx * dx + dy * dy < r * r; };

// Turning has weight too: the head starts slowly, comes round, and settles.
export function swivel(a, to, most) {
  const d = wrap(to - a.facing); if (d < 0.02 && d > -0.02 && a.spin < 0.04 && a.spin > -0.04) { a.facing = wrap(to); a.spin = 0; return; }
  let want = d * 0.42; want = want > most ? most : want < -most ? -most : want; const by = want - a.spin, q = 0.02 + most * 0.22;
  a.spin += by > q ? q : by < -q ? -q : by; a.facing = wrap(a.facing + a.spin);
}
// For blows and falls: this is the velocity wanted now, and how much of the way there one tick gets.
export function drive(a, vx, vy, grip) { a.drive = grip; a.wantX = vx; a.wantY = vy; }

export function move(sim, a) {
  const { world } = sim, fast = a.pace > 90; let tx = 0, ty = 0, turn = 0.13, k = fast ? 0.2 : 0.12, most = sim.T.legs, dir = 0;
  if (a.drive) { tx = a.wantX; ty = a.wantY; k = a.drive; most = 1e9; a.drive = 0; }
  else if (a.walking && a.frozen === 0) {
    let dx = a.path[a.pathI * 2] - a.x, dy = a.path[a.pathI * 2 + 1] - a.y, d = hypot(dx, dy); const last = a.pathI === a.pathN - 1;
    if (d < (last ? 3 : 9 + a.pace * 0.04)) {
      if (last) { a.walking = false; d = 0; } else { a.pathI++; dx = a.path[a.pathI * 2] - a.x; dy = a.path[a.pathI * 2 + 1] - a.y; d = hypot(dx, dy); }
    }
    if (d > 0) {
      const v = last ? Math.min(a.pace, 16 + d * 5) : a.pace; tx = dx / d * v; ty = dy / d * v;
      if ((sim.tick + a.id) % 5 === 0) sidestep(sim, a, dx / d, dy / d);
      if (a.veer) { const k = a.veer * 0.75, q = tx; tx = tx * 0.8 - ty * k; ty = ty * 0.8 + q * k; }
      const i = world.doorAt(a.x, a.y);
      if (i >= 0) { // a door in the way: hand out, wait half a beat, through
        const m = world.door[i], side = (a.x - m.x) * m.nx + (a.y - m.y) * m.ny, along = Math.abs((a.x - m.x) * m.dx + (a.y - m.y) * m.dy) / m.l;
        if (along < m.l / 2 + 8 && Math.abs(side) < 38 && (tx * m.nx + ty * m.ny) * side < 0) {
          const D = sim.doors[i];
          if (a.kind !== 'hound' || D.want) { if (!pushDoor(sim, i, a.id, v)) { a.walking = false; a.noWay = true; } }
          if (sim.shut[i] && Math.abs(side) < 20) { tx *= 0.1; ty *= 0.1; }
        }
      }
      if (fast) { dir = atan2(ty, tx); const off = Math.abs(wrap(dir - a.facing)); if (off > 1) { const q = Math.max(0.3, 1.45 - off * 0.45); tx *= q; ty *= q; } } // nobody runs backwards: round first, then off
    }
  }
  if (a.mire < 1) { tx *= a.mire; ty *= a.mire; } // smoke in the eyes, glue on the boots
  if (a.giveX || a.giveY) { if (k < 1) { tx += a.giveX; ty += a.giveY; } a.giveX = a.giveY = 0; } // a blow under way makes room for nobody
  let ax = (tx - a.vx) * k, ay = (ty - a.vy) * k; const pull = ax * ax + ay * ay; if (pull > most * most) { const q = most / Math.sqrt(pull); ax *= q; ay *= q; } a.vx += ax; a.vy += ay;
  if (a.frozen > 0) a.frozen--;
  const s2 = a.vx * a.vx + a.vy * a.vy;
  // How much ground was really covered since the last step, shoves by others included?
  const ground = hypot(a.x - a.wasX, a.y - a.wasY) * 60, v0 = Math.sqrt(s2), jam = v0 > 12 && ground < v0 * 0.3; a.wasX = a.x; a.wasY = a.y;
  if (jam) a.held++; else if (v0 <= 12 || ground > v0 * 0.6) a.held = 0;
  if (s2 > 4) {
    const ox = a.x, oy = a.y; a.x += a.vx / 60; a.y += a.vy / 60;
    const wx = a.x, wy = a.y; world.resolve(wx, wy, a.size, sim.shut, sim.pane); a.x = world.px; a.y = world.py;
    const nx = a.x - wx, ny = a.y - wy, n2 = nx * nx + ny * ny; if (n2 > 1e-4) { const into = (a.vx * nx + a.vy * ny) / n2; if (into < 0) { a.vx -= nx * into; a.vy -= ny * into; } } // a wall takes the speed that went into it, and leaves the rest
    if (a.walking) { // not getting anywhere: think again, then give up on it
      if (hypot(a.x - ox, a.y - oy) < 0.25 * v0 / 60 || (jam && (a.mode === 'leave' || a.mode === 'routine'))) a.stuck++; else if (a.stuck > 0) a.stuck--;
      if (a.stuck > 34) { a.stuck = 0; if (++a.tries > 3) { a.walking = false; a.noWay = true; } else { const h = sim.rand() * 6.283; a.x += cos(h) * 1.5; a.y += sin(h) * 1.5; a.known = false; plot(sim, a); } }
    }
    if (a.held < 9) a.stride += v0 / 60;
    if (a.stride > (fast ? 34 : 27) && a.kind !== 'drone') { a.stride = 0; sim.emit('step', a.x, a.y, a.id, a.kind === 'hound' ? 0.08 : fast ? 0.34 : 0.16); }
  } else if (!a.walking) { a.vx = 0; a.vy = 0; }
  if (a.faceT > sim.tick) swivel(a, a.face, a.quick);
  else if (a.walking && fast && dir !== 0) swivel(a, dir, 0.23);
  else if (a.walking && s2 > 60) swivel(a, atan2(a.vy, a.vx), fast ? 0.2 : turn); else if (a.spin) a.spin = 0;
}
export function face(sim, a, angle, ticks = 12, quick = 0.14) { a.face = angle; a.faceT = sim.tick + ticks; a.quick = quick; }
export const faceTo = (sim, a, x, y, ticks, quick) => face(sim, a, atan2(y - a.y, x - a.x), ticks, quick);

// Someone ahead: pass on the open side, on the right when it is even.
function sidestep(sim, a, ux, uy) {
  let near = 46, veer = 0; if (a.kind !== 'drone' && a.mode !== 'pursue') for (const b of sim.actors) {
    if (b === a || b.gone || b.kind === 'drone' || (a.mode === 'chat' && a.with === b.id)) continue; const dx = b.x - a.x, dy = b.y - a.y, on = dx * ux + dy * uy; if (on < 2 || on > near) continue;
    const off = dy * ux - dx * uy; if (off > 24 || off < -24) continue; near = on; veer = off > 5 ? -1 : 1; if (off < -5) veer = 1;
    if (!sim.world.clear(a.x, a.y, a.x - uy * veer * 26 + ux * 12, a.y + ux * veer * 26 + uy * 12, sim.shut)) veer = -veer;
  }
  a.veer = veer;
}

// Nobody walks through anybody. People on their rounds give way; people on the
// hunt keep an arm's length by running a little to the side, and one who has lost
// their feet takes whoever is in the way with them.
const HUNTING = { pursue: 1, strike: 1, chase: 1, reel: 1, respond: 1, sidestep: 1, arm: 1, haul: 1 };
export function mingle(sim) {
  const n = sim.actors.length;
  for (let i = 0; i < n; i++) { const a = sim.actors[i]; if (a.gone || a.down) continue; const ha = HUNTING[a.mode] === 1;
    for (let j = i + 1; j < n; j++) { const b = sim.actors[j]; if (b.gone || b.down) continue; const hot = ha && HUNTING[b.mode] === 1;
      const R = hot ? 36 : a.mode === 'chat' && a.with === b.id ? 33 : 22, dx = b.x - a.x, dy = b.y - a.y; if (dx > R || dx < -R || dy > R || dy < -R) continue; const d2 = dx * dx + dy * dy; if (d2 > R * R || d2 === 0) continue;
      const d = Math.sqrt(d2), ux = dx / d, uy = dy / d;
      if (a.kind === 'drone' || b.kind === 'drone') { if (d < 22) { const q = (22 - d) * 0.09; nudge(sim, a, -ux * q, -uy * q); nudge(sim, b, ux * q, uy * q); } continue; } // one of them flies
      if (d < 22 && (a.skid > sim.tick || b.skid > sim.tick)) sim.collide(a, b, ux, uy);
      if (hot) { const g = (R - d) * 3.4; a.giveX -= (ux + uy * 0.4) * g; a.giveY -= (uy - ux * 0.4) * g; b.giveX += (ux + uy * 0.4) * g; b.giveY += (uy - ux * 0.4) * g; if (d < 18) { const q = Math.min(1.2, (18 - d) * 0.16); nudge(sim, a, -ux * q, -uy * q); nudge(sim, b, ux * q, uy * q); } continue; }
      const q = Math.min(1.2, (R - d) * 0.09), ai = a.walking ? 1 : 0.25, bi = b.walking ? 1 : 0.25;
      // Both give way to their right, so two people in a doorway do not dance.
      nudge(sim, a, (-ux - uy * 0.6) * q * ai, (-uy + ux * 0.6) * q * ai); nudge(sim, b, (ux + uy * 0.6) * q * bi, (uy - ux * 0.6) * q * bi);
    } }
}
function nudge(sim, a, dx, dy) { sim.world.resolve(a.x + dx, a.y + dy, a.size, sim.shut, sim.pane); a.x = sim.world.px; a.y = sim.world.py; }
