// Every number that gets harder with the dial, in one table. Read once per game.
// The dial mostly changes how sharp, linked and stubborn people are; how many
// there are is the smaller part.
import { clampDifficulty, dial } from '../contract.js';

export const NAP = 66; // how close somebody comes before a nap looks wrong
export const PACE = Object.freeze({
  sneak: 58, walk: 112, dashTicks: 15, drag: 70,
  stroll: 48, brisk: 78, hurry: 104, flee: 120,
});
// How far each thing carries, in units, to a rested pair of ears in the open.
export const NOISE = Object.freeze({
  sneak: 0, walk: 74, dash: 205, land: 120, bump: 60, door: 84, doorSlam: 230, doorSneak: 0, coin: 215, ringer: 270, takedown: 58,
  vault: 270, vaultSoft: 46, pick: 34, glass: 330, shout: 300, talk: 120, bark: 420, vent: 40, thump: 95, shove: 78, club: 118, zap: 265, slam: 420, smoke: 90, rustle: 88, chute: 235,
});

//              1     2     3     4     5     6
const TABLE = {
  // eyes and ears
  range:      [200, 206, 212, 220, 226, 242],  // how far someone sees in full light
  cone:       [0.65, 0.7, 0.75, 0.8, 0.825, 0.92], // half angle of sharp sight, radians
  notice:     [2.05, 2.13, 2.24, 2.36, 2.5, 2.65],  // how fast a clear look turns into certainty, per second
  forget:     [0.55, 0.45, 0.37, 0.30, 0.25, 0.20], // how fast it fades
  hearing:    [0.85, 0.92, 0.99, 1.06, 1.09, 1.22],
  react:      [0.34, 0.33, 0.31, 0.29, 0.26, 0.22], // seconds before anyone does anything
  tired:      [0.48, 0.42, 0.36, 0.28, 0.25, 0.12],
  diligence:  [0.45, 0.54, 0.62, 0.7, 0.73, 0.85], // chance to notice and act on something wrong
  // the chase
  challenge:  [0.46, 0.41, 0.36, 0.31, 0.26, 0.21], // the "hey, you!" beat before anyone moves
  run:        [1.13, 1.142, 1.153, 1.158, 1.166, 1.176], // of your walking pace
  legs:       [18, 18.8, 19.4, 19.7, 20, 21],  // how fast a running guard can change direction, units a second each tick
  stamina:    [5.6, 5.8, 6, 6.25, 6.4, 7],   // seconds of running before they flag
  chasers:    [1.72, 1.82, 1.96, 2.02, 2.05, 2.2],
  windup:     [0.45, 0.437, 0.424, 0.414, 0.406, 0.39],  // the tell before a blow: long enough to read, too short to stroll away from
  recover:    [1.1, 1.05, 1, 0.97, 0.94, 0.9],  // off balance after a miss
  lunge:      [0.135, 0.144, 0.154, 0.159, 0.162, 0.17], // chance, each thought, to throw themselves at you across a gap
  combo:      [0.2, 0.237, 0.28, 0.3, 0.312, 0.36],   // chance a miss is followed straight away by another
  gang:       [0.06, 0.08, 0.108, 0.12, 0.13, 0.2], // chance, each thought, to strike while somebody else already is
  armed:      [0.2, 0.29, 0.38, 0.46, 0.49, 0.65], // share of guards who carry a stun gun
  aim:        [0.95, 0.86, 0.77, 0.69, 0.62, 0.56], // seconds of taking aim
  reload:     [11, 10, 9, 8, 7, 6],
  floor:      [2.9, 2.65, 2.35, 2.2, 2.1, 1.85], // seconds on the floor after a blow that catches them off balance
  duck:       [0.03, 0.1, 0.2, 0.32, 0.37, 0.5], // chance a guard who sees your stun gun come up is out of its way
  mend:       [10, 12, 15, 18.5, 21, 27],   // seconds in a locker that win a heart back; out in the open, unseen, it takes longer
  mercy:      [1.7, 1.68, 1.67, 1.65, 1.64, 1.58],  // seconds after a hit before the next can land
  track:      [14, 16, 18, 20.5, 22.5, 26],  // ticks they still know where you are once you are round the corner
  guess:      [0.36, 0.5, 0.66, 0.79, 0.86, 1.1],  // seconds they think ahead of where they lost you
  // working together
  radio:      [1.55, 1.4, 1.25, 1.13, 1.02, 0.9],  // seconds to get the words out
  responders: [1.5, 1.6, 1.67, 1.72, 1.75, 1.9],
  watch:      [0.4, 0.6, 0.8, 0.9, 1, 1],    // chance someone goes to stand by the vault once the alarm is up
  watchKeys:  [0.05, 0.16, 0.26, 0.34, 0.37, 0.5], // and by each key still in its place
  places:     [1.8, 2, 2.3, 2.6, 2.7, 3.3],  // hiding places a searcher tries
  jumpy:      [14, 18, 24, 29, 30, 36],   // seconds of staying wary afterwards
  calmAfter:  [10, 11, 12, 13, 13.3, 15],   // seconds of nothing before the building stands down a step
  stint:      [36, 41, 46, 52, 54, 64],  // seconds a sentry stands it before a break
  relief:     [0, 0.08, 0.2, 0.32, 0.36, 0.55], // chance they get someone to mind the door meanwhile
  rollCall:   [0, 0, 80, 62, 56, 38],   // seconds between check-ins; 0 = nobody thinks to
  cutoff:     [0.24, 0.32, 0.39, 0.44, 0.47, 0.6],  // chance a second guard goes round instead of after you
  miss:       [62, 54, 44, 38, 34, 28],   // seconds before anyone wonders where a colleague has got to
  breakout:   [0.6, 0.52, 0.44, 0.36, 0.3, 0.24], // seconds in which the door gives and a shove gets you past whoever has the handle
  checkHide:  [0.12, 0.2, 0.31, 0.4, 0.43, 0.5], // chance a searcher opens the locker he is standing at
  blown:      [16, 22, 30, 38, 42, 52],   // seconds a hiding place is no use after you were found in it
  // the building
  camera:     [1.5, 1.25, 1.05, 0.92, 0.89, 0.75], // seconds in view before a camera is sure
  cameraCall: [3.4, 2.7, 2.1, 1.6, 1.45, 0.9],
  grace:      [16, 13.5, 11, 9, 8.2, 5.5],  // quiet seconds after the vault if nobody ever saw you
  backup:     [70, 58, 48, 40, 37, 27],
  wayOut:     [420, 560, 700, 820, 850, 1000], // a door nearer the vault than this locks itself behind you
  crack:      [8, 8.5, 9, 9.3, 9.4, 10],  // seconds of work on the vault
  shake:      [5.4, 4.6, 3.9, 3.3, 3.1, 2.4],  // seconds of fast work before the vault itself calls for help
  lift:       [0.4, 0.45, 0.5, 0.57, 0.6, 0.7],  // seconds with your hand in somebody's pocket
  pick:       [1, 1.1, 1.2, 1.3, 1.33, 1.5],
  downFor:    [58, 50, 43, 36, 33, 25],
  shift:      [540, 537, 534, 532, 530, 526],  // seconds until morning
  // who turns up, for a building of ordinary size
  guards:     [3.1, 3.11, 3.12, 3.12, 3.12, 3.12],
  sentries:   [0.78, 0.88, 0.97, 1.05, 1.08, 1.2],
  captains:   [0.3, 0.45, 0.72, 1, 1, 1],
  hounds:     [0.12, 0.3, 0.46, 0.6, 0.65, 0.9],
  drones:     [0, 0, 0.1, 0.4, 0.48, 0.9],
  workers:    [3.6, 3.4, 3.2, 3, 2.8, 2.6],
  cleaners:   [1,    1,    1,    1,    1,    1],
  cameras:    [0.9, 1.4, 1.9, 2.25, 2.35, 2.75],
  // what you carry
  coins:      [4, 4, 3.6, 3.2, 3.1, 3],
  ringers:    [2, 2, 1.7, 1.4, 1.33, 1],
  pulses:     [2, 1.8, 1.6, 1.4, 1.33, 1],
  patches:    [4, 3.5, 3, 2.6, 2.5, 2],
  smokes:     [1.6, 1.4, 1.15, 1.0, 0.95, 0.8],
  glues:      [1.6, 1.4, 1.15, 1.0, 0.95, 0.8],
  smokeFor:   [6.5, 6, 5.5, 5, 4.9, 4.4],  // seconds
  glueFor:    [15, 14, 13, 12, 11.7, 10.5],
  charge:     [1.8, 1.6, 1.4, 1.25, 1.2, 1], // darts left in a gun somebody drops, and a chance of one more
  spare:      [0.95, 0.8, 0.65, 0.5, 0.45, 0.3], // chance of a baton lying in the guards' own room
};
export const TUNING_KEYS = Object.freeze(Object.keys(TABLE));
export function tuningFor(difficulty) {
  const d = clampDifficulty(difficulty), t = { d };
  for (const k of TUNING_KEYS) t[k] = dial(d, TABLE[k]);
  return t;
}
