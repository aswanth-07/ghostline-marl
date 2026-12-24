// Python and numpy float semantics the released rules depend on.
//
// JavaScript numbers are IEEE doubles, which match Python floats. numpy
// float32 arithmetic is reproduced with Math.fround: for +, -, *, / and sqrt,
// computing in double and rounding once to float32 gives the correctly rounded
// float32 result, because double carries more than 2p + 2 bits of a float32.

export const f32 = Math.fround;

const SPLIT = 134217729; // 2^27 + 1, Veltkamp splitting constant

// Exact product error term (Dekker's TwoProduct); equal to fma(a, b, -a*b).
function productError(a, b, product) {
  let t = SPLIT * a;
  const ah = t - (t - a);
  const al = a - ah;
  t = SPLIT * b;
  const bh = t - (t - b);
  const bl = b - bh;
  return al * bl - (((product - ah * bh) - al * bh) - ah * bl);
}

const scratch = new DataView(new ArrayBuffer(8));

function exponentOf(value) {
  // frexp exponent for a positive normal double.
  scratch.setFloat64(0, value);
  return ((scratch.getUint16(0) >>> 4) & 0x7ff) - 1022;
}

function powerOfTwo(exponent) {
  scratch.setUint32(4, 0);
  scratch.setUint16(0, (exponent + 1023) << 4);
  scratch.setUint16(2, 0);
  return scratch.getFloat64(0);
}

const DBL_MIN = 2.2250738585072014e-308;

// CPython 3.13 math.hypot(x, y): its own correctly-rounded vector norm rather
// than the platform libm hypot.
export function hypot(x, y) {
  x = Math.abs(x);
  y = Math.abs(y);
  if (x === Infinity || y === Infinity) return Infinity;
  if (x !== x || y !== y) return NaN;
  const max = x > y ? x : y;
  if (max === 0) return max;
  if (max < DBL_MIN) {
    return DBL_MIN * hypot(x / DBL_MIN, y / DBL_MIN);
  }
  const maxE = exponentOf(max);
  const scale = powerOfTwo(-maxE);
  let csum = 1.0;
  let frac1 = 0.0;
  let frac2 = 0.0;
  let v = x * scale;
  let hi = v * v;
  let lo = productError(v, v, hi);
  let sum = csum + hi;
  frac2 += hi - (sum - csum);
  csum = sum;
  frac1 += lo;
  v = y * scale;
  hi = v * v;
  lo = productError(v, v, hi);
  sum = csum + hi;
  frac2 += hi - (sum - csum);
  csum = sum;
  frac1 += lo;
  let h = Math.sqrt(csum - 1.0 + (frac1 + frac2));
  hi = -h * h;
  lo = productError(-h, h, hi);
  sum = csum + hi;
  frac2 += hi - (sum - csum);
  csum = sum;
  frac1 += lo;
  const correction = csum - 1.0 + (frac1 + frac2);
  h += correction / (2.0 * h);
  return h / scale;
}

// Python float floor division (float.__floordiv__), including the fmod-based
// correction that differs from Math.floor(a / b) near integer quotients.
export function floorDiv(a, b) {
  let mod = a % b;
  let div = (a - mod) / b;
  if (mod !== 0) {
    if ((b < 0) !== (mod < 0)) {
      mod += b;
      div -= 1.0;
    }
  }
  let floordiv;
  if (div !== 0) {
    floordiv = Math.floor(div);
    if (div - floordiv > 0.5) floordiv += 1.0;
  } else {
    floordiv = 0 * (a / b);
  }
  return floordiv;
}

// Python float modulo: result takes the sign of the divisor.
export function pyMod(a, b) {
  let mod = a % b;
  if (mod !== 0) {
    if ((b < 0) !== (mod < 0)) mod += b;
  } else {
    mod = b < 0 ? -0 : 0;
  }
  return mod;
}

// Python round(x) for floats: half to even.
export function roundHalfEven(x) {
  const floor = Math.floor(x);
  const diff = x - floor;
  if (diff < 0.5) return floor;
  if (diff > 0.5) return floor + 1;
  return floor % 2 === 0 ? floor : floor + 1;
}

export function clamp(value, low, high) {
  return value < low ? low : value > high ? high : value;
}

// Python's built-in min/max over two floats keep the first argument on ties.
export function pyMin(a, b) {
  return b < a ? b : a;
}

export function pyMax(a, b) {
  return b > a ? b : a;
}
