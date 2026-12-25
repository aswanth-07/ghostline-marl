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
export const makeRenderer = (options) => new HeistRenderer(options);
export const makeAudio = () => new HeistAudio();

// Aim leaves the shell as a push of 0 to 1 in some direction; the game wants the
// spot on the floor. No push at all means straight ahead.
export const REACH = 230;
const sent = { moveX: 0, moveY: 0, sneak: false, dash: false, interact: false, tool: null, aimX: 0, aimY: 0, strike: false };
export function toSim(sim, i) {
  Object.assign(sent, i); const p = sim.player;
  if (i.aimX || i.aimY) { sent.aimX = p.x + i.aimX * REACH; sent.aimY = p.y + i.aimY * REACH; }
  return sent;
}

export const TOOL_INFO = {
  coin: { icon: 'coin', name: 'Coin', use: 'throws a coin. People go and look.' },
  ringer: { icon: 'phone', name: 'Phone', use: 'slides a phone. It rings a moment later.' },
  pulse: { icon: 'pulse', name: 'Pulse', use: 'kills lamps, cameras and drones nearby.' },
  smoke: { icon: 'smoke', name: 'Smoke', use: 'fills the air. Nobody sees through it.' },
  glue: { icon: 'glue', name: 'Glue', use: 'spills behind you. Runners trip in it.' },
};
const HANDS = { none: { icon: 'fist', name: 'Shove', max: 0 }, baton: { icon: 'baton', name: 'Baton', max: 4 }, stun: { icon: 'stun', name: 'Stun gun', max: 3 } };
// What the hands would do: words, and whether it is worth saying while you walk by.
const DO = {
  key: ['take the key'], vault: ['open the vault'], loot: ['grab it'], hide: ['hide'], unhide: ['climb out'], console: ['blind the cameras'], pick: ['force the door'], vent: ['crawl through'],
  arm: ['swap weapons', 1], takedown: ['put them to sleep'], drag: ['drag them away'], stash: ['stuff them in here'], chute: ['drop them down the chute'], seat: ['sit them down'], drop: ['let go', 1], switch: ['flip the lights', 1], door: ['shut the door', 1],
};
const NO_PROMPT = null, QUIET = ['Add ', { key: 'sneak' }, ' to work in silence, but slower'], SILENT = ['Silent, but slower'], SOOTHE = [{ key: 'sneak' }, ' calms the vault before it calls for help'];

// Everything the heads-up display needs, read once a frame.
export function readHud(sim) {
  const p = sim.player, V = sim.vault, G = sim.goal, goals = sim.objectives, q = p.prompt, known = q && DO[q.kind];
  let loot = 0, lootAll = 0; for (const o of goals) if (o.kind === 'loot') { lootAll++; if (o.taken) loot++; }
  const still = p.vx * p.vx + p.vy * p.vy < 500;
  const words = q?.kind === 'door' && !(sim.doors[q.id].open > 0.5) ? 'open the door' : known ? known[0] : '';
  return {
    energy: p.energy, health: p.health, maxHealth: p.maxHealth, hidden: p.hidden, slow: p.slow > 0, mend: p.health < p.maxHealth ? p.mend || 0 : 0,
    tools: Object.keys(TOOL_INFO).map((name) => ({ ...TOOL_INFO[name], name, count: p.tools[name] || 0 })), patches: p.tools.patch || 0,
    hands: { ...HANDS[p.weapon || 'none'], ammo: p.ammo | 0, kind: p.weapon || 'shove', ready: p.blow === '' && p.stagger === 0 && p.carrying === null },
    keys: G.keys, keysNeeded: G.need, loot, lootAll, prize: G.vault,
    left: G.left, limit: sim.T.shift, hold: Math.min(1, p.hold || 0),
    prompt: p.burst > 0 ? { say: ['Now! ', { key: 'dash' }, ' to shove past'], loud: true } : p.grabBy >= 0 ? { say: [p.jam ? 'Too soon. They are holding it shut.' : 'Wait... push when it gives'], loud: true } : known && (still || !known[1]) ? { say: [q.need > 0 ? 'Hold ' : '', { key: 'interact' }, ` to ${words}`], loud: false, kind: q.kind } : NO_PROMPT,
    tip: q?.kind === 'vault' && sim.alarm.phase < 2 && !V.called ? (p.sneaking ? SILENT : V.shake > 0.3 ? SOOTHE : QUIET) : null, // the two ways to open a vault
called: !!V?.called && !V.taken, // the vault itself is shouting; the dial on it is the picture's own
    alarm: sim.alarm.phase | 0, seen: p.heat, watched: p.seen > 0, crowd: p.crowd >= 2 && !p.sneaking && !p.hidden, dark: p.light < 0.25,
    intel: sim.intel > sim.tick,
  };
}
export const isTaken = (o) => o.taken;
export const roomAt = (level, x, y, inLoop) => { for (const r of level.rooms) if (inLoop(r.polygon, x, y)) return r; return null; };
