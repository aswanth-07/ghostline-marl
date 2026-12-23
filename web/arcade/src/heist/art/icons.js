// The little marks that float over people and things, drawn dot by dot. Every
// one gets a dark line around it when it is made, so it reads on any floor.
import { hex } from './color.js';

const D = {
  ask: '.#####. ##...## ##...## .....## ....##. ...##.. ...##.. ....... ...##.. ...##..',
  hey: '.###. .###. .###. .###. .###. ..#.. ..#.. ..... .###. .###.',
  note: '...###. ...#..# ...#... ...#... .###... ####... .##....', heart: '.##.##. ####### ####### .#####. ..###.. ...#...',
  star: '..#.. ..#.. ##### .###. ##.##', drop: '..#.. ..#.. .###. ##### ##### .###.', dots: '........ ........ ##.##.## ##.##.##', bulb: '.###. ##### ##### .###. ..... .###. ..#..',
  bolt: '...##. ..##.. .##### ####.. ...##. ..##.. .##...', cup: '..#.#.. .#.#... ....... #####.. ######. #####.# .###.#. .###...', ear: '.###. ##.## #...# ..##. ..#.. #.#.. .#...', eye: '..####.. .##..##. ##.##.## ##.##.## .##..##. ..####..',
  key: '.###... ##.##.. ##.#### ##.##.# .###...', gem: '.#####. ####### .#####. ..###.. ...#...', steps: '.##.... ###.... ###.... .#..##. ....### .##.### .##..#.', voice: '.######. ######## #..##..# ######## .######. .##..... .#......', door: '#####.. #...#.. #.#.### #...#.. #####..', hand: '..#.#.. ..#.#.# #.##### #.##### .###### ..####.',
};
export const ICONS = Object.keys(D);
const kept = new Map();
// An icon as a packed picture: { w, h, px }. fill 0..1 colours it from the foot up.
export function icon(name, color, { fill = 1, dull = '#8d88bc', ink = '#120e2a' } = {}) {
  const key = `${name}|${color}|${fill}|${dull}`; let v = kept.get(key); if (v) return v;
  const rows = D[name].split(' '), w = Math.max(...rows.map((r) => r.length)) + 2, h = rows.length + 2, px = new Uint32Array(w * h), on = (x, y) => rows[y - 1]?.[x - 1] === '#', c = hex(color), d = hex(dull), k = hex(ink), cut = h - 1 - Math.round(fill * (h - 2));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (on(x, y)) px[y * w + x] = y >= cut ? c : d; else { let near = false; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) if (on(x + a, y + b)) near = true; if (near) px[y * w + x] = k; }
  kept.set(key, v = { w, h, px }); return v;
}
// An arrowhead turned any of sixteen ways, for things past the edge of the picture.
export function arrow(turn, color, ink = '#120e2a') {
  const key = `>${turn}|${color}`; let v = kept.get(key); if (v) return v; const n = 17, px = new Uint32Array(n * n), a = (turn * Math.PI) / 8, c = Math.cos(a), s = Math.sin(a), k = hex(ink), f = hex(color);
  const on = (x, y) => { const X = (x - 8) * c + (y - 8) * s, Y = (y - 8) * c - (x - 8) * s; return X < 5.5 - Math.abs(Y) && X > 1 - Math.abs(Y) && Math.abs(Y) < 6; };
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (on(x, y)) px[y * n + x] = f; else if (on(x - 1, y) || on(x + 1, y) || on(x, y - 1) || on(x, y + 1)) px[y * n + x] = k;
  kept.set(key, v = { w: n, h: n, px }); return v;
}
