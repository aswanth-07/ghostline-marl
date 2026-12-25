// A small imitation of a browser: enough for the built page to run in Node.
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { memory, stubContext } from './heist-stub.js';

export const late = new Map(); // files the page fetches after its first script, by name
export function browser({ w = 1280, h = 720, dpr = 1, search = '', canvas = null } = {}) { // canvas(w, h) makes a real one, to see what is drawn
  const bad = []; // numbers that are not numbers, sent to a canvas
  const watched = (ctx) => new Proxy(ctx, { get(t, k) { const v = t[k]; return typeof v === 'function' ? (...a) => { if (a.some((x) => typeof x === 'number' && !Number.isFinite(x)) && bad.length < 20) bad.push(`${String(k)}(${a.map((x) => (typeof x === 'object' ? 'picture' : x)).join(', ')})`); return v.apply(t, a); } : v; }, set(t, k, v) { t[k] = v; return true; } });
  let frame = null, active = null, now = 0; const moved = [], live = {};
  class Node {
    constructor(tag) { this.tag = tag; this.type = tag; this.style = { setProperty() {} }; this.attrs = {}; this.on = {}; this.kids = []; this.width = 300; this.height = 150; }
    addEventListener(t, f) { (this.on[t] ||= []).push(f); }
    fire(t, e = {}) { const ev = { type: t, pointerType: 'mouse', button: 0, detail: 0, clientX: 0, clientY: 0, pointerId: 1, stopped: false, preventDefault() { this.stopped = true; }, ...e }; for (const f of this.on[t] || []) f(ev); return ev; }
    setAttribute(k, v) { this.attrs[k] = String(v); } append(n) { this.kids.push(n); n.parent = this; } remove() { if (this.parent) this.parent.kids = this.parent.kids.filter((k) => k !== this); this.gone = true; }
    getBoundingClientRect() { return { left: 0, top: 0, width: w, height: h }; } getContext() { return (this.ctx ||= watched(stubContext(w, h).ctx)); } matches() { return true; } focus() { active = this; this.fire('focus'); } blur() { active = null; } setPointerCapture() {}
  }
  const ids = Object.fromEntries(['stage', 'screen', 'controls', 'live', 'boot'].map((k) => [k, new Node(k)])), doc = new Node('document'), win = new Node('window');
  if (canvas) { const c = canvas(w, h), n = ids.screen; for (const k of ['addEventListener', 'fire', 'setAttribute', 'getBoundingClientRect', 'setPointerCapture']) c[k] = Node.prototype[k]; Object.assign(c, { on: n.on, attrs: {}, style: {} }); ids.screen = c; }
  Object.assign(doc, { hidden: false, getElementById: (id) => ids[id], createElement: (t) => { if (canvas && t === 'canvas') return canvas(1, 1); const n = new Node(t); if (t === 'canvas') n.width = n.height = 1; return n; } });
  doc.head = new Node('head'); doc.head.append = (n) => { const f = late.get(n.src); if (f) { f.runInContext(g); n.onload?.(); } else n.onerror?.(); };
  Object.defineProperty(doc, 'activeElement', { get: () => active });
  const g = { document: doc, location: { search, hash: '', origin: 'https://x.test', pathname: '/', replace: (u) => moved.push(u) }, history: { replaceState: (a, b, u) => { live.url = u; } }, navigator: { getGamepads: () => [], clipboard: { writeText: async (t) => { live.copied = t; } } }, localStorage: memory(), devicePixelRatio: dpr, crypto: globalThis.crypto, performance, URLSearchParams, structuredClone, setTimeout, clearTimeout, console, requestAnimationFrame: (f) => { frame = f; }, addEventListener: win.addEventListener.bind(win) };
  g.globalThis = g; vm.createContext(g);
  const run = (s) => { for (let i = 0; i < Math.max(1, Math.round(s * 60)); i++) { now += 1000 / 60; frame(now); } };
  const settle = () => { for (let i = 0; i < 2000 && !g.ghostline.ready; i++) run(0); }; // until the building is painted, however slow the machine
  return { g, bad, ids, win, doc, run, settle, moved, live, control: (label) => ids.controls.kids.find((k) => k.attrs['aria-label']?.startsWith(label)) };
}
// Builds the site into a folder and hands back the game's own script.
export function built(out) {
  const made = spawnSync(process.execPath, [fileURLToPath(new URL('../build.mjs', import.meta.url)), '--out', out], { encoding: 'utf8' }); if (made.status) throw new Error(made.stderr);
  const report = JSON.parse(readFileSync(join(out, 'build-report.json'), 'utf8')), { mind, brain, duel, runner, guards } = report.heist; for (const { file } of [mind, brain, duel, runner, guards]) late.set(file, new vm.Script(readFileSync(join(out, file), 'utf8'), { filename: file })); return new vm.Script(readFileSync(join(out, report.heist.file), 'utf8'), { filename: report.heist.file });
}
