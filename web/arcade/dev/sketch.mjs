// Films a night as a clean, labelled plan: who is where, what they look at,
// what they think and say. A tool for tuning, not the game's own picture.
//   import { film } from './sketch.mjs'
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
const { createCanvas, GlobalFonts } = createRequire(`${process.env.GHOSTLINE_CANVAS || join(process.cwd(), 'node_modules')}/`)('@napi-rs/canvas');
const F = 'Inter, "DejaVu Sans", sans-serif';
const FLOOR = { terrazzo: '#3d4760', marble: '#49546c', carpet: '#354c70', planks: '#5a4a48', parquet: '#5f4e44', checker: '#40525f', tile: '#3a5a66', concrete: '#3d4353', rubber: '#383e55', grate: '#2e3c52', brass: '#66553a', steel: '#3f4d66', paving: '#375343', grass: '#33593f', soil: '#4d483b', plate: '#3e4658', ice: '#3f6580' };
const FILL = { green: ['plant', 'planter', 'hedge', 'tree', 'palm', 'cactus', 'thicket', 'grow_bed', 'trellis', 'hive'], soft: ['sofa', 'armchair', 'chair', 'stool', 'bench', 'booth', 'seats', 'bed', 'bunk', 'piano'], wood: ['desk', 'lead_desk', 'reception', 'meeting_table', 'table', 'long_table', 'low_table', 'counter', 'island', 'bar', 'side_table', 'workbench', 'bookshelf', 'shelf'], tech: ['rack', 'cooling', 'battery', 'console', 'monitor_wall', 'panel', 'generator', 'screen_wall', 'core_rack', 'printer'], gold: ['pedestal', 'safe', 'deposit_boxes', 'statue', 'plinth', 'display'] };
const COL = { green: '#4c8a5c', soft: '#75607f', wood: '#8a6a4b', tech: '#4a6688', gold: '#c39a45', other: '#626b7d' };
const tone = (k) => COL[Object.keys(FILL).find((q) => FILL[q].includes(k)) || 'other'];
const BODY = { guard: ['#3f6bd8', '#1e2f66'], sentry: ['#7b5be0', '#2f2360'], captain: ['#d8515c', '#5c1d2a'], cleaner: ['#3fb28a', '#d9b48a'], worker: ['#e0a24a', '#5a3b28'] };
const SHIRT = ['#e0a24a', '#d98cb0', '#8ec07c', '#e8d6a8', '#c98a5a', '#9fb8d8'], HAIR = ['#3a2618', '#7a4a24', '#1d1a1c', '#b98a4a', '#5a3b28', '#8a2f22'];
const shade = (hex, k) => { const n = parseInt(hex.slice(1), 16), f = (v) => Math.max(0, Math.min(255, Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k))); return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`; };

const pool = (rgb, k) => { const c = createCanvas(256, 256), g = c.getContext('2d'), q = g.createRadialGradient(128, 128, 0, 128, 128, 128); q.addColorStop(0, `rgba(${rgb},${k})`); q.addColorStop(1, `rgba(${rgb},0)`); g.fillStyle = q; g.fillRect(0, 0, 256, 256); return c; };
const HOLE = pool('0,0,0', 0.85), GLOW = pool('255,214,150', 0.2);

function plate(sim, S) { // the building, drawn once
  const L = sim.level, c = createCanvas(Math.ceil(L.width * S) + 80, Math.ceil(L.height * S) + 80), g = c.getContext('2d'); g.translate(40, 40); g.scale(S, S);
  const path = (loops) => { g.beginPath(); for (const l of loops) { l.forEach(([a, b], i) => (i ? g.lineTo(a, b) : g.moveTo(a, b))); g.closePath(); } };
  g.fillStyle = '#4b5672'; if (L.outline) { g.save(); g.translate(6, 9); g.fillStyle = 'rgba(0,0,0,.45)'; for (const l of L.outline) { path([l]); g.fill(); } g.restore(); g.fillStyle = '#5b6787'; for (const l of L.outline) { path([l]); g.fill(); } } else { g.lineWidth = 16; g.strokeStyle = '#414b64'; g.lineJoin = 'round'; path(L.floor); g.stroke(); }
  g.save(); path(L.floor); g.clip('evenodd'); g.fillStyle = '#2a3142'; g.fillRect(0, 0, L.width, L.height);
  for (const r of L.rooms) {
    path([r.polygon]); g.fillStyle = FLOOR[r.floor] || '#3d4760'; g.fill('evenodd'); g.save(); g.clip('evenodd'); g.strokeStyle = 'rgba(255,255,255,.045)'; g.lineWidth = 1; const x0 = r.x ?? 0, y0 = r.y ?? 0, step = { planks: 14, parquet: 16, checker: 30, tile: 20, paving: 44, grate: 10, marble: 52, terrazzo: 60 }[r.floor];
    if (step) { g.beginPath(); for (let v = -900; v < 900; v += step) { g.moveTo(x0 - 900, y0 + v); g.lineTo(x0 + 900, y0 + v); if (step > 18) { g.moveTo(x0 + v, y0 - 900); g.lineTo(x0 + v, y0 + 900); } } g.stroke(); } g.restore();
  }
  g.strokeStyle = 'rgba(0,0,0,.38)'; g.lineWidth = 15; path(L.floor); g.stroke(); g.restore(); // shade under the walls
  g.lineJoin = 'round'; g.strokeStyle = '#98a6c8'; g.lineWidth = 2.4; path(L.floor); g.stroke();
  for (const w of L.windows || []) { g.strokeStyle = '#7cc4f2'; g.lineWidth = 3; g.beginPath(); g.moveTo(...w.a); g.lineTo(...w.b); g.stroke(); }
  for (const p of [...L.props].sort((a, b) => a.solid - b.solid || a.y - b.y)) {
    g.save(); g.translate(p.x, p.y); g.rotate(p.angle); const col = tone(p.kind), w = p.w, h = p.h;
    if (!p.solid) { g.globalAlpha = p.kind === 'rug' ? 0.35 : 0.8; g.fillStyle = shade(col, -0.15); g.beginPath(); g.roundRect(-w / 2, -h / 2, w, h, 4); g.fill(); g.restore(); continue; }
    g.save(); g.rotate(-p.angle); g.translate(3, 5); g.rotate(p.angle); g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.roundRect(-w / 2, -h / 2, w, h, 5); g.fill(); g.restore();
    const round = p.kind === 'plant' || p.kind === 'tree' || p.kind === 'column'; g.fillStyle = shade(col, p.tall ? -0.35 : -0.1); g.beginPath(); if (round) g.arc(0, 0, w / 2, 0, 7); else g.roundRect(-w / 2, -h / 2, w, h, 4); g.fill();
    g.fillStyle = shade(col, p.tall ? -0.12 : 0.12); g.beginPath(); if (round) g.arc(-1, -1.5, w / 2 - 3, 0, 7); else g.roundRect(-w / 2 + 2, -h / 2 + 2, w - 4, h - 5, 3); g.fill();
    if (p.hide) { g.strokeStyle = '#8ff0d8'; g.lineWidth = 1.4; g.strokeRect(-w / 2 + 3, -h / 2 + 3, w - 6, h - 6); g.beginPath(); g.moveTo(0, -h / 2 + 4); g.lineTo(0, h / 2 - 4); g.stroke(); }
    if (p.kind === 'desk' || p.kind === 'reception' || p.kind === 'lead_desk') { g.fillStyle = '#a9d8ff'; g.globalAlpha = 0.75; g.fillRect(-9, -h / 2 + 5, 18, 3); g.fillStyle = '#e9e4d6'; g.fillRect(w / 2 - 20, -3, 10, 8); } g.restore();
  }
  for (const r of L.rooms) { if (r.kind === 'hall') continue; const x = r.x ?? sim.world.heart[r.id]?.x, y = r.y ?? sim.world.heart[r.id]?.y; g.font = `600 13px ${F}`; g.textAlign = 'center'; g.fillStyle = 'rgba(225,233,250,.42)'; g.fillText(r.name.toUpperCase(), x, y); }
  return c;
}

export async function film(sim, act, out, o = {}) {
  const W = o.w || 1024, H = o.h || 640, fps = 30, S = 1.5, Z = o.zoom || 1.75, speed = o.speed || 1, c = createCanvas(W, H), g = c.getContext('2d'), base = plate(sim, S), L = sim.level;
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(fps), '-i', '-', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-preset', o.preset || 'veryfast', '-crf', String(o.crf || 25), '-movflags', '+faststart', out]);
  ff.stderr.on('data', (d) => process.stderr.write(d)); const closed = new Promise((r) => ff.on('close', r));
  let cam = null, cap = null, capT = 0, frames = 0; const rings = [], pops = [], seen = new Map(); const dim = createCanvas(W, H), dg = dim.getContext('2d');
  const wait = o.from || 0; while (sim.tick < wait * 60 && !sim.done) sim.step(act(sim));
  const end = o.to ? o.to * 60 : Infinity; let tail = 0;
  while (sim.tick < end) {
    for (let k = 0; k < 2 * (typeof speed === 'function' ? speed(sim) : speed); k++) {
      if (sim.done) { tail++; if (tail > 60) break; } else sim.step(act(sim));
      for (const e of sim.done && tail > 1 ? [] : sim.events) {
        if (e.loud > 0.12 && e.type !== 'say' && e.type !== 'step') rings.push({ x: e.x, y: e.y, r: 30 + e.loud * 120, t: 0, c: e.type === 'spot' || e.type === 'alarm_up' || e.type === 'hit' ? '#ff5a5f' : e.type === 'radio' ? '#7cc4f2' : e.id === -1 ? '#4be3c1' : '#f5d06b' });
        if (e.type === 'step' && e.id === -1 && e.loud > 0.1) rings.push({ x: e.x, y: e.y, r: 34, t: 0, c: '#4be3c1', thin: true });
        const words = { key: 'KEY TAKEN', loot: 'LOOT', vault_open: 'VAULT OPEN', near_miss: { locker: 'CLOSE ONE', behind: 'CLOSE ONE', dodge: 'DODGED', burst: 'BURST OUT' }[e.text], hit: 'HIT', escape: 'GONE', caught: 'CAUGHT' }[e.type]; if (words) pops.push({ x: e.x, y: e.y - 40, t: 0, s: words, c: e.type === 'hit' || e.type === 'caught' ? '#ff6b70' : '#ffe08a' });
      }
    }
    if (tail > 60) break;
    const who = o.follow ? o.follow(sim) : sim.player, tx = who.x, ty = who.y; if (!cam) cam = { x: tx, y: ty }; const dx = tx - cam.x, dy = ty - cam.y; cam.x += dx * 0.09; cam.y += dy * 0.09;
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#0d111b'; g.fillRect(0, 0, W, H);
    const ox = W / 2 - cam.x * Z, oy = H / 2 + 20 - cam.y * Z; g.setTransform(Z, 0, 0, Z, ox, oy); g.imageSmoothingEnabled = true; g.drawImage(base, -40 / S, -40 / S, base.width / S, base.height / S);
    const on = (x, y, m = 80) => { const u = x * Z + ox, v = y * Z + oy; return u > -m * Z && v > -m * Z && u < W + m * Z && v < H + m * Z; };
    // darkness, with holes where the lamps are
    dg.setTransform(1, 0, 0, 1, 0, 0); dg.globalCompositeOperation = 'source-over'; dg.clearRect(0, 0, W, H); dg.fillStyle = 'rgba(8,11,24,.26)'; dg.fillRect(0, 0, W, H); dg.setTransform(Z, 0, 0, Z, ox, oy);
    for (const r of L.rooms) if (!sim.roomLit[r.id]) { dg.fillStyle = 'rgba(4,6,20,.30)'; dg.beginPath(); r.polygon.forEach(([a, b], i) => (i ? dg.lineTo(a, b) : dg.moveTo(a, b))); dg.fill(); }
    dg.globalCompositeOperation = 'destination-out'; for (const l of sim.lights) if (l.on && on(l.x, l.y, l.radius)) dg.drawImage(HOLE, l.x - l.radius, l.y - l.radius, l.radius * 2, l.radius * 2);
    g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(dim, 0, 0); g.setTransform(Z, 0, 0, Z, ox, oy);
    for (const l of sim.lights) if (l.on && on(l.x, l.y, l.radius)) g.drawImage(GLOW, l.x - l.radius * 0.8, l.y - l.radius * 0.8, l.radius * 1.6, l.radius * 1.6);
    // doors
    sim.doors.forEach((d, i) => { const m = sim.world.door[i], ux = m.dx / m.l, uy = m.dy / m.l, k = d.open; g.lineCap = 'round'; g.lineWidth = d.lock === 'key' ? 9 : 5; g.strokeStyle = d.lock === 'key' ? (d.locked ? '#d9ad4e' : '#8c743c') : d.locked ? '#ff5a5f' : d.left ? '#ffd166' : '#b9c4dc'; g.beginPath(); if (d.kind === 'swing') { const a = Math.atan2(uy, ux) + k * 1.4; g.moveTo(m.ax, m.ay); g.lineTo(m.ax + Math.cos(a) * m.l, m.ay + Math.sin(a) * m.l); } else { g.moveTo(m.ax, m.ay); g.lineTo(m.ax + ux * m.l * (0.5 - 0.42 * k), m.ay + uy * m.l * (0.5 - 0.42 * k)); g.moveTo(m.ax + m.dx, m.ay + m.dy); g.lineTo(m.ax + ux * m.l * (0.5 + 0.42 * k), m.ay + uy * m.l * (0.5 + 0.42 * k)); } g.stroke(); });
    for (const e of sim.exits) { g.strokeStyle = e.open ? '#57f0a0' : 'rgba(87,240,160,.35)'; g.lineWidth = 2; g.setLineDash([6, 5]); g.beginPath(); g.arc(e.x, e.y, e.radius, 0, 7); g.stroke(); g.setLineDash([]); }
    for (const q of sim.objectives) if (!q.taken) { const b = 1 + 0.12 * Math.sin(sim.tick / 14); g.fillStyle = q.kind === 'key' ? '#ffd166' : q.kind === 'vault' ? '#ff9f43' : '#c792ea'; g.save(); g.translate(q.x, q.y); g.rotate(Math.PI / 4); const s = (q.kind === 'vault' ? 9 : 6) * b; g.shadowColor = g.fillStyle; g.shadowBlur = 14; g.fillRect(-s, -s, s * 2, s * 2); g.restore(); }
    const fan = (x, y, look, half, reach, col) => { g.beginPath(); g.moveTo(x, y); const n = 26; for (let i = 0; i <= n; i++) { const a = look - half + (2 * half * i) / n, cx = Math.cos(a), cy = Math.sin(a); let lo = 0, hi = reach; if (!sim.world.clear(x, y, x + cx * reach, y + cy * reach, sim.shut)) for (let k = 0; k < 7; k++) { const m = (lo + hi) / 2; if (sim.world.clear(x, y, x + cx * m, y + cy * m, sim.shut)) lo = m; else hi = m; } else lo = reach; g.lineTo(x + cx * lo, y + cy * lo); } g.closePath(); const q = g.createRadialGradient(x, y, 6, x, y, reach); q.addColorStop(0, col + '55'); q.addColorStop(1, col + '05'); g.fillStyle = q; g.fill(); };
    for (const k of sim.cameras) if (k.off < sim.tick && on(k.x, k.y, k.range)) { fan(k.x, k.y, k.look, k.cone, k.range, k.lock ? '#ff5a5f' : k.awareness > 0.1 ? '#ffc14d' : '#7cc4f2'); g.fillStyle = '#dfe8ff'; g.beginPath(); g.arc(k.x, k.y, 4, 0, 7); g.fill(); }
    for (const a of sim.actors) if (!a.gone && !a.down && a.hide < 0 && on(a.x, a.y, 260) && a.kind !== 'worker' && a.kind !== 'cleaner') fan(a.x, a.y, a.facing + a.glance, a.fov, a.range * 0.85, a.awareness > 0.95 ? '#ff5a5f' : a.awareness > 0.3 || a.mode === 'notice' || a.mode === 'inspect' || a.mode === 'search' ? '#ffc14d' : '#cfe3ff');
    for (const t of sim.things) { g.fillStyle = t.kind === 'coin' ? '#ffe08a' : '#7cf2e0'; g.beginPath(); g.arc(t.x, t.y - t.z, t.kind === 'coin' ? 3 : 4.5, 0, 7); g.fill(); }
    for (let i = rings.length - 1; i >= 0; i--) { const r = rings[i]; r.t += 1 / (r.thin ? 12 : 22); if (r.t >= 1) { rings.splice(i, 1); continue; } g.strokeStyle = r.c; g.globalAlpha = (1 - r.t) * (r.thin ? 0.35 : 0.7); g.lineWidth = r.thin ? 1 : 2; g.beginPath(); g.arc(r.x, r.y, r.r * (0.2 + 0.8 * r.t), 0, 7); g.stroke(); } g.globalAlpha = 1;
    for (const a of [...sim.actors].sort((p, q) => p.y - q.y)) if (!a.gone && a.hide < 0 && on(a.x, a.y)) person(g, a, sim); if (sim.player.hide < 0) thief(g, sim.player, sim); else { const p = sim.player; g.strokeStyle = '#4be3c1'; g.lineWidth = 2; g.beginPath(); g.arc(p.x, p.y, 16 + Math.sin(sim.tick / 10), 0, 7); g.stroke(); g.fillStyle = '#4be3c1'; g.fillRect(p.x - 6, p.y - 2, 4, 3); g.fillRect(p.x + 2, p.y - 2, 4, 3); }
    // words, in screen space so they stay crisp
    g.setTransform(1, 0, 0, 1, 0, 0); const at = (x, y) => [x * Z + ox, y * Z + oy], used = [];
    const people = sim.actors.filter((a) => !a.gone && a.hide < 0 && on(a.x, a.y, -10)).sort((p, q) => (q.say ? 1 : 0) - (p.say ? 1 : 0));
    for (const a of people) {
      let [x, y] = at(a.x, a.y - 24); g.textAlign = 'center'; const mark = a.down ? null : a.mode === 'pursue' || a.mode === 'strike' || a.mode === 'challenge' || a.mode === 'chase' ? '!' : a.awareness > 0.25 || a.mode === 'notice' || a.mode === 'inspect' || a.mode === 'search' || a.mode === 'respond' ? '?' : null;
      const thought = a.down ? 'out cold' : a.thought || '', tw = 0; y = place(used, x, y, 120, a.say ? 66 : 32); if (a.say) used.push({ x, y: y - 34 });
      g.font = `700 13px ${F}`; label(g, a.name, x, y - 13, '#ffffff'); g.font = `italic 500 12px ${F}`; label(g, thought, x, y + 2, a.mood === 'hunting' || a.mood === 'alarmed' ? '#ff9a9d' : a.mood === 'curious' || a.mood === 'wary' ? '#ffd98a' : a.mood === 'scared' ? '#f3a6ff' : '#b8c6e6');
      if (mark) { const R = 11, my = y - 40 - (a.say ? 34 : 0); g.fillStyle = 'rgba(10,13,24,.8)'; g.beginPath(); g.arc(x, my, R + 3, 0, 7); g.fill(); g.strokeStyle = mark === '!' ? '#ff5a5f' : '#ffc14d'; g.lineWidth = 3.5; g.beginPath(); g.arc(x, my, R, -Math.PI / 2, -Math.PI / 2 + 6.283 * Math.max(0.04, a.awareness)); g.stroke(); g.font = `800 15px ${F}`; g.fillStyle = g.strokeStyle; g.fillText(mark, x, my + 5.5); }
      if (a.say) { g.font = `600 14px ${F}`; const w = g.measureText(a.say).width + 20, by = y - 44; g.fillStyle = '#f7f4ea'; g.beginPath(); g.roundRect(x - w / 2, by - 13, w, 26, 9); g.fill(); g.beginPath(); g.moveTo(x - 6, by + 12); g.lineTo(x + 6, by + 12); g.lineTo(x, by + 20); g.fill(); g.fillStyle = '#1a2033'; g.fillText(a.say, x, by + 5); }
    }
    for (let i = pops.length - 1; i >= 0; i--) { const q = pops[i]; q.t++; if (q.t > 40) { pops.splice(i, 1); continue; } const [x, y] = at(q.x, q.y); g.globalAlpha = Math.min(1, (40 - q.t) / 14); g.font = `800 20px ${F}`; g.textAlign = 'center'; label(g, q.s, x, y - q.t * 0.7, q.c); g.globalAlpha = 1; }
    hud(g, W, H, sim, o); if (o.caption) { const s = o.caption(sim); if (s !== cap) { cap = s; capT = 0; } capT++; if (cap) { g.font = `600 21px ${F}`; const w = g.measureText(cap).width + 44; g.globalAlpha = Math.min(1, capT / 10); g.fillStyle = 'rgba(9,12,22,.86)'; g.beginPath(); g.roundRect(W / 2 - w / 2, H - 74, w, 44, 12); g.fill(); g.fillStyle = '#fff'; g.textAlign = 'center'; g.fillText(cap, W / 2, H - 45); g.globalAlpha = 1; } }
    if (!ff.stdin.write(Buffer.from(c.data()))) await new Promise((r) => ff.stdin.once('drain', r)); frames++; if (o.still && frames === o.still.at) { (await import('node:fs')).writeFileSync(o.still.to, c.toBuffer('image/png')); if (o.still.only) break; }
  }
  ff.stdin.end(); await closed; return frames / fps;
}
function place(used, x, y, w, h) { for (let k = 0; k < 6; k++) { const hit = used.find((u) => Math.abs(u.x - x) < w * 0.8 && Math.abs(u.y - y) < h); if (!hit) break; y = hit.y - h; } used.push({ x, y }); return y; }
function label(g, s, x, y, col) { g.lineJoin = 'round'; g.strokeStyle = 'rgba(8,10,20,.85)'; g.lineWidth = 4; g.strokeText(s, x, y); g.fillStyle = col; g.fillText(s, x, y); }
const foot = (g, u, v, col) => { g.fillStyle = col; g.beginPath(); g.ellipse(u, v, 5.4, 3, 0, 0, 7); g.fill(); };
function person(g, a, sim) {
  const sp = Math.hypot(a.vx, a.vy), t = sim.tick; g.save(); g.translate(a.x, a.y); g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.ellipse(2, 4, 13, 10, 0, 0, 7); g.fill();
  if (a.kind === 'drone') { g.translate(0, -8 + Math.sin(t / 9) * 2); g.strokeStyle = '#9fb0d0'; g.lineWidth = 3; for (const q of [0.785, 2.356]) { g.beginPath(); g.moveTo(-13 * Math.cos(q), -13 * Math.sin(q)); g.lineTo(13 * Math.cos(q), 13 * Math.sin(q)); g.stroke(); } g.fillStyle = 'rgba(200,220,255,.35)'; for (const q of [0.785, 2.356, 3.927, 5.498]) { g.beginPath(); g.arc(13 * Math.cos(q), 13 * Math.sin(q), 6, 0, 7); g.fill(); } g.fillStyle = '#2b3550'; g.beginPath(); g.arc(0, 0, 7, 0, 7); g.fill(); g.fillStyle = a.awareness > 0.5 ? '#ff5a5f' : '#7cf2e0'; g.beginPath(); g.arc(4 * Math.cos(a.facing), 4 * Math.sin(a.facing), 3, 0, 7); g.fill(); g.restore(); return; }
  g.rotate(a.facing); const st = Math.sin(a.stride !== undefined && sp > 8 ? t * (0.12 + sp / 700) + a.id : 0) * Math.min(1, sp / 60);
  if (a.kind === 'hound') { g.fillStyle = '#8a5a34'; g.beginPath(); g.ellipse(0, 0, 14, 6.5, 0, 0, 7); g.fill(); g.strokeStyle = '#6d4526'; g.lineWidth = 3; g.beginPath(); g.moveTo(-13, 0); g.lineTo(-20, Math.sin(t / 5) * 5); g.stroke(); g.fillStyle = '#6d4526'; for (const [u, v] of [[8, 6], [8, -6], [-8, 6], [-8, -6]]) { g.beginPath(); g.arc(u + st * (v > 0 ? 4 : -4), v, 2.6, 0, 7); g.fill(); } g.rotate(a.glance || 0); g.fillStyle = '#9c6a40'; g.beginPath(); g.ellipse(14, 0, 7, 5, 0, 0, 7); g.fill(); g.fillStyle = '#4a2d18'; g.beginPath(); g.ellipse(11, 5, 4, 2, 0.4, 0, 7); g.ellipse(11, -5, 4, 2, -0.4, 0, 7); g.fill(); g.fillStyle = '#1b1210'; g.beginPath(); g.arc(20, 0, 1.8, 0, 7); g.fill(); g.restore(); return; }
  let [body, head] = BODY[a.kind]; if (a.kind === 'worker') { body = SHIRT[a.id % 6]; head = HAIR[(a.id * 5) % 6]; }
  if (a.down) { g.fillStyle = body; g.beginPath(); g.roundRect(-16, -8, 26, 16, 7); g.fill(); g.fillStyle = head; g.beginPath(); g.arc(14, 0, 7, 0, 7); g.fill(); g.restore(); return; }
  foot(g, st * 8, 5, '#1b2032'); foot(g, -st * 8, -5, '#1b2032');
  const pose = a.pose, skin = '#e8b890', arm = (u, v) => { g.strokeStyle = shade(body, -0.2); g.lineWidth = 5.5; g.lineCap = 'round'; g.beginPath(); g.moveTo(0, v > 0 ? 9 : -9); g.lineTo(u, v); g.stroke(); g.fillStyle = skin; g.beginPath(); g.arc(u, v, 2.8, 0, 7); g.fill(); };
  if (pose === 'type' || pose === 'interact') { arm(13, 5 + Math.sin(t / 3) * 1.4); arm(13, -5 - Math.sin(t / 3 + 2) * 1.4); } else if (pose === 'point') { arm(20, 6); arm(4, -11); } else if (pose === 'phone' || pose === 'radio') { arm(6, 7.5); arm(4, -11); } else if (pose === 'drink' || pose === 'smoke') { arm(11 - 4 * Math.max(0, Math.sin(t / 40)), 6); arm(3, -11); if (pose === 'drink') { g.fillStyle = '#fff'; g.beginPath(); g.arc(14 - 4 * Math.max(0, Math.sin(t / 40)), 6, 2.8, 0, 7); g.fill(); } } else if (pose === 'windup') { arm(-9, 13); arm(8, -9); } else if (pose === 'strike') { arm(22, 3); arm(6, -10); } else if (pose === 'startle') { arm(10, 14); arm(10, -14); } else { arm(3 - st * 9, 11); arm(3 + st * 9, -11); }
  if (a.kind === 'guard' || a.kind === 'sentry') { g.fillStyle = '#fff2c4'; g.beginPath(); g.arc(12, 11, 2.4, 0, 7); g.fill(); }
  g.fillStyle = shade(body, -0.25); g.beginPath(); g.ellipse(0, 1, 8.4, 12.6, 0, 0, 7); g.fill(); g.fillStyle = body; g.beginPath(); g.ellipse(0, 0, 7.6, 12, 0, 0, 7); g.fill();
  g.rotate(a.glance || 0); g.fillStyle = skin; g.beginPath(); g.arc(2.5, 0, 6.6, 0, 7); g.fill(); g.fillStyle = head; g.beginPath(); g.arc(0.4, 0, 6.8, 0, 7); g.fill();
  if (a.kind === 'guard' || a.kind === 'sentry' || a.kind === 'captain') { g.fillStyle = shade(head, 0.12); g.beginPath(); g.ellipse(6, 0, 4, 6, 0, -1.57, 1.57); g.fill(); g.fillStyle = '#ffd166'; g.beginPath(); g.arc(3, 0, 1.5, 0, 7); g.fill(); } if (a.kind === 'cleaner' && a.ears < 0.6) { g.strokeStyle = '#ff7eb6'; g.lineWidth = 2.6; g.beginPath(); g.arc(0, 0, 7.4, 1.2, 5.1); g.stroke(); }
  g.restore();
}
function thief(g, p, sim) {
  const sp = Math.hypot(p.vx, p.vy), t = sim.tick; g.save(); g.translate(p.x, p.y); if (p.dash) { g.globalAlpha = 0.25; for (let i = 1; i < 5; i++) { g.fillStyle = '#4be3c1'; g.beginPath(); g.arc(-p.vx * i * 0.018, -p.vy * i * 0.018, 11 - i, 0, 7); g.fill(); } g.globalAlpha = 1; }
  g.fillStyle = 'rgba(0,0,0,.4)'; g.beginPath(); g.ellipse(2, 4, 12, 9, 0, 0, 7); g.fill(); if (p.safe && t % 8 < 4) g.globalAlpha = 0.5; g.rotate(p.facing); const st = Math.sin(t * (p.sneaking ? 0.16 : 0.32)) * Math.min(1, sp / 50); foot(g, st * 8, 4.5, '#0a0d16'); foot(g, -st * 8, -4.5, '#0a0d16'); const k = p.sneaking ? 0.88 : 1; g.scale(k, k);
  g.strokeStyle = '#1c2233'; g.lineWidth = 5; g.lineCap = 'round'; const busy = p.pose === 'hack' || p.pose === 'interact' || p.pose === 'throw'; for (const s of [1, -1]) { g.beginPath(); g.moveTo(0, 8 * s); g.lineTo(busy ? 13 : 4 - st * 8 * s, busy ? 4 * s + Math.sin(t / 4) : 10 * s); g.stroke(); }
  g.fillStyle = '#0f1424'; g.beginPath(); g.ellipse(0, 0, 7, 11, 0, 0, 7); g.fill(); g.strokeStyle = '#4be3c1'; g.lineWidth = 1.6; g.stroke(); g.strokeStyle = '#4be3c1'; g.lineWidth = 4; g.beginPath(); g.moveTo(-3, 3); g.quadraticCurveTo(-10, 5 + Math.sin(t / 6) * 3, -14 - sp / 30, 3 + Math.sin(t / 5) * 4); g.stroke(); g.fillStyle = '#151b2e'; g.beginPath(); g.arc(1, 0, 6.6, 0, 7); g.fill(); g.fillStyle = '#d9fff5'; g.fillRect(4, -3.6, 2.4, 2.4); g.fillRect(4, 1.4, 2.4, 2.4); g.restore();
  if (p.hold > 0) { g.strokeStyle = 'rgba(0,0,0,.5)'; g.lineWidth = 5; g.beginPath(); g.arc(p.x, p.y, 22, 0, 7); g.stroke(); g.strokeStyle = '#ffd166'; g.beginPath(); g.arc(p.x, p.y, 22, -1.57, -1.57 + 6.283 * p.hold); g.stroke(); }
}
function hud(g, W, H, sim, o) {
  const p = sim.player, G = sim.goal; g.textAlign = 'left'; g.font = `800 17px ${F}`; label(g, sim.level.name, 24, 34, '#fff'); g.font = `500 13px ${F}`; const t = Math.floor(G.left), m = 1 + Math.floor((sim.T.shift - G.left) / sim.T.shift * 300); label(g, `${1 + Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')} am   difficulty ${sim.difficulty.toFixed(1)}`, 24, 54, '#aab8d8'); if (o.quiet) return;
  for (let i = 0; i < 3; i++) { g.fillStyle = i < p.health ? '#ff6b70' : 'rgba(255,255,255,.14)'; g.beginPath(); g.arc(32 + i * 20, 76, 6.5, 0, 7); g.fill(); } g.fillStyle = 'rgba(255,255,255,.14)'; g.beginPath(); g.roundRect(96, 71, 110, 10, 5); g.fill(); g.fillStyle = '#4be3c1'; g.beginPath(); g.roundRect(96, 71, Math.max(6, 110 * p.energy), 10, 5); g.fill();
  g.font = `700 14px ${F}`; label(g, G.exit ? 'Get out' : G.keys >= G.need ? 'Open the vault' : `Keys ${G.keys} of ${G.need}`, 24, 106, '#ffd166'); const A = ['Quiet', 'Something is odd', 'They know', 'Lockdown'][sim.alarm.phase], C = ['#8fb0d8', '#ffc14d', '#ff8a5c', '#ff5a5f'][sim.alarm.phase]; g.font = `700 15px ${F}`; g.textAlign = 'right'; label(g, A, W - 24, 34, C);
}
