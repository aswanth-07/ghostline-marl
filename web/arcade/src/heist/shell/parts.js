// The one file that knows the other parts by name. A renamed field or a swapped
// implementation is a change here and nowhere else in the shell.
import { freshSeed, generateLevel } from '../level/index.js';
import { HeistSim } from '../sim/index.js';
import { HeistAudio } from '../audio/index.js';
import { HeistRenderer } from '../render/index.js';

export const makeLevel = (seed, difficulty) => generateLevel(seed, difficulty);
// A building unlike the last few: another style, another plan, another kind of night.
export const nextSeed = (recent) => freshSeed(Math.random, recent);
export const makeSim = (level, options) => new HeistSim(level, options);
// A lamp is slow to work out again (30 ms or so), and a swinging door asks for all
// the lamps near it at every step. Here a lamp waits until its doors are at rest,
// one lamp a frame, and remembers what it looked like with each door open or shut.
class Pictures extends HeistRenderer {
  near(q) { return (q.near ??= this.doors.filter(({ d }) => Math.hypot((d.a[0] + d.b[0]) / 2 - q.l.x, (d.a[1] + d.b[1]) / 2 - q.l.y) < q.l.radius + 24)); }
  how(q) { let key = 'd'; for (const v of this.near(q)) { if (v.open !== 0 && v.open !== 1) return ''; key += v.open; } return key; }
  shine(q) { const pic = super.shine(q), key = this.how(q); if (key) (q.kept ??= new Map()).set(key, pic); return pic; }
  syncDoors(sim, dt) {
    super.syncDoors(sim, dt); let spare = 1;
    for (const q of this.lamps || []) {
      if (q.stale && q.pic) { q.stale = false; q.due = true; } if (!q.due) continue;
      const key = this.how(q), old = key && q.kept?.get(key); if (!key) continue;
      if (old) { q.pic = old; q.due = false; } else if (spare-- > 0) { this.shine(q); q.due = false; }
    }
  }
}
export const makeRenderer = (options) => new Pictures(options);
export const makeAudio = () => new HeistAudio();

// Aim leaves the shell as a push of 0 to 1 in some direction; the game wants the
// spot on the floor. No push at all means straight ahead.
export const REACH = 230;
const sent = { moveX: 0, moveY: 0, sneak: false, dash: false, interact: false, tool: null, aimX: 0, aimY: 0 };
export function toSim(sim, i) {
  Object.assign(sent, i); const p = sim.player;
  if (i.aimX || i.aimY) { sent.aimX = p.x + i.aimX * REACH; sent.aimY = p.y + i.aimY * REACH; }
  return sent;
}

export const TOOL_INFO = {
  coin: { icon: 'coin', name: 'Coin', use: 'throws a coin. People go and look.' },
  ringer: { icon: 'phone', name: 'Phone', use: 'slides a phone. It rings a moment later.' },
  pulse: { icon: 'pulse', name: 'Pulse', use: 'kills lamps, cameras and drones nearby.' },
};
// What the hands would do: words, and whether it is worth saying while you walk by.
const DO = {
  key: ['take the key'], vault: ['open the vault'], loot: ['grab it'], hide: ['hide'], unhide: ['climb out'], console: ['blind the cameras'], pick: ['force the door'], vent: ['crawl through'],
  takedown: ['put them to sleep'], drag: ['drag them away'], stash: ['stuff them in here'], drop: ['let go', 1], switch: ['flip the lights', 1], door: ['shut the door', 1],
};
const NO_PROMPT = null, QUIET = ['Add ', { key: 'sneak' }, ' to work in silence, but slower'], SILENT = ['Silent, but slower'];

// Everything the heads-up display needs, read once a frame.
export function readHud(sim) {
  const p = sim.player, G = sim.goal, goals = sim.objectives, q = p.prompt, known = q && DO[q.kind];
  let loot = 0, lootAll = 0; for (const o of goals) if (o.kind === 'loot') { lootAll++; if (o.taken) loot++; }
  const still = p.vx * p.vx + p.vy * p.vy < 500;
  const words = q?.kind === 'door' && !(sim.doors[q.id].open > 0.5) ? 'open the door' : known ? known[0] : '';
  return {
    energy: p.energy, health: p.health, maxHealth: p.maxHealth, hidden: p.hidden,
    tools: Object.keys(TOOL_INFO).map((name) => ({ name, count: p.tools[name] || 0, ...TOOL_INFO[name] })), patches: p.tools.patch || 0,
    keys: G.keys, keysNeeded: G.need, loot, lootAll, prize: G.vault,
    left: G.left, limit: sim.T.shift, hold: Math.min(1, p.hold || 0),
    prompt: p.burst > 0 ? { say: ['Now! ', { key: 'dash' }, ' to shove past'], loud: true } : known && (still || !known[1]) ? { say: [q.need > 0 ? 'Hold ' : '', { key: 'interact' }, ` to ${words}`], loud: false, kind: q.kind } : NO_PROMPT,
    tip: q?.kind === 'vault' && sim.alarm.phase < 2 ? (p.sneaking ? SILENT : QUIET) : null, // the two ways to open a vault
    alarm: sim.alarm.phase | 0, seen: p.heat, watched: p.seen > 0, crowd: p.crowd >= 2 && !p.sneaking && !p.hidden, dark: p.light < 0.25,
    intel: sim.intel > sim.tick,
  };
}
export const isTaken = (o) => o.taken;
export const roomAt = (level, x, y, inLoop) => { for (const r of level.rooms) if (inLoop(r.polygon, x, y)) return r; return null; };
