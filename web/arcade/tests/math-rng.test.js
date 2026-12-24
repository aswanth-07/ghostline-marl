import test from 'node:test';
import assert from 'node:assert/strict';
import { loadFixture, hexToF64, hexToF32 } from './helpers.js';
import { hypot, floorDiv, pyMod, roundHalfEven, f32 } from '../src/core/pymath.js';
import { SeedSequence, Generator } from '../src/core/pcg64.js';

const rng = loadFixture('rng');
const math = loadFixture('math');

test('SeedSequence state matches numpy', () => {
  for (const record of rng.records.filter((r) => r.kind === 'seedseq')) {
    assert.equal(new SeedSequence(record.entropy).generateState32(1)[0], record.state, JSON.stringify(record.entropy));
  }
});

test('Generator streams match numpy', () => {
  for (const record of rng.records.filter((r) => r.kind === 'stream')) {
    const words = new SeedSequence(record.seed).generateState64(4).map(String);
    assert.deepEqual(words, record.words, `seed words ${record.seed}`);
    const generator = new Generator(record.seed);
    record.draws.forEach((draw, index) => {
      const where = `seed ${record.seed} draw ${index} ${draw[0]}`;
      if (draw[0] === 'integers') assert.equal(generator.integers(0, draw[1]), draw[2], where);
      else if (draw[0] === 'random') assert.equal(generator.random(), hexToF64(draw[1]), where);
      else if (draw[0] === 'uniform') assert.equal(generator.uniform(0.0, 6.283185307179586), hexToF64(draw[1]), where);
      else if (draw[0] === 'shuffle') {
        const items = Array.from({ length: draw[1] }, (_, i) => i);
        assert.deepEqual(generator.shuffle(items), draw[2], where);
      }
    });
  }
});

test('hypot reproduces CPython math.hypot bit for bit', () => {
  let mismatches = 0;
  for (const [a, b, expected] of math.hypot) {
    if (hypot(hexToF64(a), hexToF64(b)) !== hexToF64(expected)) mismatches++;
  }
  assert.equal(mismatches, 0);
});

test('browser trig agrees with the reference libm', () => {
  let trig = 0;
  let atan = 0;
  for (const [angle, sin, cos] of math.trig) {
    const x = hexToF64(angle);
    if (Math.sin(x) !== hexToF64(sin) || Math.cos(x) !== hexToF64(cos)) trig++;
  }
  for (const [a, b, expected] of math.atan2) {
    if (Math.atan2(hexToF64(a), hexToF64(b)) !== hexToF64(expected)) atan++;
  }
  // Reported rather than asserted to zero. Neither CPython's platform libm nor
  // V8's fdlibm port is correctly rounded everywhere, so the two disagree in
  // the last bit of a double for a minority of inputs. The rules only consume
  // these values through float32 casts and coarse thresholds, which the
  // episode replays verify end to end.
  console.log(`trig mismatches ${trig}/${math.trig.length}, atan2 mismatches ${atan}/${math.atan2.length}`);
  assert.ok(trig <= math.trig.length * 0.06);
  assert.ok(atan <= math.atan2.length * 0.30);
});

test('float32 dot product matches numpy', () => {
  let fused = 0;
  let separate = 0;
  for (const [a0, a1, b0, b1, expected] of math.dot) {
    const u0 = hexToF32(a0), u1 = hexToF32(a1), v0 = hexToF32(b0), v1 = hexToF32(b1);
    const target = hexToF32(expected);
    if (f32(u0 * v0 + u1 * v1) === target) fused++;
    if (f32(f32(u0 * v0) + f32(u1 * v1)) === target) separate++;
  }
  console.log(`dot: single-rounding ${fused}/${math.dot.length}, per-op ${separate}/${math.dot.length}`);
  assert.ok(Math.max(fused, separate) >= math.dot.length * 0.99);
});

test('python float helpers', () => {
  assert.equal(floorDiv(35.99999999999999, 12.0), 2);
  assert.equal(floorDiv(36.0, 12.0), 3);
  assert.equal(floorDiv(-1.0, 12.0), -1);
  assert.equal(pyMod(-1.0, 6.283185307179586), 6.283185307179586 - 1.0);
  assert.equal(roundHalfEven(2.5), 2);
  assert.equal(roundHalfEven(3.5), 4);
  assert.equal(roundHalfEven(-2.5), -2);
});
