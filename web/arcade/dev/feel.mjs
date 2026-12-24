// How the game answers the hand, in numbers. Three parts.
//   The thief: ticks from press to motion, the shape of a dash, how far it bends,
//   when the next thing may start, and what becomes of a press at a bad moment.
//   The guards: how much of what they do is walking, and how much is being
//   shoved, sliding or snapping. Measured in chases, near the thief.
//   (A swing on the move is drawn with walking legs, so it does not count as sliding.)
//   The cost of a tick.
//   node dev/feel.mjs [--src ../src/heist] [--d 2,3,4,5] [--n 12] [--json]
import { performance } from 'node:perf_hooks';
const opt = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : process.argv[i + 1] ?? true; };
const src = opt('src', new URL('../src/heist', import.meta.url).href), D = opt('d', '2,3,4,5').split(',').map(Number), N = +opt('n', 12);
const { HeistSim } = await import(src + '/sim/index.js'), { makeBot } = await import(src + '/sim/bots.js'), { generateLevel } = await import(src + '/level/index.js');
const none = { moveX: 0, moveY: 0, sneak: false, dash: false, interact: false, tool: null, aimX: 0, aimY: 0 }, on = (o) => ({ ...none, ...o });
const out = {}, H = Math.hypot, wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), deg = (r) => r * 180 / Math.PI;
const levels = new Map(), level = (s, d) => { const k = s + '@' + d; if (!levels.has(k)) levels.set(k, generateLevel(s, d)); return levels.get(k); };

// ------------------------------------------------ an empty floor, wide open
// The largest clear circle in a building whose furniture has been carried out.
const bare = (s) => ({ ...level(s, 3), props: [] });
function floor() {
  let best = null; for (let s = 1; s < 8; s++) { const sim = new HeistSim(bare(s), { difficulty: 3, seed: s, people: 0, cameras: 0 }), w = sim.world; for (let c = 0; c < sim.nav.length; c += 7) { if (!sim.nav[c]) continue; const x = (c % w.nw + 0.5) * 8, y = (((c / w.nw) | 0) + 0.5) * 8; let r = 400; for (let k = 0; k < 12; k++) { const a = k * Math.PI / 6; let q = 0; while (q < r && w.strideClear(sim.nav, x, y, x + Math.cos(a) * (q + 8), y + Math.sin(a) * (q + 8))) q += 8; r = Math.min(r, q); } if (!best || r > best.r) best = { r, x, y, s }; } }
  return best;
}
const F = floor(), empty = bare(F.s); const stage = () => { const sim = new HeistSim(empty, { difficulty: 3, seed: F.s, people: 0, cameras: 0 }); sim.actors.length = 0; for (let i = 0; i < 5; i++) sim.step(none); const p = sim.player; p.x = F.x - F.r * 0.8; p.y = F.y; p.vx = p.vy = 0; p.facing = 0; p.energy = 1; return sim; };
const run = (sim, n, f) => { const t = []; let ox = sim.player.x, oy = sim.player.y; for (let i = 0; i < n; i++) { sim.step(f(i, sim)); const p = sim.player; t.push({ i, v: H(p.x - ox, p.y - oy) * 60, dir: Math.atan2(p.y - oy, p.x - ox), x: p.x, y: p.y, pose: p.pose, facing: p.facing, dash: p.dash, energy: p.energy }); ox = p.x; oy = p.y; } return t; };
{
  const o = (out.thief = {}); o.room = F.r;
  let t = run(stage(), 40, () => on({ moveX: 1 })); o.walkTo90 = t.findIndex((q) => q.v > 100) + 1;
  { const sim = stage(); run(sim, 30, () => on({ moveX: 1 })); t = run(sim, 40, () => on({ moveX: -1 })); o.turnBack = t.findIndex((q) => Math.cos(q.dir) * q.v < -90) + 1; o.turnFacing = t.findIndex((q) => Math.cos(q.facing) < -0.9) + 1; }
  { const sim = stage(); run(sim, 30, () => on({ moveX: 1 })); t = run(sim, 40, () => none); o.stopTicks = t.findIndex((q) => q.v < 5) + 1; o.stopUnits = +(t[39].x - t[0].x).toFixed(1); }
  { const sim = stage(); run(sim, 30, () => on({ moveX: 1 })); t = run(sim, 50, (i) => on({ moveX: 1, dash: i === 0 })); o.dashCurve = t.slice(0, 40).map((q) => Math.round(q.v)); o.dashFirst = t.findIndex((q) => q.v > 250) + 1; o.dashUnits = +(t[23].x - t[0].x + t[0].v / 60).toFixed(0); o.dashMaxDrop = Math.max(...t.slice(1, 40).map((q, i) => t[i].v - q.v)).toFixed(0); }
  { const sim = stage(); run(sim, 30, () => on({ moveX: 1 })); t = run(sim, 40, (i) => on(i === 0 ? { moveX: 1, dash: true } : { moveY: 1 })); let last = 0; for (const q of t) if (q.pose === 'dash' || q.v > 200) last = q.i; o.bend = +deg(t[Math.max(0, last)].dir).toFixed(0); }
  { const sim = stage(); t = run(sim, 80, (i, s) => { s.player.energy = 1; return on({ moveX: Math.cos(i * 0.02), moveY: Math.sin(i * 0.02), dash: i % 2 === 0 }); }); const starts = []; for (let i = 1; i < t.length; i++) if (t[i].dash > t[i - 1].dash) starts.push(i); o.dashToDash = starts.length > 1 ? starts[1] - starts[0] : null; }
  // How far ahead of being allowed may a press be?
  { let k = 0; for (let e = 1; e < 40; e++) { const sim = stage(); let base = null; const at = (press) => { const q = stage(); let n = 0; const tr = run(q, 90, (i, s) => { s.player.energy = 1; return on({ moveX: 1, dash: i === 0 || i === press }); }); for (let i = 1; i < tr.length; i++) if (tr[i].dash > tr[i - 1].dash) n++; return n + (tr[0].dash > 0 ? 1 : 0); }; if (at(o.dashToDash - e) >= 2) k = e; else break; } o.early = k; }
  // Presses at a bad moment: dash asked for in mid-hold, just after a knock.
  { const sim = stage(), p = sim.player; p.stagger = 14; p.pose = 'stunned'; t = run(sim, 60, (i) => on({ moveX: 1, dash: i === 2 })); o.dashInStagger = t.findIndex((q) => q.dash > 0); }
  { const sim = stage(), p = sim.player, k = sim.objectives.find((q) => q.kind === 'key'); p.x = k.x + 0.01; p.y = k.y + 18; sim.world.resolve(p.x, p.y, 9, sim.shut, sim.pane); p.x = sim.world.px; p.y = sim.world.py; let got = -1; const from = [p.x, p.y]; t = run(sim, 60, (i) => on({ interact: true, moveY: 1, dash: i === 20 })); o.dashInHold = t.findIndex((q) => q.dash > 0); }
}

// ----------------------------------------------- people in a chase, up close
for (const d of D) {
  const o = (out['d' + d] = { ticks: 0 }), J = [], turn = [], acc = [], bunch = { near: 0, n: 0 }; let moon = 0, moving = 0, shove = 0, stopHard = 0, blows = 0, flick = 0, steps = 0, back = 0, slide = 0, stillT = 0, asked = 0, went = 0, lost = {}, wait = [];
  for (let s = 1; s <= N; s++) {
    const sim = new HeistSim(level(s, d), { difficulty: d, seed: s }), bot = makeBot(s % 2 ? 'person' : 'average', s); bot.reset(sim); const was = new Map(); let pend = null;
    while (!sim.done && sim.tick < 60 * 420) {
      const p = sim.player, i = bot.act(sim), pressed = i.dash && !p.usedDash, before = p.dash, why = p.stagger > 0 ? 'stagger' : p.holdKind ? 'hold' : p.dash > 0 ? 'dash' : p.recover > 0 ? 'recover' : p.energy < 0.34 ? 'tired' : p.carrying !== null ? 'carry' : p.hide >= 0 || p.duct ? 'hidden' : 'free';
      sim.step(i); if (pressed && why !== 'hidden') { asked++; pend = { t: sim.tick, why }; } if (pend && p.dash > before) { went++; wait.push(sim.tick - pend.t); pend = null; } else if (pend && sim.tick - pend.t > 14) { lost[pend.why] = (lost[pend.why] || 0) + 1; pend = null; }
      const hot = []; for (const a of sim.actors) {
        const q = was.get(a.id); was.set(a.id, { x: a.x, y: a.y, vx: a.vx, vy: a.vy, f: a.facing, pose: a.pose, poseT: a.poseT, step: a.step, mode: a.mode, sp: q ? H(a.x - q.x, a.y - q.y) * 60 : 0, h: q ? Math.atan2(a.y - q.y, a.x - q.x) : 0 });
        if (!q || a.gone || a.down || a.kind === 'drone') continue; if (a.mode !== 'pursue' && a.mode !== 'strike' && a.mode !== 'chase') continue; if (H(a.x - p.x, a.y - p.y) > 260) continue; hot.push(a);
        const dx = a.x - q.x, dy = a.y - q.y, sp = H(dx, dy) * 60, head = Math.atan2(dy, dx); o.ticks++;
        J.push(H(dx * 60 - q.sp * Math.cos(q.h), dy * 60 - q.sp * Math.sin(q.h))); // change of real speed in one tick
        shove += H(dx - a.vx / 60, dy - a.vy / 60) * 60 > 25 ? 1 : 0; // moved by something other than their legs
        if (sp > 40) { moving++; const e = Math.abs(wrap(head - a.facing)); if (e > 1.2) moon++; if (q.sp > 40) turn.push(Math.abs(wrap(head - q.h))); }
        if ((a.pose === 'stunned' || (a.pose === 'windup' && a.attack !== 'swing') || a.pose === 'point') && sp > 30) slide++; if (a.pose === 'stunned' || a.pose === 'windup' || a.pose === 'point') stillT++;
        if (q.mode === 'strike' && q.step === 1 && a.step === 3) { blows++; } if (a.pose !== q.pose && q.poseT < 6) flick++; if (q.sp > 200 && sp < 40) stopHard++;
      }
      for (let i1 = 0; i1 < hot.length; i1++) for (let j = i1 + 1; j < hot.length; j++) { bunch.n++; if (H(hot[i1].x - hot[j].x, hot[i1].y - hot[j].y) < 24) bunch.near++; }
    }
  }
  const pct = (l, q) => { l.sort((a, b) => a - b); return +(l[Math.floor(l.length * q)] ?? 0).toFixed(l === turn ? 3 : 0); }, sec = o.ticks / 60;
  Object.assign(o, { jerk50: pct(J, 0.5), jerk99: pct(J, 0.99), jumps: +(J.filter((v) => v > 90).length / sec).toFixed(2), turn99deg: +deg(pct(turn, 0.99)).toFixed(0), sharpTurns: +(turn.filter((v) => v > 0.5).length / sec).toFixed(2), sideways: +(100 * moon / moving).toFixed(1), shoved: +(100 * shove / o.ticks).toFixed(1), slides: +(100 * slide / (stillT || 1)).toFixed(1), deadStops: +(stopHard / (blows || 1)).toFixed(2), flicker: +(flick / sec).toFixed(2), bunched: +(100 * bunch.near / (bunch.n || 1)).toFixed(1), dashAsked: asked, dashWent: went, dashLost: lost, dashWait: +(wait.reduce((a, b) => a + b, 0) / (wait.length || 1)).toFixed(1) });
}
// ----------------------------------------------------------- cost of a tick
{
  const c = []; for (let r = 0; r < 5; r++) { let n = 0; const t0 = performance.now(); for (let s = 1; s <= 6; s++) { const sim = new HeistSim(level(s, 4), { difficulty: 4, seed: s }); for (let i = 0; i < 5000 && !sim.done; i++, n++) sim.step(on({ moveX: Math.cos(i / 40), moveY: Math.sin(i / 40), dash: i % 200 === 0 })); } c.push((performance.now() - t0) * 1000 / n); } out.cost = +Math.min(...c).toFixed(1);
}
if (opt('json', false)) console.log(JSON.stringify(out)); else console.dir(out, { depth: 5, breakLength: 200, maxArrayLength: 60 });
