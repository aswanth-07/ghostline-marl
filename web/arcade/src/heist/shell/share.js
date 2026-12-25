// One short code names a building: difficulty and seed, e.g. "3.4-K7QMZP".
// Links carry the same code, so what a friend opens is exactly what you played.
import { snapDifficulty, formatDifficulty } from './dial.js';

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // no I, L, O or U
const SEEDS = 32 ** 6; // six letters: 30 bits
export const cleanSeed = (n) => ((Math.trunc(Number(n)) % SEEDS) + SEEDS) % SEEDS || 0;
export function seedCode(seed) {
  let n = cleanSeed(seed), out = '';
  for (let i = 0; i < 6; i++) { out = ALPHABET[n % 32] + out; n = Math.floor(n / 32); }
  return out;
}
export function readSeed(text) {
  const s = String(text || '').toUpperCase().replace(/[\s_]/g, '').replace(/[IL]/g, '1').replace(/O/g, '0');
  if (!/^[0-9A-HJKMNP-TV-Z]{1,6}$/.test(s)) return null;
  let n = 0;
  for (const ch of s) n = n * 32 + ALPHABET.indexOf(ch);
  return n;
}
export const missionCode = ({ seed, difficulty }) => `${formatDifficulty(difficulty)}-${seedCode(seed)}`;
// Accepts "3.4-K7QMZP", a bare seed code, or a whole link.
export function readMission(text) {
  const raw = String(text || '').trim(), link = /[?&#]b=([^&#]+)/.exec(raw), body = link ? safeDecode(link[1]) : raw;
  const m = /^([1-6](?:\.\d+)?)-(.+)$/.exec(body);
  const seed = readSeed(m ? m[2] : body);
  return seed === null ? null : { seed, difficulty: m ? snapDifficulty(Number(m[1])) : null };
}
function safeDecode(s) { try { return decodeURIComponent(s); } catch { return s; } }
// watch: the agent who plays, or nothing for a person. The first of them is plain 1, as it always was.
export const missionQuery = (mission, watch = false, learned = false) => `?b=${missionCode(mission)}${watch ? `&watch=${watch === 'trained' ? 1 : watch}` : ''}${learned ? '&guards=1' : ''}`;
export const missionLink = (base, ...night) => base + missionQuery(...night);
