// The building itself: doors that swing, lamps that go out, sounds that carry,
// cameras, the alarm, and the list of things that are not as they should be.
import { HZ } from '../contract.js';
import { LIGHT, NAV } from './world.js';
import { NOISE } from './tuning.js';
import { Exact } from '../level/exact.js';

const { atan2, hypot } = Exact;

const TAU = Math.PI * 2;
export const wrap = (a) => { a = (a + Math.PI) % TAU; return a < 0 ? a + Math.PI : a - Math.PI; };
export const turnTo = (from, to, k) => { const d = wrap(to - from); return wrap(from + (d > k ? k : d < -k ? -k : d)); };
export const secs = (s) => Math.round(s * HZ);

// ------------------------------------------------------------------- doors
// A door opens for whoever walks into it. People shut swing doors behind them;
// a runner in a hurry does not, and an open door is something to notice.
export function makeDoors(sim) {
  const { level } = sim;
  sim.shut = new Uint8Array(level.doors.length).fill(1);
  sim.pane = new Uint8Array(level.glass.length).fill(1);
  sim.doors = level.doors.map((d, i) => { const m = sim.world.door[i]; return { ...d, x: m.x, y: m.y, open: 0, want: 0, locked: d.lock === 'key', until: 0, by: -1, gentle: false, left: false, broken: false }; });
  for (const d of sim.doors) if (d.locked) blockDoor(sim, d.id, true);
}
export function blockDoor(sim, i, block) {
  // Everyone on the payroll has a card for the ordinary doors. Only the vault stops them.
  if (sim.level.doors[i].lock !== 'key') return;
  const cells = sim.world.doorCells[i], bit = 1 << (i & 15); for (let k = 0; k < cells.length; k++) sim.nav[cells[k]] = block ? 0 : 1;
  sim.navKey = block ? sim.navKey | bit : sim.navKey & ~bit; if (!block) sim.openRooms();
}
// Someone is at a door and moving toward it. who = actor id, or -1 for the runner.
export function pushDoor(sim, i, who, speed) {
  const d = sim.doors[i]; d.until = sim.tick + 40;
  if (d.want === 1) { d.by = who; return true; }
  if (d.locked && (who < 0 || d.lock === 'key')) return false;
  d.want = 1; d.by = who; const mine = who < 0;
  d.gentle = mine && speed < 75; d.left = false;
  const slam = mine && speed > 170;
  sim.emit('door_open', d.x, d.y, i, slam ? 1 : d.gentle ? 0.08 : 0.35);
  if (slam) d.open = 0.6;
  if (mine) sim.noise(d.x, d.y, slam ? NOISE.doorSlam : d.gentle ? NOISE.doorSneak : NOISE.door, 'door');
  return true;
}
export function shutDoor(sim, i, who) {
  const d = sim.doors[i]; if (d.want === 0) return;
  d.want = 0; d.left = false; sim.clearEvidence('door', i);
  sim.emit('door_close', d.x, d.y, i, who < 0 ? 0.12 : 0.25);
}
export function stepDoors(sim) {
  for (let i = 0; i < sim.doors.length; i++) {
    const d = sim.doors[i], m = sim.world.door[i];
    if (d.want === 1 && sim.tick > d.until && !d.left) {
      let clear = true; const p = sim.player;
      if (near(m, p.x, p.y)) clear = false;
      for (let k = 0; clear && k < sim.actors.length; k++) if (near(m, sim.actors[k].x, sim.actors[k].y)) clear = false;
      if (clear) {
        if (d.kind === 'swing' && d.by < 0 && !d.gentle) { d.left = true; sim.addEvidence('door', i, d.x, d.y, 0.35); } // left hanging
        else shutDoor(sim, i, d.by);
      } else d.until = sim.tick + 12;
    }
    if (d.open !== d.want) { const v = d.kind === 'vault' ? 0.02 : 0.11; d.open = d.want ? Math.min(1, d.open + v) : Math.max(0, d.open - v); }
    sim.shut[i] = d.open < 0.35 ? 1 : 0;
  }
}
function near(m, x, y) {
  const px = x - m.ax, py = y - m.ay, t = (px * m.dx + py * m.dy) / (m.l * m.l);
  if (t < -0.35 || t > 1.35) return false;
  const u = px - m.dx * t, v = py - m.dy * t; return u * u + v * v < 400;
}

// ------------------------------------------------------------------- light
export function makeLights(sim) {
  const { level, world } = sim;
  sim.lights = level.lights.map((l) => ({ ...l, on: true, until: 0, room: world.roomOfLamp[l.id] ?? -1 }));
  sim.roomLit = new Uint8Array(level.rooms.length).fill(1);
  sim.glow = new Float32Array(world.lw * world.lh);
  for (const l of world.lamp) for (let k = 0; k < l.cells.length; k++) sim.glow[l.cells[k]] += l.glow[k];
  // One switch by a door of every lit room, unless the building says where.
  sim.switches = [];
  level.rooms.forEach((r, i) => {
    if (!sim.lights.some((l) => l.room === i)) return;
    const lamp = level.lights.find((l) => sim.lights[l.id].room === i && l.switch !== null && l.switch !== undefined), given = (lamp && level.props.find((p) => p.id === lamp.switch)) || level.spots.find((s) => s.kind === 'switch' && s.room === i);
    const at = given ? { x: given.x, y: given.y } : switchPlace(sim, i);
    if (at) sim.switches.push({ id: sim.switches.length, room: i, x: at.x, y: at.y, on: true });
  });
}
function switchPlace(sim, room) {
  const { world, level } = sim, d = level.doors.find((q) => q.rooms.includes(room)), h = world.heart[room]; if (!h) return null;
  const from = d ? world.door[d.id] : h; let best = -1, bd = Infinity;
  for (let c = 0; c < world.open.length; c++) if (world.roomGrid[c] === room && world.open[c] && world.hug[c] === 14) {
    const x = (c % world.nw + 0.5) * NAV, y = (((c / world.nw) | 0) + 0.5) * NAV, q = Math.abs(hypot(x - from.x, y - from.y) - 40); if (q < bd) { bd = q; best = c; }
  }
  return best < 0 ? null : { x: (best % world.nw + 0.5) * NAV, y: (((best / world.nw) | 0) + 0.5) * NAV };
}
export function setLamp(sim, l, on) {
  if (l.on === on) return; l.on = on; const lamp = sim.world.lamp[l.id], s = on ? 1 : -1;
  for (let k = 0; k < lamp.cells.length; k++) sim.glow[lamp.cells[k]] += s * lamp.glow[k];
}
export function setRoomLight(sim, room, on, x, y, mine) {
  for (const l of sim.lights) if (l.room === room) { setLamp(sim, l, on); l.until = 0; }
  sim.roomLit[room] = on ? 1 : 0; for (const s of sim.switches) if (s.room === room) s.on = on;
  sim.emit(on ? 'light_on' : 'light_off', x, y, room, 0.2);
  if (on) sim.clearEvidence('light', room); else if (mine) { const h = sim.world.heart[room] || { x, y }; sim.addEvidence('light', room, h.x, h.y, 0.4); }
}
// e to the power of -x, for x from 0 to about 10.
export function fade(x) { const y = -x / 64; let v = 1 + y * (1 + y / 2 * (1 + y / 3 * (1 + y / 4 * (1 + y / 5 * (1 + y / 6 * (1 + y / 7)))))); for (let i = 0; i < 6; i++) v *= v; return v; }
// Smoke between two points? An arm's length you can still see through it. The dog
// goes by nose, and the drone by heat.
export function veiled(sim, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy; if (l2 < 34 * 34) return false; const l = Math.sqrt(l2);
  for (const c of sim.clouds) { const on = ((c.x - ax) * dx + (c.y - ay) * dy) / l, off = ((c.x - ax) * dy - (c.y - ay) * dx) / l, h2 = c.r * c.r - off * off; if (h2 <= 0) continue; const h = Math.sqrt(h2); if (Math.min(l, on + h) - Math.max(0, on - h) > 26) return true; }
  return false;
}
export function lightAt(sim, x, y) {
  const w = sim.world, cx = (x / LIGHT) | 0, cy = (y / LIGHT) | 0; if (cx < 0 || cy < 0 || cx >= w.lw || cy >= w.lh) return 0;
  const c = cy * w.lw + cx, r = w.lightRoom[c];
  const base = r < 0 ? 0.24 : sim.roomLit[r] ? 0.12 + 0.3 * (sim.level.rooms[r].light ?? 0.6) : 0.05, g = sim.glow[c];
  return g > 0.001 ? 1 - (1 - base) * fade(0.8 * g) : base; // pools with soft edges, never a flat white floor
}
// It is the middle of the night: rooms with somebody working in them are lit,
// halls keep every other lamp on, and most of the rest is dark.
export function nightLights(sim) {
  const used = new Set(sim.actors.filter((a) => a.kind !== 'hound').map((a) => a.room)), { level } = sim;
  level.rooms.forEach((r, i) => {
    const lamps = sim.lights.filter((l) => l.room === i); if (!lamps.length) return; const hall = r.access === 'hall' || r.kind === 'hall', value = level.objectives.some((o) => o.kind !== 'loot' && o.room === i);
    if (hall || used.has(i)) { const skip = sim.int(2), dim = hall ? 0.75 : 0.3; lamps.forEach((l, k) => { if (lamps.length > 1 && (k + skip) % 2 && sim.rand() < dim) { setLamp(sim, l, false); l.spare = true; } }); return; }
    if (sim.rand() < (value ? 0.35 : 0.68)) { for (const l of lamps) setLamp(sim, l, false); sim.roomLit[i] = 0; for (const s of sim.switches) if (s.room === i) s.on = false; }
  });
}
export function stepLights(sim) {
  if (sim.tick % 15) return;
  for (const l of sim.lights) if (!l.on && l.until && sim.tick >= l.until) { l.until = 0; if (l.room < 0 || sim.roomLit[l.room]) { setLamp(sim, l, true); sim.emit('light_on', l.x, l.y, l.id, 0.1); } }
}

// ----------------------------------------------------------------- cameras
export function makeCameras(sim, share) {
  const all = sim.level.cameras, want = Math.min(all.length, Math.floor(sim.T.cameras * sim.scale * share + sim.rand() * (share > 0 ? 1 : 0)));
  const pick = all.map((c) => ({ c, k: sim.rand() + (sim.valueNear(c.x, c.y) ? 0.35 : 0) })).sort((a, b) => b.k - a.k || a.c.id - b.c.id).slice(0, want).map((q) => q.c).sort((a, b) => a.id - b.id);
  sim.cameras = pick.map((c, i) => ({ ...c, id: i, mount: c.id, look: c.facing, cone: 0.42, t: sim.rand() * 20, hold: 0, awareness: 0, sees: false, lock: false, off: 0, call: 0, sayAt: 0, hide: -1 }));
}
export function stepCameras(sim) {
  const p = sim.player, T = sim.T;
  for (let i = 0; i < sim.cameras.length; i++) {
    const c = sim.cameras[i];
    if (c.off > sim.tick) { c.sees = false; c.lock = false; c.awareness = 0; c.call = 0; continue; }
    const speed = sim.alarm.phase >= 2 ? 1.5 : 1;
    if (c.sees) c.look = turnTo(c.look, atan2(p.y - c.y, p.x - c.x), 0.012 + 0.004 * T.d);
    else if (c.hold > 0) c.hold--;
    else { c.t += speed / HZ; const u = (c.t / 5.5) % 2, tri = u < 1 ? u : 2 - u, e = tri * tri * (3 - 2 * tri); c.look = turnTo(c.look, c.facing + c.sweep * (2 * Math.min(1, Math.max(0, e * 1.25 - 0.125)) - 1), 0.02); }
    if ((sim.tick + i) % 4) continue;
    let sees = false;
    if (!p.hidden) {
      const dx = p.x - c.x, dy = p.y - c.y, d = hypot(dx, dy);
      if (d < c.range && Math.abs(wrap(atan2(dy, dx) - c.look)) < c.cone && sim.world.clear(c.x, c.y, p.x, p.y, sim.shut) && !(sim.clouds.length && veiled(sim, c.x, c.y, p.x, p.y))) sees = true;
    }
    if (sees && !c.sees && c.awareness < 0.05) sim.emit('camera_notice', c.x, c.y, i, 0.4);
    c.sees = sees;
    const sure = 4 / HZ / T.camera * (0.35 + 0.65 * p.light) * (p.sneaking ? 0.8 : 1);
    c.awareness = sees ? Math.min(1, c.awareness + sure) : Math.max(0, c.awareness - 4 / HZ * 0.6);
    if (!sees && c.awareness > 0) c.hold = 20;
    if (c.awareness >= 1 && !c.lock) { c.lock = true; c.call = sim.tick + secs(T.cameraCall); sim.emit('camera_lock', c.x, c.y, i, 0.8); sim.stats.cameraLocks++; }
    if (c.awareness < 0.4) c.lock = false;
    if (sees && c.lock) { c.seenX = p.x; c.seenY = p.y; c.hide = p.hide; }
    if (c.call && sim.tick >= c.call) { c.call = 0; sim.report({ kind: 'camera', x: c.seenX, y: c.seenY, vx: 0, vy: 0, sure: 0.85, by: -1, hide: c.hide }); }
  }
}

// ------------------------------------------------------------------- alarm
export function makeAlarm(sim) { sim.alarm = { phase: 0, t: 0, quiet: 0, lockdownAt: 0, backupAt: 0, waves: 0, peak: 0 }; }
export function raiseAlarm(sim, phase, x, y) {
  const a = sim.alarm; a.quiet = 0; if (phase <= a.phase) return;
  a.phase = phase; a.t = 0; a.peak = Math.max(a.peak, phase);
  sim.emit('alarm_up', x, y, phase, phase / 3);
  if (phase >= 2) for (const d of sim.doors) if (d.lock === 'alarm' && !d.broken && !d.locked) { d.locked = true; d.want = 0; }
  if (phase === 3) { sim.emit('lockdown', x, y, 0, 1); a.backupAt = sim.tick + secs(sim.T.backup); }
}
export function stepAlarm(sim) {
  const a = sim.alarm; a.t += 1 / HZ; a.quiet += 1 / HZ; if (sim.racket > 0) sim.racket = Math.max(0, sim.racket - 0.09 / HZ);
  if (a.lockdownAt && sim.tick >= a.lockdownAt) { a.lockdownAt = 0; const v = sim.vault; raiseAlarm(sim, 3, v.x, v.y); sim.onLockdown(); }
  if (a.phase === 3) { if (a.backupAt && sim.tick >= a.backupAt) { a.waves++; a.backupAt = a.waves < 3 ? sim.tick + secs(sim.T.backup) : 0; sim.sendBackup(); } return; }
  if (a.phase > 0 && a.quiet > (a.phase === 2 ? sim.T.calmAfter : sim.T.calmAfter * 1.3)) {
    a.phase--; a.t = 0; a.quiet = 0; sim.emit('alarm_down', sim.player.x, sim.player.y, a.phase, 0.3);
    if (a.phase < 2) for (const d of sim.doors) if (d.lock === 'alarm') d.locked = false;
    sim.onStandDown();
  }
}
