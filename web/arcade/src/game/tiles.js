// Pre-rendered facility layer at 2x: room-role floor materials with baked
// ceiling-light pools and set dressing, 3/4 walls (top caps with trims, lit
// front faces, baseboards, floor contact shadows), door frames with hazard
// thresholds, and atlas props. Every decorative choice is seeded from the level
// seed and tile coordinates, so a sector looks identical on every load. All
// dressing is flat floor or wall-face detail: nothing implies an obstacle that
// is not in the grid or the prop list.

import { TILE_DOOR, TILE_SIZE, TILE_WALL } from '../core/config.js';
import { hash2, makeCanvas } from '../engine/draw.js';
import { ROLE_CODES, ROLE_TINTS, rgba } from '../engine/palette.js';
import { sprites } from './sprites.js';

export const TILE_PX = TILE_SIZE;
export const BAKE_SCALE = 2;
export const WALL_CAP = 14;

const T = TILE_SIZE;
const CAP = WALL_CAP;
const TAU = Math.PI * 2;
const HAZARD = 'rgba(217,169,58,0.46)';
// Decal recipe per role: p paper, s scuff, k cup ring, t stain, o oil, d drain, c crack
const DECALS = {
  office: 'ppppsssk', lounge: 'kkssstt', lab: 'dppsst', server: 'ssss', security: 'pppsss',
  vault: 'sss', utility: 'oooddcccss', corridor: 'ssssscckt', extraction: 'sss',
};
const SCREEN_ROLES = new Set(['security', 'server', 'lab', 'office', 'vault']);
const VENT_ROLES = new Set(['server', 'utility', 'corridor', 'lab', 'extraction', 'lounge']);
const RUG_KINDS = new Set(['sofa', 'coffee_table', 'meeting_table']);

function fillPath(ctx, style, draw) {
  ctx.fillStyle = style;
  ctx.beginPath();
  draw();
  ctx.fill();
}

function hazardBand(ctx, x, y, w, h) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = 'rgba(0,0,0,0.30)';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = HAZARD;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  const d = w + h;
  for (let k = -d; k < d; k += 5) {
    ctx.moveTo(x + k, y + h);
    ctx.lineTo(x + k + h, y);
  }
  ctx.stroke();
  ctx.restore();
}

function decal(ctx, type, x, y, a, v) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(a);
  if (type === 'p') {
    ctx.fillStyle = 'rgba(226,232,240,0.20)';
    ctx.fillRect(-3, -4, 6, 8);
    ctx.fillStyle = 'rgba(30,38,50,0.30)';
    ctx.fillRect(-2, -2.5, 4, 0.6);
    ctx.fillRect(-2, -1, 2.6, 0.6);
    ctx.fillRect(-2, 0.5, 4, 0.6);
  } else if (type === 's') {
    ctx.strokeStyle = 'rgba(0,0,0,0.17)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.arc(0, 0, 5 + v * 7, 0, 0.8 + v);
    ctx.stroke();
  } else if (type === 'k') {
    ctx.strokeStyle = 'rgba(40,24,12,0.22)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.arc(0, 0, 2.6, 0, 5.4);
    ctx.stroke();
  } else if (type === 't' || type === 'o') {
    fillPath(ctx, type === 'o' ? 'rgba(6,5,4,0.24)' : 'rgba(0,0,0,0.09)', () => ctx.ellipse(0, 0, 6 + v * 6, 3 + v * 3, 0, 0, TAU));
    if (type === 'o') fillPath(ctx, 'rgba(140,160,190,0.06)', () => ctx.ellipse(-2, -1, 2.5, 1.2, 0, 0, TAU));
  } else if (type === 'd') {
    fillPath(ctx, 'rgba(0,0,0,0.34)', () => ctx.arc(0, 0, 5, 0, TAU));
    ctx.strokeStyle = 'rgba(255,255,255,0.10)';
    ctx.lineWidth = 0.7;
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    for (let g = -3; g <= 3; g += 2) ctx.fillRect(g - 0.3, -3.4, 0.6, 6.8);
  } else if (type === 'c') {
    ctx.strokeStyle = 'rgba(0,0,0,0.24)';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(-9, 0);
    ctx.lineTo(-3, 1.5 - v * 3);
    ctx.lineTo(3, -1);
    ctx.lineTo(9, 1 + v * 2);
    ctx.stroke();
  }
  ctx.restore();
}

function floorTile(ctx, theme, role, tx, ty, rnd) {
  const wx = tx * T;
  const wy = ty * T;
  ctx.fillStyle = theme.floor[role] || theme.floor.corridor;
  ctx.fillRect(wx, wy, T, T);
  const h = rnd(tx, ty, 1);
  if (h > 0.64) {
    ctx.fillStyle = 'rgba(255,255,255,0.024)';
    ctx.fillRect(wx, wy, T, T);
  } else if (h < 0.24) {
    ctx.fillStyle = 'rgba(0,0,0,0.06)';
    ctx.fillRect(wx, wy, T, T);
  }

  if (role === 'office') {
    // Quarter-turned carpet tiles with a fine weave
    for (let q = 0; q < 4; q++) {
      ctx.fillStyle = q === 0 || q === 3 ? 'rgba(255,255,255,0.012)' : 'rgba(0,0,0,0.018)';
      ctx.fillRect(wx + (q & 1) * 16, wy + (q >> 1) * 16, 16, 16);
      ctx.fillStyle = 'rgba(255,255,255,0.018)';
      for (let k = 2; k < 16; k += 4) {
        if (q === 0 || q === 3) ctx.fillRect(wx + (q & 1) * 16, wy + (q >> 1) * 16 + k, 16, 0.7);
        else ctx.fillRect(wx + (q & 1) * 16 + k, wy + (q >> 1) * 16, 0.7, 16);
      }
    }
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    ctx.fillRect(wx, wy, T, 0.6);
    ctx.fillRect(wx, wy, 0.6, T);
  } else if (role === 'lounge') {
    // Staggered timber planks
    for (let row = 0; row < 4; row++) {
      const y = wy + row * 8;
      const r = rnd(tx, ty * 4 + row, 2);
      ctx.fillStyle = r > 0.5 ? 'rgba(255,236,210,0.03)' : 'rgba(0,0,0,0.05)';
      ctx.fillRect(wx, y, T, 8);
      ctx.fillStyle = 'rgba(0,0,0,0.24)';
      ctx.fillRect(wx, y + 7.4, T, 0.6);
      ctx.fillRect(wx + 3 + Math.floor(r * 26), y, 0.7, 7.4);
    }
  } else if (role === 'lab') {
    // 16 px ceramic tiles with grout and a specular corner
    ctx.strokeStyle = 'rgba(215,240,248,0.085)';
    ctx.lineWidth = 0.65;
    for (let q = 0; q < 4; q++) ctx.strokeRect(wx + (q & 1) * 16 + 0.35, wy + (q >> 1) * 16 + 0.35, 15.3, 15.3);
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    ctx.fillRect(wx + 2, wy + 2, 4, 1);
    ctx.fillRect(wx + 18, wy + 18, 4, 1);
  } else if (role === 'server') {
    // Raised perforated data-centre floor and recessed fibre trays
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 0.7;
    ctx.strokeRect(wx + 0.4, wy + 0.4, T - 0.8, T - 0.8);
    ctx.fillStyle = 'rgba(0,0,0,0.20)';
    for (let y = 5; y < 28; y += 6) for (let x = 5; x < 28; x += 6) ctx.fillRect(wx + x, wy + y, 2.2, 2.2);
    if (tx % 3 === 1) {
      ctx.fillStyle = 'rgba(0,0,0,0.34)';
      ctx.fillRect(wx + 12, wy, 8, T);
      ctx.fillStyle = 'rgba(126,196,232,0.26)';
      ctx.fillRect(wx + 14.5, wy, 1.2, T);
      ctx.fillStyle = 'rgba(230,178,76,0.18)';
      ctx.fillRect(wx + 17, wy, 1, T);
    }
  } else if (role === 'vault') {
    // Bolted armour plate with brushed seams
    ctx.strokeStyle = 'rgba(230,178,76,0.12)';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(wx + 0.5, wy + 0.5, T - 1, T - 1);
    ctx.fillStyle = 'rgba(230,178,76,0.24)';
    for (const [x, y] of [[3, 3], [27, 3], [3, 27], [27, 27]]) ctx.fillRect(wx + x, wy + y, 2, 2);
    ctx.fillStyle = 'rgba(255,255,255,0.03)';
    for (let y = 7; y < 26; y += 3) ctx.fillRect(wx + 6, wy + y, 20, 0.6);
  } else if (role === 'security') {
    // Rubber tread tiles with raised studs
    ctx.strokeStyle = 'rgba(0,0,0,0.20)';
    ctx.lineWidth = 0.7;
    ctx.strokeRect(wx + 0.4, wy + 0.4, T - 0.8, T - 0.8);
    ctx.fillStyle = 'rgba(255,255,255,0.035)';
    for (let y = 4; y < T; y += 8) for (let x = 4 + ((y >> 3) & 1) * 4; x < T; x += 8) ctx.fillRect(wx + x, wy + y, 1.6, 1.6);
  } else if (role === 'utility') {
    // Poured concrete with saw-cut joints every two tiles
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    if (tx % 2 === 0) ctx.fillRect(wx, wy, 0.8, T);
    if (ty % 2 === 0) ctx.fillRect(wx, wy, T, 0.8);
  } else if (role === 'extraction') {
    ctx.strokeStyle = 'rgba(82,199,140,0.12)';
    ctx.lineWidth = 0.75;
    ctx.strokeRect(wx + 0.4, wy + 0.4, T - 0.8, T - 0.8);
    ctx.fillStyle = 'rgba(82,199,140,0.08)';
    ctx.fillRect(wx + 2, wy + 2, 4, 1.5);
  } else {
    // Corridor deck plates with expansion joints and occasional floor grates
    ctx.strokeStyle = theme.gridLine;
    ctx.lineWidth = 0.7;
    ctx.strokeRect(wx + 0.35, wy + 0.35, T - 0.7, T - 0.7);
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    ctx.fillRect(wx + 15.5, wy + 2, 1, T - 4);
    if (rnd(tx, ty, 23) > 0.9) {
      ctx.fillStyle = 'rgba(0,0,0,0.40)';
      ctx.fillRect(wx + 6, wy + 7, 20, 18);
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      for (let y = wy + 9; y < wy + 24; y += 3) ctx.fillRect(wx + 8, y, 16, 1.1);
    }
  }

  // Fine aggregate speckle
  for (let k = 0; k < 4; k++) {
    ctx.fillStyle = k & 1 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.10)';
    ctx.fillRect(wx + rnd(tx * 4 + k, ty, 3) * 31, wy + rnd(tx, ty * 4 + k, 4) * 31, 1, 1);
  }
}

// Where each room's name fits on its own clear floor, lowest row first.
function roomSigns(level) {
  const { width: w, height: h } = level.grid;
  const taken = new Set([level.spawn, level.extraction, level.heist.vault.position, ...level.heist.keys.map((t) => t.position)]
    .map((p) => Math.floor(p[1] / T) * w + Math.floor(p[0] / T)));
  for (const p of level.props) for (let y = 0; y < p.height; y++) for (let x = 0; x < p.width; x++) taken.add((p.tileY + y) * w + p.tileX + x);
  return level.rooms.map((r, id) => {
    const need = Math.ceil((r.name.length * 11 + 12) / T);
    for (let y = Math.min(h - 2, r.y + r.height - 1); y > r.y; y--) for (let x = Math.max(1, r.x), run = 0; x < Math.min(w, r.x + r.width); x++) {
      const i = y * w + x;
      run = level.roomOf[i] === id && !taken.has(i) ? run + 1 : 0;
      if (run === need) return { x: (x - need + 1) * T, y: y * T, width: need * T, name: r.name.toUpperCase() };
    }
    return null;
  }).filter(Boolean);
}

// Large layouts use a sliding cache of 16-tile sections. Keep the atlas
// resolution on ordinary views and downsample the cache when zoomed out.
function terrain(level, theme) {
  const side = 16 * T;
  const cache = new Map();
  const twinkles = [];
  const pools = level.rooms.map((r, i) => ({
    x: (r.x + r.width / 2) * T, y: (r.y + r.height / 2) * T,
    r: (r.width - 2) * T * 0.52, phase: hash2(i, 1, level.seed) * TAU,
  }));
  const signs = roomSigns(level);
  const beacons = [...level.heist.keys, level.heist.vault].map((t, i) => ({
    x: t.position[0], y: t.position[1] - 24, phase: i * 1.7,
  }));
  function dispose() {
    for (const tile of cache.values()) tile.canvas.width = 0;
    cache.clear();
  }
  function draw(ctx, view) {
    const margin = 96;
    const x0 = Math.max(0, Math.floor((view.x - margin) / side));
    const y0 = Math.max(0, Math.floor((view.y - margin) / side));
    const x1 = Math.ceil(Math.min(level.worldWidth, view.x + view.w + margin) / side);
    const y1 = Math.ceil(Math.min(level.worldHeight, view.y + view.h + margin) / side);
    const scale = view.w * view.h > 1800000 ? 1 : 1.5;
    twinkles.length = 0;
    for (let row = y0; row < y1; row++) for (let col = x0; col < x1; col++) {
      const x = col * side, y = row * side;
      const id = (row * 256 + col) * 2 + scale;
      let tile = cache.get(id);
      if (!tile) tile = prerenderLevel(level, theme, { x, y, side, scale, signs });
      else cache.delete(id);
      cache.set(id, tile);
      // Two extra world pixels on all sides prevent seams at fractional zoom.
      ctx.drawImage(tile.canvas, x - 2, y - 2, side + 4, side + 4);
      twinkles.push(...tile.twinkles);
    }
    const capacity = Math.max(18, (x1 - x0) * (y1 - y0));
    while (cache.size > capacity) {
      const key = cache.keys().next().value;
      cache.get(key).canvas.width = 0;
      cache.delete(key);
    }
  }
  return { width: level.worldWidth, height: level.worldHeight, twinkles, doors: [], pools, beacons,
    atlasVersion: sprites.loadedCount, draw, dispose };
}

function drawBank(ctx, prop, x, y, w, h, accent) {
  // Large blocking footprints are banks of equipment, never a small sprite
  // floating over an apparently walkable rectangle.
  ctx.fillStyle = '#111923';
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = '#293341';
  ctx.fillRect(x + 2, y + 2, w - 4, h - 7);
  ctx.fillStyle = rgba(accent, 0.55);
  ctx.fillRect(x + 3, y + 2, w - 6, 1.5);
  const cols = Math.ceil(w / (prop.kind === 'server' ? 42 : 88));
  const rows = Math.ceil(h / 66);
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    sprites.drawProp(ctx, prop.kind, x + i * w / cols, y + j * h / rows, w / cols, h / rows);
  }
}

export function prerenderLevel(level, theme, region = null) {
  if (level.heist && !region) return terrain(level, theme);
  const terminals = level.heist ? [...level.heist.keys, level.heist.vault] : level.terminals;
  const { width: w, height: h, cells } = level.grid;
  const seed = level.seed | 0;
  const rnd = (a, b, salt) => hash2(a, b, (seed + salt * 7919) | 0);
  const wall = (tx, ty) => tx < 0 || ty < 0 || tx >= w || ty >= h || cells[ty * w + tx] === TILE_WALL;
  const inWall = (tx, ty) => (tx >= 0 && ty >= 0 && tx < w && ty < h && cells[ty * w + tx] === TILE_WALL ? 1 : 0);
  const open = (tx, ty) => !wall(tx, ty);
  const isDoor = (tx, ty) => tx >= 0 && ty >= 0 && tx < w && ty < h && cells[ty * w + tx] === TILE_DOOR;
  const nearDoor = (tx, ty) => isDoor(tx - 1, ty) || isDoor(tx + 1, ty) || isDoor(tx, ty - 1) || isDoor(tx, ty + 1);

  // Room interior lookup, prop footprints, and tiles reserved for objectives
  const roomOf = level.roomOf || new Int16Array(w * h).fill(-1);
  if (!level.roomOf) level.rooms.forEach((r, i) => {
    for (let y = r.y + 1; y < r.y + r.height - 1; y++) for (let x = r.x + 1; x < r.x + r.width - 1; x++) roomOf[y * w + x] = i;
  });
  const solid = new Uint8Array(w * h);
  for (const p of level.props) {
    if (!p.blocking) continue;
    for (let dy = 0; dy < p.height; dy++) for (let dx = 0; dx < p.width; dx++) solid[(p.tileY + dy) * w + p.tileX + dx] = 1;
  }
  const reserve = (pos) => { solid[Math.floor(pos[1] / T) * w + Math.floor(pos[0] / T)] = 2; };
  for (const t of terminals) reserve(t.position);
  reserve(level.extraction);
  if (level.spawn) reserve(level.spawn);
  const roleAt = (tx, ty) => {
    const r = tx >= 0 && ty >= 0 && tx < w && ty < h ? roomOf[ty * w + tx] : -1;
    return r >= 0 ? level.rooms[r].role : 'corridor';
  };

  const worldW = w * T;
  const worldH = h * T;
  const scale = region?.scale || BAKE_SCALE;
  const [canvas, ctx] = makeCanvas((region ? region.side + 4 : worldW) * scale, (region ? region.side + 4 : worldH) * scale);
  const left = region ? Math.max(0, region.x / T - 2) : 0;
  const right = region ? Math.min(w, (region.x + region.side) / T + 2) : w;
  const topRow = region ? Math.max(0, region.y / T - 2) : 0;
  const bottom = region ? Math.min(h, (region.y + region.side) / T + 2) : h;
  ctx.scale(scale, scale);
  if (region) ctx.translate(2 - region.x, 2 - region.y);
  ctx.imageSmoothingEnabled = true;

  const doors = [];
  const twinkles = [];
  const beacons = [];
  const pools = [];

  // 1. Role floor materials
  for (let ty = topRow; ty < bottom; ty++) {
    for (let tx = left; tx < right; tx++) if (open(tx, ty)) floorTile(ctx, theme, roleAt(tx, ty), tx, ty, rnd);
  }

  // 2. Per-room light, wayfinding, and set dressing
  level.rooms.forEach((r, index) => {
    if (r.x + r.width < left || r.x >= right || r.y + r.height < topRow || r.y >= bottom) return;
    const tint = ROLE_TINTS[r.role] || ROLE_TINTS.corridor;
    const x0 = (r.x + 1) * T;
    const y0 = (r.y + 1) * T;
    const iw = (r.width - 2) * T;
    const ih = (r.height - 2) * T;
    const cx = x0 + iw * 0.5;
    const cy = y0 + ih * 0.5;
    const dim = r.role === 'corridor' ? 0.6 : 1;

    // Ambient falloff toward the corners, then two ceiling-fixture pools
    const vg = ctx.createRadialGradient(cx, cy, ih * 0.3, cx, cy, iw * 0.74);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.22)');
    ctx.fillStyle = vg;
    ctx.fillRect(x0, y0, iw, ih);
    for (const f of [-0.25, 0.25]) {
      const lx = cx + iw * f;
      const g = ctx.createRadialGradient(lx, cy - 8, 4, lx, cy - 8, ih * 0.62);
      g.addColorStop(0, rgba(tint, 0.12 * dim));
      g.addColorStop(0.5, rgba(tint, 0.045 * dim));
      g.addColorStop(1, rgba(tint, 0));
      ctx.fillStyle = g;
      ctx.fillRect(x0, y0, iw, ih);
    }
    pools.push({ x: cx, y: cy, r: iw * 0.52, phase: rnd(index, 1, 5) * TAU });

    const props = level.props.filter((p) => p.tileX > r.x && p.tileX < r.x + r.width - 1 && p.tileY > r.y && p.tileY < r.y + r.height - 1);

    // Rugs under seating groups
    if (r.role === 'lounge' || props.some((p) => p.kind === 'meeting_table')) {
      let ax = Infinity;
      let ay = Infinity;
      let bx = -Infinity;
      let by = -Infinity;
      for (const p of props) {
        if (!RUG_KINDS.has(p.kind)) continue;
        ax = Math.min(ax, p.tileX);
        ay = Math.min(ay, p.tileY);
        bx = Math.max(bx, p.tileX + p.width);
        by = Math.max(by, p.tileY + p.height);
      }
      if (ax < Infinity) {
        const rx = Math.max(x0 + 10, ax * T - 12);
        const ry = Math.max(y0 + 10, ay * T - 10);
        const rw = Math.min(x0 + iw - 10, bx * T + 12) - rx;
        const rh = Math.min(y0 + ih - 10, by * T + 10) - ry;
        fillPath(ctx, theme.rug, () => ctx.roundRect(rx, ry, rw, rh, 3));
        // Pile weave, a woven border band and a soft lifted edge
        ctx.fillStyle = 'rgba(255,255,255,0.022)';
        for (let fy = ry + 2; fy < ry + rh - 2; fy += 3) ctx.fillRect(rx + 2, fy, rw - 4, 1);
        ctx.strokeStyle = 'rgba(255,255,255,0.07)';
        ctx.lineWidth = 1;
        ctx.strokeRect(rx + 3.5, ry + 3.5, rw - 7, rh - 7);
        ctx.strokeStyle = rgba(tint, 0.11);
        ctx.strokeRect(rx + 6.5, ry + 6.5, rw - 13, rh - 13);
        ctx.strokeStyle = 'rgba(0,0,0,0.22)';
        ctx.strokeRect(rx + 0.5, ry + 0.5, rw - 1, rh - 1);
        ctx.fillStyle = 'rgba(255,255,255,0.10)';
        for (let fy = ry + 3; fy < ry + rh - 2; fy += 3) {
          ctx.fillRect(rx - 2, fy, 2, 1);
          ctx.fillRect(rx + rw, fy, 2, 1);
        }
      }
    }

    // Safety outlines around heavy plant and vault cases
    ctx.strokeStyle = 'rgba(217,169,58,0.22)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    for (const p of props) {
      if (p.kind === 'generator' || p.kind === 'vault_case') ctx.strokeRect(p.tileX * T - 4.5, p.tileY * T - 4.5, p.width * T + 9, p.height * T + 9);
    }

    // Circulation lanes from every doorway toward the room centre
    if (r.role === 'corridor' || r.role === 'utility' || r.role === 'extraction') {
      ctx.strokeStyle = r.role === 'corridor' ? 'rgba(214,224,240,0.075)' : rgba(r.role === 'utility' ? '#D9A93A' : '#52C78C', 0.11);
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 7]);
      for (const d of level.doors) {
        if (d.roomA !== index && d.roomB !== index) continue;
        const dx = (d.tile[0] + 0.5) * T;
        const dy = (d.tile[1] + 0.5) * T;
        const horizontalWall = d.tile[1] === r.y || d.tile[1] === r.y + r.height - 1;
        ctx.beginPath();
        ctx.moveTo(dx, dy);
        if (horizontalWall) ctx.lineTo(dx, cy);
        else ctx.lineTo(cx, dy);
        ctx.lineTo(cx, cy);
        ctx.stroke();
      }
    }
    ctx.setLineDash([]);

    if (r.role === 'security') {
      ctx.strokeStyle = 'rgba(214,178,184,0.10)';
      ctx.lineWidth = 1;
      ctx.strokeRect(x0 + 10.5, y0 + 10.5, iw - 21, ih - 21);
      ctx.strokeRect(x0 + 13.5, y0 + 13.5, iw - 27, ih - 27);
    }

    // Landing-zone markings around the extraction pad
    if (r.role === 'extraction') {
      const [ex, ey] = level.extraction;
      ctx.strokeStyle = 'rgba(82,199,140,0.16)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.arc(ex, ey, 44, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(82,199,140,0.22)';
      ctx.lineWidth = 2;
      for (let k = 0; k < 4; k++) {
        const a = (k * TAU) / 4;
        const c = Math.cos(a);
        const s = Math.sin(a);
        for (const rr of [56, 64]) {
          ctx.beginPath();
          ctx.moveTo(ex + c * rr - s * 6, ey + s * rr + c * 6);
          ctx.lineTo(ex + c * (rr - 6), ey + s * (rr - 6));
          ctx.lineTo(ex + c * rr + s * 6, ey + s * rr - c * 6);
          ctx.stroke();
        }
      }
    }

    // Seeded scuffs, stains, papers, drains, and cracks
    // Each recipe runs one and a half times so larger rooms carry more wear
    const recipe = DECALS[r.role] || 'ss';
    const decals = Math.ceil(recipe.length * 1.5);
    for (let k = 0; k < decals; k++) {
      const tx = r.x + 1 + Math.floor(rnd(index, k, 11) * (r.width - 2));
      const ty = r.y + 1 + Math.floor(rnd(k, index, 12) * (r.height - 2));
      if (solid[ty * w + tx] || nearDoor(tx, ty)) continue;
      decal(ctx, recipe[k % recipe.length], tx * T + 6 + rnd(tx, ty, 13) * 20, ty * T + 6 + rnd(ty, tx, 14) * 20, rnd(tx + k, ty, 15) * Math.PI, rnd(k, tx, 16));
    }

    if (region) return;
    // Floor stencil room code on a clear stretch of the bottom row
    const row = r.y + r.height - 2;
    for (const sx of [r.x + 1, r.x + r.width - 5]) {
      let clear = true;
      for (let x = sx; x < sx + 3; x++) if (solid[row * w + x] || nearDoor(x, row)) clear = false;
      if (!clear) continue;
      const code = `${ROLE_CODES[r.role] || 'RM'}-${String(index + 1).padStart(2, '0')}`;
      ctx.font = '800 15px "JetBrains Mono", ui-monospace, monospace';
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(232,240,252,0.08)';
      ctx.fillText(code, sx * T + 4, row * T + 22);
      ctx.fillRect(sx * T + 4, row * T + 25.5, ctx.measureText(code).width, 1.5);
      break;
    }
  });

  for (const sign of region?.signs || []) {
    if (sign.x > (right + 1) * T || sign.x + sign.width < left * T || sign.y > bottom * T || sign.y < (topRow - 1) * T) continue;
    ctx.font = '800 16px "JetBrains Mono", ui-monospace, monospace';
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(232,240,252,0.13)';
    ctx.fillText(sign.name, sign.x + 6, sign.y + 22);
    ctx.fillRect(sign.x + 6, sign.y + 26, ctx.measureText(sign.name).width, 1.5);
  }

  // 3. Door thresholds, hazard bands on either side, and alarm beacon anchors
  for (let ty = topRow; ty < bottom; ty++) {
    for (let tx = left; tx < right; tx++) {
      if (!isDoor(tx, ty)) continue;
      const wx = tx * T;
      const wy = ty * T;
      const horizontal = wall(tx - 1, ty) || wall(tx + 1, ty);
      doors.push({ tx, ty, orientation: horizontal ? 'h' : 'v', open: 0 });
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.fillRect(wx, wy, T, T);
      ctx.fillStyle = 'rgba(255,255,255,0.05)';
      for (let k = 6; k < T - 4; k += 5) {
        if (horizontal) ctx.fillRect(wx + 5, wy + k, T - 10, 1);
        else ctx.fillRect(wx + k, wy + 5, 1, T - 10);
      }
      if (horizontal) {
        hazardBand(ctx, wx + 4, wy - 5, T - 8, 4);
        hazardBand(ctx, wx + 4, wy + T + 1, T - 8, 4);
        // Frame: thin header and jamb posts at the cut wall ends
        ctx.fillStyle = theme.wallCap;
        ctx.fillRect(wx, wy, T, 3);
        ctx.fillStyle = theme.wallFace;
        ctx.fillRect(wx, wy + 3, 2.5, T - 3);
        ctx.fillRect(wx + T - 2.5, wy + 3, 2.5, T - 3);
        ctx.fillStyle = theme.wallCrown;
        ctx.fillRect(wx, wy + 3, T, 0.8);
        beacons.push({ x: wx + T * 0.5, y: wy + 2, phase: rnd(tx, ty, 17) * TAU });
      } else {
        hazardBand(ctx, wx - 5, wy + 4, 4, T - 8);
        hazardBand(ctx, wx + T + 1, wy + 4, 4, T - 8);
        ctx.fillStyle = 'rgba(0,0,0,0.30)';
        ctx.fillRect(wx + 11, wy, 1, T);
        ctx.fillRect(wx + 20, wy, 1, T);
        beacons.push({ x: wx + T * 0.5, y: wy - T + CAP + 4, phase: rnd(tx, ty, 17) * TAU });
      }
    }
  }

  // 4. Data cables from each terminal back to the nearest north wall, plus a warm spill
  ctx.lineCap = 'round';
  for (const t of terminals) {
    const [x, y] = t.position;
    const tx = Math.floor(x / T);
    let top = Math.floor(y / T);
    // Run to the first wall or doorway above, never on through a door into the next room
    while (top > 0 && !wall(tx, top - 1) && !isDoor(tx, top - 1)) top -= 1;
    const sway = (rnd(tx, top, 21) - 0.5) * 12;
    const y1 = top * T + 1;
    for (const [style, width] of [['rgba(6,8,12,0.55)', 2.2], [rgba(theme.accent, 0.2), 0.7]]) {
      ctx.strokeStyle = style;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(x + 6, y - 2);
      ctx.quadraticCurveTo(x + 6 + sway, (y + y1) * 0.5, x + 4 + sway * 0.3, y1);
      ctx.stroke();
    }
    const glow = ctx.createRadialGradient(x, y, 4, x, y, 54);
    glow.addColorStop(0, 'rgba(230,178,76,0.15)');
    glow.addColorStop(1, 'rgba(230,178,76,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(x - 54, y - 54, 108, 108);
  }
  ctx.lineCap = 'butt';

  // 5. Contact shadows where floor meets walls
  const shadeN = ctx.createLinearGradient(0, 0, 0, 17);
  shadeN.addColorStop(0, 'rgba(0,0,0,0.46)');
  shadeN.addColorStop(0.25, 'rgba(0,0,0,0.22)');
  shadeN.addColorStop(1, 'rgba(0,0,0,0)');
  const shadeW = ctx.createLinearGradient(0, 0, 10, 0);
  shadeW.addColorStop(0, 'rgba(0,0,0,0.32)');
  shadeW.addColorStop(1, 'rgba(0,0,0,0)');
  const shadeE = ctx.createLinearGradient(T, 0, T - 7, 0);
  shadeE.addColorStop(0, 'rgba(0,0,0,0.20)');
  shadeE.addColorStop(1, 'rgba(0,0,0,0)');
  const shadeS = ctx.createLinearGradient(0, T, 0, T - 5);
  shadeS.addColorStop(0, 'rgba(0,0,0,0.22)');
  shadeS.addColorStop(1, 'rgba(0,0,0,0)');
  for (let ty = topRow; ty < bottom; ty++) {
    for (let tx = left; tx < right; tx++) {
      if (wall(tx, ty) || isDoor(tx, ty)) continue;
      ctx.save();
      ctx.translate(tx * T, ty * T);
      if (wall(tx, ty - 1)) { ctx.fillStyle = shadeN; ctx.fillRect(0, 0, T, 17); }
      if (wall(tx - 1, ty)) { ctx.fillStyle = shadeW; ctx.fillRect(0, 0, 10, T); }
      if (wall(tx + 1, ty)) { ctx.fillStyle = shadeE; ctx.fillRect(T - 7, 0, 7, T); }
      if (wall(tx, ty + 1)) { ctx.fillStyle = shadeS; ctx.fillRect(0, T - 5, T, 5); }
      ctx.restore();
    }
  }

  // 6. 3/4 walls: cap slab with trims, lit front face, baseboard, face dressing
  for (let ty = topRow; ty < bottom; ty++) {
    for (let tx = left; tx < right; tx++) {
      if (!wall(tx, ty)) continue;
      const wx = tx * T;
      const wy = ty * T;
      const S = open(tx, ty + 1);
      const N = open(tx, ty - 1);
      const W = open(tx - 1, ty);
      const E = open(tx + 1, ty);
      const capH = S ? CAP : T;
      ctx.fillStyle = theme.wallCap;
      ctx.fillRect(wx, wy, T, capH);
      if (!(S || N || W || E || open(tx - 1, ty - 1) || open(tx + 1, ty - 1) || open(tx - 1, ty + 1) || open(tx + 1, ty + 1))) {
        ctx.fillStyle = 'rgba(4,6,10,0.40)';
        ctx.fillRect(wx, wy, T, T);
        continue;
      }
      // Pillars only where in-grid wall runs meet, not along the outer boundary
      const walls4 = inWall(tx - 1, ty) + inWall(tx + 1, ty) + inWall(tx, ty - 1) + inWall(tx, ty + 1);
      if (walls4 >= 3) {
        // Structural pillar where wall runs meet
        ctx.fillStyle = 'rgba(255,255,255,0.05)';
        ctx.fillRect(wx + 3, wy + 3, T - 6, capH - 6);
        ctx.fillStyle = 'rgba(255,255,255,0.10)';
        ctx.fillRect(wx + 3, wy + 3, T - 6, 1);
        ctx.fillRect(wx + 3, wy + 3, 1, capH - 6);
        ctx.fillStyle = 'rgba(0,0,0,0.24)';
        ctx.fillRect(wx + 3, wy + capH - 4, T - 6, 1);
        ctx.fillRect(wx + T - 4, wy + 3, 1, capH - 6);
      } else if (rnd(tx, ty, 31) > 0.72) {
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        if (W || E) ctx.fillRect(wx, wy + 15, T, 1);
        else ctx.fillRect(wx + 15, wy, 1, capH);
      }
      ctx.fillStyle = 'rgba(0,0,0,0.20)';
      if (N) ctx.fillRect(wx, wy + 3, T, 1);
      if (W) ctx.fillRect(wx + 3, wy, 1, capH);
      if (E) ctx.fillRect(wx + T - 4, wy, 1, capH);
      if (S) ctx.fillRect(wx, wy + CAP - 3.5, T, 1);
      ctx.fillStyle = theme.wallCrown;
      if (N) ctx.fillRect(wx, wy, T, 1.2);
      if (W) ctx.fillRect(wx, wy, 1.2, capH);
      if (E) ctx.fillRect(wx + T - 1.2, wy, 1.2, capH);
      if (!S) continue;

      const fy = wy + CAP;
      const fh = T - CAP;
      const role = roleAt(tx, ty + 1);
      const tint = ROLE_TINTS[role] || ROLE_TINTS.corridor;
      ctx.fillStyle = theme.wallFace;
      ctx.fillRect(wx, fy, T, fh);
      ctx.fillStyle = theme.wallCrown;
      ctx.fillRect(wx, fy - 0.6, T, 1.2);
      ctx.fillStyle = theme.wallJoint;
      ctx.fillRect(wx, fy + 0.6, T, 1);
      ctx.fillStyle = 'rgba(255,255,255,0.045)';
      ctx.fillRect(wx, fy + 1.6, T, 3.4);
      ctx.fillStyle = 'rgba(0,0,0,0.10)';
      ctx.fillRect(wx, fy + 9, T, fh - 9);
      ctx.fillRect(wx, fy + 12, T, fh - 12);
      ctx.fillStyle = rgba(tint, 0.24);
      ctx.fillRect(wx, fy + 7.2, T, 1.3);
      ctx.fillStyle = 'rgba(0,0,0,0.20)';
      ctx.fillRect(wx, fy + 2, 0.8, fh - 5);
      ctx.fillStyle = 'rgba(0,0,0,0.44)';
      ctx.fillRect(wx, wy + T - 3, T, 3);
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(wx, wy + T - 3, T, 0.7);
      const westFace = wall(tx - 1, ty) && open(tx - 1, ty + 1);
      const eastFace = wall(tx + 1, ty) && open(tx + 1, ty + 1);
      if (!westFace) {
        ctx.fillStyle = 'rgba(255,255,255,0.10)';
        ctx.fillRect(wx, fy, 1, fh);
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        ctx.fillRect(wx + 1, fy, 1.5, fh);
      }
      if (!eastFace) {
        ctx.fillStyle = 'rgba(0,0,0,0.32)';
        ctx.fillRect(wx + T - 2.5, fy, 2.5, fh);
      }

      const fr = rnd(tx, ty, 41);
      if (isDoor(tx - 1, ty) || isDoor(tx + 1, ty)) {
        hazardBand(ctx, isDoor(tx - 1, ty) ? wx + 2.5 : wx + T - 6.5, fy + 2.5, 4, fh - 6);
      } else if (role === 'utility') {
        // Continuous service pipes with brackets
        for (const [py, ph] of [[fy + 3, 2.6], [fy + 9.6, 2]]) {
          ctx.fillStyle = 'rgba(0,0,0,0.38)';
          ctx.fillRect(wx, py, T, ph);
          ctx.fillStyle = 'rgba(255,236,200,0.10)';
          ctx.fillRect(wx, py, T, 0.7);
        }
        if (tx % 2 === 0) {
          ctx.fillStyle = 'rgba(0,0,0,0.5)';
          ctx.fillRect(wx + 14, fy + 2.4, 2, 10);
        }
      } else if ((tx + ty * 3 + seed) % 4 === 1 && westFace && eastFace) {
        // Recessed sconce with a warm pool on the floor below
        ctx.fillStyle = 'rgba(255,242,216,0.65)';
        ctx.fillRect(wx + 11, fy + 4, 10, 2);
        const sg = ctx.createRadialGradient(wx + 16, wy + T + 2, 2, wx + 16, wy + T + 10, 36);
        sg.addColorStop(0, theme.sconce || 'rgba(225,212,185,0.16)');
        sg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = sg;
        ctx.fillRect(wx - 18, wy + T, 68, 46);
      } else if (fr > 0.76 && SCREEN_ROLES.has(role)) {
        // Wall display with a flickering status line and a spill on the floor
        ctx.fillStyle = '#0A0D13';
        ctx.fillRect(wx + 8.5, fy + 2.2, 15, 8.6);
        ctx.fillStyle = rgba(tint, 0.40);
        ctx.fillRect(wx + 9.5, fy + 3.2, 13, 6.6);
        ctx.fillStyle = 'rgba(255,255,255,0.34)';
        ctx.fillRect(wx + 10.5, fy + 4.3, 4 + fr * 6, 0.8);
        ctx.fillRect(wx + 10.5, fy + 6.2, 7 - fr * 3, 0.8);
        const sp = ctx.createRadialGradient(wx + 16, wy + T, 1, wx + 16, wy + T, 22);
        sp.addColorStop(0, rgba(tint, 0.10));
        sp.addColorStop(1, rgba(tint, 0));
        ctx.fillStyle = sp;
        ctx.fillRect(wx - 6, wy + T, 44, 22);
        twinkles.push({ x: wx + 18.5, y: fy + 8, w: 3, h: 1, colorA: tint, colorB: 'rgba(255,255,255,0.10)', period: 0.9 + fr * 1.6, phase: rnd(ty, tx, 43) });
      } else if (fr > 0.6 && VENT_ROLES.has(role)) {
        ctx.fillStyle = 'rgba(0,0,0,0.38)';
        ctx.fillRect(wx + 9, fy + 2.5, 14, 8);
        ctx.fillStyle = 'rgba(255,255,255,0.09)';
        for (let k = 0; k < 4; k++) ctx.fillRect(wx + 10, fy + 3.6 + k * 1.9, 12, 0.8);
      } else if ((role === 'office' || role === 'lab') && fr < 0.34) {
        // Tinted glazing with a diagonal reflection
        ctx.fillStyle = 'rgba(110,165,205,0.22)';
        ctx.fillRect(wx + 4, fy + 2.5, T - 8, 9);
        ctx.strokeStyle = 'rgba(180,220,248,0.26)';
        ctx.lineWidth = 0.7;
        ctx.strokeRect(wx + 4.3, fy + 2.8, T - 8.6, 8.4);
        ctx.strokeStyle = 'rgba(230,245,255,0.18)';
        ctx.beginPath();
        ctx.moveTo(wx + 8, fy + 10.5);
        ctx.lineTo(wx + 14, fy + 3.5);
        ctx.stroke();
      }
    }
  }

  // 7. Atlas props, back to front, with soft occlusion pooled under each footprint
  const sortedProps = [...level.props].sort((a, b) => (a.tileY + a.height) - (b.tileY + b.height));
  for (const prop of sortedProps) {
    if (prop.tileX + prop.width < left || prop.tileX >= right || prop.tileY + prop.height < topRow || prop.tileY >= bottom) continue;
    const px = prop.tileX * T;
    const py = prop.tileY * T;
    const pw = prop.width * T;
    const ph = prop.height * T;
    fillPath(ctx, 'rgba(0,0,0,0.14)', () => ctx.roundRect(px - 2, py + ph * 0.35, pw + 4, ph * 0.65 + 4, 6));
    fillPath(ctx, 'rgba(0,0,0,0.30)', () => ctx.roundRect(px + 2, py + ph - 5, pw - 3, 7, 2));
    if (region) drawBank(ctx, prop, px, py, pw, ph, theme.accent);
    else sprites.drawProp(ctx, prop.kind, px, py, pw, ph);
    if (prop.kind === 'server' || prop.kind === 'console') {
      twinkles.push({
        x: px + Math.round(pw * 0.35),
        y: py + Math.round(ph * 0.36),
        w: 2,
        h: 1.5,
        colorA: theme.accent,
        colorB: 'rgba(255,255,255,0.10)',
        period: 1.1 + rnd(prop.tileX, prop.tileY, 7) * 1.8,
        phase: rnd(prop.tileY, prop.tileX, 3),
      });
    }
  }

  return {
    canvas,
    width: worldW,
    height: worldH,
    twinkles,
    doors,
    beacons,
    pools,
    atlasVersion: sprites.loadedCount,
    draw(ctx) { ctx.drawImage(canvas, 0, 0, worldW, worldH); },
    dispose() { canvas.width = 0; },
  };
}
