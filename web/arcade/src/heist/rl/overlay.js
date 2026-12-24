// "What the agent sees", drawn over any picture of the game from the agent's own
// observation, plus a panel with what it is choosing. Plain canvas calls, so the
// browser and Node share it. Everything here is read from the observation and
// nothing else: if it is not on the overlay, the agent does not know it.
import { LAYOUT, MOVES, VIEW, slot } from './observe.js';

const AT = Object.fromEntries(LAYOUT.map((l) => [l.name, l]));
const P = (c) => slot('people', c) - AT.people.at, SEES = P('sees me'), AWARE = P('awareness of me'), HUNTS = P('mood hunting'), STRIKES = P('about to strike'), SOON = P('seconds until the blow'), REACH = P('how far it reaches'), HIDE = AT.hides, TAU = Math.PI * 2;
export const INK = Object.freeze({ agent: '#7cf6c4', route: '#ffd166', person: '#8ab4ff', threat: '#ff6b6b', sound: '#c9a6ff', dim: 'rgba(214,226,240,0.62)', text: '#e8eef6', panel: 'rgba(10,14,22,0.86)', line: 'rgba(160,184,214,0.22)' });

// ctx is already in world units (1 unit = 1 art pixel) with the runner at (px, py).
export function drawSenses(ctx, o, px, py, { rays = true, people = true, blows = true, sounds = true, route = true, line = 1.5 } = {}) {
  ctx.save(); ctx.lineCap = 'round';
  if (rays) {
    const w = AT.walls, s = AT.sight; ctx.beginPath();
    for (let i = 0; i < s.rows; i++) { const a = (i / s.rows) * TAU, r = o[s.at + i] * VIEW; ctx.lineTo(px + Math.cos(a) * r, py + Math.sin(a) * r); }
    ctx.closePath(); ctx.fillStyle = 'rgba(124,246,196,0.05)'; ctx.fill();
    for (let i = 0; i < w.rows; i++) {
      const a = (i / w.rows) * TAU, k = w.at + i * w.cols, r = o[k] * VIEW, x = px + Math.cos(a) * r, y = py + Math.sin(a) * r;
      ctx.strokeStyle = 'rgba(124,246,196,0.13)'; ctx.lineWidth = line * 0.6; ctx.beginPath(); ctx.moveTo(px + Math.cos(a) * 14, py + Math.sin(a) * 14); ctx.lineTo(x, y); ctx.stroke();
      if (o[k] < 0.999) { ctx.fillStyle = o[k + 1] ? INK.route : o[k + 2] ? INK.person : 'rgba(124,246,196,0.75)'; ctx.beginPath(); ctx.arc(x, y, line * 1.6, 0, TAU); ctx.fill(); }
    }
  }
  if (route && o[AT.route.at]) {
    const k = AT.route.at, r = Math.max(26, Math.min(120, o[k + 3] * VIEW)), x = px + o[k + 1] * r, y = py + o[k + 2] * r, a = Math.atan2(o[k + 2], o[k + 1]);
    ctx.strokeStyle = INK.route; ctx.lineWidth = line * 1.4; ctx.setLineDash([6, 6]); ctx.beginPath(); ctx.moveTo(px + o[k + 1] * 16, py + o[k + 2] * 16); ctx.lineTo(x, y); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = INK.route; ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * 8, y + Math.sin(a) * 8); ctx.lineTo(x + Math.cos(a + 2.5) * 7, y + Math.sin(a + 2.5) * 7); ctx.lineTo(x + Math.cos(a - 2.5) * 7, y + Math.sin(a - 2.5) * 7); ctx.fill();
  }
  if (people) for (let i = 0; i < AT.people.rows; i++) {
    const k = AT.people.at + i * AT.people.cols; if (!o[k] || Math.abs(o[k + 3]) >= 1 || Math.abs(o[k + 4]) >= 1) continue; const now = o[k + 1], x = px + o[k + 3] * VIEW, y = py + o[k + 4] * VIEW, threat = o[k + SEES] || o[k + AWARE] > 0.35 || o[k + HUNTS] || o[k + STRIKES];
    ctx.globalAlpha = now ? 1 : 0.7 * (1 - o[k + 2]); ctx.strokeStyle = threat ? INK.threat : INK.person; ctx.lineWidth = line; if (!now) ctx.setLineDash([3, 4]);
    ctx.beginPath(); ctx.arc(x, y, 15, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
    if (o[k + AWARE] > 0.02) { ctx.lineWidth = line * 2; ctx.beginPath(); ctx.arc(x, y, 19, -Math.PI / 2, -Math.PI / 2 + TAU * o[k + AWARE]); ctx.stroke(); }
    if (blows && o[k + STRIKES]) { // a ring that closes as the blow comes
      ctx.globalAlpha = 0.9; ctx.strokeStyle = INK.threat; ctx.lineWidth = line * 1.6; ctx.beginPath(); ctx.arc(x, y, 15 + 60 * o[k + SOON], 0, TAU); ctx.stroke();
      const dx = px - x, dy = py - y, d = Math.hypot(dx, dy) || 1, r = Math.min(d, o[k + REACH] * 300); ctx.beginPath(); ctx.moveTo(x + (dx / d) * 15, y + (dy / d) * 15); ctx.lineTo(x + (dx / d) * r, y + (dy / d) * r); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  if (blows) for (let i = 0; i < AT.darts.rows; i++) {
    const k = AT.darts.at + i * AT.darts.cols; if (!o[k]) continue; const x = px + o[k + 1] * VIEW, y = py + o[k + 2] * VIEW;
    ctx.strokeStyle = INK.threat; ctx.lineWidth = line * 1.6; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + o[k + 3] * 60, y + o[k + 4] * 60); ctx.stroke();
  }
  if (sounds) for (let i = 0; i < AT.sounds.rows; i++) {
    const k = AT.sounds.at + i * AT.sounds.cols; if (!o[k]) continue; const a = Math.atan2(o[k + 2], o[k + 1]), r = 40, fade = (1 - o[k + 4]) * Math.min(1, 0.35 + o[k + 3]);
    ctx.strokeStyle = INK.sound; ctx.globalAlpha = fade; ctx.lineWidth = line * 1.3; for (let j = 0; j < 3; j++) { ctx.beginPath(); ctx.arc(px, py, r + j * 6, a - 0.28, a + 0.28); ctx.stroke(); } ctx.globalAlpha = 1;
  }
  ctx.restore();
}

// What it is choosing: the eight headings by probability, the pace, and how the
// value estimate moved. think = { move: Float32Array(9), pace: [3], act: [...], value, history }
export function drawChoice(ctx, x, y, r, think, { acts = [], paces = ['walk', 'sneak', 'dash'] } = {}) {
  ctx.save(); ctx.translate(x, y);
  ctx.strokeStyle = INK.line; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.stroke();
  let top = 0; for (let m = 1; m < 9; m++) if (think.move[m] > think.move[top]) top = m;
  for (let m = 1; m < 9; m++) { const p = think.move[m], a = Math.atan2(MOVES[m][1], MOVES[m][0]), q = r * Math.sqrt(p); ctx.fillStyle = m === top ? INK.agent : 'rgba(124,246,196,0.35)'; ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, q, a - 0.34, a + 0.34); ctx.fill(); }
  ctx.fillStyle = top === 0 ? INK.agent : 'rgba(124,246,196,0.35)'; ctx.beginPath(); ctx.arc(0, 0, 3 + r * 0.35 * think.move[0], 0, TAU); ctx.fill();
  ctx.restore();
}
