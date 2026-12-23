// What is said and thought, drawn in the building: speech, the mark that fills
// as someone makes up their mind, the key to press, and arrows at the edge.
import { LINE, widthOf, wrap, write } from '../art/font.js';
import { arrow, icon } from '../art/icons.js';

const { PI, abs, atan2, floor, hypot, max, min, round, sin } = Math;
const over = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const PAPER = { say: ['#1c1638', '#f6f0e2', '#cfc4d6', '#2a2048'], loud: ['#4a0c24', '#fff1e4', '#ffb8a0', '#8c1230'], radio: ['#0e2446', '#dff2ff', '#9ccbe8', '#16406c'], cold: ['#0c2a38', '#d8fff6', '#8ce0d0', '#0e4a50'] };
const WORDS = { key: 'Take the key', loot: 'Take it', vault: 'Crack the vault', hide: 'Hide', unhide: 'Step out', switch: 'Light switch', console: 'Use the console', door: 'Open the door', pick: 'Force the door', vent: 'Crawl in', takedown: 'Put to sleep', drag: 'Drag', drop: 'Let go', stash: 'Hide them here' };
const CALM = { sleep: ['#a8c4ff', 'Zzz'], hum: ['#ffe08c', 'note'] };
const NOTICE = '#fff2b8', WARY = '#ffb43c', HOT = '#ff4a5c', MINT = '#4ff0b8';

export class Marks {
  constructor(make) { this.make = make; this.kept = new Map(); this.reset(); }
  reset() { this.talk = new Map(); this.minds = new Map(); this.shown = null; this.taken = []; this.box = { l: 0, t: 0, r: 1e4, b: 1e4 }; }
  pic(v) { let c = this.kept.get(v); if (!c) { c = this.make(v.w, v.h); const g = c.getContext('2d'), im = g.createImageData(v.w, v.h); new Uint32Array(im.data.buffer).set(v.px); g.putImageData(im, 0, 0); this.kept.set(v, c); } return c; }
  // Finds room for a box near where it belongs, clear of all that is already
  // spoken for, or answers null: the lesser of two labels gives way. `mem` keeps
  // the last place, so that nothing hops about.
  place(q, mem, sides = 12, up = 5) {
    const B = this.box, free = ([dx, dy]) => { const v = { x: q.x + dx, y: q.y + dy, w: q.w, h: q.h }; return v.x >= B.l && v.x + v.w <= B.r && v.y >= B.t && v.y + v.h <= B.b + 8 && !this.taken.some((o) => over(v, o)); };
    let at = mem.at && free(mem.at) && (mem.at[0] || mem.at[1] ? !free([0, 0]) : true) ? mem.at : null; for (let k = 0; !at && k <= up; k++) for (const s of k ? [0, -1, 1] : [0, -0.5, 0.5, -1, 1]) { const o = [round(s * sides), -k * 9]; if (free(o)) { at = o; break; } }
    if (!at) { mem.at = null; return null; } const from = mem.now || at; mem.at = at; mem.now = from.map((v, i) => abs(at[i] - v) < 1 ? at[i] : v + (at[i] - v) * 0.3); const v = { x: q.x + round(mem.now[0]), y: q.y + round(mem.now[1]), w: q.w, h: q.h }; this.taken.push(v); return v;
  }
  stamp(g, v, x, y) { g.drawImage(this.pic(v), round(x - v.w / 2), round(y - v.h)); }

  // ------------------------------------------------------------------ speech
  bubble(text, tone) {
    const lines = wrap(text, 112), w = max(15, Math.max(...lines.map(widthOf)) + 11), h = lines.length * LINE + 6, c = this.make(w, h + 5), g = c.getContext('2d'), [ink, paper, shade] = PAPER[tone], m = floor(w / 2);
    g.fillStyle = ink; g.fillRect(2, 0, w - 4, h); g.fillRect(0, 2, w, h - 4); g.fillRect(1, 1, w - 2, h - 2); for (let i = 0; i < 5; i++) g.fillRect(m - 3 + floor(i / 2), h - 1 + i, 7 - i, 1);
    g.fillStyle = paper; g.fillRect(2, 1, w - 4, h - 2); g.fillRect(1, 2, w - 2, h - 4); g.fillStyle = shade; g.fillRect(2, h - 2, w - 4, 1); g.fillStyle = paper; for (let i = 0; i < 4; i++) g.fillRect(m - 2 + floor((i + 1) / 2), h - 2 + i, max(1, 5 - i - (i & 1)), 1);
    // the whole line stands there faintly from the start, and is inked in as it is spoken
    g.fillStyle = shade; lines.forEach((s, i) => write(g, s, floor((w - widthOf(s)) / 2), 4 + i * LINE)); return { c, g, w, h, lines, ink: PAPER[tone][3], row: 0, col: 0, x: 0, n: 0 };
  }
  snore(g, x, y, t, color) { g.fillStyle = color; for (let i = 0; i < 3; i++) { const k = (t * 0.5 + i / 3) % 1; g.globalAlpha = k < 0.8 ? 1 : 0.4; write(g, i ? 'z' : 'Z', x + 3 + round(k * 9 + sin(k * 9) * 1.5), y - round(k * 16)); } g.globalAlpha = 1; }
  // Writes the words as they are spoken.
  speak(b, n) { b.g.fillStyle = b.ink; while (b.n < n && b.row < b.lines.length) { const s = b.lines[b.row]; if (!b.col) b.x = floor((b.w - widthOf(s)) / 2); if (b.col >= s.length) { b.row++; b.col = 0; continue; } b.x = write(b.g, s[b.col], b.x, 4 + b.row * LINE); b.col++; b.n++; } }

  // insets move the camera's middle; `keep` only holds labels off a strip of the screen.
  draw(g, r, sim, opts, people, X, Y, w, h, Z) {
    const t = r.time, p = sim.player, pad = opts.insets || {}, box = this.box = { l: 6 + (pad.left || 0) / Z, t: 5 + max(pad.top || 0, opts.keep?.top || 0) / Z, r: w - 8 - (pad.right || 0) / Z, b: h - 8 - (pad.bottom || 0) / Z }, all = opts.sight || opts.reveal || opts.title, still = opts.reducedMotion, talk = [], minds = [], ask = opts.focus || opts.title ? null : this.ask(r, p, opts, X, Y); this.taken = ask ? [ask] : [];
    for (const it of people) {
      const a = it.actor; if (a === p) continue; const top = round(it.y) - Y + round(it.s.anchors.head?.[1] ?? -42) - 4, sx = round(it.x) - X, far = hypot(a.x - p.x, a.y - p.y), near = far < 250;
      // the words
      let b = this.talk.get(a.id); if (!a.say || opts.title) { if (b) this.talk.delete(a.id); b = null; } else if (!b || b.text !== a.say) { const tone = a.mood === 'hunting' ? 'loud' : a.pose === 'radio' ? 'radio' : a.kind === 'drone' ? 'cold' : 'say'; b = { text: a.say, t, ...this.bubble(a.say, tone) }; this.talk.set(a.id, b); }
      const seen = it.show > 0.4 || a.sees || all;
      if (b && (seen || near)) { const age = t - b.t; { this.speak(b, still ? 999 : 5 + floor(age * 90)); const x = round(max(box.l, min(box.r - b.w, sx - b.w / 2))); talk.push({ b, x, y: max(box.t, top - b.h - 6 - (age < 0.1 ? 2 : 0)), w: b.w, h: b.h + 4, a: seen ? 1 : 0.62, d: far - (a.mood === 'hunting' ? 400 : 0) - (seen ? 100 : 0) }); } }
      if (!(it.show > 0.3 || a.sees || all)) continue;
      if (a.down) { if (it.flat !== null && !a.dragged) this.snore(g, sx + round(it.s.anchors.head?.[0] || 0), round(it.y) - Y + round(it.s.anchors.head?.[1] ?? -8) - 4, t, (a.upAt ?? Infinity) - (sim.tick || 0) < 240 ? WARY : CALM.sleep[0]); continue; }
      // the mark over their head
      const m = this.minds.get(a.id) || { hot: 0, t: 0 }, hunting = a.mood === 'hunting' || a.pose === 'strike' || a.pose === 'windup'; if (hunting !== m.hot) { m.hot = hunting; m.t = t; } this.minds.set(a.id, m); const pop = still ? 0 : max(0, 0.22 - (t - m.t)) * 40, y = top - (b ? b.h + 12 : 0) - pop;
      if (hunting) { if (!b || t - m.t < 0.7) minds.push([icon('hey', t - m.t < 0.12 ? '#ffffff' : HOT), sx, y, m, 2]); }
      else if (a.awareness > 0.03) minds.push([icon('ask', a.awareness > 0.66 ? HOT : a.awareness > 0.33 ? WARY : NOTICE, { fill: round(max(0.1, a.awareness) * 10) / 10 }), sx, y, m, 1 + a.awareness]);
      else if (!b && (a.mood === 'wary' || a.mood === 'alarmed') && a.kind !== 'hound') minds.push([icon('ask', WARY), sx, y + (still ? 0 : round(sin(t * 5 + a.id) * 0.8)), m, 0]);
      else if (!b && a.mode === 'sleep') this.snore(g, sx, top, t, CALM.sleep[0]);
      else if (!b && a.kind === 'cleaner' && a.pose === 'walk' && !still) { const k = (t * 0.45 + a.id * 0.3) % 2; if (k < 1) { g.globalAlpha = k > 0.75 ? 0.5 : 1; this.stamp(g, icon('note', '#ffe08c'), sx + 7 + round(sin(k * 8) * 2), top - round(k * 9)); g.globalAlpha = 1; } }
      else if (!b && a.pose === 'stunned') for (let i = 0; i < 3; i++) { const k = t * 4 + (i * PI * 2) / 3; this.stamp(g, icon('star', '#ffe08c'), sx + round(Math.cos(k) * 9), top + 3 + round(sin(k) * 3)); }
    }
    // what matters most finds its place first: the key to press, the loudest and nearest voices, marks, then the rest
    minds.sort((a, b) => b[4] - a[4]); const mark = ([v, x, y, m]) => { const q = this.place({ x: round(x - v.w / 2), y: max(box.t, round(y - v.h)), w: v.w, h: v.h }, m, 9, 3); if (q) g.drawImage(this.pic(v), q.x, q.y); }; for (const q of minds) if (q[4] > 1.3) mark(q);
    talk.sort((a, b) => a.d - b.d); for (const q of talk) { const v = this.place(q, q.b); if (!v) continue; g.globalAlpha = q.a; g.drawImage(q.b.c, v.x, v.y); g.globalAlpha = 1; } for (const q of minds) if (q[4] <= 1.3) mark(q);
    if (!opts.focus && !opts.title) { if (ask) this.prompt(g, ask); this.edges(g, r, sim, opts, X, Y, box); }
  }

  // -------------------------------------------------------- the key to press
  // Where the words go, worked out first so that nothing else is put over them.
  ask(r, p, opts, X, Y) {
    const q = p.prompt, hold = p.hold || 0; const slow = (p.vx || 0) ** 2 + (p.vy || 0) ** 2 < 500; if (!q || opts.prompt === false || (!slow && (q.kind === 'door' || q.kind === 'switch' || q.kind === 'drop')) || p.pose === 'caught' || p.pose === 'stunned' || p.pose === 'cheer') { this.shown = null; return null; } const id = `${q.kind}${q.id}`; if (!this.shown || this.shown.id !== id) this.shown = { id, t: r.time }; const age = r.time - this.shown.t, label = opts.promptLabel ?? 'E', word = q.kind === 'door' && r.last?.doors?.[q.id]?.open > 0.5 ? 'Shut the door' : WORDS[q.kind] || q.kind, cap = max(13, widthOf(label) + 8);
    let x = round(q.x) - X, y = round(q.y) - Y - (q.kind === 'door' || q.kind === 'pick' ? 56 : q.kind === 'takedown' ? 64 : 40) + (age < 0.06 ? 4 : age < 0.12 ? 1 : 0); const px = round(p.x) - X, py = round(p.y) - Y; if (abs(x - px) < 30 && y > py - 64 && y < py - 4) y = min(y, py - 62); const wide = widthOf(word), W = cap + wide + 9, bar = q.need > 0 || hold > 0;
    if (r.blows?.closing) return hold > 0.01 ? { x: px - 24, y: py - 10, w: 48, h: 22, hold, bar: 1 } : null; // a blow is coming: nothing may cover it
    return { x: x - floor(W / 2), y: y - 1, w: W, h: bar ? 22 : 16, label, word, cap, wide, hold, bar };
  }
  prompt(g, { x: left, y: top, label, word, cap, wide, hold, bar, w: W }) {
    const y = top + 1, press = hold > 0.01 ? 1 : 0;
    if (word) { g.fillStyle = '#120e2a'; g.globalAlpha = 0.82; g.fillRect(left + cap + 1, y + 1, wide + 8, 12); g.globalAlpha = 1; g.fillStyle = '#f6f0e2'; write(g, word, left + cap + 5, y + 4);
    g.fillStyle = '#120e2a'; g.fillRect(left + 1, y - 1, cap - 2, 16); g.fillRect(left, y, cap, 14); g.fillStyle = '#8a84b0'; g.fillRect(left + 1, y + 2, cap - 2, 12 - 1); g.fillStyle = '#fbf7ee'; g.fillRect(left + 1, y + press * 2, cap - 2, 11); g.fillStyle = '#231c44'; if (label) write(g, label, left + round((cap - widthOf(label)) / 2), y + 2 + press * 2); else g.fillRect(left + (cap >> 1) - 2, y + 3 + press * 2, 5, 5); }
    if (bar) { g.fillStyle = '#120e2a'; g.fillRect(left, y + 16, W, 5); g.fillStyle = '#4a4870'; g.fillRect(left + 1, y + 17, W - 2, 3); const n = round((W - 2) * min(1, hold)); g.fillStyle = MINT; g.fillRect(left + 1, y + 17, n, 3); g.fillStyle = '#d8fff0'; g.fillRect(left + 1, y + 17, n, 1); if (n > 0 && n < W - 2) g.fillRect(left + n, y + 17, 1, 3); }
  }

  // ------------------------------------------- things past the edge of the picture
  edges(g, r, sim, opts, X, Y, box) {
    const p = sim.player, t = r.time, cx = (box.l + box.r) / 2, cy = (box.t + box.b) / 2, goal = sim.goal || {}, out = [];
    const put = (x, y, color, name, size) => { const sx = x - X, sy = y - Y; if (sx > box.l + 4 && sx < box.r - 4 && sy > box.t + 4 && sy < box.b + 26) return; const dx = sx - cx, dy = sy - cy, k = min((box.r - box.l - 26) / 2 / (abs(dx) || 1e-6), (box.b - box.t - 26) / 2 / (abs(dy) || 1e-6)), a = atan2(dy, dx); out.push({ x: cx + dx * k, y: cy + dy * k, turn: ((round((a * 8) / PI) % 16) + 16) % 16, color, name, size, d: hypot(x - p.x, y - p.y) }); };
    const left = (sim.objectives || []).filter((o) => !o.taken && o.kind === 'key'); for (const o of left) put(o.x, o.y, '#ffd66b', 'key'); if (!left.length && !goal.vault) for (const o of sim.objectives || []) if (o.kind === 'vault' && !o.taken) put(o.x, o.y, MINT, 'gem'); if (goal.vault) { const ex = (sim.exits || []).filter((e) => e.open !== false).sort((a, b) => hypot(a.x - p.x, a.y - p.y) - hypot(b.x - p.x, b.y - p.y))[0]; if (ex) put(ex.x, ex.y, MINT, 'door'); }
    for (const a of sim.actors || []) if (!a.gone && !a.down && (a.sees || a.mood === 'hunting') && hypot(a.x - p.x, a.y - p.y) < 700) put(a.x, a.y, a.mood === 'hunting' ? HOT : WARY, null);
    for (const q of out) { const hot = !q.name, k = opts.reducedMotion ? 0 : round(sin(t * (hot ? 11 : 3)) * (hot ? 1.4 : 0.9)), c = Math.cos((q.turn * PI) / 8), s = sin((q.turn * PI) / 8); g.globalAlpha = hot ? 1 : 0.86; if (q.name) this.stamp(g, icon(q.name, q.color), q.x - c * 7, q.y - s * 7 + 5); const v = arrow(q.turn, q.color); g.drawImage(this.pic(v), round(q.x + c * (5 + k)) - 8, round(q.y + s * (5 + k)) - 8); g.globalAlpha = 1; }
  }
}
