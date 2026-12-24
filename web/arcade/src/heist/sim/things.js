// Things that lie about, ring, go missing, or are carried off.
import { NOISE } from './tuning.js';
import { faceTo } from './body.js';
import { blockDoor, secs, setLamp } from './building.js';
import { comeTo, enter, hold } from './mind.js';
import { release } from './people.js';
import { zap } from './runner.js';
import { WEAPON, burst, makeArms, stepArms } from './arms.js';
import { Exact } from '../level/exact.js';

const { atan2, cos, hypot, sin } = Exact;

export function makeThings(sim) {
  const { level, world } = sim; sim.things = []; sim.nextThing = 0; sim.evidence = []; sim.nextEvidence = 0; sim.scent = []; sim.scentAt = 0; sim.shots = []; sim.nextShot = 0; makeArms(sim);
  sim.hides = level.props.filter((p) => p.hide).map((p, id) => {
    // Where you stand to open it.
    const c = cos(p.angle), s = sin(p.angle); let best = null, bd = Infinity;
    for (const [u, v] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) { const k = u ? p.w / 2 + 14 : p.h / 2 + 14, x = p.x + (u * c - v * s) * k, y = p.y + (u * s + v * c) * k, n = world.nearOpen(world.open, x, y, 2); if (n < 0) continue; const nx = (n % world.nw + 0.5) * 8, ny = (((n / world.nw) | 0) + 0.5) * 8, d = hypot(nx - x, ny - y) + (u ? 3 : 0); if (d < bd) { bd = d; best = { x: nx, y: ny }; } }
    if (!best) { const n = world.nearOpen(world.open, p.x, p.y, 6); best = n < 0 ? { x: p.x, y: p.y } : { x: (n % world.nw + 0.5) * 8, y: (((n / world.nw) | 0) + 0.5) * 8 }; } return { id, prop: p.id, kind: p.kind, x: p.x, y: p.y, angle: p.angle, w: p.w, h: p.h, sx: best.x, sy: best.y, face: atan2(p.y - best.y, p.x - best.x), actor: -1, blown: 0, blownFor: 1 };
  });
  sim.consoles = level.spots.filter((s) => s.kind === 'console').map((s) => ({ id: s.id, x: s.x, y: s.y, until: -1 }));
  // Ducts come in pairs. Take whatever the building offers and pair the nearest.
  const ducts = [...level.props, ...level.spots].filter((p) => p.kind === 'vent').map((p, id) => { const c = world.nearOpen(world.open, p.x, p.y, 6); return { id, x: p.x, y: p.y, to: -1, outX: c < 0 ? p.x : (c % world.nw + 0.5) * 8, outY: c < 0 ? p.y : (((c / world.nw) | 0) + 0.5) * 8, link: p.link ?? null }; });
  for (const v of ducts) if (v.to < 0) { const free = ducts.filter((q) => q !== v && q.to < 0), m = (v.link !== null && free.find((q) => q.link === v.link)) || free.sort((p, q) => hypot(p.x - v.x, p.y - v.y) - hypot(q.x - v.x, q.y - v.y) || p.id - q.id)[0]; if (m) { v.to = m.id; m.to = v.id; } }
  sim.vents = ducts.filter((v) => v.to >= 0);
  if (sim.vents.length !== ducts.length) { const map = new Map(sim.vents.map((v, i) => [v.id, i])); for (const v of sim.vents) { v.to = map.get(v.to); } sim.vents.forEach((v, i) => { v.id = i; }); }
}
export function addEvidence(sim, kind, ref, x, y, w, by = -1) {
  if (sim.evidence.some((e) => e.kind === kind && e.ref === ref)) return; if (sim.evidence.length > 23) { const i = sim.evidence.findIndex((e) => e.kind !== 'body'); if (i >= 0) sim.evidence.splice(i, 1); }
  sim.evidence.push({ id: sim.nextEvidence++, kind, ref, x, y, w, by, known: 0, t: sim.tick });
}
export function clearEvidence(sim, kind, ref) { const i = sim.evidence.findIndex((e) => e.kind === kind && e.ref === ref); if (i >= 0) sim.evidence.splice(i, 1); }
export function moveEvidence(sim, kind, ref, x, y) { const e = sim.evidence.find((q) => q.kind === kind && q.ref === ref); if (e) { e.x = x; e.y = y; } }

// Darts fly straight and stop at walls. A dash goes clean through one.
function stepShots(sim) {
  const p = sim.player; for (let i = sim.shots.length - 1; i >= 0; i--) {
    const s = sim.shots[i]; let gone = ++s.t > 42; for (let k = 0; k < 2 && !gone; k++) {
      const x = s.x + s.vx / 120, y = s.y + s.vy / 120; if (!sim.world.clear(s.x, s.y, x, y, sim.shut)) { gone = true; sim.emit('clink', s.x, s.y, -1, 0.15); break; } s.x = x; s.y = y;
      if (s.past || p.hidden) continue; const d = hypot(p.x - x, p.y - y);
      if (d < 13) { if (p.ghost > 0) { s.past = true; sim.stats.dodges++; sim.slip(s); } else if (zap(sim, s.by)) { s.past = gone = true; } else s.past = true; } // through you once is through you for good
      else if (d < s.low) s.low = d; else if (s.low < 26 && d > s.low + 3) { s.past = true; sim.stats.dodges++; sim.nearMiss(s, 'dodge'); } // it is only a miss once it has gone by
    } if (gone) { if (!s.past && s.low < 26 && !p.hidden) sim.nearMiss(s, 'dodge'); sim.shots.splice(i, 1); }
  }
}
export function stepThings(sim) {
  if (sim.shots.length) stepShots(sim); stepArms(sim); const p = sim.player;
  for (let i = sim.things.length - 1; i >= 0; i--) {
    const t = sim.things[i];
    if (t.state === 'air') {
      t.t++; const u = t.t / t.n; t.x = t.x0 + (t.x1 - t.x0) * u; t.y = t.y0 + (t.y1 - t.y0) * u; t.z = 4 * u * (1 - u) * (14 + t.n * 0.5); if (t.t < t.n) continue;
      t.z = 0; sim.world.resolve(t.x, t.y, 4, sim.shut, sim.pane); t.x = sim.world.px; t.y = sim.world.py;
      if (t.kind === 'smoke' || t.kind === 'glue') { sim.things.splice(i, 1); burst(sim, t); }
      else if (WEAPON[t.kind]) { t.state = 'down'; sim.emit('clink', t.x, t.y, t.id, 0.3); }
      else if (t.kind === 'coin') { t.state = 'down'; t.until = sim.tick + 40; sim.emit('clink', t.x, t.y, t.id, 0.65); sim.noise(t.x, t.y, NOISE.coin, 'clink'); addEvidence(sim, 'coin', t.id, t.x, t.y, 0.15); }
      else { t.state = 'wait'; t.next = sim.tick + secs(3.5); sim.emit('clink', t.x, t.y, t.id, 0.12); }
    } else if (t.kind === 'ringer') {
      if (t.state === 'wait' && sim.tick >= t.next) { t.state = 'ring'; t.until = sim.tick + secs(8); }
      if (t.state === 'ring') { if (sim.tick >= t.next) { t.next = sim.tick + 66; sim.emit('distract', t.x, t.y, t.id, 0.8); sim.noise(t.x, t.y, NOISE.ringer, 'ring'); addEvidence(sim, 'ring', t.id, t.x, t.y, 0.4); } if (sim.tick > t.until) t.state = 'spent'; }
    } else if (t.kind === 'coin' && sim.tick > t.until && p.hide < 0 && hypot(t.x - p.x, t.y - p.y) < 15) { p.tools.coin++; sim.emit('clink', t.x, t.y, t.id, 0.05); removeThing(sim, t.id); }
  }
  if (sim.tick % 20 === 0 && p.hide < 0) { const s = sim.scent, last = s.length ? s[(sim.scentAt + s.length - 1) % s.length] : null; if (!last || hypot(last.x - p.x, last.y - p.y) > 16) { const c = { x: p.x, y: p.y, t: sim.tick }; if (s.length < 60) s.push(c); else { s[sim.scentAt] = c; sim.scentAt = (sim.scentAt + 1) % 60; } } }
}
export function removeThing(sim, id) { const i = sim.things.findIndex((t) => t.id === id); if (i < 0) return; const t = sim.things[i]; clearEvidence(sim, t.kind === 'coin' ? 'coin' : 'ring', id); sim.things.splice(i, 1); }
export function scentNear(sim, x, y, after) {
  const t0 = after >= 0 && sim.scent[after] ? sim.scent[after].t : -1; let best = -1, bt = after >= 0 ? Infinity : -1;
  for (let i = 0; i < sim.scent.length; i++) { const s = sim.scent[i]; if (s.t <= t0 || sim.tick - s.t > 1500) continue; const d = hypot(s.x - x, s.y - y); if (d > (after >= 0 ? 110 : 80)) continue; if (after >= 0 ? s.t < bt : s.t > bt) { bt = s.t; best = i; } }
  return best;
}

// ------------------------------------------------------------ taking things
export function take(sim, id) {
  const o = sim.objectives[id]; if (o.taken) return; o.taken = true; o.progress = 1; const p = sim.player, G = sim.goal;
  if (o.kind === 'key') { G.keys++; p.keys = G.keys; sim.emit('key', o.x, o.y, id, 0.3); sim.tally('keys', 150); addEvidence(sim, 'gone', id, o.x, o.y, 0.4); }
  else if (o.kind === 'loot') { p.loot++; sim.emit('loot', o.x, o.y, id, 0.2); sim.tally('loot', 250); addEvidence(sim, 'gone', id, o.x, o.y, 0.3); }
  else {
    G.vault = true; G.exit = true; sim.emit('hack_done', o.x, o.y, id, 0.4); sim.emit('vault_open', o.x, o.y, id, 0.6); sim.tally('vault', 1000); addEvidence(sim, 'vault', id, o.x, o.y, 1);
    // The way out by the vault shuts itself. The rest of the building is between you and the others.
    const w = sim.world, all = Uint8Array.from(sim.nav); for (const c of w.doorCells) for (const k of c) all[k] = 1;
    const f = w.field(all, o.x, o.y), far = sim.exits.map((e) => { const c = w.nearOpen(all, e.x, e.y, 8); return c < 0 || f[c] === 65535 ? 0 : f[c]; }), least = Math.min(sim.T.wayOut, Math.max(...far));
    for (const e of sim.exits) { e.open = far[e.id] >= least; if (e.open) sim.emit('exit_open', e.x, e.y, e.id, 0.5); }
    sim.lockdown(sim.alarm.phase >= 2 || sim.vault.called || sim.stats.spotted + sim.stats.screams > 0 ? Math.min(2.5, sim.T.grace) : sim.T.grace);
  }
}

// Light fingers. A guard without a radio cannot call for help, and does not answer when somebody checks.
export function lift(sim, id) {
  const a = sim.actors[id], what = a.pocket, p = sim.player; if (!what) return; a.pocket = null; sim.stats.lifts++; sim.tally('fingers', 40);
  a.robX = a.x; a.robY = a.y; a.missAt = sim.tick + secs(sim.range(20, 45)); if (what === 'radio') a.mute = true; else p.tools[what]++;
  sim.emit('loot', a.x, a.y, a.id, 0.12, what === 'radio' ? 'Their radio. No calling for help now.' : what === 'coin' ? 'A coin from their pocket.' : 'Their phone. It rings where you throw it.');
}

// ----------------------------------------------------------------- people
export function knockOut(sim, id) {
  const a = sim.actors[id]; const mate = a.mode === 'chat' ? sim.actors[a.with] : null; enter(sim, a, 'down', 'out cold'); release(sim, a); a.act = null;
  a.down = true; a.awareness = 0; a.sees = false; a.vx = a.vy = 0; a.hard = 'down'; a.hardT = sim.tick + 1e9; a.upAt = sim.tick + secs(sim.T.downFor * (0.85 + 0.3 * sim.rand())); a.say = null;
  sim.stats.takedowns++; sim.emit('takedown', a.x, a.y, id, 0.4); addEvidence(sim, 'body', id, a.x, a.y, 1, id);
  if (mate && !mate.down) { mate.awareness = Math.max(mate.awareness, 0.7); faceTo(sim, mate, sim.player.x, sim.player.y, 60, 0.3); }
}
// A hiding place somebody has just looked into stands open, and is no use to anyone for a while.
export function spoil(sim, id, n) { const h = sim.hides[id], t = secs(n); if (!h || h.blown > sim.tick + t) return; h.blown = sim.tick + t; h.blownFor = t; }
const wiser = (a) => { a.wise = Math.min(2, a.wise + 1); }; // once bitten: this one looks in lockers from now on
export function stash(sim, a, hide) { if (!a) return; a.hide = hide; a.x = sim.hides[hide].x; a.y = sim.hides[hide].y; sim.hides[hide].actor = a.id; clearEvidence(sim, 'body', a.id); a.upAt += secs(12); sim.emit('hide', a.x, a.y, hide, 0.2); }
export function wakeUp(sim, a) { if (a.hide >= 0) { const h = sim.hides[a.hide]; h.actor = -1; a.x = h.sx; a.y = h.sy; a.hide = -1; } a.hardT = 0; comeTo(sim, a, null); }
export function found(sim, a) { a.seenT = sim.tick; a.awareness = 1; wiser(a); spoil(sim, sim.player.hide, sim.T.blown); sim.hurtBy(a); enter(sim, a, 'strike', 'found you'); a.step = 3; a.until = sim.tick + secs(0.9); hold(sim, a, 'point', 40); sim.say(a, 'spot', null, true); sim.stats.spotted++; sim.seenAt = sim.tick; sim.emit('spot', a.x, a.y, a.id, 0.8); }
export function shoved(sim, id) { // out of the locker, straight through whoever opened it
  spoil(sim, id, sim.T.blown); const p = sim.player; for (const a of sim.actors) if (a.mode === 'search' && a.step === 3 && hypot(a.x - p.x, a.y - p.y) < 60) { wiser(a); a.awareness = 1; a.seenT = sim.tick; a.fx = p.x; a.fy = p.y; const n = secs(sim.T.recover * (a.wise > 1 ? 0.7 : 1.2)); enter(sim, a, 'strike', a.wise > 1 ? 'not again!' : 'whoa!'); a.step = 3; a.until = sim.tick + n; hold(sim, a, 'stunned', n); sim.emit('bump', a.x, a.y, a.id, 0.6); sim.say(a, 'strike_miss', null, true); sim.stats.bursts++; sim.seenAt = sim.tick; sim.nearMiss(a, 'burst'); return; }
}
export function sawHide(sim, id) { const h = sim.hides[id]; for (const a of sim.actors) if (!a.down && !a.gone && a.awareness > 0.6 && sim.tick - a.seenT < 26 && hypot(a.x - h.x, a.y - h.y) < 260) a.hideId = id; }
export function hideNear(sim, x, y, far) { let best = null, bd = far; for (const h of sim.hides) { if (h.actor >= 0 || h.blown > sim.tick) continue; const d = hypot(h.sx - x, h.sy - y); if (d < bd && sim.world.clear(x, y, h.sx, h.sy, sim.shut)) { bd = d; best = h; } } return best; }

// Everything electric nearby goes quiet for a while.
export function pulse(sim, x, y) {
  const R = 200, off = sim.tick + secs(9); sim.emit('pulse', x, y, -1, 0.5); sim.jam = { x, y, r: 250, until: off };
  for (const l of sim.lights) if (l.on && hypot(l.x - x, l.y - y) < R + 40) { setLamp(sim, l, false); l.until = off; }
  for (const c of sim.cameras) if (hypot(c.x - x, c.y - y) < R + 40) c.off = Math.max(c.off, off);
  for (const d of sim.doors) if (d.locked && d.lock === 'alarm' && hypot(d.x - x, d.y - y) < R) { d.locked = false; d.broken = true; blockDoor(sim, d.id, false); }
  for (const a of sim.actors) { if (a.gone || a.down || hypot(a.x - x, a.y - y) > R) continue; if (a.kind === 'drone') { a.down = true; a.upAt = off; a.awareness = 0; a.walking = false; a.vx = a.vy = 0; } else { a.awareness *= 0.6; a.callAt = 0; if ((a.mode === 'pursue' || a.mode === 'strike' || a.mode === 'chase' || a.mode === 'challenge') && hypot(a.x - x, a.y - y) < 125) { enter(sim, a, 'strike', 'my eyes!'); a.step = 3; a.until = sim.tick + secs(1.7); hold(sim, a, 'stunned', secs(1.7)); sim.say(a, 'strike_miss', null, true); } if (a.mode === 'routine' || a.mode === 'chat') { a.nerves = Math.min(1, a.nerves + 0.2); sim.startle(a, x, y); } } }
}
