// The one place that knows how the sim spells its live state. Everything else
// in heist/rl reads the game through these few functions, so a renamed field in
// heist/sim is a one-line change here and nowhere else.
export const TOOLS = Object.freeze(['coin']);
export const KINDS = Object.freeze(['watch', 'post', 'hound', 'drone', 'staff']);
const KIND_OF = { guard: 0, captain: 0, sentry: 1, hound: 2, drone: 3, worker: 4, cleaner: 4 };
export const MOOD_GROUPS = Object.freeze(['calm', 'suspicious', 'hunting', 'out']);
const MOOD_OF = { calm: 0, tired: 0, curious: 1, wary: 1, scared: 1, alarmed: 2, hunting: 2 };
const USEFUL = { key: 1, loot: 1, vault: 1, pick: 1 };

export const kindOf = (a) => KIND_OF[a.kind] ?? 0;
export const moodOf = (a) => (a.down || a.gone ? 3 : (MOOD_OF[a.mood] ?? 0));
export const isThreat = (a) => a.kind !== 'worker' && a.kind !== 'cleaner';
export const coneOf = (a) => [a.range, a.fov];
export const cameraCone = (c) => [c.range, c.cone];
export const doorShut = (d) => d.open < 0.35;
export const doorLocked = (sim, d) => d.locked;
export const glassBroken = (sim, i) => !sim.pane[i];
export const toolCount = (sim, name) => sim.player.tools[name] || 0;
export const timeLeft = (sim) => sim.goal.left;
export const timeLimit = (sim) => sim.T.shift;
export const holdProgress = (sim) => sim.player.hold;
export const canInteract = (sim) => !!(sim.player.prompt && USEFUL[sim.player.prompt.kind]);
export const canDash = (sim) => sim.player.energy >= 0.34 && !sim.player.recover;
export const maxHealth = (sim) => sim.player.maxHealth;
export const objectiveDone = (sim, id) => sim.objectives[id].taken;
export const exitOpen = (sim, id) => sim.exits[id].open;
