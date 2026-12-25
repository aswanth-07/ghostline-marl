// The figures and the furniture: everything the rules and the maps can name has
// a drawing of its own, in clean pixels.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Actors } from '../src/heist/art/actors.js';
import { BEASTS } from '../src/heist/art/beasts.js';
import { CAST } from '../src/heist/art/cast.js';
import { FLOORS } from '../src/heist/art/floors.js';
import { POSE } from '../src/heist/art/poses.js';
import { PROP_KINDS, propKind, propModel } from '../src/heist/art/props.js';
import { THEME_IDS, themeOf } from '../src/heist/art/themes.js';
import { ACTOR_KINDS, POSES } from '../src/heist/contract.js';
import { PROPS } from '../src/heist/level/catalog.js';
import { generateLevel } from '../src/heist/level/index.js';
import { createCanvas } from './heist-art-canvas.js';

const count = (px) => { let n = 0; for (const v of px) if (v) n++; return n; };
const clean = (px) => px.every((v) => v === 0 || v >>> 24 === 255);

test('every kind of person and machine has its own drawing', () => {
  for (const kind of ACTOR_KINDS) assert.ok(CAST[kind] || BEASTS[kind], `${kind} has no drawing`);
  assert.ok(CAST.runner);
});

test('every pose is drawn for everyone, facing every way', () => {
  for (const pose of POSES) assert.ok(POSE[pose], `${pose} has no frames`);
  const actors = new Actors(createCanvas);
  for (const kind of ['runner', ...ACTOR_KINDS]) for (const pose of [...POSES, 'coil', 'lunge', 'aim', 'shoot', 'dive', 'crawl', 'climb', 'fall', 'daze', 'haul', 'cower', 'nap', 'work']) for (const dir of [0, 3, 6, 9, 12, 15]) {
    const design = actors.design(kind, 1), f = actors.frame(design, pose, dir, 1);
    const n = count(actors.out);
    assert.ok(n > 60, `${kind} ${pose} facing ${dir} is nearly empty (${n} pixels)`);
    assert.ok(clean(actors.out), `${kind} ${pose} has soft edges`);
    assert.ok(f.anchors, `${kind} ${pose} has nowhere to hang things from`);
  }
});

test('people of one kind are not copies of each other', () => {
  const actors = new Actors(createCanvas), looks = new Set();
  for (let id = 0; id < 8; id++) { actors.frame(actors.design('guard', id), 'idle', 4, 0); looks.add(actors.out.join()); }
  assert.ok(looks.size >= 5, `only ${looks.size} different guards in 8`);
});

test('every piece of furniture on the maps has a drawing, in every style', () => {
  const unused = ['turnstile', 'stage', 'scanner', 'cryo_tank', 'railing']; // in the catalogue, but no building places them: a plain crate until one does
  for (const theme of THEME_IDS) for (let seed = 1; seed < 5; seed++) for (const p of generateLevel(seed, seed + 1, theme).props) assert.ok(!unused.includes(p.kind), `${p.kind} is placed now and needs its drawing back`);
  for (const kind of Object.keys(PROPS)) if (!unused.includes(kind)) assert.ok(PROP_KINDS.includes(propKind(kind)) && (propKind(kind) !== 'crate' || kind === 'crate'), `${kind} would be drawn as a crate`);
  assert.deepEqual([...THEME_IDS].sort(), ['core', 'cryo', 'foundry', 'greenhouse', 'neon', 'skyline']);
  Object.keys(PROPS).forEach((kind, i) => {
    const { w, h: d } = PROPS[kind];
    for (const [theme, angle] of [[THEME_IDS[i % THEME_IDS.length], 0], [THEME_IDS[(i + 3) % THEME_IDS.length], 0.6]]) {
      const m = propModel(kind, w, d, themeOf(theme), i).render(angle);
      assert.ok(count(m.px) > 20, `${kind} in ${theme} is empty`); assert.ok(clean(m.px), `${kind} has soft edges`);
      assert.ok(m.w < w + d + 60 && m.h < w + d + 110, `${kind} is drawn far larger than it is: ${m.w} by ${m.h}`);
    }
  });
});

test('every floor in the buildings has a drawing', () => {
  const met = new Set(); for (const [i, theme] of THEME_IDS.entries()) for (const seed of [2 + i, 31 + i]) for (const room of generateLevel(seed, 1 + (i % 6), theme).rooms) met.add(room.floor);
  for (const kind of met) assert.ok(Object.hasOwn(FLOORS, kind), `the ${kind} floor would show as bare concrete`); assert.ok(met.size > 12, 'the buildings share too few floors');
});

test('somebody out cold lies on the floor, whichever way they fell', () => {
  const actors = new Actors(createCanvas);
  for (const kind of ACTOR_KINDS) { if (kind === 'drone' || kind === 'hound') continue; const d = actors.design(kind, 2); for (let dir = 0; dir < 16; dir++) {
    const [x, y] = actors.frame(d, 'down', dir, 0).anchors.head, up = actors.frame(d, 'idle', dir, 0).anchors.head[1], a = (dir * Math.PI) / 8;
    assert.ok(y > up + 12, `${kind} ${dir}: the head is off the floor`); assert.ok(Math.abs(x + Math.cos(a) * 20) < 9, `${kind} ${dir}: the head is not behind them`);
  } }
});
