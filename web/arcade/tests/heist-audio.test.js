import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EVENTS } from '../src/heist/contract.js';
import { sampleLevel } from '../src/heist/sample-level.js';
import { HeistAudio } from '../src/heist/audio/index.js';
import { RECIPES, renderClip, variantsOf } from '../src/heist/audio/bank.js';
import { Core, HEARD } from '../src/heist/audio/core.js';
import { Life } from '../src/heist/audio/life.js';
import { Score } from '../src/heist/audio/score.js';

const SR = 24000; // half the usual rate keeps this quick; nothing here depends on it
const shelf = new Map();
function engine(theme = 'skyline') {
  const core = new Core(SR).use(new Life()).use(new Score());
  const clip = core.clip.bind(core);
  core.clip = (name) => { // clips are drawn when first asked for, and shared between tests
    if (!core.clips.get(name)?.length) for (let v = 0; v < variantsOf(name); v++) { const key = `${name}#${v}`; if (!shelf.has(key)) shelf.set(key, renderClip(name, v, SR)); core.add(shelf.get(key)); }
    return clip(name);
  };
  core.setLevel({ ...sampleLevel(1, 3), theme }); return core;
}
const actor = (o = {}) => ({ id: 7, kind: 'guard', x: 330, y: 760, vx: 0, vy: 0, pose: 'idle', mood: 'calm', awareness: 0, sees: false, ...o });
const view = (o = {}) => ({ x: 250, y: 760, player: { x: 250, y: 760, vx: 0, vy: 0, pose: 'idle', energy: 1, health: 1, hidden: false }, phase: 0, since: 0, outcome: null, time: 0, doors: null, actors: [actor()], ...o });
function run(core, seconds, { state = () => view(), events = [] } = {}) {
  const n = Math.ceil((seconds * SR) / 128), L = new Float32Array(n * 128), R = new Float32Array(n * 128); let next = 0, k = 0;
  for (let b = 0; b < n; b++) { const t = (b * 128) / SR; if (t >= next) { core.state(state(t)); next += 1 / 30; } while (k < events.length && events[k][0] <= t) core.event(events[k++][1], { x: 250, y: 760 }); core.process(L, R, b * 128); }
  return { L, R };
}
const peak = (...lists) => { let p = 0; for (const x of lists) for (const v of x) { if (!Number.isFinite(v)) return NaN; p = Math.max(p, Math.abs(v)); } return p; };
const energy = (x, a = 0, b = x.length) => { let e = 0; for (let i = a; i < b; i++) e += x[i] * x[i]; return e / (b - a); };

test('every event in the contract is heard', () => {
  assert.deepEqual(EVENTS.filter((e) => !HEARD.includes(e)), []);
  for (const type of EVENTS) {
    const core = engine(); core.state(view()); core.mix.voices.forEach((v) => { v.on = false; });
    core.event({ type, x: 330, y: 760, id: 7, progress: 0.5, phase: 2, text: 'hm?', loud: 0.5 }, { x: 250, y: 760 });
    assert.ok(core.mix.voices.some((v) => v.on && v.tl + v.tr > 0.002), `${type} makes a sound`);
  }
});

test('clips are finite, unclipped, and the same every time', () => {
  const names = Object.keys(RECIPES).filter((n, i) => i % 6 === 0);
  for (const name of names) {
    const a = renderClip(name, 0, SR), b = renderClip(name, 0, SR); const p = peak(a.L, a.R || []);
    assert.ok(p > 0.005 && p <= 0.97, `${name} peaks at ${p}`); assert.deepEqual(a.L, b.L, name);
  }
});

test('a crowded alarm never clips and repeats exactly', () => {
  const events = []; for (let i = 0; i < 90; i++) events.push([i * 0.03, { type: EVENTS[(i * 7) % EVENTS.length], x: 200 + (i % 9) * 20, y: 760, id: 7, phase: 3, progress: 0.4 }]);
  const state = () => view({ phase: 3, actors: [actor({ mood: 'hunting', awareness: 1, sees: true, vx: 120, pose: 'run' })] });
  const a = run(engine(), 3.2, { state, events: events.map((e) => [...e]) }), b = run(engine(), 3.2, { state, events });
  const p = peak(a.L, a.R); assert.ok(p > 0.1 && p <= 0.9, `peak ${p}`); assert.deepEqual(a.L, b.L); assert.deepEqual(a.R, b.R);
});

test('walls and doors muffle, and sound comes from the right side', () => {
  const near = engine(), step = (core, x, y) => { core.space.listen(420, 768); core.space.stale = true; for (let i = 0; i < 50; i++) core.space.work(4000); return { ...core.space.hear(x, y, {}) }; };
  const shut = step(near, 620, 768); near.space.setDoor(2, true); const open = step(near, 620, 768);
  assert.ok(open.gain > shut.gain * 1.8 && open.cut > shut.cut * 1.5); assert.ok(open.pan > 0.2); assert.ok(open.itd > 0, 'the far ear hears it later');
});

test('calm is quiet, and quiet stops when the game does', () => {
  const core = engine(), a = run(core, 4); const still = { L: new Float32Array(SR * 4 - ((SR * 4) % 128)), R: new Float32Array(SR * 4 - ((SR * 4) % 128)) };
  for (let i = 0; i + 128 <= still.L.length; i += 128) core.process(still.L, still.R, i); // no state arrives: paused or closed
  assert.ok(peak(a.L, a.R) < 0.5); assert.ok(energy(still.L, still.L.length - SR) < energy(a.L, SR) * 0.6);
});

test('the client is harmless without audio', async () => {
  const audio = new HeistAudio(); await audio.unlock(); const level = sampleLevel(1, 3);
  audio.start(level); audio.ingest([{ type: 'step', x: 1, y: 2 }], { x: 0, y: 0 }); audio.update(1 / 60, { player: { x: 0, y: 0 }, actors: [], doors: level.doors, alarm: { phase: 0, t: 0 }, outcome: null });
  audio.ui('select'); audio.setVolumes(0.5, 0.5); audio.setEnabled(false); audio.pause(true); audio.stop(); audio.close();
});

test('the source links with the build: plain imports, no regexes that look like comments', () => {
  for (const f of ['index', 'worklet', 'core', 'mixer', 'space', 'dsp', 'bank', 'foley', 'signals', 'voice', 'beds', 'life', 'instruments', 'score']) {
    const code = readFileSync(new URL(`../src/heist/audio/${f}.js`, import.meta.url), 'utf8');
    assert.doesNotMatch(code, /export default|export \{|import \*|Math\.random|Date\.now/, f);
  }
});

test('the music climbs with the scene, holds its breath at the vault and stops with the game', async () => {
  const { Score } = await import('../src/heist/audio/score.js'); const { INSTRUMENTS } = await import('../src/heist/audio/instruments.js'); const { KEYS } = await import('../src/heist/audio/core.js');
  for (const theme of Object.keys(KEYS)) {
    let t = 0; const played = [], held = new Set(); const buses = Object.fromEntries(['pad', 'low', 'keys', 'lead', 'drums', 'tense'].map((n) => [n, {}]));
    const mix = { buses, brightness: () => 1, duck() {}, play(clip, o) { assert.ok(Number.isFinite(o.gain) && Number.isFinite(o.rate) && o.delay >= 0, `${theme} ${clip.n}`); if (clip.r.gap) assert.ok(Math.abs(Math.log2(o.rate) * 12) <= clip.r.gap / 2 + 0.01, 'bent no further than to the next drawn note'); const v = { on: true, life: 1, stop() { this.on = false; held.delete(this); } }; if (clip.r.held) held.add(v); played.push([t, o.bus, clip.n]); return v; } };
    const asked = new Set(), core = { theme, key: KEYS[theme], sr: 48000, tension: 0, volumes: { music: 0.8 }, quiet: 0, space: {}, over: null, mix, need: (names) => names.forEach((n) => asked.add(n)), clip: (n) => { const r = INSTRUMENTS[n.split('@')[0]]; assert.ok(r, n); return { n, r }; } };
    const score = new Score(); score.core = core; score.setLevel({ seed: 3 }); const run = (seconds) => { const from = played.length; for (const end = t + seconds; t < end; t += 128 / 48000) score.tick(128 / 48000); return played.slice(from); };
    const calm = run(60), rate = (list, s) => list.length / s; assert.equal(score.level, 0); assert.ok(rate(calm, 60) > 0.3 && rate(calm, 60) < 5, `${theme} calm ${rate(calm, 60)}`);
    core.tension = 0.3; run(1.2); assert.equal(score.level, 1); const wary = run(20); core.tension = 0.5; run(1.2); assert.equal(score.level, 2); const hunted = run(20);
    core.tension = 0.9; run(0.8); assert.equal(score.level, 3, 'a chase is heard within a beat'); const chase = run(20); assert.ok(rate(calm, 60) < rate(wary, 20) && rate(wary, 20) < rate(hunted, 20) && rate(hunted, 20) < rate(chase, 20), theme);
    core.tension = 0; run(5); assert.equal(score.level, 0, 'calm again once the bar is out');
    score.event({ type: 'vault_open' }); const hush = run(1.6); assert.ok(hush.length <= 1 && hush.every((n) => n[2] === 'rise'), 'only the riser'); assert.ok(run(6).length > 60, 'then the way out');
    for (const [, , n] of played) assert.ok(asked.has(n), `${theme} never asked for ${n}`);
    core.over = 'escaped'; run(0.1); assert.equal(run(5).length, 0); assert.equal(held.size, 0, 'nothing left hanging');
  }
});
