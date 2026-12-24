// Audit the Tactical facilities and probe their difficulty.
//
//   node web/arcade/tools/heist-check.mjs 10000              layouts only
//   node web/arcade/tools/heist-check.mjs 600 40             + 40 Core trials per strategy
//   node web/arcade/tools/heist-check.mjs 600 40 1,2,3,4,5,6 + every sector
//
// The four strategies know the whole map, never hesitate and ignore every
// guard. They compare rules and resources. They are not a player win rate.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { worldToTile } from '../src/core/generation.js';
import { facility, checkFacility } from '../src/game/facilities.js';
import { MAPS } from '../src/game/maps.js';
import { Session } from '../src/game/session.js';

const n = Number(process.argv[2] ?? 10000);
const trials = Number(process.argv[3] ?? 0);
const tiers = (process.argv[4] ?? '6').split(',').map(Number);
const hashes = new Set();
let rerolls = 0, fallbacks = 0;
for (let i = 0; i < n; i++) {
  const tier = 1 + i % 6;
  const seed = (Math.imul(i, 0x9e3779b9) >>> 1);
  const level = facility(seed, tier);
  const label = tier + '/' + seed;
  assert.equal(checkFacility(level), null, label);
  const h = level.heist;
  assert.equal(level.terminals.length, h.design.keys);
  assert.equal(level.guards.length + level.cameras.length + Number(level.responseDrones) <= 12, true);
  assert.equal(h.keys.reduce((sum, t) => sum + t.value, h.vault.value), level.quota);
  if (i < 120) assert.deepEqual(level, facility(seed, tier), label);
  hashes.add(createHash('sha256').update(level.grid.cells).digest('hex'));
  rerolls += Number(level.attempt > 0);
  fallbacks += Number(level.attempt === 8);
}
console.log({ layouts: n, distinctFloors: hashes.size, rerolls, fallbacks });
assert.ok(hashes.size >= 0.98 * n && fallbacks <= 0.01 * n);

const dirs = [[1, 0, 3], [-1, 0, 7], [0, 1, 5], [0, -1, 1]];
function run(seed, tier, mode) {
  const s = new Session({ seed, tier, tactical: true, controller: 'human' });
  const m = s.sim, level = m.level, w = m.width;
  const walk = mode === 'walk';
  let goal, path, fired, lastX, lastY, stuck = 0, first = null, hunted = 0, locked = 0;
  while (!s.done) {
    if (!goal || goal.completed) {
      const targets = m.quotaMet ? [{ position: level.extraction }] : level.terminals.filter(t => !t.completed);
      let [x, y] = worldToTile(m.player);
      const maps = targets.map(t => [t, m.navigationMap(worldToTile(t.position))]);
      const [next, d] = maps.sort((a, b) => a[1][y * w + x] - b[1][y * w + x])[0];
      goal = next;
      path = [];
      fired = false;
      while (d[y * w + x] > 0) {
        const [dx, dy, mv] = dirs.find(([i, j]) => d[(y + j) * w + x + i] === d[y * w + x] - 1);
        x += dx;
        y += dy;
        if (path.at(-1)?.mv === mv) path.pop();
        path.push({ x: 32 * x + 16, y: 32 * y + 16, mv, dx, dy });
      }
    }
    const [x, y] = m.player;
    const delta = p => (p.x - x) * p.dx + (p.y - y) * p.dy;
    while (path.length && delta(path[0]) <= (walk ? 5.7 : 7.5)) path.shift();
    const a = goal.position[0] - x, b = goal.position[1] - y;
    const near = Math.hypot(a, b) <= 36;
    let move = near && !m.quotaMet ? 0 : path[0]?.mv || 0;
    if (!move && !near) move = Math.abs(a) > Math.abs(b) ? (a > 0 ? 3 : 7) : (b > 0 ? 5 : 1);
    const pulse = near && !m.quotaMet && !fired && (mode === 'early' || (mode === 'reserve' && m.hacksCompleted >= level.heist.keys.length - 1));
    if (pulse && m.pulseCharges && m.pulseCooldown <= 0) fired = true;
    if (move && path.length && Math.hypot(x - lastX, y - lastY) < 0.1) stuck++;
    else if (!move || Math.hypot(x - lastX, y - lastY) > 0.5) stuck = 0;
    lastX = x;
    lastY = y;
    if (stuck >= 3) {
      const p = path[0];
      move = p.dx ? (p.y > y ? 5 : 1) : (p.x > x ? 3 : 7);
      stuck = -6;
    }
    s.update(1 / 60, { move, dash: !walk, pulse });
    if (level.guards.some(g => g.mode === 4)) { hunted++; first ??= m.elapsedSeconds; }
    if (m.lockdown) locked++;
  }
  return { ...s.result, first, hunted: hunted / 60, locked: locked / 60 };
}

if (trials) for (const tier of tiers) for (const mode of ['walk', 'dash', 'early', 'reserve']) {
  const results = Array.from({ length: trials }, (_, i) => run(MAPS[tier - 1].seed + 97 * i, tier, mode));
  const wins = results.filter(r => r.success);
  const mean = (rows, key) => (rows.length ? rows.reduce((a, r) => a + (r[key] ?? 0), 0) / rows.length : 0).toFixed(1).padStart(5);
  console.log(`L${tier} ${mode.padEnd(7)} escaped ${String(wins.length).padStart(3)}/${trials} · untouched ${String(wins.filter(r => !r.damage).length).padStart(3)}`
    + ` · damage ${mean(results, 'damage')} · detections ${mean(results, 'detections')} · first chase ${mean(results, 'first')}s`
    + ` · hunted ${mean(results, 'hunted')}s · lockdown ${mean(results, 'locked')}s · run ${mean(wins, 'durationSeconds')}s · escape ${mean(wins, 'escapeSeconds')}s`);
}
