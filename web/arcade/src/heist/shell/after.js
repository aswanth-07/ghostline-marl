// How the night went, the floor plan while it goes on, and which key does what.
// They arrive with the second file of the page (mind.js), and borrow their colours and letters.
export function results(ui, app, { INK, clockText, ease, textWidth, missionCode, formatDifficulty }) {
  const r = app.result, t = ui.still ? 99 : app.screenT, run = app.run, m = 12, tall = ui.tall, ink = r.won ? INK.mint : INK.coral, pw = ui.w - m * 2;
  ui.rect(0, 0, ui.w, ui.h, INK.night, 0.8 * Math.min(1, t * 4));
  const scale = textWidth(r.headline) * 2 <= pw ? 2 : 1, slide = Math.round((1 - ease(t * 3)) * -30); let y = tall ? 22 : 13;
  ui.text(r.headline, m + slide, y, { scale, color: ink, shadow: '#05040e' }); y += 8 * scale + 5; ui.text(!app.learned ? r.line : `${ui.tall ? '' : `${r.line} `}The guards were the learning ones.`, m + slide, y, { color: INK.soft }); y += 17; const top = y;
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

export function mapScreen(ui, app, { INK, missionCode }) {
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

const HOW = [['move', 'Move'], ['sneak', 'Sneak: slow and quiet'], ['dash', 'Dash: fast and loud'], ['interact', 'Take, open, hide'], ['strike', 'Shove, or use your weapon'], ['tool', 'Throw what you hold'], ['nextTool', 'Next tool'], ['map', 'Floor plan'], ['pause', 'Pause']];
export function controls(ui, app, { INK, NAMES, textWidth, sheet }) {
  const dev = ui.device === 'touch' ? 'touch' : ui.device, b = sheet(ui, 'Controls', 262, 240, app), names = NAMES[dev]; let { y } = b;
  for (const [k, what] of HOW) { const w = Math.max(11, textWidth(names[k] || '-') + 6); ui.keycap(names[k] || '-', b.x + 58 - w, y); ui.text(what, b.x + 68, y); y += 16; }
  ui.text(dev === 'pad' ? 'A gentle stick also sneaks.' : dev === 'touch' ? 'A small push of the thumb also sneaks.' : 'A gamepad works too. Plug it in and press a button.', b.x + b.w / 2, y + 2, { align: 0.5, color: INK.dim });
  ui.button('back', 'Done', b.x, b.bottom - 21, b.w, { kind: 'main', h: 21, hint: 'Esc' });
}
