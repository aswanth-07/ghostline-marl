// The rules of the night, one at a time: moving, seeing, hearing, telling,
// taking, hiding, and how it ends. Uses the hand-made sample building only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { ACTOR_RADIUS, EVENTS, HZ } from '../src/heist/contract.js';
import { sampleLevel } from '../src/heist/sample-level.js';
import { HeistSim, PACE, tuningFor } from '../src/heist/sim/index.js';
import { makeBot } from '../src/heist/sim/bots.js';
import { setRoomLight } from '../src/heist/sim/building.js';
import { addPerson } from '../src/heist/sim/people.js';
import { direct } from '../src/heist/sim/orders.js';
import { blow as strikeWith } from '../src/heist/sim/mind.js';
import { sight } from '../src/heist/sim/senses.js';
import { TUNING_KEYS } from '../src/heist/sim/tuning.js';

const IDLE = { moveX: 0, moveY: 0, sneak: false, dash: false, interact: false, tool: null, aimX: 0, aimY: 0 };
const press = (o) => ({ ...IDLE, ...o });
// Drawing the sample building takes far longer than playing in it, so each is drawn once.
const PLANS = new Map(), plan = (seed, d) => { const k = `${seed}/${d}`; if (!PLANS.has(k)) PLANS.set(k, sampleLevel(seed, d)); return structuredClone(PLANS.get(k)); };
const night = (d = 3, seed = 5, options = {}) => new HeistSim(options.plan || plan(seed, d), { difficulty: d, seed, ...options });
const empty = (d = 3, seed = 5) => night(d, seed, { people: 0, cameras: 0 });
const put = (sim, x, y, facing = 0) => { Object.assign(sim.player, { x, y, vx: 0, vy: 0, facing }); sim.player.room = sim.world.roomAt(x, y); };
function run(sim, input, ticks, seen = []) { for (let i = 0; i < ticks && !sim.done; i++) { sim.step(typeof input === 'function' ? input(i) : input); for (const e of sim.events) seen.push({ ...e }); } return seen; }
const person = (sim, kind, x, y, facing) => { const a = addPerson(sim, kind, x, y, facing); a.beat = [Math.max(0, a.room)]; a.tired = 0; return a; };
const lamps = (sim) => { for (let i = 0; i < sim.level.rooms.length; i++) setRoomLight(sim, i, true, 0, 0, false); };
const watch = (a, x, y) => { a.x = x; a.y = y; a.vx = a.vy = 0; a.facing = a.face = 0; }; // stands and looks east
const has = (events, type) => events.some((e) => e.type === type);
// Everything that matters about a moment, as text.
const print = (s) => JSON.stringify([s.tick, s.score, s.outcome, s.player, s.goal, s.alarm, s.actors.map((a) => [a.x, a.y, a.facing, a.mode, a.awareness, a.say, a.tired])]);
const whole = (d, seed, bot = 'average') => { const sim = night(d, seed), b = makeBot(bot, seed); b.reset(sim); return { sim, b }; };

// ---------------------------------------------------------------- the same night twice
test('the same building, options and hands give the same night to the bit', () => {
  const play = () => { const { sim, b } = whole(4, 11); let out = ''; while (!sim.done) { sim.step(b.act(sim)); if (sim.tick % 120 === 0) out += print(sim); } return out + print(sim); };
  assert.equal(play(), play());
  const other = whole(4, 12); run(other.sim, IDLE, 600); const same = whole(4, 11); run(same.sim, IDLE, 600);
  assert.notEqual(print(other.sim), print(same.sim), 'another seed is another night');
});
// Browsers may round the last digit of Math.sin and the like as they please, and over a night one digit becomes another night.
test('a night uses no maths that browsers round differently', async () => {
  const { generateLevel } = await import('../src/heist/level/index.js'), own = {}, loose = ['acos', 'acosh', 'asin', 'asinh', 'atan', 'atan2', 'atanh', 'cbrt', 'cos', 'cosh', 'exp', 'expm1', 'hypot', 'log', 'log10', 'log1p', 'log2', 'pow', 'random', 'sin', 'sinh', 'tan', 'tanh'];
  for (const k of loose) { own[k] = Math[k]; Math[k] = () => { throw new Error(`Math.${k} in a night: use Exact from level/exact.js`); }; }
  try { for (const [d, seed, bot] of [[2, 41, 'novice'], [4, 42, 'expert'], [6, 43, 'rusher']]) { const sim = new HeistSim(generateLevel(seed, d), { difficulty: d, seed }), b = makeBot(bot, seed); b.reset(sim); while (!sim.done) sim.step(b.act(sim)); } } finally { Object.assign(Math, own); }
  // Rare lines may not run in three nights, so the text is read too. The power sign is the same loose maths.
  const dir = new URL('../src/heist/sim/', import.meta.url), odd = new RegExp(`Math\\.(${loose.join('|')})\\b|\\*\\*(?!/)`);
  for (const file of readdirSync(dir)) for (const [i, line] of readFileSync(new URL(file, dir), 'utf8').split(/\r?\n/).entries()) assert.ok(!odd.test(line.replace(/(^|\s)\/\/.*$/, '')), `${file} line ${i + 1}: use Exact from level/exact.js`);
});
// These sums were taken in Chrome's engine (Node) and in Safari's (Bun) and were the same in both. A change to the rules
// or the buildings changes them: run this test, copy the new ones from its message, and run it in both engines if you can.
test('the same night ends the same in every browser', async () => {
  const { generateLevel } = await import('../src/heist/level/index.js'), f = new Float64Array(1), u = new Uint32Array(f.buffer), out = [];
  for (const [d, seed, bot] of [[1, 51, 'average'], [3, 52, 'expert'], [4.5, 53, 'expert'], [6, 54, 'person']]) {
    const sim = new HeistSim(generateLevel(seed, d), { difficulty: d, seed }), b = makeBot(bot, seed); let h = 2166136261; b.reset(sim);
    const eat = (v) => { f[0] = v; h = Math.imul(h ^ u[0], 16777619); h = Math.imul(h ^ u[1], 16777619); };
    while (!sim.done) { sim.step(b.act(sim)); const p = sim.player; eat(p.x); eat(p.y); eat(p.facing); eat(p.energy); eat(p.light); for (const a of sim.actors) { eat(a.x); eat(a.y); eat(a.facing); eat(a.awareness); } }
    out.push(`${sim.outcome} ${sim.tick} ${sim.score} ${(h >>> 0).toString(36)}`);
  }
  assert.deepEqual(out, ['escaped 6438 2263 yunybs', 'timeout 32040 1390 1165413', 'caught 17578 830 1omqpab', 'caught 5286 1100 7lp56k']);
});
test('a kept moment plays on exactly as it did', () => {
  const sim = night(5, 21), hands = (i) => press({ moveX: Math.sin(i / 40), moveY: Math.cos(i / 55), dash: i % 200 === 0, tool: i === 300 ? 'coin' : null });
  run(sim, hands, 700); const kept = sim.snapshot(); run(sim, hands, 900); const first = print(sim);
  const again = night(5, 21); again.restore(kept); run(again, hands, 900);
  assert.equal(print(again), first);
});

// ---------------------------------------------------------------- moving
test('the runner answers at once and stops at once', () => {
  const sim = empty(); put(sim, 200, 820); run(sim, press({ moveX: 1 }), 12);
  assert.ok(sim.player.vx > PACE.walk * 0.9, `full pace inside a fifth of a second, got ${sim.player.vx}`);
  run(sim, IDLE, 12); assert.ok(Math.hypot(sim.player.vx, sim.player.vy) < 6);
  run(sim, press({ moveX: -1, sneak: true }), 20); assert.ok(Math.abs(Math.abs(sim.player.vx) - PACE.sneak) < 6);
});
test('half a push on the stick is half the pace', () => {
  const sim = empty(); put(sim, 200, 820); run(sim, press({ moveX: 0.5 }), 40); assert.ok(Math.abs(sim.player.vx - PACE.walk / 2) < 3);
});
test('walls turn you aside, they never stop you dead or let you through', () => {
  const sim = empty(); put(sim, 200, 840); run(sim, press({ moveX: 0.7, moveY: 0.7 }), 60);
  assert.ok(sim.player.x > 255, `slides along the south wall, got to ${sim.player.x}`);
  for (const [x, y] of [[200, 820], [480, 200], [950, 230], [670, 700], [1000, 820]]) for (let k = 0; k < 16; k++) {
    put(sim, x, y); sim.player.energy = 1; const a = k * Math.PI / 8; run(sim, press({ moveX: Math.cos(a), moveY: Math.sin(a), dash: true }), 40);
    assert.equal(sim.world.resolve(sim.player.x, sim.player.y, ACTOR_RADIUS - 1.5, sim.shut, sim.pane), false, `inside something at ${sim.player.x},${sim.player.y}`);
  }
});
test('a dash is quick, costs breath and cannot be chained', () => {
  const sim = empty(); put(sim, 150, 800); const events = run(sim, press({ moveX: 1, dash: true }), 15);
  assert.ok(has(events, 'dash')); assert.ok(sim.player.x > 205); assert.ok(sim.player.energy < 0.7);
  let dashes = 0; put(sim, 150, 800); sim.player.energy = 1; for (let i = 0; i < 180; i++) { sim.step(press({ moveX: i % 60 < 30 ? 1 : -1, dash: i % 2 === 0 })); dashes += sim.events.some((e) => e.type === 'dash') ? 1 : 0; }
  assert.ok(dashes >= 2 && dashes <= 4, `${dashes} dashes in three seconds`);
});
test('a press a moment too early still counts', () => {
  const sim = empty(); put(sim, 150, 800); run(sim, press({ moveX: 1, dash: true }), 1); sim.player.energy = 1; run(sim, press({ moveX: 1 }), 20);
  const seen = run(sim, (i) => press({ moveX: 1, dash: i === 0 }), 10); assert.ok(has(seen, 'dash'));
});

// ---------------------------------------------------------------- eyes and ears
test('people see what is in front of them, in the light, and not through walls', () => {
  const sim = empty(); put(sim, 300, 800); sim.player.light = 1; const a = person(sim, 'guard', 200, 800, 0);
  const plain = sight(sim, a); assert.ok(plain > 0.4);
  a.facing = Math.PI; assert.equal(sight(sim, a), 0, 'nothing behind'); a.facing = 0;
  sim.player.light = 0.05; put(sim, 330, 800); const dark = sight(sim, a); sim.player.light = 1; assert.ok(dark < sight(sim, a), 'dark is safer');
  put(sim, 670, 690); a.x = 400; a.y = 700; assert.equal(sight(sim, a), 0, 'a wall is a wall');
  put(sim, 300, 800); a.x = 200; a.y = 800; sim.player.hidden = true; assert.equal(sight(sim, a), 0, 'nobody sees into a locker');
});
test('being seen takes a moment, and starts with a word, then a sprint', () => {
  const sim = empty(3); lamps(sim); put(sim, 330, 760); const a = person(sim, 'guard', 200, 760, 0); a.armed = false; let first = -1, sure = -1, ran = -1, word = false;
  for (let i = 0; i < 400 && ran < 0; i++) { sim.step(IDLE); if (sim.events.some((e) => e.type === 'spot')) word = true; if (first < 0 && a.awareness > 0.05) first = i; if (sure < 0 && a.awareness >= 1) sure = i; if (sure >= 0 && ran < 0 && a.mode === 'pursue') ran = i; }
  assert.ok(sure - first > 0.25 * HZ, `sure after ${(sure - first) / HZ} s`); assert.ok(word, 'they shout');
  assert.ok(ran - sure > 0.2 * HZ && ran - sure < 0.8 * HZ, `ran ${(ran - sure) / HZ} s after being sure`);
});

// ---------------------------------------------------------------- blows
// Somebody stands in plain view of a guard at the same distance every time.
const meeting = (d, gap, seed, kind = 'guard') => {
  const sim = night(d, seed, { people: 0, cameras: 0, plan: plan(5, 3) }); lamps(sim); put(sim, 180 + gap, 760); const a = person(sim, kind, 180, 760, 0); a.armed = false; a.careful = a.curious = 0.5; const o = { react: NaN, sure: NaN, tries: NaN, lands: NaN, warned: Infinity };
  for (let i = 0; i < HZ * 12 && !(o.lands >= 0); i++) { if (a.mode === 'routine') watch(a, 180, 760); sim.step(IDLE); const t = i / HZ; if (!(o.react >= 0) && a.mode !== 'routine') o.react = t; if (!(o.sure >= 0) && a.awareness >= 1) o.sure = t; for (const e of sim.events) { if (e.type === 'windup') o.from = t; if (e.type === 'strike' && !(o.tries >= 0)) o.tries = t; if (e.type === 'hit') { o.lands = t; o.warned = t - o.from; } } }
  return o;
};
test('turning the dial up never makes anybody slower to see you, reach you or hit you', () => {
  for (const gap of [95, 130]) {
    let last = null; for (const d of [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6]) {
      const sum = { react: 0, sure: 0, tries: 0, lands: 0 }, n = 12; for (let s = 1; s <= n; s++) { const o = meeting(d, gap, s); for (const k in sum) sum[k] += o[k] / n; assert.ok(o.warned >= 0.28, `only ${o.warned} s of warning at ${d}`); }
      for (const k in sum) assert.ok(sum[k] >= 0, `${k} never happened at ${d}, ${gap} away`);
      if (process.env.SHOW) console.log(gap, d, ...Object.values(sum).map((v) => v.toFixed(2)));
      if (last) for (const k in sum) assert.ok(sum[k] <= last[k] + 0.06, `${k}: ${sum[k].toFixed(2)} s at ${d}, ${last[k].toFixed(2)} s below it, ${gap} away`); last = sum;
    }
    assert.ok(last.lands < 2.4, `hit after ${last.lands} s at the top`);
  }
});
test('walking away does not save you, at any setting', () => {
  for (const d of [1, 3, 6]) { let hits = 0; for (let s = 1; s <= 6; s++) { const sim = night(d, s, { people: 0, cameras: 0, plan: plan(5, 3) }); lamps(sim); put(sim, 330, 760); const a = person(sim, 'guard', 210, 760, 0); a.armed = false; for (let i = 0; i < HZ * 14 && !sim.stats.hits; i++) { if (a.mode === 'routine') watch(a, 210, 760); const h = Math.floor(i / 150) % 2 ? -1 : 1; sim.step(press(a.awareness >= 1 ? { moveX: h, moveY: Math.sin(i / 60) } : {})); } hits += sim.stats.hits; } assert.ok(hits >= 4, `${hits} of 6 at ${d}`); }
});
const faceOff = (blow, gap = 34, d = 3) => { const sim = empty(d); lamps(sim); put(sim, 200 + gap, 760); const a = person(sim, 'guard', 200, 760, 0); Object.assign(a, { awareness: 1, sees: true, seenT: 0, fx: 200 + gap, fy: 760 }); strikeWith(sim, a, blow, 'got you'); return { sim, a }; };
test('a blow says what it is and when, and a dash at the right moment goes through it', () => {
  const { sim, a } = faceOff('swing'); sim.step(IDLE); assert.equal(a.attack, 'swing'); assert.ok(a.attackIn > 0.3 && a.attackFor >= a.attackIn && a.attackReach > 40 && a.attackArc > 0.5);
  while (a.attackIn > 0.04) sim.step(IDLE); sim.player.energy = 0.5; const seen = run(sim, (i) => press({ moveY: 1, dash: i === 0 }), 30);
  assert.equal(sim.player.health, 3); assert.ok(seen.some((e) => e.type === 'near_miss' && e.text === 'slip')); assert.ok(sim.player.energy > 0.45, 'and you have your breath back'); assert.equal(a.pose, 'stunned'); assert.equal(a.attack, '');
  const b = faceOff('swing'); run(b.sim, IDLE, 60); assert.equal(b.sim.player.health, 2, 'standing still costs a heart');
});
test('a stun dart takes your legs, not a heart, and a wall stops it', () => {
  const { sim } = faceOff('aim', 130); const seen = run(sim, IDLE, 90); assert.ok(seen.some((e) => e.type === 'hit' && e.text === 'dart')); assert.equal(sim.player.health, 3); assert.ok(sim.player.slow > 0 || sim.player.stagger > 0); assert.equal(sim.shots.length, 0);
  const w = faceOff('aim', 130); while (!w.sim.shots.length) w.sim.step(IDLE); put(w.sim, 1000, 820); run(w.sim, IDLE, 60); assert.equal(w.sim.shots.length, 0, 'it is gone'); assert.equal(w.sim.stats.zaps, 0);
});
test('"unseen" is a word for a quiet moment, never for a chase', () => {
  const pass = (chased) => {
    const sim = empty(); lamps(sim); put(sim, 240, 820); const a = person(sim, 'guard', 240, 790, -Math.PI / 2); a.nerves = 0.5; let said = 0; // their back is a step away
    if (chased) sim.hotAt = sim.tick;
    for (let i = 0; i < 30; i++) { watch(a, 240, 790); a.facing = a.face = -Math.PI / 2; a.awareness = 0; sim.step(press({ sneak: true })); said += sim.events.filter((e) => e.type === 'near_miss' && e.text === 'behind').length; }
    return said;
  };
  assert.equal(pass(false), 1); assert.equal(pass(true), 0);
});
test('"slipped it" is said once a blow has missed, never about one that then lands', () => {
  // A dart on its way in says nothing until it has gone by.
  for (const off of [0, 8, 17, 23]) {
    const { sim, a } = faceOff('aim', 130); while (!sim.shots.length) sim.step(IDLE); Object.assign(sim.shots[0], { x: 214, y: 760, vx: 430, vy: 0 }); put(sim, 330, 760 + off); let said = 0, x = 0;
    for (let i = 0; i < 60 && !sim.done; i++) { if (sim.shots.length) x = sim.shots[0].x; sim.step(IDLE); for (const e of sim.events) if (e.type === 'near_miss') { said++; assert.equal(e.id, a.id); assert.ok(x > 325, `said at ${x}`); } }
    assert.equal(sim.stats.zaps + said, 1, `offset ${off}: ${sim.stats.zaps} hits and ${said} misses`); assert.equal(sim.stats.zaps, off < 13 ? 1 : 0);
  }
  // Whole nights, every kind of blow: one or the other. A swing that comes straight back is one attack.
  let blows = 0, misses = 0; for (const [d, seed, skill] of [[3, 21, 'person'], [4, 22, 'average'], [5, 23, 'person'], [6, 24, 'rusher'], [6, 25, 'expert'], [5, 26, 'average']]) {
    const { sim, b } = whole(d, seed, skill), missed = new Map(), flown = new Set(); const nearMiss = sim.nearMiss; sim.nearMiss = function (q, kind) { const n = this.stats.nearMisses; nearMiss.call(this, q, kind); if (kind === 'dodge' && this.stats.nearMisses > n) { misses++; if (q.vx !== undefined && q.by !== undefined) flown.add(q.id); else missed.set(q.id, q.since); } };
    const slip = sim.slip; sim.slip = function (q) { slip.call(this, q); misses++; if (q.by !== undefined) flown.add(q.id); else missed.set(q.id, q.since); };
    while (!sim.done) { const air = sim.shots.map((q) => q.id), zaps = sim.stats.zaps; sim.step(b.act(sim)); if (sim.stats.zaps > zaps) { blows++; const gone = air.filter((id) => !sim.shots.some((q) => q.id === id)); assert.ok(!gone.every((id) => flown.has(id)) || !gone.length, 'a dart missed and hit'); }
      for (const e of sim.events) if (e.type === 'hit' && e.text !== 'dart') { blows++; const a = sim.actors[e.id]; if (a && a.mode === 'strike') assert.notEqual(missed.get(a.id), a.since, `${a.kind} missed and hit with one ${a.form}`); } }
  }
  assert.ok(blows > 12 && misses > 8, `${blows} blows, ${misses} misses`);
});
test('nobody starts the night near you', () => {
  for (let s = 1; s <= 18; s++) { const d = 1 + (s % 6), sim = new HeistSim(plan(700 + s, d), { difficulty: d, seed: s }), p = sim.player;
    for (const a of sim.actors) { const far = Math.hypot(a.x - p.x, a.y - p.y); assert.ok(far > 330 || (far > 190 && !sim.world.clear(a.x, a.y, p.x, p.y, sim.shut)), `${a.kind} ${far.toFixed(0)} away in ${s}`); } }
});
test('nobody stands on top of you', () => {
  const sim = empty(3); put(sim, 300, 760); const a = person(sim, 'guard', 302, 761, 0); sim.step(IDLE); run(sim, IDLE, 12); assert.ok(Math.hypot(a.x - sim.player.x, a.y - sim.player.y) >= 15);
});
test('out of sight a heart comes back, being hunted it does not', () => {
  const sim = empty(1); sim.player.health = 1; run(sim, IDLE, HZ * 50); assert.ok(sim.player.health > 1);
  const { sim: s2 } = faceOff('swing', 34, 1); s2.player.health = 2; s2.player.mend = 0.99; run(s2, IDLE, 20); assert.ok(s2.player.health <= 2);
});
test('out of sight, nobody knows where you are any more', () => {
  const sim = empty(4); lamps(sim); put(sim, 290, 760); const a = person(sim, 'guard', 200, 760, 0); for (let i = 0; i < 300 && a.awareness < 1; i++) { if (a.mode === 'routine') watch(a, 200, 760); sim.step(IDLE); }
  assert.equal(a.awareness, 1); put(sim, 1000, 820); run(sim, IDLE, 90);
  assert.ok(Math.hypot(a.fx - 1000, a.fy - 820) > 400, 'they still believe the last thing they saw'); assert.ok(a.x < 700);
});
test('a dash is heard behind you, soft steps are not', () => {
  const listen = (input) => { const sim = empty(3, 9); put(sim, 330, 800); const a = person(sim, 'guard', 230, 800, Math.PI); a.ears = 1; let heard = 0; for (let i = 0; i < 24; i++) { sim.step(input(i)); if (a.mode !== 'routine') heard++; if (a.mode === 'routine') a.facing = Math.PI; } return heard; };
  assert.ok(listen((i) => press({ moveX: 1, dash: i === 0 })) > 0); assert.equal(listen(() => press({ moveX: 1, sneak: true })), 0);
});
test('a coin is something to look at', () => {
  const sim = empty(3, 4); put(sim, 120, 860); sim.player.tools.coin = 1; const a = person(sim, 'guard', 330, 700, 0); a.careful = 1; a.curious = 1;
  const events = run(sim, (i) => press({ tool: i === 0 ? 'coin' : null, aimX: 280, aimY: 850 }), 360);
  assert.ok(has(events, 'throw')); assert.ok(has(events, 'clink')); assert.ok(has(events, 'notice')); assert.equal(sim.player.tools.coin, 0); assert.ok(Math.hypot(a.fx - 280, a.fy - 850) < 90, 'and they look there, not at you');
});

// ---------------------------------------------------------------- telling each other
test('news travels by radio, and a pulse keeps it from going out', () => {
  const sim = night(4, 3), g = sim.actors.find((a) => a.kind === 'guard'), news = { kind: 'seen', x: g.x, y: g.y, vx: 0, vy: 0, sure: 0.9, by: g.id };
  sim.pulse(g.x, g.y); assert.equal(sim.report({ ...news }), false); assert.equal(sim.alarm.phase, 0);
  sim.jam = null; assert.equal(sim.report({ ...news }), true); assert.equal(sim.alarm.phase, 2);
  const told = sim.actors.filter((a) => a !== g && a.fkind === 'radio'); assert.ok(told.length >= 1, 'somebody else now has an idea of where you are');
});
test('one missing key is odd, not proof, and the building calms down again', () => {
  const sim = night(3, 3, { cameras: 0 }), k = sim.objectives.find((o) => o.kind === 'key'); sim.report({ kind: 'theft', x: k.x, y: k.y, vx: 0, vy: 0, sure: 0.5, by: -1 });
  assert.equal(sim.alarm.phase, 1); put(sim, sim.level.spawn.x, sim.level.spawn.y); sim.player.hidden = true;
  for (const a of sim.actors) a.gone = true; const events = run(sim, IDLE, HZ * 40); assert.ok(has(events, 'alarm_down')); assert.equal(sim.alarm.phase, 0);
});

// ---------------------------------------------------------------- the job
test('old news does not keep the whole building up: a gap found late is one call, and no alarm on top of an alarm', () => {
  const sim = night(4, 3, { cameras: 0 }), keys = sim.objectives.filter((o) => o.kind !== 'vault'); assert.ok(keys.length > 2); for (const o of keys.slice(0, 2)) { sim.addEvidence('gone', o.id, o.x, o.y, 0.4); sim.report({ kind: 'theft', x: o.x, y: o.y, vx: 0, vy: 0, sure: 0.5, by: -1 }); }
  assert.equal(sim.alarm.phase, 1, 'nobody has seen anybody'); assert.ok(sim.evidence.filter((e) => e.kind === 'gone').every((e) => e.known === -1), 'everybody has been told');
  assert.ok(sim.actors.some((a) => a.mode === 'hold' && a.role === 'post') || sim.T.watch < 1, 'somebody goes to stand by what is left');
  sim.report({ kind: 'seen', x: 0, y: 0, vx: 0, vy: 0, sure: 1, by: -1 }); assert.equal(sim.alarm.phase, 2); sim.alarm.quiet = 9; sim.tick += 200; sim.report({ kind: 'theft', x: keys[2].x, y: keys[2].y, vx: 0, vy: 0, sure: 0.5, by: -1 }); assert.equal(sim.alarm.quiet, 9);
  sim.seenAt = sim.tick; sim.tick += 200; sim.report({ kind: 'theft', x: keys[0].x, y: keys[0].y, vx: 0, vy: 0, sure: 0.5, by: -1 }); assert.equal(sim.alarm.quiet, 0, 'fresh tracks are another matter');
});
test('keys in any order, then the vault, then a way out across the building', () => {
  for (const order of [[0, 1], [1, 0]]) {
    const sim = empty(3), keys = sim.objectives.filter((o) => o.kind === 'key'); const take = (o) => { put(sim, o.x, o.y + 4); return run(sim, press({ interact: true }), HZ * 14); };
    const v = sim.vault; take(v); assert.equal(sim.goal.vault, false, 'the vault wants its keys first'); run(sim, IDLE, 2);
    for (const i of order) { const e = take(keys[i]); assert.ok(has(e, 'key')); run(sim, IDLE, 2); } assert.equal(sim.goal.keys, 2); assert.equal(sim.exits.some((e) => e.open), false);
    const e = take(v); assert.ok(has(e, 'vault_open')); const ways = sim.exits.filter((x) => x.open), gap = (x) => Math.hypot(x.x - v.x, x.y - v.y); assert.ok(ways.length > 0);
    for (const x of sim.exits) if (!x.open) { assert.ok(ways.some((y) => gap(y) > gap(x)), 'only a nearer door may stay shut'); put(sim, x.x, x.y); run(sim, IDLE, 2); assert.equal(sim.done, false, 'a sealed door is no way out'); }
    put(sim, v.x, v.y + 4); run(sim, IDLE, HZ * 12); assert.equal(sim.alarm.phase, 3, 'the building wakes up');
    const out = ways[order[0] % ways.length]; put(sim, out.x, out.y); run(sim, IDLE, 2); assert.equal(sim.outcome, 'escaped'); assert.equal(sim.done, true); assert.ok(sim.score > 1000);
  }
});
test('letting go of the vault keeps the work you did', () => {
  const sim = empty(2); sim.goal.keys = sim.goal.need; const v = sim.vault; put(sim, v.x, v.y + 4); run(sim, press({ interact: true }), HZ * 3); const done = v.progress; assert.ok(done > 0.2 && done < 1);
  run(sim, IDLE, HZ); assert.equal(v.progress, done); const loud = sim.player.noise; run(sim, press({ interact: true }), 30); const fast = v.progress - done; run(sim, press({ interact: true, sneak: true }), 30); const soft = v.progress - done - fast;
  assert.ok(soft < fast * 0.75, 'quiet hands are slower'); assert.ok(sim.player.noise < 1 && loud < 0.2);
});
test('forcing the vault brings people at a run, quiet hands do not', () => {
  for (const d of [1, 3, 6]) {
    const crack = (hands) => { const sim = empty(d); sim.goal.keys = sim.goal.need; const v = sim.vault, far = sim.level.rooms.map((_, i) => sim.world.heart[i]).filter((h, i) => i !== sim.world.roomAt(v.x, v.y)).sort((p, q) => Math.hypot(q.x - v.x, q.y - v.y) - Math.hypot(p.x - v.x, p.y - v.y))[0], a = person(sim, 'guard', far.x, far.y, 0); put(sim, v.x, v.y + 4); let quickest = 0, at = 0;
      for (let i = 0; i < HZ * 40 && !v.taken; i++) { sim.player.health = 3; sim.step(press({ interact: true, sneak: hands(v, i) })); if (v.called && !at) at = i / HZ; if (v.called) quickest = Math.max(quickest, Math.hypot(a.vx, a.vy)); }
      return { sim, v, a, at, quickest, wait: (sim.alarm.lockdownAt - sim.tick) / HZ }; };
    const loud = crack(() => false), soft = crack(() => true), both = crack((v, i) => { if (v.shake > 0.8) v.rest = true; if (v.shake < 0.2) v.rest = false; return !!v.rest; });
    assert.ok(loud.v.called > 0 && loud.at < 6, `forced at ${d}, it calls for help`); assert.ok(loud.quickest > PACE.walk, `and they come at a run at ${d}: ${loud.quickest | 0}`);
    for (const q of [soft, both]) { assert.equal(q.v.called, 0, `worked with care at ${d}, it keeps still`); assert.ok(q.v.taken); assert.ok(q.wait > loud.wait + 2, 'and leaves time to slip away'); }
  }
});
test('morning is a real end', () => {
  const sim = empty(6); sim.T.shift = 3; const events = run(sim, IDLE, HZ * 5); assert.equal(sim.done, true); assert.equal(sim.outcome, 'timeout'); assert.ok(has(events, 'timeout'));
  const t = sim.tick; run(sim, IDLE, 1); sim.step(IDLE); assert.equal(sim.tick, t, 'nothing moves after the end'); assert.equal(sim.events.length, 0);
});
test('three hits, with a breath between them', () => {
  const sim = empty(3); put(sim, 250, 800); const a = person(sim, 'guard', 215, 800, 0);
  assert.equal(sim.hurtBy(a), true); assert.equal(sim.player.health, 2); assert.equal(sim.hurtBy(a), false, 'mercy right after'); sim.player.safe = 0; sim.hurtBy(a); sim.player.safe = 0; sim.hurtBy(a); sim.step(IDLE);
  assert.equal(sim.outcome, 'caught');
});

// ---------------------------------------------------------------- hiding and people on the floor
test('a locker hides you, and lets you out again', () => {
  const sim = empty(3), h = sim.hides[0]; put(sim, h.sx, h.sy); run(sim, press({ interact: true }), 3); run(sim, IDLE, 20); assert.equal(sim.player.hide, h.id); assert.equal(sim.player.hidden, true);
  run(sim, press({ interact: true }), 3); assert.equal(sim.player.hide, -1); assert.ok(Math.hypot(sim.player.x - h.sx, sim.player.y - h.sy) < 14);
});
test('a hiding place where you were found is no use for a while, and the one who found you learns', () => {
  for (const shove of [false, true]) {
    const sim = empty(3), h = sim.hides[0]; put(sim, h.sx, h.sy); run(sim, press({ interact: true }), 3); run(sim, IDLE, 20); assert.equal(sim.player.hide, h.id);
    const g = person(sim, 'guard', h.sx, h.sy, 0); Object.assign(g, { hideId: h.id, mood: 'hunting' }); sim.report({ kind: 'seen', x: h.sx, y: h.sy, vx: 0, vy: 0, sure: 1, by: g.id }); g.mode = 'search'; g.step = 3; g.places = [{ x: h.sx, y: h.sy, hide: h.id, face: h.face }]; g.at = 0; g.until = sim.tick + 20; if (shove) sim.player.burst = 20;
    run(sim, () => press({ dash: shove && sim.tick > g.until - 12 }), 40); assert.equal(sim.player.hide, -1, 'out of it'); assert.equal(sim.player.health, shove ? 3 : 2); assert.ok(h.blown > sim.tick + 10 * HZ, 'they know it now'); assert.ok(h.blownFor >= h.blown - sim.tick); assert.equal(g.wise, 1);
    assert.ok(sim.hides.every((q) => q === h || !(q.blown > sim.tick)), 'only that one'); g.gone = true; put(sim, h.sx, h.sy); for (const q of sim.hides) if (q !== h) q.blown = 1e9;
    const left = h.blown - sim.tick - 30; let hid = 0; for (let i = 0; i < left; i++) { sim.player.x = h.sx; sim.player.y = h.sy; sim.step(press({ interact: i % 4 < 2 })); if (sim.player.hide === h.id) hid++; } assert.equal(hid, 0, 'climbed back in');
    run(sim, IDLE, 36); assert.equal(sim.player.prompt?.kind, 'hide'); run(sim, press({ interact: true }), 3); assert.equal(sim.player.hide, h.id, 'and later it will do again');
  }
});
// Somebody standing in the open who watched you go in, `far` away.
const watched = (d, seed = 5, kind = 'guard', far = 90) => {
  const sim = empty(d, seed); lamps(sim); const h = sim.hides[0]; put(sim, h.sx, h.sy); const way = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => (k * Math.PI) / 4).find((q) => sim.world.clear(h.sx, h.sy, h.sx + Math.cos(q) * (far + 20), h.sy + Math.sin(q) * (far + 20), sim.shut)); assert.ok(way !== undefined, 'room to stand');
  const g = person(sim, kind, h.sx + Math.cos(way) * far, h.sy + Math.sin(way) * far, way + Math.PI); g.awareness = 1; g.seenT = 0; return { sim, h, g, p: sim.player };
};
const dive = (sim) => { run(sim, press({ interact: true }), 3); assert.ok(sim.player.hide >= 0, 'in the locker'); };
test('whoever watched you climb in walks over and has you out, and it costs a heart', () => {
  for (const d of [1, 3.5, 6]) {
    const { sim, h, g, p } = watched(d), had = p.health; dive(sim); const seen = []; for (let n = 0; n < 5 * HZ && !sim.stats.hauls; n++) run(sim, IDLE, 1, seen); assert.equal(sim.stats.hauls, 1, `setting ${d}`); assert.equal(p.health, had - 1); assert.equal(p.hide, -1); assert.ok(h.blown > sim.tick, 'no use for a while');
    const hand = seen.findIndex((e) => e.type === 'windup' && e.text === 'locker'), rattle = seen.filter((e) => e.type === 'door_locked' && e.text === 'locker'), out = seen.findIndex((e) => e.type === 'unhide' && e.text === 'haul'); assert.ok(hand >= 0 && rattle.length >= 2 && out > hand, 'you hear it coming'); assert.ok(seen.some((e) => e.type === 'say' && e.id === g.id)); assert.ok(p.energy <= 0.7);
  }
});
test('a guard whose orders come from elsewhere has no say in it either', () => {
  const { sim, h, g } = watched(3); dive(sim); run(sim, IDLE, 6); assert.equal(g.mode, 'haul'); assert.equal(g.hideId, h.id); let n = 0;
  while (g.mode === 'haul' && n++ < 5 * HZ) { assert.equal(direct(sim, g.id, { kind: 'go', x: 60, y: 60 }), false, 'busy with the door'); sim.step(IDLE); } assert.equal(sim.stats.hauls, 1);
});
test('staff who saw which locker say so once, and whoever they told has you out', () => {
  // Free, or in the middle of something: the word is not lost, and not said over and over.
  for (const d of [1, 3, 5]) for (const busy of [null, 'call', 'pursue', 'haul']) {
    const { sim, h, g } = watched(d, 5, 'guard', 60), said = [], why = `setting ${d}, ${busy}`; g.awareness = 0; g.gone = true; dive(sim); g.gone = false; const w = person(sim, 'worker', h.sx + (g.x - h.sx) / 2, h.sy + (g.y - h.sy) / 2, 0);
    w.nerve = 0.95; w.hideId = h.id; if (busy === 'haul') g.hideId = h.id; else if (busy) Object.assign(g, { mode: busy, step: 0, since: sim.tick, news: 'seen', fx: g.x, fy: g.y });
    run(sim, () => { if (sim.stats.told && !sim.stats.hauls && w.mode !== 'tell') assert.equal(w.hideId, -1, 'theirs to see to now'); return IDLE; }, 6 * HZ, said);
    assert.equal(sim.stats.hauls, 1, `${why}: nobody came`); assert.ok(sim.stats.screams <= 3, `${why}: cried out ${sim.stats.screams} times`); assert.ok(said.filter((e) => e.type === 'say' && e.id === w.id).length <= 6, `${why}: would not stop talking`);
  }
});
test('a door held shut opens only at the moment it gives, and pressing too soon spoils that', () => {
  for (const when of ['never', 'soon', 'right']) {
    const { sim, p } = watched(4), had = p.health; dive(sim); let n = 0; while (p.grabBy < 0 && n++ < 5 * HZ) sim.step(IDLE); assert.ok(p.grab > 40, 'a hand on the handle'); const energy = p.energy = 1; let pushed = false;
    while (p.hide >= 0 && n++ < 8 * HZ) { const now = !pushed && (when === 'soon' ? p.grab < 44 : when === 'right' ? p.burst > 0 : false); pushed ||= now; sim.step(press({ interact: now })); }
    assert.equal(p.hide, -1); assert.equal(p.health, when === 'right' ? had : had - 1, when); if (when === 'right') assert.ok(p.energy < energy - 0.4, 'and it takes the wind out of you');
  }
});
test('a locker nobody saw you enter stays a good place to be', () => {
  const sim = empty(3); lamps(sim); const h = sim.hides[0]; put(sim, h.sx, h.sy); dive(sim); const g = person(sim, 'guard', h.sx + 60, h.sy, Math.PI); run(sim, IDLE, 5 * HZ); assert.equal(sim.player.hide, h.id); assert.equal(g.hideId, -1); assert.equal(sim.stats.hauls, 0);
});
test('slamming a locker sends them to that locker, and they learn', () => {
  const sim = empty(2), h = sim.hides[0]; put(sim, h.sx, h.sy, Math.atan2(h.y - h.sy, h.x - h.sx)); const seen = run(sim, press({ strike: true }), 2); assert.ok(seen.some((e) => e.type === 'door_close' && e.text === 'locker'), 'a bang'); assert.equal(sim.stats.slams, 1);
  let first = 0, fourth = 0; for (let s = 1; s <= 24; s++) { const n = empty(2, 5); n.rng = s * 7919; const q = n.hides[0], g = person(n, 'guard', q.sx + 70, q.sy, 0); n.player.x = n.player.y = 60; run(n, IDLE, s); for (let k = 0; k < 4; k++) { g.hunch = -1; g.heard = -999; n.noise(q.sx, q.sy, 420, 'slam'); if (g.hunch === q.id) { if (k === 0) first++; if (k === 3) fourth++; } } }
  assert.ok(first >= 20, `${first} of 24 believed the first`); assert.ok(fourth <= first / 3, `${fourth} of 24 believed the fourth`);
});
test('a sleeper has one weapon to take, a different one in hand is a swap, and they wake without it', () => {
  const sim = empty(3); lamps(sim); put(sim, 200, 800); const p = sim.player, a = person(sim, 'guard', 200, 800, 0), b = person(sim, 'guard', 800, 800, 0); a.armed = false; b.armed = true; b.gone = true; sim.knockOut(a.id); a.upAt = sim.tick + 60 * HZ; run(sim, IDLE, 4);
  assert.equal(p.prompt?.kind, 'arm'); assert.equal(p.prompt.id, 1000 + a.id); run(sim, press({ interact: true }), 40); assert.equal(p.weapon, 'baton'); assert.equal(a.bare, true); assert.equal(sim.stats.disarms, 1); run(sim, IDLE, 14); assert.equal(p.prompt?.kind, 'drag', 'nothing left to take');
  b.gone = false; b.x = p.x; b.y = p.y; a.x = 900; sim.knockOut(b.id); b.upAt = sim.tick + 60 * HZ; run(sim, IDLE, 4); assert.equal(p.prompt?.kind, 'arm'); run(sim, press({ interact: true }), 40); assert.equal(p.weapon, 'stun'); assert.ok(p.ammo >= 1); assert.equal(b.armed, false); assert.ok(sim.things.some((t) => t.kind === 'baton' && t.state === 'down'), 'the old one is on the floor');
  sim.things.length = 0; put(sim, 60, 60); b.upAt = sim.tick + 2; run(sim, IDLE, 6 * HZ); assert.equal(b.down, false); assert.equal(b.armed, false, 'and wakes up without it');
});
test('taking a key does not nail you to the floor', () => {
  const sim = empty(3), k = sim.objectives.find((q) => q.kind === 'key'); put(sim, k.x, k.y); const x = k.x, y = k.y; let most = 0, n = 0; while (!k.taken && n++ < 3 * HZ) { sim.step(press({ interact: true, moveX: n % 60 < 30 ? 1 : -1 })); most = Math.max(most, Math.hypot(sim.player.vx, sim.player.vy)); }
  assert.ok(k.taken, 'got it'); assert.ok(most > 30, `on your feet, ${most}`); assert.ok(Math.hypot(sim.player.x - x, sim.player.y - y) < 60);
});
test('from behind a person can be put to sleep, moved, and wakes up later', () => {
  const sim = empty(3); sim.player.tools.patch = 1; put(sim, 176, 800, 0); const a = person(sim, 'guard', 200, 800, 0); a.ears = 0; run(sim, press({ interact: true }), 2);
  assert.equal(a.down, true); assert.equal(sim.player.tools.patch, 0); assert.ok(sim.evidence.some((e) => e.kind === 'body'));
  run(sim, IDLE, 20); a.bare = true; a.armed = false; run(sim, IDLE, 2); run(sim, press({ interact: true }), 2); assert.equal(sim.player.carrying, a.id); const x = a.x; run(sim, press({ moveX: -1 }), 60); assert.ok(a.x < x - 15);
  run(sim, press({ interact: true }), 2); sim.player.hidden = true; run(sim, IDLE, Math.ceil(HZ * sim.T.downFor * 1.3)); assert.equal(a.down, false, 'nobody sleeps all night');
});
test('a hand in a pocket: phones to throw, and a guard who cannot call for help', () => {
  const sim = empty(3); lamps(sim); put(sim, 200, 760); const w = person(sim, 'worker', 224, 760, 0); w.pocket = 'ringer'; const had = sim.player.tools.ringer, seen = [];
  const creep = () => press({ sneak: true, interact: true, moveX: w.x - sim.player.x > 24 ? 1 : 0 });
  run(sim, () => { watch(w, 224, 760); return creep(); }, 60, seen); assert.equal(sim.player.tools.ringer, had + 1); assert.equal(w.pocket, null); assert.equal(sim.stats.lifts, 1); assert.ok(seen.some((e) => e.type === 'loot' && e.text));
  const calls = (rob) => {
    const s = empty(4); lamps(s); put(s, 200, 760); s.player.tools.patch = 0; const g = person(s, 'guard', 224, 760, 0);
    run(s, () => { watch(g, 224, 760); g.mode = 'routine'; return rob ? press({ sneak: true, interact: true }) : IDLE; }, 60); assert.equal(g.mute, rob);
    s.report({ kind: 'seen', x: 200, y: 760, vx: 0, vy: 0, sure: 1, by: g.id }); return s.alarm.phase;
  };
  assert.equal(calls(false), 2); assert.equal(calls(true), 0);
  // They do miss it, and they go and say so.
  const s = empty(4); lamps(s); put(s, 200, 760); s.player.tools.patch = 0; const g = person(s, 'guard', 224, 760, 0), talk = []; person(s, 'guard', 420, 760, 3);
  run(s, () => { watch(g, 224, 760); g.mode = 'routine'; return press({ sneak: true, interact: true }); }, 60); assert.ok(g.mute); s.player.hidden = true; s.player.x = s.level.spawn.x; s.player.y = s.level.spawn.y;
  run(s, IDLE, 70 * HZ, talk); assert.ok(talk.some((e) => e.type === 'say' && e.id === g.id && /radio|belt/i.test(e.text)), 'nobody missed the radio'); assert.equal(g.mute, false, 'no spare radio'); assert.ok(s.stats.told > 0); assert.equal(s.alarm.peak, 1, 'worth a look, not a hunt');
});
test('someone finds a colleague on the floor and says so', () => {
  const sim = night(4, 6, { cameras: 0 }), g = sim.actors.filter((a) => a.kind === 'guard'); assert.ok(g.length >= 2); sim.player.hidden = true; const a = g[0], b = g[1]; sim.knockOut(a.id); a.upAt = 1e9;
  Object.assign(b, { x: a.x - 60, y: a.y, facing: 0 }); if (!sim.world.clear(a.x, a.y, b.x, b.y, sim.shut)) Object.assign(b, { x: a.x + 14, y: a.y, facing: Math.PI });
  const events = run(sim, IDLE, HZ * 8); assert.ok(has(events, 'radio')); assert.ok(sim.alarm.peak >= 1);
});

// ---------------------------------------------------------------- the dial
test('the dial moves every number a little at a time, one way only', () => {
  for (const k of TUNING_KEYS) if (k !== 'rollCall') { // 0 there means nobody thinks of it
    const v = Array.from({ length: 51 }, (_, i) => tuningFor(1 + i / 10)[k]), up = v[50] >= v[0], spread = Math.abs(v[50] - v[0]) || 1;
    for (let i = 1; i < v.length; i++) { assert.ok(up ? v[i] >= v[i - 1] - 1e-9 : v[i] <= v[i - 1] + 1e-9, `${k} turns round at ${1 + i / 10}`); assert.ok(Math.abs(v[i] - v[i - 1]) < 0.09 * spread, `${k} jumps at ${1 + i / 10}`); }
  }
});
test('whole nights: known events only, everyone stands on the floor, and they end', () => {
  const known = new Set(EVENTS);
  for (const [d, seed, bot] of [[1, 31, 'expert'], [2.5, 32, 'average'], [4, 33, 'novice'], [6, 34, 'average'], [6, 35, 'rusher']]) {
    const { sim, b } = whole(d, seed, bot); const modes = new Set();
    while (!sim.done) {
      sim.step(b.act(sim)); for (const e of sim.events) assert.ok(known.has(e.type), e.type);
      if (sim.tick % 30 === 0) for (const a of sim.actors) { if (a.gone || a.down || a.kind === 'drone') continue; modes.add(a.mode); assert.ok(Number.isFinite(a.x + a.y) && sim.world.nearOpen(sim.world.open, a.x, a.y, 2) >= 0, `${a.name} is in a wall at ${a.x},${a.y}`); }
    }
    assert.ok(['escaped', 'caught', 'timeout'].includes(sim.outcome)); assert.ok(sim.time <= sim.T.shift + 1); assert.ok(modes.has('routine'));
  }
});
test('a duct takes time, hides you, and comes out where it says', () => {
  const sim = empty(3); if (!sim.vents.length) { const at = (i) => { const h = sim.world.heart[i]; return { x: h.x, y: h.y, outX: h.x, outY: h.y }; }; sim.vents.push({ id: 0, to: 1, ...at(0) }, { id: 1, to: 0, ...at(2) }); }
  const v = sim.vents[0], out = sim.vents[v.to]; put(sim, v.outX, v.outY); for (let i = 0; i < 90 && !sim.player.duct; i++) sim.step(press({ interact: true })); assert.ok(sim.player.duct, 'in it'); assert.equal(sim.player.hidden, true);
  let t = 0; while (sim.player.duct && t < HZ * 6) { sim.step(press({ interact: true })); t++; } assert.ok(t > HZ * 0.8 && t < HZ * 5, `${t} ticks inside`); assert.equal(sim.player.hidden, false); assert.ok(Math.hypot(sim.player.x - out.outX, sim.player.y - out.outY) < 24);
});
test('no floor is cut off, and every duct and hiding place can be walked to', async () => {
  const { generateLevel } = await import('../src/heist/level/index.js');
  for (let seed = 1; seed <= 12; seed++) {
    const d = 1 + (seed % 6), sim = new HeistSim(generateLevel(seed, d), { difficulty: d, seed }), w = sim.world, s = sim.level.spawn, f = w.field(w.open, s.x, s.y);
    for (let c = 0; c < w.open.length; c++) if (w.open[c]) assert.ok(f[c] < 65535, `building ${seed} has a pocket at ${(c % w.nw) * 8},${((c / w.nw) | 0) * 8}`);
    for (const v of sim.vents) assert.ok(w.nearOpen(w.open, v.outX, v.outY, 3) >= 0, `duct ${v.id} of building ${seed} ends nowhere`); let off = 0; for (const h of sim.hides) if (!w.open[w.cellOf(h.sx, h.sy)]) off++; assert.ok(off <= 3, `${off} hiding places nobody can walk to in building ${seed}`);
    sim.level.rooms.forEach((q, i) => assert.ok(!/^the /i.test(sim.roomName(i)), `"in the ${sim.roomName(i)}"`));
  }
});
test('the scripted player lets go of whoever it holds, and leaves by a duct where that is the only way', () => {
  const sim = empty(3), b = makeBot('expert', 3); lamps(sim); put(sim, 200, 800); const a = person(sim, 'guard', 214, 800, 0); sim.knockOut(a.id); a.upAt = 1e9; sim.player.carrying = a.id; b.reset(sim);
  for (let i = 0; i < 4 * HZ && sim.player.carrying !== null; i++) sim.step(b.act(sim)); assert.equal(sim.player.carrying, null, 'still holding on');
  const s = empty(3), at = (i) => { const h = s.world.heart[i]; return { x: h.x, y: h.y, outX: h.x, outY: h.y }; }; s.vents.length = 0; s.vents.push({ id: 0, to: 1, ...at(0) }, { id: 1, to: 0, ...at(2) });
  s.level.doors.forEach((d, i) => { if (d.rooms.includes(0)) for (const c of s.world.doorCells[i]) s.nav[c] = 0; }); const h = s.world.heart[0]; put(s, h.x + 40, h.y); const c = makeBot('expert', 3); c.reset(s); assert.equal(s.player.room, 0);
  for (let i = 0; i < 30 * HZ && !s.player.duct; i++) s.step(c.act(s)); assert.ok(s.player.duct, 'stood still in a room with one way out');
});
test('nobody walks on the spot: pressed into a corner you stand, and people who jam sort it out', async () => {
  const { generateLevel } = await import('../src/heist/level/index.js');
  for (const [seed, x, y] of [[103, 410, 456], [120, 163, 727], [127, 281, 357]]) { // corners where the legs used to go on
    const level = generateLevel(seed, 3); let still = 0;
    for (let k = 0; k < 16; k++) {
      const sim = new HeistSim(level, { difficulty: 3, seed, people: 0, cameras: 0 }), p = sim.player, push = press({ moveX: Math.cos(k * Math.PI / 8), moveY: Math.sin(k * Math.PI / 8) }); put(sim, x, y); run(sim, push, 45);
      for (let i = 0; i < 40; i++) { const ox = p.x, oy = p.y; sim.step(push); const v = Math.hypot(p.vx, p.vy), m = Math.hypot(p.x - ox, p.y - oy) * HZ; assert.ok(v <= m + 1, `building ${seed}, way ${k}: speed ${v.toFixed(0)}, but ${m.toFixed(0)} covered`); if (v < 8) { still++; assert.notEqual(p.pose, 'walk'); } }
    }
    assert.ok(still > 0, `nothing to press against in building ${seed}`);
  }
  // Two pairs in building 2 and a crowd going home in building 8 used to push at each other for up to 9 s.
  for (const seed of [2, 8]) {
    const sim = new HeistSim(generateLevel(seed, 3), { difficulty: 3, seed }), b = makeBot(seed % 2 ? 'person' : 'expert', seed), was = []; b.reset(sim);
    while (!sim.done) {
      for (const a of sim.actors) { const w = was[a.id] ??= { legs: 0, jam: 0 }; w.x = a.x; w.y = a.y; } sim.step(b.act(sim));
      for (const a of sim.actors) {
        const w = was[a.id]; if (!w || a.gone || a.down || a.kind === 'drone') continue; const v = Math.hypot(a.vx, a.vy), stuck = v > 20 && Math.hypot(a.x - w.x, a.y - w.y) * HZ < v * 0.3;
        w.jam = stuck ? w.jam + 1 : 0; w.legs = stuck && (a.pose === 'walk' || a.pose === 'run') ? w.legs + 1 : 0; assert.ok(w.legs < 12, `${a.name} walks on the spot at ${sim.time.toFixed(1)}`); assert.ok(w.jam < 1.5 * HZ, `${a.name} pushes and pushes at ${sim.time.toFixed(1)}`);
      }
    }
  }
});
test('nobody stands at a door all night', () => {
  let breaks = 0, posts = 0, back = 0;
  for (let seed = 1; seed <= 4; seed++) {
    const sim = night(6, seed, { cameras: 0 }), at = sim.actors.filter((a) => a.kind === 'sentry').map((a) => ({ a, h: sim.level.spots[a.home], away: false })); posts += at.length;
    for (let i = 0; i < HZ * 150; i++) { sim.player.hidden = true; sim.step(IDLE); if (i % 30 === 0) for (const q of at) { const far = Math.hypot(q.a.x - q.h.x, q.a.y - q.h.y); if (!q.away && far > 90) { q.away = true; breaks++; } else if (q.away && far < 20) { q.away = false; back++; } } }
  }
  assert.ok(posts > 0 && breaks > 0 && back > 0, `${posts} doors, ${breaks} breaks, ${back} returns`);
});
test('left alone, the night goes on without you', () => {
  const sim = night(3, 8, { cameras: 0 }); sim.player.hidden = true; const from = sim.actors.map((a) => [a.x, a.y]), events = []; let chats = 0;
  for (let i = 0; i < HZ * 120; i++) { sim.player.hidden = true; sim.step(IDLE); for (const e of sim.events) events.push(e.type); if (i % 60 === 0) chats += sim.count('chat'); }
  assert.ok(events.includes('say'), 'people talk'); assert.ok(chats > 0, 'and stop for a word'); assert.equal(sim.alarm.phase, 0); assert.ok(sim.actors.filter((a, i) => Math.hypot(a.x - from[i][0], a.y - from[i][1]) > 40).length >= 3, 'and get about');
});
