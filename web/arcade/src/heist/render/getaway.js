// The way out, and the getaway. Every exit is a real door: a sign that can be read from
// across the room, one lamp for every key, and light on the floor when it will open.
// Touching it still ends the night, by the game's own rule. What follows is a short film
// laid over the last picture: the keys go in, the lock turns, the doors fly open, and the
// runner is gone on whatever waits outside, with the guards a step too late. The game
// itself has stopped by then, so nothing here can change how a night ends.
// In the built page it comes with the second file (see build.mjs), like the ducts.
import { PANEL, RIDES, RIDING, TOP, WIDE, ease, flapModel, gateModel, paintLock, plateModel, signPixels, snap } from '../art/rides.js';
import { wayOf } from '../art/ways.js';

const { PI, abs, atan2, cos, floor, hypot, max, min, round, sign, sin } = Math;
const MINT = '#4ff0b8', RED = '#ff4a5c', PAPER = ['#fff3c4', '#ffd070', '#f2ac3a'], ICE = ['#ffffff', '#c8f4ff', '#7cd8ff'];
const dirOf = (a) => ((round((a * 8) / PI) % 16) + 16) % 16, seg = (t, a, b) => ease((t - a) / (b - a)), turnTo = (a, b) => atan2(sin(b - a), cos(b - a)), mix = (a, b, k) => a + (b - a) * k;
const angled = (a) => { const i = ((round((a * 16) / PI) % 32) + 32) % 32; return [i, (i * PI) / 16]; };

// How each ride waits, is sat on and leaves. `far` is how far from the wall it hovers, `z` how high; `lift` is how fast it climbs once it goes.
const HOW = {
  car: { far: 60, z: 7, seat: [-1, 0, 5], pose: 'drive', push: 900, top: 640, lift: 30, cut: 9, lamp: 34 }, bike: { far: 52, z: 7, seat: [-5, 0, 5], pose: 'astride', push: 1050, top: 700, lift: 26, lamp: 26 },
  truck: { far: 68, z: 7, seat: [-10, 0, 12], push: 620, top: 520, lift: 34, lamp: 42 }, pod: { far: 58, z: 12, seat: [0, 0, 8], push: 1300, top: 900, lift: 120, lamp: 26 },
  sled: { far: 56, z: 2, seat: [-6, 0, 5], pose: 'astride', push: 950, top: 640, lift: 0, lamp: 28 }, drone: { far: 46, z: 16, seat: [0, 0, 0], pose: 'hang', push: 420, top: 420, lift: 130 },
  glider: { far: 26, z: 14, seat: [0, 0, 0], pose: 'hang', push: 520, top: 460, lift: 74, worn: 1 }, zip: { far: 22, z: 24, seat: [0, 0, 0], pose: 'hang', push: 620, top: 620, lift: -16, worn: 1 },
};

export const getaway = (renderer) => new Getaway(renderer);
class Getaway {
  constructor(r) { this.r = r; Object.assign(r.actors.poses, RIDING); this.reset(); }
  reset() { this.s = this.sim = null; this.cues = []; this.signs = []; this.at = new Map(); this.out = false; this.heard = 0; }
  end() { this.s = this.sim = null; this.cues.length = 0; this.out = false; }
  // How long it all takes, or nothing while no one is leaving.
  get length() { return this.s?.end; }
  // What there is to hear: { text: key turn bolt burst come go slam bang, ride, n: which key, seconds: how long until the doors open }.
  cue(text, n = 0) { const { kind, burst, home } = this.s, at = text === 'come' || text === 'go' ? home : this.s; this.cues.push({ type: 'getaway', text, ride: kind, n, seconds: burst, id: ++this.heard, x: round(at.x), y: round(at.y), loud: 1 }); }

  // ---------------------------------------------------------------- the doors
  // Seen from one side a door has a front; from the other we look at its back, and see through it.
  gate(q) { return this.at.get(q.id) || this.measure(q); }
  measure(q) { const a = q.facing ?? -PI / 2, fx = cos(a), fy = sin(a), G = { a, fx, fy, tx: -fy, ty: fx, x: q.x + fx * 4, y: q.y + fy * 4, clear: fy > 0.35, north: fy < -0.3, turn: a + PI / 2 }; this.at.set(q.id, G); return G; }
  lamps(sim) { const G = sim.goal || {}, need = max(1, min(4, G.need || 1)), got = min(need, G.keys || 0); return { need, got }; }
  // Everything about one door that its picture depends on.
  state(q, sim) {
    const s = this.s?.id === q.id ? this.s : null, { need, got } = this.lamps(sim), live = q.open !== false; if (!s) return { live, open: 0, lamps: live ? 'a'.repeat(need) : 'a'.repeat(got) + 'r'.repeat(need - got) };
    const t = s.t, open = snap((t - s.burst) / 0.13) * (1 - seg(t, s.slam - 0.12, s.slam)), shut = t >= s.slam, done = s.keys.filter((k) => t >= k + s.each).length;
    return { live: !shut, open: round(open * 8) / 8, lamps: shut ? 'r'.repeat(need) : 'g'.repeat(done) + 'a'.repeat(need - done), shut, hot: t >= s.turn && !shut, s };
  }
  // What stands: the frame with its leaves, and the sign on top.
  stands(items, sim, on) { for (const q of sim.exits || this.r.level.exits) this.stand(items, q, sim, on); }
  stand(items, q, sim, on) {
    if (!on(q.x, q.y, 110)) return; const { r } = this, G = this.gate(q), S = this.state(q, sim), T = r.T, still = r.opts.reducedMotion, y = G.north ? G.y + 5 : G.y + 23 * abs(G.fx) + 5 * abs(G.fy), quake = S.s && !still && S.s.t - S.s.hit < 0.16 && S.s.t > S.s.hit ? round(sin(S.s.t * 90) * 1.4) : 0;
    const swung = wayOf(q.kind).leaf === 'swing' && !G.north && S.open > 0, it = { y, x: G.x + quake, at: G.y, s: this.door(q.kind, G, swung ? 1 : S.open, S.lamps, S.live, S.open > 0), show: 1 }; items.push(it);
    if (S.open > 0) it.beam = { x: q.x - G.fx * 2, y: q.y - G.fy * 2, facing: G.a + PI, half: 0.62, R: 210, color: '#d8ffec', power: S.open * 1.5 }; else if (S.live) it.beam = { x: q.x - G.fx * 2, y: q.y - G.fy * 2, facing: G.a + PI, half: 0.5, R: 96, color: MINT, power: 0.55, plain: 1 };
    if (swung) for (const k of [-1, 1]) { const [i, a] = angled(k < 0 ? G.turn - S.open * 1.9 : G.turn + PI + S.open * 1.9), hx = G.x + G.tx * -k * WIDE, hy = G.y + G.ty * -k * WIDE; items.push({ y: hy + max(0, sin(a)) * WIDE + (sin(a) > 0 ? y - hy : -4), x: hx, at: hy, s: r.model(`flap${i}`, flapModel, a) }); }
    if (!S.open && !S.shut) { const [i, a] = angled(G.turn), c = 'plate' + (S.hot ? 1 : 0); items.push({ y: y + 0.1, x: G.x, at: G.y, s: r.model(c + i, () => plateModel(S.hot), a), thin: 1 }); }
    const step = still ? 0 : S.live ? floor(r.time * 5) % 6 : 0, sign = { y: y + 0.2, x: G.x + quake, at: G.y - TOP + 1 + (G.north ? 0 : 2), s: r.model(`exit${S.live}${step}`, () => ({ render: () => signPixels(S.live, step) })), thin: 1, live: S.live }; items.push(sign);
    const p = sim.player; sign.seen = r.opts.sight || r.opts.title || r.sight.sees(p.x, p.y, q.x - G.fx * 9, q.y - G.fy * 9); this.signs.push(sign);
  }
  door(kind, G, open, lamps, live, flood) { return this.r.model(`gate${kind}|${G.a.toFixed(2)}|${open}|${lamps}|${live}|${flood}`, () => gateModel(kind, this.r.T, open, lamps, live, flood, G.clear), G.turn); }
  // What lies on the floor in front of it: light, and three arrows that run toward the door.
  floor(g, K, L, q, sim, X, Y, on) {
    if (!on(q.x, q.y, 120)) return; const { r } = this, G = this.gate(q), S = this.state(q, sim), t = r.time, still = r.opts.reducedMotion, R = S.live ? 62 : 34, x = round(q.x - G.fx * 10) - X, y = round(q.y - G.fy * 10) - Y;
    L.globalCompositeOperation = 'lighter'; L.globalAlpha = S.live ? 0.62 + (still ? 0 : 0.12 * sin(t * 4)) : 0.34; L.drawImage(r.lights.disc(R, S.live ? MINT : RED, 5), x - R, y - R); L.globalAlpha = 1; L.globalCompositeOperation = 'source-over';
    if (!S.live || S.s) return; g.fillStyle = MINT; K.fillStyle = '#ffffff';
    for (let i = 0; i < 3; i++) { const d = 24 + i * 13, k = still ? 0.6 : [1, 0.55, 0.3, 0.16][(floor(t * 7) + i) % 4]; g.globalAlpha = k; K.globalAlpha = k; for (let j = -8; j <= 8; j++) { const a = q.x - G.fx * (d + abs(j) * 0.7) + G.tx * j, b = q.y - G.fy * (d + abs(j) * 0.7) + G.ty * j; g.fillRect(round(a) - X, round(b) - Y, 2, 2); K.fillRect(round(a) - X, round(b) - Y, 2, 2); } } g.globalAlpha = K.globalAlpha = 1;
  }

  // ---------------------------------------------------------------- the getaway
  // Once somebody is through, the renderer is handed a copy of the last picture that this may move about. The game's own is never touched.
  play(dt, sim, opts) {
    if (!sim.done || sim.outcome !== 'escaped') { if (this.s) this.end(); return null; }
    if (!this.s) { const p = sim.player, q = (sim.exits || []).filter((e) => e.open !== false).sort((a, b) => hypot(a.x - p.x, a.y - p.y) - hypot(b.x - p.x, b.y - p.y))[0]; if (!q || !this.r.ready) return null; this.begin(q, sim, opts); }
    this.step(dt, opts); return this.sim;
  }
  begin(q, sim, opts) {
    const { r } = this, G = this.gate(q), p = sim.player, { need } = this.lamps(sim), title = !!opts.title, how = HOW[wayOf(q.kind).ride], hunters = (sim.actors || []).filter((a) => !a.gone && !a.down && !a.seat && a.mood === 'hunting' && hypot(a.x - p.x, a.y - p.y) < 280);
    const rush = hunters.some((a) => hypot(a.x - p.x, a.y - p.y) < 150), spot = { x: q.x - G.fx * 13, y: q.y - G.fy * 13 }, reach = hypot(spot.x - p.x, spot.y - p.y), at = min(0.3, max(0.1, reach / 130)), each = rush ? 0.11 : 0.19, turn = at + need * each + 0.05, bolt = turn + (rush ? 0.16 : 0.26), burst = bolt + 0.13, land = burst + (how.worn ? 0.3 : 0.52), go = land + (how.worn ? 0 : 0.14);
    const s = this.s = { q, id: q.id, G, x: q.x, y: q.y, t: 0, was: -1, title, rush, how, kind: wayOf(q.kind).ride, from: { x: p.x, y: p.y, a: p.facing }, spot, at, each, turn, bolt, burst, land, go, slam: go + 0.1, hit: go + 0.24, end: go + (hunters.length ? 1.5 : 1.2) + (how.worn ? 0.25 : 0), keys: Array.from({ length: need }, (_, i) => at + i * each), bits: [], trail: [], spin: 0 };
    // which way along the wall it leaves: the side with less building in the way
    const B = r.base, cost = (k) => { let n = 0; for (let d = 30; d < 420; d += 12) { const a = d / 420 * 0.7, x = q.x + G.fx * (s.far + d * sin(a)) + G.tx * k * d * cos(a), y = q.y + G.fy * (s.far + d * sin(a)) + G.ty * k * d * cos(a); if (B.cov[B.at(round(x), round(y))]) n++; } return n; };
    s.far = how.far + (G.north ? (how.worn ? 0 : 26) : 0); const [a, b] = [cost(1), cost(-1)]; s.side = a === b ? (G.tx > 0 ? 1 : -1) : a < b ? 1 : -1; const along = G.a + s.side * PI / 2; s.head = how.worn ? G.a : along; s.goal = how.worn ? G.a + s.side * (s.kind === 'zip' ? 0.35 : 0.9) : along - s.side * 0.62; if (s.kind === 'zip') s.head = s.goal;
    Object.assign(s, { rx: q.x + G.fx * s.far, ry: q.y + G.fy * s.far, rz: how.z, v: 0 }); s.home = { x: s.rx, y: s.ry };
    if (hypot(r.cam.x - q.x, r.cam.y - q.y) > 320) r.cam.reset(); // somebody who was watching a guard is taken there by a cut, not a sweep
    // the pictures it will need, made one a frame while the keys go in
    const need32 = new Set(); for (let k = 0; k <= 8; k++) need32.add(angled(mix(s.head, s.head + turnTo(s.head, s.goal), k / 8))[0]); s.later = [...need32].map((i) => () => this.ride(i, 1)); for (let k = 1; k <= 8; k++) s.later.push(() => this.door(q.kind, G, wayOf(q.kind).leaf === 'swing' && !G.north ? 1 : k / 8, 'g'.repeat(need), true, true)); s.later.push(() => this.door(q.kind, G, 0, 'r'.repeat(need), false, false));
    if (G.north) { const w = 560, h = 190, c = r.make(w, h), g = c.getContext('2d'), im = g.createImageData(w, h), d = new Uint32Array(im.data.buffer); s.wx = round(q.x) - w / 2; s.wy = round(q.y) - 150; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (B.cov[B.at(s.wx + x, s.wy + y)] || B.cov[B.at(s.wx + x, s.wy + y + 5)]) d[y * w + x] = 0xffffffff; g.putImageData(im, 0, 0); s.wall = c; }
    // the ones close behind run for the door and find it shut
    const gone = new Map(); hunters.sort((a, b) => hypot(a.x - q.x, a.y - q.y) - hypot(b.x - q.x, b.y - q.y)).slice(0, 5).forEach((a, i) => {
      const n = [0, 1, -1, 2, -2][i], to = { x: q.x - G.fx * (17 + abs(n) * 9) + G.tx * n * 19, y: q.y - G.fy * (17 + abs(n) * 9) + G.ty * n * 19 }, path = []; const count = sim.world?.route ? sim.world.route(sim.nav, a.x, a.y, to.x, to.y, path) : -1; const pts = [[a.x, a.y]]; for (let k = 0; k + 1 < (count > 0 ? path.length : 0); k += 2) pts.push([path[k], path[k + 1]]); if (count > 0) pts.push([to.x, to.y]);
      let far = 0; const run = pts.map(([x, y], k) => { if (k) far += hypot(x - pts[k - 1][0], y - pts[k - 1][1]); return [x, y, far]; }); const v = 215, late = max(0.05, s.slam + 0.06 + i * 0.09 - far / v); gone.set(a, { run, far, v, late, first: i === 0, i, there: late + far / v });
    }); s.chase = gone;
    s.crowd = []; const actors = (sim.actors || []).map((a) => {
      const o = Object.assign(Object.create(a), { x: a.x, y: a.y, facing: a.facing, vx: 0, vy: 0, attack: null, stagger: 0, awareness: 0 }), c = gone.get(a); if (c) c.o = o; else if (!a.gone && !a.down && !a.seat && a.kind !== 'drone' && a.pose !== 'sit' && hypot(a.x - q.x, a.y - q.y) < 300 && r.sight.sees(a.x, a.y, spot.x, spot.y)) s.crowd.push(o); return o;
    });
    const player = Object.assign(Object.create(p), { x: p.x, y: p.y, vx: 0, vy: 0, facing: p.facing, pose: 'run', blow: null, stagger: 0, dash: 0, grabBy: -1, carrying: null, duct: null, hide: -1, hidden: false, prompt: null, holdKind: null, hold: 0 });
    this.sim = Object.create(sim, { tick: { value: sim.tick, writable: true }, player: { value: player }, actors: { value: actors }, shots: { value: [] }, darts: { value: [] } }); this.out = false; s.q0 = sim.tick;
  }
  // The picture of the ride at one of 32 headings; a wing opens and rotors turn.
  ride(i, k = 1) { const { kind } = this.s, n = kind === 'glider' ? round(k * 4) / 4 : kind === 'drone' ? floor(this.s.t * 24) % 4 : 0; return this.r.model(`ride${kind}|${i}|${n}`, () => RIDES[kind](kind === 'glider' ? max(0.25, n) : n), (i * PI) / 16); }
  step(dt, opts) {
    const s = this.s, { r } = this, { fx } = r, { G, how } = s, p = this.sim.player, still = opts.reducedMotion; s.was = s.t - (s.t ? 0 : 1e-6); s.t += dt; const t = s.t, now = (at) => s.was < at && t >= at, end = r.now() + 3; while (s.later.length && r.now() < end) s.later.shift()(); this.sim.tick = s.q0 + floor(t * 60);
    // up to the door, the keys, and through it
    const a = min(1, t / s.at), x0 = p.x, y0 = p.y; if (t < s.burst) { p.x = mix(s.from.x, s.spot.x, a); p.y = mix(s.from.y, s.spot.y, a); p.pose = a < 1 ? 'run' : 'interact'; const to = a < 1 && hypot(s.spot.x - s.from.x, s.spot.y - s.from.y) > 6 ? atan2(s.spot.y - s.from.y, s.spot.x - s.from.x) : G.a; p.facing += turnTo(p.facing, to) * min(1, dt * 22); }
    else { const k = min(1, (t - s.burst) / 0.15); p.pose = 'dash'; p.facing = G.a; p.x = s.spot.x + G.fx * 11 * k; p.y = s.spot.y + G.fy * 11 * k; } if (dt > 0) { p.vx = (p.x - x0) / dt; p.vy = (p.y - y0) / dt; }
    this.out = t >= s.burst + 0.15; for (const k of s.keys) if (now(k + s.each * 0.72)) { this.cue('key', s.keys.indexOf(k)); if (!still) fx.sparks(s.x, s.y, 22, 3, 60, PAPER, G.a + PI); } if (now(s.turn)) this.cue('turn'); if (now(s.bolt)) this.cue('bolt');
    if (now(s.burst)) { this.cue('burst'); fx.shine = { x: s.x, y: s.y - 20, t: 0, life: s.slam - s.burst + 0.12 }; fx.ring(s.x, s.y, 6, 150, 0.8, MINT, { wide: 3 }); fx.coins(s.x, s.y, 30, 14, 120); fx.papers(s.x, s.y, 12); fx.flare(s.x, s.y, 170, still ? 0.6 : 0.9, '#c8ffe8', 1.3); if (!still) { fx.kick = 0; r.cam.kick(0.5); r.cam.push(G.fx * 5, G.fy * 5); fx.puff(s.x, s.y, 10, 90, G.a + PI, 1.2); } }
    if (now(s.slam)) { this.cue('slam'); fx.puff(s.x, s.y, 6, 50, G.a + PI, 1.4); if (!still) r.cam.kick(0.36); }
    this.move(dt, t, now, still); this.guards(dt, t, now, fx);
    for (const b of s.bits) { b.t += dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z = max(0, b.z + b.vz * dt); b.vz -= b.g * dt; const d = 1 - min(1, b.drag * dt); b.vx *= d; b.vy *= d; } s.bits = s.bits.filter((b) => b.t < b.life);
    // the eye follows them out, but not so far that the door is lost
    const k = this.out ? seg(t, s.burst + 0.15, s.go + 0.3) : 0, dx = s.rx - s.x, dy = s.ry - s.y - s.rz * 0.6, d = hypot(dx, dy) || 1, q = (min(d, s.chase.size ? 110 : 200) / d) * k * (s.chase.size ? 1 - 0.7 * seg(t, s.go + 0.5, s.go + 1.2) : 1); this.who = still ? { x: s.x, y: s.y, facing: G.a } : this.out ? { x: mix(p.x, s.x + dx * min(1, q), k), y: mix(p.y, s.y + dy * min(1, q), k), vx: 0, vy: 0, facing: G.a } : null;
  }
  bit(x, y, z, vx, vy, vz, life, colors, size = 1, g = 0, drag = 1.5) { if (this.s.bits.length < 160) this.s.bits.push({ x, y, z, vx, vy, vz, g, drag, t: 0, life, colors, size }); }
  // What waits outside: it slides up along the wall, takes the runner on, and goes.
  move(dt, t, now, still) {
    const s = this.s, { G, how, kind } = s, rnd = () => this.r.fx.rnd(), bx = s.rx, by = s.ry;
    if (!how.worn && t < s.go) { const k = 1 - seg(t, 0, s.burst - 0.05) ** 0.6, d = -k * 300; s.rx = s.home.x + cos(s.head) * d; s.ry = s.home.y + sin(s.head) * d; s.rz = how.z + (kind === 'sled' ? 0 : 1.6 * sin(t * 6)) - (t > s.land ? 4 * sin(min(1, (t - s.land) / 0.14) * PI) : 0); if (now(0.05)) this.cue('come'); }
    if (t >= s.go) { if (now(s.go)) { this.cue('go'); if (!still) this.r.cam.kick(0.24); } const u = t - s.go; s.v = min(how.top, s.v + how.push * dt); s.head += turnTo(s.head, s.goal) * min(1, dt * 2.2); s.rx += cos(s.head) * s.v * dt; s.ry += sin(s.head) * s.v * dt; s.rz = max(2, s.rz + how.lift * min(1, u * 2) * dt); }
    else if (how.worn) { s.rx = s.x + G.fx * mix(4, s.far, seg(t, s.burst + 0.15, s.land)); s.ry = s.y + G.fy * mix(4, s.far, seg(t, s.burst + 0.15, s.land)); s.rz = 4 + (how.z - 4) * snap((t - s.burst - 0.15) / 0.2); }
    s.vx = dt ? (s.rx - bx) / dt : 0; s.vy = dt ? (s.ry - by) / dt : 0; const c = cos(s.head), n = sin(s.head), back = kind === 'truck' ? 38 : kind === 'car' ? 30 : 23, tail = (v) => [s.rx - c * back - n * v, s.ry - n * back + c * v];
    if (!how.worn && kind !== 'drone' && dt) s.trail.push([...tail(-7), ...tail(7), s.rz + 8, t]); s.trail = s.trail.filter((q) => t - q[5] < 0.34);
    if (dt && !still) {
      if (kind === 'sled' && s.v + hypot(s.vx, s.vy) > 40) for (let i = 0; i < 4; i++) { const [x, y] = tail((rnd() - 0.5) * 18); this.bit(x, y, 1, -c * 60 + (rnd() - 0.5) * 90, -n * 60 + (rnd() - 0.5) * 90, 40 + rnd() * 90, 0.5 + rnd() * 0.3, ICE, 1 + floor(rnd() * 3), 260); }
      if (kind === 'pod' && t > s.land) for (let i = 0; i < 4; i++) { const [x, y] = tail((rnd() - 0.5) * 16); this.bit(x, y, s.rz + 3, -c * 160 + (rnd() - 0.5) * 60, -n * 160 + (rnd() - 0.5) * 60, (rnd() - 0.5) * 40, 0.3 + rnd() * 0.3, t < s.go ? ICE : ['#ffffff', '#ffe08c', '#ff8a4a'], 2 + floor(rnd() * 3), 0, 2); }
      if ((kind === 'car' || kind === 'truck' || kind === 'bike') && t > s.go) for (let i = 0; i < 2; i++) { const [x, y] = tail((rnd() - 0.5) * 16); this.bit(x, y, s.rz + 2, s.vx * 0.2, s.vy * 0.2, -10, 0.34, ['#f2fff8', MINT, '#1f9c74'], 1 + floor(rnd() * 2)); }
      if (kind === 'zip' && this.out) for (let i = 0; i < 2; i++) this.bit(s.rx, s.ry, s.rz + 46, -c * 90 + (rnd() - 0.5) * 80, -n * 90 + (rnd() - 0.5) * 80, 30 * rnd(), 0.32, PAPER, 1 + (i & 1), 240);
      if (kind === 'glider' && t > s.land && rnd() < 0.7) { const v = (rnd() < 0.5 ? -1 : 1) * 38; this.bit(s.rx - c * 12 - n * v, s.ry - n * 12 + c * v, s.rz + 44, 0, 0, 0, 0.4, ['#ffffff', '#a8ffe0', '#4ff0b8'], 1); }
    }
  }
  // Run to the door, hit it, and stand there.
  guards(dt, t, now, fx) {
    const s = this.s; for (const o of s.crowd) { if (now(s.burst + 0.04)) o.pose = 'startle'; else if (now(s.burst + 0.6)) o.pose = 'look'; if (t > s.burst) o.facing += turnTo(o.facing, atan2(s.y - o.y, s.x - o.x)) * min(1, dt * 12); } if (now(min(s.burst, 0.5))) for (const o of this.sim.actors) o.say = null;
    for (const c of s.chase.values()) {
      const { o, run } = c, d = max(0, min(c.far, (t - c.late) * c.v)), x = o.x, y = o.y; if (c.far > 6 && d > 0) { let k = 1; while (k < run.length - 1 && run[k][2] < d) k++; const [ax, ay, ad] = run[k - 1], [bx, by, bd] = run[k], q = bd > ad ? (d - ad) / (bd - ad) : 1; o.x = mix(ax, bx, q); o.y = mix(ay, by, q); }
      if (dt) { o.vx = (o.x - x) / dt; o.vy = (o.y - y) / dt; } const moving = c.far > 6 && t >= c.late && d < c.far, face = moving && hypot(o.x - x, o.y - y) > 0.2 ? atan2(o.y - y, o.x - x) : atan2(s.y - o.y, s.x - o.x); o.facing += turnTo(o.facing, face) * min(1, dt * 14);
      const beast = o.kind === 'hound' || o.kind === 'drone'; o.pose = moving ? 'run' : t < c.late ? (t > s.burst && t < s.burst + 0.4 ? 'startle' : beast ? 'idle' : 'point') : t < c.there + 0.42 && c.first && !beast ? 'shove' : beast ? 'idle' : c.i % 2 ? 'point' : 'radio'; if (c.first && c.far > 6 && now(c.there + 0.1)) { s.hit = t; this.cue('bang'); if (!s.title && o.kind !== 'sentry') o.say = ['They got away!', 'Too late!', 'Open this door!'][o.id % 3]; fx.sparks(s.x, s.y, 26, 8, 110, PAPER, s.G.a + PI); }
    }
  }

  // ---------------------------------------------------------------- outside the walls
  // The night out there is drawn after the dark of the building, so nothing in here dims it. Behind a wall that faces us it is hidden, until it is high enough.
  outside(g, X, Y, w, h) {
    const { r } = this, s = this.s; for (const q of this.signs) if (q.seen) { const c = r.lights.disc(26, q.live ? MINT : RED, 4); g.drawImage(q.s.c, q.dx, q.dy); g.globalCompositeOperation = 'lighter'; g.globalAlpha = q.live ? 0.3 : 0.16; g.drawImage(c, q.dx + 17 - 26, q.dy + 8 - 26); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; } this.signs.length = 0; if (!s) return; const { G, how, kind } = s, t = s.t, O = r.screen('O', w, h), still = r.opts.reducedMotion, gone = still ? 1 - seg(t, s.go + 0.1, s.go + 0.7) : 1; O.globalCompositeOperation = 'source-over'; O.globalAlpha = gone; O.clearRect(0, 0, w, h);
    const [i, a] = angled(s.head), k = kind === 'glider' ? snap((t - s.burst - 0.12) / 0.2) : 1, ride = !how.worn || this.out ? this.ride(i, k) : null, x = round(s.rx) - X, y = round(s.ry - s.rz) - Y;
    if (t > s.go + 0.2 && !s.left && (x < -44 || y < -64 || x > w + 44 || y > h + 60)) { s.left = t; s.end = min(s.end, max(t + 0.25, s.chase.size ? s.hit + 0.95 : s.slam + 0.4)); } // out of sight: nothing more to wait for
    if (kind === 'zip') { const far = 620 * snap((t - s.burst + 0.1) / 0.22), z = TOP - 5; if (far > 0) { O.fillStyle = '#0a0c1a'; for (let d = 0; d < far; d += 1) { const u = round(s.x + cos(s.goal) * d) - X, v = round(s.y + sin(s.goal) * d - z + d * 0.012) - Y; O.fillRect(u, v, 1, 2); } O.fillStyle = '#a8b6da'; for (let d = 0; d < far; d += 1) O.fillRect(round(s.x + cos(s.goal) * d) - X, round(s.y + sin(s.goal) * d - z + d * 0.012) - 1 - Y, 1, 1); } }
    this.lines(O, X, Y, t); if (kind === 'sled') { O.globalAlpha = 0.3 * gone; O.fillStyle = '#081030'; O.fillRect(x - 20, y + 2, 40, 6); O.globalAlpha = gone; }
    if (ride && !how.worn) O.drawImage(ride.c, x - ride.ox, y - ride.oy); if (this.out) this.rider(O, X, Y, t, a); if (ride && how.worn) O.drawImage(ride.c, x - ride.ox, y - ride.oy);
    for (const b of s.bits) { const f = b.t / b.life; O.globalAlpha = gone * min(1, 2.4 - f * 2.4); O.fillStyle = b.colors[min(2, floor(f * 3))]; const n = b.size > 1 && f > 0.6 ? b.size - 1 : b.size; O.fillRect(round(b.x) - X, round(b.y - b.z) - Y, n, n); } O.globalAlpha = 1;
    if (s.wall && s.rz < 60) { O.globalCompositeOperation = 'destination-out'; O.drawImage(s.wall, s.wx - X, s.wy - Y); O.globalCompositeOperation = 'source-over'; }
    // lamps and thrusters light the air round them
    g.drawImage(r.O, 0, 0); if (how.worn || still || (s.wall && s.rz < 60 && t < 0.2)) return; g.globalCompositeOperation = 'lighter'; const R = 30, c = cos(s.head), n = sin(s.head); g.globalAlpha = 0.34; g.drawImage(r.lights.disc(R, MINT, 5), x - R, y - R); if (how.lamp && t > s.land - 0.6) { const q = r.lights.disc(R, '#ffe0a0', 5); for (const d of [how.lamp, how.lamp + 22]) { g.globalAlpha = d > how.lamp ? 0.26 : 0.4; g.drawImage(q, round(x + c * d) - R, round(y + n * d) - R - 6); } } if (kind === 'pod' && t > s.go) { g.globalAlpha = 0.7; g.drawImage(r.lights.disc(R, '#ffb060', 5), round(x - c * 24) - R, round(y - n * 24) - R - 10); } g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  }
  // Two lines of light behind it, as long as it is fast.
  lines(O, X, Y, t) { const { trail, kind } = this.s; if (trail.length < 2 || kind === 'sled' || kind === 'pod') return; for (let i = 1; i < trail.length; i++) { const a = trail[i - 1], b = trail[i], f = 1 - (t - b[5]) / 0.34; for (const j of [0, 2]) { const n = max(1, Math.ceil(max(abs(b[j] - a[j]), abs(b[j + 1] - a[j + 1])))); if (n < 2) continue; O.globalAlpha = f * 0.9; O.fillStyle = f > 0.6 ? '#ffb0a8' : f > 0.3 ? '#ff4a5c' : '#8c1a4a'; for (let q = 0; q < n; q++) O.fillRect(round(mix(a[j], b[j], q / n)) - X, round(mix(a[j + 1] - a[4], b[j + 1] - b[4], q / n)) - Y, 2, f > 0.4 ? 2 : 1); } } O.globalAlpha = 1; }
  // The runner in the air between the door and the seat, and then in it.
  rider(O, X, Y, t, a) {
    const s = this.s, { r } = this, { G, how } = s, k = min(1, (t - s.burst - 0.15) / (s.land - s.burst - 0.15)), on = k >= 1 || (how.worn && k > 0.35); if (on && !how.pose) return; const [u, v, z0] = how.seat, sx = s.rx + cos(a) * u - sin(a) * v, sy = s.ry + sin(a) * u + cos(a) * v, z = how.worn ? s.rz : on ? s.rz + z0 : mix(5, s.rz + z0, k) + 19 * sin(k * PI), x = on || how.worn ? sx : mix(s.x + G.fx * 5, sx, k), y = on || how.worn ? sy : mix(s.y + G.fy * 5, sy, k);
    const D = r.actors.design('runner', 'player'), pose = on ? how.pose : 'leap', f = r.actors.frame(D, pose, dirOf(on ? a : G.a), on ? r.actors.tick(pose, t, 0) : 0), it = r.wear({ actor: this.sim.player, x, y, s: f }, pose, z, -400, { vx: s.vx, vy: s.vy }), dx = round(x) - f.ox - X, dy = round(y - z) - f.oy - Y;
    if (!r.scarf.front) r.scarf.draw(O, X, Y, it.scarf); if (on && how.cut) { O.save(); O.beginPath(); O.rect(dx, dy, f.c.width, round(s.ry - s.rz - how.cut + 4 + 3 * abs(cos(a))) - Y - dy); O.clip(); } O.drawImage(f.c, dx, dy); if (on && how.cut) O.restore(); if (r.scarf.front) r.scarf.draw(O, X, Y, it.scarf);
  }

  // ---------------------------------------------------------------- the lock, up close
  over(g, X, Y, w, h) {
    const s = this.s; if (!s || s.title) return; const { r } = this, t = s.t, still = r.opts.reducedMotion, up = still ? (t < s.burst ? 1 : 0) : snap(t / 0.13) * (1 - seg(t, s.burst, s.burst + 0.09)); if (up <= 0) return; const { w: W, h: H } = PANEL; s.pic ||= r.make(W, H); s.px ||= s.pic.getContext('2d').createImageData(W, H);
    s.panel ||= this.place(w); const px = new Uint32Array(s.px.data.buffer); px.fill(0); paintLock(px, { need: s.keys.length, keys: s.keys.map((k) => max(0, min(1, (t - k) / (s.each * 0.8)))), turn: seg(t, s.turn, s.bolt), bolt: snap((t - s.bolt) / 0.12), t }); s.pic.getContext('2d').putImageData(s.px, 0, 0);
    const cx = max(4, min(w - W - 4, s.panel[0] - X)), cy = max(14, min(h - H - 14, s.panel[1] - Y)), n = max(2, round(H * up)), top = cy + ((H - n) >> 1);
    g.globalAlpha = 0.5; g.fillStyle = '#05040f'; g.fillRect(cx + 3, top + 4, W, n); g.globalAlpha = 1; g.drawImage(s.pic, 0, (H - n) >> 1, W, n, cx, top, W, n);
  }
  // Below the door, above it or to one side: wherever it covers nobody who matters, and not the ride.
  place(w) {
    const s = this.s, { w: W, h: H } = PANEL, x = round(s.spot.x), y = round(s.spot.y), side = min(44, (w >> 1) - W - 4), all = [[x - (W >> 1), y + 22, 0], [x + side, y - 50, 1], [x - side - W, y - 50, 1.2], [x - (W >> 1), y - 66 - H, 1.4]];
    const inside = ([a, b], u, v, m) => u > a - m && u < a + W + m && v > b - m && v < b + H + m; for (const q of all) { for (const { o, run } of s.chase.values()) if (inside(q, o.x, o.y - 20, 22) || inside(q, run[run.length >> 1][0], run[run.length >> 1][1] - 20, 14)) q[2] += 3; for (const o of s.crowd) if (inside(q, o.x, o.y - 20, 18)) q[2] += 1.5; if (inside(q, s.home.x, s.home.y - s.how.z, 30)) q[2] += 2; if (inside(q, x, y - 20, 14)) q[2] += 9; }
    return all.sort((a, b) => a[2] - b[2])[0];
  }
}
