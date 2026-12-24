// Curves without surprises. Browsers may round the last digit of Math.sin and
// its friends each in their own way, and one digit can move a sofa. These use
// only + - * / and square roots, which every engine rounds alike, so a seed is
// the same building everywhere. The series are the ones from fdlibm.
const HI = [4.63647609000806093515e-1, 7.85398163397448278999e-1, 9.82793723247329054082e-1, 1.57079632679489655800];
const LO = [2.26987774529616870924e-17, 3.06161699786838301793e-17, 1.39033110312309984516e-17, 6.12323399573676603587e-17];
const series = (z, k) => { let s = 0; for (let i = k.length - 1; i >= 0; i--) s = k[i] + z * s; return s; };
const ATAN = [3.33333333333329318027e-1, -1.99999999998764832476e-1, 1.42857142725034663711e-1, -1.11111104054623557880e-1, 9.09088713343650656196e-2, -7.69187620504482999495e-2, 6.66107313738753120669e-2, -5.83357013379057348645e-2, 4.97687799461593236017e-2, -3.65315727442169155270e-2, 1.62858201153657823623e-2];

// The sine of x + quarter turns, for angles of any everyday size.
function wave(x, quarter) {
  const n = Math.round(x * 0.6366197723675814), r = x - n * 1.57079632673412561417, w = n * 6.07710050650619224932e-11, a = r - w, b = r - a - w, z = a * a;
  const k = (((n + quarter) % 4) + 4) % 4;
  let v;
  if (k & 1) {
    const h = 0.5 * z, one = 1 - h;
    v = one + (1 - one - h + (z * z * (4.16666666666666019037e-2 + z * (-1.38888888888741095749e-3 + z * (2.48015872894767294178e-5 + z * (-2.75573143513906633035e-7 + z * (2.08757232129817482790e-9 - z * 1.13596475577881948265e-11))))) - a * b));
  } else {
    const p = z * a, q = 8.33333333332248946124e-3 + z * (-1.98412698298579493134e-4 + z * (2.75573137070700676789e-6 + z * (-2.50507602534068634195e-8 + z * 1.58969099521155010221e-10)));
    v = a - (z * (0.5 * b - p * q) - b + p * 1.66666666666666324348e-1);
  }
  return k & 2 ? -v : v;
}

// Of a number that is not negative.
function atan(x) {
  if (x > 1e17) return HI[3];
  let i = -1;
  if (x >= 2.4375) { i = 3; x = -1 / x; } else if (x >= 1.1875) { i = 2; x = (x - 1.5) / (1 + 1.5 * x); } else if (x >= 0.6875) { i = 1; x = (x - 1) / (x + 1); } else if (x >= 0.4375) { i = 0; x = (2 * x - 1) / (2 + x); }
  const z = x * x, s = x * z * series(z, ATAN);
  return i < 0 ? x - s : HI[i] - (s - LO[i] - x);
}

const sin = (x) => wave(x, 0), cos = (x) => wave(x, 1), hypot = (x, y) => Math.sqrt(x * x + y * y);
function atan2(y, x) {
  if (y === 0) return x > 0 || Object.is(x, 0) ? y : y < 0 || Object.is(y, -0) ? -Math.PI : Math.PI;
  const a = x === 0 ? HI[3] : atan(Math.abs(y / x)), v = x < 0 ? Math.PI - (a - 1.2246467991473531772e-16) : a;
  return y < 0 ? -v : v;
}
function log(x) {
  let k = 0;
  while (x > Math.SQRT2) { x /= 2; k++; }
  while (x < Math.SQRT1_2) { x *= 2; k--; }
  const s = (x - 1) / (x + 1), z = s * s;
  let v = 0;
  for (let i = 21; i > 0; i -= 2) v = v * z + 1 / i;
  return k * Math.LN2 + 2 * s * v;
}
export const Exact = Object.freeze({ sin, cos, hypot, atan2, log, tan: (x) => sin(x) / cos(x), asin: (x) => atan2(x, Math.sqrt((1 - x) * (1 + x))) });

export function segDistance(ax, ay, bx, by, x, y) {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy, t = l ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / l)) : 0;
  return hypot(x - ax - dx * t, y - ay - dy * t);
}
