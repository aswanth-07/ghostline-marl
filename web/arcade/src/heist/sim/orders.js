// The one way anything but their own habits moves a guard: a word in the ear.
// An order starts one of the things people already do (go there, search that,
// stand here), with the same beat to read before it, and from then on their own
// reflexes run it. Give no orders and the night is the same night, to the bit.
import { faceTo } from './body.js';
import { RADIO } from './senses.js';
import { secs } from './building.js';
import { enter, hold } from './mind.js';
import { claim, jammed } from './team.js';
import { wants } from './arms.js';
import { Exact } from '../level/exact.js';

const { atan2, hypot } = Exact;

export const ON_DUTY = Object.freeze({ guard: true, sentry: true, captain: true });
const FREE = { routine: 1, chat: 1, inspect: 1, fix: 1, respond: 1, hold: 1, search: 1, pursue: 1, command: 1 };
export const SENTRY_ROAM = 300; // how far from the door they mind

// Is there a moment to say something, or are their hands and head full?
export const listening = (sim, a) => !!ON_DUTY[a.kind] && !a.down && !a.gone && FREE[a.mode] === 1 && a.frozen === 0 && !(a.mode === 'search' && a.step === 3);
export const onAir = (sim, a) => !!RADIO[a.kind] && !a.mute && !a.down && !a.gone && !jammed(sim, a.x, a.y);

const beat = (sim, a) => secs(0.12 + sim.T.react * (0.5 + 0.4 * a.tired));
function start(sim, a, mode, thought, x, y) { enter(sim, a, mode, thought); a.role = null; const n = beat(sim, a); a.until = sim.tick + n; hold(sim, a, 'look', n); faceTo(sim, a, x, y, n + 4, 0.2); }

// order: { kind, x, y, face, hide, role, ref, side, why }. True when they took it.
export function direct(sim, id, o) {
  const a = sim.actors[id]; if (!a || !listening(sim, a)) return false;
  switch (o.kind) {
    case 'go': // off to a place, then a look round it
      if (a.mode === 'respond' && hypot(a.gx - o.x, a.gy - o.y) < 60) return true;
      start(sim, a, 'respond', o.why || 'I will take that side', o.x, o.y); a.gx = o.x; a.gy = o.y; if (o.room >= 0) sim.roomClaim[o.room] = sim.tick + secs(14); return true;
    case 'check': // one hiding place, and a hand on the handle
      if (a.mode === 'search' && a.places[a.at]?.hide === o.hide) return true;
      { const h = sim.hides[o.hide]; start(sim, a, 'search', o.why || 'in there, maybe', h.x, h.y); a.places = [{ x: h.sx, y: h.sy, hide: h.id, face: h.face, sure: true }]; a.at = 0; a.quietly = false; claim(sim, a, a.places[0]); return true; }
    case 'hold': // stand where they would have to come past
      if (a.mode === 'hold' && a.ref === o.ref && a.role === (o.role ?? null) && hypot(a.gx - o.x, a.gy - o.y) < 40) return true;
      start(sim, a, 'hold', o.why || 'cutting them off', o.x, o.y); a.role = o.role ?? null; a.ref = o.ref ?? -1; a.gx = o.x; a.gy = o.y; a.gf = o.face; claim(sim, a, o); return true;
    case 'wait': // not a sound: where are they?
      enter(sim, a, 'hold', o.why || 'listening'); a.role = null; a.ref = -1; a.gx = a.x; a.gy = a.y; a.gf = a.scan = atan2(o.y - a.y, o.x - a.x); a.step = 2; a.until = sim.tick + secs(2.4); return true;
    case 'chase':
      if (a.mode === 'pursue') { a.side = o.side; if (o.why) a.thought = o.why; return true; }
      enter(sim, a, 'challenge', 'there you are'); a.until = sim.tick + secs(sim.T.challenge * 0.6); hold(sim, a, 'point', a.until - sim.tick); sim.say(a, 'spot', null, true); return true;
    case 'arm': // their own weapon, over there
      { const t = sim.things.find((q) => q.id === o.ref); if (!t || !wants(a, t)) return false; enter(sim, a, 'arm', o.why || 'that is mine'); a.ref = t.id; return true; }
    case 'call': a.news = o.news || 'odd'; enter(sim, a, 'call', o.why || 'calling it in'); return true;
    default: return false;
  }
}
