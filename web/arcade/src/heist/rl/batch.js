// Many games stepped together into packed arrays. The Node worker wraps this for
// Python; a browser page can use it directly to show a wall of games.
import { DEFAULTS, HeistEnv, MASK_SIZE } from './env.js';
import { OBS_SIZE } from './observe.js';
import { rng } from '../contract.js';
import { LADDER_TOP, plan } from './tasks.js';

export class HeistBatch {
  constructor({ Sim, bank, envs = 1, seed = 1, rung = 4, fresh = 0.15, buildings = 0, firstBuilding = 1_000_000, seeds = null, seat = null, ...options }) {
    this.n = envs; this.Sim = Sim; this.bank = bank; this.opt = { ...DEFAULTS, ...options };
    this.envs = Array.from({ length: envs }, () => new HeistEnv({ Sim, bank, ...this.opt }));
    this.obs = new Float32Array(envs * OBS_SIZE); this.reward = new Float32Array(envs); this.cost = new Float32Array(envs);
    this.terminated = new Uint8Array(envs); this.truncated = new Uint8Array(envs); this.mask = new Uint8Array(envs * MASK_SIZE);
    this.advice = new Uint8Array(envs * 3).fill(255); this.seat = seat; // what the skilled player beside each game would press now; 255 = nobody there
    this.rung = new Float32Array(envs).fill(rung); // the rung of each game's NEXT episode
    // Drawing a building costs as much as playing a minute in it, so most episodes
    // are another night in one drawn lately: other people, other habits, another
    // start. `fresh` is the share that opens in a building never seen before;
    // 1 = always. buildings: N trains on N buildings only, to study how agents generalise.
    this.fresh = fresh; this.buildings = buildings; this.firstBuilding = firstBuilding; this.lately = []; this.keep = Math.max(8, bank.size - 8);
    this.queue = seeds; // a fixed list of { rung, seed } to play once each, for evaluation
    this.random = Array.from({ length: envs }, (_, i) => rng((Math.imul(seed, 0x9e3779b1) ^ Math.imul(i + 1, 0x85ebca6b)) >>> 0));
    this.idle = new Uint8Array(envs);
  }
  nextSetup(i) {
    if (this.queue) return this.queue.shift() || null;
    // Training seeds live in [1e6, 1e9): the validation and test splits below 1e6 are never drawn.
    const R = this.random[i], seed = 1_000_000 + Math.floor(R() * 999_000_000), rung = Math.min(LADDER_TOP, this.rung[i]);
    return { rung, seed, building: this._building(R, plan({ rung, seed }).difficulty, seed) };
  }
  _building(R, difficulty, seed) {
    const pick = R(), choose = R();
    if (this.buildings) return { seed: this.firstBuilding + Math.floor(choose * this.buildings), difficulty: Math.round(difficulty * 2) / 2 };
    if (pick >= this.fresh) { const near = this.lately.filter((b) => Math.abs(b.difficulty - difficulty) <= 0.3); if (near.length >= 4) return near[Math.floor(choose * near.length)]; }
    return this._draw(seed, difficulty);
  }
  _draw(seed, difficulty) { const b = { seed, difficulty: Math.round(difficulty * 1000) / 1000 }; this.lately.push(b); if (this.lately.length > this.keep) this.lately.shift(); return b; }
  // Draw new buildings ahead of time, one per rung given, for episodes still to
  // come. A learner calls this while it is busy, so nobody waits for a building;
  // the oldest make room. Costs nothing in repeatability: it draws by count, not by time.
  stock(rungs) {
    if (this.buildings) return; this.dealer ??= this.random[0].fork('stock');
    for (const rung of rungs) {
      const seed = 1_000_000 + Math.floor(this.dealer() * 999_000_000), b = this._draw(seed, plan({ rung, seed }).difficulty), { level } = this.bank.get(b.seed, b.difficulty);
      new this.Sim(level, { difficulty: b.difficulty, seed: 1 }); // so that the rules' own map of the building is ready too
    }
  }
  _start(i) {
    const s = this.nextSetup(i);
    if (!s) { this.idle[i] = 1; this.obs.fill(0, i * OBS_SIZE, (i + 1) * OBS_SIZE); return; }
    this._open(i, s);
  }
  _open(i, setup) {
    const e = this.envs[i]; e.reset(setup);
    if (this.seat) e.teacher = this.seat(e, setup.seed);
    this._see(i);
  }
  _see(i) { const e = this.envs[i]; e.observe(this.obs, i * OBS_SIZE); e.mask(this.mask, i * MASK_SIZE); if (e.teacher) this.advice.set(e.teacher.say(this.obs.subarray(i * OBS_SIZE, (i + 1) * OBS_SIZE)), i * 3); }
  reset(seed = null, setups = null) {
    if (seed !== null) { this.lately = []; this.dealer = null; }
    if (seed !== null) this.random = this.random.map((_, i) => rng((Math.imul(seed, 0x9e3779b1) ^ Math.imul(i + 1, 0x85ebca6b)) >>> 0));
    this.idle.fill(0);
    for (let i = 0; i < this.n; i++) { if (setups?.[i]) this._open(i, setups[i]); else this._start(i); }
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
