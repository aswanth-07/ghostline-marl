// A run as a small JSON file: how it was set up and what was pressed. The rules
// are repeatable, so that is the whole run, bit for bit. Play it in the browser,
// step it in Node, or stop part-way to get back to any moment.
export const REPLAY_VERSION = 1;
const enc = (bytes) => (typeof Buffer !== 'undefined' ? Buffer.from(bytes).toString('base64') : btoa(String.fromCharCode(...bytes)));
const dec = (text) => (typeof Buffer !== 'undefined' ? new Uint8Array(Buffer.from(text, 'base64')) : Uint8Array.from(atob(text), (c) => c.charCodeAt(0)));

// runs of the same action are the common case, so store [action, length] pairs
function pack(actions) { const out = []; for (let i = 0; i < actions.length;) { let n = 1; while (n < 255 && actions[i + n] === actions[i]) n++; out.push(actions[i], n); i += n; } return enc(out); }
function unpack(text) { const b = dec(text), out = []; for (let i = 0; i < b.length; i += 2) for (let n = 0; n < b[i + 1]; n++) out.push(b[i]); return out; }

export function saveReplay(env, extra = {}) {
  const { ticks, guide, memory, reward, shaping, shapingScale, gamma, seenCost, maxDecisions } = env.opt;
  return { ghostline: 'heist-replay', version: REPLAY_VERSION, setup: env.setup, options: { ticks, guide, memory, reward, shaping, shapingScale, gamma, seenCost, maxDecisions }, decisions: env.actions.length, actions: pack(env.actions), end: env.summary(), checksum: env.checksum(), ...extra };
}
export const splitAction = (a) => [a % 9, Math.floor(a / 9) % 3, Math.floor(a / 27)];

// Rebuild the run's state after `upTo` decisions (default: all). Throws if a full
// playback does not land on the recorded state, so a rules change never passes silently.
export function loadReplay(env, file, { upTo = Infinity, verify = true, onDecision = null } = {}) {
  Object.assign(env.opt, file.options); env.reset(file.setup);
  const list = unpack(file.actions), n = Math.min(upTo, list.length);
  for (let i = 0; i < n; i++) { env.step(...splitAction(list[i])); if (onDecision) onDecision(env, i); }
  if (verify && n === file.decisions && env.checksum() !== file.checksum) throw new Error('This run was recorded on different rules or buildings: the playback ended somewhere else.');
  return env;
}
export const replayActions = (file) => unpack(file.actions).map(splitAction);
