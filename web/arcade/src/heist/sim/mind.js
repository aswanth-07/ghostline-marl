// What people do about what they see and hear. Ten times a second each person
// looks, listens, wonders and decides; every reaction starts with a beat you
// can read, and running straight at the thief is the last idea, not the first.
import { NAP, PACE, NOISE } from './tuning.js';
import { chase, drive, face, faceTo, go, stop, swivel, there } from './body.js';
import { RADIO, SECURITY, odd, sight } from './senses.js';
import { raiseAlarm, secs, setRoomLight, shutDoor, turnTo, wrap } from './building.js';
import { chat, company, endChat, listen, release, routine } from './people.js';
import { hurt } from './runner.js';
import { gear, wants } from './arms.js';
import { Exact } from '../level/exact.js';

const { atan2, cos, hypot, sin } = Exact;

export const THINK = 6; // ticks between thoughts
const STEP = THINK / 60;
// Modes in which someone already knows, or is busy with it.
const HOT = { challenge: 1, pursue: 1, strike: 1, reel: 1, call: 1, tell: 1, cower: 1, scream: 1, chase: 1, sidestep: 1, arm: 1, haul: 1 };
const EASY = { routine: 1, chat: 1, sleep: 1 };

export function enter(sim, a, mode, thought) {
  if (a.mode === 'chat' && mode !== 'chat') { const b = sim.actors[a.with]; a.with = -1; if (b && b.mode === 'chat' && b.with === a.id) { endChat(sim, b); if (EASY[a.mode] && mode === 'notice') faceTo(sim, b, a.x, a.y, 40, 0.12); } if (a.kind === 'cleaner') a.ears = 0.32; }
  if (mode !== 'routine' && mode !== 'notice') { release(sim, a); a.act = null; }
  if (a.skid) a.skid = a.open = a.floor = 0;
  a.mode = mode; a.since = sim.tick; a.step = 0; a.until = 0; a.glance = 0; a.side = 0; a.still = 'idle'; if (thought !== undefined) a.thought = thought; if (mode !== 'routine') stop(a);
}
export const hold = (sim, a, pose, ticks) => { a.hard = pose; a.hardT = sim.tick + ticks; a.frozen = Math.max(a.frozen, ticks); };
const believe = (sim, a, x, y, vx, vy, sure, kind) => { a.fx = x; a.fy = y; a.fvx = vx; a.fvy = vy; a.ft = sim.tick; a.sure = sure; a.fkind = kind; };
const beat = (sim, a) => secs(sim.T.react * (1 + 0.8 * a.tired - 0.35 * a.nerves));

export function think(sim, a) {
  if (a.down) { if (!a.dragged && sim.tick >= a.upAt) comeTo(sim, a, null); return; } if (a.floor > sim.tick) { a.sees = false; return; }
  a.room = sim.world.roomAt(a.x, a.y);
  if (a.nerves > 0) a.nerves = Math.max(0, a.nerves - STEP / sim.T.jumpy);
  a.tired = Math.min(1, a.tired + STEP * 0.0012); a.sharp = a.eyes * (1 - 0.28 * a.tired + 0.12 * a.nerves) * (a.mode === 'sleep' ? 0.12 : 1);
  if (a.missAt && sim.tick >= a.missAt && a.mode === 'routine') return miss(sim, a);
  look(sim, a); if (a.hideId >= 0) sim.reckon(a);
  MODES[a.mode](sim, a);
  const m = a.mode; a.mood = m === 'pursue' || m === 'haul' || m === 'strike' || m === 'chase' || m === 'sidestep' || m === 'arm' ? 'hunting' : m === 'scream' || m === 'tell' || m === 'cower' || m === 'leave' ? 'scared' : m === 'challenge' || m === 'call' || m === 'reel' || m === 'respond' || m === 'hold' ? 'alarmed'
    : m === 'notice' || m === 'inspect' || m === 'fix' || m === 'sniff' ? 'curious' : m === 'search' || m === 'help' || a.nerves > 0.3 ? 'wary' : a.tired > 0.62 ? 'tired' : 'calm';
}

// -------------------------------------------------------------------- eyes
function look(sim, a) {
  const p = sim.player, s = sight(sim, a), was = a.awareness, sec = SECURITY[a.kind], hot = HOT[a.mode];
  a.sees = s > 0;
  if (s > 0) {
    let k = sim.T.notice * s * odd(sim) * (a.mode === 'chat' ? 0.7 : 1) * (1 + 0.3 * a.nerves) * (was > 0.4 ? 1.25 : 1);
    if (hot) k *= 3.4; else { if (a.mode === 'search' || a.mode === 'respond' || a.mode === 'hold') k *= 1.5; k = Math.min(k, sim.T.notice * 1.7); if (sec && hypot(p.x - a.x, p.y - a.y) < 60) k = Math.max(k, 3.4 * s); } // even on edge, a face takes a moment
    if (!sec) k *= sim.alarm.phase < 2 && !p.dash && p.carrying === null && p.room >= 0 && sim.level.rooms[p.room].access === 'public' ? 0.12 : 0.8;
    a.awareness = Math.min(1, was + k * STEP);
    if (a.awareness > 0.3) { believe(sim, a, p.x, p.y, p.vx, p.vy, a.awareness, 'eye'); a.seenT = sim.tick; }
    if (p.hide < 0) a.hideId = -1; else if (a.awareness > 0.6) a.hideId = p.hide;
  } else if (sim.tick - a.seenT > 36 || was < 1) a.awareness = Math.max(0, was - sim.T.forget * STEP * (hot ? 0.5 : 1));
  if (a.awareness > sim.top) sim.top = a.awareness;
  if (a.awareness >= 1 && was < 1) {
    if (!sec) { if (!hot && a.mode !== 'leave') scream(sim, a); }
    else if (!hot) spotted(sim, a);
  } else if (a.awareness > 0.34 && was <= 0.34 && s > 0 && EASY[a.mode] && a.kind !== 'drone') notice(sim, a, p.x, p.y, 0.5 + a.awareness * 0.5, 'eye');
  if (!a.sees && sec && a.awareness < 0.9 && !p.hidden) { const dx = p.x - a.x, dy = p.y - a.y; if (dx * dx + dy * dy < 1900 && sim.tick > sim.nearAt && sim.tick - sim.hotAt > 180 && (a.nerves > 0.2 || EASY[a.mode]) && sim.world.clear(a.x, a.y, p.x, p.y, sim.shut)) sim.nearMiss(a, 'behind'); } // "Unseen" is a word for a quiet moment, never for a chase
  if ((sim.tick / THINK + a.id | 0) % 3 === 0 && a.kind !== 'drone' && a.kind !== 'hound') wrongThings(sim, a);
}
// Pats one pocket, then the other.
function miss(sim, a) {
  a.missAt = 0; const radio = a.mute; sim.say(a, radio ? 'no_radio' : 'no_phone', null, true); hold(sim, a, 'look', 70); a.nerves = Math.max(a.nerves, radio ? 0.7 : 0.25);
  if (!radio || sim.T.d < 1.6) { a.mute = false; return; } // left it upstairs, probably
  believe(sim, a, a.robX, a.robY, 0, 0, 0.6, 'robbed'); if (a.kind === 'captain' || a.kind === 'sentry') a.mute = false; else enter(sim, a, 'tell', 'where is my radio?');
}
// Things that are not as they should be.
function wrongThings(sim, a) {
  if (HOT[a.mode] || a.mode === 'sleep' || a.mode === 'leave') return; const bit = 1 << (a.id & 31);
  for (let i = 0; i < sim.evidence.length; i++) {
    const e = sim.evidence[i]; if (e.known & bit || e.by === a.id) continue;
    const dx = e.x - a.x, dy = e.y - a.y, d2 = dx * dx + dy * dy, far = e.nap ? (a.kind === 'captain' ? 120 : NAP) : e.kind === 'body' || e.kind === 'light' ? 210 : e.kind === 'vault' ? 240 : 150; if (d2 > far * far) continue;
    if (d2 > 900 && Math.abs(wrap(atan2(dy, dx) - a.facing - a.glance)) > sim.T.cone + 0.35) continue;
    if (e.kind === 'light' ? a.room !== e.ref && d2 > 150 * 150 : !sim.world.clear(a.x, a.y, e.x, e.y, sim.shut) && d2 > 700) continue;
    e.known |= bit; const big = e.kind === 'body' || e.kind === 'vault' || e.kind === 'gone', worker = !SECURITY[a.kind];
    if (worker && a.kind === 'worker' && (e.kind === 'door' || e.kind === 'coin')) continue;
    if (!big && sim.rand() > a.careful + a.nerves * 0.4 + (e.kind === 'ring' ? 0.5 : 0) + (e.kind === 'light' ? 0.15 : 0)) continue;
    if (a.mode === 'search' || a.mode === 'respond') { if (e.kind === 'body') { a.ref = e.ref; enter(sim, a, 'help', 'someone is down'); } continue; }
    a.ref = e.id; notice(sim, a, e.x, e.y, e.w + (big ? 1 : 0.2), e.kind); return;
  }
}
const SAY = { smoke: 'hm_smoke', eye: 'hm_eye', door: 'hm_door', light: 'hm_light', gone: 'hm_gone', glass: 'hm_glass', coin: 'hm_coin', ring: 'hm_ringer', body: 'hm', vault: 'hm_gone' };
export function notice(sim, a, x, y, pull, kind) {
  if (a.mode === 'notice') { if (pull > a.pull) { a.pull = pull; believe(sim, a, x, y, 0, 0, Math.min(0.8, pull), kind); a.fkind = kind; } return; }
  believe(sim, a, x, y, 0, 0, Math.min(0.8, pull), kind); a.pull = pull; const asleep = a.mode === 'sleep';
  a.wasAct = a.act; enter(sim, a, 'notice', kind === 'eye' ? 'saw something move' : kind === 'light' ? 'why is it dark?' : kind === 'door' ? 'that door was shut' : kind === 'coin' ? 'is that a coin?' : kind === 'ring' ? 'whose phone is that?' : kind === 'gone' || kind === 'vault' ? 'something is missing' : kind === 'body' ? 'someone on the floor' : kind === 'smoke' ? 'is something burning?' : 'heard something');
  a.until = sim.tick + beat(sim, a) + (asleep ? 40 : 0); sim.stats.notices++;
  if (kind === 'eye' && !asleep) { a.step = 1; a.until = sim.tick + secs(sim.range(0.8, 1.4)); faceTo(sim, a, x, y, 60, 0.24); hold(sim, a, 'look', 8); if (sim.rand() < 0.6) sim.say(a, 'hm_eye'); } // the head is round before the thought is finished
  sim.emit('notice', a.x, a.y, a.id, 0.3);
}

// -------------------------------------------------------------------- ears
const LOUD = { step: 0.5, dash: 0.95, door: 0.5, clink: 1.05, ring: 1.15, shout: 2.2, bark: 1.8, takedown: 0.9, rustle: 0.7, chute: 1.1, glass: 1.5, vault: 1, vent: 0.5, zap: 1.6, slam: 1.35 };
const TRICK = { clink: 1, ring: 1, slam: 1 }; // things a thief makes happen somewhere else
export function hear(sim, a, x, y, near, kind, thick) {
  const sec = SECURITY[a.kind], mine = kind !== 'shout' && kind !== 'bark';
  if (a.sees && HOT[a.mode]) return;
  if (HOT[a.mode] || a.mode === 'search' || a.mode === 'respond' || a.mode === 'hold') { // already hunting: this is news
    if (!sec || a.kind === 'sentry' || !(near > 0.25 || kind !== 'step')) return; if (kind === 'shout' && a.mode === 'call') return;
    if (a.mode === 'haul') return; const f = 60 * (1 - near);
    if (TRICK[kind] && a.kind === 'guard' && a.mode !== 'call' && sim.tick - a.seenT > sim.T.track) { // lost them, and there is a noise: that must be them. The first time, anyway
      if (sim.tick - a.heard < 200) return; const n = a.habit[kind] || 0; a.heard = sim.tick; a.habit[kind] = n + 1; if (sim.rand() < n * 0.36) { sim.say(a, 'trick', null, true); return; }
      const h = kind === 'slam' ? sim.hides.find((q) => hypot(q.sx - x, q.sy - y) < 3) : null; believe(sim, a, x, y, 0, 0, 0.7, kind); if (h && sim.count('haul') < 2) { a.hideId = h.id; a.thought = 'heard that locker'; return; }
      startSearch(sim, a, x, y, 2); a.thought = 'heard that'; hold(sim, a, 'look', 12); faceTo(sim, a, x, y, 20, 0.3); return;
    }
    believe(sim, a, x + sim.range(-f, f), y + sim.range(-f, f), 0, 0, 0.6, kind);
    if (a.mode === 'search' && sim.tick - a.heard > 90) { a.heard = sim.tick; startSearch(sim, a, a.fx, a.fy, 2); a.thought = 'heard that'; hold(sim, a, 'look', 14); faceTo(sim, a, x, y, 20, 0.3); }
    return;
  }
  if (a.mode === 'help' || a.mode === 'leave' || a.mode === 'fix') return;
  if (!mine) { // a colleague shouting, or the dog
    if (sec && a.kind !== 'sentry') { believe(sim, a, x, y, 0, 0, 0.7, kind); a.nerves = Math.max(a.nerves, 0.7); if (a.kind === 'hound') { enter(sim, a, 'sniff', 'something is up'); return; } enter(sim, a, 'respond', kind === 'bark' ? 'the dog has something' : 'somebody shouted'); a.gx = x; a.gy = y; a.until = sim.tick + beat(sim, a); sim.say(a, 'hm'); }
    else { a.nerves = Math.max(a.nerves, 0.6); if (EASY[a.mode]) notice(sim, a, x, y, 0.8, 'shout'); }
    return;
  }
  const h = kind === 'vault' ? 0 : a.habit[kind] || 0; let v = Math.sqrt(near) * (LOUD[kind] || 0.5) * (1 + 0.5 * a.nerves) * (sim.alarm.phase ? 1.25 : 1) / (1 + h * 0.3) * (thick ? 0.85 : 1);
  if (kind === 'step') { // most footsteps belong to somebody
    const r = sim.world.roomAt(x, y); for (const b of sim.actors) if (b !== a && !b.down && !b.gone && hypot(b.x - x, b.y - y) < 90) { v *= 0.55; break; } if (r >= 0 && sim.level.rooms[r].access === 'public') v *= 0.8;
    if (!sec) v *= 0.4;
  }
  if (a.kind === 'hound' && a.mode !== 'fetch') { if (v < 0.22) return; a.habit[kind] = h + 1; believe(sim, a, x, y, 0, 0, 0.6, kind); if (kind === 'clink') { enter(sim, a, 'fetch', 'coin! coin!'); return; } enter(sim, a, 'sniff', 'ears up'); a.until = sim.tick + beat(sim, a); sim.emit('notice', a.x, a.y, a.id, 0.2); return; }
  if (v < (a.kind === 'cleaner' ? 0.5 : 0.3)) return;
  if ((kind === 'dash' || kind === 'door') && racket(sim, a, x, y, v, sec)) return;
  const f = (thick ? 46 : 22) * (1 - near) * (1.5 - sim.T.d * 0.12); a.habit[kind] = h + 1; notice(sim, a, x + sim.range(-f, f), y + sim.range(-f, f), v, kind); if (kind === 'slam' && sim.rand() > h * 0.36) a.hunch = sim.hides.findIndex((q) => hypot(q.sx - x, q.sy - y) < 3);
}

// One thud is the pipes. Somebody running about is not: noise adds up, and
// whoever hears it once too often says so on the radio.
function racket(sim, a, x, y, v, sec) {
  if (sim.tick < sim.racketAt) return false; sim.racketAt = sim.tick + 40; sim.racket += sec ? 1 : 0.7;
  if (sim.racket < 3 || sim.alarm.phase > 1 || !RADIO[a.kind] || !EASY[a.mode] || a.mode === 'sleep') return false;
  sim.racket = 0; believe(sim, a, x, y, 0, 0, 0.6, 'dash'); a.news = 'running'; a.nerves = 1; enter(sim, a, 'call', 'someone is running about'); return true;
}

// ----------------------------------------------------- being seen is a scene
function spotted(sim, a) {
  const p = sim.player, fresh = sim.tick - sim.seenAt > 300; sim.seenAt = sim.tick; a.nerves = 1; sim.belief(p.x, p.y);
  // The jolt of being seen comes once a scene: the same eyes finding you again are 'notice', loud.
  if (sim.tick > a.jolt && (fresh || sim.tick > sim.joltAt)) { sim.emit('spot', a.x, a.y, a.id, 0.9); sim.joltAt = sim.tick + secs(4); } else sim.emit('notice', a.x, a.y, a.id, 0.7);
  a.jolt = sim.tick + secs(12); if (fresh) sim.stats.spotted++;
  if (a.kind === 'drone') { if (a.mode !== 'call') enter(sim, a, 'call', 'TARGET FOUND'); return; }
  if (a.kind === 'hound') { enter(sim, a, 'chase', 'you!'); return; }
  if (!fresh || a.mode === 'search' || a.mode === 'respond' || a.mode === 'hold') { const d = hypot(p.x - a.x, p.y - a.y); if (a.mode === 'hold' && d > (a.role ? 120 : 210)) { a.thought = 'not past me'; if (sim.tick - sim.radioAt > secs(6)) sim.report({ kind: 'seen', x: p.x, y: p.y, vx: p.vx, vy: p.vy, sure: 1, by: a.id }); return; } enter(sim, a, 'challenge', 'there you are'); a.until = sim.tick + secs(sim.T.challenge * 0.6); } else { enter(sim, a, 'challenge', 'who is that?'); a.until = sim.tick + secs(sim.T.challenge * (1 + 0.4 * a.tired)); }
  if (hypot(p.x - a.x, p.y - a.y) < 46) a.until = sim.tick + Math.round((a.until - sim.tick) * 0.45); // an arm's length away: no speeches
  hold(sim, a, 'point', a.until - sim.tick); sim.say(a, 'spot', null, true); sim.shout(a);
}
function scream(sim, a) {
  sim.seenAt = sim.tick; a.nerves = 1; a.shock++; const again = a.shock > 1;
  if (again) { sim.emit('spot', a.x, a.y, a.id, 0.3); enter(sim, a, 'leave', 'no job is worth this'); hold(sim, a, 'startle', secs(0.4)); a.wait = sim.tick + secs(0.4); a.step = 1; sim.say(a, 'go_home', null, true); return; } // twice is enough for anybody
  sim.emit('spot', a.x, a.y, a.id, 0.6); sim.stats.screams++;
  enter(sim, a, 'scream', 'a stranger!'); hold(sim, a, 'startle', secs(0.55)); a.until = sim.tick + secs(0.55); sim.say(a, 'scream', null, true); if (a.nerve < 0.7) sim.shout(a, 0.6);
}
// Who is nearest that could help, that this person would think to run to.
function helper(sim, a) { let best = null, bd = Infinity; for (const b of sim.actors) if (b !== a && (b.kind === 'guard' || b.kind === 'sentry' || b.kind === 'captain') && !b.down && !b.gone) { const d = hypot(b.x - a.x, b.y - a.y); if (d < bd) { bd = d; best = b; } } return best; }

export function calmDown(sim, a, thought) { enter(sim, a, 'routine', thought); a.act = null; a.walking = false; }
function afterwards(sim, a, thought) { // nothing more to do about it, for now
  if (sim.alarm.phase === 3 && SECURITY[a.kind] && a.kind !== 'hound') return sim.nextDuty(a);
  calmDown(sim, a, thought);
}
function comeTo(sim, a, by) {
  sim.unseat(a); a.tidy = false; a.down = false; a.awareness = 0; a.nerves = 1; a.tired = Math.max(0, a.tired - 0.3); sim.clearEvidence('body', a.id); enter(sim, a, 'wake', 'my head...'); hold(sim, a, 'rise', RISE); a.until = sim.tick + secs(1.6); sim.say(a, 'wake', null, true); a.helped = !!by;
}

function speedOf(sim, a, base) { // legs, breath and all
  if (a.puffed > sim.tick) return PACE.walk * 0.84;
  if (a.stamina <= 0) { a.puffed = sim.tick + secs(1.6); a.stamina = sim.T.stamina * 0.7; sim.say(a, 'winded'); return PACE.walk * 0.84; }
  a.stamina -= STEP; return base;
}
const rest = (sim, a) => { if (a.stamina < sim.T.stamina) a.stamina += STEP * 0.5; };

// Look around a place: turn this way, that way, and take it in.
function scan(sim, a, turns, each) {
  const n = Math.floor((sim.tick - a.at0) / each); if (n >= turns) return true;
  if (n !== a.turn) { a.turn = n; face(sim, a, a.scan + (n % 2 ? 1 : -1) * (0.7 + 0.5 * n), each, 0.1); }
  a.still = 'look'; return false;
}
const startScan = (sim, a) => { a.at0 = sim.tick; a.turn = -1; a.scan = a.facing; };

export const MODES = {
  down() {},
  routine(sim, a) { rest(sim, a); routine(sim, a); if (a.mode === 'routine' && (sim.tick / THINK + a.id | 0) % 5 === 0 && a.step === 1) company(sim, a); },
  chat(sim, a) { rest(sim, a); chat(sim, a); },
  sleep(sim, a) { a.still = 'sit'; if (sim.tick % 420 < 6 && sim.rand() < 0.5) sim.say(a, 'asleep'); if (!a.act || sim.tick > a.until) { a.mode = 'routine'; a.act = null; } },

  // Something. Stop, finish the word, look over, decide.
  notice(sim, a) {
    if (a.step === 0) { a.still = 'idle'; if (sim.tick < a.until) return; a.step = 1; a.until = sim.tick + secs(sim.range(0.7, 1.3)); faceTo(sim, a, a.fx, a.fy, 80, 0.16); if (sim.rand() < 0.75) sim.say(a, SAY[a.fkind] || 'hm'); return; }
    a.still = 'look'; if (a.sees) { const p = sim.player; faceTo(sim, a, p.x, p.y, 12, 0.2); if (a.awareness > 0.34) { a.until = Math.max(a.until, sim.tick + 24); if (a.awareness > 0.5 && a.kind === 'guard' && hypot(p.x - a.x, p.y - a.y) > 80) { a.thought = 'who is that over there?'; chase(sim, a, p.x, p.y, PACE.brisk); } return; } }
    else if (a.walking && a.fkind === 'eye') { if (sim.tick - a.seenT < 60) return; a.walking = false; }
    if (sim.tick < a.until) return;
    const k = a.fkind, thing = sim.evidence.find((e) => e.id === a.ref), sec = SECURITY[a.kind], maybe = sim.hides[a.hunch]; a.hunch = -1;
    if (maybe && (k === 'slam' || k === 'eye') && a.kind === 'guard' && maybe.blown <= sim.tick && (k === 'slam' || sim.rand() < sim.T.checkHide + 0.35)) { a.places = [{ x: maybe.sx, y: maybe.sy, hide: maybe.id, face: maybe.face, sure: 1 }]; a.at = 0; sim.say(a, 'go_look'); enter(sim, a, 'search', k === 'slam' ? 'that was the locker' : 'something went in there'); a.quietly = true; return; }
    if (k === 'body') { if (!sec && a.nerve < 0.75 && !thing?.nap) return scream(sim, a); a.ref = thing ? thing.ref : -1; if (a.ref < 0) return calmDown(sim, a); return enter(sim, a, 'help', 'someone is down!'); }
    if (k === 'vault' || k === 'gone') { a.nerves = 1; if (RADIO[a.kind]) { a.news = k === 'vault' ? 'vault' : 'theft'; return enter(sim, a, 'call', 'calling this in'); } return enter(sim, a, 'tell', 'someone has to know'); }
    if (thing && (k === 'door' || k === 'light' || k === 'coin' || k === 'ring') && a.kind !== 'sentry') { enter(sim, a, 'fix', k === 'door' ? 'going to shut it' : k === 'light' ? 'getting the light' : 'picking it up'); return; }
    const close = hypot(a.fx - a.x, a.fy - a.y) < 170 && (k === 'vault' || k === 'glass' || k === 'takedown' || k === 'ring' || sim.alarm.phase > 0);
    if (a.kind === 'captain' || (a.kind === 'sentry' && !(close && sim.rand() < a.careful + 0.25))) { a.nerves = Math.min(1, a.nerves + 0.25); sim.say(a, 'dismiss_wary', { me: a.name }); calmDown(sim, a, 'staying put, listening'); if (a.kind === 'sentry') listen(sim, a, a.fx, a.fy); return; }
    const drive = a.pull * 0.6 + a.curious * 0.3 + a.nerves * 0.35 + (sim.alarm.phase ? 0.2 : 0) + sim.T.d * 0.03 + (k === 'clink' || k === 'ring' ? 0.2 : 0) - (sec ? 0 : 0.35);
    if (drive > 0.5 + sim.rand() * 0.3) { sim.say(a, 'go_look'); enter(sim, a, 'inspect', `checking ${sim.roomName(sim.world.roomAt(a.fx, a.fy))}`); }
    else { a.nerves = Math.min(1, a.nerves + 0.16); if (sim.rand() < 0.8) sim.say(a, a.nerves > 0.45 ? 'dismiss_wary' : 'dismiss', { me: a.name }); calmDown(sim, a, a.nerves > 0.45 ? 'something is off tonight' : 'probably nothing'); a.act = a.wasAct || null; if (a.act) { a.step = 0; } }
  },
  // Walk over and see for yourself.
  inspect(sim, a) {
    rest(sim, a);
    if (a.step === 0) { a.step = 1; if (!go(sim, a, a.fx, a.fy, PACE.brisk, false) && !there(a, 40)) { startScan(sim, a); a.step = 2; } }
    if (a.step === 1) { a.glance = 0.45 * sin(sim.tick / 26); if (a.walking) return; a.step = 2; a.glance = 0; startScan(sim, a); }
    if (a.sees && a.awareness > 0.3) { faceTo(sim, a, sim.player.x, sim.player.y, 12, 0.14); return; }
    if (!scan(sim, a, 3, 48)) return;
    if (sim.rand() < (sim.T.checkHide + 0.3 * a.wise) * (0.4 + 0.6 * a.careful) && a.step === 2) { a.step = 3; const h = sim.hideNear(a.x, a.y, 150); if (h) { a.places = [{ x: h.sx, y: h.sy, hide: h.id, face: h.face }]; a.at = 0; enter(sim, a, 'search', 'one look in there'); a.step = 1; a.quietly = true; return; } }
    a.nerves = Math.min(1, a.nerves + 0.22); a.odd++; sim.say(a, 'found_nothing');
    if (RADIO[a.kind] && a.odd >= 3 && sim.T.d > 2.2 && sim.alarm.phase === 0 && sim.rand() < a.careful) { a.odd = 0; a.news = 'odd'; return enter(sim, a, 'call', 'third time tonight, calling it in'); }
    calmDown(sim, a, 'nobody there');
  },
  // Put it right: shut the door, find the switch, pocket the coin.
  fix(sim, a) {
    const e = sim.evidence.find((q) => q.id === a.ref); if (!e) return calmDown(sim, a, 'sorted');
    if (a.step === 0) { a.step = 1; const s = e.kind === 'light' ? sim.switches.find((q) => q.room === e.ref) : null; const m = e.kind === 'door' ? sim.world.door[e.ref] : null, side = m ? Math.sign((a.x - m.x) * m.nx + (a.y - m.y) * m.ny) || 1 : 0; a.gx = s ? s.x : m ? m.x + m.nx * 24 * side : e.x; a.gy = s ? s.y : m ? m.y + m.ny * 24 * side : e.y; go(sim, a, a.gx, a.gy, PACE.brisk * 0.85); }
    if (a.walking) { a.glance = 0.4 * sin(sim.tick / 30); return; } if (a.step === 1) { a.step = 2; hold(sim, a, 'interact', 30); faceTo(sim, a, e.x, e.y, 30, 0.2); a.until = sim.tick + 30; return; }
    if (sim.tick < a.until) return;
    if (e.kind === 'door') { shutDoor(sim, e.ref, a.id); sim.say(a, 'fix_door'); } else if (e.kind === 'light') { setRoomLight(sim, e.ref, true, a.x, a.y, false); sim.say(a, 'fix_light'); } else sim.pickUp(e, a);
    sim.clearEvidence(e.kind, e.ref); a.nerves = Math.min(1, a.nerves + (e.kind === 'light' ? 0.3 : 0.18)); a.odd++; startScan(sim, a); a.mode = 'inspect'; a.step = 2; a.fx = a.x; a.fy = a.y; a.thought = 'having a look round';
  },

  // "Hey! You there!" A breath in which to be gone.
  challenge(sim, a) {
    const p = sim.player; if (a.sees) faceTo(sim, a, p.x, p.y, 12, 0.2); a.still = 'point'; if (sim.tick < a.until) return;
    a.callAt = RADIO[a.kind] && sim.tick - sim.radioAt > secs(5) ? sim.tick + secs(sim.T.radio) : 0;
    const d = hypot(p.x - a.x, p.y - a.y);
    if (a.sees && d > 70 && d < 215 && ready(sim, a) && sim.rand() < (a.kind === 'guard' ? 0.3 : 0.75)) return blow(sim, a, 'aim', 'stop or I fire');
    if (a.kind === 'sentry' && d > 170) { a.news = 'seen'; return enter(sim, a, 'call', 'not leaving this door'); }
    if (a.kind === 'captain' && d > 150) { a.news = 'seen'; return enter(sim, a, 'call', 'all units'); }
    if (d > 90 && sim.count('pursue') + sim.count('strike') >= Math.floor(sim.T.chasers + ((a.id * 7919) % 100) / 100)) return around(sim, a); // enough legs behind them: get in front
    enter(sim, a, 'pursue', 'after them'); a.stamina = Math.max(a.stamina, sim.T.stamina * 0.6);
  },
  pursue(sim, a) {
    const p = sim.player, since = sim.tick - a.seenT, run = PACE.walk * sim.T.run; a.still = 'look';
    if (a.callAt && sim.tick >= a.callAt) { a.callAt = 0; if (since < 90) sim.report({ kind: 'seen', x: a.fx, y: a.fy, vx: a.fvx, vy: a.fvy, sure: 1, by: a.id }); else sim.emit('radio', a.x, a.y, a.id, 0.2); }
    else if (a.callAt && a.callAt - sim.tick === secs(sim.T.radio) - THINK) sim.emit('radio', a.x, a.y, a.id, 0.3);
    if (a.sees || since < sim.T.track) {
      if (p.hidden && p.hide >= 0) { a.hideId = p.hide; return; } sim.seenAt = sim.tick; sim.alarm.quiet = 0;
      const d = hypot(p.x - a.x, p.y - a.y);
      if (a.kind === 'sentry' && a.home >= 0) { const h = sim.level.spots[a.home]; if (hypot(a.x - h.x, a.y - h.y) > 180) { a.news = 'seen'; return enter(sim, a, 'call', 'not leaving this door for long'); } }
      if (attack(sim, a, d)) return;
      const go = speedOf(sim, a, run), q = flank(sim, a, d); chase(sim, a, q.x, q.y, go);
      if (sim.tick % 150 < THINK && sim.rand() < 0.5) sim.say(a, 'chase'); a.lostAt = 0; return;
    }
    if (!a.lostAt) { // they were right here
      a.lostAt = sim.tick; const g = sim.T.guess; let x = a.fx + a.fvx * g, y = a.fy + a.fvy * g; if (!sim.world.clear(a.fx, a.fy, x, y, sim.shut)) { x = a.fx + a.fvx * 0.2; y = a.fy + a.fvy * 0.2; }
      a.gx = x; a.gy = y; go(sim, a, x, y, speedOf(sim, a, run), false); a.thought = 'round here somewhere';
    }
    a.pace = speedOf(sim, a, run); if (a.walking && since < secs(6)) return;
    sim.emit('lost', a.x, a.y, a.id, 0.4); sim.say(a, 'lost', null, true); sim.stats.escapes++; sim.tally('slip', 40);
    startSearch(sim, a, a.gx, a.gy, 0); hold(sim, a, 'look', 22);
  },
  // Wind up, let go, pay for it. Every blow can be read, and none can be strolled away from.
  strike(sim, a) {
    if (a.step !== 3 || sim.tick < a.until) return;
    if (a.kind === 'hound') return enter(sim, a, 'chase', 'again!'); if (a.kind === 'drone') { a.news = 'seen'; return enter(sim, a, 'call', 'TARGET FOUND'); }
    enter(sim, a, 'pursue', 'after them'); a.lostAt = 0;
  },

  reel(sim, a) {
    if (sim.tick < a.until) return; const fell = a.floor > 0; a.floor = 0; const since = sim.tick - a.seenT;
    if (!SECURITY[a.kind]) return scream(sim, a); if (a.kind === 'hound') return enter(sim, a, 'chase', 'again!');
    const t = gear(sim, a), radio = RADIO[a.kind] && !a.mute; if (t && hypot(t.x - a.x, t.y - a.y) < 20 + hypot(sim.player.x - t.x, sim.player.y - t.y)) { enter(sim, a, 'arm', 'where is it?'); a.ref = t.id; return; }
    if (since < sim.T.track + 90) { enter(sim, a, 'pursue', 'after them'); a.lostAt = 0; if (fell && radio) a.callAt = sim.tick + secs(sim.T.radio); return; } // nobody takes a fall quietly
    if (fell && radio && sim.alarm.phase < 2) { a.news = 'down'; return enter(sim, a, 'call', 'someone jumped me'); } startSearch(sim, a, a.fx, a.fy, 1);
  },
  // Their own baton, over there. First things first.
  arm(sim, a) {
    const t = sim.things.find((q) => q.id === a.ref), p = sim.player; if (a.sees) sim.seenAt = sim.tick;
    if (!t || !wants(a, t) || sim.tick - a.since > 150) { if (a.news === 'down') { a.fx = a.hitX; a.fy = a.hitY; if (RADIO[a.kind]) return enter(sim, a, 'call', 'someone jumped me'); a.news = null; } if (sim.tick - a.seenT < sim.T.track + 60) { enter(sim, a, 'pursue', 'after them'); a.lostAt = 0; if (RADIO[a.kind] && !a.mute) a.callAt = sim.tick + secs(sim.T.radio); return; } return startSearch(sim, a, a.fx, a.fy, 1); }
    if (attack(sim, a, hypot(p.x - a.x, p.y - a.y))) return; chase(sim, a, t.x, t.y, PACE.hurry);
  },
  sidestep(sim, a) { if (sim.tick < a.until) return; enter(sim, a, 'pursue', 'nearly had me'); a.lostAt = 0; },

  // Radio: it takes as long as it takes to say it.
  call(sim, a) {
    const p = sim.player; if (a.step === 0) { a.step = 1; a.until = sim.tick + secs(sim.T.radio * (a.kind === 'captain' || a.kind === 'drone' ? 0.6 : 1)); sim.emit('radio', a.x, a.y, a.id, 0.3); }
    a.still = 'radio'; if (a.sees) { faceTo(sim, a, p.x, p.y, 12, 0.16); a.fx = p.x; a.fy = p.y; a.fvx = p.vx; a.fvy = p.vy; if (a.kind === 'drone') { const d = hypot(p.x - a.x, p.y - a.y); if (d < 200 && ready(sim, a)) return blow(sim, a, 'aim', 'DISCHARGE'); if (d > 90) chase(sim, a, p.x, p.y, 118); else a.walking = false; } }
    if (sim.tick < a.until) return;
    const news = a.news || 'seen'; a.news = null; const sent = sim.report({ kind: news, x: a.fx, y: a.fy, vx: a.fvx, vy: a.fvy, sure: news === 'odd' ? 0.4 : 1, by: a.id });
    if (a.kind === 'sentry' || a.kind === 'drone') a.hideId = -1;
    if (!sent) { sim.say(a, 'lost'); if (a.kind !== 'sentry') return enter(sim, a, 'tell', 'radio is dead, going myself'); }
    if (a.kind === 'drone') { if (a.sees) { a.step = 0; a.news = 'seen'; } else enter(sim, a, 'sweep', 'SCANNING'); return; }
    if (a.kind === 'sentry') { a.nerves = 1; return calmDown(sim, a, 'holding this door'); }
    if (a.kind === 'captain') { a.nerves = 1; return enter(sim, a, 'command', 'running the search'); }
    if (news === 'odd') return afterwards(sim, a, 'eyes open'); if (a.sees) return enter(sim, a, 'pursue', 'after them');
    startSearch(sim, a, a.fx, a.fy, 0);
  },
  // Someone called; go there, and spread out.
  respond(sim, a) {
    if (sim.tick < a.until) { a.still = 'radio'; return; }
    if (a.step === 0) { a.step = 1; const pace = sim.vault?.called && !sim.vault.taken ? PACE.walk * sim.T.run * 0.96 : haste(sim); if (!go(sim, a, a.gx, a.gy, pace, false)) { const h = sim.world.heart[sim.world.roomAt(a.gx, a.gy)]; if (h) go(sim, a, h.x, h.y, pace); } }
    a.glance = 0.3 * sin(sim.tick / 20); if (a.walking) return; a.glance = 0; startSearch(sim, a, a.gx, a.gy, 0);
  },
  // Stand in the doorway they would have to use.
  hold(sim, a) {
    if (a.step === 0) { a.step = 1; go(sim, a, a.gx, a.gy, haste(sim), false); }
    if (a.walking) return; if (a.step === 1) { a.step = 2; a.until = sim.tick + secs(sim.range(9, 15) * (sim.alarm.phase === 3 ? 2 : 1)); sim.say(a, 'hold_door'); a.scan = a.gf; }
    a.still = 'look'; face(sim, a, a.scan + 0.9 * sin((sim.tick - a.since) / 46), 12, 0.08); if (sim.tick > a.until) { if (a.role === 'post' && sim.alarm.phase === 2) { a.until = sim.tick + secs(6); a.thought = 'nobody gets in here'; return; } a.role = null; afterwards(sim, a, 'back to it'); }
  },
  // Where would I hide? Then go and look, one place after another.
  search(sim, a) {
    rest(sim, a); const pl = a.places[a.at]; if (!pl) return giveUp(sim, a);
    if (a.sees && a.awareness > 0.25) { a.walking = false; faceTo(sim, a, sim.player.x, sim.player.y, 12, 0.18); a.still = 'look'; if (a.step === 1) a.step = 0; return; }
    if (a.step === 0) { a.step = 1; if (!go(sim, a, pl.x, pl.y, sim.alarm.phase >= 2 ? PACE.brisk * 1.12 : PACE.brisk, pl.hide >= 0) && !there(a, 30)) { a.at++; a.step = 0; return; } sim.claim(a, pl); }
    if (a.step === 1) { a.glance = 0.6 * sin(sim.tick / 22 + a.id); if (a.walking) return; a.glance = 0; a.step = 2; startScan(sim, a); if (pl.hide >= 0) { faceTo(sim, a, sim.hides[pl.hide].x, sim.hides[pl.hide].y, 60, 0.2); a.sure2 = pl.sure || a.hideId === pl.hide ? 1 : Math.min(0.95, sim.T.checkHide + 0.3 * a.wise + (a.seek >= 0 ? 0.3 : 0)); a.until = sim.tick + 26; a.still = 'look'; } }
    if (pl.hide >= 0) {
      const h = sim.hides[pl.hide]; if (a.step === 2) { if (sim.tick < a.until) return; if (sim.rand() > a.sure2) { if (sim.player.hide === pl.hide) sim.nearMiss(a, 'locker'); a.hideId = -1; a.at++; a.step = 0; return; } a.step = 3; a.until = sim.tick + 30; sim.say(a, a.wise ? 'check_again' : 'check_hide'); hold(sim, a, 'interact', 30); if (sim.player.hide === pl.hide) { sim.player.burst = 30 + secs(0.18); sim.emit('windup', h.x, h.y, a.id, 0.35); } return; }
      if (sim.tick < a.until) return; a.hideId = -1; if (sim.player.hide === pl.hide) return sim.found(a); sim.spoil(pl.hide, 5); sim.emit('unhide', h.x, h.y, h.id, 0.25); if (sim.pullOut(a, h.id)) return; a.at++; a.step = 0; return;
    }
    if (!scan(sim, a, 2, 34)) return; if (sim.rand() < 0.3) sim.say(a, 'search'); a.at++; a.step = 0;
  },
  // Workers find someone with a radio.
  scream(sim, a) { const p = sim.player; faceTo(sim, a, p.x, p.y, 10, 0.3); if (sim.tick < a.until) return; if (a.nerve > 0.42 || hypot(p.x - a.x, p.y - a.y) > 150) enter(sim, a, 'tell', 'find security!'); else enter(sim, a, 'cower', 'please go away'); },
  tell(sim, a) {
    const g = helper(sim, a); if (!g || sim.tick - a.since > secs(26)) return enter(sim, a, 'cower', 'nobody is coming');
    const d = hypot(g.x - a.x, g.y - a.y); if (d > 46 || !sim.world.clear(a.x, a.y, g.x, g.y, sim.shut)) { chase(sim, a, g.x, g.y, SECURITY[a.kind] ? PACE.hurry : PACE.flee * (0.86 + 0.14 * a.nerve)); if (a.noWay) enter(sim, a, 'cower', 'no way through'); return; }
    a.walking = false; faceTo(sim, a, g.x, g.y, 60, 0.3); const room = sim.world.roomAt(a.fx, a.fy); if (a.mute) { a.mute = false; a.missAt = 0; } /* here, take my spare */ sim.say(a, a.fkind === 'robbed' ? 'tell_radio' : 'tell', { room: sim.roomName(room), name: g.name }, true); sim.stats.told++;
    if (!HOT[g.mode] && !g.down) { g.nerves = 1; believe(sim, g, a.fx, a.fy, 0, 0, 0.8, 'told'); faceTo(sim, g, a.x, a.y, 60, 0.2); if (RADIO[g.kind] && (g.kind !== 'guard' || sim.T.d > 2)) { g.news = a.fkind === 'gone' || a.fkind === 'vault' ? 'theft' : 'told'; enter(sim, g, 'call', `${a.name} saw someone`); } else { enter(sim, g, 'respond', `${a.name} saw someone`); g.gx = a.fx; g.gy = a.fy; g.until = sim.tick + 40; } g.hideId = a.hideId; sim.say(g, 'told'); raiseAlarm(sim, 1, a.x, a.y); } else if (g.hideId < 0) g.hideId = a.hideId; // busy now, and they know where to go after
    if (SECURITY[a.kind]) return startSearch(sim, a, a.fx, a.fy, 0); a.nerves = 0.8; a.hideId = -1; // said once: it is for the guards to see to
    if (sim.rand() > a.nerve + 0.15) { enter(sim, a, 'leave', 'had enough for one night'); return; } calmDown(sim, a, 'told security'); a.until = 0;
  },
  cower(sim, a) { a.still = 'sit'; a.glance = 0; if (a.step === 0) { a.step = 1; a.until = sim.tick + secs(sim.range(14, 26)); const c = sim.corner(a); go(sim, a, c.x, c.y, PACE.flee * 0.8, false); if (sim.rand() < 0.6) sim.say(a, 'cower'); } if (!a.walking && sim.tick > a.until && !a.sees) { if (a.nerve > 0.3 && a.told !== sim.seenAt) { a.told = sim.seenAt; enter(sim, a, 'tell', 'I have to tell someone'); } else calmDown(sim, a, 'back to work, somehow'); } },
  // Out, in an orderly fashion.
  leave(sim, a) {
    if (a.step === 0) { a.step = 1; a.wait = sim.tick + secs(sim.range(0.5, 5)); } if (a.step === 1) { a.still = 'look'; if (sim.tick < a.wait) return; a.step = 2; if (sim.rand() < 0.7) sim.say(a, sim.alarm.phase === 3 ? 'evacuate' : 'go_home'); const e = sim.frontDoor(); go(sim, a, e.x + sim.range(-26, 26), e.y + sim.range(-26, 26), PACE.brisk * (0.9 + 0.3 * sim.rand())); }
    if (sim.alarm.phase === 0 && !sim.goal.vault && a.step >= 2 && a.shock < 3) { sim.say(a, 'back_work', null, true); a.nerves = 0.5; calmDown(sim, a, 'false alarm, apparently'); return; } // the coffee is still warm
    if (a.walking) return; a.still = 'chat'; if (a.step === 2) { a.step = 3; a.until = sim.tick + secs(sim.range(20, 45)); } if (sim.tick > a.until) { a.gone = true; a.x = a.y = -999; }
  },
  // Down on one knee beside a friend.
  help(sim, a) {
    const b = sim.actors[a.ref], nap = b?.seat; if (!b || !b.down) return calmDown(sim, a, 'thank goodness'); if (b.gone || b.hide >= 0) { a.nerves = 1; return startSearch(sim, a, a.x, a.y, 0); } // gone again, while they were on their way
    if (a.step === 0) { a.step = 1; if (!nap && RADIO[a.kind] && sim.T.d > 2.6 && sim.tick - sim.radioAt > secs(4)) { a.fx = b.x; a.fy = b.y; sim.report({ kind: 'down', x: b.x, y: b.y, vx: 0, vy: 0, sure: 0.6, by: a.id, who: b.name }); } go(sim, a, b.x, b.y, PACE.hurry, false); }
    if (hypot(b.x - a.x, b.y - a.y) > 24 && a.walking) return; a.walking = false; if (a.step === 1) { a.step = 2; a.until = sim.tick + secs(2); sim.say(a, nap ? 'nap' : 'woken', { name: b.name }, true); } a.still = 'inspect'; faceTo(sim, a, b.x, b.y, 12, 0.2);
    if (sim.tick < a.until) return; comeTo(sim, b, a); if (nap) { a.nerves = Math.max(a.nerves, 0.5); return calmDown(sim, a, 'asleep, on a night like this'); } a.nerves = 1; if (sim.alarm.phase < 2 && RADIO[a.kind]) { a.fx = b.x; a.fy = b.y; a.news = 'down'; enter(sim, a, 'call', 'someone did this'); } else if (SECURITY[a.kind]) startSearch(sim, a, b.x, b.y, 0); else enter(sim, a, 'tell', 'get security');
  },
  wake(sim, a) {
    a.still = 'brace'; if (sim.tick < a.until) return; if (a.bare && a.floored && !a.said) { a.said = 1; a.nerves = 1; sim.say(a, 'no_weapon', null, true); a.until = sim.tick + secs(0.7); hold(sim, a, 'look', 30); return; } a.said = 0;
    const t = gear(sim, a); if (t) { enter(sim, a, 'arm', 'there it is'); a.ref = t.id; a.news = 'down'; return; }
    if (a.helped || !RADIO[a.kind]) { if (SECURITY[a.kind]) return startSearch(sim, a, a.x, a.y, 2); return enter(sim, a, 'tell', 'someone jumped me'); } a.fx = a.hitX; a.fy = a.hitY; a.news = 'down'; enter(sim, a, 'call', 'someone jumped me'); },

  // The captain thinks in rooms: who has looked where, and where next.
  command(sim, a) { a.still = 'radio'; if (sim.alarm.phase < 2 && sim.tick - a.since > secs(6)) { sim.say(a, 'stand_down'); return calmDown(sim, a, 'back to the screens'); } if (sim.tick % 90 < THINK) sim.order(a); if (a.sees && a.awareness >= 1 && hypot(sim.player.x - a.x, sim.player.y - a.y) < 190) enter(sim, a, 'pursue', 'I will do it myself'); },
  // The dog asks one thing: where does this smell go?
  sniff(sim, a) {
    if (sim.tick < a.until) { a.still = 'look'; faceTo(sim, a, a.fx, a.fy, 12, 0.2); return; } if (a.step === 0) { a.step = 1; a.trail = -1; go(sim, a, a.fx, a.fy, 92, false); a.at0 = sim.tick; }
    const s = sim.scentNear(a.x, a.y, a.trail); if (s >= 0) { a.trail = s; a.thought = 'on the scent'; a.at0 = sim.tick; const c = sim.scent[s]; a.pace = 88; go(sim, a, c.x, c.y, 60 + 8 * sim.T.d, false); a.still = 'inspect'; if (sim.tick % 120 < THINK) sim.say(a, 'sniff'); }
    else if (!a.walking) { a.still = 'inspect'; face(sim, a, a.facing + 0.8, 8, 0.1); } if (sim.tick - a.at0 > secs(5)) { a.nerves = 0.4; calmDown(sim, a, 'lost the smell'); }
  },
  fetch(sim, a) { const c = sim.things.find((t) => t.kind === 'coin'); if (a.step === 0) { a.step = 1; go(sim, a, a.fx, a.fy, 120, false); sim.emit('bark', a.x, a.y, a.id, 0.25); } if (a.walking) return; if (a.step === 1) { a.step = 2; hold(sim, a, 'interact', 30); a.until = sim.tick + secs(sim.range(5, 9)); if (c && hypot(c.x - a.x, c.y - a.y) < 60) sim.removeThing(c.id); sim.say(a, 'dog_play'); } a.still = 'sit'; if (sim.tick > a.until) calmDown(sim, a, 'good boy'); },
  chase(sim, a) {
    const p = sim.player, d = hypot(p.x - a.x, p.y - a.y), since = sim.tick - a.seenT; if (a.sees) { sim.seenAt = sim.tick; sim.alarm.quiet = 0; }
    if (p.hidden && d < 40) { a.walking = false; a.still = 'point'; if (sim.tick > a.until) { bark(sim, a); if (p.hide >= 0) sim.tip(p.hide, a, 420); } if (sim.tick - a.since > secs(9)) calmDown(sim, a, 'nobody listens'); return; }
    if (since > secs(2.2)) { enter(sim, a, 'sniff', 'where did you go'); return; }
    if (a.sees && d < 88 && sim.tick > a.coolAt && p.safe < 12 && crowding(sim) < 3) return blow(sim, a, 'leap', 'got you');
    chase(sim, a, p.x, p.y, sim.tick < a.coolAt ? 96 : 128 + 6 * sim.T.d); if (sim.tick > a.until && d < 170) bark(sim, a);
  },
  sweep(sim, a) { if (a.walking) { a.glance = 0.5 * sin(sim.tick / 25); return; } if (sim.alarm.phase < 2) { a.still = 'idle'; if (sim.tick % 600 < THINK) { a.gone = true; a.x = a.y = -999; } return; } const r = sim.likelyRoom(a), h = sim.somewhere(r); a.thought = `SCANNING ${sim.roomName(r).toUpperCase()}`; go(sim, a, h.x, h.y, 88, false); },
};
function bark(sim, a) { a.until = sim.tick + secs(1.1); sim.emit('bark', a.x, a.y, a.id, 1); sim.say(a, 'bark', null, true); sim.noise(a.x, a.y, NOISE.bark, 'bark', a.id); }

// A second pair of legs goes round, or keeps the door.
function around(sim, a) {
  const p = sim.player, clever = sim.rand() < sim.T.cutoff; if (!clever) { a.news = 'seen'; return enter(sim, a, 'call', 'calling it in'); }
  const g = sim.choke(p.x + p.vx * 1.4, p.y + p.vy * 1.4, a); if (!g) { a.news = 'seen'; return enter(sim, a, 'call', 'calling it in'); }
  enter(sim, a, 'hold', 'cutting them off'); a.gx = g.x; a.gy = g.y; a.gf = g.face;
}
export function startSearch(sim, a, x, y, few) {
  const n = few || Math.max(1, Math.floor(sim.T.places + sim.rand())); a.places = sim.placesNear(a, x, y, n); a.at = 0; a.quietly = false; a.seek = -1; enter(sim, a, 'search', 'searching'); sim.emit('search', a.x, a.y, a.id, 0.3); if (sim.rand() < 0.5) sim.say(a, 'search');
}
function giveUp(sim, a) {
  if (a.seek >= 0 && sim.unfound(a)) return;
  sim.emit('give_up', a.x, a.y, a.id, 0.2); a.nerves = Math.max(a.nerves, a.quietly ? 0.4 : 1); sim.say(a, a.quietly ? 'found_nothing' : 'give_up'); afterwards(sim, a, a.quietly ? 'nobody there' : 'still not happy about it');
}

// ------------------------------------------------------------------- blows
// Five ways to hurt somebody, each with its own tell. Swing: up close, on the
// move, so walking away does not help. Lunge: across a gap, all or nothing. Aim:
// a stun dart down a straight line. Leap: the dog. Fetch from a locker: things.js.
const BLOWS = {
  swing: { v: [225, 315, 375, 395, 375, 340, 295, 250], reach: 30, arc: 1.2, wide: 0.8, lock: 4, turn: 0.1, slide: 0.15 },
  lunge: { v: [225, 320, 400, 450, 475, 475, 465, 445, 420, 395, 370, 345, 325, 310, 295, 280], reach: 24, arc: 1.4, wide: 20, lock: 5, turn: 0.09, slide: 0.105 },
  leap: { v: [210, 360, 445, 465, 465, 450, 430, 410, 385, 365, 345, 325, 305, 290, 275], reach: 22, arc: 1.4, wide: 18, lock: 4, turn: 0.13, slide: 0.12 },
  aim: { v: [0], reach: 0, arc: 0, wide: 5, lock: 8, turn: 0.12, slide: 0.2 },
};
for (const k in BLOWS) { const B = BLOWS[k]; B.n = B.v.length; B.far = B.v.reduce((q, v) => q + v, 0) / 60; } // ticks, and the ground one covers
export const DART = 430; // units a second
const ready = (sim, a) => a.armed && sim.tick > a.shotAt && sim.player.slow === 0 && sim.player.safe === 0 && crowding(sim) < 2;
function crowding(sim) { let n = 0; for (const b of sim.actors) if (b.mode === 'strike' && b.step < 2 && !b.down) n++; return n; }
const haste = (sim) => (sim.alarm.phase >= 2 && sim.tick - sim.seenAt < 900 ? PACE.walk * sim.T.run * 0.96 : PACE.hurry);
export function blow(sim, a, kind, thought) {
  const T = sim.T, n = secs(kind === 'aim' ? T.aim * (a.kind === 'drone' ? 0.85 : 1) : kind === 'lunge' ? 0.08 + T.windup : kind === 'leap' ? 0.06 + T.windup * 0.7 : T.windup);
  enter(sim, a, 'strike', thought); a.form = kind; a.again = false; a.until = sim.tick + n; a.hard = kind === 'aim' ? 'point' : 'windup'; a.hardT = a.until; a.frozen = n; a.faceT = 0;
  if (kind === 'aim') { a.shotAt = sim.tick + secs(T.reload * sim.range(0.85, 1.25)); sim.say(a, 'aim', null, true); } else if (kind === 'lunge') a.coolAt = sim.tick + secs(sim.range(3, 5.5)); else if (kind === 'leap') { a.coolAt = sim.tick + secs(2.4); bark(sim, a); a.until = sim.tick + n; }
  sim.emit('windup', a.x, a.y, a.id, kind === 'aim' ? 0.5 : 0.4, kind); sim.stats.blows++;
}
// Is there something to do from here? One hand at a time on easy nights, more later.
function attack(sim, a, d) {
  const p = sim.player, T = sim.T; if (!a.sees || p.hidden) return false; const hands = crowding(sim); if (hands && (hands > 1 || sim.rand() > T.gang)) return false;
  if (d < 42 && p.safe < secs(T.windup) - 2) { blow(sim, a, 'swing', 'got you'); return true; }
  if (p.safe > 14) return false;
  if (a.side !== 3 && d > 52 && d < 118 && sim.tick > a.coolAt && a.puffed < sim.tick && sim.rand() < T.lunge && sim.world.strideClear(sim.nav, a.x, a.y, p.x, p.y)) { blow(sim, a, 'lunge', 'got you'); return true; }
  if (d > 80 && d < 210 && ready(sim, a) && sim.tick - a.since > 30 && sim.rand() < 0.35) { blow(sim, a, 'aim', 'stop or I fire'); return true; }
  return false;
}
// The first one comes straight at you, a little ahead of where you are. The
// others look for your other side, and nobody stands in anybody's way.
const AT = { x: 0, y: 0 }, OFF = 135;
function flank(sim, a, d) {
  const p = sim.player, lead = Math.min(0.4, d / 380) * Math.min(1, 0.4 + sim.T.guess); AT.x = p.x + p.vx * lead; AT.y = p.y + p.vy * lead;
  let first = null, fd = d, rank = 0; for (const b of sim.actors) if (b !== a && !b.down && (b.mode === 'pursue' || b.mode === 'strike')) { const e = hypot(b.x - p.x, b.y - p.y); if (e < d || (e === d && b.id < a.id)) { rank++; if (e < fd || !first) { fd = e; first = b; } } }
  if (p.safe > 20 && d < 60) { const h = atan2(a.y - p.y, a.x - p.x) + (a.id % 2 ? 0.7 : -0.7); return aside(sim, p, h, 46); } // round you, not into you, while you get your breath
  if (a.side === 3 && d >= 44) { AT.x = a.x; AT.y = a.y; return aside(sim, p, atan2(a.y - p.y, a.x - p.x), OFF); } // told to keep their distance: near enough to see and to shoot
  if (a.side && d >= 44) return a.side === 2 ? AT : aside(sim, p, atan2(a.y - p.y, a.x - p.x) + a.side * 1.45, Math.min(110, 40 + d * 0.35)); // told which side to come from
  if (!rank || d > 260 || d < 44) return AT;
  if (p.weapon === 'stun' && d < 170 && p.blow === '') return aside(sim, p, atan2(a.y - p.y, a.x - p.x) + (a.id % 2 ? 0.5 : -0.5), 125); // nobody queues up in front of a stun gun
  const h = atan2(first.y - p.y, first.x - p.x) + (rank === 1 ? Math.PI * 0.85 : rank === 2 ? -Math.PI * 0.6 : Math.PI * 0.5) * (a.id % 2 ? 1 : -1); return aside(sim, p, h, 40 + p.safe * 0.3);
}
function aside(sim, p, h, r) { const x = p.x + p.vx * 0.3 + cos(h) * r, y = p.y + p.vy * 0.3 + sin(h) * r, c = sim.world.cellOf(x, y); if (c >= 0 && sim.nav[c] && sim.world.clear(p.x, p.y, x, y, sim.shut)) { AT.x = x; AT.y = y; } return AT; }

// What is coming, in plain numbers, for the eyes of whoever is playing: the kind
// of blow ('' for none), the seconds until it lets go and how many that was to
// begin with, how far it carries, and how wide to either side.
export function tell(sim, a) {
  if (a.mode !== 'strike' || a.step > 1 || a.down) { if (a.attack) { a.attack = ''; a.attackIn = a.attackFor = a.attackReach = a.attackArc = 0; a.blow.left = 0; } return; }
  const B = BLOWS[a.form]; a.attack = a.form; a.attackIn = a.step === 0 ? Math.max(0, a.until - sim.tick) / 60 : 0; a.attackFor = Math.max(a.attackFor, a.attackIn); a.attackArc = B.arc; a.attackReach = a.form === 'aim' ? 300 : Math.round(B.far + B.reach);
  const b = a.blow; b.kind = a.form === 'aim' ? 'dart' : a.form; b.left = a.attackIn; b.total = a.attackFor; b.reach = a.attackReach; b.half = B.wide; b.facing = a.facing; // the same, shaped for the picture: half an angle for a swing, half a width for the rest
}
// The parts of a blow that cannot wait for the next thought. Before the legs move: where the weight goes.
const SLIP = 17; // ticks of losing your feet after a miss
export function reflex(sim, a) {
  if (a.down) return; if (a.mode === 'reel') return reeling(sim, a); if (a.duck) dodge(sim, a); if (a.mode !== 'strike') return;
  if (a.step === 3) return settle(sim, a); const p = sim.player, B = BLOWS[a.form], left = a.until - sim.tick;
  if (a.step === 0) {
    const dx = p.x - a.x, dy = p.y - a.y, d = hypot(dx, dy); a.faceT = 0;
    if (left > B.lock) { const t = a.form === 'aim' ? d / DART * 0.8 : a.form === 'swing' ? 0.06 : d / (B.far / B.n * 60) * 0.8; a.facing = turnTo(a.facing, atan2(dy + p.vy * t, dx + p.vx * t), B.turn); a.spin = 0; }
    // A swing keeps coming while the arm goes back. A lunge rocks back on its heels first: that is the warning.
    if (a.form === 'swing') { const v = d > 24 ? PACE.walk * sim.T.run * (d > 40 ? 1 : 0.85) : 0; drive(a, dx / (d || 1) * v, dy / (d || 1) * v, 0.24); }
    else if (a.form === 'aim') drive(a, 0, 0, 0.16); else { const v = left < 13 && left > 2 ? -26 : 0; drive(a, cos(a.facing) * v, sin(a.facing) * v, 0.2); }
    if (left > 0) return;
    if (a.form === 'aim') { fire(sim, a); a.step = 3; a.until = sim.tick + secs(0.3 + sim.T.recover * 0.3); return; }
    a.step = 1; a.until = sim.tick + B.n; a.hard = 'strike'; a.hardT = sim.tick + B.n; a.frozen = 0; a.dodged = p.safe > 0; sim.emit('strike', a.x, a.y, a.id, 0.5, a.form); return;
  }
  const v = B.v[B.n - 1 - left] || 0; drive(a, cos(a.facing) * v, sin(a.facing) * v, 1);
}
// Out of the way of a dart, off the back foot. Seen once a shot, by the sharp ones.
function dodge(sim, a) {
  if (sim.tick < a.duck) return; const p = sim.player;
  if (a.mode !== 'sidestep') { a.duck = 0; if (a.mode === 'strike' || a.mode === 'reel' || a.down) return; const s = a.side2; enter(sim, a, 'sidestep', 'not today'); a.side2 = s; a.duck = sim.tick; a.until = sim.tick + 15; hold(sim, a, 'brace', 15); sim.emit('dash', a.x, a.y, a.id, 0.4); }
  const left = a.until - sim.tick; if (left <= 0) { a.duck = 0; return; } const h = atan2(a.y - p.y, a.x - p.x), v = left > 6 ? 300 * a.side2 : 0; a.facing = turnTo(a.facing, h + Math.PI, 0.2); drive(a, -sin(h) * v, cos(h) * v, 0.4);
}
// After a miss: the weight carries on, a few quick steps catch it, and the head comes round again.
function settle(sim, a) {
  if (a.skid > sim.tick) return drive(a, 0, 0, a.grip); if (a.frozen === 0) return;
  if (a.hard === 'stumble' || (a.hard === 'stunned' && a.open <= sim.tick + 1)) { a.hard = a.open > sim.tick + 1 ? 'stunned' : 'brace'; a.hardT = Math.max(sim.tick + 1, a.until); }
  drive(a, 0, 0, 0.2); if (a.hard === 'brace' && sim.tick - a.seenT < sim.T.track + 60) swivel(a, atan2(a.fy - a.y, a.fx - a.x), 0.1);
}
// Off their feet. While it lasts, and the stars are out, they can be had: 'open'.
// Any miss leaves that moment; rolling right through the blow makes it the whole time.
export function lose(sim, a, ticks, dazed, slide = 0.15) {
  a.skid = sim.tick + Math.min(SLIP, ticks); a.grip = slide; a.open = sim.tick + (dazed ? ticks : Math.max(SLIP, Math.round(ticks * 0.45))); hold(sim, a, 'stumble', ticks); a.frozen = ticks; a.hardT = sim.tick + ticks;
}
// And after they have moved: did it land, and what now?
export function land(sim, a) {
  if (a.mode !== 'strike' || a.step !== 1 || a.down) return; const p = sim.player, B = BLOWS[a.form], left = a.until - sim.tick; if (left >= B.n) return;
  const v = B.v[B.n - 1 - left] / 60, bonk = a.form !== 'swing' && hypot(a.x - a.wasX, a.y - a.wasY) < v * 0.3, box = p.hide, dx = (box < 0 ? p.x : p.outX) - a.x, dy = (box < 0 ? p.y : p.outY) - a.y, d = hypot(dx, dy); // a dive into a locker does not call back a blow that is on its way
  if (d < B.reach - (a.bare && a.form === 'swing' ? 6 : 0) && (!p.hidden || box >= 0) && (d < 13 || Math.abs(wrap(atan2(dy, dx) - a.facing)) < B.arc)) {
    if (p.ghost > 0) { if (!a.dodged) { sim.slip(a); a.slipped = true; } a.dodged = true; }
    else if (!a.slipped && hurt(sim, a)) { if (box >= 0) sim.spoil(box, 6); a.step = 3; a.until = sim.tick + secs(a.kind === 'hound' ? 1.3 : 0.5); a.skid = sim.tick + 9; a.grip = 0.3; a.open = 0; hold(sim, a, 'strike', 16); a.thought = 'got you'; if (a.kind === 'hound') a.coolAt = sim.tick + secs(3.2); else sim.say(a, 'hit', null, true); return; }
  }
  if (left > 0 && !bonk) return;
  if (a.form === 'swing' && !a.again && !a.slipped && d < 70 && a.sees && sim.rand() < sim.T.combo) { a.again = true; a.step = 0; a.until = sim.tick + Math.max(11, Math.round(secs(sim.T.windup) * 0.7)); a.hard = 'windup'; a.hardT = a.until; a.frozen = a.until - sim.tick; sim.emit('windup', a.x, a.y, a.id, 0.4, 'swing'); return; } // and back the other way: nothing is dodged until this one has missed too
  const clean = a.slipped, off = secs(sim.T.recover * (a.form === 'lunge' ? 1.25 : a.form === 'leap' ? 0.8 : 1) * (bonk ? 1.2 : 1) * (a.slipped ? 1.6 : 1)); a.step = 3; a.slipped = false; a.until = sim.tick + off; lose(sim, a, off, clean || bonk, B.slide); if (bonk) { a.vx *= -0.25; a.vy *= -0.25; }
  a.thought = 'off balance'; if (bonk) sim.emit('bump', a.x, a.y, a.id, 0.5); if (a.kind !== 'hound') sim.say(a, 'strike_miss'); if (d < 90) { sim.stats.dodges++; if (!clean) sim.nearMiss(a, 'dodge'); }
}

// ------------------------------------------------------------ knocked about
// A shove, a stick, a dart, or a colleague coming the other way. Short of the
// floor they keep their feet; on it they lie a while, and get up again.
const RISE = 42;
export function reel(sim, a, ux, uy, power, ticks, floored = false) {
  const was = a.mode === 'reel' && a.floor > sim.tick; if (was) return false; enter(sim, a, 'reel', floored ? 'everything is spinning' : 'whoa!');
  a.vx = ux * power; a.vy = uy * power; a.until = sim.tick + ticks; lose(sim, a, ticks, true, floored ? 0.1 : 0.13); if (floored) { a.floor = a.until; a.hard = 'down'; }  a.callAt = 0; a.slipped = false; a.nerves = 1; return true;
}
function reeling(sim, a) {
  const left = a.until - sim.tick; if (a.floor && left <= RISE && a.hard === 'down') { a.hard = 'rise'; sim.emit('step', a.x, a.y, a.id, 0.3); }
  if (sim.topple(a)) return;
  if (a.skid > sim.tick) return drive(a, 0, 0, a.grip); drive(a, 0, 0, 0.2);
  if (a.hard === 'stumble') a.hard = 'stunned';
}
// One loses his feet, the other was in the way.
export function collide(sim, a, b, ux, uy) {
  if (b.skid > sim.tick && !(a.skid > sim.tick && a.vx * ux + a.vy * uy > -(b.vx * ux + b.vy * uy))) { const q = a; a = b; b = q; ux = -ux; uy = -uy; }
  const v = (a.vx - b.vx) * ux + (a.vy - b.vy) * uy; if (v < 95 || b.kind === 'drone' || b.floor > sim.tick || (b.mode === 'strike' && b.step === 3) || b.mode === 'reel') return;
  a.vx -= ux * v * 0.6; a.vy -= uy * v * 0.6; reel(sim, b, ux, uy, 60 + v * 0.45, secs(0.55 + sim.T.recover * 0.25)); sim.stats.crashes++; sim.emit('bump', b.x, b.y, b.id, 0.5); sim.close(b.x, b.y, b.id, 0.3, 'crash');
}
function fire(sim, a) {
  const c = cos(a.facing), s = sin(a.facing); sim.shots.push({ id: sim.nextShot++, by: a.id, x: a.x + c * 14, y: a.y + s * 14, vx: c * DART, vy: s * DART, t: 0, past: false, low: 1e9, z: 16, kind: 'dart' });
  hold(sim, a, 'point', 14); sim.emit('strike', a.x, a.y, a.id, 0.6, 'aim'); sim.noise(a.x, a.y, 150, 'shout', a.id);
}
export { believe, comeTo };
