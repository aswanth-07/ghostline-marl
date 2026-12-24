import test from 'node:test';
import assert from 'node:assert/strict';
import { loadFixture, sha256 } from './helpers.js';
import { canonicalLevel } from './canonical.js';
import { LevelGenerator } from '../src/core/generation.js';

const fixture = loadFixture('levels');

test('detailed levels match Python line for line', () => {
  const generator = new LevelGenerator();
  for (const { seed, tier, text } of fixture.detail) {
    const produced = canonicalLevel(generator.generate(seed, tier)).split('\n');
    const expected = text.split('\n');
    for (let i = 0; i < Math.max(produced.length, expected.length); i++) {
      assert.equal(produced[i], expected[i], `seed ${seed} tier ${tier} line ${i}`);
    }
  }
});

test('level digests match Python for every recorded seed', () => {
  const generator = new LevelGenerator();
  const failures = [];
  for (const [seed, tier, digest] of fixture.digests) {
    const produced = sha256(canonicalLevel(generator.generate(seed, tier)));
    if (produced !== digest) failures.push(`${seed}/${tier}`);
  }
  assert.deepEqual(failures, [], `${failures.length} of ${fixture.digests.length} levels differ`);
});
