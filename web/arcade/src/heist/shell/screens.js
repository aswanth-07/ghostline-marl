// Every menu, drawn from the app's state. Buttons are named here and answered
// in app.js.
import { INK, NAMES, clockText, ease } from './ui.js';
import { LINE, textWidth } from './font.js';
import { logo, LOGO_W } from './logo.js';
import { census, censusLine, dialColor, dialFraction, feel, formatDifficulty } from './dial.js';
import { missionCode } from './share.js';
import { mind } from './agent.js';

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
    ui.button('watch', 'Watch and more', m, y + 30, Math.round(w * 0.6) - 3, { h: 21, glyph: 'eye' }); ui.button('code', 'Code', m + Math.round(w * 0.6) + 2, y + 30, w - Math.round(w * 0.6) - 2, { h: 21, glyph: 'hash', say: 'Enter a code' });
    return;
  }
  const x = 18, w = Math.min(212, Math.round(ui.w * 0.46)), s = Math.max(1, Math.floor(w / LOGO_W)), gap = Math.max(0, Math.min(16, (ui.h - 236) / 5));
  ui.scrim(0, 0, Math.round(ui.w * 0.62), ui.h, 'left', 0.97);
  let y = 14 + gap; logo(ui, x + slide, y, s, ui.t, ui.still); y += 11 * s + 9;
  ui.text('Get in. Take it. Vanish.', x + slide, y, { color: INK.soft, shadow: '#05040e' });
  y = difficulty(ui, app, x, y + 21 + gap, w);
  y = Math.min(ui.h - 60, y + 8 + gap);
  ui.button('play', 'Play', x, y, w, { kind: 'main', h: 23, glyph: 'play', hint: 'Enter' });
  ui.button('watch', 'Watch, or pick the players', x, y + 29, w, { h: 20, glyph: 'eye' });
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

function code(ui, app) {
  const b = sheet(ui, 'Building code', 252, 150, app), { x, w } = b; let { y } = b; const bad = app.typedBad;
  ui.para('One code is one building at one difficulty. Paste a friend\'s, or copy this one.', x, y, w, { color: INK.soft }); y += LINE * 2 + 6;
  ui.field('code-text', 'Building code or link', x, y, w, app.typed, { bad, hint: missionCode(app.mission) }); y += 25;
  if (bad) ui.text('That is not a building code.', x, y, { color: INK.coral });
  const third = Math.floor((w - 8) / 3), by = b.bottom - 21;
  ui.button('back', 'Back', x, by, third, { h: 21 }); ui.button('share', app.copied > 0 ? 'Copied' : 'Copy link', x + third + 4, by, third, { h: 21 }); ui.button('code-go', 'Go', x + third * 2 + 8, by, w - third * 2 - 8, { kind: 'main', h: 21 });
}

// Drawn by the second file, which is here long before a night is over: how it went, the floor plan, and which key does what.
const KIT = { INK, NAMES, clockText, ease, textWidth, missionCode, formatDifficulty, sheet };
const controls = (ui, app) => { const M = mind(); if (M) M.controls(ui, app, KIT); else ui.button('back', 'Done', 12, ui.h - 32, 60); };
const results = (ui, app) => { const M = mind(); if (M) M.results(ui, app, KIT); else { ui.text(app.result.headline, 12, 13); ui.button('again', 'Again', 12, ui.h - 56, 90); ui.button('title', 'Title', 12, ui.h - 32, 90); } };
export const mapScreen = (ui, app) => mind()?.mapScreen(ui, app, KIT);
// Who plays tonight: drawn by the second file (watch.js), which is here before anybody can ask for it.
const lineup = (ui, app) => { const M = mind(); if (M) M.lineup(ui, app, sheet); else ui.button('back', 'Back', 12, ui.h - 32, 60); };
export const SCREENS = { title, pause, settings, controls, code, results, lineup };
