// The bridge's far side: a Node process that steps a batch of games for Python.
//
// Frames, little-endian, over stdin and stdout. A request is one op byte, a
// uint32 length and the payload. A reply is a uint32 length and the payload.
//   S  step: 3 action bytes a game          -> arrays, then ends
//   T  float32 rung for each game's next episode (no reply)
//   N  float32 rungs: draw a new building for each, ahead of time (no reply)
//   J  JSON { call, ... }                   -> JSON, or arrays for "reset"
// Arrays reply: obs f32[n*OBS] reward f32[n] cost f32[n] terminated u8[n]
// truncated u8[n] mask u8[n*M] advice u8[n*3], uint32 ends, last observations f32[ends*OBS], JSON.
import { readSync, writeSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { HeistBatch } from './batch.js';
import { ACTION_SIZES, ACTS, DEFAULTS, HeistEnv, MASK_SIZE, PACES } from './env.js';
import { LAYOUT, MOVES, OBS_SIZE, describe } from './observe.js';
import { loadGame } from './source.js';
import { loadReplay, saveReplay, replayActions } from './replay.js';
import { DIAL_START, LADDER_TOP, plan } from './tasks.js';

console.log = console.error; // stdout belongs to the protocol
const sleep = new Int32Array(new SharedArrayBuffer(4));
function fill(buf, n) {
  let at = 0;
  while (at < n) {
    try { const k = readSync(0, buf, at, n - at, null); if (k === 0) process.exit(0); at += k; } catch (e) { if (e.code === 'EAGAIN') Atomics.wait(sleep, 0, 0, 0.05); else if (e.code === 'EOF') process.exit(0); else throw e; }
  }
}
function send(buf) { let at = 0; while (at < buf.length) { try { at += writeSync(1, buf, at, buf.length - at); } catch (e) { if (e.code === 'EAGAIN') Atomics.wait(sleep, 0, 0, 0.05); else if (e.code === 'EPIPE') process.exit(0); else throw e; } } }

const head = Buffer.alloc(5); fill(head, 5);
if (head[0] !== 74) throw new Error('the first message must be the JSON configuration');
let body = Buffer.alloc(1 << 16); const grow = (n) => { if (body.length < n) body = Buffer.alloc(n * 2); };
const readBody = (n) => { grow(n); fill(body, n); return body.subarray(0, n); };
const config = JSON.parse(readBody(head.readUInt32LE(1)).toString());
const game = await loadGame(config.game), bank = game.bank(config.bank ?? 48);
const seat = config.teacher ? (await import('./teacher.js')).beside(config.teacher) : null;
let batch = new HeistBatch({ ...config, Sim: game.Sim, bank, seat });
if (config.record) batch.record = (e) => saveReplay(e);
const json = (o) => { const b = Buffer.from(JSON.stringify(o)), h = Buffer.alloc(4); h.writeUInt32LE(b.length); send(Buffer.concat([h, b])); };
json({ game: game.name, node: process.version, obs: OBS_SIZE, layout: LAYOUT, actions: ACTION_SIZES, mask: MASK_SIZE, moves: MOVES, paces: PACES, acts: ACTS, ladder: { top: LADDER_TOP, dial: DIAL_START }, defaults: DEFAULTS });

let reply = Buffer.alloc(0);
function arrays(ends) {
  const n = batch.n, fixed = n * (OBS_SIZE * 4 + 4 + 4 + 1 + 1 + MASK_SIZE + 3), info = Buffer.from(ends.length ? JSON.stringify(ends.map((e) => ({ env: e.env, ...e.info, ...(e.replay ? { replay: e.replay } : {}) }))) : '');
  const size = 4 + fixed + 4 + ends.length * OBS_SIZE * 4 + info.length; if (reply.length < size) reply = Buffer.alloc(size * 2);
  let at = 4; reply.writeUInt32LE(size - 4, 0);
  for (const a of [batch.obs, batch.reward, batch.cost, batch.terminated, batch.truncated, batch.mask, batch.advice]) { new Uint8Array(reply.buffer, reply.byteOffset + at, a.byteLength).set(new Uint8Array(a.buffer)); at += a.byteLength; }
  reply.writeUInt32LE(ends.length, at); at += 4;
  for (const e of ends) { new Uint8Array(reply.buffer, reply.byteOffset + at, e.last.byteLength).set(new Uint8Array(e.last.buffer)); at += e.last.byteLength; }
  info.copy(reply, at); send(reply.subarray(0, size));
}

const calls = {
  reset({ seed = null, setups = null }) { batch.reset(seed, setups); arrays([]); },
  // play a fixed list of episodes once each, for evaluation
  episodes({ list }) { batch.queue = list; batch.reset(); arrays([]); },
  training() { batch.queue = null; json({ ok: true }); },
  options({ options }) { for (const e of batch.envs) Object.assign(e.opt, options); json({ ok: true }); },
  save({ env = 0 }) { json(saveReplay(batch.envs[env])); },
  load({ env = 0, file, upTo = Infinity }) { try { loadReplay(batch.envs[env], file, { upTo: upTo ?? Infinity }); } catch (e) { json({ error: e.message }); return; } batch._see(env); arrays([]); },
  describe({ env = 0 }) { json(describe(batch.obs, env * OBS_SIZE)); },
  summary({ env = 0 }) { json({ ...batch.envs[env].summary(), checksum: batch.envs[env].checksum() }); },
  plan({ setups }) { json(setups.map(plan)); },
  actions({ file }) { json(replayActions(file)); },
  async bots({ bot, list, options = {}, replays = 0 }) {
    const { BOTS } = await import('./bots.js'), { beside } = await import('./teacher.js'), env = new HeistEnv({ Sim: game.Sim, bank, ...DEFAULTS, ...options }), out = [], kept = [];
    for (const setup of list) { env.onTick = null; env.reset(setup); const b = bot === 'expert' ? ((t) => () => t.say())(beside(bot)(env, setup.seed)) : BOTS[bot](setup.seed); while (!env.done && !env.truncated) env.step(...b(env)); out.push(env.summary()); if (kept.length < replays) kept.push(saveReplay(env, { player: bot })); }
    json({ episodes: out, replays: kept });
  },
  async render({ env = 0, width = 640, height = 360, options = {} }) {
    const { renderEnv } = await import('./render-node.mjs'), px = await renderEnv(batch.envs[env], width, height, options), h = Buffer.alloc(4); h.writeUInt32LE(px.length); send(Buffer.concat([h, px]));
  },
  // where the time goes, measured on random play
  profile({ rung = 4, steps = 3000 }) {
    const env = new HeistEnv({ Sim: game.Sim, bank, ...batch.opt }), o = new Float32Array(OBS_SIZE), m = new Uint8Array(MASK_SIZE), t = { reset: 0, step: 0, observe: 0 }; let n = 0, eps = 0, s = 7;
    const rnd = (k) => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 16) % k; }, simStep = game.Sim.prototype.step; let sim = 0;
    const made = bank.made, ms = bank.ms;
    game.Sim.prototype.step = function (i) { const a = performance.now(); simStep.call(this, i); sim += performance.now() - a; };
    while (n < steps) { let a = performance.now(); env.reset({ rung, seed: 5_000_000 + eps++ }); t.reset += performance.now() - a; while (!env.done && n < steps) { a = performance.now(); env.step(...ACTION_SIZES.map(rnd)); const b = performance.now(); env.observe(o); env.mask(m); const c = performance.now(); t.step += b - a; t.observe += c - b; n++; } }
    game.Sim.prototype.step = simStep; // the timer itself costs a little per tick, so sim is a slight over-estimate
    json({ rung, steps: n, episodes: eps, us: { rules: (sim * 1000) / n, observe: (t.observe * 1000) / n, reward_and_goals: ((t.step - sim) * 1000) / n, new_episode: (t.reset * 1000) / n }, buildings: { made: bank.made - made, ms_each: bank.made > made ? (bank.ms - ms) / (bank.made - made) : null } });
  },
};
for (;;) {
  fill(head, 5); const op = head[0], n = head.readUInt32LE(1), data = readBody(n);
  if (op === 83) arrays(batch.step(data));
  else if (op === 84) batch.rung.set(new Float32Array(new Uint8Array(data).buffer));
  else if (op === 78) batch.stock(new Float32Array(new Uint8Array(data).buffer));
  else if (op === 74) { const m = JSON.parse(data.toString()); await calls[m.call](m); }
  else throw new Error(`unknown op ${op}`);
}
