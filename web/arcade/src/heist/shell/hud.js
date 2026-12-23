// The heads-up display: small, in the corners, and quiet until something needs
// saying. What happens in the world is shown in the world, not here.
import { INK, clockText, ease, sentence, sentenceWidth } from './ui.js';
import { textWidth } from './font.js';

const ALARM = ['', 'They are looking around', 'They know someone is here', 'Full alarm'];
const CLOSE = { behind: 'Right behind their back.', locker: 'They walked right past you.', dodge: 'Slipped it.', burst: 'Out from under them.', slip: 'Straight through it. You get your breath back.' };
const ALARM_INK = [INK.dim, INK.gold, INK.coral, INK.violet];

// Short news lines, one at a time, newest wins ties.
export class News {
  constructor() { this.now = null; this.next = []; this.spoken = ''; }
  clear() { this.now = null; this.next.length = 0; }
  say(text, color = INK.white, weight = 1) {
    if (this.now?.text === text || this.next.some((n) => n.text === text)) return;
    const n = { text, color, weight, t: 0 };
    if (!this.now || weight > this.now.weight) { this.now = n; this.spoken = text; } else if (this.next.length < 2) this.next.push(n);
  }
  update(dt) { if (this.now && (this.now.t += dt) > (this.next.length ? 1.5 : 2.6)) { this.now = this.next.shift() || null; if (this.now) this.spoken = this.now.text; } }
  read(events, h) {
    if (h.called && !this.called) this.say('The vault is calling for help! Hurry.', INK.coral, 4); this.called = h.called;
    if (this.now?.close && this.now.t < 0.4 && events.some((e) => e.type === 'hit')) this.now = null; // not so close after all
    for (const e of events) {
      if (e.type === 'key') { const left = h.keysNeeded - h.keys; this.say(left > 0 ? `Key taken. ${left} to go.` : 'That was the last key. The vault will open.', INK.gold, 2); }
      else if (e.type === 'vault_open') this.say('You have it. Now get out.', INK.mint, 4);
      else if (e.type === 'loot') this.say('Nice find.', '#ff8fd2');
      else if (e.type === 'alarm_up') this.say(ALARM[h.alarm] || 'Something is up', ALARM_INK[h.alarm], 3);
      else if (e.type === 'alarm_down' && h.alarm === 0) this.say('They calmed down.', INK.soft);
      else if (e.type === 'lockdown') this.say('Doors are locking down', INK.violet, 4);
      else if (e.type === 'backup') this.say('Backup is here', INK.coral, 4);
      else if (e.type === 'door_locked') this.say(h.keys < h.keysNeeded ? 'The vault wants every key.' : 'Sealed by the alarm. Force it or go round.', INK.gold);
      else if (e.type === 'spot') this.say('Seen! Break away and hide.', INK.coral, 3);
      else if (e.type === 'hit' && e.text === 'dart') this.say('Stunned! Your legs are slow for a moment.', INK.sky, 3);
      else if (e.type === 'near_miss') { const text = CLOSE[e.text] || 'That was close.'; this.say(text, INK.sky); if (this.now?.text === text) this.now.close = true; }
    }
  }
  draw(ui, y) {
    const n = this.now; if (!n) return;
    const a = Math.min(1, n.t * 7, Math.max(0, (this.next.length ? 1.5 : 2.6) - n.t) * 5), w = Math.min(ui.w - 12, textWidth(n.text) + 22), x = Math.round((ui.w - w) / 2), dy = ui.still ? 0 : Math.round((1 - ease(n.t * 5)) * -8);
    ui.fade(a, () => { ui.box(x, y + dy, w, 17, INK.night, { edge: n.color, alpha: 0.9 }); ui.rect(x + 5, y + dy + 6, 3, 5, n.color); ui.text(n.text, x + 13, y + dy + 5); });
  }
}

// First-time teaching: one line, when it is useful, gone once done.
const LESSONS = [
  { id: 'move', when: () => true, done: (c) => c.dist > 90, say: [{ key: 'move' }, ' to move'] },
  { id: 'use', when: (c) => c.h.prompt && ['key', 'loot'].includes(c.h.prompt.kind), done: (c) => c.h.hold > 0.3, say: ['Hold ', { key: 'interact' }, ' to take things'] },
  { id: 'sneak', when: (c) => c.near < 230, done: (c) => c.sneaked > 0.8, say: ['Hold ', { key: 'sneak' }, ' to sneak past. Steps carry.'] },
  { id: 'hide', when: (c) => c.hide && c.near < 320, done: (c) => c.h.hidden, say: ['Green outline means you can hide there'] },
  { id: 'sleep', when: (c) => c.h.prompt?.kind === 'takedown', done: (c) => c.patched, say: ['Unseen and right behind them: ', { key: 'interact' }, ' puts them to sleep'] },
  { id: 'dark', when: (c) => c.h.dark && c.near < 300, done: () => false, say: ['It is dark here. They see you much later.'] },
  { id: 'crowd', when: (c) => c.h.crowd, done: () => false, say: ['Walk calmly among the staff and you blend in'] },
  { id: 'throw', when: (c) => c.near < 260 && c.h.tools.some((t) => t.count > 0), done: (c) => c.threw, say: [{ key: 'tool' }, ' throws a coin. People go and look.'] },
  { id: 'dash', when: (c) => c.swing, done: (c) => c.dashed, say: [{ key: 'dash' }, ' just before it lands and you slip right through'] },
  { id: 'map', when: (c) => c.dist > 700, done: (c) => c.mapped, say: [{ key: 'map' }, ' for the floor plan'] },
];
export class Coach {
  constructor(store) { this.store = store; this.reset(); }
  reset() { this.now = null; this.t = 0; this.rest = 0.6; this.c = { patched: false, sneaked: 0, threw: false, dashed: false, mapped: false }; }
  update(dt, run, h, input) {
    const { sim } = run, p = sim.player, c = this.c;
    c.h = h; c.dist = run.stats.dist; if (input.sneak && (input.moveX || input.moveY)) c.sneaked += dt; if (input.tool) c.threw = true; if (input.dash) c.dashed = true;
    c.near = Infinity; c.swing = sim.actors.some((a) => a.attack && a.attackIn > 0 && Math.hypot(a.x - p.x, a.y - p.y) < a.attackReach); for (const a of sim.actors) if (!a.gone && !a.down) c.near = Math.min(c.near, Math.hypot(a.x - p.x, a.y - p.y)); if (sim.stats.takedowns) c.patched = true;
    c.hide = run.level.props.some((q) => q.hide && Math.hypot(q.x - p.x, q.y - p.y) < 110);
    if (c.swing && this.now?.id !== 'dash' && !this.store.seen('dash')) { this.now = LESSONS.find((l) => l.id === 'dash'); this.t = 0; } // this one cannot wait
    if (this.now) {
      this.t += dt;
      if (this.now.done(c) || this.t > 9) { this.store.remember(this.now.id); this.now = null; this.rest = 1.4; }
      return;
    }
    if ((this.rest -= dt) > 0) return;
    for (const l of LESSONS) if (!this.store.seen(l.id)) { if (l.done(c)) this.store.remember(l.id); else if (l.when(c)) { this.now = l; this.t = 0; return; } }
  }
  draw(ui, y) {
    if (!this.now) return;
    const w = sentenceWidth(ui, this.now.say) + 18, x = Math.round((ui.w - w) / 2);
    ui.fade(Math.min(1, this.t * 5), () => { ui.box(x, y, w, 19, INK.night, { edge: INK.edge, alpha: 0.88 }); sentence(ui, this.now.say, x + 9, y + 6); });
  }
}

const goalText = (h) => (h.prize ? 'Get out' : h.keys < h.keysNeeded ? (h.keysNeeded === 1 ? 'Find the key' : `Find the keys  ${h.keys}/${h.keysNeeded}`) : 'Open the vault');
const chip = (ui, x, y, w, h = 15) => ui.box(x, y, w, h, INK.night, { alpha: 0.72 });

export function drawHud(ui, h, o) {
  const pad = 7, touch = ui.device === 'touch';
  // Goal, top left. It hops when it changes.
  const goal = goalText(h), gw = textWidth(goal) + 23, hop = o.goalT < 0.5 && !ui.still ? Math.round(Math.sin(o.goalT * 6.3) * -3) : 0;
  chip(ui, pad, pad + hop, gw); ui.icon(h.prize ? 'door' : h.keys < h.keysNeeded ? 'key' : 'vault', pad + 4, pad + 3 + hop); ui.text(goal, pad + 17, pad + 4 + hop, { color: o.goalT < 1.2 ? INK.gold : INK.white });
  if (h.loot) { chip(ui, pad, pad + 18, 33); ui.icon('loot', pad + 4, pad + 21); ui.text(`${h.loot}/${h.lootAll}`, pad + 16, pad + 22, { color: INK.soft }); }
  // Time and alarm, top right.
  const low = h.left < 20, time = clockText(h.left), tx = ui.w - pad - (touch ? 46 : 0), tw = 42, beat = low && !ui.still && Math.floor(ui.t * 4) % 2;
  chip(ui, tx - tw, pad, tw); ui.icon('clock', tx - tw + 4, pad + 3); ui.text(time, tx - 5, pad + 4, { align: 1, color: low ? (beat ? INK.white : INK.coral) : INK.white });
  if (h.alarm > 0) { chip(ui, tx - tw, pad + 18, tw, 10); for (let i = 0; i < 3; i++) ui.rect(tx - tw + 4 + i * 12, pad + 21, 10, 4, i < h.alarm ? (h.alarm === 3 && !ui.still && Math.floor(ui.t * 5) % 2 ? INK.white : ALARM_INK[h.alarm]) : '#2a254f'); }
  // Health and breath, bottom left (under the goal on touch).
  const hx = pad, hy = touch ? pad + (h.loot ? 37 : 19) : ui.h - pad - 23, bw = Math.max(46, h.maxHealth * 11 + 6);
  chip(ui, hx, hy, bw, 23);
  for (let i = 0; i < h.maxHealth; i++) { const shake = o.hurt > 0 && !o.zapped && !ui.still ? Math.round(Math.sin(ui.t * 60 + i) * 1.5) : 0; ui.icon(i < h.health ? 'heart' : 'empty', hx + 4 + i * 11, hy + 3 + shake); }
  if (h.mend > 0.02) ui.rect(hx + 5 + h.health * 11, hy + 12, Math.ceil(8 * h.mend), 1, INK.mint); // the next heart, on its way back
  ui.rect(hx + 4, hy + 15, bw - 8, 4, '#2a254f'); ui.rect(hx + 4, hy + 15, (bw - 8) * h.energy, 4, h.energy < 0.15 ? INK.coral : h.slow ? INK.violet : INK.sky); ui.rect(hx + 4, hy + 15, (bw - 8) * h.energy, 1, '#ffffff', 0.5);
  // Tools, bottom right.
  if (!touch) {
    let x = ui.w - pad;
    for (let i = h.tools.length - 1; i >= 0; i--) {
      const t = h.tools[i], on = i === o.tool; x -= 25;
      ui.box(x, ui.h - pad - 23, 23, 23, on ? INK.raised : INK.night, { edge: on ? INK.mint : '', alpha: 0.85 });
      ui.fade(t.count ? 1 : 0.35, () => { ui.icon(t.icon, x + 4, ui.h - pad - 19); ui.text(String(t.count), x + 20, ui.h - pad - 10, { align: 1, color: t.count ? INK.white : INK.dim }); });
    }
  }
  // Sleep patches: used by hand, so counted apart.
  if (h.patches) { const y = touch ? hy + 26 : ui.h - pad - 15, x = touch ? pad : hx + bw + 4; chip(ui, x, y, 26); ui.icon('patch', x + 3, y + 3); ui.text(String(h.patches), x + 21, y + 4, { align: 1, color: INK.soft }); }
  // What the hands can do is written on the thing itself; only the shove is said here.
  if (h.tip && !o.watch && !h.prompt?.loud) { const w = sentenceWidth(ui, h.tip) + 14, y = ui.h - (touch ? 60 : 34); ui.box((ui.w - w) / 2, y, w, 17, INK.night, { alpha: 0.72 }); sentence(ui, h.tip, ui.w / 2, y + 5, { align: 0.5, color: INK.soft }); }
  // How close the vault is to calling for help. It climbs with fast work and settles with quiet work.
  if (h.nerves >= 0 && !h.prompt?.loud) {
    const w = 104, x = Math.round((ui.w - w) / 2), y = ui.h - (touch ? 80 : 54), hot = h.called || h.nerves > 0.7, jolt = hot && !ui.still ? Math.round(Math.sin(ui.t * 50)) : 0;
    ui.box(x + jolt, y, w, 17, INK.night, { edge: h.called ? INK.coral : '', alpha: 0.8 }); ui.icon('vault', x + 4 + jolt, y + 4);
    ui.rect(x + 18, y + 7, w - 24, 4, '#2a254f'); ui.rect(x + 18, y + 7, (w - 24) * (h.called ? 1 : h.nerves), 4, hot ? INK.coral : h.nerves > 0.4 ? INK.gold : INK.mint);
  }
  if (h.prompt?.loud && !o.watch) {
    const say = h.prompt.say, w = sentenceWidth(ui, say) + 18, x = Math.round((ui.w - w) / 2), y = ui.h - (touch ? 60 : 34);
    ui.box(x, y, w, 21, INK.night, { edge: INK.coral, alpha: 0.88 }); sentence(ui, say, x + 9, y + 5);
  }
  // The edges warm up as someone makes you out. In a chase one thin line is enough: the floor has to stay readable.
  if (h.seen > 0.15) { const a = Math.min(0.55, h.seen * 0.5), sure = h.watched && h.seen > 0.95, c = sure ? INK.coral : INK.gold; for (let i = 0; i < (sure ? 1 : 4); i++) { const k = a * (1 - i / 4) * 0.6; ui.rect(i * 2, 0, 2, ui.h, c, k); ui.rect(ui.w - 2 - i * 2, 0, 2, ui.h, c, k); ui.rect(0, i * 2, ui.w, 2, c, k); ui.rect(0, ui.h - 2 - i * 2, ui.w, 2, c, k); } }
  if (o.hurt > 0) ui.rect(0, 0, ui.w, ui.h, o.zapped ? INK.sky : INK.coral, o.hurt * 0.3);
}

// Pause and floor plan, for fingers.
export function corner(ui) {
  [['pause', 'Pause', 26, 32], ['map', 'Floor plan', 49, 22]].forEach(([action, label, dx, w], i) => {
    ui.box(ui.w - dx, 5, 20, 19, INK.night, { edge: INK.edge, alpha: 0.8 }); ui.icon(i ? 'plan' : 'pause', ui.w - dx + 6, 10);
    ui.add({ id: `t-${action}`, kind: 'touch', action, label, x: ui.w - dx - (i ? 3 : 6), y: 0, w, h: 30 });
  });
}

// Thumb controls. Each registers as a touch item; dom.js sends touches to them.
export function drawTouch(ui, h, o, input) {
  const { touch } = input, R = 21;
  const round = (id, action, cx, cy, r, glyph, label, lit) => {
    const down = [...touch.down.values()].includes(action);
    ui.add({ id, kind: 'touch', action, label, x: cx - r, y: cy - r, w: r * 2, h: r * 2 });
    for (let j = -r; j <= r; j++) { const w = Math.round(Math.sqrt(r * r - j * j)); ui.rect(cx - w, cy + j, w * 2, 1, down ? '#4a4390' : INK.night, 0.62); if (j % 2 === 0 || Math.abs(j) > r - 2) { ui.rect(cx - w, cy + j, 2, 1, lit ? INK.mint : '#8d86d6', 0.9); ui.rect(cx + w - 2, cy + j, 2, 1, lit ? INK.mint : '#8d86d6', 0.9); } }
    ui.icon(glyph, cx - 4, cy - 8); ui.text(label, cx, cy + 4, { align: 0.5, color: lit ? INK.mint : INK.soft });
  };
  const bx = ui.w - 30, by = ui.h - 32;
  round('t-dash', 'dash', bx, by, R + 2, 'bolt', 'Dash', false);
  round('t-use', 'interact', bx - 48, by + 6, R - 2, 'hand', 'Use', Boolean(h.prompt));
  round('t-sneak', 'sneak', bx + 4, by - 48, R - 3, 'eye', 'Sneak', input.sneaking);
  const t = h.tools[o.tool]; if (t) { round('t-tool', 'tool', bx - 42, by - 38, R - 3, t.icon, `x${t.count}`, false); if (h.tools.length > 1) round('t-next', 'nextTool', bx - 82, by - 20, 12, h.tools[(o.tool + 1) % h.tools.length].icon, '', false); }
  corner(ui);
  // The stick shows where the thumb came down, or where it could.
  const k = o.px, live = touch.id !== null, cx = live ? touch.ox * k : 42, cy = live ? touch.oy * k : ui.h - 44, a = live ? 0.7 : 0.35, r = 24;
  for (let i = 0; i < 28; i++) { const q = (i / 28) * Math.PI * 2; ui.rect(cx + Math.cos(q) * r - 1, cy + Math.sin(q) * r - 1, 2, 2, INK.soft, a); }
  const nx = cx + touch.move.x * touch.move.m * r * 0.8, ny = cy + touch.move.y * touch.move.m * r * 0.8;
  for (let j = -9; j <= 9; j++) { const w = Math.round(Math.sqrt(81 - j * j)); ui.rect(nx - w, ny + j, w * 2, 1, INK.soft, a * 0.8); }
}
