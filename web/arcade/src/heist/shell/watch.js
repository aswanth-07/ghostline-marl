// Who plays tonight, and all there is to see over a player's shoulder: what it is
// doing, what the guards say and make up their minds to do, where they are off to,
// and how much of the building the runner has seen. It is for the people watching.
// Nothing here writes to the night, and no player is told any of it.
// It arrives with the second file of the page (mind.js), so it takes the colours
// and the lettering from the toolkit it draws with (ui.js) and not a copy of them.
import { EARLY } from './nets/early.js';

const { floor, hypot, max, min, round } = Math;

// ----------------------------------------------------------- who plays tonight
const RUNNERS = [
  ['me', 'You', 'You play it yourself. The marks on the floor are for you alone.'],
  ['scout', 'Scout', 'Finds its own way. Nobody tells it where anything is: it has to look, and remember.', 'It gets away most nights at 1 and 2, half at 3.'],
  ['trained', 'Prodigy', 'Learned by playing millions of moves. It never throws, fights or takes a weapon. It is told which way the goals are.'],
  ['skilled', 'Expert', 'Written by hand. Reads the room, hides, and saves its breath for the blow.'],
  ['careful', 'Careful', 'Written by hand. Waits, sneaks and steps around people.'],
  ['rusher', 'Bold', 'Written by hand. Runs for it and trusts its luck.'],
];
const GUARDS = [
  ['usual', 'The usual', 'They live their night by rules written by hand.'],
  ['learned', 'Learning', 'Each decides alone, by what it saw and heard. No record kept.', 'They block more than they chase. Best from 3 up.'],
];
const LEARNING = 'Still learning. ';

const chosen = (app) => [app.me ? 'me' : app.agentId, app.guards ? 'learned' : 'usual'];
// A choice of one from a few: the one taken is lit, and one that still learns has a gold corner.
function pick(ui, id, [, label, , early], x, y, w, on) {
  const { INK } = ui, soon = EARLY && early; ui.button(id, label, x, y, w, { h: 20, say: `${label}${soon ? ', still learning' : ''}${on ? ', chosen' : ''}` });
  if (on) { ui.rect(x + 1, y + 1, w - 2, 18, INK.mint, 0.22); for (const [u, v, q, h] of [[x + 1, y, w - 2, 1], [x + 1, y + 19, w - 2, 1], [x, y + 1, 1, 18], [x + w - 1, y + 1, 1, 18]]) ui.rect(u, v, q, h, INK.mint); }
  if (soon) for (let i = 0; i < 5; i++) ui.rect(x + w - 7 + i, y + 2 + i, 5 - i, 1, INK.gold);
}
// As tall as its longest words need, so it does not jump about as you pick; they are measured above the screen, where nobody sees them.
const about = (ui, [, , words, early], x, y, w) => { let h = ui.para(words, x, y, w, { color: ui.INK.soft }); if (EARLY && early) h += ui.para(LEARNING + early, x, y + h, w, { color: ui.INK.gold }); return h; };
export function lineup(ui, app, sheet) {
  const { INK } = ui, [who, team] = chosen(app), room = min(ui.w - 12, 316) - 28, longest = (list) => max(...list.map((l) => about(ui, l, 0, -999, room)));
  const said = longest(RUNNERS), b = sheet(ui, 'Who plays?', 316, 184 + said + longest(GUARDS), app), { x, w } = b, third = floor((w - 8) / 3), half = floor((w - 4) / 2); let { y } = b;
  ui.text('The runner', x, y, { color: INK.dim }); y += 11;
  RUNNERS.forEach((r, i) => pick(ui, `runner-${r[0]}`, r, x + (i % 3) * (third + 4), y + floor(i / 3) * 23, i % 3 === 2 ? w - 2 * third - 8 : third, r[0] === who)); y += 49; about(ui, RUNNERS.find((r) => r[0] === who), x, y, w); y += said + 5;
  ui.text('The guards', x, y, { color: INK.dim }); y += 11;
  GUARDS.forEach((r, i) => pick(ui, `guards-${r[0]}`, r, x + i * (half + 4), y, i ? w - half - 4 : half, r[0] === team)); about(ui, GUARDS.find((r) => r[0] === team), x, y + 26, w);
  ui.button('back', 'Back', x, b.bottom - 22, 62, { h: 22 }); ui.button('go', app.me ? 'Play' : 'Watch', x + 67, b.bottom - 22, w - 67, { kind: 'main', h: 22, glyph: app.me ? 'play' : 'eye', hint: ui.tall ? '' : 'Enter' });
}
// Its buttons, and nobody else's.
export function pressed(app, id) {
  const [what, name] = id.split('-');
  if (what === 'runner') { app.me = name === 'me'; if (!app.me) app.agentId = name; } else if (what === 'guards') app.guards = name === 'learned';
  else if (what === 'go') { app.learned = app.guards; app.start(!app.me); if (app.learned) app.news.say(EARLY ? 'These guards are still learning.' : 'These guards learned by playing.', app.ui.INK.gold, 5); }
}

// ----------------------------------------------------- what the guards are up to
const BUSY = { respond: 1, hold: 1, search: 1, command: 1, pursue: 1, haul: 1, challenge: 1, strike: 1, call: 1, arm: 1 }, STAFF = /^(worker|cleaner)$/, KEEP = 7, LINES = 4;
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');
const cut = (ui, s, room) => { while (s && ui.wide(s) > room) s = s.replace(/,?\s*\S+$/, ''); return s; };
const inkOf = ({ INK }, a) => (a.mood === 'hunting' ? INK.coral : BUSY[a.mode] ? INK.gold : INK.soft);

// The last few things they said, and what those who decide for themselves made up their minds to do.
class Feed {
  constructor() { this.lines = []; this.was = new Map(); this.at = 0; this.blows = NaN; this.fought = -9; }
  put(a, text, loud, t) {
    if (!text) return; const old = this.lines.find((l) => l.id === a.id && l.text === text); if (old) { if (t - old.t > KEEP - 2) this.lines.splice(this.lines.indexOf(old), 1); else return; }
    this.lines.push({ id: a.id, name: a.name, text, loud, t }); if (this.lines.length > LINES) this.lines.shift();
  }
  read({ sim, team }, t) {
    this.now = t; const blows = sim.stats.parries + sim.stats.blocks + sim.stats.floored; if (blows > this.blows) this.fought = t; this.blows = blows;
    for (const a of sim.actors) { const say = a.gone ? '' : a.say || ''; if (say !== (this.was.get(a.id) || '')) { this.was.set(a.id, say); if (say && !STAFF.test(a.kind)) this.put(a, `"${say}"`, true, t); } }
    const log = team?.mind?.log || []; for (; this.at < log.length; this.at++) { const a = sim.actors[log[this.at][1]]; if (BUSY[a.mode]) this.put(a, a.thought, false, t); }
    while (this.lines.length && t - this.lines[0].t > KEEP) this.lines.shift();
  }
  // Oldest on top, the newest just above the bar, each a plain line with the name in front.
  draw(ui, sim, x, y, room) {
    const { INK } = ui; this.lines.forEach((l, i) => {
      const age = ui.t - l.t, name = l.name, words = cut(ui, l.loud ? l.text : cap(l.text), room - ui.wide(name) - 18), v = y - (this.lines.length - i) * 13;
      ui.fade(min(1, age * 6, (KEEP - age) * 2), () => { ui.box(x, v, ui.wide(name) + ui.wide(words) + 15, 12, INK.night, { alpha: 0.74 }); ui.text(name, x + 5, v + 3, { color: inkOf(ui, sim.actors[l.id]) }); ui.text(words, x + 10 + ui.wide(name), v + 3, { color: l.loud ? INK.white : INK.soft }); });
    });
  }
}
// Dots along the way each of them is walking, and a ring where it ends.
function ways(ui, { sim, shown }, place) {
  const k = ui.scale, run = ui.still ? 0 : (ui.t * 14) % 9;
  for (const a of sim.actors) {
    if (!BUSY[a.mode] || !a.walking || a.gone || a.down || STAFF.test(a.kind)) continue; const color = inkOf(ui, a), me = shown.actors.find((q) => q.id === a.id) || a;
    let p = place(me.x, me.y), px = p.x / k, py = p.y / k, left = 9 - run;
    for (let i = a.pathI; i < a.pathN; i++) { p = place(a.path[i * 2], a.path[i * 2 + 1]); const qx = p.x / k, qy = p.y / k, d = hypot(qx - px, qy - py); for (; left < d; left += 9) { const u = px + ((qx - px) * left) / d, v = py + ((qy - py) * left) / d; if (u > 0 && v > 0 && u < ui.w && v < ui.h) { ui.rect(u - 1, v - 1, 3, 3, '#05040e', 0.5); ui.rect(u, v, 1, 1, color); } } left -= d; px = qx; py = qy; }
    const r = 4 + (ui.still ? 0 : floor(ui.t * 3) % 2); for (const s of [-1, 1]) { ui.rect(px - 2, py + s * r, 5, 1, color, 0.9); ui.rect(px + s * r, py - 2, 1, 5, color, 0.9); }
  }
}

// ------------------------------------------------------------ the corner plan
// Everyone in the building. When the runner has to find its own way, what it has
// never laid eyes on stays dark, and what it still has to find is only a speck.
function corner(ui, app, top) {
  const { INK } = ui, { run } = app, { sim, plan } = run, looked = run.driver.pilot?.looked, b = plan.bounds(), wide = (b.x1 - b.x0) / (b.y1 - b.y0), h = round(min((ui.tall ? 74 : 104) / wide, ui.tall ? 62 : 70)), w = round(h * wide), x = ui.w - w - 11, y = top + 4;
  ui.box(x - 4, y - 4, w + 8, h + (looked ? 19 : 8), INK.night, { alpha: 0.78 }); const { img, f } = plan.base(w, h, ui.scale), at = (px, py) => [round(x + px * f.k + f.ox), round(y + py * f.k + f.oy)], dot = (q, r, color) => { const [u, v] = at(q.x, q.y); ui.rect(u - r - 1, v - r - 1, r * 2 + 3, r * 2 + 3, '#05040e'); ui.rect(u - r, v - r, r * 2 + 1, r * 2 + 1, color); };
  ui.ctx.drawImage(img, x, y, w, h);
  if (looked) {
    const { floor: F, done } = looked; let m = run.dark; if (!m) { m = run.dark = document.createElement('canvas'); m.width = F.w; m.height = F.h; m.n = -1; }
    if (m.n !== looked.n) { m.n = looked.n; const c = m.getContext('2d'); c.clearRect(0, 0, F.w, F.h); c.fillStyle = '#0a0820'; for (let i = 0; i < done.length; i++) if (F.on[i] && !done[i]) c.fillRect(i % F.w, floor(i / F.w), 1, 1); }
    ui.ctx.save(); ui.ctx.globalAlpha *= 0.86; ui.ctx.drawImage(m, x + f.ox, y + f.oy, F.w * 32 * f.k, F.h * 32 * f.k); ui.ctx.restore();
    ui.text(`Seen ${round(looked.share * 100)}%`, x + w / 2, y + h + 5, { align: 0.5, color: INK.soft });
  }
  const mark = (q, kind, name) => { const [u, v] = at(q.x, q.y); if (looked && !looked.known.has(kind * 100 + q.id)) ui.rect(u, v, 2, 2, INK.gold, 0.55); else ui.icon(name, u - 4, v - 4); };
  for (const e of sim.exits) mark(e, 2, 'door'); for (const o of sim.objectives) if (!o.taken && o.kind !== 'loot') mark(o, o.kind === 'key' ? 0 : 1, o.kind);
  for (const a of sim.actors) if (!a.gone && !a.down && !STAFF.test(a.kind)) dot(a, 1, inkOf(ui, a)); dot(run.shown.player, 1, INK.mint);
}

// --------------------------------------------------------- the bar under it all
// What the one you look at is doing. A tall screen has no room for it between the buttons, so there it stands above them.
const busy = (app) => { const who = app.followed, { feed, driver } = app.run; return cap(who ? `${who.name}: ${who.thought || 'on shift'}` : feed && feed.now - feed.fought < 1.6 ? 'fighting back' : driver.doing); };
function bar(ui, app) {
  const { INK } = ui, a = app.run.driver, h = 25, y = ui.h - h, { tall } = ui;
  ui.rect(0, y, ui.w, h, INK.night, 0.88); ui.rect(0, y, ui.w, 1, INK.edge);
  let x = ui.w - 5; const put = (id, label, w, o) => { x -= w + 3; ui.button(id, label, x, y + 4, w, { h: 17, ...o }); };
  put('take', 'Take over', 60, { glyph: '', say: 'Take over from the agent', kind: 'main' }); put('speed', `${app.speed}x`, 24, { say: `Speed, now ${app.speed} times` });
  put('sight', tall ? '' : 'Its view', tall ? 20 : 52, { say: 'Show what the agent sees', glyph: tall ? 'eye' : '' }); if (!tall) { put('follow', '', 20, { say: 'Follow the next person', glyph: 'people' }); put('agent', a.label, 52, { say: `Agent: ${a.label}. Change agent` }); put('watch-new', '', 20, { glyph: 'dice', say: 'Next building' }); }
  ui.icon('eye', 7, y + 8); ui.text(tall ? cut(ui, app.followed?.name || a.label, x - 26) : cut(ui, busy(app), x - 26), 21, y + 9);
}
// Whether each side was written by hand or learned, and whether it is still at it.
function tags(ui, app, y) {
  const { INK } = ui, a = app.run.driver, scout = a.id === 'scout', { team } = app.run, soon = EARLY ? ', still early' : ''; let x = 5;
  const put = (text, color) => { const w = ui.wide(text) + 12; ui.box(x, y, w, 15, INK.night, { alpha: 0.72 }); ui.text(text, x + 6, y + 4, { color }); x += w + 3; };
  if (!ui.tall) { put(`${a.sort}: ${a.label}${scout ? soon : ''}`, INK.sky); if (team) put(`Learning guards${soon}`, INK.gold); return y; }
  put(scout && team ? `Both sides learned by playing${soon && ', early'}` : team ? `Learning guards${soon}` : a.sort + (scout ? soon : ''), team ? INK.gold : INK.sky); x = 5; y -= 17; put(cut(ui, busy(app), ui.w - 22), INK.white); return y;
}
export function watching(ui, app, place) {
  const { run } = app, feed = (run.feed ||= new Feed()), who = app.followed, low = ui.h - (ui.device === 'touch' ? 43 : 73); feed.read(run, ui.t);
  if (!who && !app.map) { if (!app.sight) ways(ui, run, place); corner(ui, app, ui.tall ? 82 : 42); feed.draw(ui, run.sim, 5, tags(ui, app, low) - 3, ui.w * (ui.tall ? 0.95 : 0.6)); } else if (ui.tall && !app.map) tags(ui, app, low);
  bar(ui, app);
}
