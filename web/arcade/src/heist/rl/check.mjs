// Proves the promises the training environment makes, on the game's real rules:
// node web/arcade/src/heist/rl/check.mjs [heist|sample] [test ...]
import { readFileSync } from 'node:fs';
import { DT, HZ, rng } from '../contract.js';
import { HeistBatch } from './batch.js';
import { ACTION_SIZES, HeistEnv, MASK_SIZE } from './env.js';
import { LAYOUT, MOVES, OBS_SIZE, slot } from './observe.js';
import { BOTS } from './bots.js';
import { Pilot, nightOf } from './pilot.js';
import { loadReplay, saveReplay } from './replay.js';
import { loadGame } from './source.js';
import { LADDER_TOP, difficultyOfRung, plan, rungOfDifficulty } from './tasks.js';
import * as V from './adapter.js';

const [want = 'heist', ...only] = process.argv.slice(2);
const game = await loadGame(want), bank = game.bank(64);
const RUNGS = [0, 0.5, 1.5, 2.2, 2.9, 3.5, 4, 5.5, 7, 9];
const make = (o = {}) => new HeistEnv({ Sim: game.Sim, bank, ...o });
const ok = (v, why) => { if (!v) throw new Error(why); };
const act = (R) => [R.int(ACTION_SIZES[0]), R.int(ACTION_SIZES[1]), R.int(ACTION_SIZES[2])];
// headings that hold for a while cover more ground than jitter
const roam = (R) => { let a = [0, 0, 0], n = 0; return () => { if (n-- <= 0) { n = 3 + R.int(12); a = act(R); } return a; }; };
const view = (e) => e.observe(new Float32Array(OBS_SIZE));
const same = (a, b) => a.length === b.length && a.every((v, i) => Object.is(v, b[i]) || v === b[i]);

const checks = {
  'the same setup and actions give the same run, whatever else ran before it'() {
    for (const rung of RUNGS) {
      const run = (warm) => { const e = make(); if (warm) { e.reset({ rung: 9, seed: 99 }); for (let i = 0; i < 40; i++) e.step(1 + (i % 8), 2, 1); } e.reset({ rung, seed: 41 }); const go = roam(rng(5)), log = [e.checksum()]; let ret = 0; for (let i = 0; i < 250 && !e.done; i++) { ret += e.step(...go()); log.push(e.checksum()); } return [log.join(), ret, view(e)]; };
      const a = run(false), b = run(true); ok(a[0] === b[0], `rung ${rung}: states differ`); ok(a[1] === b[1], `rung ${rung}: rewards differ`); ok(same(a[2], b[2]), `rung ${rung}: observations differ`);
    }
  },
  'different seeds give different runs'() {
    const seen = new Set(); for (let s = 0; s < 30; s++) { const e = make().reset({ rung: 4, seed: s }); for (let i = 0; i < 10; i++) e.step(0, 0, 0); seen.add(e.checksum()); } ok(seen.size > 27, `only ${seen.size} of 30 differ`);
  },
  'any moment can be saved and continued exactly'() {
    for (const rung of [1, 2.5, 4, 8]) {
      const a = make({ shaping: 'progress' }).reset({ rung, seed: 17 }), go = roam(rng(6)); for (let i = 0; i < 120 && !a.done; i++) a.step(...go());
      const file = JSON.parse(JSON.stringify(saveReplay(a))), b = loadReplay(make(), file); ok(same(view(a), view(b)), `rung ${rung}: the restored view differs`);
      for (let i = 0; i < 80 && !a.done; i++) { const x = go(), ra = a.step(...x), rb = b.step(...x); ok(ra === rb && a.checksum() === b.checksum(), `rung ${rung}: runs part ways ${i} decisions after restoring`); }
      ok(same(view(a), view(b)), `rung ${rung}: the views differ later on`);
      let caught = false; try { loadReplay(make(), { ...file, checksum: 'nope' }); } catch { caught = true; } ok(caught, 'a wrong recording was accepted');
    }
  },
  'every number is finite and within bounds'() {
    let worst = 0, at = '';
    for (const rung of RUNGS) for (let s = 0; s < 3; s++) { const e = make().reset({ rung, seed: 500 + s }), go = roam(rng(s)), o = new Float32Array(OBS_SIZE), m = new Uint8Array(MASK_SIZE); for (let i = 0; i < 150 && !e.done; i++) { ok(Number.isFinite(e.step(...go())), 'reward'); e.observe(o); e.mask(m); for (let k = 0; k < OBS_SIZE; k++) { const v = Math.abs(o[k]); ok(v <= 2, `rung ${rung}: number ${k} (${LAYOUT.findLast((l) => l.at <= k).name}) is ${o[k]}`); if (v > worst) { worst = v; at = LAYOUT.findLast((l) => l.at <= k).name; } } ok(m[0] && m[9] && m[12], 'the do-nothing choices must always be allowed'); } }
    return `largest ${worst.toFixed(2)} in ${at}`;
  },
  'once the vault is open, the way out leads to an exit that opens'() {
    let shut = 0, foreseen = 0;
    for (let s = 0; s < 36; s++) {
      const m = make().reset({ rung: 2.0001, seed: 4100 + s, options: { difficulty: 1 + (s % 6) } }).mission; m.remaining();
      ok(m.vault.done && m.next.kind === 'exit', 'no exit to go to'); ok(m.next.ready, `seed ${4100 + s}: the way leads to a shut exit`); if (m.exits.some((e) => !e.ready)) shut++;
      const { x, y } = m.vault, near = Math.min(...m.exits.filter((e) => e.ready).map((e) => m.span(e, x, y))); m.vault.done = false; m.remaining(); if (Math.abs(m.tail - near) < 60) foreseen++;
    }
    ok(foreseen > 33, `the way out was foreseen in only ${foreseen} of 36`); return `${shut} of 36 had a shut exit, ${foreseen} foreseen before the vault`;
  },
  // Move, turn and rename everyone the player can neither see, hear nor remember. If one number changes, something leaked.
  'nobody out of sight leaks into the observation'() {
    let moved = 0, looks = 0;
    for (const rung of [4, 6, 9]) for (let s = 0; s < 6; s++) {
      const e = make().reset({ rung, seed: 900 + s }), go = roam(rng(s + 3)), R = rng(s + 77);
      for (let i = 0; i < 160 && !e.done; i++) {
        e.step(...go()); if (i % 8) continue; const p = e.sim.player, geo = e.geo, before = view(e), keep = []; if (V.showsEveryone(e.sim)) continue; const ex = V.eyeX(e.sim), ey = V.eyeY(e.sim);
        for (const a of e.sim.actors) {
          if (V.isAway(a) || e.eyes.seen.has(a.id) || e.eyes.heard.has(a.id)) continue;
          for (let t = 0; t < 20; t++) { const x = R() * geo.w, y = R() * geo.h; if (Math.hypot(x - ex, y - ey) < 40 || (Math.hypot(x - ex, y - ey) < 470 && geo.clear(ex, ey, x, y))) continue; keep.push([a, { x: a.x, y: a.y, vx: a.vx, facing: a.facing, mood: a.mood }]); a.x = x; a.y = y; a.vx = 90; a.facing = R() * 6; a.mood = 'hunting'; moved++; break; }
        }
        e.eyes.look(); const after = view(e); for (const [a, was] of keep) Object.assign(a, was);
        const k = before.findIndex((v, j) => v !== after[j]); ok(k < 0, `rung ${rung} seed ${s} decision ${i}: number ${k} (${k < 0 ? '' : LAYOUT.findLast((l) => l.at <= k).name}) changed`); looks++;
      }
    }
    ok(moved > 200, `only ${moved} people were moved`); return `${moved} hidden people moved in ${looks} looks`;
  },
  // Two of them play the same night, but one looks at a building where everyone it does not know of has been put somewhere else. They must never differ.
  'the scripted expert knows only of people it has seen or heard'() {
    let moved = 0, ticks = 0;
    for (let s = 0; s < 4; s++) {
      const setup = plan({ rung: 5 + s, seed: 7100 + s }), { level } = bank.get(setup.levelSeed, setup.levelDifficulty), night = () => { const sim = new game.Sim(level, { difficulty: setup.difficulty, seed: setup.simSeed }); return [sim, new Pilot('expert').reset(sim, level)]; }, [A, a] = night(), [B, b] = night(), R = rng(s + 5), look = b.hand.look;
      b.hand.look = function () {
        const { eyes, geo } = b.env, ex = V.eyeX(B), ey = V.eyeY(B), keep = [];
        for (const p of B.actors) {
          const m = eyes.seen.get(p.id), h = eyes.heard.get(p.id); if (V.isAway(p) || (m && eyes.time - m.t < 0.6) || (h && eyes.time - h.t < 1.6)) continue;
          for (let t = 0; t < 6; t++) { const x = R() * geo.w, y = R() * geo.h; if (Math.hypot(x - ex, y - ey) < 60 || geo.clear(ex, ey, x, y)) continue; keep.push([p, { x: p.x, y: p.y, vx: p.vx, vy: p.vy, facing: p.facing }]); p.x = x; p.y = y; p.vx = 90; p.vy = -40; p.facing = R() * 6; moved++; break; }
        }
        look.call(this); for (const [p, was] of keep) Object.assign(p, was);
      };
      for (let t = 0; t < 60 * 45 && !A.done; t++) { const x = a.act(), y = b.act(); for (const k of Object.keys(x)) ok(x[k] === y[k], `night ${s}, ${(t / 60).toFixed(1)} s in: ${k} is ${x[k]} or ${y[k]}`); A.step(x); B.step(y); a.after(); b.after(); ticks++; }
    }
    return `${ticks} looks, ${Math.round(moved / ticks)} people elsewhere each time`;
  },
  'a thrown coin flies the way the agent moves'() {
    let n = 0; for (let s = 0; s < 6; s++) for (let m = 1; m < 9; m++) {
      const e = make().reset({ rung: 6, seed: 40 + s }), p = e.sim.player, d = MOVES[m]; p.tools.coin = 1; const x = p.x, y = p.y; e.step(m, 0, 2); const t = e.sim.things.at(-1); if (!t) continue;
      const u = t.x1 - t.x0, v = t.y1 - t.y0, l = Math.hypot(u, v); if (l < 20) continue; ok((u * d[0] + v * d[1]) / l > 0.98, `move ${m} threw it ${u.toFixed(0)}, ${v.toFixed(0)}`); n++;
    }
    ok(n > 10, `only ${n} throws`);
  },
  'potential shaping adds a constant, so it cannot change the best policy'() {
    for (const rung of [1, 2.6, 4]) for (const seed of [3, 4]) {
      const g = 0.99, a = make({ shaping: 'potential', gamma: g }).reset({ rung, seed }), first = a.potential, b = make().reset({ rung, seed }), go = roam(rng(seed)); let sum = 0, w = 1, i = 0;
      while (!a.done && i++ < 7000) { const x = go(); sum += w * (a.step(...x) - b.step(...x)); w *= g; } ok(a.done, 'the run did not end'); ok(Math.abs(sum + first) < 1e-6, `rung ${rung}: ${sum} is not ${-first}`);
    }
  },
  'episodes end for a stated reason, and only an outside limit truncates'() {
    const e = make().reset({ rung: 0, seed: 8 }); while (!e.done) e.step(0, 0, 0); ok(e.outcome === 'timeout' && !e.truncated && e.reward === 0, 'standing still must time out');
    const c = make({ maxDecisions: 12 }).reset({ rung: 4, seed: 8 }); for (let i = 0; i < 12; i++) c.step(0, 0, 0); ok(c.truncated && !c.done && c.summary().outcome === 'cut', 'maxDecisions must truncate');
  },
  'a batch plays exactly what single games play'() {
    const n = 6, o = { maxDecisions: 45 }, b = new HeistBatch({ Sim: game.Sim, bank, envs: n, seed: 3, rung: 3.5, ...o }), R = rng(12); b.rung[0] = 0; b.rung[1] = 2.4; b.reset(3);
    const solo = b.envs.map((x) => make(o).reset(x.setup)), acts = new Uint8Array(n * 3); let restarts = 0;
    for (let i = 0; i < 200; i++) {
      for (let k = 0; k < n; k++) acts.set(act(R), k * 3);
      const was = solo.map((s, k) => { s.step(acts[k * 3], acts[k * 3 + 1], acts[k * 3 + 2]); return s.reward; }), ends = b.step(acts);
      for (let k = 0; k < n; k++) { ok(b.reward[k] === Math.fround(was[k]), 'rewards differ'); if (solo[k].done || solo[k].truncated) { const end = ends.find((x) => x.env === k); ok(end && same(end.last, view(solo[k])), 'the last view is missing or wrong'); solo[k].reset(b.envs[k].setup); restarts++; } ok(same(b.obs.subarray(k * OBS_SIZE, (k + 1) * OBS_SIZE), view(solo[k])), 'views differ'); }
    }
    return `${restarts} restarts`;
  },
  'a game that the page steps plays exactly like training'() {
    let n = 0; for (const [d, seed, who] of [[1, 71, 'careful'], [3.3, 72, 'rusher'], [5, 73, 'careful']]) {
      const e = make().reset({ rung: rungOfDifficulty(d), seed }), bot = BOTS[who](5), sim = new game.Sim(e.level, { difficulty: d, seed: e.sim.seed }), p = new Pilot(BOTS[who](5)).reset(sim, e.level);
      while (!e.done && n < 9000) { e.step(...bot(e)); for (let t = 0; t < e.ticked; t++) { sim.step(p.act(sim)); p.after(); } ok(p.env.checksum() === e.checksum(), `${who} at ${d} drifted after ${e.decisions} decisions`); ok(same(p.seen, view(e)), 'the views differ'); n++; }
      ok(sim.done === e.sim.done && p.env.outcome === e.outcome, 'the endings differ');
    }
    // a recording plays on the page too, to the same ending
    const e = make().reset({ rung: rungOfDifficulty(2.4), seed: 77 }), bot = BOTS.careful(3); while (!e.done) e.step(...bot(e));
    const file = JSON.parse(JSON.stringify(saveReplay(e))), night = nightOf(file), sim = new game.Sim(bank.get(night.levelSeed, night.levelDifficulty).level, night.sim), p = new Pilot(file).reset(sim, e.level);
    while (!sim.done && sim.tick < 40000) { sim.step(p.act(sim)); p.after(); } ok(sim.outcome === e.outcome && p.env.checksum() === file.checksum, 'the recording ended somewhere else on the page');
    return `${n} decisions compared, and a recording`;
  },
  // Fast and heard, or slow and quiet: both must work from the action set, and the view must tell them apart.
  'the vault opens fast or quietly, and the agent can tell which'() {
    const S = (f, c) => slot(f, c), at = S('hands', 'interact would: vault'), left = S('hands', 'seconds left to hold, t / (t + 6)'), noise = S('self', 'noise I make'), secs = (v) => (6 * v) / (1 - v), out = [];
    for (let seed = 0; seed < 12 && out.length < 3; seed++) {
      const e = make().reset({ rung: 2.95, seed: 300 + seed }), bot = BOTS.walker(1); while (!e.done && !view(e)[at]) e.step(...bot(e)); if (e.done) continue;
      const here = saveReplay(e), open = (pace) => { const g = loadReplay(make(), here); let n = 0, loud = 0; g.step(0, pace, 0); const said = secs(view(g)[left]); while (!g.done && !g.mission.vault.done && n < 400) { g.step(0, pace, 1); loud = Math.max(loud, view(g)[noise]); n++; } return { n: n / 10, said, loud, done: g.mission.vault.done }; };
      const fast = open(0), quiet = open(1); ok(fast.done && quiet.done, 'the vault did not open');
      for (const r of [fast, quiet]) ok(Math.abs(r.n - r.said) < 0.35, `the view said ${r.said.toFixed(1)} s and it took ${r.n} s`);
      ok(quiet.n > fast.n * 1.5 && quiet.loud < fast.loud * 0.4, `quiet took ${quiet.n} s at ${quiet.loud.toFixed(2)}, fast ${fast.n} s at ${fast.loud.toFixed(2)}`); out.push([fast, quiet]);
    }
    ok(out.length === 3, 'too few vaults reached'); const [f, q] = out[0]; return `${f.n} s at noise ${f.loud.toFixed(2)}, or ${q.n} s at ${q.loud.toFixed(2)}`;
  },
  // Every blow shows first, and the agent has what it needs to answer: stand and be
  // hit, or dash as it lands and slip it.
  'a blow can be seen coming, and a dash at the right moment goes through it'() {
    const S = (f, c) => slot(f, c), can = S('self', 'can dash'), here = LAYOUT.find((l) => l.name === 'blows').at, k = S('people', 'present'), cols = LAYOUT.find((l) => l.name === 'people').cols, strike = S('people', 'about to strike') - k, soon = S('people', 'seconds until the blow') - k, dart = S('people', 'blow is a dart') - k;
    let stood = 0, hitStood = 0, hitDashed = 0, slipped = 0; const tell = [];
    for (let seed = 0; seed < 60 && stood < 24; seed++) {
      const e = make().reset({ rung: rungOfDifficulty(1 + (seed % 6)), seed: 4000 + seed }), bot = BOTS.walker(1); let told = 0;
      while (!e.done) {
        const o = view(e); let first = 9, n = 0, far = false; for (let i = 0; i < 8; i++) { const q = k + i * cols; if (o[q] && o[q + strike]) { n++; far ||= o[q + dart] > 0; first = Math.min(first, o[q + soon]); } }
        if (!n) told = 0; else told ||= first;
        if (n === 1 && !far && first <= 0.1 && o[can] && o[here] > 0.9) {
          const now = saveReplay(e), hp = e.sim.player.health, after = (m, pace) => { const g = loadReplay(make(), now), was = g.sim.stats.slips; g.step(m, pace, 0); g.step(0, 0, 0); if (!g.done) g.step(0, 0, 0); return [g.sim.player.health < hp ? 1 : 0, g.sim.stats.slips - was]; };
          tell.push(told); stood++; hitStood += after(0, 0)[0]; const a = after(1 + (stood % 8), 2); hitDashed += a[0]; slipped += a[1] ? 1 : 0; break;
        }
        e.step(...bot(e));
      }
    }
    ok(stood >= 12, `only ${stood} blows met`); ok(hitStood > stood * 0.6, `standing still was hit ${hitStood} of ${stood} times`); ok(hitDashed < stood * 0.2, `dashing was hit ${hitDashed} of ${stood} times`);
    return `standing still is hit ${hitStood} of ${stood} times, dashing ${hitDashed}; slipped ${slipped}; ${tell.sort((x, y) => x - y)[tell.length >> 1].toFixed(2)} s of warning`;
  },
  'the ladder is one smooth line and the dial sits on its top half'() {
    for (const d of [1, 2.3, 6]) ok(Math.abs(difficultyOfRung(rungOfDifficulty(d)) - d) < 1e-9, 'dial and rung disagree');
    ok(rungOfDifficulty(6) === LADDER_TOP, 'the top rung is difficulty 6');
    let last = 0; for (let t = 0; t <= 9.001; t += 0.05) { const p = plan({ rung: t, seed: 5 }); ok(p.difficulty >= 1 && p.difficulty <= 6 && p.people >= 0 && p.people <= 1, 'plan out of range'); if (t > 4) { ok(p.difficulty >= last, 'difficulty must climb'); last = p.difficulty; } }
  },
  'every episode dealt can be finished: a goal exists and can be walked to'() {
    let worst = 0; const n = game.name === 'heist' ? 12 : 4; for (const rung of RUNGS) for (let s = 0; s < n; s++) { const e = make().reset({ rung, seed: 2000 + s }); ok(e.tour > 0 && e.tour < 12000, `rung ${rung} seed ${s}: walking distance ${e.tour}`); const need = e.tour / 118 + e.required * 2; worst = Math.max(worst, need / e.limit); ok(need < e.limit, `rung ${rung} seed ${s}: ${need.toFixed(0)} s of walking in ${e.limit.toFixed(0)} s`); }
    return `at most ${(worst * 100).toFixed(0)}% of the clock is needed at walking pace`;
  },
  'an agent senses and decides with no maths that browsers round differently'() {
    // Chrome and Safari may disagree on the last digit of Math.sin and its kind, and over a night one digit becomes another night.
    const own = {}, loose = ['acos', 'asin', 'atan', 'atan2', 'cbrt', 'cos', 'cosh', 'exp', 'expm1', 'hypot', 'log', 'log10', 'log1p', 'log2', 'pow', 'random', 'sin', 'sinh', 'tan', 'tanh'], R = rng(3);
    const layer = (a, b) => { const w = new Uint8Array(4 * a * b); for (let i = 0; i < a * b; i++) { w[2 * i] = R.int(256); w[2 * i + 1] = 40 + R.int(12) + 128 * R.int(2); } return [{ shape: [a, b], f16: Buffer.from(w.subarray(0, 2 * a * b)).toString('base64') }, { shape: [b], f16: Buffer.alloc(2 * b).toString('base64') }]; };
    const green = { ghostline: 'heist-policy', obs: OBS_SIZE, heads: [...ACTION_SIZES], layers: [...layer(OBS_SIZE, 24), ...layer(24, MASK_SIZE)] };
    const night = (who) => { const { level } = bank.get(21, 3), sim = new game.Sim(level, { difficulty: 3, seed: 21 }), p = new Pilot(who).reset(sim, level); let n = 0; while (!sim.done && n++ < 5400) { sim.step(p.act()); p.after(); } ok(p.env.decisions > n / 7, `${p.env.decisions} decisions in ${n} ticks`); return n; };
    const strict = ['skilled', 'expert', green].map((who) => () => night(who)); let ticks = 0;
    if (game.name === 'heist') { for (const k of loose) { own[k] = Math[k]; Math[k] = () => { throw new Error(`Math.${k}: use Exact from level/exact.js or curves.js`); }; } try { for (const go of strict) ticks += go(); } finally { Object.assign(Math, own); } }
    // Rare lines may not run in these nights, so the text is read too. The power sign is the same loose maths.
    const odd = new RegExp(`Math\\.(${loose.join('|')})\\b|\\*\\*(?!/)`);
    for (const f of ['bots', 'curves', 'env', 'geom', 'mission', 'observe', 'pilot', 'policy', 'replay', 'tasks', 'teacher', 'ways', 'team/floor', 'team/know', 'team/mind', 'team/observe', 'team/options', 'team/rule']) for (const [i, line] of readFileSync(new URL(`${f}.js`, import.meta.url), 'utf8').split(/\r?\n/).entries()) ok(!odd.test(line.replace(/(^|\s)(\/\/|\/\*\*).*$/, '')), `${f}.js line ${i + 1}`);
    return ticks ? `three players, ${(ticks / HZ).toFixed(0)} seconds of play` : 'text only';
  },
};
let failed = 0; const t0 = performance.now();
for (const [name, run] of Object.entries(checks)) {
  if (only.length && !only.some((o) => name.includes(o))) continue;
  const t = performance.now(); let line; try { const note = run(); line = `ok    ${name}${note ? ` (${note})` : ''}`; } catch (e) { failed++; line = `FAIL  ${name}: ${e.message}`; if (process.env.TRACE) console.error(e.stack); }
  console.log(`${line} [${((performance.now() - t) / 1000).toFixed(1)} s]`);
}
console.log(`${failed ? `${failed} failed` : 'all passed'} on ${game.name} rules in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
process.exit(failed ? 1 : 0);
