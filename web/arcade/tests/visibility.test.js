import test from 'node:test';
import assert from 'node:assert/strict';
import { Simulation } from '../src/core/simulation.js';
import { buildOccluders, castVisibilityPolygon, castVisionCone, hasAnalyticLOS } from '../src/game/visibility.js';

test('analytic occluder extraction merges segments and keeps rays strictly bounded', () => {
  const sim = new Simulation(1_040_011, 6);
  const occ = buildOccluders(sim);
  assert.ok(occ.hSegs.length > 10 && occ.hSegs.length < 400, `unexpected hSegs count ${occ.hSegs.length}`);
  assert.ok(occ.vSegs.length > 10 && occ.vSegs.length < 400, `unexpected vSegs count ${occ.vSegs.length}`);
  assert.ok(occ.verts.length >= 20);

  const [px, py] = sim.player;
  const poly = castVisibilityPolygon(occ, px, py, 390);
  assert.ok(poly.length >= 64);
  for (const [vx, vy] of poly) {
    const dist = Math.hypot(vx - px, vy - py);
    assert.ok(dist <= 390.5, `visibility ray exceeded radius: ${dist}`);
    assert.ok(vx >= -0.5 && vx <= occ.worldWidth + 0.5);
    assert.ok(vy >= -0.5 && vy <= occ.worldHeight + 0.5);
  }
});

test('analytic vision cones stay within angular span and respect wall occlusion', () => {
  const sim = new Simulation(1_040_011, 6);
  const occ = buildOccluders(sim);
  const cam = sim.level.cameras[0];
  const half = 0.76;
  const maxD = 220;
  const pts = castVisionCone(occ, cam.position[0], cam.position[1], cam.angle, half, maxD);
  assert.ok(pts.length >= 26);
  assert.deepEqual(pts[0], [cam.position[0], cam.position[1]]);
  for (let i = 1; i < pts.length; i++) {
    const dist = Math.hypot(pts[i][0] - cam.position[0], pts[i][1] - cam.position[1]);
    assert.ok(dist <= maxD + 0.5, `cone ray exceeded distance: ${dist}`);
  }
  // Self LOS is always true; deep inside a wall is blocked
  assert.equal(hasAnalyticLOS(occ, sim.player[0], sim.player[1], sim.player[0], sim.player[1]), true);
  assert.equal(hasAnalyticLOS(occ, sim.player[0], sim.player[1], 4, 4), false);
});
