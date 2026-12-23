// The new game's shell rules: slider, codes, storage, clock and controls.
import test from 'node:test';
import assert from 'node:assert/strict';
import { memory } from './heist-stub.js';
import { DT } from '../src/heist/contract.js';
import { FEEL, dialColor, feel, formatDifficulty, fromFraction, snapDifficulty, suggest } from '../src/heist/shell/dial.js';
import { missionCode, missionLink, readMission, readSeed, seedCode } from '../src/heist/shell/share.js';
import { Store } from '../src/heist/shell/store.js';
import { BlendedView, FixedLoop, blendAngle } from '../src/heist/shell/loop.js';
import { Input, actionOf, stick } from '../src/heist/shell/input.js';
import { REACH, toSim } from '../src/heist/shell/parts.js';
import { textWidth, wrap } from '../src/heist/shell/font.js';
import { Threat } from '../src/heist/shell/threat.js';
import { News } from '../src/heist/shell/hud.js';

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);

test('the slider runs 1 to 6 in tenths and never leaves the track', () => {
  assert.equal(snapDifficulty(0), 1); assert.equal(snapDifficulty(9), 6); assert.equal(snapDifficulty(3.4499), 3.4);
  const seen = new Set(); for (let i = 0; i <= 500; i++) seen.add(fromFraction(i / 500));
  assert.equal(seen.size, 51); for (const d of seen) assert.equal(formatDifficulty(d), d.toFixed(1));
  for (let i = 1; i < FEEL.length; i++) assert.ok(FEEL[i][0] > FEEL[i - 1][0]);
  assert.equal(feel(1).headline, FEEL[0][1]); assert.equal(feel(6).headline, FEEL.at(-1)[1]); assert.equal(feel(3.5).headline, 'They talk to each other');
  for (const f of [-1, 0, 0.3, 0.72, 1, 2]) assert.match(dialColor(f), /^#[0-9a-f]{6}$/);
});
test('the game suggests one step, and only when it has a reason', () => {
  const won = { won: true, spotted: 2 }, clean = { won: true, spotted: 0 }, lost = { won: false, spotted: 4 };
  assert.equal(suggest(3, []), null); assert.equal(suggest(3, [lost]), null); assert.equal(suggest(3, [won]).to, 3.2); assert.equal(suggest(3, [clean]).to, 3.5);
  assert.equal(suggest(3, [lost, lost, lost]).to, 2.5); assert.equal(suggest(6, [clean]), null); assert.equal(suggest(1, [lost, lost, lost]), null);
});
test('a code carries the building and its difficulty, and survives sloppy typing', () => {
  for (const seed of [0, 1, 5, 123456789, 32 ** 6 - 1]) for (const difficulty of [1, 2.7, 6]) {
    const m = { seed, difficulty };
    assert.deepEqual(readMission(missionCode(m)), m); assert.deepEqual(readMission(missionLink('https://x.test/', m, true)), m);
    assert.deepEqual(readMission(` ${missionCode(m).toLowerCase()} `), m);
  }
  assert.equal(readSeed('OIL'), readSeed('011')); assert.equal(seedCode(readSeed('K7QMZP')), 'K7QMZP');
  assert.deepEqual(readMission('K7QMZP'), { seed: readSeed('K7QMZP'), difficulty: null });
  for (const bad of ['', '   ', 'hello world', '3.4-', '7-ABC', '../../etc', '<b>', 'K7QMZPX', null, undefined, '?b=%E0%A4%A']) assert.equal(readMission(bad), null, String(bad));
});
test('preferences and bests are kept, and broken storage is harmless', () => {
  const disk = memory(), s = new Store(disk); s.set('difficulty', 4.2);
  assert.deepEqual(s.record('a', { won: true, score: 100, time: 50, difficulty: 4, spotted: 0 }), { first: true, score: true, time: true });
  assert.deepEqual(s.record('a', { won: true, score: 90, time: 40, difficulty: 4, spotted: 1 }), { first: false, score: false, time: true });
  assert.deepEqual(new Store(disk).best('a'), { score: 100, time: 40 }); assert.equal(new Store(disk).get('difficulty'), 4.2);
  s.record('b', { won: false, score: 999, time: 1, difficulty: 4, spotted: 9 }); assert.equal(s.best('b'), null);
  for (let i = 0; i < 260; i++) s.record(`c${i}`, { won: true, score: i, time: 9, difficulty: 1, spotted: 0 });
  assert.ok(Object.keys(s.get('best')).length <= 200); assert.equal(s.get('history').length, 12);
  for (const junk of ['{', '[]', 'null', '{"difficulty":"x","history":{},"hints":[]}']) { const t = new Store({ getItem: () => junk, setItem() { throw new Error('full'); } }); assert.equal(t.get('difficulty'), 3); assert.ok(Array.isArray(t.get('history'))); t.set('sound', false); assert.equal(t.get('sound'), false); }
});
test('the game keeps 60 ticks a second on any screen', () => {
  for (const hz of [30, 50, 60, 75, 120, 144, 240]) { const loop = new FixedLoop(); let n = 0; for (let i = 0; i < hz * 10; i++) { const a = loop.advance(1 / hz, () => { n++; }); assert.ok(a >= 0 && a <= 1); } assert.ok(Math.abs(n - 600) <= 1, `${hz} Hz gave ${n}`); assert.equal(loop.dropped, 0); }
  const slow = new FixedLoop(); let n = 0; slow.advance(3, () => { n++; }); assert.ok(n <= 6); // a long hitch slows the game, it doesn't lurch
  const fast = new FixedLoop(); n = 0; for (let i = 0; i < 60; i++) fast.advance(1 / 60, () => { n++; }, 4); assert.ok(Math.abs(n - 240) <= 1);
  const stop = new FixedLoop(); n = 0; stop.advance(0.08, () => ++n < 2); assert.equal(n, 2); assert.equal(stop.left, 0);
});
test('people glide between ticks, turn the short way and never smear across a jump', () => {
  near(blendAngle(3, -3, 0.5), Math.PI, 0.001); near(blendAngle(0, 1, 0.25), 0.25);
  const sim = { player: { x: 0, y: 0, facing: 0, hp: 3 }, actors: [{ id: 7, x: 10, y: 10, facing: 0 }], tick: 4 }, v = new BlendedView(sim);
  v.remember(); sim.player.x = 4; sim.actors[0].y = 500; const s = v.at(0.5);
  near(s.player.x, 2); assert.equal(s.player.hp, 3); assert.equal(s.actors[0].y, 500); assert.equal(s.tick, 4); assert.equal(sim.player.x, 4);
});
test('keyboard: a tap between ticks still counts, once, and diagonals are no faster', () => {
  const i = new Input(); i.key('KeyE', true); i.key('KeyE', false); assert.equal(i.sample().interact, true); assert.equal(i.sample().interact, false);
  i.key('KeyW', true); i.key('KeyD', true); let s = i.sample(); near(Math.hypot(s.moveX, s.moveY), 1); assert.ok(s.moveY < 0 && s.moveX > 0);
  i.key('ShiftLeft', true); assert.equal(i.sample().sneak, true); i.key('ShiftLeft', false); assert.equal(i.sample().sneak, false);
  i.key('KeyQ', true); assert.equal(i.sample({ tool: 'coin' }).tool, 'coin'); assert.equal(i.sample({ tool: 'coin' }).tool, null);
  i.sneakToggle = true; i.key('KeyC', true); i.key('KeyC', false); assert.equal(i.sample().sneak, true); i.key('KeyC', true); assert.equal(i.sample().sneak, false);
  i.clear(); s = i.sample(); assert.equal(s.moveX, 0); assert.equal(s.moveY, 0);
  i.key('Tab', true); i.key('Digit2', true); assert.deepEqual(i.takeCommands(), ['map', 'slot2']); assert.deepEqual(i.takeCommands(), []); assert.equal(actionOf('F5'), null);
});
const pad = (axes = [0, 0, 0, 0], down = []) => ({ connected: true, axes, buttons: Array.from({ length: 17 }, (_, b) => ({ pressed: down.includes(b), value: down.includes(b) ? 1 : 0 })) });
test('gamepad: small drift is ignored, a gentle push sneaks, menu presses do not leak into the run', () => {
  assert.equal(stick(0.15, 0.1).m, 0); assert.equal(stick(0, 1).m, 1);
  const i = new Input(); i.poll([null, pad([0.5, 0, 0, 0])], DT, false); let s = i.sample(); assert.ok(s.moveX > 0.99 && s.sneak);
  i.poll([pad([1, 0, 0, 0])], DT, false); s = i.sample(); assert.equal(s.sneak, false);
  const j = new Input(); assert.deepEqual(j.poll([pad([0, 0, 0, 0], [0])], DT, true), ['accept']); assert.deepEqual(j.poll([pad([0, 0, 0, 0], [0])], DT, true), []);
  j.poll([pad([0, 0, 0, 0], [0])], DT, false); assert.equal(j.sample().dash, false); j.poll([pad()], DT, false); j.poll([pad([0, 0, 0, 0], [0])], DT, false); assert.equal(j.sample().dash, true);
  let steps = 0; const k = new Input(); for (let n = 0; n < 60; n++) steps += k.poll([pad([1, 0, 0, 0])], DT, true).length; assert.ok(steps > 5 && steps < 14, `${steps}`);
  j.poll([], DT, false); assert.equal(j.sample().moveX, 0);
});
test('touch: the stick appears under the thumb, follows it and lets go cleanly', () => {
  const i = new Input(); i.touchStart(1, 50, 200, null, 26); i.touchMove(1, 150, 200); let s = i.sample(); assert.ok(s.moveX > 0.99); assert.equal(s.sneak, false);
  i.touchMove(1, 140, 200); assert.ok(i.sample().moveX > 0); i.touchMove(1, 100, 200); assert.ok(i.sample().moveX < 0); // turning back is quick
  i.touchStart(2, 300, 200, 'interact'); assert.equal(i.sample().interact, true); assert.equal(i.sample().interact, true); i.touchEnd(2); assert.equal(i.sample().interact, false);
  i.touchEnd(1); assert.equal(i.sample().moveX, 0);
});
test('aim reaches the game as a spot on the floor', () => {
  const sim = { player: { x: 100, y: 50 } }, s = toSim(sim, { aimX: 1, aimY: 0 }); assert.equal(s.aimX, 100 + REACH); assert.equal(s.aimY, 50);
  const none = toSim(sim, { aimX: 0, aimY: 0 }); assert.equal(none.aimX, 0); assert.equal(none.aimY, 0);
});
test('words wrap inside the width they were given', () => { for (const w of [40, 80, 160]) for (const [, a, b] of FEEL) for (const line of wrap(`${a}. ${b}`, w)) assert.ok(textWidth(line) <= w || !line.includes(' '), line); });

test('a raised baton shows the ground it will cover, filling until it falls', () => {
  const full = [], rects = []; let alpha = 1; const ctx = { save() {}, restore() {}, setTransform() {}, set globalAlpha(v) { alpha = v; }, get globalAlpha() { return alpha; }, fillRect: (x, y, w, h) => { assert.ok([x, y, w, h].every(Number.isFinite)); rects.push([x, y]); if (alpha === 0.5) full.push(x); } };
  const place = Object.assign((x, y) => ({ x, y }), { zoom: 1 }), a = { id: 4, x: 100, y: 100, facing: 0, pose: 'windup', until: 30 }, sim = { tick: 0, actors: [a], player: { x: 130, y: 100 } }, t = new Threat(), news = new News();
  const events = [{ type: 'spot', id: 4 }, { type: 'windup', id: 4 }]; t.read(events); news.read(events, {}); assert.match(news.now.text, /^Seen!/);
  t.world(ctx, sim, place, 0.05); const early = full.length; assert.ok(rects.length > 100 && rects.every(([x]) => x > 100)); full.length = 0; t.world(ctx, sim, place, 0.4); assert.ok(early > 0 && full.length > early * 1.5, `${early} then ${full.length}`);
  a.pose = 'strike'; for (let i = 0; i < 20; i++) t.world(ctx, sim, place, 1 / 60); rects.length = 0; t.world(ctx, sim, place, 1 / 60); assert.equal(rects.length, 0);
});
