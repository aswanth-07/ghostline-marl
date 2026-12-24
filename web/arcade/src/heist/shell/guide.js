// Where to go next, worked out for the person at the screen: the one thing to do
// now, the way there on foot, and a word when that changes. It reads the night and
// never writes to it, and nobody who plays by the training rules is told any of it.
const EVERY = 6, METRE = 32, SOON = 5; // ticks between looks, floor to a metre, seconds a new way stays bright
export const INKS = { key: '#ffd66b', vault: '#4ff0b8', exit: '#4ff0b8' };
const metres = (n) => Math.max(1, Math.round(n / METRE));

export class Guide {
  constructor() { this.reset(null); }
  reset(sim) { this.sim = sim; this.next = null; this.at = -99; this.lock = null; this.fresh = 0; this.idle = 0; this.best = Infinity; this.lost = false; this.path = []; this.news = []; this.map = sim && Object.create(sim.world, { fields: { value: new Map() } }); }

  // The floor as the runner may walk it: the vault's door opens to all the keys, and a door the alarm sealed is a wall, unless there is no other way.
  floors() {
    const { sim } = this, shut = sim.doors.filter((d) => d.locked && (d.lock === 'alarm' || (d.lock === 'key' && sim.goal.keys < sim.goal.need))), key = `${shut.map((d) => d.id)}`; if (key === this.lock) return false;
    this.lock = key; this.map.fields.clear(); this.open = Uint8Array.from(sim.world.open); for (const d of shut) for (const c of sim.world.doorCells[d.id]) this.open[c] = 0;
    this.any = Uint8Array.from(this.open); for (const d of shut) if (d.lock === 'alarm') for (const c of sim.world.doorCells[d.id]) this.any[c] = 1; return true;
  }
  goals() { const { sim } = this, G = sim.goal; return G.vault ? sim.exits.filter((e) => e.open).map((e) => ({ kind: 'exit', id: e.id, x: e.x, y: e.y })) : sim.objectives.filter((o) => !o.taken && o.kind === (G.keys < G.need ? 'key' : 'vault')).map((o) => ({ kind: o.kind, id: o.id, x: o.x, y: o.y })); }
  room(x, y) { const w = this.sim.world, c = w.nearOpen(w.open, x, y, 6), i = c < 0 ? -1 : w.roomGrid[c]; return i < 0 ? null : this.sim.level.rooms[i]; }
  walk(open, set, q) {
    const p = this.sim.player, out = new Float32Array(128), n = this.map.follow(open, set, p.x, p.y, q.x, q.y, out); if (n < 0) return null;
    let far = 0, x = p.x, y = p.y; for (let i = 0; i < n; i++) { far += Math.hypot(out[i * 2] - x, out[i * 2 + 1] - y); x = out[i * 2]; y = out[i * 2 + 1]; } return { ...q, far, path: out.subarray(0, n * 2) };
  }

  // Once a tick. What there is to say about it lands in `news`.
  tick(events = []) {
    const { sim } = this; if (!sim || sim.done) return; const turn = events.some((e) => e.type === 'key' || e.type === 'vault_open' || e.type === 'exit_open'); if (!turn && sim.tick - this.at < EVERY) return; this.at = sim.tick; if (sim.player.duct) return;
    const was = this.next, sealed = this.floors(); let ways = this.goals().map((q) => this.walk(this.open, 0, q)).filter(Boolean), forced = false;
    if (!ways.length) { ways = this.goals().map((q) => this.walk(this.any, 1, q)).filter(Boolean); forced = ways.length > 0; } if (!ways.length) return;
    ways.sort((a, b) => a.far - b.far || a.id - b.id); let to = ways[0]; const same = was && ways.find((q) => q.id === was.id && q.kind === was.kind); if (same && same.far < to.far * 1.4 + 90) to = same; // it does not change its mind over a few steps
    const here = this.room(sim.player.x, sim.player.y), there = this.room(to.x, to.y); this.next = { ...to, m: metres(to.far), room: there?.name || '', here: there === here, forced };
    if (!was || was.kind !== to.kind || was.id !== to.id) { this.fresh = SOON; this.best = to.far; if (was && was.kind === 'exit') this.news.push(`Now the ${this.next.room} is nearer.`); }
    else if (sealed && was && (to.far > was.far + 120 || (forced && !was.forced))) { this.fresh = SOON; this.best = to.far; this.news.push(forced ? 'Every way is sealed. Force the door ahead.' : 'Your way is sealed. Follow the new one.'); }
    if (to.kind === 'exit' && was?.kind !== 'exit' && sim.exits.some((e) => !e.open)) this.news.push('The way out by the vault has shut. Follow the marks.');
    this.best = Math.min(this.best, to.far); this.lost = to.far > this.best + 260; if (this.lost && to.far > this.best + 900) this.best = to.far - 260;
  }
  // Bright when it is new, when you stand still or when you stray; otherwise a hint on the floor.
  update(dt) { const p = this.sim?.player; if (!p) return; this.fresh = Math.max(0, this.fresh - dt); this.idle = p.vx * p.vx + p.vy * p.vy < 200 ? this.idle + dt : 0; }
  get glow() { return Math.max(0.45, Math.min(1, this.fresh), Math.min(1, (this.idle - 0.9) * 2), this.lost ? 0.8 : 0); }
}
