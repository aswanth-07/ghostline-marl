// Every number that gets harder with the dial, in one table. Read once per game.
// The dial mostly changes how sharp, linked and stubborn people are; how many
// there are is the smaller part.
import { clampDifficulty, dial } from '../contract.js';

export const PACE = Object.freeze({
  sneak: 58, walk: 112, dash: 322, dashTicks: 15, dashRecover: 9, drag: 58,
  stroll: 48, brisk: 72, hurry: 98, flee: 120,
});
// How far each thing carries, in units, to a rested pair of ears in the open.
export const NOISE = Object.freeze({
  sneak: 0, walk: 74, dash: 205, land: 120, bump: 60, door: 84, doorSlam: 230, doorSneak: 0, coin: 215, ringer: 270, takedown: 58,
  vault: 105, pick: 34, glass: 330, shout: 300, talk: 120, bark: 420, vent: 40, thump: 95,
});

//              1     2     3     4     5     6
const TABLE = {
  // eyes and ears
  range:      [176, 192, 207, 222, 236, 250],  // how far someone sees in full light
  cone:       [0.62, 0.68, 0.74, 0.80, 0.86, 0.92], // half angle of sharp sight, radians
  notice:     [0.56, 0.67, 0.8, 0.94, 1.08, 1.22],  // how fast a clear look turns into certainty, per second
  forget:     [0.55, 0.45, 0.37, 0.30, 0.25, 0.20], // how fast it fades
  hearing:    [0.70, 0.82, 0.94, 1.05, 1.16, 1.28],
  react:      [0.75, 0.64, 0.55, 0.47, 0.4, 0.34], // seconds before anyone does anything
  tired:      [0.55, 0.46, 0.37, 0.28, 0.20, 0.12],
  diligence:  [0.25, 0.40, 0.54, 0.67, 0.80, 0.92], // chance to notice and act on something wrong
  // the chase
  challenge:  [1.05, 0.92, 0.8, 0.7, 0.62, 0.55], // the "hey, you!" beat before anyone moves
  run:        [0.94, 0.97, 1.0, 1.03, 1.06, 1.1], // of your walking pace
  stamina:    [3,    3.8,  4.6,  5.4,  6.2,  7],   // seconds of running before they flag
  chasers:    [1, 1, 1.2, 1.45, 1.75, 2.1],
  windup:     [0.58, 0.54, 0.5, 0.46, 0.42, 0.38],
  recover:    [2.0, 1.85, 1.7, 1.55, 1.4, 1.3],
  guess:      [0.2,  0.4,  0.65, 0.9,  1.15, 1.4],  // seconds they think ahead of where they lost you
  // working together
  radio:      [2.6,  2.1,  1.65, 1.3,  1.0,  0.8],  // seconds to get the words out
  responders: [1, 1.2, 1.5, 1.9, 2.3, 2.8],
  watch:      [0,    0.35, 0.75, 0.95, 1,    1],    // chance someone goes to stand by the vault once the alarm is up
  watchKeys:  [0,    0,    0.15, 0.35, 0.6,  0.85], // and by each key still in its place
  places:     [1.6, 2, 2.5, 3, 3.6, 4.3],  // hiding places a searcher tries
  jumpy:      [12, 18, 25, 33, 42, 52],   // seconds of staying wary afterwards
  calmAfter:  [12, 15, 18, 21, 25, 29],   // seconds of nothing before the building stands down a step
  rollCall:   [0,    0,    80,   62,   48,   38],   // seconds between check-ins; 0 = nobody thinks to
  cutoff:     [0, 0.12, 0.3, 0.45, 0.6, 0.75],  // chance a second guard goes round instead of after you
  checkHide:  [0.2, 0.3, 0.41, 0.52, 0.62, 0.72], // chance a searcher opens the locker he is standing at
  // the building
  camera:     [1.55, 1.3,  1.08, 0.9,  0.76, 0.64], // seconds in view before a camera is sure
  cameraCall: [3.4,  2.7,  2.1,  1.6,  1.2,  0.9],
  grace:      [16,   13.5, 11,   9,    7,    5.5],  // quiet seconds after the vault if nobody ever saw you
  backup:     [70,   58,   48,   40,   33,   27],
  crack:      [5,    6,    7,    8,    9,    10],  // seconds of work on the vault
  pick:       [1.0,  1.15, 1.3,  1.45, 1.6,  1.8],
  downFor:    [58,   50,   43,   36,   30,   25],
  shift:      [540,  500,  470,  440,  415,  390],  // seconds until morning
  // who turns up, for a building of ordinary size
  guards:     [1.6, 2, 2.4, 2.7, 3.1, 3.5],
  sentries:   [0, 0.4, 0.7, 0.9, 1.2, 1.5],
  captains:   [0,    0.25, 0.7,  1,    1,    1],
  hounds:     [0,    0.2,  0.45, 0.65, 0.85, 1],
  drones:     [0, 0, 0, 0.35, 0.7, 1],
  workers:    [3.2,  3.1,  3.0,  2.8,  2.6,  2.4],
  cleaners:   [1,    1,    1,    1,    1,    1],
  cameras:    [0.5, 1.1, 1.8, 2.4, 3, 3.6],
  // what you carry
  coins:      [4,    4,    3.6,  3.2,  3,    3],
  ringers:    [2,    2,    1.7,  1.4,  1.2,  1],
  pulses:     [2,    1.8,  1.6,  1.4,  1.2,  1],
  patches:    [4,    3.5,  3,    2.6,  2.3,  2],
};
export const TUNING_KEYS = Object.freeze(Object.keys(TABLE));
export function tuningFor(difficulty) {
  const d = clampDifficulty(difficulty), t = { d };
  for (const k of TUNING_KEYS) t[k] = dial(d, TABLE[k]);
  return t;
}
