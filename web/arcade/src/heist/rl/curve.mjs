// Draws a learning curve: how often an agent wins as it trains, with the
// scripted players as lines to beat.
//
//   python scripts/heist_curve.py runs/heist        writes runs/heist/curve.json and calls this
//   node web/arcade/src/heist/rl/curve.mjs runs/heist/curve.json out.png
import { readFileSync, writeFileSync } from 'node:fs';
import { canvasKit } from './render-node.mjs';

const [from, to = 'curve.png'] = process.argv.slice(2), { title, note, points, lines, unit, phases = [] } = JSON.parse(readFileSync(from));
const { createCanvas } = canvasKit(), W = 1280, H = 720, K = 1.5, c = createCanvas(W * K, H * K), g = c.getContext('2d'); g.scale(K, K);
const INK = '#191919', DIM = '#666666', GRID = '#e8e8e6', BLUE = '#257de0', L = 84, R = W - 230, T = 128, B = H - 78;
const top = Math.min(1, Math.ceil((Math.max(...points.map((p) => p.score), ...lines.map((l) => l.score)) + 0.06) * 10) / 10), last = points.at(-1).x;
const X = (v) => L + ((R - L) * v) / last, Y = (v) => B - ((B - T) * v) / top;
const say = (s, x, y, font, ink, align = 'left') => { g.font = font; g.fillStyle = ink; g.textAlign = align; g.textBaseline = 'middle'; g.fillText(s, x, y); };
g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
say(title, L - 34, 46, '600 28px sans-serif', INK); say(note, L - 34, 80, '17px sans-serif', DIM);
for (let v = 0; v <= top + 1e-9; v += 0.1) { g.strokeStyle = GRID; g.lineWidth = 1; g.beginPath(); g.moveTo(L, Y(v)); g.lineTo(R, Y(v)); g.stroke(); say(`${Math.round(v * 100)}%`, L - 12, Y(v), '15px sans-serif', DIM, 'right'); }
const step = [1, 2, 5, 10, 15, 20, 30, 60].find((s) => last / s <= 8) || last / 6;
for (let v = 0; v <= last + 1e-9; v += step) say(String(v), X(v), B + 22, '15px sans-serif', DIM, 'center'); say(unit, (L + R) / 2, B + 50, '15px sans-serif', DIM, 'center');
for (const { x, names } of phases) { g.strokeStyle = '#c9c9c4'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(X(x), T - 26); g.lineTo(X(x), B); g.stroke(); say(names[0], X(x) - 10, T - 18, '15px sans-serif', DIM, 'right'); say(names[1], X(x) + 10, T - 18, '15px sans-serif', DIM); }
// names at the right end, pushed apart where they would touch
const ends = [...lines.map((l) => ({ ...l, y: Y(l.score) })), { name: 'Trained agent', score: points.at(-1).score, y: Y(points.at(-1).score), own: true }].sort((a, b) => a.y - b.y);
for (let n = 0; n < 40; n++) for (let i = 1; i < ends.length; i++) { const gap = 44 - (ends[i].y - ends[i - 1].y); if (gap > 0) { ends[i].y += gap / 2; ends[i - 1].y -= gap / 2; } }
for (const l of lines) { g.strokeStyle = '#8a8a86'; g.lineWidth = 1.5; g.setLineDash([6, 5]); g.beginPath(); g.moveTo(L, Y(l.score)); g.lineTo(R, Y(l.score)); g.stroke(); g.setLineDash([]); }
g.strokeStyle = BLUE; g.lineWidth = 2.5; g.lineJoin = g.lineCap = 'round'; g.beginPath(); points.forEach((p, i) => (i ? g.lineTo(X(p.x), Y(p.score)) : g.moveTo(X(p.x), Y(p.score)))); g.stroke();
for (const p of points) { g.fillStyle = '#ffffff'; g.beginPath(); g.arc(X(p.x), Y(p.score), 6, 0, 7); g.fill(); g.fillStyle = BLUE; g.beginPath(); g.arc(X(p.x), Y(p.score), 4, 0, 7); g.fill(); }
for (const e of ends) { say(`${Math.round(e.score * 100)}%`, R + 16, e.y - 9, '600 18px sans-serif', INK); say(e.name, R + 16, e.y + 11, '15px sans-serif', e.own ? INK : DIM); }
writeFileSync(to, c.toBuffer('image/png'));
