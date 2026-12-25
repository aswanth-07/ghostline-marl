// Scripted players of different skill, used to measure how hard a night is and
// to stage scenes. They see what a person at the screen sees (who is near, which
// way they look), a little late, and they play with the ordinary buttons.
import { rng } from '../contract.js';
import { wrap } from './building.js';
import { PACE } from './tuning.js';
import { SECURITY } from './senses.js';
import { POCKET } from './runner.js';
import { Exact } from '../level/exact.js';
import { ARMS } from './arms.js';

const { cos, hypot, sin } = Exact;

// look: ticks between glances at the room. react: ticks before a surprise lands.
// care: how far out of the way they go to stay unseen. patience: seconds spent
// waiting for someone to move on. poise: how well they keep a dash back for the
// moment a blow lands. dodge: chance to try to sidestep a blow. tidy: chance to
// put a sleeper out of sight rather than leave them lying.
export const SKILLS = Object.freeze({
  rusher: { look: 20, react: 16, poise: 0, care: 0, patience: 0, sneak: 0, dodge: 0.35, hide: 0, fight: 0.1, tools: 0.1, takedown: 0, tidy: 0, leave: 9, low: 0, ahead: 0, ears: 0, rush: true },
  // Straight there, at a walk, as if nobody else was in the building.
  walker: { look: 26, react: 60, poise: 0, care: 0, patience: 0, sneak: 0, dodge: 0, hide: 0, fight: 0, tools: 0, takedown: 0, tidy: 0, leave: 9, low: 0, ahead: 0, ears: 0, rush: true, calm: true },
  // Someone handed the pad: walks the straight way, runs when shouted at, hides now and then.
  person: { look: 26, react: 19, poise: 0, care: 0.5, patience: 0, sneak: 0, dodge: 0.4, hide: 0.25, fight: 0.4, tools: 0.15, takedown: 0.1, tidy: 0.35, leave: 0.85, low: 2, ahead: 6, ears: 0, runs: true },
  novice: { look: 34, react: 27, poise: 0, care: 1.2, patience: 1.2, sneak: 55, dodge: 0.25, hide: 0.35, fight: 0.2, tools: 0.12, takedown: 0, tidy: 0.2, leave: 0.9, low: 5, ahead: 9, ears: 0 },
  average: { look: 20, react: 17, poise: 0.4, care: 4, patience: 5, sneak: 100, dodge: 0.55, hide: 0.7, fight: 0.5, tools: 0.45, takedown: 0.15, tidy: 0.7, leave: 0.5, low: 6, ahead: 13, ears: 90 },
  expert: { look: 9, react: 10, poise: 0.85, care: 9, patience: 8, sneak: 130, dodge: 0.88, hide: 0.95, fight: 0.88, tools: 0.9, takedown: 0.5, tidy: 1, leave: 0.25, low: 5, ahead: 20, ears: 190 },
});
export const blend = (a, b, t) => { const o = {}; for (const k of Object.keys(b)) o[k] = typeof b[k] === 'number' ? a[k] + (b[k] - a[k]) * t : b[k]; return o; };

const PATH = 400;
export function makeBot(skill = 'average', seed = 1) {
  const S = typeof skill === 'string' ? SKILLS[skill] : skill;
  let R, open, sealed, sealAt, wide, blind, shade_, risk, g, from, mark, heapN, heapF, stamp = 0, M;
  const input = { moveX: 0, moveY: 0, sneak: false, dash: false, interact: false, tool: null, aimX: 0, aimY: 0, strike: false };

  function reset(sim) {
    R = rng((seed ^ 0x5eed ^ sim.seed) >>> 0); const n = sim.world.open.length;
    sealAt = -1; sealed = null; open = sim.nav; wide = Uint8Array.from(open); for (const c of sim.world.doorCells) for (const k of c) wide[k] = 1; // the way once every door is open
    const w = sim.world; blind = new Uint8Array(n); shade_ = new Uint8Array(n); for (let c = 0; c < n; c++) blind[c] = w.floorCells[c] ? 0 : 1; // what a glance cannot pass
    for (const q of sim.level.props) if (q.tall) { const cs = cos(q.angle), sn = sin(q.angle), r = hypot(q.w, q.h) / 2; for (let y = Math.max(0, ((q.y - r) / 8) | 0); y <= Math.min(w.nh - 1, ((q.y + r) / 8) | 0); y++) for (let x = Math.max(0, ((q.x - r) / 8) | 0); x <= Math.min(w.nw - 1, ((q.x + r) / 8) | 0); x++) { const u = (x + 0.5) * 8 - q.x, v = (y + 0.5) * 8 - q.y; if (Math.abs(u * cs + v * sn) < q.w / 2 && Math.abs(v * cs - u * sn) < q.h / 2) blind[y * w.nw + x] = 1; } }
    risk = new Float32Array(n); g = new Float32Array(n); from = new Int32Array(n); mark = new Int32Array(n); heapN = new Int32Array(n * 4); heapF = new Float32Array(n * 4); stamp = 0;
    M = { settle: false, at: sim.tick, plan: [], planAt: -999, gx: 0, gy: 0, mode: 'go', waited: 0, waitCool: 0, scare: -1, flee: null, fleeAt: -999, hideWait: 0, stuck: 0, lx: 0, ly: 0, slip: 0, sx: 0, sy: 0, dodge: null, known: [], quietAt: 0, use: false, toolAt: 0, inside: 0, burstAt: 0, hit: null, handAt: 0, goal: null, goalAt: -999, avoid: new Map(), left: new Map(), load: null, haste: 0, warm: 0, warmer: 0 };
  }

  // The vault: `crack` 1 always quietly, -1 always fast, otherwise fast until it is about to shake, quietly while it settles or somebody is about.
  function softly(p, live, v) { if (S.crack) return S.crack > 0; if (S.care <= 2) return false; if (!v.called && v.shake > (S.care > 6 ? 0.85 : 0.6)) M.settle = true; if (v.shake < 0.25 || v.called) M.settle = false; if (M.settle) return true; for (const k of live) if (k.sec && hypot(k.a.x - p.x, k.a.y - p.y) < 210) return true; return false; }

  // What each person seemed to be doing at the last glance.
  function glance(sim) {
    const p = sim.player; M.known.length = 0;
    for (const a of sim.actors) {
      if (a.down || a.gone) continue; const d = hypot(a.x - p.x, a.y - p.y); if (d > 520) continue;
      M.known.push({ a, x: a.x, y: a.y, vx: a.vx, vy: a.vy, look: a.facing + a.glance, d, sec: SECURITY[a.kind], hot: a.mode === 'pursue' || a.mode === 'haul' || a.mode === 'strike' || a.mode === 'chase' || a.mode === 'challenge' || (a.sees && a.awareness > 0.8 && (a.mode === 'call' || a.mode === 'hold')), sees: a.sees, aware: a.awareness, mode: a.mode, range: a.range, fov: a.fov, still: hypot(a.vx, a.vy) < 8 });
    }
    risk.fill(0); if (!S.care) return;
    const w = sim.world; shade_.set(blind); for (let i = 0; i < sim.doors.length; i++) if (sim.shut[i]) for (const c of w.doorCells[i]) shade_[c] = 1;
    for (const k of M.known) {
      if (k.d > 430) continue; const weight = (k.sec ? 1 : 0.45) * S.care, reach = k.range * (k.sec ? 0.95 : 0.7);
      fan(w, k.x, k.y, k.look, k.fov, reach, 0.35 * weight, 1.25 * weight); fan(w, k.x, k.y, k.look, k.fov + 0.35, reach * 0.8, 0.17 * weight, 0.6 * weight); const ring = S.care > 6 ? k.still ? 42 : 62 : 78; fan(w, k.x, k.y, 0, Math.PI, ring, 0.4 * weight, (S.care > 6 && k.still ? 0.8 : 1.2) * weight); // creeping is silent, so right behind someone is a place to be, if you dare
      if (!k.still && S.care > 6) fan(w, k.x + k.vx, k.y + k.vy, k.look, k.fov, reach * 0.8, 0.3 * weight, 0.9 * weight); // and where they will be in a second
    }
    for (const c of sim.cameras) if (c.off <= sim.tick && hypot(c.x - p.x, c.y - p.y) < 460) fan(w, c.x + cos(c.facing) * 14, c.y + sin(c.facing) * 14, c.look, c.cone + 0.15, c.range, 0.7 * S.care, 0.7 * S.care);
  }
  // Paint what one pair of eyes covers: rays out to the first thing in the way.
  function fan(w, x, y, look, half, reach, far, near) {
    const W = w.nw, n = Math.max(4, Math.ceil(2 * half / 0.055)), steps = Math.ceil(reach / 8), cs = cos(2 * half / n), sn = sin(2 * half / n); let dx = cos(look - half) * 8, dy = sin(look - half) * 8;
    for (let i = 0; i <= n; i++) {
      let u = x, v = y;
      for (let j = 0; j < steps; j++) { const c = w.cellOf(u, v); if (c < 0 || (j > 1 && shade_[c])) break; const r = near + (far - near) * j / steps; if (risk[c] < r) risk[c] = r; if (risk[c + 1] < r) risk[c + 1] = r; if (c + W < risk.length && risk[c + W] < r) risk[c + W] = r; u += dx; v += dy; }
      const t = dx * cs - dy * sn; dy = dx * sn + dy * cs; dx = t; // turn the ray a little, cheaper than aiming each one afresh
    }
  }
  const riskAt = (sim, x, y) => { const c = sim.world.cellOf(x, y); return c < 0 ? 0 : risk[c] / (S.care || 1); };

  // Shortest way that goes round trouble. Fills M.plan with cells, goal last.
  function plan(sim, x, y) {
    const w = sim.world, W = w.nw, hug = w.hug, p = sim.player, s = w.nearOpen(open, p.x, p.y, 6), e = w.nearOpen(open, x, y, 8); M.plan.length = 0; M.planAt = sim.tick; M.gx = x; M.gy = y; if (s < 0 || e < 0) return false;
    stamp++; let size = 0; const ex = e % W, ey = (e / W) | 0, h = (c) => { const dx = Math.abs(c % W - ex), dy = Math.abs(((c / W) | 0) - ey); return (dx > dy ? 10 * dx + 4 * dy : 10 * dy + 4 * dx) * 1.3; };
    const push = (n, f) => { if (size >= heapN.length) return; let i = size++; while (i > 0) { const q = (i - 1) >> 1; if (heapF[q] <= f) break; heapF[i] = heapF[q]; heapN[i] = heapN[q]; i = q; } heapF[i] = f; heapN[i] = n; };
    g[s] = 0; from[s] = -1; mark[s] = stamp; push(s, h(s)); let found = s === e;
    while (size && !found) {
      const n = heapN[0], f = heapF[0]; size--; if (size) { const lf = heapF[size], ln = heapN[size]; let i = 0; for (;;) { let c = i * 2 + 1; if (c >= size) break; if (c + 1 < size && heapF[c + 1] < heapF[c]) c++; if (heapF[c] >= lf) break; heapF[i] = heapF[c]; heapN[i] = heapN[c]; i = c; } heapF[i] = lf; heapN[i] = ln; }
      if (f > g[n] + h(n) + 0.01) continue; const cx = n % W;
      for (let k = 0; k < 8; k++) {
        const ox = k === 0 || k === 4 || k === 5 ? 1 : k === 1 || k === 6 || k === 7 ? -1 : 0, oy = k === 2 || k === 4 || k === 6 ? 1 : k === 3 || k === 5 || k === 7 ? -1 : 0, u = cx + ox; if (u < 0 || u >= W) continue; const m = n + ox + oy * W;
        if (m < 0 || m >= open.length || !open[m] || (k > 3 && (!open[n + ox] || !open[n + oy * W]))) continue;
        const c = g[n] + (k > 3 ? 14 : 10) * (1 + risk[m]) + hug[m] * 0.6; if (mark[m] === stamp && g[m] <= c) continue; mark[m] = stamp; g[m] = c; from[m] = n; if (m === e) { found = true; break; } push(m, c + h(m));
      }
    }
    if (!found) return false; for (let c = e; c >= 0; c = from[c]) M.plan.push(c); M.plan.reverse(); if (M.plan.length > PATH) M.plan.length = PATH; return true;
  }
  // Steer along the plan; returns false at its end.
  function follow(sim) {
    const p = sim.player, w = sim.world, W = w.nw, P = M.plan; let near = -1, nd = 1e9;
    for (let i = 0; i < Math.min(P.length, 24); i++) { const d = hypot((P[i] % W + 0.5) * 8 - p.x, (((P[i] / W) | 0) + 0.5) * 8 - p.y); if (d < nd) { nd = d; near = i; } }
    if (near < 0) return false; if (near > 0) P.splice(0, near);
    if (hypot(M.gx - p.x, M.gy - p.y) < 7) return false;
    let i = Math.min(P.length - 1, 5); for (; i > 1; i--) if (w.strideClear(open, p.x, p.y, (P[i] % W + 0.5) * 8, (((P[i] / W) | 0) + 0.5) * 8)) break;
    let x = (P[i] % W + 0.5) * 8, y = (((P[i] / W) | 0) + 0.5) * 8; if (P.length < 4) { x = M.gx; y = M.gy; }
    steer(x - p.x, y - p.y); return true;
  }
  function steer(dx, dy, k = 1) { const d = hypot(dx, dy) || 1; input.moveX = dx / d * k; input.moveY = dy / d * k; }
  // Trouble on the next stretch of the way?
  function ahead(sim, cells) { let r = 0; for (let i = 1; i < Math.min(M.plan.length, cells); i++) r = Math.max(r, risk[M.plan[i]]); return r / (S.care || 1); }

  function nextGoal(sim) {
    const G = sim.goal, p = sim.player; if (G.exit) { let b = null, bs = 1e9; for (const e of sim.exits) { if (!e.open) continue; let s = hypot(e.x - p.x, e.y - p.y); if (S.care > 2) for (const k of M.known) if (k.sec && hypot(k.x - e.x, k.y - e.y) < 130) s += 260; if (s < bs) { bs = s; b = e; } } return { x: b.x, y: b.y, kind: 'exit', id: -1 }; }
    if (G.keys >= G.need) { const v = sim.vault; return { x: v.x, y: v.y, kind: 'vault', id: v.id }; }
    let b = null, bs = 1e9; for (const o of sim.objectives) if (o.kind === 'key' && !o.taken) { let s = hypot(o.x - p.x, o.y - p.y) + ((M.avoid.get(o.id) || 0) > sim.tick ? 700 : 0); if (M.goal && M.goal.id === o.id) s -= 90; if (s < bs) { bs = s; b = o; } }
    return b ? { x: b.x, y: b.y, kind: 'key', id: b.id } : null;
  }

  // While the alarm is up the sealed doors are walls to anyone in a hurry.
  function seals(sim) {
    let k = sim.goal.keys >= sim.goal.need ? 1 : 0; for (let i = 0; i < sim.doors.length; i++) if (sim.doors[i].locked && sim.doors[i].lock === 'alarm') k = (k * 31 + i + 7) | 0;
    if (k !== sealAt) { sealAt = k; sealed = Uint8Array.from(open); for (let i = 0; i < sim.doors.length; i++) if (sim.doors[i].locked && sim.doors[i].lock === 'alarm') for (const c of sim.world.doorCells[i]) sealed[c] = 0; } return sealed;
  }
  // Run for it, and stay with the choice unless somebody steps into the way.
  function bolt(sim, hunters) {
    const w = sim.world, W = w.nw, P = M.plan, near = (n) => { for (let i = 2; i < Math.min(P.length, n); i += 3) { const x = (P[i] % W + 0.5) * 8, y = (((P[i] / W) | 0) + 0.5) * 8; for (const k of hunters) if (hypot(k.a.x - x, k.a.y - y) < 44) return true; } return false; };
    const p = sim.player, age = sim.tick - M.fleeAt; if (M.flee && age < 150 && hypot(M.flee.x - p.x, M.flee.y - p.y) > 24 && !(age > 24 && near(16))) return;
    M.fleeAt = sim.tick; for (let t = 0; t < 4; t++) { const to = refuge(sim, hunters); if (!to || !plan(sim, to.x, to.y)) continue; M.flee = to; if (!near(14)) return; }
  }
  // Somewhere to be that is not here: out of their sight and nearer to me than to them.
  function refuge(sim, hunters, far = 620) {
    const w = sim.world, p = sim.player, mine = w.field(open, p.x, p.y), theirs = hunters.slice(0, 3).map((k) => w.field(open, k.a.x, k.a.y)); let best = null, bs = -1e9;
    for (let i = 0; i < 46; i++) {
      const c = R.int(open.length); if (!open[c] || mine[c] === 65535 || mine[c] > far || mine[c] < 40) { continue; } const x = (c % w.nw + 0.5) * 8, y = (((c / w.nw) | 0) + 0.5) * 8; let lead = 400, seen = 0;
      for (let k = 0; k < theirs.length; k++) { lead = Math.min(lead, theirs[k][c] - mine[c]); if (w.clear(hunters[k].a.x, hunters[k].a.y, x, y, sim.shut)) seen++; }
      let crowd = 0; if (S.care) { crowd = risk[c] / S.care * 170; for (const k of M.known) if (k.d < 420 && !hunters.includes(k) && hypot(k.x + k.vx - x, k.y + k.vy - y) < 110) crowd += k.sec ? 110 : 60; }
      const s = Math.min(160, lead) * 1.2 - mine[c] * 0.22 - seen * 130 - crowd + R() * 30; if (s > bs) { bs = s; best = { x, y }; }
    }
    return best;
  }
  const freeHide = (sim, far) => { const p = sim.player; let b = null, bd = far; for (const h of sim.hides) { if (h.actor >= 0 || h.blown > sim.tick) continue; const d = hypot(h.sx - p.x, h.sy - p.y), near = S.care > 3 && sim.alarm.phase > 0 && sim.tick - sim.seenAt < 1200 && sim.lastReport ? Math.max(0, 260 - hypot(h.x - sim.lastReport.x, h.y - sim.lastReport.y)) : 0; if (near > 120 && S.care > 6) continue; if (d + near < bd) { bd = d + near; b = h; } } return b; }; // not the first locker they will open

  // Hands. Only when they are off balance, looking elsewhere, or a dart has a clear line.
  function fight(sim, live, hot, hd) {
    const p = sim.player, on = (a) => { input.strike = true; input.aimX = a.x; input.aimY = a.y; return true; }; if (p.blow || p.stagger || p.dash > 5 || p.hide >= 0 || p.duct) return false;
    if (p.prompt?.kind === 'takedown' && sim.actors[p.prompt.id].floor > sim.tick && hd > 26 && R() < S.fight * 0.12) { input.interact = true; return true; } // while they are down there
    for (const k of live) {
      const a = k.a; if (!k.sec || a.down || a.gone || a.kind === 'drone' || a.kind === 'hound' || a.floor > sim.tick) continue; const dx = a.x - p.x, dy = a.y - p.y, d = hypot(dx, dy);
      if (p.weapon === 'stun') { if (k.hot && d > 40 && d < 200 && sim.tick > M.handAt && a.mode !== 'reel' && sim.world.clear(p.x, p.y, a.x, a.y, sim.shut)) { M.handAt = sim.tick + S.react + R.int(30); if (R() < S.fight) return on(a); } continue; }
      if (a.open < sim.tick + 6 || d > 74 || p.energy < 0.2) continue;
      if (!M.hit || M.hit.id !== a.id || sim.tick > M.hit.until) M.hit = { id: a.id, until: sim.tick + 60, go: sim.tick + S.react + R.int(5), will: R() < S.fight * 0.75 };
      if (!M.hit.will || sim.tick < M.hit.go) continue; if (d < (p.weapon ? 46 : 38)) { M.hit.will = false; return on(a); } steer(dx, dy); return true;
    }
    if (hot && sim.tick > M.toolAt && hot.a.kind !== 'hound') {
      let n = 0; for (const k of live) if (k.hot && k.sec && k.d < 220) n++; const pushed = n > 1 || p.energy < 0.4 || p.health < 2;
      if (p.tools.smoke > 0 && hd < 130 && pushed && R() < S.fight * 0.06) { M.toolAt = sim.tick + 200; input.tool = 'smoke'; return true; }
      if (p.tools.glue > 0 && hd > 40 && hd < 130 && hypot(p.vx, p.vy) > 60 && R() < S.fight * 0.04) { M.toolAt = sim.tick + 120; input.tool = 'glue'; return true; }
    }
    if (!p.weapon && !(hot && hd < 70)) for (const t of sim.things) if ((t.kind === 'baton' || t.kind === 'stun') && t.state === 'down' && hypot(t.x - p.x, t.y - p.y) < 34 + 60 * S.fight && sim.world.strideClear(open, p.x, p.y, t.x, t.y)) { steer(t.x - p.x, t.y - p.y); return true; }
    return false;
  }
  function act(sim) {
    if (!M || sim.tick < M.at) reset(sim); M.at = sim.tick; open = sim.goal.keys >= sim.goal.need ? wide : sim.nav;
    const p = sim.player; input.moveX = input.moveY = 0; input.sneak = false; input.dash = false; input.interact = false; input.tool = null; input.aimX = input.aimY = 0; input.strike = false;
    if (sim.tick % S.look === 0) glance(sim); if (sim.tick % 12 === 0) { M.warm = M.warmer; M.warmer = p.heat; }
    // Behind the clock, anyone with sense starts to take chances.
    if (sim.tick % 60 === 0) { const G = sim.goal, whole = (sim.shift || sim.T.shift), left = G.exit ? 0.12 : (Math.max(0, G.need - G.keys) + 1.4) / (G.need + 1.4); M.haste = S.care > 2 ? Math.max(0, Math.min(1, (left * whole * 0.95 - G.left) / (whole * 0.35))) : 0; }
    const calmly = 1 - 0.75 * (M.haste || 0);
    if (p.duct) { M.planAt = -999; M.flee = null; return input; }
    // ---- in a locker
    if (p.hide >= 0) {
      M.inside++; if (p.burst > 0) { M.burstAt = M.burstAt || sim.tick + S.react + R.int(8); if (sim.tick >= M.burstAt) input.interact = true; return input; } M.burstAt = 0; if (p.grabBy >= 0) return input;
      if (S.care > 0.4 && M.inside > 14 + S.react) { let far = 1e9; for (const a of sim.actors) if (a.mode === 'haul' && a.hideId === p.hide && !a.down) far = Math.min(far, hypot(a.x - p.x, a.y - p.y)); if (far > 95 && far < 1e9) { input.interact = sim.tick % 4 < 2; M.toHide = null; return input; } } // they saw: out again while there is room to run
      let near = 1e9; for (const k of M.known) if (k.sec) near = Math.min(near, hypot(k.a.x - p.x, k.a.y - p.y)); const calm = near > 150; M.quietAt = calm ? M.quietAt + 1 : 0;
      if ((M.quietAt > 40 + 50 * Math.min(1, S.patience / 6) && M.inside > 90 && (sim.alarm.phase < 2 || M.inside > 60 * S.low * calmly)) || M.inside > 60 * 40) { input.interact = sim.tick % 4 < 2; } M.mode = 'go'; M.planAt = -999; return input;
    }
    M.inside = 0; M.quietAt = 0;
    const live = M.known; let hot = null, hd = 1e9; for (const k of live) if (k.hot && k.sec) { const d = hypot(k.a.x - p.x, k.a.y - p.y); if (d < hd) { hd = d; hot = k; } }
    if (p.carrying !== null) return tidy(sim, hot && hd < 260); M.load = null;
    if (S.fight && fight(sim, live, hot, hd)) return input;
    // ---- a blow is coming
    for (const k of live) if (k.a.mode === 'strike' && k.a.step < 2 && hypot(k.a.x - p.x, k.a.y - p.y) < (k.a.form === 'aim' ? 230 : k.a.form === 'lunge' ? 140 : k.a.form === 'leap' ? 105 : 62)) {
      if (!M.dodge || M.dodge.id !== k.a.id || (k.a.step === 0 && M.dodge.lands !== k.a.until)) { M.dodge = { id: k.a.id, lands: k.a.until, t: sim.tick, go: Math.max(sim.tick + S.react + R.int(6), k.a.form === 'aim' ? k.a.until - 12 + R.int(12) : S.poise ? k.a.until - 3 + Math.round((R() - 0.5) * 20 * (1 - S.poise)) : 0), will: R() < S.dodge, side: R() < 0.5 ? 1 : -1, tool: R() < S.tools * 0.35, meet: (k.a.form === 'swing' || (k.a.form === 'lunge' && p.weapon === 'baton')) && R() < (S.fight || 0) * 0.45 ? Math.round((R() - 0.5) * 22 * (1 - S.fight)) : null }; }
      const D = M.dodge, dx = p.x - k.a.x, dy = p.y - k.a.y, d = hypot(dx, dy) || 1;
      if (D.meet !== null && p.weapon !== 'stun' && p.blow === '') { const B = ARMS[p.weapon || 'shove']; if (sim.tick >= k.a.until - B.up - 3 + D.meet && d < B.reach + 24) { D.meet = null; D.will = false; input.strike = true; input.aimX = k.a.x; input.aimY = k.a.y; return input; } if (d < 70) return input; } // stand and meet it
      if (D.will && sim.tick >= D.go) { if (p.energy < 0.34 && D.tool && p.tools.pulse > 0) { input.tool = 'pulse'; } let ux = dx / d * 0.35 - dy / d * D.side, uy = dy / d * 0.35 + dx / d * D.side; if (!sim.world.strideClear(open, p.x, p.y, p.x + ux * 60, p.y + uy * 60)) { D.side = -D.side; ux = dx / d * 0.6 - dy / d * D.side; uy = dy / d * 0.6 + dx / d * D.side; } steer(ux, uy); input.dash = p.energy >= 0.34 && sim.tick % 4 < 2; return input; }
    }
    // ---- being chased
    if (hot && !S.rush) {
      if (M.scare < 0) M.scare = sim.tick + S.react; if (sim.tick >= M.scare) {
        M.mode = 'flee'; const hunters = live.filter((k) => k.hot && k.sec).sort((a, b) => a.d - b.d); let seen = false; for (const k of hunters) if (k.a.sees || sim.tick - k.a.seenT < 26) seen = true; // no use hiding from somebody who is right behind you
        if (!seen && S.tools * 2 > R() * 9 && sim.tick > M.toolAt && hd > 80 && sim.hides.some((q) => q.blown <= sim.tick && q.actor < 0 && hypot(q.sx - p.x, q.sy - p.y) < 34)) { M.toolAt = sim.tick + 400; input.strike = true; } // slam one, and be gone
        if (S.tools > R() * 9 && sim.tick > M.toolAt && p.tools.pulse > 0 && hd < 100 && (hunters.length > 1 || p.energy < 0.34 || p.health < 2)) { M.toolAt = sim.tick + 300; input.tool = 'pulse'; }
        const h = !seen && R() < S.hide ? freeHide(sim, 130) : null; if (h && hd > 60) { M.toHide = { id: h.id, until: sim.tick + 120 }; }
        const duct = S.hide > 0.5 && hd > 45 ? sim.vents.find((v) => hypot(v.outX - p.x, v.outY - p.y) < 130 && hypot(v.outX - hot.a.x, v.outY - hot.a.y) > 60) : null; // down the duct
        if (duct) { if (p.prompt?.kind === 'vent') { input.interact = true; return input; } open = seals(sim); if (plan(sim, duct.outX, duct.outY)) { if (!follow(sim)) steer(duct.x - p.x, duct.y - p.y); return input; } }
        open = seals(sim); bolt(sim, hunters);
        if (M.toHide && sim.tick < M.toHide.until) return toHide(sim);
        if (!follow(sim)) M.flee = null; input.dash = p.energy >= 0.34 + 0.34 * S.poise && hd < (S.runs ? 190 : 62) && (S.runs || hot.a.mode !== 'challenge') && sim.tick % 6 < 2; unstick(sim); return input;
      }
    } else if (!hot) { M.scare = -1; if (M.mode === 'flee') { M.mode = 'cool'; M.cool = sim.tick + 60 * (2 + S.low); M.planAt = -999; } }
    // ---- only a camera has me at the prize: blind it, or take what there is time for
    const atPrize = p.prompt && (p.prompt.kind === 'key' || p.prompt.kind === 'vault');
    if (!hot && !S.rush && S.care > 2 && atPrize && p.seen > 0) {
      let eyes = false, close = 1e9; for (const k of live) { if (k.a.sees) eyes = true; if (k.sec) close = Math.min(close, k.d); }
      if (!eyes && close > (S.care > 6 ? 200 : 130)) { if (p.tools.pulse > 0 && sim.tick > M.toolAt && sim.tick % 60 === 0 && R() < S.tools * 0.5) { M.toolAt = sim.tick + 300; input.tool = 'pulse'; return input; } input.interact = true; return input; }
    }
    // ---- a hand on the prize, and nobody will be sure in time: finish it
    if (!hot && !S.rush && S.care > 2 && atPrize && !M.yield?.hide) {
      const q = p.prompt, hold = q.kind === 'vault' ? sim.objectives[q.id].progress : p.hold, left = Math.min(150, q.need * (1 - hold) * 60);
      if (p.seen === 0 || p.heat + Math.max(0, p.heat - M.warm) / 12 * left < (S.care > 6 ? 0.92 : 0.75)) { input.interact = true; if (q.kind === 'vault') input.sneak = softly(p, live, sim.vault); return input; }
    }
    // ---- someone has half seen me: out of their sight before they are sure
    if (!hot && !S.rush && p.heat > S.leave && sim.alarm.phase < 3) {
      let w = null; for (const k of live) if (k.a.sees && (!w || k.a.awareness > w.a.awareness)) w = k;
      if (w && !M.duck) M.duck = { t: sim.tick + S.react, until: sim.tick + S.react + 80, to: null };
      if (M.duck) open = seals(sim);
      if (M.duck && sim.tick >= M.duck.t && sim.tick < M.duck.until) { if (!M.duck.to) { M.duck.to = refuge(sim, live.filter((k) => k.a.sees), 260); if (M.duck.to) plan(sim, M.duck.to.x, M.duck.to.y); M.planAt = -999; } if (M.duck.to && follow(sim)) return input; M.duck.until = 0; }
    }
    if (M.duck && sim.tick > M.duck.until + 40) M.duck = null;
    // ---- somebody is walking this way: be somewhere else before they get here
    if (S.care > 3 && !hot && !M.duck && sim.alarm.phase < 3) {
      if (!M.yield && sim.tick % S.look === 0) for (const k of live) { const dx = p.x - k.x, dy = p.y - k.y, v = hypot(k.vx, k.vy); if (v > 20 && k.d < 190 && (k.vx * dx + k.vy * dy) > (k.d < 90 ? 0.6 : 0.82) * v * k.d && (k.d < S.ears || sim.world.clear(k.x, k.y, p.x, p.y, sim.shut))) {
        const h = R() < S.hide ? freeHide(sim, 90) : null; if (h && hypot(h.sx - k.x, h.sy - k.y) > 60) { M.yield = { until: sim.tick + 150, hide: true }; M.toHide = { id: h.id, until: sim.tick + 150 }; break; }
        const to = refuge(sim, [k], 260); if (to) { M.yield = { until: sim.tick + 110, d: k.d }; plan(sim, to.x, to.y); } break; } }
      if (M.yield) { if (sim.tick > M.yield.until) { M.yield = null; M.planAt = -999; } else if (M.yield.hide) { if (M.toHide) return toHide(sim); M.yield = null; } else { if (!follow(sim) && riskAt(sim, p.x, p.y) > 0.2) M.yield = null; else { let e = 1e9; for (const k of live) e = Math.min(e, hypot(k.a.x - p.x, k.a.y - p.y)); input.sneak = e > 60 && e < 120; return input; } } }
    } else M.yield = null;
    if (M.mode === 'cool') { // lie low before going back to it, longer while they are still looking
      if (sim.tick > M.cool || (sim.alarm.phase < 2 && sim.tick > M.cool - 60 * S.low)) M.mode = 'go'; else { if (!M.toHide && R() < 0.03 * S.hide) { const h = freeHide(sim, 240); if (h) M.toHide = { id: h.id, until: sim.tick + 260 }; } if (M.toHide && sim.tick < M.toHide.until) return toHide(sim); M.toHide = null; if (riskAt(sim, p.x, p.y) < 0.15) { if (M.nook) { if (follow(sim)) { input.sneak = true; return input; } M.nook = null; } input.sneak = true; return input; }
        if (sim.tick - M.fleeAt > 50) { M.fleeAt = sim.tick; M.nook = shade(sim); if (M.nook) plan(sim, M.nook.x, M.nook.y); } if (!M.nook || !follow(sim)) M.nook = null; input.sneak = riskAt(sim, p.x, p.y) < 0.5; return input; }
    }
    M.toHide = null;
    // ---- the job
    if (!M.goal || sim.tick - M.goalAt > 45 || (M.goal.kind === 'key' && sim.objectives[M.goal.id].taken)) { const n = nextGoal(sim); if (!n) return input; if (!M.goal || n.x !== M.goal.x || n.y !== M.goal.y) M.planAt = -999; M.goal = n; M.goalAt = sim.tick; }
    const G = M.goal, q = p.prompt, late = sim.goal.left < 80, lock = sim.alarm.phase === 3;
    if (q && q.kind === 'loot' && q.id >= POCKET) { // a hand in a pocket: stay in their footsteps
      if (S.care > 2 && !lock && p.heat < 0.3) { input.interact = input.sneak = true; const a = sim.actors[q.id - POCKET]; if (hypot(a.x - p.x, a.y - p.y) > 23) steer(a.x - p.x, a.y - p.y); return input; }
    } else if (q && (q.kind === 'key' || q.kind === 'vault' || (q.kind === 'loot' && S.care > 2 && !lock))) {
      const left = q.need * (1 - p.hold) * 60, wary = p.seen > 0 && (S.care > 2 ? p.heat + Math.max(0, p.heat - M.warm) / 12 * left > (S.care > 6 ? 0.92 : 0.75) : p.heat > S.leave); if (!wary || (q.kind === 'vault' && p.hold > 0.75)) { input.interact = true; if (q.kind === 'vault') input.sneak = softly(p, live, sim.vault); return input; }
    }
    if (q && q.kind === 'arm' && q.id >= POCKET && S.fight > 0.15 && p.heat < 0.3) { input.interact = true; return input; } // they will not miss it
    if (q && q.kind === 'pick' && (G.kind !== 'exit' || crosses(sim, q.id))) { input.interact = true; return input; }
    if (q && q.kind === 'drag' && S.tidy && !hot && !late) { if (!M.left.has(q.id)) M.left.set(q.id, R() < S.tidy && Boolean(nook(sim, 300))); if (M.left.get(q.id)) { input.interact = sim.tick % 4 < 2; return input; } }
    if (q && q.kind === 'takedown' && S.takedown > 0 && !M.no?.has?.(q.id) ) { if (R() < S.takedown * 0.12) { input.interact = true; return input; } }
    if (sim.tick - M.planAt > (S.look < 12 ? 18 : S.look < 25 ? 30 : 48) && !plan(sim, G.x, G.y)) { const v = wayOut(sim); if (v) { if (q?.kind === 'vent' && q.id === v.id) { M.planAt = -999; input.interact = true; return input; } plan(sim, v.outX, v.outY); if (M.plan.length < 2) steer(v.x - p.x, v.y - p.y); M.planAt = -999; if (follow(sim) || input.moveX || input.moveY) { unstick(sim); return input; } } }
    const trouble = ahead(sim, S.ahead), here = riskAt(sim, p.x, p.y);
    if (S.patience && trouble > 0.3 + 0.4 * M.haste && !late && M.waitCool < sim.tick) {
      M.waited++; if (M.waited > S.patience * 60 * calmly) { M.waited = 0; M.waitCool = sim.tick + 240; if (G.kind === 'key') M.avoid.set(G.id, sim.tick + 900); M.goal = null; }
      if (S.tools > 0.3 && M.waited === Math.round(S.patience * 24) && sim.tick > M.toolAt) distract(sim);
      if (here < 0.12) { input.sneak = true; return input; }
      if (sim.tick - M.fleeAt > 45) { M.fleeAt = sim.tick; M.back = shade(sim); if (M.back) plan(sim, M.back.x, M.back.y); } if (M.back && follow(sim)) { input.sneak = here < 0.7; return input; }
    } else if (M.waited > 0) M.waited = Math.max(0, M.waited - 0.5);
    if (!follow(sim)) M.planAt = -999;
    let ears = 1e9; for (const k of live) if (k.sec && !k.hot) ears = Math.min(ears, hypot(k.a.x - p.x, k.a.y - p.y)); const door = sim.world.doorAt(p.x, p.y) >= 0 && S.care > 6;
    input.sneak = (ears < S.sneak || here > 0.3 || door) && !lock && !late; if (lock && S.care) input.sneak = here > 0.2 && here < 0.7 && ears < 90;
    if (S.calm) input.dash = false; else if (S.rush) input.dash = p.energy > 0.36 && sim.tick % 20 < 2; else if (lock && p.energy > 0.7 && here > 0.6) input.dash = sim.tick % 20 < 2;
    unstick(sim); return input;
  }
  // No way there on foot: the nearest duct that comes out somewhere there is one.
  function wayOut(sim) { const w = sim.world, p = sim.player, near = w.field(open, p.x, p.y), far = w.field(open, M.goal.x, M.goal.y), at = (f, v) => { const c = w.nearOpen(open, v.outX, v.outY, 3); return c < 0 ? 65535 : f[c]; }; let b = null, bd = 65535; for (const v of sim.vents) { const d = at(near, v); if (d < bd && at(far, sim.vents[v.to]) < 65535) { bd = d; b = v; } } return b; }
  function crosses(sim, i) { const D = sim.world.doorCells[i]; for (let k = 0; k < Math.min(M.plan.length, 12); k++) if (D.includes(M.plan[k])) return true; return false; } // is that door on the way?
  function toHide(sim) {
    const h = sim.hides[M.toHide.id], p = sim.player; if (h.actor >= 0 || h.blown > sim.tick) { M.toHide = null; return input; } if (p.prompt?.kind === 'hide') { input.interact = sim.tick % 4 < 2; return input; }
    if (M.gx !== h.sx || M.gy !== h.sy || sim.tick - M.planAt > 40) plan(sim, h.sx, h.sy); if (!follow(sim)) steer(h.x - p.x, h.y - p.y); return input;
  }
  // Hands full: to the nearest place that takes somebody, or down where they are when there is no time for it.
  function nook(sim, far) {
    const w = sim.world, p = sim.player, f = w.field(open, p.x, p.y); let b = null, bd = far; const at = (kind, o, x, y, more) => { const c = w.nearOpen(open, x, y, 3), d = c < 0 ? 1e9 : f[c] + more; if (d < bd) { bd = d; b = { kind, id: o.id, x, y, px: o.x, py: o.y }; } };
    for (const h of sim.hides) if (h.actor < 0 && h.blown <= sim.tick) at('stash', h, h.sx, h.sy, 0); for (const c of sim.chutes) at('chute', c, c.sx, c.sy, 60); for (const s of sim.seats) if (sim.spotBy[s.id] < 0) at('seat', s, s.x, s.y, 90); return b;
  }
  function tidy(sim, rushed) {
    const p = sim.player, q = p.prompt; if (!M.load) M.load = { to: nook(sim, 480), until: sim.tick + 720 };
    if (rushed || !M.load.to || sim.tick > M.load.until || (q && q.kind !== 'drop')) { input.interact = sim.tick % 4 < 2; if (q && q.kind === 'drop') M.left.set(p.carrying, false); return input; }
    const to = M.load.to; if (M.gx !== to.x || M.gy !== to.y || sim.tick - M.planAt > 40) plan(sim, to.x, to.y); if (!follow(sim)) steer(to.px - p.x, to.py - p.y); unstick(sim); return input;
  }
  function shade(sim) { const w = sim.world, p = sim.player; let b = null, bs = 1e9; const cx = (p.x / 8) | 0, cy = (p.y / 8) | 0; for (let i = 0; i < 60; i++) { const u = cx + R.int(33) - 16, v = cy + R.int(33) - 16; if (u < 0 || v < 0 || u >= w.nw || v >= w.nh) continue; const c = v * w.nw + u; if (!open[c]) continue; const s = hypot(u - cx, v - cy) * 8 + risk[c] / S.care * 320; if (s < bs) { bs = s; b = { x: (u + 0.5) * 8, y: (v + 0.5) * 8 }; } } return b; }
  function distract(sim) { // toss something past whoever is in the way
    const p = sim.player, kind = p.tools.coin > 0 ? 'coin' : p.tools.ringer > 0 ? 'ringer' : null; if (!kind || R() > S.tools) return; let b = null, bd = 300; for (const k of M.known) if (k.sec && k.a.kind !== 'drone') { const d = hypot(k.x - p.x, k.y - p.y); if (d < bd) { bd = d; b = k; } } if (!b) return;
    let bx = 0, by = 0, bs = -1; for (let i = 0; i < 12; i++) { const h = R() * 6.28, d = 90 + 130 * R(), x = p.x + cos(h) * d, y = p.y + sin(h) * d; if (!sim.world.clear(p.x, p.y, x, y, sim.shut)) continue; const away = hypot(x - M.gx, y - M.gy) * 0.5 - Math.abs(hypot(x - b.x, y - b.y) - 110); if (away > bs) { bs = away; bx = x; by = y; } }
    if (bs > 0) { input.tool = kind; input.aimX = bx; input.aimY = by; M.toolAt = sim.tick + 420; }
  }
  function unstick(sim) { const p = sim.player; if (sim.tick % 20 === 0) { M.stuck = hypot(p.x - M.lx, p.y - M.ly) < 5 && (input.moveX || input.moveY) ? M.stuck + 1 : 0; M.lx = p.x; M.ly = p.y; if (M.stuck > 2) { M.stuck = 0; M.slip = 24; const h = R() * 6.28; M.sx = cos(h); M.sy = sin(h); M.planAt = -999; } } if (M.slip > 0) { M.slip--; input.moveX = M.sx; input.moveY = M.sy; } }
  return { name: typeof skill === 'string' ? skill : 'custom', skill: S, reset, act, get memory() { return M; } };
}

export function play(sim, bot, limit = 60 * 700) { bot.reset(sim); while (!sim.done && sim.tick < limit) sim.step(bot.act(sim)); return sim; }
