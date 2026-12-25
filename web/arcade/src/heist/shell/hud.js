// The heads-up display: small, in the corners, and quiet until something needs
// saying. What happens in the world is shown in the world, not here.
import { INK, NAMES, clockText, ease, sentence, sentenceWidth } from './ui.js';
import { textWidth } from './font.js';

const ALARM = ['', 'They are looking around', 'They know someone is here', 'Full alarm'];
const CLOSE = { behind: 'Right behind their back.', locker: 'They walked right past you.', dodge: 'Slipped it.', burst: 'Out from under them.', slip: 'Straight through it. You get your breath back.', parry: 'Met it! They are wide open.', trip: 'Straight into the glue.' };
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
  // `guide` knows where to go next: news of a goal says where it is.
  read(events, h, guide = null) {
    const next = guide?.next, where = next?.room ? `: ${next.room}.` : '.';
    if (h.called && !this.called) this.say('The vault is calling for help! Hurry.', INK.coral, 4); this.called = h.called;
    if (this.now?.close && this.now.t < 0.4 && events.some((e) => e.type === 'hit')) this.now = null; // not so close after all
    for (const e of events) {
      if (e.type === 'key') { const left = h.keysNeeded - h.keys; this.say(left > 0 ? `Key taken, ${left} to go. Next${where}` : `Last key! Now the vault${where}`, INK.gold, 3); }
      else if (e.type === 'vault_open') this.say(`You have it! Way out${where}`, INK.mint, 4);
      else if (e.type === 'loot') this.say(e.text || 'Nice find.', '#ff8fd2');
      else if (e.type === 'alarm_up') this.say(ALARM[h.alarm] || 'Something is up', ALARM_INK[h.alarm], 3);
      else if (e.type === 'alarm_down' && h.alarm === 0) this.say('They calmed down.', INK.soft);
      else if (e.type === 'lockdown') this.say('Doors are locking down', INK.violet, 4);
      else if (e.type === 'backup') this.say('Backup is here', INK.coral, 4);
      else if (e.type === 'door_locked' && !e.text) this.say(h.keys < h.keysNeeded ? 'The vault wants every key.' : 'Sealed by the alarm. Force it or go round.', INK.gold);
      else if (e.type === 'spot') this.say('Seen! Break away and hide.', INK.coral, 3);
      else if (e.type === 'hit' && e.text === 'dart') this.say('Stunned! Your legs are slow for a moment.', INK.sky, 3);
      else if ((e.type === 'arm' && e.id < 0) || e.type === 'snap' || e.type === 'fetch') this.say(`${e.text}.`, e.type === 'arm' ? INK.mint : INK.soft);
      else if (e.type === 'near_miss') { const text = CLOSE[e.text] || 'That was close.'; this.say(text, INK.sky); if (this.now?.text === text) this.now.close = true; }
    }
    if (guide) for (const text of guide.news.splice(0)) this.say(text, INK.gold, 2);
  }
  // It steps down a line rather than lie over the goal in the corner, which ends at `left`.
  draw(ui, y, left = 0) {
    const n = this.now; if (!n) return;
    const a = Math.min(1, n.t * 7, Math.max(0, (this.next.length ? 1.5 : 2.6) - n.t) * 5), w = Math.min(ui.w - 12, textWidth(n.text) + 22), x = Math.round((ui.w - w) / 2), dy = ui.still ? 0 : Math.round((1 - ease(n.t * 5)) * -8); if (x < left + 4 && y < 24) y = 25;
    ui.fade(a, () => { ui.box(x, y + dy, w, 17, INK.night, { edge: n.color, alpha: 0.9 }); ui.rect(x + 5, y + dy + 6, 3, 5, n.color); ui.text(n.text, x + 13, y + dy + 5); });
  }
}

const goalText = (h, n) => (n?.kind === 'tuck' ? `Hide them: ${n.name.toLowerCase()}` : h.prize ? 'Get out' : h.keys < h.keysNeeded ? 'Take the key' : 'Open the vault');
const chip = (ui, x, y, w, h = 15) => ui.box(x, y, w, h, INK.night, { alpha: 0.72 });

const pips = (ui, x, y, w, g) => { if (!g.max) return; const n = Math.floor((w + 1) / g.max) - 1; for (let i = 0; i < g.max; i++) ui.rect(x + i * (n + 1), y, n, 3, i < g.ammo ? INK.gold : INK.night); };

// A round button for the keyboard and the pad, all one piece: the picture on top and the key that works it in the bottom.
// A bright key does something now; a dull one only picks the tool.
const disc = (ui, cx, cy, r, color, from = -r) => { for (let j = from; j <= r; j++) { const w = Math.round(Math.sqrt((r + 0.4) ** 2 - j * j) - 0.5); ui.rect(cx - w, cy + j, w * 2 + 1, 1, color); } };
function button(ui, cx, cy, glyph, key, edge, count, pick) {
  const none = count === 0, y = cy - (key ? 9 : 5), x = cx - (count === undefined ? 4 : 7);
  disc(ui, cx, cy, 12, edge || INK.edge); disc(ui, cx, cy, 11, edge ? INK.raised : INK.night);
  ui.fade(none ? 0.35 : 1, () => { ui.icon(glyph, x, y); if (count !== undefined) ui.text(String(count), cx + 4, y + 2, { color: INK.white, shadow: '#05040e' }); });
  if (key) { disc(ui, cx, cy, 11, none ? '#6e67a6' : pick ? '#a9a6d6' : '#fbf7ee', 3); ui.text(key, cx + 0.5, cy + 4, { align: 0.5, color: '#231c44' }); }
}

export function drawHud(ui, h, o) {
  const pad = 7, touch = ui.device === 'touch';
  // Goal, top left. It hops when it changes.
  // The thing to do now and where; under it the whole night in small pictures: each key, the vault, the way out.
  const next = o.next, room = ui.w - pad * 2 - 42 - (touch ? 46 : 0) - 34, tuck = next?.kind === 'tuck', place = next && !tuck && (next.here ? 'right here' : next.room), hop = o.goalT < 0.5 && !ui.still ? Math.round(Math.sin(o.goalT * 6.3) * -3) : 0;
  const job = goalText(h, next), goal = [place && `${job}: ${place}`, place, job].find((s) => s && textWidth(s) <= room) || job, far = next && (tuck || !next.here) ? `${next.m} m` : '', fw = far && textWidth(goal) + textWidth(far) + 8 <= room + 8 ? textWidth(far) + 8 : 0, gw = textWidth(goal) + fw + 23;
  o.goalEnd = pad + gw; chip(ui, pad, pad + hop, gw); ui.icon(tuck ? 'fist' : h.prize ? 'door' : h.keys < h.keysNeeded ? 'key' : 'vault', pad + 4, pad + 3 + hop); ui.text(goal, pad + 17, pad + 4 + hop, { color: tuck ? '#ff9ee8' : o.goalT < 1.2 ? INK.gold : INK.white }); if (fw) ui.text(far, pad + gw - 5, pad + 4 + hop, { align: 1, color: INK.dim });
  const steps = [...Array.from({ length: h.keysNeeded }, (_, i) => ['key', i < h.keys, i === h.keys]), ['vault', h.prize, h.keys >= h.keysNeeded && !h.prize], ['door', false, h.prize]], sw = steps.length * 13 + 5; chip(ui, pad, pad + 18, sw);
  steps.forEach(([name, done, now], i) => { const x = pad + 4 + i * 13; ui.fade(done || now ? 1 : 0.35, () => ui.icon(name, x, pad + 21)); if (done) { ui.rect(x + 5, pad + 28, 2, 2, INK.mint); ui.rect(x + 7, pad + 26, 2, 2, INK.mint); ui.rect(x + 3, pad + 26, 2, 2, INK.mint); } if (now) ui.rect(x, pad + 31, 9, 1, INK.gold); });
  if (h.loot) { chip(ui, pad + sw + 3, pad + 18, 33); ui.icon('loot', pad + sw + 7, pad + 21); ui.text(`${h.loot}/${h.lootAll}`, pad + sw + 19, pad + 22, { color: INK.soft }); }
  // Time and alarm, top right.
  const low = h.left < 20, time = clockText(h.left), tx = ui.w - pad - (touch ? 46 : 0), tw = 42, beat = low && !ui.still && Math.floor(ui.t * 4) % 2;
  chip(ui, tx - tw, pad, tw); ui.icon('clock', tx - tw + 4, pad + 3); ui.text(time, tx - 5, pad + 4, { align: 1, color: low ? (beat ? INK.white : INK.coral) : INK.white });
  if (h.alarm > 0) { chip(ui, tx - tw, pad + 18, tw, 10); for (let i = 0; i < 3; i++) ui.rect(tx - tw + 4 + i * 12, pad + 21, 10, 4, i < h.alarm ? (h.alarm === 3 && !ui.still && Math.floor(ui.t * 5) % 2 ? INK.white : ALARM_INK[h.alarm]) : '#2a254f'); }
  // Health and breath, bottom left (under the goal on touch).
  const hx = pad, hy = touch ? pad + 37 : ui.h - pad - 23, bw = Math.max(46, h.maxHealth * 11 + 6);
  chip(ui, hx, hy, bw, 23);
  for (let i = 0; i < h.maxHealth; i++) { const shake = o.hurt > 0 && !o.zapped && !ui.still ? Math.round(Math.sin(ui.t * 60 + i) * 1.5) : 0; ui.icon(i < h.health ? 'heart' : 'empty', hx + 4 + i * 11, hy + 3 + shake); }
  if (h.mend > 0.02) ui.rect(hx + 5 + h.health * 11, hy + 12, Math.ceil(8 * h.mend), 1, INK.mint); // the next heart, on its way back
  ui.rect(hx + 4, hy + 15, bw - 8, 4, '#2a254f'); ui.rect(hx + 4, hy + 15, (bw - 8) * h.energy, 4, h.energy < 0.15 ? INK.coral : h.slow ? INK.violet : INK.sky); ui.rect(hx + 4, hy + 15, (bw - 8) * h.energy, 1, '#ffffff', 0.5);
  // What you carry, bottom right, and sleep patches apart, since hands use them. An agent needs no keys.
  const key = (name) => (o.watch ? '' : NAMES[ui.device][name]), n = h.tools.length, g = h.hands, by = ui.h - pad - 12, right = ui.w - pad - 13;
  if (!touch) {
    let next = o.tool; for (let i = 0; i < n; i++) { next = (next + 1) % n; if (h.tools[next].count) break; }
    h.tools.forEach((t, i) => { const on = i === o.tool, pick = ui.device === 'keys' && !o.watch ? String(i + 1) : i === next ? key('nextTool') : ''; button(ui, right - (n - 1 - i) * 26, by, t.icon, on ? key('tool') : pick, on ? INK.mint : '', t.count, !on); });
    button(ui, right - n * 26 - 4, by, g.icon, key('strike'), g.max ? INK.gold : ''); pips(ui, right - n * 26 - 11, by + (o.watch ? 6 : -1), 15, g);
  }
  if (h.patches && !touch) button(ui, hx + bw + 17, by, 'patch', key('interact'), '', h.patches);
  else if (h.patches) { const y = hy + 26; chip(ui, pad, y, 26); ui.icon('patch', pad + 3, y + 3); ui.text(String(h.patches), pad + 21, y + 4, { align: 1, color: INK.soft }); }
  // What the hands can do is written on the thing itself; only the shove is said here.
  if (h.tip && !o.watch && !h.prompt?.loud) { const w = sentenceWidth(ui, h.tip) + 14, y = ui.h - (touch ? 60 : 56); ui.box((ui.w - w) / 2, y, w, 17, INK.night, { alpha: 0.72 }); sentence(ui, h.tip, ui.w / 2, y + 5, { align: 0.5, color: INK.soft }); }
  if (h.prompt?.loud && !o.watch) {
    const say = h.prompt.say, w = sentenceWidth(ui, say) + 18, x = Math.round((ui.w - w) / 2), y = ui.h - (touch ? 60 : o.coaching ? 81 : 58);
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
  round('t-hit', 'strike', bx - 43, by - 40, R - 1, h.hands.icon, h.hands.max ? `x${h.hands.ammo}` : 'Shove', h.hands.max > 0);
  const t = h.tools[o.tool]; if (t) { round('t-tool', 'tool', bx - 34, by - 82, R - 3, t.icon, `x${t.count}`, false); let n = o.tool; for (let i = 0; i < h.tools.length; i++) { n = (n + 1) % h.tools.length; if (h.tools[n].count) break; } if (n !== o.tool) round('t-next', 'nextTool', bx - 74, by - 76, 13, h.tools[n].icon, '', false); }
  corner(ui);
  // The stick shows where the thumb came down, or where it could.
  const k = o.px, live = touch.id !== null, cx = live ? touch.ox * k : 42, cy = live ? touch.oy * k : ui.h - 44, a = live ? 0.7 : 0.35, r = 24;
  for (let i = 0; i < 28; i++) { const q = (i / 28) * Math.PI * 2; ui.rect(cx + Math.cos(q) * r - 1, cy + Math.sin(q) * r - 1, 2, 2, INK.soft, a); }
  const nx = cx + touch.move.x * touch.move.m * r * 0.8, ny = cy + touch.move.y * touch.move.m * r * 0.8;
  for (let j = -9; j <= 9; j++) { const w = Math.round(Math.sqrt(81 - j * j)); ui.rect(nx - w, ny + j, w * 2, 1, INK.soft, a * 0.8); }
}
