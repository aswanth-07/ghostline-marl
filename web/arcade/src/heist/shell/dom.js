// The page side: one canvas, a layer of real but invisible controls laid over
// the painted ones, and every browser event turned into a call on the app.
import { uiScale } from './ui.js';

const el = (tag, props = {}) => Object.assign(document.createElement(tag), props);

export class Page {
  constructor(app, { stage, canvas, layer, live }) {
    this.app = app; this.stage = stage; this.canvas = canvas; this.layer = layer; this.live = live; this.nodes = new Map(); this.said = ''; this.last = 0; this.slow = 0; this.quality = 1;
    this.ctx = canvas.getContext('2d', { alpha: false }); this.resize(); this.listen();
  }
  resize() {
    const r = this.stage.getBoundingClientRect(), dpr = Math.min(3, globalThis.devicePixelRatio || 1) * this.quality;
    this.cssW = Math.max(1, r.width); this.cssH = Math.max(1, r.height); this.left = r.left; this.top = r.top; this.dpr = dpr;
    const w = Math.round(this.cssW * dpr), h = Math.round(this.cssH * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    this.ui = uiScale(w / dpr, h / dpr, dpr) / dpr; // css pixels per ui pixel
  }
  typing() { return document.activeElement?.type === 'text'; }
  listen() {
    const { app, stage } = this, on = (target, type, f, o) => target.addEventListener(type, f, o);
    on(globalThis, 'resize', () => this.resize());
    on(globalThis, 'keydown', (e) => {
      if (e.metaKey || e.altKey || (e.ctrlKey && e.code !== 'ControlLeft')) return;
      if (e.code === 'Tab' && !app.playing) return; // the browser's own way through the controls
      if (app.key(e.code, true, e.repeat, this.typing())) e.preventDefault();
    });
    on(globalThis, 'keyup', (e) => { app.key(e.code, false); if (e.code === 'Space' && !this.typing()) e.preventDefault(); });
    // Leaving the window must never leave a key stuck or a guard walking up unseen.
    on(globalThis, 'blur', () => { app.input.clear(); if (!app.watching) app.pause(); });
    on(document, 'visibilitychange', () => { if (document.hidden) { app.input.clear(); if (app.playing) app.pause(); app.audio.pause(true); } else { this.last = 0; if (app.playing) app.audio.pause(false); } });
    on(stage, 'contextmenu', (e) => e.preventDefault());
    const at = (e) => [(e.clientX - this.left) / this.ui, (e.clientY - this.top) / this.ui];
    on(this.canvas, 'pointerdown', (e) => {
      app.audio.unlock(); const [x, y] = at(e);
      if (!app.playing) return;
      e.preventDefault(); if (app.ending) { app.input.taps.add('go'); return; }
      if (e.pointerType === 'mouse') { app.input.device = 'keys'; app.ui.device = 'keys'; if (!app.watching) app.input.press(e.button === 2 ? 'tool' : 'strike', 'keys', true); return; }
      try { this.canvas.setPointerCapture(e.pointerId); } catch { /* already gone */ }
      const action = app.touchAt(x, y);
      if (action || (x < app.ui.w * 0.55 && !app.watching)) app.input.touchStart(e.pointerId, x, y, action, 26);
      else app.input.device = 'touch';
    });
    on(this.canvas, 'pointermove', (e) => { if (e.pointerType === 'mouse') app.input.mouse = { x: (e.clientX - this.left) * this.dpr, y: (e.clientY - this.top) * this.dpr }; else { const [x, y] = at(e); app.input.touchMove(e.pointerId, x, y); } });
    for (const type of ['pointerup', 'pointercancel']) on(this.canvas, type, (e) => app.input.touchEnd(e.pointerId));
    on(this.canvas, 'wheel', (e) => { if (app.playing) app.nextTool(e.deltaY > 0 ? 1 : -1); }, { passive: true });
    on(globalThis, 'pointerdown', (e) => { if (e.pointerType !== 'mouse') { app.input.device = 'touch'; app.ui.device = 'touch'; } }, true);
  }
  make(item) {
    const { app } = this, id = item.id; let n;
    if (item.kind === 'range') { n = el('input', { type: 'range' }); n.addEventListener('input', () => app.slide(id, Number(n.value))); }
    else if (item.kind === 'text') { n = el('input', { type: 'text', autocomplete: 'off', spellcheck: false, maxLength: 200 }); n.addEventListener('input', () => app.type(id, n.value)); }
    else { n = el('button', { type: 'button' }); n.addEventListener('click', (e) => { app.press(id); if (e.detail) n.blur(); }); if (item.kind === 'toggle') n.setAttribute('role', 'switch'); }
    n.className = `c ${item.kind}`;
    n.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') app.ui.hover = id; });
    n.addEventListener('pointerleave', () => { if (app.ui.hover === id) app.ui.hover = null; if (app.ui.down === id) app.ui.down = null; });
    n.addEventListener('pointerdown', () => { app.ui.down = id; app.audio.unlock(); }); n.addEventListener('pointerup', () => { app.ui.down = null; });
    // A click moves no ring; the keyboard does.
    n.addEventListener('focus', () => { if (item.kind === 'text' || n.matches(':focus-visible')) app.ui.focus = id; });
    this.layer.append(n); return n;
  }
  // Lay the real controls over what was just painted.
  sync() {
    const { app, nodes } = this, keep = new Set(), k = this.ui;
    for (const i of app.ui.items) {
      if (i.kind === 'touch') continue;
      keep.add(i.id); let n = nodes.get(i.id);
      if (n && n.kindOf !== i.kind) { n.remove(); nodes.delete(i.id); n = null; }
      if (!n) { n = this.make(i); n.kindOf = i.kind; nodes.set(i.id, n); }
      const range = i.kind === 'range', x = range ? i.trackX - 9 : i.x, w = range ? i.trackW + 18 : i.w, box = `translate(${(x * k).toFixed(1)}px,${(i.y * k).toFixed(1)}px)`;
      if (n.box !== box || n.wide !== w || n.high !== i.h) { n.style.transform = box; n.style.width = `${w * k}px`; n.style.height = `${i.h * k}px`; n.box = box; n.wide = w; n.high = i.h; if (range) n.style.setProperty('--thumb', `${18 * k}px`); }
      const label = i.text && range ? `${i.label}` : i.label; if (n.label !== label) { n.setAttribute('aria-label', label); n.label = label; }
      if (range) { if (n.min !== String(i.min)) { n.min = i.min; n.max = i.max; n.step = i.step; } if (Number(n.value) !== i.value) n.value = i.value; if (n.says !== i.text) { n.setAttribute('aria-valuetext', i.text); n.says = i.text; } }
      else if (i.kind === 'toggle') { const v = String(Boolean(i.value)); if (n.on !== v) { n.setAttribute('aria-checked', v); n.on = v; } }
      else if (i.kind === 'text') { if (n.value !== i.value) n.value = i.value; }
      else if (n.disabled !== Boolean(i.off)) n.disabled = Boolean(i.off);
    }
    for (const [id, n] of nodes) if (!keep.has(id)) { n.remove(); nodes.delete(id); }
    const want = app.ui.focus && nodes.get(app.ui.focus);
    if (want && document.activeElement !== want) want.focus({ preventScroll: true });
    if (app.screen === 'code' && !app.ui.focus) app.ui.focus = 'code-text';
    if (app.news.spoken !== this.said) { this.said = app.news.spoken; this.live.textContent = this.said; }
    const cursor = app.playing && !app.watching ? 'crosshair' : 'default'; if (this.cursor !== cursor) { this.canvas.style.cursor = cursor; this.cursor = cursor; }
  }
  frame(now) {
    const dt = this.last ? (now - this.last) / 1000 : 1 / 60; this.last = now;
    let pads = null; try { pads = navigator.getGamepads?.(); } catch { pads = null; }
    this.app.frame(this.ctx, this.canvas.width, this.canvas.height, { dt, dpr: this.dpr, pads });
    this.sync();
    // On a machine that can't keep up, draw fewer pixels rather than fewer frames.
    this.slow = dt > 1 / 40 && dt < 0.2 ? this.slow + 1 : Math.max(0, this.slow - 0.5);
    if (this.slow > 90 && this.quality > 0.5 && this.dpr > 1) { this.quality *= 0.75; this.slow = 0; this.resize(); }
  }
  start() { const go = (now) => { requestAnimationFrame(go); this.frame(now); }; requestAnimationFrame(go); }
}
