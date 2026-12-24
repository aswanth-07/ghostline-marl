// Every menu, drawn from the app's state. Buttons are named here and answered
// in app.js.
import { INK, NAMES, clockText, ease } from './ui.js';
import { LINE, textWidth } from './font.js';
import { logo, LOGO_W } from './logo.js';
import { census, censusLine, dialColor, dialFraction, feel, formatDifficulty } from './dial.js';
import { missionCode } from './share.js';

const chance = 'Keep the slider, change the building';
function difficulty(ui, app, x, y, w, { detail = true } = {}) {
  const d = app.mission.difficulty, f = dialFraction(d), words = feel(d), color = dialColor(f);
  ui.text('Difficulty', x, y + 5, { color: INK.soft });
  ui.text(formatDifficulty(d), x + w, y - 2, { align: 1, scale: 2, color, shadow: '#05040e' });
  y += 24; ui.dial(x, y, w, { value: d, f, label: 'Difficulty, 1 to 6', text: `${formatDifficulty(d)}. ${words.headline}. ${words.detail}` });
  y += 31; ui.text(words.headline, x, y, { color, shadow: '#05040e' }); y += LINE + 1;
  // Room for two lines is kept even when one is enough, so nothing below jumps.
  if (detail) { ui.para(words.detail, x, y, w, { color: INK.soft, shadow: '#05040e' }); y += LINE * 2; }
  return y;
}

function title(ui, app) {
  const { mission, attract } = app, t = app.screenT, level = app.stale > 0 || !app.ready ? null : attract?.level, info = level ? census(level, attract.sim) : null, slide = ui.still ? 0 : Math.round((1 - ease(t * 1.8)) * -26);
  if (ui.tall) {
    const m = 13, w = ui.w - m * 2, s = Math.max(1, Math.floor((ui.w - 20) / LOGO_W)), top = Math.max(18, Math.round(ui.h * 0.045));
    ui.scrim(0, 0, ui.w, 74, 'top', 0.85); logo(ui, Math.round((ui.w - LOGO_W * s) / 2), top, s, ui.t, ui.still);
    ui.text('Get in. Take it. Vanish.', ui.w / 2, top + 11 * s + 8, { align: 0.5, color: INK.soft, shadow: '#05040e' });
    const ph = 232, y0 = ui.h - ph; ui.rect(0, y0, ui.w, ph, INK.night, 0.9); ui.rect(0, y0, ui.w, 1, INK.edge);
    ui.text(level?.name || '', m, y0 + 9); ui.text(missionCode(mission), m, y0 + 9 + LINE, { color: INK.dim });
    ui.button('new', '', ui.w - m - 48, y0 + 8, 22, { glyph: 'dice', say: 'New building', h: 20 }); ui.button('settings', '', ui.w - m - 22, y0 + 8, 22, { glyph: 'gear', say: 'Settings', h: 20 });
    let y = difficulty(ui, app, m, y0 + 40, w); if (info) ui.para(censusLine(info), m, y + 2, w, { color: INK.dim });
    y = ui.h - 61; ui.button('play', 'Play', m, y, w, { kind: 'main', h: 25, glyph: 'play' });
    ui.button('watch', 'Watch an agent', m, y + 30, Math.round(w * 0.6) - 3, { h: 21, glyph: 'eye' }); ui.button('code', 'Code', m + Math.round(w * 0.6) + 2, y + 30, w - Math.round(w * 0.6) - 2, { h: 21, glyph: 'hash', say: 'Enter a code' });
    return;
  }
  const x = 18, w = Math.min(212, Math.round(ui.w * 0.46)), s = Math.max(1, Math.floor(w / LOGO_W)), gap = Math.max(0, Math.min(16, (ui.h - 236) / 5));
  ui.scrim(0, 0, Math.round(ui.w * 0.62), ui.h, 'left', 0.97);
  let y = 14 + gap; logo(ui, x + slide, y, s, ui.t, ui.still); y += 11 * s + 9;
  ui.text('Get in. Take it. Vanish.', x + slide, y, { color: INK.soft, shadow: '#05040e' });
  y = difficulty(ui, app, x, y + 21 + gap, w);
  y = Math.min(ui.h - 60, y + 8 + gap);
  ui.button('play', 'Play', x, y, w, { kind: 'main', h: 23, glyph: 'play', hint: 'Enter' });
  ui.button('watch', 'Watch an agent play', x, y + 29, w, { h: 20, glyph: 'eye' });
  // The building itself: its plan, its name, what is in it.
  const night = level?.event, cw = 150, ch = night ? 147 : 134, cx = ui.w - cw - 10, cy = ui.h - ch - 10;
  ui.panel(cx, cy, cw, ch, 0.93);
  if (level) attract.plan.draw(ui, cx + 7, cy + 7, cw - 14, 60, { sim: attract.sim, me: null });
  ui.text(level?.name || 'Moving the walls...', cx + 8, cy + 72, level ? {} : { color: INK.dim });
  if (info) ui.para(censusLine(info), cx + 8, cy + 72 + LINE, cw - 14, { color: INK.dim });
  if (night) ui.text(night.name, cx + 8, cy + ch - 39, { color: INK.gold });
  ui.button('new', 'New', cx + 7, cy + ch - 25, 52, { glyph: 'dice', say: `New building. ${chance}`, h: 18 }); ui.button('code', missionCode(mission), cx + 62, cy + ch - 25, cw - 69, { say: 'Enter or copy a building code', h: 18 });
  ui.button('settings', '', ui.w - 32, 10, 22, { glyph: 'gear', say: 'Settings', h: 20 });
}

function sheet(ui, titleText, w, h, app) {
  ui.rect(0, 0, ui.w, ui.h, INK.night, 0.62);
  w = Math.min(ui.w - 12, w); h = Math.min(ui.h - 8, h);
  const x = Math.round((ui.w - w) / 2), y = Math.round((ui.h - h) / 2) + (ui.still ? 0 : Math.round((1 - ease(app.screenT * 6)) * 10));
  ui.panel(x, y, w, h, 0.98);
  ui.text(titleText, x + w / 2, y + 10, { align: 0.5, scale: 2, shadow: '#05040e' });
  return { x: x + 14, y: y + 33, w: w - 28, bottom: y + h - 12 };
}

function pause(ui, app) {
  const watch = app.watching, b = sheet(ui, 'Paused', 214, 172, app); let { x, y, w } = b;
  ui.text(app.run.level.name, x + w / 2, y, { align: 0.5, color: INK.soft }); ui.text(missionCode(app.mission), x + w / 2, y + LINE, { align: 0.5, color: INK.dim }); y += 28;
  ui.button('resume', watch ? 'Keep watching' : 'Keep going', x, y, w, { kind: 'main', h: 22, hint: 'Esc' }); y += 27;
  ui.button('again', 'Start this one over', x, y, w, { hint: 'R' }); y += 23;
  const half = Math.floor((w - 4) / 2);
  ui.button('settings', 'Settings', x, y, half); ui.button('controls', 'Controls', x + half + 4, y, w - half - 4); y += 23;
  ui.button('share', app.copied > 0 ? 'Copied' : 'Copy link', x, y, half); ui.button('title', 'Leave', x + half + 4, y, w - half - 4);
}

function settings(ui, app) {
  const s = app.store, b = sheet(ui, 'Settings', 268, 245, app), { x, w } = b; let { y } = b; const pct = (v) => `${Math.round(v * 100)}%`;
  ui.toggle('set-sound', 'Sound', x, y, w, s.get('sound')); y += 19;
  ui.range('set-sfx', 'Effects', x, y, w, s.get('sfx'), { text: pct(s.get('sfx')) }); y += 19;
  ui.range('set-music', 'Music', x, y, w, s.get('music'), { text: pct(s.get('music')) }); y += 24;
  ui.toggle('set-shake', 'Screen shake', x, y, w, s.get('shake')); y += 19;
  ui.toggle('set-reducedMotion', 'Less motion', x, y, w, s.get('reducedMotion')); y += 19;
  ui.toggle('set-sneakToggle', 'Tap to sneak, not hold', x, y, w, s.get('sneakToggle')); y += 19;
  ui.toggle('set-trail', 'Show the way on the floor', x, y, w, s.get('trail')); y += 19;
  ui.toggle('set-hints', 'Show tips again', x, y, w, Object.keys(s.get('hints')).length === 0);
  ui.button('controls', 'Controls', x, b.bottom - 21, 84, { h: 21 }); ui.button('back', 'Done', x + 90, b.bottom - 21, w - 90, { kind: 'main', h: 21, hint: 'Esc' });
}

const HOW = [['move', 'Move'], ['sneak', 'Sneak: slow and quiet'], ['dash', 'Dash: fast and loud'], ['interact', 'Take, open, hide'], ['strike', 'Shove, or use your weapon'], ['tool', 'Throw what you hold'], ['nextTool', 'Next tool'], ['map', 'Floor plan'], ['pause', 'Pause']];
function controls(ui, app) {
  const dev = ui.device === 'touch' ? 'touch' : ui.device, b = sheet(ui, 'Controls', 262, 240, app), names = NAMES[dev]; let { y } = b;
  for (const [k, what] of HOW) { const w = Math.max(11, textWidth(names[k] || '-') + 6); ui.keycap(names[k] || '-', b.x + 58 - w, y); ui.text(what, b.x + 68, y); y += 16; }
  ui.text(dev === 'pad' ? 'A gentle stick also sneaks.' : dev === 'touch' ? 'A small push of the thumb also sneaks.' : 'A gamepad works too. Plug it in and press a button.', b.x + b.w / 2, y + 2, { align: 0.5, color: INK.dim });
  ui.button('back', 'Done', b.x, b.bottom - 21, b.w, { kind: 'main', h: 21, hint: 'Esc' });
}

function code(ui, app) {
  const b = sheet(ui, 'Building code', 252, 150, app), { x, w } = b; let { y } = b; const bad = app.typedBad;
  ui.para('One code is one building at one difficulty. Paste a friend\'s, or copy this one.', x, y, w, { color: INK.soft }); y += LINE * 2 + 6;
  ui.field('code-text', 'Building code or link', x, y, w, app.typed, { bad, hint: missionCode(app.mission) }); y += 25;
  if (bad) ui.text('That is not a building code.', x, y, { color: INK.coral });
  const third = Math.floor((w - 8) / 3), by = b.bottom - 21;
  ui.button('back', 'Back', x, by, third, { h: 21 }); ui.button('share', app.copied > 0 ? 'Copied' : 'Copy link', x + third + 4, by, third, { h: 21 }); ui.button('code-go', 'Go', x + third * 2 + 8, by, w - third * 2 - 8, { kind: 'main', h: 21 });
}

function results(ui, app) {
  const r = app.result, t = ui.still ? 99 : app.screenT, run = app.run, m = 12, tall = ui.tall, ink = r.won ? INK.mint : INK.coral, pw = ui.w - m * 2;
  ui.rect(0, 0, ui.w, ui.h, INK.night, 0.8 * Math.min(1, t * 4));
  const scale = textWidth(r.headline) * 2 <= pw ? 2 : 1, slide = Math.round((1 - ease(t * 3)) * -30); let y = tall ? 22 : 13;
  ui.text(r.headline, m + slide, y, { scale, color: ink, shadow: '#05040e' }); y += 8 * scale + 5; ui.text(r.line, m + slide, y, { color: INK.soft }); y += 17; const top = y;
  // Numbers, counted up one after another.
  const w = tall ? pw : Math.min(200, Math.round(ui.w * 0.44)), rows = [['clock', 'Time', clockText, r.time, app.beat?.time && r.won && !app.beat.first ? 'Best time' : ''], ['eye', 'Seen', (v) => (v === 0 ? 'Never' : `${v}x`), r.spotted, r.won && !r.spotted ? 'Ghost' : ''], ...(r.lootAll ? [['loot', 'Loot', (v) => `${v} of ${r.lootAll}`, r.loot, r.loot === r.lootAll ? 'All of it' : '']] : []), ...(r.tucked ? [['drop', 'Tucked in', String, r.tucked, r.dunks ? 'Head first' : '']] : []), ['vault', 'Score', String, r.score, app.beat?.score && r.won ? 'Best yet' : '']];
  rows.forEach(([glyph, name, show, value, note], i) => {
    const k = ease((t - 0.35 - i * 0.22) / 0.5), ry = y + i * 18; if (k <= 0) return;
    ui.fade(Math.min(1, k * 2), () => { ui.box(m, ry, w, 16, INK.panel); ui.icon(glyph, m + 5, ry + 3); ui.text(name, m + 20, ry + 5, { color: INK.soft }); ui.text(show(Math.round(value * k)), m + w - 6, ry + 5, { align: 1 }); if (note && k >= 1) ui.text(note, m + w - 48, ry + 5, { align: 1, color: INK.gold }); });
  });
  y += rows.length * 18 + 4;
  // The route, drawn as it was walked.
  const bx = tall ? m : m + w + 12, by = tall ? y + 4 : top, bw = tall ? pw : ui.w - bx - m, pb = run.plan.bounds(), bh = tall ? Math.max(60, Math.min(ui.h - by - 150, Math.round((bw - 16) * (pb.y1 - pb.y0) / (pb.x1 - pb.x0)) + 44)) : ui.h - by - 13;
  ui.panel(bx, by, bw, bh, 0.95); run.plan.draw(ui, bx + 8, by + 8, bw - 16, bh - 30, { sim: run.sim, path: run.path, marks: run.marks, reach: Math.min(1, Math.max(0, (t - 0.3) / 2.2)) });
  ui.text(run.level.name, bx + 9, by + bh - 15, { color: INK.soft }); ui.text(missionCode(app.mission), bx + bw - 8, by + bh - 15, { align: 1, color: INK.dim });
  // What next.
  const bw2 = tall ? pw : w, n = app.nudge; let yy = tall ? ui.h - 136 : ui.h - (n ? 94 : 70), x = m;
  if (n) { ui.button('nudge', `Try ${formatDifficulty(n.to)}`, x, yy, bw2, { h: 20, glyph: 'up', say: `Set difficulty to ${formatDifficulty(n.to)} and play` }); if (tall) ui.text(n.why, m, yy - 11, { color: INK.dim }); yy += 24; }
  const half = Math.floor((bw2 - 4) / 2);
  if (app.wasWatching) { ui.button('play-this', 'Your turn', x, yy, bw2, { kind: 'main', h: 23, glyph: 'play', hint: 'Enter' }); yy += 27; ui.button('watch', 'Watch again', x, yy, half); ui.button('watch-new', 'Next building', x + half + 4, yy, bw2 - half - 4); yy += 22; }
  else { ui.button('again', 'Again', x, yy, bw2, { kind: 'main', h: 23, glyph: 'again', hint: 'R' }); yy += 27; ui.button('play-new', 'New building', x, yy, half); ui.button('watch', 'Watch agent', x + half + 4, yy, bw2 - half - 4, { say: 'Watch an agent play this building' }); yy += 22; }
  if (yy + 18 <= ui.h) { ui.button('share', app.copied > 0 ? 'Copied' : 'Share', x, yy, half, { h: 18 }); ui.button('title', 'Title', x + half + 4, yy, bw2 - half - 4, { h: 18, say: 'Back to the title' }); }
}

// The bar under an agent's run.
export function watchBar(ui, app) {
  const a = app.run.driver, h = 25, y = ui.h - h, tall = ui.tall; if (!a) return;
  ui.rect(0, y, ui.w, h, INK.night, 0.88); ui.rect(0, y, ui.w, 1, INK.edge);
  if (!app.followed) { const tag = `${a.sort}: ${a.label}`; ui.box(5, y - 48, textWidth(tag) + 12, 15, INK.night, { alpha: 0.72 }); ui.text(tag, 11, y - 44, { color: INK.sky }); } // whether it was trained or written
  let x = ui.w - 5; const put = (id, label, w, o) => { x -= w + 3; ui.button(id, label, x, y + 4, w, { h: 17, ...o }); };
  put('take', 'Take over', 60, { glyph: '', say: 'Take over from the agent', kind: 'main' }); put('speed', `${app.speed}x`, 24, { say: `Speed, now ${app.speed} times` });
  put('sight', tall ? '' : 'Its view', tall ? 20 : 52, { say: 'Show what the agent sees', glyph: tall ? 'eye' : '' }); if (!tall) { put('follow', '', 20, { say: 'Follow the next person', glyph: 'people' }); put('agent', a.label, 52, { say: `Agent: ${a.label}. Change agent` }); put('watch-new', '', 20, { glyph: 'dice', say: 'Next building' }); }
  const who = app.followed, said = who ? `${who.name}: ${who.thought || 'on shift'}` : a.doing, words = said ? said[0].toUpperCase() + said.slice(1) : ''; ui.icon('eye', 7, y + 8); 
  const room = x - 26; let show = words; while (show && textWidth(show) > room) show = show.replace(/,?\s*\S+$/, ''); ui.text(show, 21, y + 9);
}
export function mapScreen(ui, app) {
  const { run } = app, k = Math.min(1, app.mapT * 6), b = run.plan.bounds(), wide = (b.x1 - b.x0) / (b.y1 - b.y0), m = 12, w = ui.w - 24, iw = w - 18, me = run.shown.player;
  // On a tall phone the plan is drawn big enough to read and slides to keep you in it.
  const ih = Math.min(ui.h - 58, Math.round(Math.max(iw / wide, ui.tall ? Math.min(ui.h * 0.5, (iw * 2.6) / wide) : 0))), pw = Math.max(iw, Math.round(ih * wide)), h = ih + 34, y = Math.round((ui.h - h) / 2);
  const slide = pw > iw ? Math.round(Math.min(0, Math.max(iw - pw, iw / 2 - ((me.x - b.x0) / (b.x1 - b.x0)) * pw))) : 0;
  ui.fade(k, () => {
    ui.rect(0, 0, ui.w, ui.h, INK.night, 0.55); ui.panel(m, y, w, h, 0.95); ui.text(run.level.name, m + 9, y + 8); ui.text(missionCode(app.mission), m + w - 9, y + 8, { align: 1, color: INK.dim });
    const c = ui.ctx; c.save(); c.beginPath(); c.rect(m + 9, y + 22, iw, ih + 4); c.clip();
    run.plan.draw(ui, m + 9 + slide, y + 22, pw, ih + 2, { sim: run.sim, me, names: pw > 280, next: app.watching ? null : run.guide?.next }); c.restore();
  });
}
export const SCREENS = { title, pause, settings, controls, code, results };
