// Which way could I run? A player reads it off the screen in a blink: that door
// leads somewhere, that corner is a dead end, there is a locker round the bend,
// she would cut me off. This floods the floor from the runner's feet and tells
// it for each of the 8 moves. Only walls, doors, lockers and people the player
// knows of go in.

import { Exact } from '../level/exact.js';
import { exp } from './curves.js';

export const RUN = 240; // how far ahead it looks, in units of walking
const LEAD = 160; // a head start of more than this makes no difference
const near = (d) => exp(-d / 80), sq = (v) => v * v;

export class Ways {
  constructor() { this.n = 0; this.buckets = Array.from({ length: 8 }, () => new Int32Array(8192)); this.size = new Int32Array(8); this.order = new Int32Array(0); this.count = 0; }
  _fit(n) { if (n <= this.n) return; this.n = n; this.mine = this._map(n); this.theirs = this._map(n); this.dir = new Uint8Array(n); this.order = new Int32Array(n); }
  _map(n) { return { d: new Uint16Array(n), stamp: new Int32Array(n), now: 0 }; }

  // Walking distance from the sources, up to `far`, in fifths of a cell. When
  // asked to steer, every cell also learns by which of the 8 moves it is reached.
  _flood(R, map, sources, far, steer, x = 0, y = 0) {
    const { w, lockCells, cell } = R, steps = R.steps(), { d: dist, stamp } = map, now = ++map.now, { buckets, size, dir, locked, order } = this, top = Math.floor((far / cell) * 5);
    const by = [1, w + 1, w, w - 1, -1, -w - 1, -w, 1 - w]; let pending = 0, count = 0;
    for (const s of sources) if (s >= 0) { dist[s] = 0; stamp[s] = now; buckets[0][size[0]++] = s; pending++; }
    for (let d = 0; pending > 0; d++) {
      const i = d & 7, b = buckets[i];
      while (size[i]) {
        const c = b[--size[i]]; pending--; if (dist[c] !== d) continue;
        if (steer) order[count++] = c; if (d >= top) continue;
        const ways = steps[c];
        for (let q = 0; q < 8; q++) {
          if (!(ways & (1 << q))) continue; const m = c + by[q], e = d + (q & 1 ? 7 : 5); if (stamp[m] === now && dist[m] <= e) continue;
          if (lockCells[m] >= 0 && locked[lockCells[m]]) continue; const j = e & 7; if (size[j] >= 8192) continue;
          dist[m] = e; stamp[m] = now; buckets[j][size[j]++] = m; pending++;
          if (steer) dir[m] = e <= 14 ? Math.round(Exact.atan2((((m / w) | 0) + 0.5) * cell - y, (m % w + 0.5) * cell - x) / (Math.PI / 4) + 8) & 7 : dir[c];
        }
      }
    }
    if (steer) this.count = count;
  }
  // The free cell under a spot, or else the closest one to it.
  _cell(R, x, y) {
    const c = R.index(x, y), { open, w, h, cell } = R; if (open[c]) return c; const cx = c % w, cy = (c / w) | 0; let best = -1, bd = Infinity;
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const u = cx + i, v = cy + j; if (u < 0 || v < 0 || u >= w || v >= h || !open[v * w + u]) continue; const d = sq((u + 0.5) * cell - x) + sq((v + 0.5) * cell - y); if (d < bd) { bd = d; best = v * w + u; } }
    return best;
  }
  // Does anything tall stand between two spots? On the grid, doors as they are now.
  _hidden(R, x0, y0, x1, y1) {
    const { w, cell } = R, { blind, blindDoor } = R.tall(), n = Math.ceil(Exact.hypot(x1 - x0, y1 - y0) / (cell * 0.7)), dx = (x1 - x0) / n, dy = (y1 - y0) / n; let x = x0, y = y0;
    for (let i = 1; i < n; i++) { x += dx; y += dy; const c = ((y / cell) | 0) * w + ((x / cell) | 0); if (blind[c] || (blindDoor[c] >= 0 && this.shut[blindDoor[c]])) return true; }
    return false;
  }

  // out: 8 rows of [room to run, cover, hiding place, someone, head start].
  // people: [{ x, y, hunts, guards }], hides: [{ x, y }], locked and shut by door.
  write(out, k, R, x, y, { people, hides, locked, shut }) {
    this._fit(R.w * R.h); this.locked = locked; this.shut = shut; const { mine, theirs, dir, order } = this, { cell, w } = R, unit = cell / 5;
    const s = this._cell(R, x, y); if (s < 0) return;
    dir[s] = 0; this._flood(R, mine, [s], RUN, true, x, y);
    const eyes = people.filter((m) => m.guards && Exact.hypot(m.x - x, m.y - y) < 430).slice(0, 3), after = eyes.filter((m) => m.hunts);
    if (after.length) this._flood(R, theirs, after.map((m) => this._cell(R, m.x, m.y)), RUN + LEAD, false);
    let covered = eyes.length ? 0 : 255, i = 0;
    for (let n = 0; n < this.count; n++) {
      const c = order[n], q = dir[c], o = k + q * 5, d = mine.d[c] * unit; if (d > 0 && d / RUN > out[o]) out[o] = Math.min(1, d / RUN);
      if (d < 24 || i++ % 3) continue; const px = (c % w + 0.5) * cell, py = (((c / w) | 0) + 0.5) * cell;
      if (!(covered & (1 << q))) { let seen = false; for (const m of eyes) if (!this._hidden(R, m.x, m.y, px, py)) { seen = true; break; } if (!seen) { covered |= 1 << q; out[o + 1] = near(d); } }
      if (after.length && d > 60) { const lead = (theirs.stamp[c] === theirs.now ? theirs.d[c] * unit : RUN + LEAD) - d, v = Math.max(0, Math.min(1, lead / LEAD)); if (v > out[o + 4]) out[o + 4] = v; }
    }
    const mark = (px, py, col) => { const c = this._cell(R, px, py); if (c < 0 || mine.stamp[c] !== mine.now) return; const o = k + dir[c] * 5 + col, v = near(mine.d[c] * unit); if (v > out[o]) out[o] = v; };
    for (const h of hides) mark(h.x, h.y, 2); for (const m of people) if (m.guards) mark(m.x, m.y, 3);
  }
}
