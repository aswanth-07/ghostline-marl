// The sparring partner that would rather not be seen. By the same senses as the
// trained runner and nothing else, so it can show it everything it does:
//
//   - it remembers for a few seconds who it saw or heard, where they were going and
//     which way they looked, and works out on its own sketch where they would see it;
//   - it walks round those places, waits out of sight when there is no way round,
//     and steps back when somebody starts to notice it;
//   - with somebody on their way and nobody looking, it slips into a locker until
//     they are gone;
//   - close to somebody's ears it goes on tiptoe;
//   - when the wait gets long it throws a coin to have a guard look the other way,
//     or a ringing phone for somebody who stands still or for two at once, blinds a
//     camera with its pulse, comes up behind a lone guard, or takes the least bad
//     way at last;
//   - it picks up a baton or a stun gun that lies near its way;
//   - it opens the vault quietly while anybody is near.
//
// Once somebody is after it, it fights like fighter.js. When it has got out of their
// sight it gives them something else to look at: it slams a locker it runs past, or
// throws a coin or a phone the other way, and is gone before they come to look.
import { Exact } from '../../level/exact.js';
import { HANDS } from '../env.js';
import { HEAR } from '../observe.js';
import { MOVES, SENSES, VIEW, senseSlot } from './sense.js';

const F = Object.fromEntries(SENSES.map((l) => [l.name, l])), at = (field, column) => senseSlot(field, column) - F[field].at;
const P = Object.fromEntries(Object.entries({ x: 'dx', y: 'dy', vx: 'velocity x', vy: 'velocity y', cx: 'looking cos', cy: 'looking sin', aware: 'awareness of me', sees: 'sees me', staff: 'is staff', drone: 'is drone', hound: 'is hound', out: 'mood out' }).map(([k, c]) => [k, at('people', c)]));
const C = Object.fromEntries(Object.entries({ x: 'dx', y: 'dy', cx: 'looking cos', cy: 'looking sin', aware: 'awareness of me', sees: 'sees me', off: 'switched off' }).map(([k, c]) => [k, at('cameras', c)]));
const N = { cos: at('sounds', 'direction cos'), sin: at('sounds', 'direction sin'), loud: at('sounds', 'loudness here'), steps: at('sounds', 'is steps') };
const S = { light: senseSlot('self', 'light on me'), top: senseSlot('night', 'strongest suspicion of me'), down: senseSlot('hands', 'button still down'), knock: senseSlot('hands', 'interact would: takedown'), vault: senseSlot('hands', 'interact would: vault'), hide: senseSlot('hands', 'interact would: hide'), shaken: senseSlot('hands', 'how shaken the vault is'), coin: senseSlot('self', 'coin left /3'), ringer: senseSlot('self', 'ringer left /3'), pulse: senseSlot('self', 'pulse left /3'), baton: senseSlot('self', 'in my hand: baton'), stun: senseSlot('self', 'in my hand: stun'), patches: senseSlot('self', 'takedowns left /3') };
const ACT = Object.fromEntries(HANDS.map((h, i) => [h, i])), SNEAK = 1, SPEED = 220; // units a second that a velocity of one stands for
const STEP = 0.16, FAR = HEAR * (0.35 + 0.65 * STEP); // how loud a strolling guard's step is, and how far it carries: so its loudness here says how far off they are
const GUARD = 0, STAFF = 1, HOUND = 2, DRONE = 3, CAMERA = 4, HEARD = 5;
const toward = (x, y) => { let best = 0, bd = -Infinity; for (let m = 1; m < 9; m++) { const d = MOVES[m][0] * x + MOVES[m][1] * y; if (d > bd) { bd = d; best = m; } } return best; };

export const MANNERS = Object.freeze({ keep: 5, reach: 185, ahead: 1.2, later: 2.6, dare: 15, patience: 8, bold: 12, ears: 85, muffled: 52, listen: 1, coin: 1, stalk: 1, locker: 1, stay: 150, look: 2, ringer: 1, pulse: 1, arm: 1, slam: 1, lure: 1 });
export function manners(habits = MANNERS) {
  const H = { ...MANNERS, ...habits };
  return (seed, o) => {
    const folk = [], lockers = []; let now = 0, X = 0, Y = 0, waited = 0, sketch = null, thrown = -99, inside = 0, refuge = -1, banged = -99;
    const dist = (q) => Exact.hypot(q.x - X, q.y - Y);
    // who is about, as far as it has seen or heard
    const meet = () => {
      now++; const same = (x, y, fits, slack) => { let q = null, near = 1e9; for (const f of folk) if (f.t < now && fits(f)) { const d = Exact.hypot(f.x - x, f.y - y); if (d < near && d < slack + (now - f.t) * 14) { near = d; q = f; } } if (!q) folk.push(q = { cx: 1, cy: 0, vx: 0, vy: 0, t: now, x, y }); return q; };
      const see = (kind, x, y, vx, vy, cx, cy, aware, sees) => { const q = same(x, y, (f) => f.kind === kind || (f.kind === HEARD && kind !== CAMERA), 30), turn = q.kind === CAMERA && now - q.t < 3 ? q.cx * cy - q.cy * cx : 0; Object.assign(q, { kind, x, y, vx, vy, cx, cy, turn, aware, sees, t: now }); };
      for (let i = 0, k = F.people.at; i < F.people.rows && o[k]; i++, k += F.people.cols) if (!o[k + P.out]) see(o[k + P.staff] ? STAFF : o[k + P.hound] ? HOUND : o[k + P.drone] ? DRONE : GUARD, X + o[k + P.x] * VIEW, Y + o[k + P.y] * VIEW, o[k + P.vx] * SPEED, o[k + P.vy] * SPEED, o[k + P.cx], o[k + P.cy], o[k + P.aware], o[k + P.sees] > 0);
      for (let i = 0, k = F.cameras.at; i < F.cameras.rows && o[k]; i++, k += F.cameras.cols) { if (!o[k + C.off]) see(CAMERA, X + o[k + C.x] * VIEW, Y + o[k + C.y] * VIEW, 0, 0, o[k + C.cx], o[k + C.cy], o[k + C.aware], o[k + C.sees] > 0); else for (let j = folk.length - 1; j >= 0; j--) if (folk[j].kind === CAMERA && Exact.hypot(folk[j].x - X - o[k + C.x] * VIEW, folk[j].y - Y - o[k + C.y] * VIEW) < 12) folk.splice(j, 1); }
      if (H.listen) for (let i = 0, k = F.sounds.at; i < F.sounds.rows && o[k]; i++, k += F.sounds.cols) if (o[k + N.steps]) {
        const loud = o[k + N.loud], d = loud < STEP ? FAR * (1 - loud / STEP) : 50, x = X + o[k + N.cos] * d, y = Y + o[k + N.sin] * d, q = same(x, y, (f) => f.kind !== CAMERA, 60), age = (now - q.t) / 10;
        if (age > 0.2) { const vx = (x - q.x) / age, vy = (y - q.y) / age, v = Exact.hypot(vx, vy) || 1, s = Math.min(1, 80 / v); if (v > 12) { q.vx = vx * s; q.vy = vy * s; q.cx = vx / v; q.cy = vy / v; } } q.kind ??= HEARD; q.x = x; q.y = y; q.sees = false; q.t = now;
      }
      for (let i = 0, k = F.hides.at; i < F.hides.rows && o[k]; i++, k += F.hides.cols) { const x = X + o[k + 1] * VIEW, y = Y + o[k + 2] * VIEW; if (!lockers.some((q) => Exact.hypot(q.x - x, q.y - y) < 12)) lockers.push({ x, y }); }
      for (let i = folk.length - 1; i >= 0; i--) if (now - folk[i].t > (folk[i].kind === HEARD ? 2 : H.keep) * 10) folk.splice(i, 1);
    };
    // can one square be seen from another, as far as the sketch goes? What hangs on a wall looks out from it.
    const open = (u, v, x, y) => { const { paper, airy, at, SOLID } = sketch, d = Exact.hypot(x - u, y - v), n = Math.ceil(d / 8); for (let i = 1; i < n; i++) { const c = at(u + (x - u) * i / n, v + (y - v) * i / n); if (c < 0 || (paper[c] === SOLID && !airy[c] && d * i / n > 14)) return false; } return true; };
    // how plainly somebody who stands there and looks that way sees each square
    const fan = (u, v, cx, cy, reach, wide, ring, weight) => {
      const { paper, risk, at, spot, SIDE, FLOOR } = sketch, c0 = at(u, v), n = Math.ceil(reach / 10); if (c0 < 0) return;
      for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) {
        const c = c0 + j * SIDE + i; if (c < 0 || c >= SIDE * SIDE || paper[c] !== FLOOR) continue; const [x, y] = spot(c), dx = x - u, dy = y - v, d = Exact.hypot(dx, dy); if (d > reach) continue;
        const on = d > 1 ? (dx * cx + dy * cy) / d : 1, side = on > wide ? 1 : on > wide - 0.42 ? 0.45 : 0, far = side < 1 ? reach * 0.65 : reach; let s = side && d < far ? side * (0.45 + 0.55 * Math.min(1, 1.8 * (1 - d / far))) : 0; if (d < ring) s = Math.max(s, 0.6);
        const r = Math.round(20 * weight * s); if (r > risk[c] && open(u, v, x, y)) risk[c] = r;
      }
    };
    // where somebody will be who keeps walking, as far as the walls on the sketch let them
    const later = (q, t) => { let u = q.x, v = q.y; for (let i = 0; i < 8; i++) { const nu = u + q.vx * t / 8, nv = v + q.vy * t / 8, c = sketch.at(nu, nv); if (c < 0 || sketch.paper[c] === sketch.SOLID) break; u = nu; v = nv; } return [u, v]; };
    const make = (s) => {
      sketch = s; return (x, y, hurry) => {
        X = x; Y = y; meet(); if (hurry) return -1; s.risk.fill(0); const lit = 0.42 + 0.62 * Math.max(0.55, o[S.light]);
        for (const q of folk) {
          const age = (now - q.t) / 10; if (q.kind === CAMERA) { fan(q.x, q.y, q.cx, q.cy, 250, 0.9, 0, 0.7); if (q.turn) { const c = 1 - 18 * q.turn * q.turn, d = 6 * q.turn; if (d * d < 0.5) fan(q.x, q.y, q.cx * c - q.cy * d, q.cx * d + q.cy * c, 250, 0.9, 0, 0.5); } continue; }
          const reach = H.reach * lit * (q.kind === STAFF ? 0.85 : 1), w = q.kind === STAFF ? 0.6 : 1, soon = Math.min(age, 3), [u, v] = later(q, soon), known = q.kind !== HEARD || q.vx || q.vy, walks = Exact.hypot(q.vx, q.vy) > 15;
          fan(u, v, q.cx, q.cy, known ? reach : 45, 0.7, 40, w * (age > 1 || q.kind === HEARD ? 0.6 : 1)); if (!walks) continue;
          const [a, b] = later(q, soon + H.ahead); fan(a, b, q.cx, q.cy, reach, 0.7, 40, w * 0.6); if (waited) { const [c, d] = later(q, soon + H.later); fan(c, d, q.cx, q.cy, reach, 0.7, 40, w * 0.4); }
        }
        // whoever looks at it sees it, whatever the sketch says
        const here = s.at(X, Y); if (here >= 0 && folk.some((q) => q.t === now && q.sees)) s.risk[here] = Math.max(s.risk[here], 12);
        return H.dare + Math.max(0, waited / 10 - H.patience) * H.bold;
      };
    };
    const coming = (far) => folk.some((q) => { if (q.kind === CAMERA || q.kind === DRONE || q.kind === HOUND || now - q.t > 30) return false; const d = dist(q), near = -(q.vx * (q.x - X) + q.vy * (q.y - Y)) / (d || 1); return d < 70 || (d < far && near > 10); });
    // the way to throw: how far it flies on the sketch before a wall, and what `worth` thinks of where it lands
    const aim = (max, worth) => { let best = 0, bs = 0.3; for (let m = 1; m < 9; m++) { let r = 0; while (r < max) { const c = sketch.at(X + MOVES[m][0] * (r + 10), Y + MOVES[m][1] * (r + 10)); if (c < 0 || sketch.paper[c] !== sketch.FLOOR) break; r += 10; } const s = r > 70 ? worth(X + MOVES[m][0] * r, Y + MOVES[m][1] * r, r) : 0; if (s > bs) { bs = s; best = m; } } return best; };
    // they are after it, but have lost sight of it: a noise where it is not going
    const lose = (go) => {
      if (folk.some((q) => q.t === now && (q.sees || (q.kind === GUARD && dist(q) < 70)))) return null;
      if (H.slam && now - banged > 60 && lockers.some((q) => !q.banged && dist(q) < 30)) { banged = now; for (const q of lockers) if (dist(q) < 40) q.banged = true; return [go[0], 0, ACT.strike]; }
      const phone = !o[S.coin] && o[S.ringer]; if (!H.lure || !go[0] || (!o[S.coin] && !phone) || now - thrown < 80 || !folk.some((q) => q.kind === GUARD && now - q.t < 40 && dist(q) < 260)) return null;
      const m = aim(phone ? 140 : 200, (x, y, r) => r / 400 - ((x - X) * MOVES[go[0]][0] + (y - Y) * MOVES[go[0]][1]) / r); if (!m) return null; thrown = now; return [m, 0, phone ? ACT.ringer : ACT.coin];
    };
    // `go`: what the way says; `nav.blocked`: that there is no unseen way
    const calm = (go, nav) => {
      inside = 0; const { risk, at, sneak, spot, paper, FLOOR } = sketch, here = at(X, Y), mine = here < 0 ? 0 : risk[here], eyed = folk.filter((q) => q.t === now && q.sees), top = o[S.top];
      const walk = (steps) => { const [u, v] = spot(steps[Math.min(H.look, steps.length - 1)]); return toward(u - X, v - Y); };
      const soft = (m) => { for (const q of folk) if (q.kind !== CAMERA && q.kind !== DRONE && !q.sees && now - q.t < 20) { const d = dist(q); if (d < H.muffled || (d < H.ears && open(q.x, q.y, X, Y))) return [m, SNEAK, 0]; } return [m, 0, 0]; };
      if (o[S.knock] && !o[S.down] && !eyed.length) return [0, 0, ACT.interact];
      const worry = (eyed.length && top > 0.12) || (nav.blocked && mine > 1);
      if (H.locker && (worry || nav.blocked) && !eyed.length && coming(200)) {
        if (o[S.hide]) return [0, 0, o[S.down] ? 0 : ACT.interact];
        const near = lockers.filter((q) => dist(q) < 90); if (near.length && worry) { const steps = sneak((c) => { const [x, y] = spot(c); return near.some((q) => Exact.hypot(q.x - x, q.y - y) < 14); }, true); if (steps && steps.length && steps.length < 12) { waited++; return soft(walk(steps)); } }
      }
      // somebody is about to make up their mind, or will come by: out of their sight
      if (worry) {
        if (refuge >= 0 && refuge !== here && risk[refuge] < 4) { const steps = sneak((c) => c === refuge, true); if (steps && steps.length && steps.length < 40) { waited++; return soft(walk(steps)); } }
        for (const most of [0, 3, 7]) { if (most >= mine) break; const steps = sneak((c) => risk[c] <= most, true); if (steps && steps.length && steps.length < 30) { waited++; refuge = steps[steps.length - 1]; return soft(walk(steps)); } }
      } refuge = -1;
      if (o[S.vault] && go[2] === ACT.interact) { const near = folk.some((q) => q.kind !== CAMERA && dist(q) < 230); return [0, near || o[S.shaken] > 0.7 ? SNEAK : 0, ACT.interact]; }
      if (!nav.blocked) {
        // a baton or a stun gun on the floor nearby is worth the few steps
        if (H.arm && !o[S.baton] && !o[S.stun] && !go[2]) for (let i = 0, k = F.arms.at; i < F.arms.rows && o[k]; i++, k += F.arms.cols) { const u = X + o[k + 1] * VIEW, v = Y + o[k + 2] * VIEW; if (Exact.hypot(u - X, v - Y) > 150) break; const steps = sneak((c) => { const [x, y] = spot(c); return Exact.hypot(u - x, v - y) < 11; }, true); if (steps && steps.length && steps.length < 24 && steps.every((c) => risk[c] < 3)) return soft(walk(steps)); }
        waited = Math.max(0, waited - 0.5); return go[0] && !go[1] && !go[2] ? soft(go[0]) : go;
      }
      waited++; const near = folk.filter((q) => q.kind !== CAMERA && now - q.t < 5).sort((a, b) => dist(a) - dist(b)), q = near[0];
      // a camera in the way, and nothing but the camera: its eye goes out for a while
      if (H.pulse && o[S.pulse] && waited > 12 && !near.length && folk.some((c) => c.kind === CAMERA && dist(c) < 225)) return [0, 0, ACT.pulse];
      if (!q) return [0, 0, 0];
      const dx = q.x - X, dy = q.y - Y, d = Exact.hypot(dx, dy) || 1, turned = -(dx * q.cx + dy * q.cy) / d; // 1: they look at it, -1: their back is turned
      // a lone guard with their back turned, and nobody to see it
      if (H.stalk && q.kind === GUARD && o[S.patches] && near.length === 1 && turned < -0.5 && d < 130 && Exact.hypot(q.vx, q.vy) < 60) return [toward(dx, dy), d < H.ears + 10 ? SNEAK : 0, 0];
      // a coin for them to go and look at, away from here
      const many = near.length > 1 || Exact.hypot(q.vx, q.vy) < 15, phone = H.ringer && o[S.ringer] && (many || !o[S.coin]) && waited > 30, coin = H.coin && o[S.coin] && q.kind === GUARD && waited > 20;
      if ((phone || coin) && now - thrown > (phone ? 130 : 80) && d < 190) {
        const m = aim(phone ? 140 : 200, (x, y, r) => { const u = x - q.x, v = y - q.y, e = Exact.hypot(u, v) || 1; return e < 170 ? (u * dx + v * dy) / (e * d) + r / 400 : 0; }); // to land behind them
        if (m) { thrown = now; return [m, 0, phone ? ACT.ringer : ACT.coin]; }
      }
      return [0, 0, 0];
    };
    // in a locker with nobody after it: until whoever comes by has gone
    const lurk = () => { inside++; meet(); return inside < 8 || (inside < H.stay && coming(150)); };
    return { make, calm, lurk, lose };
  };
}
