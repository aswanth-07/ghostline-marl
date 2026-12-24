// Colour helpers for the pixel art. A colour is a packed little-endian RGBA
// integer, so painters write straight into a Uint32 view of an image.
export const pack = (r, g, b, a = 255) => ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
export function hex(h) {
  const v = parseInt(h.slice(1), 16);
  return pack((v >> 16) & 255, (v >> 8) & 255, v & 255);
}
export const css = (c) => `rgb(${c & 255},${(c >> 8) & 255},${(c >> 16) & 255})`;
export const rgba = (h, a) => { const c = hex(h); return `rgba(${c & 255},${(c >> 8) & 255},${(c >> 16) & 255},${a})`; };
// A ramp is five tones written as one string: line, shadow, base, light, glint.
export const ramp = (s) => s.split(' ').map((h) => hex(`#${h}`));
export function blend(a, b, t) {
  const m = (s) => Math.round(((a >> s) & 255) + (((b >> s) & 255) - ((a >> s) & 255)) * t);
  return pack(m(0), m(8), m(16));
}
// Ordered dithering: thresholds in 0..1 on a 4x4 cell.
const B4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
export const bayer = (x, y) => (B4[((y & 3) << 2) | (x & 3)] + 0.5) / 16;
// Cheap repeatable noise for materials: one number in 0..1 per lattice point.
export function hash2(x, y, s = 0) {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function noise(x, y, s = 0) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, s), b = hash2(ix + 1, iy, s), c = hash2(ix, iy + 1, s), d = hash2(ix + 1, iy + 1, s);
  return a + (b - a) * u + (c - a + (a - b - c + d) * u) * v;
}
