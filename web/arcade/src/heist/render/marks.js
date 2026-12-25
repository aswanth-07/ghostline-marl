// What is said and thought, drawn in the building: speech, the mark that fills
// as someone makes up their mind, the key to press, and arrows at the edge.
import { LINE, widthOf, wrap, write } from '../art/font.js';
import { arrow, icon } from '../art/icons.js';

const { PI, abs, atan2, cos, floor, hypot, max, min, round, sin } = Math;
const over = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const PAPER = { say: ['#1c1638', '#f6f0e2', '#cfc4d6', '#2a2048'], loud: ['#4a0c24', '#fff1e4', '#ffb8a0', '#8c1230'], radio: ['#0e2446', '#dff2ff', '#9ccbe8', '#16406c'], cold: ['#0c2a38', '#d8fff6', '#8ce0d0', '#0e4a50'] };
const WORDS = { key: 'Take the key', loot: 'Take it', vault: 'Crack the vault', hide: 'Hide', unhide: 'Step out', switch: 'Light switch', console: 'Use the console', door: 'Open the door', pick: 'Force the door', vent: 'Crawl in', takedown: 'Put to sleep', arm: 'Swap weapons', drag: 'Drag', drop: 'Let go', stash: 'Hide them here', chute: 'Down the chute! Loud, but gone for ages', seat: 'Sit them down, as if asleep' };
const INTO = { skip: 'Into the skip. Room for two', hamper: 'Under the laundry', trunk: 'Into the trunk', soil_bin: 'Under the soil', locker: 'Into the locker', cabinet: 'Into the cabinet', cubicle: 'Into the cubicle', drape: 'Behind the curtain', curtain: 'Behind the curtain', clothes_rail: 'Among the coats', suit_rack: 'Among the suits', dust_sheet: 'Under the dust sheet', cart: 'Into the cart' };
const CALM = { sleep: ['#a8c4ff', 'Zzz'], hum: ['#ffe08c', 'note'] };
const SAW = 'They saw you go in!', NOTICE = '#fff2b8', WARY = '#ffb43c', HOT = '#ff4a5c', MINT = '#4ff0b8';

const HOME = [0, 0];
export class Marks {
  constructor(make) { this.make = make; this.kept = new Map(); this.reset(); }
  reset() { this.talk = new Map(); this.minds = new Map(); this.shown = null; this.taken = []; this.bare = []; this.said = []; this.me = null; this.box = { l: 0, t: 0, r: 1e4, b: 1e4 }; }
  pic(v) { let c = this.kept.get(v); if (!c) { c = this.make(v.w, v.h); const g = c.getContext('2d'), im = g.createImageData(v.w, v.h); new Uint32Array(im.data.buffer).set(v.px); g.putImageData(im, 0, 0); this.kept.set(v, c); } return c; }
  // Finds room for a box near where it belongs, clear of all that is already
  // spoken for, or answers null: the lesser of two labels gives way. `mem` keeps
  // the last place, so that nothing hops about. Nothing placed here ever stands on the runner.
  place(q, mem, sides = 12, up = 5) {
    const B = this.box, free = ([dx, dy]) => { const v = { x: q.x + dx, y: q.y + dy, w: q.w, h: q.h }; return v.x >= B.l && v.x + v.w <= B.r && v.y >= B.t && v.y + v.h <= B.b + 8 && !this.taken.some((o) => over(v, o)) && !(this.me && over(v, this.me)); };
    let at = mem.at && free(mem.at) && (mem.at[0] || mem.at[1] ? !free([0, 0]) : true) ? mem.at : null; for (let k = 0; !at && k <= up; k++) for (const s of k ? [0, -1, 1, -2, 2] : [0, -0.5, 0.5, -1, 1, -1.5, 1.5, -2, 2, -2.5, 2.5]) { const o = [round(s * sides), -k * 9]; if (free(o)) { at = o; break; } }
    if (!at) { mem.at = null; return null; } const from = mem.now || at; mem.at = at; mem.now = from.map((v, i) => abs(at[i] - v) < 1 ? at[i] : v + (at[i] - v) * 0.3); let v = { x: q.x + round(mem.now[0]), y: q.y + round(mem.now[1]), w: q.w, h: q.h }; if (this.me && over(v, this.me)) { mem.now = at; v = { x: q.x + at[0], y: q.y + at[1], w: q.w, h: q.h }; } this.taken.push(v); return v;
  }
  stamp(g, v, x, y) { g.drawImage(this.pic(v), round(x - v.w / 2), round(y - v.h)); }

  // ------------------------------------------------------------------ speech
  bubble(text, tone) {
    const lines = wrap(text, 112), w = max(15, Math.max(...lines.map(widthOf)) + 11), h = lines.length * LINE + 6, c = this.make(w, h), g = c.getContext('2d'), [ink, paper, shade] = PAPER[tone];
    g.fillStyle = ink; g.fillRect(2, 0, w - 4, h); g.fillRect(0, 2, w, h - 4); g.fillRect(1, 1, w - 2, h - 2);
    g.fillStyle = paper; g.fillRect(2, 1, w - 4, h - 2); g.fillRect(1, 2, w - 2, h - 4); g.fillStyle = shade; g.fillRect(2, h - 2, w - 4, 1);
    // the whole line stands there faintly from the start, and is inked in as it is spoken
    g.fillStyle = shade; lines.forEach((s, i) => write(g, s, floor((w - widthOf(s)) / 2), 4 + i * LINE)); return { c, g, w, h, lines, tone, ink: PAPER[tone][3], row: 0, col: 0, x: 0, n: 0 };
  }
  // Speech never stands on the runner or on a warning on the floor. It takes the nearest free place about the speaker, the far side from the runner first; with none, it gives way.
  settle(q, b, away) {
    const B = this.box, free = ([dx, dy]) => { const v = { x: q.x + dx, y: q.y + dy, w: q.w, h: q.h }; return v.x >= B.l && v.x + v.w <= B.r && v.y >= B.t && v.y + v.h <= B.b && !this.taken.some((o) => over(v, o)) && !this.bare.some((o) => over(v, o)); };
    const home = free(HOME); b.calm = home ? (b.calm || 0) + 1 : 0; let at = home && (!b.at || b.at === HOME || b.calm > 30) ? HOME : b.at && b.at !== HOME && free(b.at) ? b.at : null;
    if (!at) { const side = (q.w >> 1) + 15; b.tries ||= [0, 6, 12, 24, side, side + 16].flatMap((x) => [-1, 1].flatMap((s) => [x < side ? 0 : 12, -9, -18, -27, -36, -45, 0].map((y) => [x * s, y]))); at = b.tries.filter(free).map((v) => [v, abs(v[0]) + abs(v[1]) * 1.3 + (v[0] * away < 0 ? 14 : 0)]).sort((m, n) => m[1] - n[1])[0]?.[0]; }
    if (!at) { b.at = b.now = null; return null; } b.now = !b.now || hypot(at[0] - b.now[0], at[1] - b.now[1]) > 20 ? at : b.now.map((v, i) => (abs(at[i] - v) < 1 ? at[i] : v + (at[i] - v) * 0.3)); b.at = at;
    const v = { x: q.x + round(b.now[0]), y: q.y + round(b.now[1]), w: q.w, h: q.h }; this.taken.push(v); this.said.push(v); return v;
  }
  tail(g, b, v, sx) { const [ink, paper] = PAPER[b.tone], x = max(v.x + 4, min(v.x + b.w - 5, sx)), y = v.y + b.h; g.fillStyle = ink; for (let i = 0; i < 5; i++) g.fillRect(x - 3 + floor(i / 2), y - 1 + i, 7 - i, 1); g.fillStyle = paper; for (let i = 0; i < 4; i++) g.fillRect(x - 2 + floor((i + 1) / 2), y - 2 + i, max(1, 5 - i - (i & 1)), 1); }
  // Where nothing may be said: about the runner, and along each blow on its way.
  clear(r, p, people, X, Y) {
    const out = [{ x: round(p.x) - X - 13, y: round(p.y) - Y - 46, w: 26, h: 54 }]; for (const it of people) { const q = r.blows?.now?.get(it.actor.id); if (!q || q.left <= 0) continue; for (let u = 12; u < q.reach; u += 14) { const w = (q.shape === 'wedge' ? min(q.wide, u) : q.wide) + 5; out.push({ x: it.x + cos(q.facing) * u - X - w, y: it.y + sin(q.facing) * u - Y - w, w: w * 2, h: w * 2 }); } } return out;
  }
  // Somebody has lent them sunglasses. Nobody will ever know.
  shades(g, x, y, facing) { const s = sin(facing), c = cos(facing); if (s < -0.5) return; const u = x + round(c * 2); g.fillStyle = '#0c0a18'; g.fillRect(u - 4, y + 3, 8, 1); g.fillRect(u - 4, y + 4, 3, 2); g.fillRect(u + 1, y + 4, 3, 2); g.fillStyle = '#7fd8ff'; g.fillRect(u - 3, y + 4, 1, 1); g.fillRect(u + 2, y + 4, 1, 1); }
  snore(g, x, y, t, color) { g.fillStyle = color; for (let i = 0; i < 3; i++) { const k = (t * 0.5 + i / 3) % 1; g.globalAlpha = k < 0.8 ? 1 : 0.4; write(g, i ? 'z' : 'Z', x + 3 + round(k * 9 + sin(k * 9) * 1.5), y - round(k * 16)); } g.globalAlpha = 1; }
  // Writes the words as they are spoken.
  speak(b, n) { b.g.fillStyle = b.ink; while (b.n < n && b.row < b.lines.length) { const s = b.lines[b.row]; if (!b.col) b.x = floor((b.w - widthOf(s)) / 2); if (b.col >= s.length) { b.row++; b.col = 0; continue; } b.x = write(b.g, s[b.col], b.x, 4 + b.row * LINE); b.col++; b.n++; } }

  // insets move the camera's middle; `keep` only holds labels off a strip of the screen.
  draw(g, r, sim, opts, people, X, Y, w, h, Z) {
    const t = r.time, p = sim.player, pad = opts.insets || {}, box = this.box = { l: 6 + (pad.left || 0) / Z, t: 5 + max(pad.top || 0, opts.keep?.top || 0) / Z, r: w - 8 - (pad.right || 0) / Z, b: h - 8 - max(pad.bottom || 0, opts.keep?.bottom || 0) / Z }, all = opts.sight || opts.title, still = opts.reducedMotion, talk = [], minds = [], ask = opts.focus || opts.title ? null : this.ask(r, p, opts, X, Y); this.taken = ask ? [ask] : []; this.me = opts.title ? null : { x: round(p.x) - X - 11, y: round(p.y) - Y - 45, w: 22, h: 48 }; const dial = opts.title ? null : this.nerves(r, sim, p, ask, X, Y); if (dial) this.taken.push(dial); this.bare = opts.title ? [] : this.clear(r, p, people, X, Y); this.said = []; this.at = { X, Y };
    for (const it of people) {
      const a = it.actor; if (a === p) continue; const top = round(it.y) - Y + round(it.s.anchors.head?.[1] ?? -42) - 4, sx = round(it.x) - X, far = hypot(a.x - p.x, a.y - p.y), near = far < 250;
      // the words
      let b = this.talk.get(a.id); if (!a.say || opts.title) { if (b) this.talk.delete(a.id); b = null; } else if (!b || b.text !== a.say) { const tone = a.mood === 'hunting' ? 'loud' : a.pose === 'radio' ? 'radio' : a.kind === 'drone' ? 'cold' : 'say'; b = { text: a.say, t, ...this.bubble(a.say, tone) }; this.talk.set(a.id, b); }
      const seen = it.show > 0.4 || a.sees || all;
      if (b && (seen || near)) { const age = t - b.t; { this.speak(b, still ? 999 : 5 + floor(age * 90)); const x = round(max(box.l, min(box.r - b.w, sx - b.w / 2))); talk.push({ b, sx, away: sx - round(p.x) + X, x, y: max(box.t, top - b.h - 6 - (age < 0.1 ? 2 : 0)), w: b.w, h: b.h + 4, a: seen ? 1 : 0.62, d: far - (a.mood === 'hunting' ? 400 : 0) - (seen ? 100 : 0) }); } }
      if (!(it.show > 0.3 || a.sees || all)) continue;
      if (a.down) { if (a.seat) this.shades(g, sx + round(it.s.anchors.head?.[0] || 0), round(it.at ?? it.y) - Y + round(it.s.anchors.head?.[1] ?? -20), a.facing); if ((it.flat !== null || a.seat) && !a.dragged) this.snore(g, sx + round(it.s.anchors.head?.[0] || 0), round(it.y) - Y + round(it.s.anchors.head?.[1] ?? -8) - 4, t, (a.upAt ?? Infinity) - (sim.tick || 0) < 240 ? WARY : CALM.sleep[0]); continue; }
      // the mark over their head
      const m = this.minds.get(a.id) || { hot: 0, t: 0 }, hunting = a.mood === 'hunting' || a.pose === 'strike' || a.pose === 'windup'; if (hunting !== m.hot) { m.hot = hunting; m.t = t; } this.minds.set(a.id, m); const pop = still ? 0 : max(0, 0.22 - (t - m.t)) * 40, y = top - (b ? b.h + 12 : 0) - pop;
      if (a.open > (sim.tick || 0) || a.pose === 'stunned' || a.pose === 'down') { for (let i = 0; i < 3; i++) { const k = t * 5 + (i * PI * 2) / 3; this.stamp(g, icon('star', '#ffe08c'), sx + round(cos(k) * 9), top + 3 + round(sin(k) * 3)); } }
      else if (hunting) { if (!b || t - m.t < 0.7) minds.push([icon('hey', t - m.t < 0.12 ? '#ffffff' : HOT), sx, y, m, 2]); }
      else if (a.awareness > 0.03) minds.push([icon('ask', a.awareness > 0.66 ? HOT : a.awareness > 0.33 ? WARY : NOTICE, { fill: round(max(0.1, a.awareness) * 10) / 10 }), sx, y, m, 1 + a.awareness]);
      else if (!b && (a.mood === 'wary' || a.mood === 'alarmed') && a.kind !== 'hound') minds.push([icon('ask', WARY), sx, y + (still ? 0 : round(sin(t * 5 + a.id) * 0.8)), m, 0]);
      else if (!b && a.mode === 'sleep') { if (a.pose === 'sit') this.snore(g, sx + round(it.s.anchors.head?.[0] || 0), top, t, CALM.sleep[0]); }
      else if (!b && a.kind === 'cleaner' && a.pose === 'walk' && !still) { const k = (t * 0.45 + a.id * 0.3) % 2; if (k < 1) { g.globalAlpha = k > 0.75 ? 0.5 : 1; this.stamp(g, icon('note', '#ffe08c'), sx + 7 + round(sin(k * 8) * 2), top - round(k * 9)); g.globalAlpha = 1; } }
    }
    // what matters most finds its place first: the key to press, the loudest and nearest voices, marks, then the rest
    minds.sort((a, b) => b[4] - a[4]); const mark = ([v, x, y, m]) => { const q = this.place({ x: round(x - v.w / 2), y: max(box.t, round(y - v.h)), w: v.w, h: v.h }, m, 9, 3); if (q) g.drawImage(this.pic(v), q.x, q.y); }; for (const q of minds) if (q[4] > 1.3) mark(q);
    talk.sort((a, b) => a.d - b.d); for (const q of talk) { const v = this.settle(q, q.b, q.away); if (!v) continue; g.globalAlpha = q.a; g.drawImage(q.b.c, v.x, v.y); this.tail(g, q.b, v, q.sx); g.globalAlpha = 1; } for (const q of minds) if (q[4] <= 1.3) mark(q);
    if (!opts.focus && !opts.title) { if (ask) this.prompt(g, ask); if (dial) this.dial(g, dial, still ? 0 : t); this.edges(g, r, sim, opts, X, Y, box); }
  }

  // -------------------------------------------------------- the key to press
  // Where the words go, worked out first so that nothing else is put over them.
  ask(r, p, opts, X, Y) {
    if (!p.prompt && opts.prompt !== false) return this.known(r, p, X, Y);
    const q = p.prompt, hold = p.hold || (q?.kind === 'vault' && r.last?.objectives?.[q.id]?.progress) || 0, slow = (p.vx || 0) ** 2 + (p.vy || 0) ** 2 < 500; if (!q || opts.prompt === false || (!slow && (q.kind === 'door' || q.kind === 'switch' || q.kind === 'drop')) || p.pose === 'caught' || p.pose === 'stunned' || p.pose === 'cheer') { this.shown = null; return null; } const id = `${q.kind}${q.id}`; if (!this.shown || this.shown.id !== id) this.shown = { id, t: r.time }; const age = r.time - this.shown.t, label = opts.promptLabel ?? 'E', word = q.kind === 'door' && r.last?.doors?.[q.id]?.open > 0.5 ? 'Shut the door' : this.into(r.last, q) || WORDS[q.kind] || q.kind, cap = max(13, widthOf(label) + 8);
    let x = round(q.x) - X, y = round(q.y) - Y - (q.kind === 'door' || q.kind === 'pick' ? 56 : q.kind === 'takedown' ? 64 : 40) + (age < 0.06 ? 4 : age < 0.12 ? 1 : 0); const px = round(p.x) - X, py = round(p.y) - Y; const wide = widthOf(word), W = cap + wide + 9, bar = q.need > 0 || hold > 0; if (abs(x - px) < W / 2 + 11 && y > py - 68 && y < py + 3) y = py - (bar ? 68 : 62);
    if (r.blows?.closing) return hold > 0.01 ? { x: px - 24, y: py - 10, w: 48, h: 22, hold, bar: 1 } : null; // a blow is coming: nothing may cover it
    const inside = q.kind === 'unhide' && !(p.burst > 0), left = q.kind === 'unhide' && p.grabBy >= 0 ? (p.burst > 0 ? p.grab / max(1, p.give) : p.grab / 48) : 0; return { x: x - floor(W / 2), y: y - 1, w: W, h: bar || left ? 22 : 16, label, word, cap, wide, hold: left || hold, bar: bar || left > 0, known: inside && (p.grabBy >= 0 || word === SAW) }; // red while somebody knows
  }
  // What goes where, and who is in there already.
  into(sim, q) { if (q.kind === 'arm' && q.id >= 1000) { const a = sim?.actors?.[q.id - 1000], mine = sim?.player?.weapon; return `${mine && mine !== (a?.armed ? 'stun' : 'baton') ? 'Swap for' : 'Take'} their ${a?.armed ? 'stun gun' : 'baton'}`; } if (q.kind === 'unhide') return this.inside(sim, sim.player); const h = (q.kind === 'stash' || q.kind === 'hide') && sim?.hides?.[q.id]; return !h ? '' : q.kind === 'stash' ? INTO[h.kind] || 'Into the leaves' : h.under >= 0 ? `Squeeze in with ${sim.actors[h.under].name}` : ''; }
  // From inside: whether anybody knows, and what a hand on the door means.
  inside(sim, p) {
    if (p.burst > 0) return 'NOW! Push past them'; if (p.grabBy >= 0) return p.jam ? 'Too soon: they hold it shut' : 'Wait until it gives...'; if (sim.actors.some((a) => a.hideId === p.hide && !a.down && !a.gone)) return SAW;
    return p.hideT < 170 ? 'Nobody saw you go in' : '';
  }
  // Beside a hiding place where they were found: why it is no use, and a red bar that runs out when it is safe again.
  known(r, p, X, Y) {
    this.shown = null; if (p.hidden || p.duct || r.blows?.closing || p.pose === 'caught' || p.pose === 'stunned') return null; const v = r.last || {}, now = v.tick || 0, beside = (h) => { const c = cos(h.angle), s = sin(h.angle), a = h.x - p.x, b = h.y - p.y; return hypot(max(0, abs(a * c + b * s) - h.w / 2), max(0, abs(b * c - a * s) - h.h / 2)) < 30; }, h = (v.hides || []).find((q) => q.blown > now && beside(q)); if (!h) return null;
    const word = 'They know this spot', wide = widthOf(word), w = wide + 21, y = round(h.y) - Y - 40, px = round(p.x) - X, py = round(p.y) - Y; return { x: round(h.x) - X - (w >> 1), y: abs(round(h.x) - X - px) < w / 2 + 11 && y > py - 68 && y < py + 3 ? py - 68 : y, w, h: 22, word, wide, cap: 12, hold: (h.blown - now) / (h.blownFor || 1), bar: 1, known: 1 };
  }
  prompt(g, { x: left, y: top, label, word, cap, wide, hold, bar, w: W, known }) {
    const y = top + 1, press = hold > 0.01 ? 1 : 0;
    if (known) { g.fillStyle = '#3c0a20'; g.globalAlpha = 0.9; g.fillRect(left, y, W, 14); g.globalAlpha = 1; g.fillStyle = HOT; g.fillRect(left, y, W, 1); this.stamp(g, icon('eye', HOT), left + 9, y + 12); g.fillStyle = '#fff1e4'; write(g, word, left + cap + 5, y + 4); word = ''; }
    if (word) { g.fillStyle = '#120e2a'; g.globalAlpha = 0.82; g.fillRect(left + cap + 1, y + 1, wide + 8, 12); g.globalAlpha = 1; g.fillStyle = '#f6f0e2'; write(g, word, left + cap + 5, y + 4);
    g.fillStyle = '#120e2a'; g.fillRect(left + 1, y - 1, cap - 2, 16); g.fillRect(left, y, cap, 14); g.fillStyle = '#8a84b0'; g.fillRect(left + 1, y + 2, cap - 2, 12 - 1); g.fillStyle = '#fbf7ee'; g.fillRect(left + 1, y + press * 2, cap - 2, 11); g.fillStyle = '#231c44'; if (label) write(g, label, left + round((cap - widthOf(label)) / 2), y + 2 + press * 2); else g.fillRect(left + (cap >> 1) - 2, y + 3 + press * 2, 5, 5); }
    if (bar) { g.fillStyle = '#120e2a'; g.fillRect(left, y + 16, W, 5); g.fillStyle = '#4a4870'; g.fillRect(left + 1, y + 17, W - 2, 3); const n = round((W - 2) * min(1, hold)); g.fillStyle = known ? HOT : MINT; g.fillRect(left + 1, y + 17, n, 3); g.fillStyle = known ? '#ffb0a8' : '#d8fff0'; g.fillRect(left + 1, y + 17, n, 1); if (n > 0 && n < W - 2) g.fillRect(left + n, y + 17, 1, 3); }
  }

  // The vault's nerves: a dial that climbs while it is forced, settles under quiet hands, and jolts red once it has called for help.
  nerves(r, sim, p, ask, X, Y) {
    const v = (sim.objectives || []).find((o) => o.kind === 'vault'); if (!v || v.taken || !(v.shake > 0.01 || v.called)) return null;
    if (v.called && this.rang?.v !== v.called) { this.rang = { v: v.called, t: r.time }; r.fx.ring(v.x, v.y, 8, 170, 0.8, '#ff3a50', { wide: 3 }); r.fx.flare(v.x, v.y, 120, 0.7, '#ff3a50', 1); }
    if (r.blows?.closing) return null; const at = ask?.word && p.prompt?.kind === 'vault' ? [ask.x + (ask.w >> 1), ask.y - 1] : [round(v.x) - X, round(v.y) - Y - 34], q = { x: at[0] - 16, y: at[1] - 17, w: 33, h: 17 }, me = this.me; if (me && over(q, me)) q.x = at[0] < me.x + me.w / 2 ? me.x - 33 : me.x + me.w;
    return { ...q, k: v.called ? 1 : min(1, v.shake), age: v.called ? r.time - this.rang.t : -1 };
  }
  dial(g, { x, y, k, age }, t) {
    const red = age >= 0, jolt = red && t && age < 0.7 ? round(sin(age * 60) * 3.4 * (1 - age / 0.7)) : 0, cx = x + 16 + jolt, cy = y + 16, disc = (R, c) => { g.fillStyle = c; for (let i = 0; i <= R; i++) { const n = floor(Math.sqrt((R + 0.4) ** 2 - i * i)); g.fillRect(cx - n, cy - i, n * 2 + 1, 1); } };
    disc(16, '#120e2a'); disc(15, red ? '#ff4058' : '#8a84b0'); disc(14, red && (!t || age % 0.5 < 0.28) ? '#5c1028' : '#231c44');
    for (let i = 0; i < 9; i++) { const a = PI + (PI * (i + 0.5)) / 9; g.fillStyle = red || i > 6 ? '#ff4058' : i > 3 ? '#ffc048' : MINT; g.globalAlpha = red || i / 9 < k ? 1 : 0.32; g.fillRect(round(cx + cos(a) * 11.5) - 1, round(cy + sin(a) * 11.5) - 1, 3, 2); } g.globalAlpha = 1;
    const a = PI + PI * max(0.04, min(0.96, k + (t ? sin(t * 47) * 0.025 * k : 0))); g.fillStyle = '#fbf7ee'; for (let i = 1; i < 11; i += 0.5) g.fillRect(round(cx + cos(a) * i), round(cy + sin(a) * i), i < 6 ? 2 : 1, 1); g.fillRect(cx - 2, cy - 2, 5, 3);
  }

  // ------------------------------------------- things past the edge of the picture
  edges(g, r, sim, opts, X, Y, box) {
    const p = sim.player, t = r.time, cx = (box.l + box.r) / 2, cy = (box.t + box.b) / 2, goal = sim.goal || {}, out = [];
    const put = (x, y, color, name, size) => { const sx = x - X, sy = y - Y; if (sx > box.l + 4 && sx < box.r - 4 && sy > box.t + 4 && sy < box.b + 26) return; const dx = sx - cx, dy = sy - cy, k = min((box.r - box.l - 26) / 2 / (abs(dx) || 1e-6), (box.b - box.t - 26) / 2 / (abs(dy) || 1e-6)), a = atan2(dy, dx); out.push({ x: cx + dx * k, y: cy + dy * k, turn: ((round((a * 8) / PI) % 16) + 16) % 16, color, name, size, d: hypot(x - p.x, y - p.y) }); };
    const left = (sim.objectives || []).filter((o) => !o.taken && o.kind === 'key'); if (opts.way) opts.way.over(g, this, opts.way, p, X, Y, { l: box.l, r: box.r, t: box.t + 20, b: box.b - 22 }, t, opts.reducedMotion, this.shown?.id === (opts.way.act || `${opts.way.kind}${opts.way.id}`)); else for (const o of left) put(o.x, o.y, '#ffd66b', 'key'); if (!opts.way && !left.length && !goal.vault) for (const o of sim.objectives || []) if (o.kind === 'vault' && !o.taken) put(o.x, o.y, MINT, 'gem'); if (!opts.way && goal.vault) { const ex = (sim.exits || []).filter((e) => e.open !== false).sort((a, b) => hypot(a.x - p.x, a.y - p.y) - hypot(b.x - p.x, b.y - p.y))[0]; if (ex) put(ex.x, ex.y, MINT, 'door'); }
    for (const a of sim.actors || []) if (!a.gone && !a.down && (a.sees || a.mood === 'hunting') && hypot(a.x - p.x, a.y - p.y) < 700) put(a.x, a.y, a.mood === 'hunting' ? HOT : WARY, null);
    for (const q of out) { const hot = !q.name, k = opts.reducedMotion ? 0 : round(sin(t * (hot ? 11 : 3)) * (hot ? 1.4 : 0.9)), c = Math.cos((q.turn * PI) / 8), s = sin((q.turn * PI) / 8); g.globalAlpha = hot ? 1 : 0.86; if (q.name) this.stamp(g, icon(q.name, q.color), q.x - c * 7, q.y - s * 7 + 5); const v = arrow(q.turn, q.color); g.drawImage(this.pic(v), round(q.x + c * (5 + k)) - 8, round(q.y + s * (5 + k)) - 8); g.globalAlpha = 1; }
  }
}
