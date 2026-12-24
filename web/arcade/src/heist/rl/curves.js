// e to the x and its S-curve from + - * / alone, for the same reason as
// level/exact.js: browsers may round the last digit of Math.exp differently,
// and an agent that sees another last digit can take another step.
const TURN = Array.from({ length: 16 }, (_, i) => 1 / (i + 1));

export function exp(x) {
  if (x < -700) return 0; if (x > 700) x = 700;
  const k = Math.round(x * 1.4426950408889634), r = x - k * 6.93147180369123816490e-1 - k * 1.90821492927058770002e-10; let s = 1;
  for (let i = 15; i >= 0; i--) s = 1 + s * r * TURN[i];
  for (let n = Math.abs(k), b = k < 0 ? 0.5 : 2; n; n >>= 1, b *= b) if (n & 1) s *= b;
  return s;
}
export const tanh = (x) => { if (x > 20) return 1; if (x < -20) return -1; const e = exp(2 * x); return (e - 1) / (e + 1); };
