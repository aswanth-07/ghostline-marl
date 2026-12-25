// The one place that knows how the sim spells its live state. Everything else
// in heist/rl reads the game through these few functions, so a renamed field in
// heist/sim is a one-line change here and nowhere else.
import { ACTOR_RADIUS } from '../contract.js';
import { canRoll } from '../sim/runner.js';
import { ARMS, canStrike } from '../sim/arms.js';
import { veiled } from '../sim/building.js';
export const TOOLS = Object.freeze(['coin', 'ringer', 'pulse']);
export const CAPSULES = Object.freeze(['smoke', 'glue']); // the released agent (observe.js) knows neither these nor the weapons below
export const KINDS = Object.freeze(['guard', 'sentry', 'hound', 'drone', 'staff']);
const KIND_OF = { guard: 0, captain: 0, sentry: 1, hound: 2, drone: 3, worker: 4, cleaner: 4 };
export const MOOD_GROUPS = Object.freeze(['calm', 'suspicious', 'hunting', 'out']);
const MOOD_OF = { calm: 0, tired: 0, curious: 1, wary: 1, scared: 1, alarmed: 2, hunting: 2 };
// What the interact button would do now, as the game's own prompt shows it.
export const PROMPTS = Object.freeze(['take', 'vault', 'hide', 'leave hiding', 'door', 'pick lock', 'switch', 'console', 'vent', 'takedown', 'body', 'pocket']);
const PROMPT_OF = { key: 0, loot: 0, vault: 1, hide: 2, unhide: 3, door: 4, pick: 5, switch: 6, console: 7, vent: 8, takedown: 9, drag: 10, drop: 10, stash: 10, chute: 10, seat: 10, arm: 11 };
export const ACCESS = Object.freeze(['public', 'staff', 'secure']);
export const PLAYER = -1; // the runner's id on events

export const kindOf = (a) => KIND_OF[a.kind] ?? 0;
export const moodOf = (a) => (a.down ? 3 : (MOOD_OF[a.mood] ?? 0));
export const isMute = (a) => (a.mute ? 1 : 0); // the runner has their radio
export const isThreat = (a) => a.kind !== 'worker' && a.kind !== 'cleaner';
export const isAway = (a) => a.gone || a.hide >= 0; // left the building, or tucked away in a locker
// A blow somebody is winding up for, as their pose shows it: which kind (-1 none),
// the seconds until it comes, and how far it carries.
export const BLOWS = Object.freeze(['swing', 'lunge', 'leap', 'dart']);
const BLOW_OF = { swing: 0, lunge: 1, leap: 2, aim: 3 };
export const blowOf = (a) => (a.attack ? (BLOW_OF[a.attack] ?? 0) : -1);
export const blowIn = (a) => a.attackIn;
export const blowReach = (a) => a.attackReach;
export const darts = (sim, f) => { for (const s of sim.shots) f(s.x, s.y, s.vx, s.vy); };
export const WALK = 112; // units a second
export const untouchable = (sim) => Math.min(1, sim.player.ghost / 13); // the first moments of a dash
export const slowed = (sim) => Math.min(1, sim.player.slow / 75);
export const lookOf = (a) => a.facing + a.glance;
// How far and how wide this person would make out somebody standing in light `lit`.
export const reachOf = (a, lit) => a.range * (0.42 + 0.62 * lit);
export const spreadOf = (a) => a.fov;
export const cameraOn = (sim, c) => c.off <= sim.tick;
export const doorShut = (sim, i) => sim.shut[i] === 1;
// A door the runner cannot simply walk through right now.
export const doorLocked = (sim, d) => d.locked && !(d.lock === 'key' && (d.kind === 'vault' ? sim.goal.keys >= sim.goal.need : sim.goal.keys > 0));
export const sealedDoors = (sim) => { const out = []; for (let i = 0; i < sim.doors.length; i++) { const d = sim.doors[i]; if (d.locked && d.lock === 'alarm') out.push(i); } return out; };
export const glassBroken = (sim, i) => sim.pane[i] === 0;
export const toolCount = (sim, name) => sim.player.tools[name] ?? 0;
export const patches = (sim) => sim.player.tools.patch ?? 0;
export const timeLeft = (sim) => sim.goal.left;
export const holdProgress = (sim) => sim.player.hold || 0;
export const buttonHeld = (sim) => sim.player.usedUse; // quick things need the button let go first
export const isQuick = (sim) => { const q = sim.player.prompt; return !!q && !(q.need > 0); };
export const reeling = (sim) => sim.player.stagger > 0;
// Would a step that way move me at all? Furniture and walls I am up against can
// hold me in a corner. A door may give way, and near the end of a wall the legs
// find the way round it by themselves (sim/runner.js, shift).
const ROUND = [7, -7, 13, -13, 19, -19];
export function wayGoes(sim, ux, uy) {
  const p = sim.player, w = sim.world, meets = (x, y, r) => w.resolve(x, y, r, sim.shut, sim.pane); if (p.duct || p.hide >= 0 || p.dash > 0 || !meets(p.x + ux * 2.5, p.y + uy * 2.5, ACTOR_RADIUS)) return true;
  if (w.touchDoor >= 0 || Math.abs(w.px - p.x) + Math.abs(w.py - p.y) > 0.25) return true;
  return ROUND.some((o) => !meets(p.x - uy * o, p.y + ux * o, ACTOR_RADIUS - 1) && !meets(p.x - uy * o + ux * 9, p.y + ux * o + uy * 9, ACTOR_RADIUS - 1));
}
export const promptOf = (sim) => { const q = sim.player.prompt; return !q ? -1 : q.kind === 'loot' && q.id >= 1000 ? PROMPTS.length - 1 : (PROMPT_OF[q.kind] ?? -1); }; // 1000 and up is a hand in someone's pocket
// Seconds of holding still to go, at the pace of the hands right now. The vault keeps
// what is already done, and sneaking hands take longer there and make far less noise.
const SOFT = 0.6;
export const promptHold = (sim) => { const p = sim.player, q = p.prompt; if (!q) return 0; return q.kind === 'vault' ? (q.need * (1 - Math.min(1, sim.objectives[q.id].progress))) / (p.sneaking ? SOFT : 1) : q.need * (1 - Math.min(1, p.hold || 0)); };
// The vault's needle: fast work makes it climb until the vault calls for help, quiet work lets it settle.
export const vaultShake = (sim) => sim.vault?.shake ?? 0;
export const vaultCalled = (sim) => (sim.vault?.called ? 1 : 0);
export const isInside = (sim) => sim.player.hide >= 0;
export const inDuct = (sim) => !!sim.player.duct;
// In a hiding place the runner looks out through the slats, from where they stepped in.
export const eyeX = (sim) => (sim.player.hide >= 0 ? sim.player.outX : sim.player.x);
export const eyeY = (sim) => (sim.player.hide >= 0 ? sim.player.outY : sim.player.y);
export const canDash = (sim) => { const p = sim.player; return p.hide >= 0 ? p.hidden : canRoll(p) && p.carrying === null; };
export const canThrow = (sim) => { const p = sim.player; return p.hide < 0 && p.stagger === 0 && p.dash === 0; };
// Seconds a hiding place stays no use, after they found the runner in it or just looked inside.
export const spoilt = (sim, id) => Math.max(0, (sim.hides[id].blown || 0) - sim.tick) / 60;
export const suspicion = (sim) => sim.player.heat;
export const watched = (sim) => sim.player.seen > 0;
export const showsEveryone = (sim) => sim.intel > sim.tick; // a console is feeding the map
export const roomAccess = (sim) => { const r = sim.player.room; return r < 0 ? -1 : ACCESS.indexOf(sim.level.rooms[r].access); };
export const objectiveDone = (sim, id) => sim.objectives[id].taken;
// Exits near the vault lock themselves behind you. Which ones will stay open, by the rules' own measure (take() in sim/things.js).
export function exitsAhead(sim, vault) {
  const w = sim.world, all = Uint8Array.from(sim.nav); for (const c of w.doorCells) for (const k of c) all[k] = 1;
  const f = w.field(all, vault.x, vault.y), far = sim.exits.map((e) => { const c = w.nearOpen(all, e.x, e.y, 8); return c < 0 || f[c] === 65535 ? 0 : f[c]; }), least = Math.min(sim.T.wayOut, Math.max(...far));
  return far.map((d) => d >= least);
}
export const exitOpen = (sim, id) => sim.exits[id].open;
// The sim takes the point to throw at, in the world.
export const aim = (sim, input, dx, dy) => { input.aimX = sim.player.x + dx * 200; input.aimY = sim.player.y + dy * 200; };
// Things to use, other than goals and hiding places: kind, where, and whether it is ready.
export const GADGETS = Object.freeze(['switch', 'console', 'vent', 'body']);
export function gadgets(sim, f) {
  for (const s of sim.switches) f(0, s.x, s.y, s.on ? 1 : 0);
  for (const c of sim.consoles) f(1, c.x, c.y, c.until < sim.tick ? 1 : 0);
  for (const v of sim.vents) f(2, v.x, v.y, 1);
  for (const a of sim.actors) if (a.down && !isAway(a)) f(3, a.x, a.y, a.dragged ? 0 : 1);
}
// ------------------------------------------------------ weapons, smoke and glue
export const WEAPONS = Object.freeze(['baton', 'stun']);
export const weaponOf = (sim) => (sim.player.weapon && sim.player.ammo > 0 ? WEAPONS.indexOf(sim.player.weapon) : -1);
export const blowsLeft = (sim) => (sim.player.weapon ? sim.player.ammo : 0);
export const striking = (sim) => { const p = sim.player; return p.blow ? Math.min(1, p.blowT / ARMS[p.blow].n) : 0; }; // how far my own blow is, 0 when the hands are free
export const canHit = (sim) => canStrike(sim.player);
export const canSlam = (sim) => canStrike(sim.player) && sim.hides.some((h) => h.blown <= sim.tick && h.actor < 0 && (h.sx - sim.player.x) ** 2 + (h.sy - sim.player.y) ** 2 < 1296); // a locker at arm's length: the same button bangs it shut
// Somebody has the handle of the locker the runner is in, and it has not given yet: pushing now only makes them brace.
export const heldIn = (sim) => sim.player.hide >= 0 && sim.player.grabBy >= 0 && !(sim.player.burst > 0);
export const hitReach = (sim) => (weaponOf(sim) === 1 ? ARMS.stun.reach : 110); // further off than this nobody comes into it
export const mired = (sim) => 1 - sim.player.mire;
export const offBalance = (sim, a) => a.open > sim.tick;
export const floored = (sim, a) => a.floor > sim.tick;
export const guarding = (a) => a.pose === 'brace' || a.pose === 'block';
export const bare = (a) => a.bare;
export const weaponsDown = (sim, f) => { for (const t of sim.things) { const i = WEAPONS.indexOf(t.kind); if (i >= 0 && t.state === 'down') f(i, t.x, t.y, t.ammo); } };
export const clouds = (sim) => sim.clouds;
export const puddles = (sim) => sim.puddles;
export const smoky = (sim, x, y, u, v) => sim.clouds.length > 0 && veiled(sim, x, y, u, v);
