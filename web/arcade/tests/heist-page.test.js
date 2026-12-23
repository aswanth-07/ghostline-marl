// The built page itself, run against a small imitation of a browser: real
// events go in, the controls laid over the picture must follow, and everyone
// in the building must really be drawn.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { browser, built } from './heist-browser.js';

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

test('the built page never sends a canvas a number that is not one', () => {
  const b = browser({ search: '?b=3.0-ABC&watch=1' }); script.runInContext(b.g); b.run(0.5); b.settle(); b.run(12); assert.ok(b.g.ghostline.ready); assert.deepEqual(b.bad, []);
});

// With a real canvas for Node (GHOSTLINE_CANVAS, as for tools/film.mjs) look at the pixels.
let make = null; try { make = createRequire(`${process.env.GHOSTLINE_CANVAS || '/opt/node-tools/node_modules'}/`)('@napi-rs/canvas').createCanvas; } catch { /* not on this machine */ }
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
