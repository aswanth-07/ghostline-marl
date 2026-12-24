// Draws levels as clean architectural plans. Not shipped with the game.
// node web/arcade/dev/plan.mjs out.png 'seed:difficulty:theme,...' [cols] [cell width] [labels 0|1]
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
const { createCanvas, GlobalFonts } = createRequire(`${process.env.GHOSTLINE_CANVAS || join(process.cwd(), 'node_modules')}/`)('@napi-rs/canvas');
const base = new URL('../src/heist/', import.meta.url);
const { generateLevel } = await import(base + 'level/index.js');
const FLOOR = { terrazzo: '#efece4', marble: '#f3efe6', carpet: '#d9e0e8', planks: '#e6d3b4', parquet: '#ddc6a2', checker: '#e9ece6', tile: '#dfeceb', concrete: '#dcdad5', rubber: '#d3d6de', grate: '#ccd2da', brass: '#ecd9a0', steel: '#d5dbe2', paving: '#dfe3d3', grass: '#cfe0b8', soil: '#d8c7ab', ice: '#dcecf4', sand: '#ecdfbd', deck: '#dccbb0', neon: '#dccfe6', stage: '#cdb79a', brick: '#e2c9ba', plate: '#cfd2d6', glass: '#e0eef0', moss: '#c9d8ae', snow: '#eaf2f6', dark: '#cfd0da', hazard: '#e3d9b8' };
const FILL = { green: ['plant', 'planter', 'hedge', 'tree', 'palm', 'cactus', 'thicket', 'grow_bed', 'trellis', 'hive', 'fern'], soft: ['sofa', 'armchair', 'chair', 'stool', 'bench', 'booth', 'seats', 'bed', 'bunk', 'piano'], wood: ['desk', 'lead_desk', 'reception', 'meeting_table', 'table', 'long_table', 'low_table', 'counter', 'island', 'bar', 'side_table', 'workbench', 'potting_bench', 'lab_bench', 'till', 'gate_desk', 'mirror_desk', 'pool_table', 'dj_booth', 'mixing_desk'], tech: ['rack', 'cooling', 'battery', 'console', 'monitor_wall', 'panel', 'generator', 'screen_wall', 'arcade', 'jukebox', 'speaker', 'cryo_tank', 'freezer', 'core_rack'], gold: ['pedestal', 'safe', 'deposit_boxes', 'statue', 'plinth', 'display'] };
const COL = { green: '#8fb573', soft: '#b9a0b4', wood: '#c39a66', tech: '#7f93ad', gold: '#d9ad4e', other: '#a9a49b' };
const colour = (k) => COL[Object.keys(FILL).find((q) => FILL[q].includes(k)) || 'other'];
export function draw(g, L, x, y, w, h, { labels = true, title = true } = {}) {
  const top = title ? 34 : 6, s = Math.min((w - 12) / L.width, (h - top - 6) / L.height), ox = x + (w - L.width * s) / 2, oy = y + top + (h - top - 6 - L.height * s) / 2;
  const path = (loops, close = true) => { g.beginPath(); for (const l of loops) { l.forEach(([a, b], i) => (i ? g.lineTo(a, b) : g.moveTo(a, b))); if (close) g.closePath(); } };
  g.save(); g.translate(ox, oy); g.scale(s, s);
  g.save(); g.translate(9, 12); g.fillStyle = 'rgba(70,64,52,.20)'; path(L.outline); for (const l of L.outline) { path([l]); g.fill(); } g.restore();
  g.fillStyle = '#2f343d'; for (const l of L.outline) { path([l]); g.fill(); }
  g.save(); path(L.floor); g.fillStyle = '#efece4'; g.fill('evenodd'); g.clip('evenodd');
  for (const r of L.rooms) {
    path([r.polygon]); g.fillStyle = FLOOR[r.floor] || '#e6e3da'; g.fill('evenodd');
    if (['planks', 'parquet', 'deck', 'stage', 'checker', 'tile', 'carpet', 'paving', 'grate', 'plate', 'brick'].includes(r.floor)) {
      g.save(); g.clip('evenodd'); g.strokeStyle = 'rgba(60,50,30,.10)'; g.lineWidth = 1.2; g.translate(r.x, r.y); const e = L.links.find((q) => q.rooms.includes(r.id)), a = e ? Math.atan2(e.y - r.y, e.x - r.x) : 0; g.rotate(a); g.beginPath();
      const step = { planks: 14, parquet: 16, deck: 16, stage: 14, checker: 30, tile: 20, carpet: 1e9, paving: 44, grate: 12, plate: 60, brick: 18 }[r.floor];
      for (let v = -900; v < 900; v += step) { g.moveTo(-900, v); g.lineTo(900, v); if (['checker', 'tile', 'paving', 'plate'].includes(r.floor)) { g.moveTo(v, -900); g.lineTo(v, 900); } }
      g.stroke(); g.restore();
    }
    if (r.access === 'secure') { path([r.polygon]); g.fillStyle = 'rgba(206,74,60,.10)'; g.fill('evenodd'); }
    if (r.light < 0.45) { path([r.polygon]); g.fillStyle = `rgba(28,40,80,${(0.45 - r.light) * 0.62})`; g.fill('evenodd'); }
  }
  g.globalCompositeOperation = 'soft-light';
  for (const l of L.lights) { const f = g.createRadialGradient(l.x, l.y, 0, l.x, l.y, l.radius); f.addColorStop(0, 'rgba(255,236,170,.75)'); f.addColorStop(1, 'rgba(255,236,170,0)'); g.fillStyle = f; g.beginPath(); g.arc(l.x, l.y, l.radius, 0, 7); g.fill(); }
  g.globalCompositeOperation = 'source-over';
  const flat = L.props.filter((p) => !p.solid && !['chair', 'stool'].includes(p.kind)), rest = L.props.filter((p) => !flat.includes(p)).sort((a, b) => a.solid - b.solid);
  for (const p of [...flat, ...rest]) {
    g.save(); g.translate(p.x, p.y); g.rotate(p.angle);
    const round = ['plant', 'tree', 'palm', 'column', 'fountain', 'stool', 'tank', 'drum', 'cryo_tank', 'crucible', 'statue', 'cactus', 'dancefloor', 'ladle', 'hive', 'specimen', 'balloons', 'pedestal'].includes(p.kind);
    g.beginPath(); if (round) g.ellipse(0, 0, p.w / 2, p.h / 2, 0, 0, 7); else g.roundRect(-p.w / 2, -p.h / 2, p.w, p.h, Math.min(4, p.h / 4));
    if (p.solid) { g.save(); g.shadowColor = 'rgba(40,34,24,.35)'; g.shadowBlur = 5 * s; g.shadowOffsetX = 2.5 * s; g.shadowOffsetY = 3 * s; g.fillStyle = p.kind === 'column' ? '#2f343d' : colour(p.kind); g.fill(); g.restore(); }
    else { g.fillStyle = { rug: 'rgba(176,92,84,.30)', painting: '#a5563f', light_switch: '#333', lift: '#8d97a3', vent: '#8d97a3', whiteboard: '#fff' }[p.kind] || colour(p.kind); g.fill(); }
    if (p.kind !== 'rug') { g.lineWidth = p.tall ? 2.2 : 1.1; g.strokeStyle = p.tall ? '#3b3a38' : 'rgba(50,44,34,.55)'; g.stroke(); }
    if (p.hide) { g.beginPath(); g.moveTo(-p.w / 2 + 4, p.h / 2 - 4); g.lineTo(p.w / 2 - 4, p.h / 2 - 4); g.strokeStyle = '#1e9c86'; g.lineWidth = 3; g.stroke(); }
    if (['desk', 'lead_desk', 'console'].includes(p.kind)) { g.fillStyle = '#39424f'; g.fillRect(-9, -p.h / 2 + 4, 18, 5); }
    g.restore();
  }
  g.restore();
  g.lineCap = 'butt';
  for (const q of L.windows || []) { g.lineWidth = 9; g.strokeStyle = '#f4fbff'; g.beginPath(); g.moveTo(...q.a); g.lineTo(...q.b); g.stroke(); g.lineWidth = 2.4; g.strokeStyle = '#5fa9cf'; g.stroke(); }
  for (const q of L.glass) { g.lineWidth = 5; g.strokeStyle = '#7cc4e6'; g.beginPath(); g.moveTo(...q.a); g.lineTo(...q.b); g.stroke(); }
  for (const d of L.doors) {
    const c = d.kind === 'vault' ? '#c98a12' : d.lock === 'key' ? '#c98a12' : d.lock === 'alarm' ? '#c0392b' : '#4d5a6b', [ax, ay] = d.a, [bx, by] = d.b;
    g.strokeStyle = c; g.lineWidth = d.kind === 'vault' ? 11 : 5; g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke();
    if (d.kind === 'swing') { const a = Math.atan2(by - ay, bx - ax), l = Math.hypot(bx - ax, by - ay); g.lineWidth = 1.2; g.strokeStyle = 'rgba(60,70,84,.55)'; g.beginPath(); g.moveTo(ax, ay); g.arc(ax, ay, l, a, a + 1.35); g.closePath(); g.stroke(); }
  }
  for (const e of L.exits) { g.fillStyle = '#2d9a5b'; g.save(); g.translate(e.x, e.y); g.rotate(e.facing ?? 0); g.beginPath(); g.moveTo(34, 0); g.lineTo(10, -14); g.lineTo(10, -6); g.lineTo(-10, -6); g.lineTo(-10, 6); g.lineTo(10, 6); g.lineTo(10, 14); g.closePath(); g.fill(); g.restore(); }
  for (const c of L.cameras) { g.fillStyle = 'rgba(192,57,43,.10)'; g.beginPath(); g.moveTo(c.x, c.y); g.arc(c.x, c.y, 60, c.facing - 0.5, c.facing + 0.5); g.closePath(); g.fill(); g.fillStyle = '#c0392b'; g.beginPath(); g.arc(c.x, c.y, 5, 0, 7); g.fill(); }
  if (process.env.SPOTS) for (const q of L.spots) { g.fillStyle = '#7a2fd0'; g.beginPath(); g.arc(q.x, q.y, 4, 0, 7); g.fill(); g.strokeStyle = '#7a2fd0'; g.lineWidth = 2; g.beginPath(); g.moveTo(q.x, q.y); g.lineTo(q.x + Math.cos(q.facing) * 13, q.y + Math.sin(q.facing) * 13); g.stroke(); }
  for (const o of L.objectives) {
    g.save(); g.translate(o.x, o.y); const c = { key: '#e0a51d', vault: '#d3421f', loot: '#7d5bd0' }[o.kind], r = o.kind === 'loot' ? 9 : 14;
    g.fillStyle = c; g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); if (o.kind === 'loot') { g.moveTo(0, -r); g.lineTo(r, 0); g.lineTo(0, r); g.lineTo(-r, 0); g.closePath(); } else g.arc(0, 0, r, 0, 7); g.stroke(); g.fill();
    if (o.kind !== 'loot') { g.fillStyle = '#fff'; g.font = 'bold 18px sans-serif'; g.textAlign = 'center'; g.fillText(o.kind === 'key' ? 'K' : 'V', 0, 6.5); }
    g.restore();
  }
  if (labels) { g.textAlign = 'center'; for (const r of L.rooms) if (r.kind !== 'hall') { g.font = `600 ${17}px "DejaVu Sans", sans-serif`; g.lineWidth = 4.5; g.strokeStyle = 'rgba(250,247,240,.92)'; g.lineJoin = 'round'; g.strokeText(r.name, r.x, r.y); g.fillStyle = '#22262d'; g.fillText(r.name, r.x, r.y); } }
  g.restore();
  if (title) { g.textAlign = 'left'; g.fillStyle = '#22262d'; g.font = 'bold 17px "DejaVu Sans", sans-serif'; const t = `${L.name}`; g.fillText(t, x + 12, y + 24); const tw = g.measureText(t).width; g.font = '13px "DejaVu Sans", sans-serif'; g.fillStyle = '#7a7468'; g.fillText(`${L.theme} · seed ${L.seed} · difficulty ${L.difficulty.toFixed(1)}${L.event ? ' · ' + L.event.name : ''}`, x + 24 + tw, y + 24); }
}
if (process.argv[1]?.endsWith('plan.mjs')) {
  const [, , out, spec, cols = '1', cw = '1700', lab = '1'] = process.argv, list = spec.split(',').map((q) => { const [s, d, t] = q.split(':'); try { return generateLevel(+s, +(d || 3), t || undefined); } catch (e) { console.log(q, e.stack.split('\n').slice(0, 3).join('\n')); return null; } });
  const C = +cols, W = +cw, ratio = +(process.env.RATIO || 0.66), H = Math.round(W * ratio), rows = Math.ceil(list.length / C), cv = createCanvas(W * C, H * rows), g = cv.getContext('2d');
  g.fillStyle = '#f4f0e6'; g.fillRect(0, 0, cv.width, cv.height);
  list.forEach((L, i) => { if (L) draw(g, L, (i % C) * W, Math.floor(i / C) * H, W, H, { labels: lab === '1' }); });
  writeFileSync(out, cv.toBuffer('image/png'));
}
