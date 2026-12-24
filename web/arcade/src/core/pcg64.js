// numpy.random compatible SeedSequence, PCG64 and the Generator methods the
// level generator uses. Streams are bit-identical to numpy 2.x.

const INIT_A = 0x43b0d7e5;
const MULT_A = 0x931e8875;
const INIT_B = 0x8b51f9dd;
const MULT_B = 0x58f38ded;
const MIX_MULT_L = 0xca01f9dd;
const MIX_MULT_R = 0x4973f715;
const POOL_SIZE = 4;

const MASK32 = 0xffffffffn;
const MASK64 = (1n << 64n) - 1n;
const MASK128 = (1n << 128n) - 1n;
const PCG_MULTIPLIER = (2549297995355413924n << 64n) + 4865540595714422341n;
const DOUBLE_UNIT = 1.0 / 9007199254740992.0;

function intToWords(value) {
  let n = BigInt(value);
  if (n < 0n) throw new RangeError('SeedSequence entropy must be non-negative');
  if (n === 0n) return [0];
  const words = [];
  while (n > 0n) {
    words.push(Number(n & MASK32));
    n >>= 32n;
  }
  return words;
}

function entropyWords(entropy) {
  if (Array.isArray(entropy)) return entropy.flatMap(intToWords);
  return intToWords(entropy);
}

export class SeedSequence {
  constructor(entropy) {
    const words = entropyWords(entropy);
    const pool = new Uint32Array(POOL_SIZE);
    let hashConst = INIT_A;
    const hashmix = (input) => {
      let value = (input ^ hashConst) >>> 0;
      hashConst = Math.imul(hashConst, MULT_A) >>> 0;
      value = Math.imul(value, hashConst) >>> 0;
      return (value ^ (value >>> 16)) >>> 0;
    };
    const mix = (x, y) => {
      const result = (Math.imul(MIX_MULT_L, x) - Math.imul(MIX_MULT_R, y)) >>> 0;
      return (result ^ (result >>> 16)) >>> 0;
    };
    for (let i = 0; i < POOL_SIZE; i++) {
      pool[i] = hashmix(i < words.length ? words[i] : 0);
    }
    for (let source = 0; source < POOL_SIZE; source++) {
      for (let target = 0; target < POOL_SIZE; target++) {
        if (source !== target) pool[target] = mix(pool[target], hashmix(pool[source]));
      }
    }
    for (let source = POOL_SIZE; source < words.length; source++) {
      for (let target = 0; target < POOL_SIZE; target++) {
        pool[target] = mix(pool[target], hashmix(words[source]));
      }
    }
    this.pool = pool;
  }

  // generate_state(n, np.uint32)
  generateState32(count) {
    const out = new Uint32Array(count);
    let hashConst = INIT_B;
    for (let i = 0; i < count; i++) {
      let value = (this.pool[i % POOL_SIZE] ^ hashConst) >>> 0;
      hashConst = Math.imul(hashConst, MULT_B) >>> 0;
      value = Math.imul(value, hashConst) >>> 0;
      out[i] = (value ^ (value >>> 16)) >>> 0;
    }
    return out;
  }

  // generate_state(n, np.uint64) as BigInts (little-endian word pairs).
  generateState64(count) {
    const words = this.generateState32(count * 2);
    const out = [];
    for (let i = 0; i < count; i++) {
      out.push(BigInt(words[2 * i]) | (BigInt(words[2 * i + 1]) << 32n));
    }
    return out;
  }
}

export class PCG64 {
  constructor(seed) {
    const [s0, s1, i0, i1] = new SeedSequence(seed).generateState64(4);
    const initState = (s0 << 64n) | s1;
    const initSeq = (i0 << 64n) | i1;
    this.inc = ((initSeq << 1n) | 1n) & MASK128;
    this.state = 0n;
    this.step();
    this.state = (this.state + initState) & MASK128;
    this.step();
    this.hasUint32 = false;
    this.uinteger = 0;
  }

  step() {
    this.state = (this.state * PCG_MULTIPLIER + this.inc) & MASK128;
  }

  next64() {
    this.step();
    const state = this.state;
    const value = ((state >> 64n) ^ state) & MASK64;
    const rotation = state >> 122n;
    return ((value >> rotation) | (value << ((64n - rotation) & 63n))) & MASK64;
  }

  next32() {
    if (this.hasUint32) {
      this.hasUint32 = false;
      return this.uinteger;
    }
    const next = this.next64();
    this.hasUint32 = true;
    this.uinteger = Number(next >> 32n);
    return Number(next & MASK32);
  }

  nextDouble() {
    return Number(this.next64() >> 11n) * DOUBLE_UNIT;
  }
}

export class Generator {
  constructor(seed) {
    this.bitgen = new PCG64(seed);
  }

  random() {
    return this.bitgen.nextDouble();
  }

  uniform(low, high) {
    return low + (high - low) * this.bitgen.nextDouble();
  }

  // Generator.integers(low, high) for an int64 scalar with high - low <= 2^32.
  integers(low, high) {
    const range = high - 1 - low;
    if (range === 0) return low;
    if (range < 0 || range > 0xffffffff) throw new RangeError('unsupported integer range');
    if (range === 0xffffffff) return low + this.bitgen.next32();
    const exclusive = range + 1;
    const scale = BigInt(exclusive);
    let m = BigInt(this.bitgen.next32()) * scale;
    let leftover = Number(m & MASK32);
    if (leftover < exclusive) {
      const threshold = (0xffffffff - range) % exclusive;
      while (leftover < threshold) {
        m = BigInt(this.bitgen.next32()) * scale;
        leftover = Number(m & MASK32);
      }
    }
    return low + Number(m >> 32n);
  }

  interval(max) {
    if (max === 0) return 0;
    let mask = max;
    mask |= mask >>> 1;
    mask |= mask >>> 2;
    mask |= mask >>> 4;
    mask |= mask >>> 8;
    mask |= mask >>> 16;
    mask >>>= 0;
    let value;
    do {
      value = (this.bitgen.next32() & mask) >>> 0;
    } while (value > max);
    return value;
  }

  shuffle(items) {
    for (let i = items.length - 1; i > 0; i--) {
      const j = this.interval(i);
      const swap = items[i];
      items[i] = items[j];
      items[j] = swap;
    }
    return items;
  }
}
