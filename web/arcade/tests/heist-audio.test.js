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
  for (const f of ['index', 'worklet', 'core', 'mixer', 'space', 'dsp', 'bank', 'foley', 'signals', 'voice', 'beds', 'life', 'score']) {
    const code = readFileSync(new URL(`../src/heist/audio/${f}.js`, import.meta.url), 'utf8');
    assert.doesNotMatch(code, /export default|export \{|import \*|Math\.random|Date\.now/, f);
  }
});
