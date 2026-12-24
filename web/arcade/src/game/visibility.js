// Exact analytic 2D ray-segment visibility & vision cone engine.
//
// Extracts minimal merged wall/prop boundary segments once per facility and
// casts corner-aware straight-line rays so both enemy vision cones and the
// runner's real-time line-of-sight shadow mask slice cleanly around walls,
// pillars, consoles, and doorways with zero tile blockiness or stepping wobble.

import { TILE_SIZE, TILE_WALL } from '../core/config.js';

const EPS = 0.00045;
const PI = Math.PI;
const TAU = Math.PI * 2;

function wrapAngle(a) {
  let r = a % TAU;
  if (r <= -PI) r += TAU;
  else if (r > PI) r -= TAU;
  return r;
}

// Build merged horizontal & vertical occluder segments and deduplicated
// corner vertices from the simulation's walls and blocking furniture.
export function buildOccluders(sim) {
  const w = sim.width;
  const h = sim.height;
  const cells = sim.level.grid.cells;
  const blocked = sim.blocked;
  const solid = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    if (cells[i] === TILE_WALL || blocked[i] === 1) solid[i] = 1;
  }
  const at = (tx, ty) => (tx < 0 || ty < 0 || tx >= w || ty >= h ? 1 : solid[ty * w + tx]);

  const hSegs = [];
  const vSegs = [];

  // Merge exposed horizontal edges along each grid row y = 0..h
  for (let ty = 0; ty <= h; ty++) {
    let runStart = -1;
    let runSide = 0;
    for (let tx = 0; tx <= w; tx++) {
      const above = ty > 0 && tx < w ? at(tx, ty - 1) : 1;
      const below = ty < h && tx < w ? at(tx, ty) : 1;
      const side = tx < w && above !== below ? (above ? 1 : -1) : 0;
      if (side !== runSide) {
        if (runSide !== 0) hSegs.push([runStart * TILE_SIZE, ty * TILE_SIZE, tx * TILE_SIZE]);
        runStart = tx;
        runSide = side;
      }
    }
  }

  // Merge exposed vertical edges along each grid column x = 0..w
  for (let tx = 0; tx <= w; tx++) {
    let runStart = -1;
    let runSide = 0;
    for (let ty = 0; ty <= h; ty++) {
      const left = tx > 0 && ty < h ? at(tx - 1, ty) : 1;
      const right = tx < w && ty < h ? at(tx, ty) : 1;
      const side = ty < h && left !== right ? (left ? 1 : -1) : 0;
      if (side !== runSide) {
        if (runSide !== 0) vSegs.push([tx * TILE_SIZE, runStart * TILE_SIZE, ty * TILE_SIZE]);
        runStart = ty;
        runSide = side;
      }
    }
  }

  // Outer world boundary segments as a safety guarantee
  const ww = w * TILE_SIZE;
  const wh = h * TILE_SIZE;
  hSegs.push([0, 0, ww], [0, wh, ww]);
  vSegs.push([0, 0, wh], [ww, 0, wh]);

  // Deduplicate unique corner vertices
  const seen = new Set();
  const verts = [];
  const addVert = (x, y) => {
    const key = (x << 14) | y;
    if (!seen.has(key)) {
      seen.add(key);
      verts.push(x, y);
    }
  };
  for (const [x1, y, x2] of hSegs) {
    addVert(x1, y);
    addVert(x2, y);
  }
  for (const [x, y1, y2] of vSegs) {
    addVert(x, y1);
    addVert(x, y2);
  }

  return {
    hSegs,
    vSegs,
    verts: new Float32Array(verts),
    worldWidth: ww,
    worldHeight: wh,
  };
}

// Filter occluders to the local AABB [ox-r, ox+r] x [oy-r, oy+r]
function localSegments(occluders, ox, oy, radius) {
  const minX = ox - radius;
  const maxX = ox + radius;
  const minY = oy - radius;
  const maxY = oy + radius;
  const hLocal = [];
  for (let i = 0; i < occluders.hSegs.length; i++) {
    const seg = occluders.hSegs[i];
    if (seg[1] >= minY && seg[1] <= maxY && seg[2] >= minX && seg[0] <= maxX) hLocal.push(seg);
  }
  const vLocal = [];
  for (let i = 0; i < occluders.vSegs.length; i++) {
    const seg = occluders.vSegs[i];
    if (seg[0] >= minX && seg[0] <= maxX && seg[2] >= minY && seg[1] <= maxY) vLocal.push(seg);
  }
  return [hLocal, vLocal];
}

// Analytic ray intersection against axis-aligned horizontal and vertical segments.
export function castLocalRay(hLocal, vLocal, ox, oy, dx, dy, maxDist) {
  let best = maxDist;
  if (Math.abs(dy) > 1e-8) {
    const invDy = 1 / dy;
    for (let i = 0; i < hLocal.length; i++) {
      const seg = hLocal[i];
      const t = (seg[1] - oy) * invDy;
      if (t > 0.02 && t < best) {
        const ix = ox + dx * t;
        if (ix >= seg[0] - 0.05 && ix <= seg[2] + 0.05) best = t;
      }
    }
  }
  if (Math.abs(dx) > 1e-8) {
    const invDx = 1 / dx;
    for (let i = 0; i < vLocal.length; i++) {
      const seg = vLocal[i];
      const t = (seg[0] - ox) * invDx;
      if (t > 0.02 && t < best) {
        const iy = oy + dy * t;
        if (iy >= seg[1] - 0.05 && iy <= seg[2] + 0.05) best = t;
      }
    }
  }
  return best;
}

// Razor-sharp straight-line enemy/camera vision cone sliced analytically around
// every corner inside the angular span.
export function castVisionCone(occluders, ox, oy, angle, halfAngle, maxDist, arcSamples = 24) {
  const [hLocal, vLocal] = localSegments(occluders, ox, oy, maxDist + 4);
  const relAngles = [-halfAngle, halfAngle];
  for (let i = 1; i < arcSamples; i++) {
    relAngles.push(-halfAngle + (2 * halfAngle * i) / arcSamples);
  }

  const verts = occluders.verts;
  const r2 = (maxDist + 4) * (maxDist + 4);
  for (let i = 0; i < verts.length; i += 2) {
    const dx = verts[i] - ox;
    const dy = verts[i + 1] - oy;
    if (dx * dx + dy * dy > r2) continue;
    const rel = wrapAngle(Math.atan2(dy, dx) - angle);
    if (rel >= -halfAngle - EPS && rel <= halfAngle + EPS) {
      if (rel - EPS > -halfAngle) relAngles.push(rel - EPS);
      if (rel >= -halfAngle && rel <= halfAngle) relAngles.push(rel);
      if (rel + EPS < halfAngle) relAngles.push(rel + EPS);
    }
  }

  relAngles.sort((a, b) => a - b);
  const points = [[ox, oy]];
  let lastRel = -99;
  for (let i = 0; i < relAngles.length; i++) {
    const rel = relAngles[i];
    if (rel - lastRel < 1e-5) continue;
    lastRel = rel;
    const a = angle + rel;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    const dist = castLocalRay(hLocal, vLocal, ox, oy, dx, dy, maxDist);
    points.push([ox + dx * dist, oy + dy * dist]);
  }
  return points;
}

// Smooth, razor-sharp 360-degree straight-line runner visibility polygon.
export function castVisibilityPolygon(occluders, ox, oy, radius, baseSamples = 64) {
  const [hLocal, vLocal] = localSegments(occluders, ox, oy, radius + 4);
  const angles = [];
  for (let i = 0; i < baseSamples; i++) {
    angles.push(-PI + (TAU * i) / baseSamples);
  }

  const verts = occluders.verts;
  const r2 = (radius + 4) * (radius + 4);
  for (let i = 0; i < verts.length; i += 2) {
    const dx = verts[i] - ox;
    const dy = verts[i + 1] - oy;
    if (dx * dx + dy * dy > r2) continue;
    const a = Math.atan2(dy, dx);
    angles.push(wrapAngle(a - EPS), a, wrapAngle(a + EPS));
  }

  angles.sort((a, b) => a - b);
  const points = [];
  let lastA = -99;
  for (let i = 0; i < angles.length; i++) {
    const a = angles[i];
    if (a - lastA < 1e-5) continue;
    lastA = a;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    const dist = castLocalRay(hLocal, vLocal, ox, oy, dx, dy, radius);
    points.push([ox + dx * dist, oy + dy * dist]);
  }
  return points;
}

// Fast analytic point-to-point line-of-sight check for presentation helpers.
export function hasAnalyticLOS(occluders, ox, oy, tx, ty) {
  const dx = tx - ox;
  const dy = ty - oy;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-4) return true;
  const [hLocal, vLocal] = localSegments(occluders, (ox + tx) * 0.5, (oy + ty) * 0.5, dist * 0.5 + 4);
  const hit = castLocalRay(hLocal, vLocal, ox, oy, dx / dist, dy / dist, dist);
  return hit >= dist - 2.0;
}
