// The difficulty slider's rules and words. The numbers come from the building
// itself; the sentence says what it will feel like.
import { DIFFICULTY_MIN, DIFFICULTY_MAX, DIFFICULTY_STEP, clampDifficulty } from '../contract.js';

export const snapDifficulty = (d) => Math.round(clampDifficulty(d) / DIFFICULTY_STEP) / Math.round(1 / DIFFICULTY_STEP);
export const formatDifficulty = (d) => snapDifficulty(d).toFixed(1);
export const dialFraction = (d) => (clampDifficulty(d) - DIFFICULTY_MIN) / (DIFFICULTY_MAX - DIFFICULTY_MIN);
export const fromFraction = (f) => snapDifficulty(DIFFICULTY_MIN + Math.min(1, Math.max(0, f)) * (DIFFICULTY_MAX - DIFFICULTY_MIN));

// [from, headline, what changes]. Half-step bands, so the words move often.
export const FEEL = [
  [1.0, 'A sleepy night shift', 'Short sight, long breaks. They forgive a mistake or two.'],
  [1.5, 'Quiet, not empty', 'People wander. Someone may look up from the coffee machine.'],
  [2.0, 'An ordinary evening', 'Patrols overlap a little. Noises get checked.'],
  [2.5, 'Someone is paying attention', 'Open doors and dark lamps start to look wrong.'],
  [3.0, 'A proper job', 'More eyes and more cameras. Plan the way out first.'],
  [3.5, 'They talk to each other', 'One raised voice, and the next room knows.'],
  [4.0, 'Tight security', 'Guards search in pairs and check hiding places.'],
  [4.5, 'No loose ends', 'Little time, few blind spots. Use what you carry.'],
  [5.0, 'They expect you', 'Fast reactions, hard searches, quick backup.'],
  [5.5, 'Almost nobody gets out', 'One clean route, if you can find it.'],
  [6.0, 'The impossible job', 'Everyone is awake, and everyone is good.'],
];
export function feel(d) {
  const x = snapDifficulty(d) + 1e-6;
  let hit = FEEL[0];
  for (const row of FEEL) if (x >= row[0]) hit = row;
  return { headline: hit[1], detail: hit[2] };
}

// Mint to gold to coral to violet, along the track.
const STOPS = [[0, 79, 227, 181], [0.4, 255, 206, 92], [0.72, 255, 107, 107], [1, 196, 92, 255]];
export function dialColor(f) {
  const x = Math.min(1, Math.max(0, f));
  let i = 0;
  while (i < STOPS.length - 2 && x > STOPS[i + 1][0]) i++;
  const a = STOPS[i], b = STOPS[i + 1], t = Math.min(1, (x - a[0]) / (b[0] - a[0]));
  const c = (k) => Math.round(a[k] + (b[k] - a[k]) * t).toString(16).padStart(2, '0');
  return `#${c(1)}${c(2)}${c(3)}`;
}

const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
// What this very building holds, counted from the level and the people in it.
export function census(level, sim) {
  const people = sim?.actors || [], watch = people.filter((a) => !['worker', 'cleaner'].includes(a.kind)).length;
  return {
    watch, staff: people.length - watch,
    cameras: (sim?.cameras || level.cameras || []).length,
    keys: level.objectives.filter((o) => o.kind === 'key').length,
    loot: level.objectives.filter((o) => o.kind === 'loot').length,
    ways: level.exits.length, rooms: level.rooms.length,
  };
}
export const censusLine = (c) => [c.watch ? `${many(c.watch, 'guard')}` : '', c.cameras ? many(c.cameras, 'camera') : '', c.staff ? `${c.staff} staff` : '', c.keys ? many(c.keys, 'key') : '', many(c.ways, 'way', 'ways') + ' out'].filter(Boolean).join(', ');

// After a run: which way to nudge the slider, and why. Null = stay here.
export function suggest(d, history) {
  const last = history.slice(-3), here = snapDifficulty(d);
  if (!last.length) return null;
  const newest = last[last.length - 1];
  if (newest.won && newest.spotted === 0 && here < DIFFICULTY_MAX) return { to: snapDifficulty(here + 0.5), why: 'Nobody saw you.' };
  if (newest.won && here < DIFFICULTY_MAX) return { to: snapDifficulty(here + 0.2), why: 'You got out.' };
  if (last.length === 3 && last.every((r) => !r.won) && here > DIFFICULTY_MIN) return { to: snapDifficulty(here - 0.5), why: 'Three rough nights.' };
  return null;
}
