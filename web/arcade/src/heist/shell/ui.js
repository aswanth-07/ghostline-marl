// A small immediate-mode toolkit for the menus and the heads-up display.
// Everything is painted on the game's canvas in whole "ui pixels", and every
// control also registers a rectangle, so dom.js can lay a real (invisible)
// button or slider over it for the mouse, the keyboard, touch and screen readers.
import { drawText, textWidth, wrap, LINE } from './font.js';
import { dialColor } from './dial.js';

export const INK = { night: '#0c0a1c', deep: '#15122c', panel: '#1e1a3c', raised: '#2b2654', edge: '#443c7a', dim: '#8f8bbd', soft: '#c3c4e6', white: '#f3f6ff', mint: '#4fe3b5', gold: '#ffce5c', coral: '#ff6b6b', violet: '#c45cff', sky: '#7fc8ff' };

// 9 by 9 pictures. Letters pick colours; "." is empty.
const ART = {
  key: ['..ggg....', '.g...g...', '.g...gggg', '.g...g.g.', '..ggg..g.', '.........', '.........', '.........', '.........'],
  heart: ['.........', '.rr...rr.', 'rrwr.rrrr', 'rwrrrrrrr', 'rrrrrrrrr', '.rrrrrrr.', '..rrrrr..', '...rrr...', '....r....'],
  empty: ['.........', '.dd...dd.', 'd..d.d..d', 'd...d...d', 'd.......d', '.d.....d.', '..d...d..', '...d.d...', '....d....'],
  bolt: ['....mm...', '...mm....', '..mm.....', '.mmmmm...', '...mm....', '..mm.....', '.mm......', '.m.......', '.........'],
  clock: ['..wwwww..', '.w.....w.', 'w...w...w', 'w...w...w', 'w...www.w', 'w.......w', 'w.......w', '.w.....w.', '..wwwww..'],
  coin: ['..ggggg..', '.gyyyyyg.', 'gyywgyyyg', 'gywgyyyyg', 'gygyyyyyg', 'gyyyyyyyg', 'gyyyyyyyg', '.gyyyyyg.', '..ggggg..'],
  phone: ['..ddddd..', '..dbbbd..', '..dbwbd..', 'w.dbbbd.w', '.wdbbbdw.', 'w.dbbbd.w', '..ddddd..', '..ddwdd..', '..ddddd..'],
  patch: ['.........', '..ccc....', '.ccccc...', '.ccwccc..', '.cwwwcc..', '..cwcccc.', '...ccccc.', '....ccc..', '.........'],
  pulse: ['.b.....b.', 'b.......b', 'b..www..b', 'b.wbbbw.b', 'b.wbwbw.b', 'b.wbbbw.b', 'b..www..b', 'b.......b', '.b.....b.'],
  pick: ['.......ww', '......ww.', '.....ww..', '....ww...', '...ww....', '..dd.....', '.ddd.....', 'ddd......', 'dd.......'],
  loot: ['...ccc...', '..cwccc..', '.cwccccc.', 'ccccccccc', '.vcccccv.', '..vcccv..', '...vcv...', '....v....', '.........'],
  door: ['.ddddddd.', '.d.....d.', '.d.mmm.d.', '.d.mmm.d.', '.d.mmm.d.', '.d.mmw.d.', '.d.mmm.d.', '.d.mmm.d.', '.ddddddd.'],
  vault: ['.ggggggg.', 'g.......g', 'g..yyy..g', 'g.y.w.y.g', 'g.ywwwy.g', 'g.y.w.y.g', 'g..yyy..g', 'g.......g', '.ggggggg.'],
  dice: ['wwwwwwwww', 'w.......w', 'w.m...m.w', 'w.......w', 'w...m...w', 'w.......w', 'w.m...m.w', 'w.......w', 'wwwwwwwww'],
  people: ['..ww.....', '..ww.bb..', '.wwwwbb..', 'wwwwwwbb.', 'w.ww.wb.b', '..ww.bb..', '.w..wb.b.', '.w..wb.b.', '.........'],
  play: ['.m.......', '.mmm.....', '.mmmmm...', '.mmmmmmm.', '.mmmmmmmm', '.mmmmmmm.', '.mmmmm...', '.mmm.....', '.m.......'],
  eye: ['.........', '..wwwww..', '.w.....w.', 'w..bbb..w', 'w..bwb..w', 'w..bbb..w', '.w.....w.', '..wwwww..', '.........'],
  gear: ['...ddd...', '.d.ddd.d.', '.ddddddd.', 'ddd...ddd', 'ddd...ddd', 'ddd...ddd', '.ddddddd.', '.d.ddd.d.', '...ddd...'],
  hash: ['..s...s..', '..s...s..', 'sssssssss', '..s...s..', '..s...s..', '..s...s..', 'sssssssss', '..s...s..', '..s...s..'],
  plan: ['wwwwwwwww', 'w..w....w', 'w..w....w', 'w..w.wwww', 'w.......w', 'wwww....w', 'w..w.m..w', 'w.......w', 'wwwwwwwww'],
  again: ['..mmmm.m.', '.m....mm.', 'm....mmm.', 'm........', 'm.......m', 'm.......m', '.m.....m.', '..mmmmm..', '.........'],
  pause: ['.........', '.ww...ww.', '.ww...ww.', '.ww...ww.', '.ww...ww.', '.ww...ww.', '.ww...ww.', '.ww...ww.', '.........'],
  hand: ['...w.w...', '.w.w.w...', '.w.w.w.w.', '.w.w.w.w.', '.wwwwwww.', 'w.wwwwww.', '.wwwwwww.', '..wwwww..', '...www...'],
  fist: ['.........', '..wwwww..', '.wswswsw.', '.wswswsw.', '.wwwwwww.', 'wwsssssw.', 'wwwwwwww.', '.wwwwww..', '..wwww...'],
  baton: ['.......rr', '......rwr', '.....rwr.', '....rwr..', '...rwr...', '..rwr....', '.dddd....', 'dddd.....', '.dd......'],
  stun: ['b........', '.b.wwwww.', 'bbbwyyywd', '.b.wwwwwd', 'b....dddd', '......ddd', '......ddd', '......ddd', '.........'],
  smoke: ['.........', '...www...', '..wwwwww.', '.wwswwwww', 'wwwwwswww', 'wswwwwwww', '.wwwsswww', '..www.ww.', '.........'],
  glue: ['.........', '...mm....', '...mm....', '..mmmm...', '..mwmm...', '..mmmm.m.', '.mmmmmmm.', 'mmwmmmmmm', '.mmmmmmm.'],
  up: ['....c....', '...ccc...', '..ccccc..', '.ccccccc.', '...ccc...', '...ccc...', '...ccc...', '...ccc...', '.........'],
};
const TINT = { g: INK.gold, y: '#d9952f', r: INK.coral, w: INK.white, d: '#6e67a6', m: INK.mint, s: INK.soft, b: INK.sky, c: '#ff8fd2', v: '#b54d9a' };
const baked = new Map();
export function icon(ctx, name, x, y, scale = 1, flat = '') {
  const key = name + flat;
  let img = baked.get(key);
  if (!img) {
    const art = ART[name] || ART.eye;
    img = document.createElement('canvas'); img.width = 9; img.height = 9;
    const c = img.getContext('2d');
    art.forEach((row, j) => [...row].forEach((k, i) => { if (k !== '.') { c.fillStyle = flat || TINT[k]; c.fillRect(i, j, 1, 1); } }));
    baked.set(key, img);
  }
  ctx.drawImage(img, Math.round(x), Math.round(y), 9 * scale, 9 * scale);
}
export const hasIcon = (name) => Boolean(ART[name]);

export const ease = (t) => { const x = Math.min(1, Math.max(0, t)); return 1 - (1 - x) ** 3; };

// How many device pixels one ui pixel takes. Letters stay readable on a phone
// and never fill a big screen.
export function uiScale(cssW, cssH, dpr) {
  const fit = cssH > cssW * 1.05 ? Math.max(1.6, Math.min(cssW / 232, cssH / 400)) : Math.max(1.6, Math.min(cssW / 480, cssH / 262));
  return Math.max(1, Math.floor(fit * dpr + 0.35));
}

export class Ui {
  constructor() { this.INK = INK; this.wide = textWidth; this.items = []; this.focus = null; this.hover = null; this.down = null; this.t = 0; this.still = false; this.device = 'keys'; }
  begin(ctx, W, H, scale) {
    this.ctx = ctx; this.scale = scale; this.w = Math.floor(W / scale); this.h = Math.floor(H / scale);
    this.tall = this.h > this.w * 1.05; this.items = [];
    ctx.setTransform(scale, 0, 0, scale, 0, 0); ctx.imageSmoothingEnabled = false;
  }
  end() { this.ctx.setTransform(1, 0, 0, 1, 0, 0); }
  rect(x, y, w, h, color, alpha = 1) { const c = this.ctx, a = c.globalAlpha; c.globalAlpha = a * alpha; c.fillStyle = color; c.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); c.globalAlpha = a; }
  text(text, x, y, o) { return drawText(this.ctx, text, x, y, o); }
  // Wrapped text; returns the height it took.
  para(text, x, y, width, o = {}) {
    const lines = wrap(text, width / (o.scale || 1)), step = (o.step || LINE) * (o.scale || 1);
    lines.forEach((l, i) => this.text(l, x + (o.align ? width * o.align : 0), y + i * step, o));
    return lines.length * step;
  }
  icon(name, x, y, scale = 1, flat = '') { icon(this.ctx, name, x, y, scale, flat); }
  fade(alpha, draw) { const c = this.ctx, a = c.globalAlpha; c.globalAlpha = a * alpha; draw(); c.globalAlpha = a; }
  // A box with its corner pixels cut.
  box(x, y, w, h, fill, { edge = '', alpha = 1 } = {}) {
    x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
    if (edge) { this.rect(x + 1, y, w - 2, h, edge, alpha); this.rect(x, y + 1, w, h - 2, edge, alpha); this.rect(x + 1, y + 1, w - 2, h - 2, fill, alpha); }
    else { this.rect(x + 1, y, w - 2, 1, fill, alpha); this.rect(x, y + 1, w, h - 2, fill, alpha); this.rect(x + 1, y + h - 1, w - 2, 1, fill, alpha); }
  }
  panel(x, y, w, h, alpha = 0.94) { this.box(x + 2, y + 3, w, h, '#000000', { alpha: 0.35 * alpha }); this.box(x, y, w, h, INK.panel, { edge: INK.edge, alpha }); this.rect(x + 2, y + 1, w - 4, 1, '#6a5fb0', 0.5 * alpha); }
  // A side-to-side darkening, in steps, so it reads as pixels.
  scrim(x, y, w, h, side, strength = 0.8) {
    const n = 14, cut = (from, size, i) => Math.round(from + (size * i) / n);
    for (let i = 0; i < n; i++) {
      const a = strength * (1 - i / n) ** 1.4;
      if (side === 'left') { const at = cut(x, w, i); this.rect(at, y, cut(x, w, i + 1) - at, h, INK.night, a); }
      else { const at = cut(y, h, i), size = cut(y, h, i + 1) - at; this.rect(x, side === 'bottom' ? 2 * y + h - at - size : at, w, size, INK.night, a); }
    }
  }
  add(item) { this.items.push(item); return this.focus === item.id; }
  keycap(label, x, y, { color = INK.white } = {}) {
    const w = Math.max(11, textWidth(label) + 6);
    this.box(x, y - 2, w, 13, '#0c0a1c', { edge: '#6e67a6' }); this.rect(x + 1, y + 9, w - 2, 1, '#6e67a6');
    this.text(label, x + w / 2, y + 0, { align: 0.5, color });
    return w;
  }
  button(id, label, x, y, w, { h = 19, kind = 'plain', glyph = '', hint = '', say = '', off = false, delay = 0 } = {}) {
    const on = this.add({ id, kind: 'button', label: say || label, x, y, w, h, off }), hover = this.hover === id, press = this.down === id;
    const main = kind === 'main', lift = press ? 1 : 0;
    const fill = off ? INK.deep : main ? (hover || on ? '#7bf5d0' : INK.mint) : on || hover ? '#3a3370' : INK.raised;
    const edge = on ? INK.white : main ? '#2aa58a' : hover ? '#7d74c4' : INK.edge;
    this.box(x + 1, y + 2, w, h, '#05040e', { alpha: 0.5 });
    this.box(x, y + lift, w, h, fill, { edge });
    if (!off) this.rect(x + 2, y + lift + 1, w - 4, 1, main ? '#c8ffee' : '#5a5198', 0.8);
    const ink = off ? '#5b5687' : main ? '#0b2a2a' : INK.white, gw = glyph ? 14 : 0, tw = textWidth(label), left = kind === 'row' ? x + 7 : Math.round(x + (w - tw - gw) / 2);
    if (glyph) this.icon(glyph, left, y + lift + Math.round((h - 9) / 2), 1, main ? '#0b2a2a' : off ? '#5b5687' : '');
    this.text(label, left + gw, y + lift + Math.round((h - 7) / 2), { color: ink });
    if (hint && this.device === 'keys') this.text(hint, x + w - 6, y + lift + Math.round((h - 7) / 2), { color: main ? '#17594f' : INK.dim, align: 1 });
    if (on && !this.still) { const p = Math.floor(this.t * 3) % 2; this.rect(x - 4 - p, y + h / 2 - 1, 2, 3, INK.white); this.rect(x + w + 2 + p, y + h / 2 - 1, 2, 3, INK.white); }
    return on;
  }
  toggle(id, label, x, y, w, value) {
    const on = this.add({ id, kind: 'toggle', label, x, y, w, h: 17, value });
    if (on || this.hover === id) this.box(x, y, w, 17, INK.raised, { edge: on ? INK.white : '' });
    this.text(label, x + 6, y + 5);
    const tx = x + w - 28;
    this.box(tx, y + 3, 22, 11, value ? '#1d6b5b' : INK.night, { edge: value ? INK.mint : '#6e67a6' });
    this.box(value ? tx + 12 : tx + 1, y + 4, 9, 9, value ? INK.mint : '#8f8bbd');
  }
  // value and the drawn knob run 0 to 1; min, max and step describe the real slider on top.
  range(id, label, x, y, w, value, { min = 0, max = 1, step = 0.05, text = '' } = {}) {
    const on = this.add({ id, kind: 'range', label, x, y, w, h: 17, value, min, max, step, text, trackX: x + w * 0.45, trackW: w * 0.55 - 34 });
    if (on || this.hover === id) this.box(x, y, w, 17, INK.raised, { edge: on ? INK.white : '' });
    this.text(label, x + 6, y + 5);
    const tx = Math.round(x + w * 0.45), tw = Math.round(w * 0.55 - 34), f = (value - min) / (max - min);
    this.rect(tx, y + 7, tw, 3, INK.night); this.rect(tx, y + 7, tw * f, 3, INK.mint);
    this.box(tx + tw * f - 3, y + 4, 6, 9, INK.white);
    this.text(text, x + w - 6, y + 5, { align: 1, color: INK.soft });
  }
  // The difficulty slider: a watching eye that opens as it slides.
  dial(x, y, w, { value, f, label, text, id = 'difficulty', min = 1, max = 6, step = 0.1 }) {
    const on = this.add({ id, kind: 'range', label, x, y: y - 9, w, h: 27, value, min, max, step, text, trackX: x + 9, trackW: w - 18, big: true });
    const tx = x + 9, tw = w - 18, color = dialColor(f), n = Math.max(20, Math.floor(tw / 4)), kx = Math.round(tx + tw * f);
    this.box(x, y - 1, w, 11, INK.night, { edge: on ? INK.white : INK.edge, alpha: 0.95 });
    // Segments rise towards the hard end, so the bar reads as a meter at a glance.
    for (let i = 0; i < n; i++) {
      const g = (i + 0.5) / n, lit = g <= f, bx = Math.round(tx + tw * (i / n));
      this.rect(bx, y + 2, Math.max(1, Math.floor(tw / n) - 1), 5, lit ? dialColor(g) : '#2a254f');
      if (lit) this.rect(bx, y + 2, Math.max(1, Math.floor(tw / n) - 1), 1, '#ffffff', 0.35);
    }
    for (let i = 0; i <= 5; i++) { const nx = Math.round(tx + (tw * i) / 5); this.rect(nx, y + 12, 1, 2, INK.dim, 0.7); this.text(String(i + 1), nx + 1, y + 16, { align: 0.5, color: Math.abs(f * 5 - i) < 0.26 ? INK.white : INK.dim }); }
    this.eye(kx, y + 4, f, color, on || this.hover === id || this.down === id);
    return 25;
  }
  eye(cx, cy, f, color, lively) {
    const r = lively ? 10 : 9, open = Math.round(1 + f * 5), blink = !this.still && (this.t * 0.7) % 3.1 < 0.09, o = blink ? 0 : open;
    for (let j = -r; j <= r; j++) { const h = Math.round(Math.sqrt(r * r - j * j)); this.rect(cx - h, cy + j, h * 2 + 1, 1, '#05040e'); }
    for (let j = -r + 1; j < r; j++) { const h = Math.round(Math.sqrt((r - 1) ** 2 - j * j)); this.rect(cx - h, cy + j, h * 2 + 1, 1, color); }
    this.rect(cx - 4, cy - r + 2, 8, 1, '#ffffff', 0.5);
    if (!o) { this.rect(cx - 6, cy, 13, 1, '#05040e'); return; }
    for (let j = -o; j <= o; j++) { const h = Math.round(6 * Math.sqrt(Math.max(0, 1 - (j / (o + 0.6)) ** 2))); this.rect(cx - h, cy + j, h * 2 + 1, 1, '#ffffff'); }
    const look = this.still ? 0 : Math.round(Math.sin(this.t * 1.1) * 2), p = Math.min(o, 2);
    this.rect(cx + look - 1, cy - p, 3, p * 2 + 1, '#15122c'); this.rect(cx + look, cy - p, 1, 1, '#ffffff');
  }
  field(id, label, x, y, w, value, { bad = false, hint = '', max = 60 } = {}) {
    const on = this.add({ id, kind: 'text', label, x, y, w, h: 21, value, max });
    this.box(x, y, w, 21, INK.night, { edge: bad ? INK.coral : on ? INK.white : '#6e67a6' });
    const shown = value.length > 26 ? `...${value.slice(-24)}` : value;
    const tw = shown ? this.text(shown, x + 7, y + 7) : (this.text(hint, x + 7, y + 7, { color: '#5f5a8c' }), 0);
    if (on && Math.floor(this.t * 2) % 2 === 0) this.rect(x + 8 + tw, y + 5, 1, 11, INK.white);
  }
}

// Names for the controls, by what is in the player's hands.
export const NAMES = {
  keys: { move: 'WASD', sneak: 'Shift', dash: 'Space', interact: 'E', strike: 'F', tool: 'Q', nextTool: 'X', map: 'Tab', pause: 'Esc', restart: 'R', take: 'T', speed: 'V', sight: 'G' },
  pad: { move: 'Stick', sneak: 'LB', dash: 'A', interact: 'X', strike: 'RT', tool: 'B', nextTool: 'Y', map: 'Back', pause: 'Start', restart: 'Y', take: 'Y', speed: 'RB', sight: 'LB' },
  touch: { move: 'Left thumb', sneak: 'Sneak', dash: 'Dash', interact: 'Use', strike: 'Hit', tool: 'Throw', nextTool: 'Next', map: 'Map', pause: 'Pause' },
};
// A sentence with key caps in it: ['Hold ', { key: 'sneak' }, ' to sneak'].
export function sentence(ui, parts, x, y, { align = 0, color = INK.white } = {}) {
  const names = NAMES[ui.device] || NAMES.keys, wide = (p) => (typeof p === 'string' ? textWidth(p) : Math.max(11, textWidth(names[p.key]) + 6) + 1);
  let at = Math.round(x - parts.reduce((n, p) => n + wide(p), 0) * align);
  for (const p of parts) { if (typeof p === 'string') ui.text(p, at, y, { color, shadow: '#05040e' }); else ui.keycap(names[p.key], at, y); at += wide(p); }
  return at;
}
export const sentenceWidth = (ui, parts) => parts.reduce((n, p) => n + (typeof p === 'string' ? textWidth(p) : Math.max(11, textWidth((NAMES[ui.device] || NAMES.keys)[p.key]) + 6) + 1), 0);
export const clockText = (s) => { const t = Math.max(0, Math.ceil(s - 1e-6)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
