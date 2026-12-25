// Who works here tonight, and what an ordinary night looks like for them. A
// routine is a string of small errands with reasons: rounds, desks, coffee, a
// smoke, a word with a friend. Knowing them is how you get past them.
import { PACE } from './tuning.js';
import { PATH, face, faceTo, go } from './body.js';
import { secs } from './building.js';
import { RADIO, SECURITY } from './senses.js';
import { CAPTAIN_NAMES, CHATS, CHATS_WARY, CLEANER_NAMES, DOG_NAMES, GUARD_NAMES, JOBS, WORKER_NAMES } from './lines.js';
import { Exact } from '../level/exact.js';

const { atan2, cos, hypot, sin } = Exact;

const NAMES = { guard: GUARD_NAMES, sentry: GUARD_NAMES, worker: WORKER_NAMES, cleaner: CLEANER_NAMES, captain: CAPTAIN_NAMES, hound: DOG_NAMES };
const EYES = { guard: 1, sentry: 1.12, captain: 1.05, worker: 0.8, cleaner: 0.62, hound: 0.55, drone: 0.95 };
const EARS = { guard: 1, sentry: 1, captain: 1, worker: 0.8, cleaner: 0.32, hound: 1.7, drone: 0 };

export function addPerson(sim, kind, x, y, facing) {
  const names = NAMES[kind], used = new Set(sim.actors.map((a) => a.name)), id = sim.actors.length;
  let name = kind === 'drone' ? `Unit ${id}` : null; if (!name) { const free = names.filter((n) => !used.has(n)); name = free.length ? sim.pick(free) : `${sim.pick(names)} ${id}`; }
  const T = sim.T, r = () => sim.rand();
  const a = {
    id, kind, name, job: sim.pick(JOBS[kind]), x, y, vx: 0, vy: 0, facing, pose: 'idle', poseT: 0, mood: 'calm', awareness: 0, sees: false, say: null, room: sim.world.roomAt(x, y),
    fov: T.cone, range: T.range * EYES[kind], thought: '', mode: 'routine', since: 0, step: 0, until: 0,
    size: kind === 'hound' ? 7 : 9, eyes: EYES[kind], sharp: EYES[kind], ears: EARS[kind], glance: 0, still: 'idle', hard: 'idle', hardT: 0, sayT: 0, sayAfter: 0,
    path: new Float32Array(PATH * 2), pathN: 0, pathI: 0, walking: false, noWay: false, known: true, goalX: x, goalY: y, pace: PACE.stroll, stuck: 0, tries: 0, held: 0, wasX: x, wasY: y, plotted: 0, stride: 0, veer: 0, jolt: 0, frozen: 0, face: facing, faceT: 0, quick: 0.12, spin: 0,
    // what a body is doing that legs did not ask for: a push, a slip, room for a colleague; and until when a clever hand could make use of it
    drive: 0, wantX: 0, wantY: 0, giveX: 0, giveY: 0, skid: 0, grip: 0, open: 0, floor: 0, mire: 1, duck: 0, side2: 1, bare: false, floored: false,
    // who they are
    shock: 0, nerve: 0.25 + 0.75 * r(), curious: 0.2 + 0.8 * r(), careful: Math.min(1, T.diligence * (0.7 + 0.6 * r())), social: 0.2 + 0.8 * r(), smoker: r() < 0.3, tired: T.tired * (0.5 + 1 * r()), nerves: 0,
    beat: [], home: -1, friend: -1, spot: -1, act: null, legs: 0, chatAfter: Math.round(900 * r()), habit: {}, odd: 0, wise: 0, dueX: x, dueY: y, outAt: 0, sought: false, seek: -1, seat: false, tidy: false, fell: false, hitX: x, hitY: y,
    // what they think they know about you
    fx: 0, fy: 0, fvx: 0, fvy: 0, ft: -99999, sure: 0, fkind: null, seenT: -99999, hideId: -1, hunch: -1, said: 0, pull: 0,
    stamina: T.stamina, puffed: 0, armed: kind === 'drone' || (kind === 'sentry' || kind === 'captain' ? r() < 0.3 + 0.16 * T.d : kind === 'guard' && r() < T.armed), form: 'swing', blow: { kind: 'swing', left: 0, total: 0, reach: 0, half: 0, facing: 0 }, attack: '', attackIn: 0, attackFor: 0, attackReach: 0, attackArc: 0, again: false, coolAt: 0, slipped: false, shotAt: 0, callAt: 0, heard: -999, places: [], at: 0, with: -1, script: null, line: 0, lead: false, ref: -1, role: null,
    gx: x, gy: y, gf: 0, at0: 0, turn: -1, side: 0, scan: 0, lostAt: 0, sure2: 0, wait: 0, told: 0, news: null, wasAct: null, stint: 0, minder: -1, away: false, quietly: false, helped: false, dodged: false,
    // what is in their pocket, and when they will miss it
    pocket: SECURITY[kind] ? RADIO[kind] && kind !== 'drone' ? 'radio' : null : r() < 0.6 ? 'ringer' : 'coin', mute: false, missAt: 0, robX: 0, robY: 0,
    down: false, gone: false, dragged: false, hide: -1, upAt: 0, trail: -1,
  };
  sim.actors.push(a); return a;
}

export function fillBuilding(sim, share) {
  const { level, world, T } = sim, n = (k) => Math.floor(T[k] * (k === 'guards' || k === 'workers' ? sim.scale : 1) * share + sim.rand() * (share > 0 ? 1 : 0));
  const rooms = sim.roomIds, spawn = level.spawn, spots = level.spots;
  const inside = (s) => s.room < 0 || rooms.includes(s.room); // nobody is locked in the vault
  const calm = (x, y) => { const d = hypot(x - spawn.x, y - spawn.y); return d > 330 || (d > 190 && !world.clear(x, y, spawn.x, spawn.y, sim.shut)); };
  const seat = (kinds, inRooms) => { const free = spots.filter((s) => sim.spotBy[s.id] < 0 && (!kinds || kinds.includes(s.kind)) && (!inRooms || inRooms.includes(s.room)) && inside(s) && calm(s.x, s.y)); return free.length ? sim.pick(free) : null; };
  const away = rooms.filter((i) => calm(world.heart[i].x, world.heart[i].y));
  // With nothing to stand by: the middle of a room well away from the way in, the asked one if it can be.
  const middle = (room) => { if (room !== undefined && calm(world.heart[room].x, world.heart[room].y)) return world.heart[room]; if (away.length) return world.heart[sim.pick(away)]; let best = null, bd = -1; for (const r of rooms) { const h = world.heart[r], d = hypot(h.x - spawn.x, h.y - spawn.y); if (d > bd) { bd = d; best = h; } } return best; };
  const put = (kind, s, room) => { const h = s || middle(room), a = addPerson(sim, kind, h.x, h.y, s ? s.facing : sim.rand() * 6.28); if (s) { a.spot = s.id; sim.spotBy[s.id] = a.id; } return a; };
  // Door sentries first: the good posts are by the things worth guarding.
  const posts = spots.filter((s) => s.kind === 'post' && inside(s) && calm(s.x, s.y)).map((s) => ({ s, v: sim.valueNear(s.x, s.y) * 200 + sim.rand() * 90 })).sort((p, q) => q.v - p.v || p.s.id - q.s.id);
  for (let i = 0, k = n('sentries'); i < k && i < posts.length; i++) { const a = put('sentry', posts[i].s); a.home = posts[i].s.id; }
  // Guards split the building into beats, so each is somebody's to look after.
  const g = Math.max(share > 0 ? 1 : 0, n('guards')), seeds = [], far = (i, j) => (world.toRoom[i] ? world.toRoom[i][world.cellOf(world.heart[j].x, world.heart[j].y)] : 0);
  const pool = away.length ? away : rooms;
  for (let i = 0; i < g && pool.length; i++) {
    let best = pool[0], bs = -1; for (const r of pool) { let s = sim.rand() * 260; for (const q of seeds) s += Math.min(900, far(q, r)) / (seeds.length || 1); if (seeds.includes(r)) s *= 0.4; if (s > bs) { bs = s; best = r; } }
    seeds.push(best); const s = seat(['window', 'coffee', 'bench', 'console', 'shelf', 'chat', 'view', 'post'], [best]), a = put('guard', s, best); a.beat = [best];
  }
  const guards = sim.actors.filter((a) => a.kind === 'guard');
  if (guards.length) for (const r of rooms) if (!seeds.includes(r)) { let best = guards[0], bs = Infinity; for (const a of guards) { const s = far(a.beat[0], r) * (1 + a.beat.length * 0.3); if (s < bs) { bs = s; best = a; } } best.beat.push(r); }
  for (const a of guards) if (a.beat.length < 3 && rooms.length > 3) for (const r of [...rooms].sort((p, q) => far(a.beat[0], p) - far(a.beat[0], q) || p - q)) if (!a.beat.includes(r)) { a.beat.push(r); if (a.beat.length >= 3) break; }
  if (n('captains') && share > 0) { const a = put('captain', seat(['console']) || seat(['desk'])); a.home = a.spot; a.beat = rooms.slice(); }
  for (let i = 0, k = n('workers'); i < k; i++) { const s = (i % 3 === 2 && seat(['reception', 'stove', 'serve', 'meet'])) || seat(['desk', 'reception']) || seat(['bench', 'shelf', 'chat', 'coffee']); if (!s) break; const a = put('worker', s); a.home = s.id; }
  for (let i = 0, k = n('cleaners'); i < k; i++) { const a = put('cleaner', seat(['sink', 'shelf', 'window', 'bench'])); a.beat = rooms.slice(); }
  if (n('hounds') && guards.length) { const m = sim.pick(guards), a = put('hound', null, m.beat[m.beat.length - 1]); a.friend = m.id; m.friend = a.id; a.job = `${m.name}'s dog`; }
  // Friends drift together through the night.
  const folk = sim.actors.filter((a) => a.kind !== 'hound' && a.kind !== 'drone'); for (const a of folk) if (a.friend < 0 && folk.length > 1) { const b = sim.pick(folk.filter((q) => q !== a)); a.friend = b.id; }
  for (const a of sim.actors) { a.act = null; a.legs = sim.int(3); a.until = 0; if (a.spot >= 0) begin(sim, a, spotErrand(sim, a, level.spots[a.spot], 0.3 + 0.7 * sim.rand())); }
}

// ----------------------------------------------------------------- errands
// An errand: where, what for, how long, and what it looks like.
const HOW = {
  desk: { pose: 'type', t: [16, 34], why: 'working', say: 'work' }, coffee: { pose: 'drink', t: [7, 12], why: 'getting coffee', say: 'coffee' },
  window: { pose: 'look', t: [6, 12], why: 'looking out', say: 'window' }, smoke: { pose: 'smoke', t: [12, 20], why: 'having a smoke', say: 'smoke' },
  bench: { pose: 'sit', t: [9, 18], why: 'resting a bit' }, chat: { pose: 'idle', t: [5, 10], why: 'waiting for company' },
  console: { pose: 'type', t: [8, 16], why: 'watching the screens' }, post: { pose: 'idle', t: [20, 34], why: 'on post' },
  sink: { pose: 'interact', t: [4, 7], why: 'washing up' }, shelf: { pose: 'inspect', t: [4, 8], why: 'looking for a file' }, copy: { pose: 'interact', t: [5, 9], why: 'waiting for the copier' },
  reception: { pose: 'type', t: [16, 34], why: 'minding the front desk', say: 'work' }, meet: { pose: 'sit', t: [10, 20], why: 'going over the figures' }, board: { pose: 'point', t: [6, 12], why: 'staring at the plan' },
  eat: { pose: 'sit', t: [10, 18], why: 'late supper', say: 'eat' }, serve: { pose: 'interact', t: [8, 16], why: 'tidying the counter' }, stove: { pose: 'interact', t: [8, 14], why: 'warming something up' },
  toilet: { pose: 'idle', t: [8, 16], why: 'none of your business' }, read: { pose: 'inspect', t: [8, 16], why: 'reading' }, view: { pose: 'look', t: [6, 12], why: 'looking at the art', say: 'art' },
  lift: { pose: 'idle', t: [4, 8], why: 'waiting for the lift' }, repair: { pose: 'inspect', t: [10, 20], why: 'fixing it, probably', say: 'repair' }, stash: { pose: 'inspect', t: [3, 6], why: 'putting something away' },
};
function spotErrand(sim, a, s, part = 1) {
  const h = HOW[s.kind] || { pose: 'look', t: [3, 6], why: 'looking around' };
  return { kind: s.kind, spot: s.id, x: s.x, y: s.y, facing: s.facing, pose: s.kind === 'desk' && a.kind === 'worker' ? 'type' : h.pose, secs: sim.range(h.t[0], h.t[1]) * part, why: h.why, say: h.say || null, room: s.room };
}
const beside = (sim, s) => { const w = sim.world, c = w.nearOpen(sim.nav, s.x + cos(s.facing + 1.57) * 26, s.y + sin(s.facing + 1.57) * 26, 4); return c < 0 ? { x: s.x, y: s.y } : { x: (c % w.nw + 0.5) * 8, y: (((c / w.nw) | 0) + 0.5) * 8 }; }; // room for two at the door
function lookIn(sim, room, why) {
  const p = sim.somewhere(room); return { kind: 'round', spot: -1, x: p.x, y: p.y, facing: null, pose: 'look', secs: sim.range(1.8, 3.6), why, say: null, room };
}
function find(sim, a, kinds, near = 1) {
  let best = null, bs = Infinity;
  for (const s of sim.level.spots) { if (sim.spotBy[s.id] >= 0 && sim.spotBy[s.id] !== a.id) continue; if (!kinds.includes(s.kind)) continue; const v = hypot(s.x - a.x, s.y - a.y) * near + sim.rand() * 260; if (v < bs) { bs = v; best = s; } }
  return best;
}
const phoneCall = (sim, a) => ({ kind: 'phone', spot: -1, x: a.x, y: a.y, facing: null, pose: 'phone', secs: sim.range(6, 13), why: 'on the phone', say: 'phone', room: a.room });

function nextErrand(sim, a) {
  const T = sim.T, wary = a.nerves > 0.3 || sim.alarm.phase > 0, spots = sim.level.spots;
  switch (a.kind) {
    case 'guard': {
      const lost = sim.missing(a); if (lost) return lost;
      const rest = a.legs >= 2 + sim.int(3) && !wary;
      if (rest || (a.tired > 0.75 && !wary)) {
        a.legs = 0; const mate = sim.actors[a.friend];
        if (a.tired > 0.5) { const s = find(sim, a, ['coffee', 'bench']); if (s) return spotErrand(sim, a, s); }
        if (a.smoker && sim.rand() < 0.6) { const s = find(sim, a, ['smoke', 'window']); if (s) return { ...spotErrand(sim, a, s), pose: 'smoke', why: 'having a smoke', say: 'smoke' }; }
        if (mate && !mate.down && !mate.gone && mate.kind !== 'hound' && sim.rand() < a.social * 0.55) return { kind: 'visit', spot: -1, x: mate.x, y: mate.y, facing: null, pose: 'look', secs: 2, why: `looking for ${mate.name}`, say: null, room: mate.room, who: mate.id };
        if (sim.rand() < 0.3) return phoneCall(sim, a);
        const s = find(sim, a, ['window', 'coffee', 'bench', 'chat', 'smoke', 'view', 'eat', 'toilet']); if (s) return spotErrand(sim, a, s);
      }
      a.legs++;
      // The next room on the beat is the one nobody has looked at for longest.
      let best = -1, bs = -1; for (const r of a.beat) { if (r === a.room) continue; const s = (sim.tick - sim.roomSeen[r]) * (0.7 + 0.6 * sim.rand()); if (s > bs) { bs = s; best = r; } }
      if (wary && sim.tick - a.ft < 60 * 60 && sim.rand() < 0.4) { const r = sim.world.roomAt(a.fx, a.fy); if (r >= 0) best = r; }
      if (best < 0) best = sim.pick(a.beat.length ? a.beat : [0]);
      return lookIn(sim, best, wary ? `checking the ${sim.roomName(best)} again` : `rounds: ${sim.roomName(best)}`);
    }
    case 'sentry': {
      // A door is a long, dull shift. Nobody stands it out without a break, and
      // the careful ones ask a colleague to mind it first.
      const home = spots[a.home]; a.legs++; if (!a.stint) a.stint = sim.tick + secs(T.stint * sim.range(0.35, 1));
      if (wary) a.stint = Math.max(a.stint, sim.tick + secs(8));
      else if (sim.tick >= a.stint) {
        const m = a.minder >= 0 ? sim.actors[a.minder] : null, here = m && m.act?.cover === a.id && hypot(m.x - a.x, m.y - a.y) < 90;
        if (m && !here && m.act?.cover === a.id && sim.tick < a.stint + secs(20)) return { ...spotErrand(sim, a, home), secs: 1.2, why: `waiting for ${m.name}`, back: false };
        if (!m && sim.rand() < T.relief) {
          let mate = null, bd = 520; for (const g of sim.actors) if (g.kind === 'guard' && free(g) && !g.act?.cover && g.nerves < 0.3) { const d = hypot(g.x - a.x, g.y - a.y); if (d < bd) { bd = d; mate = g; } }
          if (mate) { a.minder = mate.id; sim.say(a, 'mind_door', { name: mate.name }, true); const p = beside(sim, home); release(sim, mate); mate.act = { kind: 'post', spot: -1, x: p.x, y: p.y, facing: home.facing, pose: 'idle', secs: sim.range(24, 32), why: `minding ${a.name}'s door`, say: null, room: home.room, cover: a.id }; mate.step = 0; mate.thought = mate.act.why; sim.say(mate, 'copy'); return { ...spotErrand(sim, a, home), secs: 1.2, why: `waiting for ${mate.name}` }; }
        }
        const s = find(sim, a, ['coffee', 'smoke', 'window', 'bench', 'toilet', 'eat'], 0.7); a.minder = -1; a.stint = sim.tick + secs(T.stint * sim.range(0.8, 1.2) + 30); a.away = true;
        if (s) { if (!here) sim.say(a, 'break', null, true); return { ...spotErrand(sim, a, s), secs: sim.range(9, 15), why: 'five minutes off post' }; }
      }
      const back = a.away; a.away = false;
      if (a.legs % 3 === 1 && !wary && sim.rand() < a.tired) return { ...spotErrand(sim, a, home, 0.3), pose: 'yawn', why: 'half asleep on post', say: 'yawn' };
      return { ...spotErrand(sim, a, home, 0.4), why: wary ? 'guarding the door, awake now' : 'guarding the door', say: back ? 'back_on' : null };
    }
    case 'captain': {
      const home = a.home >= 0 ? spots[a.home] : null; a.legs++;
      if (home && a.legs % 3) return { ...spotErrand(sim, a, home, 1.3), pose: 'type', why: 'watching the screens' };
      const lost = sim.missing(a); if (lost) return lost; const mates = sim.actors.filter((q) => q.kind === 'guard' && !q.down && !q.gone); if (mates.length) { const m = sim.pick(mates); return { kind: 'visit', spot: -1, x: m.x, y: m.y, facing: null, pose: 'look', secs: 3, why: `checking on ${m.name}`, say: null, room: m.room, who: m.id }; }
      return lookIn(sim, sim.pick(a.beat), 'a walk round');
    }
    case 'worker': {
      const home = a.home >= 0 ? spots[a.home] : null; a.legs++;
      if (home && a.legs % 2) return spotErrand(sim, a, home);
      if (sim.rand() < 0.2) return phoneCall(sim, a);
      const mate = sim.actors[a.friend]; if (mate && !mate.down && !mate.gone && sim.rand() < a.social * 0.35) return { kind: 'visit', spot: -1, x: mate.x, y: mate.y, facing: null, pose: 'idle', secs: 2, why: `off to see ${mate.name}`, say: null, room: mate.room, who: mate.id };
      const s = find(sim, a, a.tired > 0.5 ? ['coffee', 'bench', 'window', 'eat'] : ['coffee', 'window', 'shelf', 'copy', 'chat', 'sink', 'smoke', 'board', 'meet', 'read', 'toilet', 'eat', 'stash']); return s ? spotErrand(sim, a, s) : lookIn(sim, a.room >= 0 ? a.room : 0, 'stretching their legs');
    }
    case 'cleaner': {
      a.legs++; if (a.legs % 6 === 0) { const s = find(sim, a, ['bench', 'coffee', 'smoke']); if (s) return spotErrand(sim, a, s); }
      if (a.legs % 4 === 1) { const s = find(sim, a, ['repair', 'sink', 'shelf', 'serve']); if (s) return spotErrand(sim, a, s); }
      const r = a.legs % 3 && a.room >= 0 ? a.room : sim.pick(a.beat); return { ...lookIn(sim, r, `cleaning the ${sim.roomName(r)}`), kind: 'clean', pose: 'interact', secs: sim.range(4, 9), say: 'clean' };
    }
    case 'hound': {
      a.legs++; const m = sim.actors[a.friend];
      if (m && !m.down && !m.gone && a.legs % 3 === 2) return { kind: 'heel', spot: -1, x: m.x, y: m.y, facing: null, pose: 'sit', secs: sim.range(18, 34), why: `walking with ${m.name}`, say: null, room: m.room };
      if (a.legs % 3 === 0 || !m) return { kind: 'nap', spot: -1, x: a.x, y: a.y, facing: null, pose: 'sit', secs: sim.range(16, 40) * (1.4 - T.diligence), why: 'asleep', say: 'asleep', room: a.room };
      return { ...lookIn(sim, sim.pick(m ? m.beat : [0]), 'following his nose'), secs: 2 };
    }
    default: return lookIn(sim, sim.pick(sim.roomIds), 'scanning');
  }
}

// A sentry who heard something turns to it for a while, and stays put.
export function listen(sim, a, x, y) { const home = sim.level.spots[a.home]; if (!home) return; begin(sim, a, { ...spotErrand(sim, a, home), secs: sim.range(4, 6.5), facing: atan2(y - home.y, x - home.x), pose: 'idle', why: 'listening' }); }
export function release(sim, a) { if (a.spot >= 0) { if (sim.spotBy[a.spot] === a.id) sim.spotBy[a.spot] = -1; a.spot = -1; } }
function begin(sim, a, e) { release(sim, a); a.act = e; a.step = 0; a.dueX = e.x; a.dueY = e.y; if (e.spot >= 0) { sim.spotBy[e.spot] = a.id; a.spot = e.spot; } a.thought = e.why; }

export function routine(sim, a) {
  const wary = a.nerves > 0.3 || sim.alarm.phase > 0;
  if (!a.act) { a.until = 0; begin(sim, a, nextErrand(sim, a)); }
  const e = a.act; a.still = 'idle';
  if (a.step === 0) {
    a.step = 1; const pace = (a.kind === 'sentry' || a.kind === 'cleaner' ? PACE.stroll - 4 : a.kind === 'hound' ? 62 : PACE.stroll + 4) * (wary ? 1.4 : 1) * (1 - 0.15 * a.tired);
    if (hypot(e.x - a.x, e.y - a.y) > 8) go(sim, a, e.x, e.y, pace, e.kind !== 'visit' && e.kind !== 'heel');
  }
  if (a.step === 1) {
    if (e.kind === 'heel') { a.step = 2; a.until = sim.tick + secs(e.secs); return; }
    if (a.walking) {
      // Eyes wander on a walk; more so when something feels off.
      const s = sin((sim.tick + a.id * 97) / (wary ? 34 : 52)); a.glance = s * (a.kind === 'worker' ? 0.2 : wary ? 0.65 : 0.4);
      if (e.kind === 'visit') { const m = sim.actors[e.who]; if (m && hypot(m.x - a.x, m.y - a.y) < 36) a.walking = false; else if (sim.tick % 60 < 6 && m) { e.x = m.x; e.y = m.y; go(sim, a, m.x, m.y, a.pace, false); } }
      return;
    }
    a.step = 2; a.glance = 0; a.until = sim.tick + secs(e.secs);
    if (e.facing !== null) face(sim, a, e.facing, secs(e.secs), 0.09);
    if (e.say && sim.rand() < 0.5) sim.say(a, e.say);
    if (e.kind === 'coffee') a.tired = Math.max(0, a.tired - 0.4);
  }
  a.still = e.pose; const left = a.until - sim.tick;
  if (e.kind === 'heel') { const m = sim.actors[a.friend]; if (m && !m.down) { const d = hypot(m.x - a.x, m.y - a.y); if (d > 44) { if (!a.walking || sim.tick % 30 < 6) go(sim, a, m.x, m.y, d > 110 ? 96 : 60, false); } else a.walking = false; } }
  else if (e.kind === 'nap') { a.mode = 'sleep'; }
  else if (e.pose === 'look' || e.kind === 'post') {
    const k = e.kind === 'post' ? 210 : 70, s = sin((sim.tick - a.since) / k * 3.1 + a.id); a.glance = s * (e.kind === 'post' ? 0.55 : 0.9);
    if (e.kind === 'round' && left < 30 && a.kind === 'guard') sim.roomSeen[e.room] = sim.tick;
  } else a.glance = 0;
  if (e.pose === 'yawn' && left % 200 > 60) a.still = 'idle';
  if (left <= 0) { a.act = null; a.glance = 0; if (e.kind === 'seek') sim.seek(a, e.who); }
  else if (e.kind === 'chat' || e.kind === 'visit') company(sim, a, 90);
}

// ------------------------------------------------------------------ company
const free = (a) => !a.down && !a.gone && a.mode === 'routine' && a.kind !== 'hound' && a.kind !== 'drone';
export function company(sim, a, reach = 58) {
  if (sim.tick < a.chatAfter || !free(a)) return;
  for (const b of sim.actors) {
    if (b === a || !free(b) || sim.tick < b.chatAfter) continue; const d = hypot(a.x - b.x, a.y - b.y); if (d > reach || !sim.world.clear(a.x, a.y, b.x, b.y, sim.shut)) continue;
    const post = a.kind === 'sentry' && b.kind === 'sentry'; if (post) continue;
    if (sim.rand() < (a.social + b.social) * 0.42 * (a.friend === b.id || b.friend === a.id ? 1.4 : 1)) talk(sim, a, b);
    else { sim.say(a, 'greet', { name: b.name }); a.chatAfter = sim.tick + secs(14); b.chatAfter = Math.max(b.chatAfter, sim.tick + secs(8)); faceTo(sim, b, a.x, a.y, 30, 0.12); }
    return;
  }
}
export function talk(sim, a, b) {
  const wary = Math.max(a.nerves, b.nerves) > 0.3, list = wary ? CHATS_WARY : CHATS, script = sim.int(list.length);
  for (const [p, q, lead] of [[a, b, true], [b, a, false]]) { p.mode = 'chat'; p.since = sim.tick; p.with = q.id; p.script = wary ? -1 - script : script; p.line = 0; p.until = sim.tick + 24; p.lead = lead; p.walking = false; p.glance = 0; p.thought = `talking to ${q.name}`; p.ref = Math.max(0, sim.world.roomAt(a.fx, a.fy)); }
}
export function chat(sim, a) {
  const b = sim.actors[a.with], list = a.script < 0 ? CHATS_WARY[-1 - a.script] : CHATS[a.script]; a.still = 'chat';
  if (!b || b.down || b.mode !== 'chat' || b.with !== a.id) return endChat(sim, a);
  const d = hypot(a.x - b.x, a.y - b.y); if (d > 44 && a.lead) { if (!a.walking) go(sim, a, b.x + (a.x - b.x) / d * 34, b.y + (a.y - b.y) / d * 34, 48, false); } else faceTo(sim, a, b.x, b.y, 14, 0.12);
  if (!a.lead || sim.tick < a.until) return;
  if (a.line >= list.length) { endChat(sim, a); endChat(sim, b); return; }
  const who = a.line % 2 ? b : a, other = who === a ? b : a, text = list[a.line].replace('{b}', b.name).replace('{room}', sim.roomName(a.ref));
  sim.speak(who, text); a.line++; b.line = a.line; a.until = sim.tick + 50 + Math.min(110, text.length * 2.6 | 0);
  if (a.script < 0) { // a worry shared is a worry spread
    const m = Math.max(a.nerves, b.nerves) * 0.85; a.nerves = Math.max(a.nerves, m); b.nerves = Math.max(b.nerves, m); const [k, u] = a.ft > b.ft ? [a, b] : [b, a]; if (k.ft > 0) { u.fx = k.fx; u.fy = k.fy; u.ft = k.ft - 60; u.sure = k.sure * 0.6; }
  }
  if (other.kind === 'cleaner') other.ears = 0.8; // took the headphones out
}
export function endChat(sim, a) { if (a.mode !== 'chat') return; a.mode = 'routine'; a.since = sim.tick; a.with = -1; a.chatAfter = sim.tick + secs(sim.range(35, 80)); if (a.act && a.step === 1) a.step = 0; if (a.kind === 'cleaner') a.ears = 0.32; a.thought = a.act ? a.act.why : ''; }
