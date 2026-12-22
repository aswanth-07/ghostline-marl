// Every number that gets harder with the dial, in one table. Read once per game.
// The dial mostly changes how sharp, linked and stubborn people are; how many
// there are is the smaller part.
import { clampDifficulty, dial } from '../contract.js';

export const PACE = Object.freeze({
  sneak: 60, walk: 124, dash: 330, dashTicks: 15, dashRecover: 9, drag: 58,
  stroll: 50, brisk: 76, hurry: 104, flee: 132,
});
// How far each thing carries, in units, to a rested pair of ears in the open.
export const NOISE = Object.freeze({
  sneak: 0, walk: 74, dash: 205, land: 120, bump: 60, door: 84, doorSlam: 230, doorSneak: 0, coin: 215, ringer: 270, takedown: 58,
  vault: 105, pick: 34, glass: 330, shout: 300, talk: 120, bark: 420, vent: 40, thump: 95,
});

//              1     2     3     4     5     6
const TABLE = {
  // eyes and ears
  range:      [178,  200,  222,  244,  264,  284],  // how far someone sees in full light
  cone:       [0.62, 0.68, 0.74, 0.80, 0.86, 0.92], // half angle of sharp sight, radians
  notice:     [0.95, 1.25, 1.6,  1.95, 2.35, 2.8],  // how fast a clear look turns into certainty, per second
  forget:     [0.55, 0.45, 0.37, 0.30, 0.25, 0.20], // how fast it fades
  hearing:    [0.70, 0.82, 0.94, 1.05, 1.16, 1.28],
  react:      [0.75, 0.62, 0.50, 0.41, 0.33, 0.26], // seconds before anyone does anything
  tired:      [0.55, 0.46, 0.37, 0.28, 0.20, 0.12],
  diligence:  [0.25, 0.40, 0.54, 0.67, 0.80, 0.92], // chance to notice and act on something wrong
  // the chase
  challenge:  [1.05, 0.88, 0.74, 0.62, 0.52, 0.44], // the "hey, you!" beat before anyone moves
  run:        [1.00, 1.05, 1.10, 1.14, 1.18, 1.22], // of your walking pace
  stamina:    [3.2,  4.2,  5.4,  6.8,  8.4,  10],   // seconds of running before they flag
  chasers:    [1,    1,    1.35, 1.75, 2.1,  2.5],
  windup:     [0.56, 0.50, 0.45, 0.40, 0.36, 0.32],
  recover:    [1.9,  1.7,  1.5,  1.3,  1.15, 1.0],
  guess:      [0.2,  0.4,  0.65, 0.9,  1.15, 1.4],  // seconds they think ahead of where they lost you
  // working together
  radio:      [2.6,  2.1,  1.65, 1.3,  1.0,  0.8],  // seconds to get the words out
  responders: [1,    1.4,  1.9,  2.4,  3.0,  3.6],
  places:     [1.6,  2.3,  3.0,  3.9,  4.9,  6.0],  // hiding places a searcher tries
  jumpy:      [14,   22,   32,   44,   58,   75],   // seconds of staying wary afterwards
  calmAfter:  [15,   19,   24,   29,   35,   42],   // seconds of nothing before the building stands down a step
  rollCall:   [0,    0,    80,   62,   48,   38],   // seconds between check-ins; 0 = nobody thinks to
  cutoff:     [0,    0.12, 0.34, 0.56, 0.75, 0.9],  // chance a second guard goes round instead of after you
  checkHide:  [0.25, 0.42, 0.58, 0.72, 0.84, 0.94], // chance a searcher opens the locker he is standing at
  // the building
  camera:     [1.55, 1.3,  1.08, 0.9,  0.76, 0.64], // seconds in view before a camera is sure
  cameraCall: [3.4,  2.7,  2.1,  1.6,  1.2,  0.9],
  grace:      [16,   13.5, 11,   9,    7,    5.5],  // quiet seconds after the vault if nobody ever saw you
  backup:     [70,   58,   48,   40,   33,   27],
  crack:      [3.4,  3.8,  4.3,  4.8,  5.3,  5.8],  // seconds of work on the vault
  pick:       [0.7,  0.75, 0.8,  0.9,  1.0,  1.1],
  downFor:    [58,   50,   43,   36,   30,   25],
  shift:      [540,  500,  470,  440,  415,  390],  // seconds until morning
  // who turns up, for a building of ordinary size
  guards:     [1.5,  2.0,  2.5,  3.0,  3.5,  4.0],
  sentries:   [0,    0.4,  0.8,  1.1,  1.5,  2.0],
  captains:   [0,    0.25, 0.7,  1,    1,    1],
  hounds:     [0,    0.2,  0.45, 0.65, 0.85, 1],
  drones:     [0,    0,    0.1,  0.5,  1,    1.5],
  workers:    [3.2,  3.1,  3.0,  2.8,  2.6,  2.4],
  cleaners:   [1,    1,    1,    1,    1,    1],
  cameras:    [0.5,  1.2,  2.0,  2.8,  3.6,  4.4],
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
