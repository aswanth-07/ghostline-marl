// The built page itself, run against a small imitation of a browser: real
// events go in, and the controls laid over the picture must follow.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { memory, stubContext } from './heist-stub.js';

function browser({ w = 1280, h = 720, dpr = 1, search = '' } = {}) {
  let frame = null, active = null, now = 0; const moved = [], live = {};
  class Node {
    constructor(tag) { this.tag = tag; this.type = tag; this.style = { setProperty() {} }; this.attrs = {}; this.on = {}; this.kids = []; this.width = 300; this.height = 150; }
    addEventListener(t, f) { (this.on[t] ||= []).push(f); }
    fire(t, e = {}) { const ev = { type: t, pointerType: 'mouse', button: 0, detail: 0, clientX: 0, clientY: 0, pointerId: 1, stopped: false, preventDefault() { this.stopped = true; }, ...e }; for (const f of this.on[t] || []) f(ev); return ev; }
    setAttribute(k, v) { this.attrs[k] = String(v); } append(n) { this.kids.push(n); n.parent = this; } remove() { if (this.parent) this.parent.kids = this.parent.kids.filter((k) => k !== this); this.gone = true; }
    getBoundingClientRect() { return { left: 0, top: 0, width: w, height: h }; } getContext() { return (this.ctx ||= stubContext(w, h).ctx); } matches() { return true; } focus() { active = this; this.fire('focus'); } blur() { active = null; } setPointerCapture() {}
  }
  const ids = Object.fromEntries(['stage', 'screen', 'controls', 'live', 'boot'].map((k) => [k, new Node(k)])), doc = new Node('document'), win = new Node('window');
  Object.assign(doc, { hidden: false, getElementById: (id) => ids[id], createElement: (t) => { const n = new Node(t); if (t === 'canvas') n.width = n.height = 1; return n; } });
  Object.defineProperty(doc, 'activeElement', { get: () => active });
  const g = { document: doc, location: { search, hash: '', origin: 'https://x.test', pathname: '/', replace: (u) => moved.push(u) }, history: { replaceState: (a, b, u) => { live.url = u; } }, navigator: { getGamepads: () => [], clipboard: { writeText: async (t) => { live.copied = t; } } }, localStorage: memory(), devicePixelRatio: dpr, crypto: globalThis.crypto, performance, URLSearchParams, structuredClone, setTimeout, clearTimeout, console, requestAnimationFrame: (f) => { frame = f; }, addEventListener: win.addEventListener.bind(win) };
  g.globalThis = g; vm.createContext(g);
  const run = (s) => { for (let i = 0; i < Math.max(1, Math.round(s * 60)); i++) { now += 1000 / 60; frame(now); } };
  const settle = () => { for (let i = 0; i < 2000 && !g.ghostline.ready; i++) run(0); }; // until the building is painted, however slow the machine
  return { g, ids, win, doc, run, settle, moved, live, control: (label) => ids.controls.kids.find((k) => k.attrs['aria-label']?.startsWith(label)) };
}
test('the built page starts, plays, pauses and shares', async (t) => {
  const out = mkdtempSync(join(tmpdir(), 'ghostline-page-')); t.after(() => rmSync(out, { recursive: true, force: true }));
  const made = spawnSync(process.execPath, [fileURLToPath(new URL('../build.mjs', import.meta.url)), '--out', out], { encoding: 'utf8' }); assert.equal(made.status, 0, made.stderr);
  const report = JSON.parse(readFileSync(join(out, 'build-report.json'), 'utf8')), script = new vm.Script(readFileSync(join(out, report.heist.file), 'utf8'));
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
