// The way out: the night still ends the moment the runner touches it, and what
// is shown after that is a film. It plays for every kind of exit, changes
// nothing in the game, is heard, ends by itself, and any press ends it sooner.
import assert from 'node:assert/strict';
import test from 'node:test';
import { WAYS, wayOf } from '../src/heist/art/ways.js';
import { RIDES } from '../src/heist/art/rides.js';
import { RECIPES } from '../src/heist/audio/bank.js';
import { Core } from '../src/heist/audio/core.js';
import { generateLevel } from '../src/heist/level/index.js';
import { HeistRenderer } from '../src/heist/render/index.js';
import { HeistSim } from '../src/heist/sim/index.js';
import '../src/heist/shell/mind.js';
import '../src/heist/shell/brain.js';
import { App } from '../src/heist/shell/app.js';
import { Store } from '../src/heist/shell/store.js';
import { createCanvas, drawn } from './heist-art-canvas.js';
import { memory, stubContext } from './heist-stub.js';

// One building for every kind of exit: seed, and which of its exits.
const KINDS = { front: [13, 0], 'window-line': [9, 2], airlock: [7, 1], 'ice-tunnel': [4, 1], 'fire-escape': [16, 1], 'loading-dock': [18, 1], roof: [26, 1], 'side-street': [32, 1], 'garden-gate': [69, 1] };
const STILL = { moveX: 0, moveY: 0, sneak: 0, dash: 0, interact: 0, tool: null, aimX: 0, aimY: 0 }, W = 1280, H = 720, screen = createCanvas(W, H).getContext('2d');
// All keys and the vault in hand, one step from the door, with `hunt` guards behind.
function ready(sim, q, hunt = 0) {
  const G = sim.goal, p = sim.player, fx = Math.cos(q.facing), fy = Math.sin(q.facing); for (const e of sim.exits) e.open = true; G.keys = G.need; G.vault = G.exit = true; for (const o of sim.objectives) if (o.kind !== 'loot') o.taken = true;
  p.x = q.x - fx * (q.radius + 6); p.y = q.y - fy * (q.radius + 6); p.facing = q.facing; p.health = p.maxHealth ?? p.health;
  const near = sim.actors.filter((a) => a.kind === 'guard' || a.kind === 'captain').slice(0, hunt); for (const [i, a] of near.entries()) { a.x = q.x - fx * (90 + i * 14) - fy * (i - 1) * 26; a.y = q.y - fy * (90 + i * 14) + fx * (i - 1) * 26; a.mode = 'pursue'; a.facing = q.facing; } return { ...STILL, moveX: fx, moveY: fy };
}
const after = {}, picture = (sim) => JSON.stringify([sim.tick, sim.outcome, sim.player.x, sim.player.y, sim.player.pose, sim.player.facing, sim.actors.map((a) => [a.x, a.y, a.facing, a.pose, a.mood, a.say?.text ?? a.say, a.awareness]), sim.exits, sim.objectives.map((o) => o.taken), sim.shots.length, sim.doors.map((d) => d.open)]);

test('every kind of exit in the buildings has a way out of its own, with pictures and sounds', () => {
  const found = new Set(); for (let seed = 1; seed < 40; seed++) for (const e of generateLevel(seed, 3).exits) found.add(e.kind);
  for (const kind of found) assert.ok(WAYS[kind], `${kind} has no way out`); assert.deepEqual(Object.keys(KINDS).sort(), Object.keys(WAYS).sort());
  for (const { ride } of Object.values(WAYS)) { assert.ok(RIDES[ride], ride); assert.ok(RECIPES[`ride/${ride}/go`], `${ride} is not heard`); } assert.ok(wayOf('something new').ride, 'and one nobody has thought of still opens');
});

for (const [kind, [seed, index]] of Object.entries(KINDS)) test(`the getaway through a ${kind}`, () => {
  const level = generateLevel(seed, 3), sim = new HeistSim(level, { difficulty: 3, seed }), r = new HeistRenderer({ createCanvas }), q = sim.exits[index]; assert.equal(q.kind, kind); r.setLevel(level, sim);
  const show = (opts = {}) => { r.update(1 / 60, sim, opts); r.draw(screen, W, H, sim, opts); }; show(); assert.ok(!r.gate.length); assert.equal(r.gate.sim, null, 'nothing of it before the end');
  const go = ready(sim, q, 2); for (let i = 0; i < 60 && !sim.done; i++) { sim.step(go); r.ingest(sim.events, sim); if (!sim.done) show(); } const chased = sim.actors.filter((a) => a.mood === 'hunting' && Math.hypot(a.x - q.x, a.y - q.y) < 280).length; after[kind] = chased;
  assert.equal(sim.outcome, 'escaped', 'touching the open door ends the night'); const end = picture(sim), heard = [], where = []; let n = 0;
  while (n < 600 && (n === 0 || n / 60 < r.gate.length)) { const calls = drawn.calls; show(); n++; assert.ok(drawn.calls - calls > 20, 'a picture was missed'); heard.push(...r.gate.cues.splice(0)); if (r.gate.out) where.push([r.gate.who.x, r.gate.who.y]); }
  assert.equal(picture(sim), end, 'the film changed the game'); assert.ok(n / 60 > 2 && n / 60 < 5, `${(n / 60).toFixed(1)} seconds long`); assert.ok(where.length > 60, 'the eye follows them out');
  const said = heard.map((c) => c.text), first = (t) => said.indexOf(t); assert.equal(said.filter((t) => t === 'key').length, sim.goal.need, 'one key for every lock'); for (const [a, b] of [['key', 'turn'], ['turn', 'bolt'], ['bolt', 'burst'], ['burst', 'go'], ['go', 'slam']]) assert.ok(first(a) >= 0 && first(a) < first(b), `${a} before ${b}: ${said}`);
  assert.equal(new Set(heard.map((c) => c.id)).size, heard.length); assert.ok(heard.every((c) => c.type === 'getaway' && c.ride === WAYS[kind].ride && Number.isFinite(c.x + c.y))); if (r.gate.s.chase.size && [...r.gate.s.chase.values()][0].far > 6) { assert.ok(first('bang') > 0, 'and somebody is left at the door'); after.bang = 1; }
  // For somebody who asked for less movement the picture holds still.
  r.gate.reset(); const eye = []; for (let i = 0; i < 260; i++) { show({ reducedMotion: true }); if (r.gate.s?.t > 0.6) eye.push([r.cam.x, r.cam.y]); } const far = Math.max(...eye.map(([x, y]) => Math.hypot(x - eye[0][0], y - eye[0][1]))); assert.ok(far < 60, `the picture moved ${far.toFixed(0)}`); assert.equal(picture(sim), end);
});

test('in some of them guards were close enough to run at the shut door', () => { assert.ok(after.bang, JSON.stringify(after)); });
test('a night that ends in any other way has no getaway', () => {
  const level = generateLevel(13, 3), sim = new HeistSim(level, { difficulty: 3, seed: 13 }), r = new HeistRenderer({ createCanvas }); r.setLevel(level, sim); sim.end('caught'); for (let i = 0; i < 30; i++) { r.update(1 / 60, sim, {}); r.draw(screen, W, H, sim, {}); } assert.ok(!r.gate.length); assert.equal(r.gate.sim, null); assert.equal(r.gate.out, false);
});

function game(agent) {
  const heard = [], audio = { unlock() {}, setEnabled() {}, setVolumes() {}, ui() {}, start() {}, stop() {}, pause() {}, ingest: (e) => heard.push(...e.filter((q) => q.type === 'getaway' || q.type === 'escape').map((q) => q.text ?? q.type)), update() {} };
  const { ctx, calls } = stubContext(W, H), app = new App({ store: new Store(memory()), seed: 13, audio, host: { copy() {}, setUrl() {}, link: () => 'https://x.test/' } }); app.mission.difficulty = 3;
  const run = (s) => { for (let i = 0; i < Math.max(1, Math.round(s * 60)); i++) app.frame(ctx, W, H, { dt: 1 / 60, dpr: 1 }); }; run(0.1); if (agent) app.agentId = 'skilled'; app.start(!!agent); run(0.3); assert.equal(app.screen, 'play'); assert.ok(app.ready);
  const { sim } = app.run; sim.actors.forEach((a) => { a.gone = true; }); const go = ready(sim, sim.exits[0]); app.input.sample = () => go; if (agent) app.run.driver.act = () => go; for (let i = 0; i < 90 && !sim.done; i++) run(1 / 60); assert.equal(sim.outcome, 'escaped');
  const until = () => { let n = 0; while (app.screen === 'play' && n < 900) { run(1 / 60); n++; } return n / 60; }; return { app, run, heard, until, calls };
}
test('the results come when the runner is gone, and any fresh press brings them at once', () => {
  const whole = game(), long = whole.until(); assert.equal(whole.app.screen, 'results'); assert.ok(long > 2 && long < 5, `${long.toFixed(1)} seconds`); assert.ok(whole.heard.includes('later'), 'the winning tune is told to wait'); assert.ok(!whole.heard.includes('escape')); assert.ok(whole.heard.indexOf('key') < whole.heard.indexOf('burst')); whole.run(1); assert.equal(whole.calls.bad, 0);
  const early = game(); early.app.input.taps.add('go'); early.run(0.6); assert.equal(early.app.screen, 'play', 'a press from the chase does not skip it'); early.run(0.4); early.app.input.taps.add('go'); early.run(1 / 60); assert.equal(early.app.screen, 'results');
});
test('the getaway of an agent plays at the speed it is watched', () => {
  const one = game(true).until(), quick = game(true); quick.app.speed = 4; const four = quick.until(); assert.ok(one > 2, `${one}`); assert.ok(four < one * 0.45 && four > 0.5, `${four.toFixed(2)} against ${one.toFixed(2)}`);
});
test('every moment of it is heard, on every ride', () => {
  const SR = 24000, level = generateLevel(13, 3);
  for (const ride of Object.keys(RIDES)) for (const text of ['key', 'turn', 'bolt', 'burst', 'come', 'go', 'slam', 'bang']) {
    if (text === 'come' && !RECIPES[`ride/${ride}/come`]) continue; const asked = [], core = new Core(SR); core.need = () => {}; core.clip = (name) => { asked.push(name.split('@')[0].split('#')[0]); return null; }; core.level = level; core.setLevel?.(level);
    asked.length = 0; core.event({ type: 'getaway', text, ride, n: 0, seconds: 0.5, id: 1, x: 10, y: 10, loud: 1 }, { x: 10, y: 10 }); assert.ok(asked.length > 0 && asked.every((n) => RECIPES[n]), `${ride} ${text}: ${asked}`);
  }
});
