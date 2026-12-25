// What would the teacher have said? Nights led by a scripted team, written down
// one question at a time, so that a new network can start from its answers.
//   node src/heist/rl/team/lessons.mjs '{"team":"rule","first":2000000,"nights":100}' > lessons.bin
// One answer in ten is a random one, which shows the teacher moments its own
// nights never reach; what is written down is always what the teacher would do.
// A record: ctx f32[CTX], rows f32[ROWS*ROW], can u8[ROWS], picked u8, 3 bytes of nothing.
import { writeSync } from 'node:fs';
import { rng } from '../../contract.js';
import { HeistEnv } from '../env.js';
import { OBS_SIZE } from '../observe.js';
import { Policy } from '../policy.js';
import { loadGame } from '../source.js';
import { CTX, ROW, ROWS, TeamMind } from './mind.js';
import { TEAMS, runner } from './players.js';

const { team = 'rule', first = 2000000, nights = 100, every = 1, slip = 0.1, runners = ['trained', 'trained', 'expert', 'skilled'], difficulty = [2, 6] } = JSON.parse(process.argv[2] || '{}');
const { Sim, bank } = await loadGame(), env = new HeistEnv({ Sim, bank: bank(4) }), seen = new Float32Array(OBS_SIZE), trained = new Policy((await import('../brain.js')).BRAIN);
const size = (CTX + ROWS * ROW) * 4 + ROWS + 4, record = Buffer.alloc(size), put = (a, at) => { record.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), at); return at + a.byteLength; };
const send = (b) => { for (let at = 0; at < b.length;) { try { at += writeSync(1, b, at, b.length - at); } catch (e) { if (e.code !== 'EAGAIN') throw e; } } };

for (let n = 0; n < nights; n++) {
  const seed = first + n * every, R = rng((seed ^ 0x7ea) >>> 0), teacher = TEAMS[team](seed); env.reset({ rung: 3 + difficulty[0] + R() * (difficulty[1] - difficulty[0]), seed });
  const mind = new TeamMind({ choose(ctx, rows, mask, t, id) {
    const pick = teacher.choose(ctx, rows, mask, t, id); record[put(mask, put(rows, put(ctx, 0)))] = pick; send(record); if (R() >= slip) return pick;
    let k = 0; for (let i = 0; i < ROWS; i++) k += mask[i] ? 1 : 0; let u = Math.floor(R() * k); for (let i = 0; i < ROWS; i++) if (mask[i] && u-- === 0) return i; return pick;
  } }).attach(env.sim);
  const name = runners[n % runners.length], play = name === 'trained' ? () => trained.act(env, R) : runner(name, env, seed, seen), watch = env.onTick; env.onTick = (e) => { if (watch) watch(e); mind.after(); };
  while (!env.done) { if (name !== 'trained') env.observe(seen); const a = play(); env.decide(a[0], a[1], a[2]); while (!env.tick()); env.settle(); } env.onTick = null;
}
