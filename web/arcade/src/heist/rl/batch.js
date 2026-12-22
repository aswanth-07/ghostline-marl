// Many games stepped together into packed arrays. The Node worker wraps this for
// Python; a browser page can use it directly to show a wall of games.
import { DEFAULTS, HeistEnv, MASK_SIZE, OBS_SIZE } from './env.js';
import { rng } from '../contract.js';
import { LADDER_TOP } from './tasks.js';

export class HeistBatch {
  constructor({ Sim, bank, envs = 1, seed = 1, rung = 4, buildings = 0, firstBuilding = 1_000_000, seeds = null, ...options }) {
    this.n = envs; this.opt = { ...DEFAULTS, ...options };
    this.envs = Array.from({ length: envs }, () => new HeistEnv({ Sim, bank, ...this.opt }));
    this.obs = new Float32Array(envs * OBS_SIZE); this.reward = new Float32Array(envs); this.cost = new Float32Array(envs);
    this.terminated = new Uint8Array(envs); this.truncated = new Uint8Array(envs); this.mask = new Uint8Array(envs * MASK_SIZE);
    this.rung = new Float32Array(envs).fill(rung); // the rung of each game's NEXT episode
    this.buildings = buildings; this.firstBuilding = firstBuilding; // 0 = a new building every episode, N = the same N buildings
    this.queue = seeds; // a fixed list of { rung, seed } to play once each, for evaluation
    this.random = Array.from({ length: envs }, (_, i) => rng((Math.imul(seed, 0x9e3779b1) ^ Math.imul(i + 1, 0x85ebca6b)) >>> 0));
    this.idle = new Uint8Array(envs);
  }
  nextSetup(i) {
    if (this.queue) return this.queue.shift() || null;
    // Training seeds live in [1e6, 1e9): the validation and test splits below 1e6 are never drawn.
    const R = this.random[i], seed = 1_000_000 + Math.floor(R() * 999_000_000);
    return { rung: Math.min(LADDER_TOP, this.rung[i]), seed, building: this.buildings ? this.firstBuilding + Math.floor(R() * this.buildings) : null };
  }
  _start(i) {
    const s = this.nextSetup(i);
    if (!s) { this.idle[i] = 1; this.obs.fill(0, i * OBS_SIZE, (i + 1) * OBS_SIZE); return; }
    this.envs[i].reset(s); this._see(i);
  }
  _see(i) { this.envs[i].observe(this.obs, i * OBS_SIZE); this.envs[i].mask(this.mask, i * MASK_SIZE); }
  reset(seed = null, setups = null) {
    if (seed !== null) this.random = this.random.map((_, i) => rng((Math.imul(seed, 0x9e3779b1) ^ Math.imul(i + 1, 0x85ebca6b)) >>> 0));
    this.idle.fill(0);
    for (let i = 0; i < this.n; i++) { if (setups?.[i]) { this.envs[i].reset(setups[i]); this._see(i); } else this._start(i); }
  }
  // actions: 3 bytes a game. Finished games restart at once; what they last saw
  // and how they ended come back in `ends`.
  step(actions, ends = []) {
    for (let i = 0; i < this.n; i++) {
      if (this.idle[i]) { this.reward[i] = 0; this.terminated[i] = 0; this.truncated[i] = 0; this.cost[i] = 0; continue; }
      const e = this.envs[i]; this.reward[i] = e.step(actions[i * 3], actions[i * 3 + 1], actions[i * 3 + 2]);
      this.cost[i] = e.cost; this.terminated[i] = e.done ? 1 : 0; this.truncated[i] = e.truncated ? 1 : 0;
      if (e.done || e.truncated) {
        const last = new Float32Array(OBS_SIZE); e.observe(last);
        const end = { env: i, last, info: e.summary() }; if (this.record) end.replay = this.record(e); ends.push(end);
        this._start(i);
      } else this._see(i);
    }
    return ends;
  }
}
