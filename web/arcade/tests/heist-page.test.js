// The built page itself, run against a small imitation of a browser: real
// events go in, the controls laid over the picture must follow, and everyone
// in the building must really be drawn.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { browser, built, late } from './heist-browser.js';

const out = mkdtempSync(join(tmpdir(), 'ghostline-page-')), script = built(out); rmSync(out, { recursive: true, force: true });
test('the built page starts, plays, pauses and shares', () => {
  const b = browser(); script.runInContext(b.g); b.run(0.2); assert.ok(b.ids.boot.gone); assert.ok(b.g.GHOSTLINE_RELEASE.heistAudio);
  const slider = b.ids.controls.kids.find((k) => k.type === 'range'); assert.equal(Number(slider.min), 1); assert.equal(Number(slider.max), 6); assert.ok(slider.attrs['aria-valuetext']);
  slider.value = '3.3'; slider.fire('input'); b.run(0.6); assert.equal(b.g.ghostline.mission.difficulty, 3.3);
  b.control('Play').fire('click'); b.run(0.2); b.settle(); assert.equal(b.g.ghostline.screen, 'play'); assert.match(b.live.url, /\?b=3\.3-/); assert.equal(b.control('Play'), undefined);
  const p = b.g.ghostline.run.sim.player, x = [p.x, p.y]; for (const code of ['KeyW', 'KeyA']) { assert.ok(b.win.fire('keydown', { code }).stopped); b.run(0.4); b.win.fire('keyup', { code }); } assert.ok(Math.hypot(p.x - x[0], p.y - x[1]) > 5);
  b.win.fire('keydown', { code: 'KeyD' }); b.win.fire('blur'); b.run(0.05); assert.equal(b.g.ghostline.screen, 'pause'); assert.equal(b.g.ghostline.input.held.size, 0);
  b.control('Keep going').fire('click'); b.run(0.1); assert.equal(b.g.ghostline.screen, 'play');
  assert.equal(b.win.fire('keydown', { code: 'KeyR', ctrlKey: true }).stopped, false, 'the browser keeps its own shortcuts');
  const w = browser({ search: '?b=2.0-ABC&watch=1', w: 390, h: 844, dpr: 3 }); script.runInContext(w.g); w.run(0.5); w.settle(); assert.ok(w.g.ghostline.watching); w.g.ghostline.finish(); w.run(0.1); w.control('Share').fire('click'); assert.equal(w.live.copied, 'https://x.test/?b=2.0-000ABC&watch=1');
  const old = browser({ search: '?seed=9&mode=x' }); script.runInContext(old.g); assert.deepEqual(old.moved, ['classic.html?seed=9&mode=x']);
});

test('the agent comes in a file of its own: the page waits for it, and does without it', () => {
  // Slow: the runner behind the title stands still, then sets off. Nobody presses anything.
  const [name, file] = [...late][0], slow = browser(), wait = []; slow.doc.head.append = (n) => wait.push(n); script.runInContext(slow.g); slow.run(0.1); slow.settle(); slow.run(1);
  assert.equal(wait.length, 1); assert.equal(wait[0].src, name); const title = slow.g.ghostline.attract, p = title.sim.player, x = [p.x, p.y]; assert.deepEqual([p.x, p.y], x); assert.equal(title.driver.ready, false);
  file.runInContext(slow.g); wait[0].onload(); slow.run(8); assert.ok(title.stats.dist > 20, 'the agent never set off');
  // Watching waits behind the loading picture instead of showing somebody who does nothing.
  const w = browser({ search: '?b=2.0-ABC&watch=1' }), q = []; w.doc.head.append = (n) => q.push(n); script.runInContext(w.g); w.run(3); const app = w.g.ghostline; assert.equal(app.ready, false); assert.equal(app.run.sim.tick, 0); assert.equal(q.length, 2, 'the code and what the agent learned'); for (const n of q) { assert.equal(app.ready, false); late.get(n.src).runInContext(w.g); n.onload(); } w.settle(); w.run(1); assert.ok(app.run.sim.tick > 30); assert.ok(app.watching);
});

test('the smoothness readout is off unless the address asks for it', () => {
  const b = browser({ search: '?b=3.0-ABC' }); script.runInContext(b.g); b.run(1); assert.equal(b.g.ghostline.frames, undefined); assert.equal(b.ids.stage.kids.length, 0);
  const m = browser({ search: '?b=3.0-ABC&fps=1' }); script.runInContext(m.g); m.run(2); const r = m.g.ghostline.frames; assert.ok(Math.abs(r.fps - 60) < 0.2, `${r.fps}`); assert.equal(r.gap.worst, 16.7); assert.equal(r.late, 0); assert.match(m.ids.stage.kids[0].textContent, /60 fps over \d+ frames, 0 late/);
});

test('the built page never sends a canvas a number that is not one', () => {
  const b = browser({ search: '?b=3.0-ABC&watch=1' }); script.runInContext(b.g); b.run(0.5); b.settle(); b.run(12); assert.ok(b.g.ghostline.ready); assert.deepEqual(b.bad, []);
});

test('a vent on the built page: the second file draws the way through, and without it the trip still ends', () => {
  for (const here of [true, false]) {
    const b = browser({ search: '?b=3.0-ABC' }); if (!here) b.doc.head.append = () => {}; script.runInContext(b.g); b.run(0.2); b.settle(); b.control('Play')?.fire('click'); b.run(0.2); b.settle(); const app = b.g.ghostline, sim = app.run.sim, p = sim.player, r = app.renderer, v = sim.vents[0]; assert.ok(v, 'this building has a vent');
    for (const a of sim.actors) a.gone = true; sim.cameras.length = 0; p.x = v.outX; p.y = v.outY; b.win.fire('keydown', { code: 'KeyE' }); for (let i = 0; i < 40 && !p.duct; i++) b.run(1 / 60); b.win.fire('keyup', { code: 'KeyE' }); assert.ok(p.duct, 'in they go');
    const seen = new Set(); let n = 0; while ((p.duct || r.duct) && n++ < 400) { b.run(1 / 60); if (r.duct) seen.add(r.duct.body?.pose || 'crawl'); } assert.deepEqual([...seen], here ? ['dive', 'crawl', 'climb'] : []); assert.equal(p.duct, null); assert.deepEqual(b.bad, []); assert.equal(app.screen, 'play');
  }
});

test('the way out on the built page: the second file shows the getaway, and without it the night still ends', () => {
  for (const here of [true, false]) {
    const b = browser({ search: '?b=3.0-ABC' }); if (!here) b.doc.head.append = () => {}; script.runInContext(b.g); b.run(0.2); b.settle(); b.control('Play')?.fire('click'); b.run(0.2); b.settle(); const app = b.g.ghostline, sim = app.run.sim, p = sim.player, r = app.renderer, q = sim.exits[0]; assert.equal(Boolean(r.gate), here);
    for (const a of sim.actors) a.gone = true; sim.cameras.length = 0; sim.goal.keys = sim.goal.need; sim.goal.vault = sim.goal.exit = q.open = true; p.x = q.x; p.y = q.y; b.run(1 / 60); assert.equal(sim.outcome, 'escaped');
    const seen = new Set(); let n = 0; while (app.screen === 'play' && n++ < 600) { b.run(1 / 60); if (r.gate?.s) seen.add(r.gate.out ? 'gone' : 'keys'); } assert.deepEqual([...seen], here ? ['keys', 'gone'] : []); assert.equal(app.screen, 'results'); if (here) assert.ok(n > 120, 'it was cut short'); b.run(0.5); assert.deepEqual(b.bad, []);
  }
});

// With a real canvas for Node (GHOSTLINE_CANVAS, as for tools/film.mjs) look at the pixels.
let make = null; try { make = createRequire(`${process.env.GHOSTLINE_CANVAS || join(process.cwd(), 'node_modules')}/`)('@napi-rs/canvas').createCanvas; } catch { /* not on this machine */ }
test('the runner and the guards are drawn on the built page', { skip: make ? false : 'no canvas for Node here' }, () => {
  const W = 1280, H = 720, b = browser({ search: '?b=3.0-00005A', w: W, h: H, canvas: make }); script.runInContext(b.g); b.run(0.2); b.control('Play').fire('click'); b.run(0.2); b.settle(); b.run(1);
  const app = b.g.ghostline, r = app.renderer, ctx = b.ids.screen.getContext('2d'), sim = app.run.sim, p = sim.player, far = sim.objectives.find((o) => o.kind === 'vault');
  // Paint the same instant with somebody here and with them far away: where they stood must change.
  const shot = () => { r.draw(ctx, W, H, sim, {}); return ctx.getImageData(0, 0, W, H).data; }, put = (o, x, y) => { o.x = x; o.y = y; };
  const drawn = (one, two, x, y) => { const c = r.camera, z = c.zoom, X = (x - c.x) * z + W / 2, Y = (y - c.y) * z + H / 2; let n = 0; for (let j = -34 * z; j < 0; j++) for (let i = -10 * z; i < 10 * z; i++) { const k = (Math.round(Y + j) * W + Math.round(X + i)) * 4; if (Math.abs(one[k] - two[k]) + Math.abs(one[k + 1] - two[k + 1]) + Math.abs(one[k + 2] - two[k + 2]) > 60) n++; } return n / (20 * 34 * z * z); };
  for (const a of sim.actors) put(a, far.x, far.y);
  const x = p.x, y = p.y, none = (put(p, far.x, far.y), shot()); put(p, x, y); const runner = shot();
  assert.ok(drawn(runner, none, x, y) > 0.2, `only ${drawn(runner, none, x, y).toFixed(2)} of the runner is there`);
  for (const kind of new Set(sim.actors.map((a) => a.kind))) { const a = sim.actors.find((q) => q.kind === kind); r.walk.get(a.id).show = 1; a.mode = 'sleep'; put(a, x + 24, y); const seen = shot(); put(a, far.x, far.y); assert.ok(drawn(seen, runner, x + 24, y) > 0.1, `only ${drawn(seen, runner, x + 24, y).toFixed(2)} of the ${kind} is there`); }
});

test('on the built page a guard who sees you comes, swings and hits, and darts can be seen', { skip: make ? false : 'no canvas for Node here' }, () => {
  const W = 1280, H = 720, b = browser({ search: '?b=3.0-000005', w: W, h: H, canvas: make }); script.runInContext(b.g); b.run(0.2); b.control('Play').fire('click'); b.run(0.2); b.settle(); b.run(3);
  const app = b.g.ghostline, sim = app.run.sim, p = sim.player, w = sim.world, r = app.renderer, seen = [], times = {}, react = app.react.bind(app); app.react = (events) => { for (const e of events) { seen.push(e.type); times[e.type] ??= sim.time; } react(events); };
  // Stand the runner in the open where a calm guard is already looking, `far` units ahead.
  const face = (far) => { for (const a of sim.actors) if (a.kind === 'guard' && !a.down && !a.gone && a.mode !== 'chat') for (const off of [0, 0.25, -0.25]) { const t = a.facing + off, x = a.x + Math.cos(t) * far, y = a.y + Math.sin(t) * far, c = w.cellOf(x, y); if (c >= 0 && sim.nav[c] && w.clear(a.x, a.y, x, y, sim.shut) && w.strideClear(sim.nav, a.x, a.y, x, y)) { p.x = x; p.y = y; return a; } } return null; };
  let who = null; for (let i = 0; i < 400 && !who; i++) { b.run(0.1); who = face(130); } assert.ok(who, 'no guard with room in front'); seen.length = 0; const t0 = sim.time, hearts = p.health; for (let i = 0; !seen.includes('hit') && sim.time - t0 < 9; i++) { b.run(0.1); if (i < 40 && i % 10 === 9 && !seen.includes('spot') && who.awareness === 0) who = face(130) || who; } // somebody whose round turned a corner just then never looked: step in front again
  for (const e of ['spot', 'windup', 'strike', 'hit']) assert.ok(seen.includes(e), `no ${e} in nine seconds of standing in front of a guard`); assert.ok(p.health < hearts); assert.ok(times.spot <= times.windup && times.windup < times.strike);
  // And from further off, with a stun gun: the dart itself must be on the picture.
  let shot = null; for (let i = 0; i < 60 && !shot && !sim.done; i++) { p.health = 3; p.safe = p.slow = 0; const a = face(170); if (a) { a.armed = true; a.shotAt = 0; } for (let k = 0; k < 80 && !shot && !sim.done; k++) { b.run(1 / 60); shot = sim.shots.find((s) => s.t > 3) || null; } }
  assert.ok(shot, 'nobody ever fired'); const ctx = b.ids.screen.getContext('2d'), look = () => { r.draw(ctx, W, H, sim, {}); return ctx.getImageData(0, 0, W, H).data; }, one = look(); sim.shots.length = 0; const two = look(), c = r.camera, X = (shot.x - c.x) * c.zoom + W / 2, Y = (shot.y - shot.z - c.y) * c.zoom + H / 2; let n = 0;
  for (let j = -8; j <= 8; j++) for (let i = -8; i <= 8; i++) { const k = (Math.round(Y + j) * W + Math.round(X + i)) * 4; if (one[k] - two[k] + one[k + 1] - two[k + 1] + one[k + 2] - two[k + 2] > 60) n++; } assert.ok(n > 12, `the dart changes only ${n} dots`);
});

test('when the agent cannot be fetched, the run is yours instead of stuck', async () => {
  const w = browser({ search: '?b=2.0-ABC&watch=1' }); w.doc.head.append = (n) => n.onerror(new Error('offline')); script.runInContext(w.g); await new Promise((r) => { setTimeout(r, 5); });
  w.run(0.2); w.settle(); w.run(0.5); const app = w.g.ghostline; assert.equal(app.watching, false); assert.equal(app.screen, 'play'); assert.ok(app.run.sim.tick > 5);
});

test('the title and the first night open before the agents arrive, and the watched agent is the best one', () => {
  const b = browser(), loaded = []; const own = b.doc.head.append; b.doc.head.append = (n) => { loaded.push(() => own.call(b.doc.head, n)); }; script.runInContext(b.g); b.settle(); b.run(1);
  const app = b.g.ghostline; assert.equal(app.screen, 'title'); assert.equal(app.ready, true); assert.equal(loaded.length, 1); loaded[0](); b.run(2); assert.equal(app.attract.driver.id, 'skilled'); assert.ok(app.attract.sim.tick > 60); const best = app.makeAgent(); assert.equal(best.label, 'Prodigy'); assert.equal(best.sort, 'Trained agent'); assert.equal(best.ready, false); assert.equal(loaded.length, 2); loaded[1](); assert.ok(best.ready); assert.deepEqual(b.bad, []);
});
