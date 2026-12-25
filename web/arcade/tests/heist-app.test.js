// The new game's flow, played through the same code the browser runs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Coach } from '../src/heist/shell/coach.js';
import { memory, stubContext } from './heist-stub.js';
import '../src/heist/shell/mind.js'; // both here at once, where the page fetches them
import '../src/heist/shell/brain.js';
import '../src/heist/shell/duel.js';
import '../src/heist/shell/net-runner.js';
import '../src/heist/shell/net-guards.js';
import { App } from '../src/heist/shell/app.js';
import { Store } from '../src/heist/shell/store.js';

const SIZES = { desktop: [1280, 720, 1], laptop: [1366, 768, 1], phone: [844 * 2, 390 * 2, 2], tall: [390 * 2, 844 * 2, 2], small: [640, 360, 1], narrow: [320 * 2, 568 * 2, 2], big: [2560, 1440, 1] };
function make([W, H, dpr] = SIZES.desktop, seed = 5, difficulty = 2) {
  const log = { heard: [], copied: [], urls: [], starts: 0, stops: 0 }, audio = { unlock() {}, setEnabled() {}, setVolumes() {}, ui: (n) => log.heard.push(n), start: (l) => { assert.ok(l.rooms.length); log.starts++; }, stop: () => log.stops++, pause() {}, ingest() {}, update() {} };
  const { ctx, calls } = stubContext(W, H), app = new App({ store: new Store(memory()), seed, audio, host: { copy: (t) => log.copied.push(t), setUrl: (u) => log.urls.push(u), link: () => 'https://x.test/' } });
  app.mission.difficulty = difficulty;
  const run = (s, pads = null) => { for (let i = 0; i < Math.max(1, Math.round(s * 60)); i++) app.frame(ctx, W, H, { dt: 1 / 60, dpr, pads }); };
  return { app, run, log, calls };
}
const watch = (app) => { app.press('watch'); app.press('go'); }; // from the title: who plays, and off they go
function fits(app, where) {
  const { ui } = app, list = ui.items;
  for (const i of list) { assert.ok(i.x >= -1 && i.y >= -1 && i.x + i.w <= ui.w + 1 && i.y + i.h <= ui.h + 1, `${where}: ${i.id} leaves the screen`); assert.ok(i.kind === 'touch' ? i.label !== undefined : i.label, `${where}: ${i.id} has no name`); }
  const solid = list.filter((i) => i.kind !== 'touch');
  for (const a of solid) for (const b of solid) if (a !== b) assert.ok(a.x + a.w <= b.x + 1 || b.x + b.w <= a.x + 1 || a.y + a.h <= b.y + 1 || b.y + b.h <= a.y + 1, `${where}: ${a.id} covers ${b.id}`);
}
for (const [name, size] of Object.entries(SIZES)) test(`every screen fits on ${name}`, () => {
  const { app, run, calls } = make(size); if (size[2] === 2) app.input.device = 'touch';
  run(0.4); fits(app, 'title');
  for (const s of ['settings', 'controls', 'code']) { app.press(s); run(0.1); assert.equal(app.screen, s); fits(app, s); app.press('back'); run(0.02); assert.equal(app.screen, 'title'); }
  app.press('play'); run(0.3); assert.equal(app.screen, 'play'); fits(app, 'play'); app.map = true; run(0.1); fits(app, 'map'); app.map = false; app.pause(); run(0.1); fits(app, 'pause');
  app.press('title'); run(0.1); app.press('watch'); run(0.5); assert.equal(app.screen, 'lineup'); for (const id of app.ui.items.map((i) => i.id).filter((i) => /^(runner|guards)-/.test(i))) { app.press(id); run(0.02); fits(app, id); } assert.ok(app.guards); app.press('runner-scout'); app.press('go'); run(0.2); fits(app, 'watch'); for (let i = 0; i < 3; i++) { app.press('follow'); run(0.1); } assert.ok(app.followed.name); fits(app, 'following'); app.press('sight'); run(0.1);
  app.finish(); run(3); fits(app, 'results after watching'); app.wasWatching = false; app.nudge = { to: 2.5, why: 'You got out.' }; run(0.1); fits(app, 'results after playing');
  assert.equal(calls.bad, 0, 'something was drawn at a broken position');
});
test('moving the slider changes the building, keeps the seed, and is remembered', () => {
  const { app, run, log } = make(); run(0.1); const before = app.attract; app.slide('difficulty', 5.23); assert.equal(app.mission.difficulty, 5.2); assert.equal(app.mission.seed, 5);
  run(1); assert.notEqual(app.attract, before); assert.equal(app.attract.level.difficulty ?? 5.2, 5.2); assert.equal(app.store.get('difficulty'), 5.2); assert.ok(log.heard.includes('slider'));
  const shown = app.attract.level; app.press('play'); assert.equal(app.run.level, shown); assert.equal(log.starts, 1);
});
test('a shared link opens that building, and can open straight into watching', () => {
  const { app, run, log } = make(); app.open('?b=4.1-K7QMZP&watch=1'); run(0.1); assert.ok(app.watching); assert.equal(app.mission.difficulty, 4.1);
  app.finish(); run(0.1); app.press('share'); assert.deepEqual(log.copied, ['https://x.test/?b=4.1-K7QMZP&watch=1']);
  const b = make(); b.app.open('?b=nonsense!'); assert.equal(b.app.screen, 'title'); assert.equal(b.app.mission.seed, 5);
});
test('codes can be typed; a wrong one says so and changes nothing', () => {
  const { app, run } = make(); app.press('code'); app.type('code-text', 'what?!'); app.press('code-go'); assert.ok(app.typedBad); assert.equal(app.screen, 'code');
  app.type('code-text', '1.5-ABC'); app.press('code-go'); run(0.1); assert.equal(app.screen, 'title'); assert.equal(app.mission.difficulty, 1.5);
});
test('pausing and the floor plan stop the clock; restart gives the same building at once', () => {
  const { app, run } = make(); run(0.1); app.press('play'); run(0.5); const t = app.run.sim.time; assert.ok(t > 0.3);
  app.pause(); run(1); assert.equal(app.run.sim.time, t); app.step('back'); assert.equal(app.screen, 'play'); app.map = true; run(1); assert.equal(app.run.sim.time, t);
  const old = app.run; app.input.key('KeyR', true); run(0.02); assert.notEqual(app.run, old); assert.equal(app.run.level, old.level); assert.ok(app.run.sim.time < 0.1);
});
test('the whole game can be steered with arrow keys and with a gamepad', () => {
  const { app, run } = make(); run(0.1); const seen = new Set(); for (let i = 0; i < 24; i++) { app.key(['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'ArrowLeft'][i % 5], true); run(0.02); seen.add(app.ui.focus); }
  assert.ok(seen.size >= 4, [...seen].join()); app.ui.focus = null; app.key('Enter', true); assert.equal(app.screen, 'play'); app.key('Escape', true); run(0.05); assert.equal(app.screen, 'pause');
  const g = make(), pad = (down, x = 0) => [{ connected: true, axes: [x, 0, 0, 0], buttons: Array.from({ length: 17 }, (_, b) => ({ pressed: down.includes(b), value: 0 })) }];
  g.run(0.1, pad([])); g.run(0.02, pad([0])); assert.equal(g.app.screen, 'play'); const x = g.app.run.sim.player.x; g.run(0.05, pad([])); g.run(0.6, pad([], -1)); assert.ok(g.app.run.sim.player.x < x - 10); g.run(0.02, pad([9])); g.run(0.02, pad([])); assert.equal(g.app.screen, 'pause');
});
test('a person can throw every tool, by key and by thumb', () => {
  for (const press of [(app) => { app.key('KeyQ', true); app.key('KeyQ', false); }, (app) => { app.input.touchStart(1, 0, 0, 'tool'); app.input.touchEnd(1); }]) {
    const { app, run } = make(); run(0.1); app.press('play'); run(0.3); const have = app.run.sim.player.tools;
    for (const [i, name] of ['coin', 'ringer', 'pulse'].entries()) { app.tool = i; const n = have[name]; assert.ok(n > 0); press(app); run(0.6); assert.equal(have[name], n - 1, `${name} never left the hand`); }
  }
});
// Pressed the way a person presses it: a key, the mouse, a thumb on the picture's own button, a gamepad.
const WAYS = {
  keys: { tool: (g) => { g.app.key('KeyQ', true); g.app.key('KeyQ', false); }, strike: (g) => { g.app.key('KeyF', true); g.app.key('KeyF', false); } },
  mouse: { tool: (g) => { g.app.input.press('tool', 'keys', true); }, strike: (g) => { g.app.input.press('strike', 'keys', true); } },
  touch: { tool: (g) => { g.app.input.touchStart(1, 0, 0, 'tool'); g.app.input.touchEnd(1); }, strike: (g) => { g.app.input.touchStart(1, 0, 0, 'strike'); g.app.input.touchEnd(1); } },
  pad: { tool: (g) => g.run(0.02, buttons(1)), strike: (g) => g.run(0.02, buttons(5)) },
};
const buttons = (...down) => [{ connected: true, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, (_, b) => ({ pressed: down.includes(b), value: 0 })) }];
for (const [way, hand] of Object.entries(WAYS)) test(`a person can throw every tool and use every weapon: ${way}`, () => {
  const g = make(SIZES.desktop, 5, 1), { app, run } = g, off = way === 'pad' ? buttons() : null; run(0.1, off); app.press('play'); run(0.3, off);
  const sim = app.run.sim, p = sim.player, have = p.tools, heard = [], react = app.react.bind(app); app.react = (events) => { for (const e of events) heard.push(e.kind === undefined ? e.type : `${e.type} ${e.kind}`, e.type); react(events); };
  for (const [i, t] of app.hud.tools.entries()) { have[t.name] = 2; app.tool = i; hand.tool(g); run(0.7, off); assert.equal(have[t.name], 1, `${t.name} never left the hand`); }
  assert.ok(sim.clouds.length && sim.puddles.length, 'smoke in the air and glue on the floor');
  const use = (weapon, ammo) => { p.weapon = weapon; p.ammo = ammo; p.stagger = 0; heard.length = 0; hand.strike(g); run(0.4, off); return heard; };
  assert.ok(use(null, 0).includes('swing')); assert.ok(use('baton', 4).includes('swing')); assert.ok(use('stun', 2).includes('zap')); assert.equal(p.ammo, 1, 'a dart gone');
});
test('taking over from the agent hands you the run where it stands', () => {
  const { app, run } = make(); watch(app); run(2); const p = app.run.sim.player, at = [p.x, p.y]; app.press('take'); run(0.02); assert.equal(app.watching, false); assert.ok(Math.hypot(p.x - at[0], p.y - at[1]) < 5); assert.ok(app.run.helped);
});
test('a watched run never touches your records, a played one does', () => {
  const { app, run } = make(); watch(app); run(0.1); app.finish(); assert.equal(app.store.get('runs'), 0);
  app.press('play-this'); run(0.1); app.finish(); assert.equal(app.store.get('runs'), 1); run(0.1); app.step('restart'); assert.equal(app.screen, 'play'); assert.equal(app.watching, false);
});
test('the same moves on the same building end the same way', () => {
  const play = () => { const { app, run } = make(SIZES.desktop, 77, 3); watch(app); run(12); const s = app.run.sim; return [s.player.x, s.player.y, s.score, ...s.actors.map((a) => a.x)]; };
  assert.deepEqual(play(), play());
});

test('tips for quiet moments step aside while somebody has you, and come back', () => {
  const kept = new Set(['move', 'sneak', 'hide', 'throw', 'map']), store = { seen: (id) => kept.has(id), remember: (id) => kept.add(id) }, coach = new Coach(store);
  const guard = { x: 60, y: 0, mode: 'routine', attackReach: 80 }, run = { stats: { dist: 200 }, sim: { player: { x: 0, y: 0 }, actors: [guard], hides: [], stats: {}, tick: 0 } }, h = { dark: true, watched: false, tools: [] };
  const go = (t) => { for (let i = 0; i < t * 10; i++) coach.update(0.1, run, h, {}); };
  go(1); assert.equal(coach.now?.id, 'dark');
  guard.mode = 'pursue'; go(0.1); assert.equal(coach.now, null); go(5); assert.equal(coach.now, null);
  guard.attack = 'baton'; guard.attackIn = 0.3; go(0.1); assert.equal(coach.now?.id, 'dash');
  guard.attack = null; guard.mode = 'routine'; h.watched = true; go(12); assert.equal(coach.now, null);
  h.watched = false; go(2); assert.equal(coach.now?.id, 'dark');
});

test('everything a hand can do has words on the picture and in the corner', () => {
  const text = (f) => readFileSync(new URL(`../src/heist/${f}`, import.meta.url), 'utf8'), kinds = new Set([...text('sim/runner.js').matchAll(/offer\('(\w+)'/g)].map((m) => m[1]).concat('stash', 'chute', 'seat', 'drop', 'key', 'vault'));
  assert.ok(kinds.size > 12); const marks = /const WORDS = \{[^}]*\}/.exec(text('render/marks.js'))[0]; for (const k of kinds) { assert.match(marks, new RegExp(`\\b${k}: '`), `${k} has no words over it`); assert.match(text('shell/parts.js'), new RegExp(`\\b${k}: \\['`), `${k} has no words in the corner`); }
});
