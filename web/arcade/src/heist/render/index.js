// The picture of a heist. The world is drawn at one art pixel per unit on small
// canvases (colour, light, dark), put together, then enlarged by a whole number.
//
//   const r = new HeistRenderer({ createCanvas });
//   r.setLevel(level); r.ingest(events, sim); r.update(dt, view, opts); r.draw(ctx, W, H, view, opts);
import { Actors, dirOf } from '../art/actors.js';
import { bearingOf } from '../art/poses.js';
import { kit } from '../sim/arms.js';
import { FLAT, HUNG, propKind, propModel } from '../art/props.js';
import { themeOf } from '../art/themes.js';
import { THINGS, cameraModel, doorModel, leafModel, paneModel } from '../art/things.js';
import { inLoop, segments } from '../contract.js';
import { Building } from './bake.js';
import { Arms } from './arms.js';
import { Blows, SHOTS, blowOf } from './blows.js';
import { Camera } from './camera.js';
import { ducts } from './duct.js';
import { Effects } from './fx.js';
import { Lights } from './light.js';
import { Marks } from './marks.js';
import { Ribbon, SCARF } from './ribbon.js';
import { Sight } from './sight.js';
import { Weather } from './weather.js';

const { PI, abs, atan2, cos, exp, floor, hypot, max, min, round, sin } = Math;
const TALL = { rack: 45, core_rack: 45, fridge: 40, cabinet: 40, shelf: 40, locker: 39, statue: 50, column: 54, vending: 41, deposit_boxes: 42, screen_wall: 44, monitor_wall: 42, tank: 44, tree: 58, palm: 56, suit_rack: 40, bunk: 38, cooling: 42, curtain: 44, scaffold: 48, boulder: 26, hopper: 42, back_bar: 40, crucible: 40, lift: 46 };
const WARM = new Set(['desk', 'reception', 'table', 'piano', 'console', 'stove', 'crucible', 'ladle', 'mould', 'back_bar', 'jukebox', 'work_lamp', 'light_stand', 'till']);
const NIGHT = '#0b0920', PLAIN = [[1, 0.88]], CONES = [[1, 0.26], [0.72, 0.36], [0.42, 0.44]], HAZE = [[0.78, 0.8]];
const TORCH = ['#fff0cc', '#ffd884', '#ff8a70'], DRONE = '#8cf0ff', reachOf = (a) => round((a.range || 190) / 8) * 8;
const TRAIL = { run: 16, dash: 50, stumble: 46 }, LENS = { guard: 1, sentry: 1, captain: 1, drone: 1 };
const list = (v) => v || [];
const south = (q, x) => { if (!q.P) q.P = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [q.x + (a * q.w * q.c - b * q.h * q.s) / 2, q.y + (a * q.w * q.s + b * q.h * q.c) / 2]); x = max(q.x - q.ex + 0.5, min(q.x + q.ex - 0.5, x)); let y = -1e9; for (let i = 0; i < 4; i++) { const [ax, ay] = q.P[i], [bx, by] = q.P[(i + 1) % 4]; if (min(ax, bx) <= x && x <= max(ax, bx)) y = max(y, abs(bx - ax) < 0.5 ? max(ay, by) : ay + ((by - ay) * (x - ax)) / (bx - ax)); } return y; };
// What people sit on: how far in front of its middle they do, and how much higher than a chair is.
const SEATS = { chair: [0, 3], stool: [0, 5], bench: [1, 3], sofa: [3, 2], booth: [-11, 3], seats: [2, 4], bed: [25, 3] }, RESTING = new Set(['idle', 'chat', 'look']);

export class HeistRenderer {
  constructor({ createCanvas, now, live } = {}) {
    this.live = live ?? typeof requestAnimationFrame === 'function'; this.job = null; this.iris = Infinity; // live: work is spread over frames, behind a dark that opens
    this.make = createCanvas || ((w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; });
    this.now = now || (() => performance.now()); this.actors = new Actors(this.make); this.lights = new Lights(this.make); this.marks = new Marks(this.make); this.senses = null; this.fx = new Effects(this.lights); this.blows = new Blows(this.make); this.arms = new Arms(this.make); this.cam = new Camera(); this.weather = new Weather(this.make); this.sprites = new Map(); this.time = 0; this.camera = { x: 0, y: 0, zoom: 2 };
  }
  // -------------------------------------------------------------- one building
  // Live, this returns at once and the building is worked out over the next frames; `ready` says when.
  setLevel(level, sim) { this.last = sim; this.job = this.load(level); this.ready = false; if (!this.live || level === this.level) this.pump(Infinity); }
  pump(ms) { const end = this.now() + ms; do if (this.job.next().done) { this.job = null; this.ready = true; this.iris = 0; this.warmed = null; return; } while (this.now() < end); }
  // One building in small steps.
  *load(level) {
    const T = this.T = themeOf(level.theme); this.time = 0; this.cam.reset(); this.marks.reset(); this.fx.reset(T); this.blows.reset(); this.walk = new Map(); this.scarf = new Ribbon(); this.scarfT = 0; this.ghosts = []; this.alert = 0; this.rung = 9; this.hush = 0; this.opts = {}; this.duct = null; this.vents?.reset();
    if (level === this.level) { for (const q of this.doors) q.open = q.d.open ? 1 : 0; for (const q of this.lamps) q.on = 1; this.blocks = null; this.syncDoors(null, 1); return; } // the same building again
    this.level = null; this.sprites.clear(); yield* this.weather.prepare(T);
    const edges = segments(level), casts = []; this.props = []; this.flat = []; this.byProp = new Map(); this.seats = new Map();
    const add = (p, kind, seed) => {
      const angle = p.angle || 0;
      if (HUNG.has(kind) && cos(angle) < -0.3) return null; // on the far side of a wall that has its back to us
      const c = cos(angle), s = sin(angle), key = `${kind}|${p.w}|${p.h}|${angle.toFixed(2)}|${seed % 5}`; let made = this.sprites.get(key); if (!made) { const model = propModel(kind, p.w, p.h, T, seed); this.sprites.set(key, made = { sprite: this.sprite(model.render(angle)), parts: model.parts }); }
      const item = { ...p, angle, kind, sprite: made.sprite, c, s, tallness: TALL[kind] || (p.tall ? 40 : 20) }; if (FLAT.has(kind)) this.flat.push(item); else { this.props.push(item); for (const part of made.parts) casts.push({ p: part, x: p.x, y: p.y, c, s }); }
      item.ex = (abs(c) * p.w + abs(s) * p.h) / 2; item.ey = (abs(s) * p.w + abs(c) * p.h) / 2; return item;
    };
    for (const [i, p] of level.props.entries()) { this.byProp.set(p.id ?? i, add(p, propKind(p.kind), level.seed * 31 + i)); if (p.kind === 'booth') add({ ...p, id: -1, x: p.x - sin(p.angle) * 6, y: p.y + cos(p.angle) * 6, w: p.w * 0.46, h: p.h * 0.4 }, 'booth_table', i); if (i % 12 === 11) yield; }
    this.base = new Building(level, T, this.make); yield* this.base.build(casts); this.fx.floor = (x, y) => this.base.solid(x, y); this.sight = new Sight(level, this.base.rise, level.props.filter((p) => p.tall));
    this.doors = level.doors.map((d) => ({ d, open: d.open ? 1 : 0, wide: hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]), angle: atan2(d.b[1] - d.a[1], d.b[0] - d.a[0]) })); this.lamps = null; this.blocks = null; this.syncDoors(null, 1);
    this.lamps = level.lights.map((l) => { const r = level.rooms.find((q) => inLoop(q.polygon, l.x, l.y)); return { l, bright: r ? 0.5 + r.light * 0.4 : 0.6, on: 1, pic: null, kept: new Map(), want: 'd' }; }); this.cast = null; this.syncDoors(null, 0);
    this.panes = level.glass.map((g) => ({ g, x: (g.a[0] + g.b[0]) / 2, y: (g.a[1] + g.b[1]) / 2, angle: atan2(g.b[1] - g.a[1], g.b[0] - g.a[0]), wide: hypot(g.b[0] - g.a[0], g.b[1] - g.a[1]) }));
    this.fx.pane = (x, y) => { const q = this.panes.find((v) => hypot(v.x - x, v.y - y) < v.wide / 2 + 12); return q && [q.g.b[0] - q.g.a[0], q.g.b[1] - q.g.a[1]]; }; this.level = level;
  }
  sprite({ w, h, ox, oy, px, glow }) { const c = this.make(w, h), g = c.getContext('2d'), im = g.createImageData(w, h), d = new Uint32Array(im.data.buffer); d.set(px); g.putImageData(im, 0, 0); const mask = this.make(w, h), q = mask.getContext('2d'); for (let i = 0; i < d.length; i++) d[i] = px[i] ? 0xffffffff : 0; q.putImageData(im, 0, 0); let lit = null; if (glow) { lit = this.make(w, h); d.set(glow); lit.getContext('2d').putImageData(im, 0, 0); } return { c, m: mask, lit, ox: -ox, oy: -oy, w, h }; }
  model(key, fn, angle = 0) { let s = this.sprites.get(key); if (!s) this.sprites.set(key, s = this.sprite(fn().render(angle))); return s; }
  syncDoors(sim, dt) {
    let moved = false; for (const [i, q] of this.doors.entries()) { const v = list(sim?.doors)[i]?.open, to = typeof v === 'number' ? v : v ? 1 : 0; if (q.open !== to) { const step = dt * (q.d.kind === 'vault' ? 0.9 : 5); q.open += max(-step, min(step, to - q.open)); moved = true; } }
    if (!moved && this.blocks) return;
    this.blocks = this.doors.filter((q) => q.open < 0.98).map(({ d, open }) => { const k = d.kind === 'swing' ? (open > 0.4 ? 0 : 1) : 1 - open; return { ax: d.a[0], ay: d.a[1], bx: d.a[0] + (d.b[0] - d.a[0]) * k, by: d.a[1] + (d.b[1] - d.a[1]) * k, h: abs(d.b[0] - d.a[0]) > abs(d.b[1] - d.a[1]) ? 46 : 0, back: false }; }); this.sight.setDoors(this.blocks);
    for (const l of list(this.lamps)) l.want = this.lampKey(l);
  }
  // Everything that happened in one tick, before the next one overwrites it.
  ingest(events, sim) { this.fx.ingest(events, sim || this.last); for (const e of events) if (e.type === 'strike') { const a = list((sim || this.last)?.actors).find((q) => q.id === e.id); if (a && (this.walk?.get(a.id)?.show ?? 1) > 0.3) this.blows.strike(a, e.text); } else if (e.type === 'swing') this.blows.mine((sim || this.last)?.player, e.text); if (this.fx.kick) { this.cam.kick(this.fx.kick); this.fx.kick = 0; } if (this.fx.push) { this.cam.push(...this.fx.push); this.fx.push = null; } }

  update(dt, sim, opts = {}) {
    dt = min(dt, 0.1); this.dt = dt; this.time += dt; this.opts = opts; this.last = sim; if (this.job) this.pump(12); else if (this.cast) this.shining(opts.budget ?? 2.5); if (!this.ready) { this.cam.update(dt, sim, opts, null); return; } this.syncDoors(sim, dt); const p = sim.player, all = opts.sight || opts.title, t = this.time, wise = (sim.intel || 0) > (sim.tick || 0), duct = this.duct = (this.vents ||= ducts(this))?.update(sim) || null, deep = duct?.k > 0.5, eye = !duct ? p : deep ? duct.out : duct.near, reach = deep ? 60 + 130 * duct.u : 470;
    for (const a of [p, ...list(sim.actors)]) {
      if (a.gone) continue; const id = a === p ? 'player' : a.id, w = this.walk.get(id) || { x: a.x, y: a.y, d: 0, pose: a.pose, since: t, show: 0 }, m = hypot(a.x - w.x, a.y - w.y); w.d += m < 40 ? (m > 0.3 && cos(atan2(a.y - w.y, a.x - w.x) - a.facing) < -0.35 ? -m : m) : 0; /* feet go backwards when the body does */ w.x = a.x; w.y = a.y; if (w.pose !== a.pose) { w.pose = a.pose; w.since = t; } if (a !== p && (a.down || a.pose === 'down' || a.pose === 'rise' || a.mode === 'wake') && !a.seat) this.lay(a, w, p, dt); else w.lies = null; if (a !== p) this.perch(a, w, dt);
      const seen = a === p || all || (hypot(a.x - eye.x, a.y - eye.y) < reach && this.sight.sees(eye.x, eye.y, a.x, a.y)); w.show += max(-dt * 4, min(dt * 9, (seen ? 1 : 0) - w.show)); w.ghost = !seen && wise; this.walk.set(id, w);
      if (w.show > 0.5 && TRAIL[a.pose]) this.fx.trail(a.x, a.y, a.vx || 0, a.vy || 0, dt * TRAIL[a.pose]);
    }
    const to = sim.alarm?.phase >= 3 ? 1 : sim.alarm?.phase === 2 ? 0.62 : 0; this.alert += max(-dt * 0.8, min(dt * 1.6, to - this.alert)); this.rung = to > this.hush ? 0 : this.rung + dt; this.hush = to; this.fx.follow([...list(sim.shots), ...list(sim.darts)]); this.fx.update(dt, p); this.blows.tick = sim.tick || 0; this.blows.shots = list(sim.shots); this.blows.update(dt); this.cam.update(dt, sim, opts, this.fx.focus, duct && { x: duct.cx, y: duct.cy, vx: duct.vx * duct.k, vy: duct.vy * duct.k, facing: p.facing });
    if (this.ghosts.length) this.ghosts = this.ghosts.filter((g) => t - g.t < 0.34); this.warm(this.live && this.iris < Infinity ? 9 : opts.budget ?? 2.5);
  }
  // A lamp's picture depends on which doors near it are open. It is worked out a
  // little each frame once they rest, kept, and faded over the old one.
  lampKey(q) { let key = 'd'; for (const v of q.near ||= this.doors.filter(({ d }) => hypot((d.a[0] + d.b[0]) / 2 - q.l.x, (d.a[1] + d.b[1]) / 2 - q.l.y) < q.l.radius + 24)) { if (v.open > 0.02 && v.open < 0.98) return q.want ?? 'd'; key += round(v.open); } return key; }
  relight(q, now) {
    const old = q.kept.get(q.want); if (old) return this.swap(q, q.want, old); if (now) return this.swap(q, q.want, this.lights.lamp(this.base, this.sight, q.l, q.bright));
    if (!this.cast || this.cast.key !== this.cast.q.want) this.cast = { q, key: q.want, work: this.lights.cast(this.base, this.sight, q.l, q.bright) };
  }
  swap(q, key, pic) { if (q.kept.size > 7) q.kept.delete(q.kept.keys().next().value); q.kept.set(key, pic); q.was = q.pic; q.fade = q.pic ? 0 : 1; q.pic = pic; q.key = key; q.rev = this.turns = (this.turns || 0) + 1; q.still = false; }
  // The light over one square of the building: what it keeps, and all lamps at rest, put together once. A hall full of lamps costs no more than a dark one. A lamp that fades or is switched is drawn by itself until it rests.
  gather(q) {
    const lit = (q.lamps ||= this.lamps.filter(({ l }) => l.x + l.radius > q.x - 1 && l.x - l.radius < q.x + q.w + 1 && l.y + l.radius > q.y - 1 && l.y - l.radius - 47 < q.y + q.h)).filter((v) => v.still && v.on > 0); if (!lit.length) return q.amb;
    const key = lit.map((v) => v.rev).join(); if (key !== q.key) { q.key = key; const g = (q.sum ||= this.make(q.w, q.h)).getContext('2d'); g.globalCompositeOperation = 'copy'; g.drawImage(q.amb, 0, 0); g.globalCompositeOperation = 'screen'; for (const v of lit) g.drawImage(v.pic.c, v.pic.x - q.x, v.pic.y - q.y); } return q.sum;
  }
  shining(ms) { const end = this.now() + ms; while (this.cast) { const r = this.cast.work.next(); if (r.done) { this.swap(this.cast.q, this.cast.key, r.value); this.cast = null; } if (this.now() >= end) break; } }
  // Uses a little spare time each frame to paint what will be on screen soon.
  warm(budget) { if (this.warmed === this.base || !this.base.prewarm(this.cam.x, this.cam.y, budget, this.now)) return; const q = this.lamps.find((l) => !l.pic); if (q) this.relight(q, !this.live); else if (!this.torches()) this.warmed = this.base; }
  // The torches, camera beams and alarm lamps this building will need, one a frame, so that none is made in the middle of a chase.
  torches() {
    const v = this.last || {}, want = [[170, '#ff3048']]; for (const a of list(v.actors)) if (LENS[a.kind]) for (const c of [a.kind === 'drone' ? DRONE : TORCH[0], TORCH[1], TORCH[2]]) want.push([reachOf(a), c]); for (const q of list(v.cameras)) for (const c of ['#46c8b4', '#ffab3c', '#ff3a50']) want.push([round(q.range || 200), c]);
    const next = want.find(([R, c]) => !this.lights.kept.has(`t${R}|${c}|p`)); if (next) this.torch(...next); return !!next;
  }
  torch(R, color) { return this.lights.once(`t${R}|${color}|p`, () => (this.Lg || this.screen('L', 8, 8)).createPattern(this.lights.torch(R, color), 'no-repeat')); }
  size(W, H) { return max(1, round(Math.sqrt((W * H) / 345000))); }
  screen(name, w, h) { let c = this[name]; if (!c || c.width !== w || c.height !== h) { c = this[name] = this.make(w, h); this[`${name}g`] = c.getContext('2d'); this[`${name}g`].imageSmoothingEnabled = false; } return this[`${name}g`]; }

  draw(ctx, W, H, sim, opts = this.opts || {}) {
    const Z = max(1, round(opts.zoom || this.size(W, H) * (opts.focus?.zoom || 1))), pad = opts.insets || {}, w = Math.ceil(W / Z) + 2, h = Math.ceil(H / Z) + 2, cam = this.cam, cx = cam.x + cam.shakeX - (W + (pad.left || 0) - (pad.right || 0)) / 2 / Z, cy = cam.y + cam.shakeY - (H + (pad.top || 0) - (pad.bottom || 0)) / 2 / Z, X = floor(cx), Y = floor(cy), T = this.T, p = sim.player, t = this.time, still = !!opts.reducedMotion, all = opts.sight || opts.title;
    const g = this.screen('S', w, h), L = this.screen('L', w, h), K = this.screen('K', w, h), on = (x, y, r) => x > X - r && y > Y - r && x < X + w + r && y < Y + h + r; this.camera = { x: cam.x, y: cam.y, zoom: Z };
    if (!this.ready) return this.waiting(ctx, W, H, Z, t); const force = !this.live || this.iris === Infinity;
    // which lamps are alight, fading or at rest
    const near = []; for (const [i, q] of this.lamps.entries()) if (on(q.l.x, q.l.y, q.l.radius + 46)) { const live = list(sim.lights)[i], to = live && live.on === false ? 0 : 1; if (!q.pic || q.key !== q.want) { if (!q.pic && this.live) q.on = 0; this.relight(q, !this.live); if (!q.pic) continue; } q.on = abs(to - q.on) < 0.01 ? to : q.on + (to - q.on) * 0.25; if (q.fade < 1) q.fade = min(1, q.fade + this.dt * 6); q.still = q.fade >= 1 && q.on === to; near.push(q); }
    // the ground, and what lies flat on it; the sky and the streets only where the building does not hide them
    L.globalCompositeOperation = 'source-over'; L.globalAlpha = 1; const bare = this.base.bare(X, Y, w, h, force); if (bare) { g.save(); g.beginPath(); g.rect(...bare); g.clip(); this.weather.back(g, X, Y, w, h, t, still); g.restore(); L.fillStyle = '#ffffff'; L.fillRect(...bare); } K.clearRect(0, 0, w, h);
    this.base.each(X, Y, w, h, (q) => { if (!q.ground) return; g.drawImage(q.ground, q.x - X, q.y - Y); L.drawImage(this.gather(q), q.x - X, q.y - Y); if (q.lit) K.drawImage(q.lit, q.x - X, q.y - Y); if (q.beat) { q.beat.forEach((c, i) => { if (!c) return; const v = 0.5 + 0.5 * sin(t * 5.6 - i * 1.5708); K.globalAlpha = still ? 0.6 : 0.2 + 0.8 * v * v; K.drawImage(c, q.x - X, q.y - Y); }); K.globalAlpha = 1; } }, force);
    for (const q of this.flat) if (on(q.x, q.y, 120)) { const dx = round(q.x) - q.sprite.ox - X, dy = round(q.y) - q.sprite.oy - Y; g.drawImage(q.sprite.c, dx, dy); K.globalCompositeOperation = 'destination-out'; K.drawImage(q.sprite.m, dx, dy); if (q.kind === 'vent') this.vents?.lid(q, 0, (s, x, y) => { g.drawImage(s.c, x - X, y - Y); K.drawImage(s.m, x - X, y - Y); }); K.globalCompositeOperation = 'source-over'; if (q.sprite.lit) K.drawImage(q.sprite.lit, dx, dy); }
    for (const q of level(sim, this.level, 'exits')) this.exit(g, L, q, X, Y, on);
    opts.way?.floor(g, K, opts.way, p, X, Y, t, still); this.arms.floor(g, K, sim, X, Y, on, t, still); const items = this.stage(sim, on, t), rims = this.rims(sim, p, opts); if (!opts.senses && opts.blows !== false) this.blows.floor(g, K, items, this.walk, this.base, p, X, Y, t, still); g.fillStyle = '#0c0a24';
    for (const it of items) if (it.actor) { if (it.flat !== null) { this.pool(g, it, X, Y); continue; } const r = it.r, bx = round(it.x) - X, by = round(it.y) - Y; g.globalAlpha = (it.air ? 0.2 : 0.34) * it.show; for (let i = -3; i <= 3; i++) { const q = round(r * Math.sqrt(1 - (i * i) / 14)); g.fillRect(bx - q + 2, by + i, q * 2, 1); } g.globalAlpha = 1; } else if (it.glint) { g.globalAlpha = 0.3; g.fillRect(round(it.x) - 4 - X, round(it.base.y) - 1 - Y, 9, 3); g.globalAlpha = 1; }
    for (const e of this.ghosts) { const c = this.lights.once(e.m, () => this.tinted(e.m, SCARF.hidden[2])); g.globalAlpha = [0.55, 0.38, 0.2][min(2, floor((t - e.t) / 0.114))]; g.drawImage(c, e.x - X, e.y - Y); g.globalAlpha = 1; }
    for (const it of items) {
      const s = it.s, dx = round(it.x) - s.ox - X + (it.q && !still ? this.fx.rattle(it.q) : 0), dy = round(it.at ?? it.y) - s.oy - Y; it.dx = dx; it.dy = dy; if (it.hole) for (const G of [g, K]) { G.save(); G.beginPath(); for (let i = 0; i < s.c.width; i++) G.rect(dx + i, 0, 1, max(0, round(south(it.hole, dx + X + i)) - 2 - Y)); G.clip(); }
      K.globalCompositeOperation = 'destination-out'; K.drawImage(s.m, dx, dy); K.globalCompositeOperation = 'source-over';
      if (it.actor) { g.globalAlpha = K.globalAlpha = it.show; if (it.scarf && !this.scarf.front) this.scarf.draw(g, X, Y, it.scarf); g.drawImage(s.c, dx, dy); if (it.scarf && this.scarf.front) this.scarf.draw(g, X, Y, it.scarf); K.globalAlpha = it.show * (it.scarf ? 0.5 : 0.34); K.drawImage(s.m, dx, dy); g.globalAlpha = K.globalAlpha = 1; }
      else { g.drawImage(s.c, dx, dy); if (s.lit) K.drawImage(s.lit, dx, dy); const rim = it.q && rims.get(it.q.id); if (rim) { const c = this.edge(s.m, rim.v); g.globalAlpha = K.globalAlpha = rim.a; g.drawImage(c, dx, dy); K.drawImage(c, dx, dy); g.globalAlpha = K.globalAlpha = 1; } } if (it.hole) { g.restore(); K.restore(); }
    }
    this.tossed(g, K, sim, X, Y, on, t); this.arms.stick(g, items); this.fx.under(g, X, Y, w, h); this.arms.smoke(g, K, sim, X, Y, on, t, still);
    // light: what the building keeps, then the alarm, lamps, beams, and things that glow
    if (this.alert > 0.01) { L.globalAlpha = this.alert * (0.08 + (still ? 0.06 : 0.16 * exp(-this.rung * 1.4) + 0.03 * sin(t * 4.2))); L.fillStyle = '#8c1840'; L.fillRect(0, 0, w, h); L.globalAlpha = 1; }
    L.globalCompositeOperation = 'screen'; for (const q of near) if (!q.still) { if (q.fade < 1) { L.globalAlpha = q.on * (1 - q.fade); L.drawImage(q.was.c, q.was.x - X, q.was.y - Y); } L.globalAlpha = q.on * q.fade; L.drawImage(q.pic.c, q.pic.x - X, q.pic.y - Y); } L.globalAlpha = 1;
    if (this.alert > 0.05) { near.sort((a, b) => hypot(a.l.x - cam.x, a.l.y - cam.y) - hypot(b.l.x - cam.x, b.l.y - cam.y)); near.slice(0, 4).forEach((q, i) => this.beam(L, { x: q.l.x, y: q.l.y, facing: (still ? 0.8 : t * 3.4) + i, half: 0.4, R: 170, color: '#ff3048', plain: 1, twin: 1 }, X, Y, this.alert)); }
    const beams = items.filter((it) => it.beam && it.show > 0.02); for (const it of beams) this.beam(L, it.beam, X, Y, it.show);
    for (const it of items) { if (it.glint) { const c = this.lights.disc(34, it.base.called ? '#ff3a50' : it.base.kind === 'vault' ? '#3cf0a4' : '#ffd070', 4); L.globalAlpha = 0.8; L.drawImage(c, round(it.x) - 34 - X, round(it.base.y) - 34 - Y); L.globalAlpha = 1; } if (it.q && it.s.lit) { const warm = WARM.has(it.q.kind), c = this.lights.disc(38, warm ? T.lamp : T.accent, 4); L.globalAlpha = warm ? 0.6 : 0.4; L.drawImage(c, round(it.x) - 38 - X, round(it.y) - 40 - Y); L.globalAlpha = 1; } if (it.scarf) { const c = this.lights.disc(46, '#7a98d8', 4); L.globalAlpha = 0.42; L.drawImage(c, round(it.x) - 46 - X, round(it.y) - 58 - Y); L.globalAlpha = 1; } }
    this.fx.light(L, X, Y); this.fx.glory(L, X, Y, still); L.globalCompositeOperation = 'source-over'; L.drawImage(this.K, 0, 0);
    g.globalCompositeOperation = 'multiply'; g.drawImage(this.L, 0, 0); g.globalCompositeOperation = 'lighter';
    for (const q of near) if (q.on > 0.05 && on(q.l.x, q.l.y, 80)) { const c = this.lights.disc(64, q.l.color, 6, 2.2); g.globalAlpha = 0.1 * q.on; g.drawImage(c, round(q.l.x) - 64 - X, round(q.l.y) - 64 - Y); }
    this.fx.glory(g, X, Y, still, 0.45); for (const it of beams) if (!it.beam.plain) this.beam(g, it.beam, X, Y, it.show * 0.3, HAZE); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    for (const it of items) if (it.actor && this.fx.flash.has(it.id)) { g.globalAlpha = 0.85; g.drawImage(it.s.m, it.dx, it.dy); g.globalAlpha = 1; }
    this.behind(g, items, X, Y); if (list(sim.clouds).length) this.arms.within(g, sim, items, (it) => { const v = it.id === 'player' ? 0xffa8d810 : it.actor.mood === 'hunting' ? 0xff6858ff : 0xffe0a890; return this.lights.once(`${v}`, () => new Map()).get(it.s.m) || this.keep(v, it.s.m); }); this.shade(g, sim, p, X, Y, w, h, all ? (opts.sight ? 0.4 : 0) : 1); this.weather.fall(g, this.base, X, Y, w, h, t, still); if (this.duct?.k) this.vents.inside(g, items, X, Y); this.peers(g, sim, X, Y, all); this.fx.over(g, X, Y, w, h, still); if (!opts.senses && opts.blows !== false) this.blows.over(g, items, p, X, Y, t, still);
    if (opts.senses?.Lens) this.senses ||= new opts.senses.Lens(this.make); this.senses?.update(opts.senses, this.dt || 0, still); this.senses?.draw(g, this.marks, sim, items, X, Y, w, h, still); // it comes with the agent it belongs to
    if (!opts.senses) this.marks.draw(g, this, sim, opts, items.filter((it) => it.actor), X, Y, w, h, Z); if (!opts.senses) this.fx.say(g, X, Y, (q, v, x, y) => this.marks.stamp(q, v, x, y), still, (q, mem) => this.marks.place(q, mem, 20, 4)); if (this.iris < Infinity) this.opening(g, opts.title ? cam.x : p.x, opts.title ? cam.y : p.y - 16, X, Y, w, h, still);
    ctx.imageSmoothingEnabled = false; ctx.drawImage(this.S, -round((cx - X) * Z), -round((cy - Y) * Z), w * Z, h * Z); this.view = { X: cx, Y: cy, Z };
  }
  // While a building is worked out: the runner on the way to it, in the dark.
  waiting(ctx, W, H, Z, t) {
    ctx.fillStyle = NIGHT; ctx.fillRect(0, 0, W, H); const f = this.actors.frame(this.actors.design('runner', 'player'), 'run', 0, floor(t * 14) % 8), k = Z + 1; ctx.imageSmoothingEnabled = false; if (t > 0.25) ctx.drawImage(f.c, round(W / 2 - f.ox * k), round(H / 2 - f.oy * k + 20 * k), f.c.width * k, f.c.height * k);
  }
  // Then the dark opens in a ring, no further than what is painted.
  opening(g, x, y, X, Y, w, h, still) {
    const most = this.live ? this.base.ready(x, y, X, Y, w, h) : Infinity, all = hypot(max(x - X, X + w - x), max(y - Y, Y + h - y)) + 40, step = still ? all : (this.dt || 0.016) * (110 + this.iris * 4.2); this.iris = min(most, this.iris + step); if (this.iris > all) { this.iris = Infinity; return; }
    g.fillStyle = NIGHT; const cx = round(x) - X, cy = round(y) - Y; for (const [d, a] of [[0, 0.45], [9, 0.62], [22, 1]]) { const R = this.iris + d; g.globalAlpha = a; for (let v = 0; v < h; v += 2) { const u = R * R - (v - cy) ** 2; if (u <= 0) { g.fillRect(0, v, w, 2); continue; } const q = round(Math.sqrt(u) / 2) * 2; if (cx - q > 0) g.fillRect(0, v, cx - q, 2); if (cx + q < w) g.fillRect(cx + q, v, w - cx - q, 2); } } g.globalAlpha = 1;
  }
  // Everything that stands, from the back of the room to the front.
  stage(sim, on, t) {
    const T = this.T, p = sim.player, items = []; for (const q of this.props) if (on(q.x, q.y, 120)) items.push({ y: q.y + (q.kind === 'chair' ? 1 : 0), q, s: q.sprite, x: q.x, at: q.y });
    for (const q of this.doors) this.door(items, q, sim, on);
    for (const [i, q] of this.panes.entries()) if (on(q.x, q.y, 90)) { const broken = sim.pane ? !sim.pane[i] : false; items.push({ y: q.y, x: q.x, at: q.y, s: this.model(`pane${round(q.wide)}|${q.angle.toFixed(3)}|${broken}`, () => paneModel(q.wide, T, broken), q.angle) }); }
    for (const q of list(sim.cameras)) if (on(q.x, q.y, 260)) { const off = q.off > (sim.tick || 0), look = q.look ?? q.facing, f = dirOf(look), state = off ? 'off' : q.lock ? 'red' : q.awareness > 0.02 ? 'amber' : 'green', shown = this.opts.sight || this.sight.sees(p.x, p.y, q.x + cos(look) * 14, q.y + sin(look) * 14) ? 1 : 0.35; items.push({ y: q.y - 6, x: q.x, at: q.y, s: this.model(`cam${f}${state}`, () => cameraModel(T, state), (f * PI) / 8), show: shown, beam: off ? null : { x: q.x, y: q.y, facing: look, half: q.cone || 0.36, R: q.range || 200, color: q.lock ? '#ff3a50' : q.awareness > 0.02 ? '#ffab3c' : '#46c8b4', power: 0.5, plain: 1 } }); }
    level(sim, this.level, 'objectives').forEach((q, i) => { if (q.taken || !on(q.x, q.y, 40)) return; const f = floor(t * 9 + i * 3) % 16, k = q.kind === 'loot' ? `loot${i % 3}` : q.kind, up = round(sin(t * 2.4 + i) * 1.6), nerve = q.shake > 0.35 && !this.opts.reducedMotion ? round(sin(t * 57) * q.shake * 1.4) : 0; items.push({ y: q.y + 2, x: q.x + nerve, at: q.y - 2 - up, s: this.model(`${k}|${f}`, () => (THINGS[k] || THINGS.key)(T), (f * PI) / 8), glint: 1, base: q }); });
    for (const q of this.flat) if (q.kind === 'vent') this.vents?.lid(q, 1, (s, x, y) => items.push({ y: q.y + 3, x: x + s.ox, at: y + s.oy, s, thin: 1 })); items.sort((a, b) => a.y - b.y);
    for (const a of [...list(sim.actors), p]) { const it = this.actor(a, a === p, sim); if (!it || !on(it.x, it.y, 60)) continue; const own = it.seat; let i = items.length; for (let k = 0; k < items.length; k++) { const o = items[k]; if (own && o.q === own.q) continue; if (o.q ? abs(o.q.x - it.x) < o.q.ex + 12 && south(o.q, it.x) > it.y : o.y > it.y) { i = k; break; } } if (own) { const j = items.findIndex((o) => o.q === own.q); if (j >= 0 && own.over) i = max(i, j + 1); else if (j >= 0 && j < i) { items.splice(i, 0, items[j]); items.splice(j, 1); i--; } } items.splice(i, 0, it); }
    return items;
  }
  tinted(m, v) { const c = this.make(m.width, m.height), g = c.getContext('2d'); g.drawImage(m, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = `rgb(${v & 255},${(v >> 8) & 255},${(v >> 16) & 255})`; g.fillRect(0, 0, m.width, m.height); return c; }
  // The edge of a figure, with a faint body, for when something stands in front of it.
  outline(m, v) { const c = this.tinted(m, v), e = this.make(m.width, m.height), q = e.getContext('2d'); q.drawImage(m, 1, 0); q.globalCompositeOperation = 'destination-in'; for (const [x, y] of [[-1, 0], [0, 1], [0, -1]]) q.drawImage(m, x, y); const g = c.getContext('2d'); g.globalCompositeOperation = 'destination-out'; g.globalAlpha = 0.7; g.drawImage(e, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; return c; }
  behind(g, items, X, Y) {
    for (const [i, it] of items.entries()) {
      if (!it.actor || it.show < 0.5 || it.hole) continue; const m = it.s.m, W = m.width, H = m.height, over = []; for (let k = i + 1; k < items.length; k++) { const o = items[k], s = o.s; if (!o.actor && !o.thin && (!it.seat || o.q !== it.seat.q) && o.dx < it.dx + W && it.dx < o.dx + s.w && o.dy < it.dy + H && it.dy < o.dy + s.h) over.push(o); }
      if (!over.length) continue; const C = this.screen('C', 96, 96); C.globalCompositeOperation = 'source-over'; C.clearRect(0, 0, 96, 96); for (const o of over) C.drawImage(o.s.m, o.dx - it.dx, o.dy - it.dy); C.globalCompositeOperation = 'source-in';
      const v = it.id === 'player' ? it.scarf[2] : it.actor.mood === 'hunting' ? 0xff6858ff : 0xffe0a890; C.drawImage(this.lights.once(`${v}`, () => new Map()).get(m) || this.keep(v, m), 0, 0); g.globalAlpha = it.show * 0.8; g.drawImage(this.C, it.dx, it.dy); g.globalAlpha = 1;
    }
  }
  keep(v, m) { const c = this.outline(m, v); this.lights.once(`${v}`, () => new Map()).set(m, c); return c; }
  // A beam lands on what it can reach: a wide faint edge, then brighter toward its middle.
  beam(L, b, X, Y, show, cones = b.plain ? PLAIN : CONES) {
    const R = round(b.R), ox = round(b.x) - R, oy = round(b.y) - R; L.save(); L.translate(ox - X, oy - Y); L.fillStyle = this.torch(R, b.color);
    for (const [k, a] of cones) { L.globalAlpha = min(1, a * show * (b.power || 1)); L.beginPath(); for (const f of b.twin ? [0, PI] : [0]) this.sight.trace(L, b.x, b.y, b.R, b.facing + f, b.half * k, ox, oy); L.fill(); } L.restore();
  }
  // The dark: whatever the runner cannot see from here sinks into the building's shadow colour. Worked out at half the size, since its edge is soft.
  shade(g, sim, p, X, Y, w, h, much) {
    if (!much || this.opts.focus) return; const dw = (w >> 1) + 2, dh = (h >> 1) + 2, D = this.screen('D', dw, dh), T = this.T, ox = X - (X & 1), oy = Y - (Y & 1), half = { moveTo: (x, y) => D.moveTo(x / 2, y / 2), lineTo: (x, y) => D.lineTo(x / 2, y / 2), closePath: () => D.closePath() }; D.globalCompositeOperation = 'source-over'; D.clearRect(0, 0, dw, dh); const tin = this.duct, k = tin?.k || 0; D.globalAlpha = (0.56 + 0.24 * k) * much; D.fillStyle = T.fog; D.fillRect(0, 0, dw, dh); if (this.alert > 0.02) { D.globalAlpha = this.alert * 0.16; D.fillStyle = '#a01838'; D.fillRect(0, 0, dw, dh); }
    D.globalCompositeOperation = 'destination-out'; for (const [e, R, v] of [[tin ? tin.near : p, 480, 1 - k], [tin?.out, 60 + 130 * tin?.u, k * (0.2 + 0.5 * tin?.u)]]) if (v > 0) for (const [i, [a, b]] of [[0, 0], [4, 2], [-4, 2], [0, -4]].entries()) { D.globalAlpha = [0.55, 0.45, 0.5, 1][i] * v; D.beginPath(); this.sight.trace(half, e.x + a, e.y + b, R, undefined, 0, ox, oy); D.fill(); } D.globalAlpha = 1; g.imageSmoothingEnabled = true; g.drawImage(this.D, ox - X, oy - Y, dw * 2, dh * 2); g.imageSmoothingEnabled = false;
  }
  // Those the runner only knows about: heard through a wall, or read off a console.
  peers(g, sim, X, Y, all) {
    if (all) return; for (const a of list(sim.actors)) { const w = this.walk.get(a.id); if (!w || a.gone || w.show > 0.6 || !w.ghost) continue; const D = this.actors.design(a.kind, a.id), s = this.actors.frame(D, a.pose, dirOf(w.lies ? w.lies.at : a.facing), this.actors.tick(a.pose, this.time - w.since, w.d), bearingOf(a.mood), null), c = this.lights.once(s.m, () => this.tinted(s.m, 0xffb8f04f)); g.globalAlpha = 0.5; g.drawImage(c, round(a.x) - s.ox - X, round(a.y) - s.oy - Y); g.globalAlpha = 1; }
    g.fillStyle = '#c8d4ff'; for (const q of this.fx.heard) { if (hypot(q.x - sim.player.x, q.y - sim.player.y) > 330 || this.sight.sees(sim.player.x, sim.player.y, q.x, q.y)) continue; const r = 3 + q.t * 22; g.globalAlpha = q.t < 0.25 ? 0.5 : 0.24; for (let i = 0; i < 20; i++) if (i % 2) g.fillRect(round(q.x + cos(i * 0.314) * r) - X, round(q.y + sin(i * 0.314) * r) - Y, 1, 1); } g.globalAlpha = 1;
  }
  // Coins and phones, in the air or on the floor.
  tossed(g, K, sim, X, Y, on, t) {
    for (const a of list(sim.actors)) { const kind = a.down && kit(a); if (kind && on(a.x, a.y, 40)) this.arms.thing(g, K, { id: a.id, kind, state: 'down', x: a.x + (a.id % 2 ? 10 : -10), y: a.y + 7 }, X, Y, t); } // what a sleeper has on them lies by their hand, until it is taken
    for (const q of [...list(sim.things), ...list(sim.darts), ...list(sim.shots)]) { if (q.state === 'spent' && q.kind !== 'coin' || !on(q.x, q.y, 20)) continue; if (SHOTS.test(q.kind)) { this.dart(g, K, q, X, Y); continue; } if (this.arms.thing(g, K, q, X, Y, t)) continue; const x = round(q.x) - X, y = round(q.y - (q.z || 0)) - Y, ringing = q.state === 'ring', j = ringing && floor(t * 30) % 2 ? 1 : 0; g.fillStyle = '#0c0a24'; g.globalAlpha = 0.3; g.fillRect(x - 2, round(q.y) - Y, 5, 2); g.globalAlpha = 1; g.fillStyle = '#1c1024'; if (q.kind === 'coin') { const f = q.state === 'air' ? floor(t * 18) % 4 : 0, k = [2, 1, 0, 1][f]; g.fillRect(x - k - 1, y - 5, k * 2 + 3, 5); g.fillStyle = '#ffc84c'; g.fillRect(x - k, y - 4, k * 2 + 1, 3); g.fillStyle = '#fff4c8'; g.fillRect(x - k, y - 4, 1, 1); K.fillStyle = '#ffffff'; K.globalAlpha = 0.7; K.fillRect(x - k, y - 4, k * 2 + 1, 3); K.globalAlpha = 1; } else { g.fillRect(x - 3 + j, y - 9, 6, 9); g.fillStyle = ringing ? '#9cf0ff' : '#3c74a4'; g.fillRect(x - 2 + j, y - 8, 4, 6); if (ringing) { K.fillStyle = '#ffffff'; K.fillRect(x - 2 + j, y - 8, 4, 6); } } }
  }
  // A stun dart: a bright bolt with a long blue tail, a glow round it and its shadow on the floor.
  dart(g, K, q, X, Y) {
    const v = hypot(q.vx, q.vy) || 1, a = q.vx / v, b = q.vy / v, z = (q.z ?? 16) + 6 * max(0, 1 - (q.t ?? 9) / 8), n = min(44, 6 + (q.t ?? 9) * v / 60), px = (G, i, o, w) => G.fillRect(round(q.x - a * i - b * o) - X - (w >> 1), round(q.y - b * i + a * o - z) - Y - (w >> 1), w, w);
    g.fillStyle = '#0c0a24'; g.globalAlpha = 0.4; for (let i = 0; i < 12; i++) g.fillRect(round(q.x - a * i) - 1 - X, round(q.y - b * i) - Y, 3, 2);
    for (const G of [g, K]) { G.globalAlpha = 0.5; G.fillStyle = '#4aa8ff'; for (let i = -2; i < 10; i += 2) px(G, i, 0, 7); for (let i = n; i > 0; i--) { const u = i / n; G.globalAlpha = u > 0.7 ? 0.45 : u > 0.4 ? 0.75 : 1; G.fillStyle = u < 0.3 ? '#a8ecff' : '#4aa8ff'; px(G, i, 0, u < 0.35 ? 3 : u < 0.7 ? 2 : 1); if (i % 7 < 2 && u > 0.2) px(G, i, sin(i * 0.9 + this.time * 40) * 3, 1); } G.globalAlpha = 1; G.fillStyle = '#ffffff'; for (let i = -4; i < 7; i++) px(G, i, 0, i < -1 ? 1 : 2); }
  }
  door(items, q, sim, on) {
    const { d, wide } = q, x = (d.a[0] + d.b[0]) / 2, y = (d.a[1] + d.b[1]) / 2; if (!on(x, y, 80)) return; const live = list(sim.doors)[d.id] || d, step = round(q.open * 10), locked = (live.locked ?? !!d.lock) && q.open < 0.1, lamp = locked ? (d.lock === 'key' ? 'amber' : 'red') : 'green', T = this.T;
    const s = this.model(`door${d.id}|${step}|${lamp}`, () => doorModel(d, wide, step / 10, T, lamp), q.angle); items.push({ y: max(d.a[1], d.b[1]) - (abs(cos(q.angle)) > 0.7 ? 0 : wide * 0.6), x, at: y, s });
    if (d.kind === 'swing') items.push({ y: y - 0.5, x: d.a[0], at: d.a[1], s: this.model(`leaf${d.id}|${step}`, () => leafModel(wide, T), q.angle + (step / 10) * 1.5) });
  }
  exit(g, L, q, X, Y, on) {
    if (!on(q.x, q.y, 60)) return; const open = q.open !== false, r = 20, k = floor(this.time * 10) % 12, x = round(q.x) - X, y = round(q.y) - Y; g.fillStyle = open ? '#3cf0a4' : '#5a6a94';
    for (let i = 0; i < 44; i++) { const a = (i / 44) * PI * 2; if ((i + (open ? k : 0)) % 4 < 2) g.fillRect(round(x + cos(a) * r), round(y + sin(a) * r * 0.7), 2, 1); }
    if (open) { L.globalCompositeOperation = 'lighter'; L.globalAlpha = 0.7; L.drawImage(this.lights.disc(44, '#3cf0a4', 5), x - 44, y - 44); L.globalAlpha = 1; L.globalCompositeOperation = 'source-over'; }
  }
  // Two eyes looking out of wherever the runner has hidden.
  peek(sim, p) { const red = p.grabBy >= 0 || list(sim.actors).some((a) => a.hideId === p.hide && !a.down && !a.gone); // red eyes: somebody knows
    const h = list(sim.hides)[p.hide], q = h && (this.byProp.get(h.prop) || h); if (!q) return null; const it = this.byProp.get(h.prop), y = it ? south(it, it.x) : q.y + 8, shut = this.time % 3.4 < 0.12, z = it ? round(it.tallness * 0.62) : 14; return { x: q.x, y: y + 0.6, at: y - z, s: this.model(`eyes${shut}${red}`, () => ({ render: () => { const px = new Uint32Array(77), gl = new Uint32Array(77); for (let y = 0; y < 7; y++) for (let x = 0; x < 11; x++) if ((y > 0 && y < 6) || (x > 0 && x < 10)) px[y * 11 + x] = 0xff2a0e12; for (const x of [2, 3, 7, 8]) for (let y = shut ? 4 : 2; y < 5; y++) px[y * 11 + x] = gl[y * 11 + x] = red ? 0xff5c4aff : 0xffd0fa93; return { w: 11, h: 7, ox: -5, oy: -3, px, glow: gl.map((v) => (v ? 0xffffffff : 0)) }; } })) }; }
  // Hiding places near a runner in need wear a green edge; one where they were found stays red until it may be used again.
  // With somebody in tow, everything that would take them lights up.
  rims(sim, p, opts) {
    const out = new Map(); if (opts.title || opts.senses) return out; const now = sim.tick || 0, free = !p.hidden && !p.duct && p.pose !== 'caught', ask = p.prompt, need = free && list(sim.actors).some((a) => !a.gone && !a.down && hypot(a.x - p.x, a.y - p.y) < 320);
    const load = p.carrying !== null && p.carrying !== undefined, lit = (prop, o, kind, reach, v) => { const d = hypot(o.x - p.x, o.y - p.y), mine = ask?.id === o.id && ask.kind === kind; if (mine || d < reach) out.set(prop, { v, a: mine ? 1 : min(0.9, (reach - d) / 90) * (0.7 + 0.3 * sin(this.time * 6)) }); };
    if (load) { for (const s of list(sim.seats)) if (sim.spotBy[s.id] < 0) lit(s.prop, s, 'seat', 150, 0xffc79ad8); for (const h of list(sim.hides)) if (!(h.actor >= 0) && !(h.blown > now)) lit(h.prop, h, 'stash', 340, 0xffe89eff); for (const c of list(sim.chutes)) lit(c.prop, c, 'chute', 340, 0xffe89eff); }
    for (const h of list(sim.hides)) if (h.blown > now) out.set(h.prop, { v: 0xff5a48ff, a: min(1, 0.45 + (h.blown - now) / (h.blownFor || 1)) }); else if (free && !load && !(h.actor >= 0)) { const d = hypot(h.x - p.x, h.y - p.y), mine = ask?.id === h.id && (ask.kind === 'hide' || ask.kind === 'stash'); if (mine || (need && d < 110)) out.set(h.prop, { v: 0xffb8f04f, a: mine ? 1 : min(0.6, (110 - d) / 60) }); }
    return out;
  }
  edge(m, v) {
    const kept = this.lights.once(`e${v}`, () => new Map()); let c = kept.get(m); if (c) return c; c = this.tinted(m, v); const e = this.make(m.width, m.height), q = e.getContext('2d'), k = c.getContext('2d'); q.drawImage(m, 2, 0); q.globalCompositeOperation = 'destination-in'; for (const [x, y] of [[-2, 0], [0, 2], [0, -2]]) q.drawImage(m, x, y);
    k.globalCompositeOperation = 'destination-out'; k.globalAlpha = 0.88; k.drawImage(e, 0, 0); kept.set(m, c); return c;
  }
  // The shadow under somebody lying down is as long as they are.
  pool(g, it, X, Y) { const c = cos(it.flat), s = sin(it.flat) * 0.6, n = it.actor.kind === 'hound' ? 9 : 14; g.globalAlpha = 0.34 * it.show; for (let y = -12; y <= 14; y++) { let a = 99, b = -99; for (let i = -n; i <= n; i += 2) { const dy = y - 1 - i * s; if (abs(dy) < 4) { const q = Math.sqrt(16 - dy * dy) * 1.5; a = min(a, i * c - q); b = max(b, i * c + q); } } if (b > a) g.fillRect(round(it.x + a) + 1 - X, round(it.y) + y - Y, round(b - a), 1); } g.globalAlpha = 1; }
  // Which way somebody lies: over backwards from how they stood; dragged, their shoulders come round to the runner.
  lay(a, w, p, dt) {
    const hound = a.kind === 'hound', to = a.dragged ? atan2(a.y - p.y, a.x - p.x) + (hound ? PI : 0) : null; w.lies ??= { at: a.facing, t: this.time, off: 0 }; w.lies.off += ((to === null ? 0 : 6) - w.lies.off) * min(1, dt * 9); if (to === null) return;
    const turn = atan2(sin(to - w.lies.at), cos(to - w.lies.at)); w.lies.at += turn * min(1, dt * 9);
  }
  // Somebody resting is drawn up on the seat; the game keeps them standing in front of it, since furniture is solid. A chair they work at is theirs too.
  perch(a, w, dt) {
    const e = a.act, q = a.seat ? this.seatAt(a.spot) : e && a.mode !== 'cower' && !a.walking ? this.seatAt(e.spot) : null, set = q && SEATS[q.kind];
    const on = !!set && !a.down === !a.seat && (a.seat || a.pose === 'sit' || a.pose === 'type' || (!set[0] && RESTING.has(a.pose) && a.mode !== 'notice')) && hypot(a.x - q.x, a.y - q.y) < 60;
    if (on && w.seat?.q !== q) { const u = max(9 - q.w / 2, min(q.w / 2 - 9, (a.x - q.x) * q.c + (a.y - q.y) * q.s)) * (q.w > 18), v = set[0]; w.seat = { q, k: 0, up: set[1], x: q.x + u * q.c - v * q.s, y: q.y + u * q.s + v * q.c }; }
    const s = w.seat; if (!s) return; s.on = on; s.k = max(0, min(1, s.k + (on ? dt : -dt) * 4)); if (!s.k && hypot(a.x - s.q.x, a.y - s.q.y) > 9) w.seat = null;
  }
  seatAt(i) {
    if (!this.seats.has(i)) { const s = this.level.spots[i], q = s && this.byProp.get(s.prop); this.seats.set(i, q && SEATS[q.kind] ? q : s && this.props.find((o) => (o.kind === 'chair' || o.kind === 'stool') && hypot(o.x - s.x, o.y - s.y) < 9)); }
    return this.seats.get(i);
  }
  // The pose and the way it faces, for what the contract's poses leave open.
  // The roll goes by the game's own count, so that one straight after another starts again. A swing on the move keeps the feet going under it.
  phase(a, pose, me, w, blow, sim, t) {
    if (me && a.blow) { const n = a.blow === 'stun' ? 25 : a.blow === 'baton' ? 22 : 17, k = max(0, a.blowT - 1 + (sim.alpha ?? 1)); return pose === 'aim' ? min(5, floor(k / 8 * 6)) : pose === 'shoot' ? min(5, floor((k - 8) / 17 * 6)) : min(pose === 'swing' ? 8 : 7, floor(k / n * (pose === 'swing' ? 9 : 8))); }
    if (pose === 'dive') return round(a.hold * 2); if (pose === 'roll') return min(11, floor((1 - (a.dash - (sim.alpha ?? 1) + 1) / (sim.T?.dashTicks || 15)) * 12)); const f = blow && blow.left > 0 ? min(5, floor(blow.k * 6)) : 0;
    return pose === 'stalk' ? f + 6 * (((floor(w.d / 8.5) % 4) + 4) % 4) : blow && blow.left > 0 ? f : this.actors.tick(pose, t - w.since, w.d);
  }
  stance(a, me, w, sim) {
    const p = a.pose || 'idle', look = p === 'walk' || p === 'run' ? a.facing : a.facing + (a.glance || 0), beast = a.kind === 'hound' || a.kind === 'drone';
    if (me) { if (p !== 'stunned') w.flung = 0; else if (w.flung ||= a.stagger > 18) return ['fall', look + PI]; if (p === 'interact' && a.holdKind === 'vent') return ['dive', look]; const b = p === 'carry' && list(sim.actors)[a.carrying]; return b ? ['haul', atan2(b.y - a.y, b.x - a.x)] : [p === 'shoot' && a.blowT <= 8 ? 'aim' : p === 'dash' && a.dash > 0 ? 'roll' : p, look]; }
    if (a.seat) return ['sit', a.facing]; if (w.lies && (a.down || p === 'down')) return [!beast && this.time - w.lies.t < 0.42 ? 'fall' : 'down', w.lies.at]; if (w.lies && p === 'rise') return [p, w.lies.at]; if (p === 'windup' && !beast && a.attack === 'swing' && (a.vx || 0) ** 2 + (a.vy || 0) ** 2 > 900) return ['stalk', look]; if (p === 'sit' && a.mode === (beast ? 'sleep' : 'cower')) return beast ? ['nap', (9 + a.id % 4) * PI / 8] : ['cower', a.facing]; if (w.seat?.on && RESTING.has(p)) return ['sit', a.facing]; if (p === 'type' && !w.seat?.on) return ['work', look]; return [this.blows.pose(a), look];
  }
  // The scarf goes with the neck of whoever wears it, `z` up from the floor; and by its colour it shows how hunted they are.
  wear(it, pose, z, low, v) {
    const a = it.actor, t = this.time, n = it.s.anchors.neck || [0, -26], fresh = this.worn !== pose && (pose === 'crawl' || pose === 'climb'); this.worn = pose; this.scarf.over = pose === 'climb' ? sin(a.facing) < 0 : null; if (this.scarfT !== t) { if (fresh) this.scarf.p = null; this.scarf.update(this.scarfT ? min(0.05, t - this.scarfT) : 0.016, it.x + n[0], it.y + (pose === 'crawl' ? 14 + z + n[1] : 0), pose === 'crawl' ? z : z - n[1], v.vx || 0, v.vy || 0, low); this.scarfT = t; }
    const all = list(this.last.actors); it.scarf = all.some((q) => q.mood === 'hunting' && !q.gone && !q.down) ? SCARF.hunted : (a.heat ?? 0) > 0.12 || a.seen ? SCARF.seen : SCARF.hidden; return it;
  }
  actor(a, me, sim) {
    const id = me ? 'player' : a.id, w = this.walk.get(id) || { d: 0, since: 0, show: 1 }, kind = me ? 'runner' : a.kind, t = this.time; if (a.gone || a.hide >= 0) return me ? this.peek(sim, a) : null; if (me && this.duct) return this.vents.body(a); if (!me && w.show < 0.02) return null;
    const D = this.actors.design(kind, id), blow = me ? null : blowOf(a, t - w.since, sim.tick), [pose, look] = this.stance(a, me, w, sim), f = max(0, this.phase(a, pose, me, w, blow, sim, t)), dir = dirOf(look), s = this.actors.frame(D, pose, dir, f, me || pose === 'cower' ? 'calm' : bearingOf(a.mood), me ? this.actors.own(a.weapon, pose) : this.actors.held(kind, pose, a.mood === 'hunting', a.bare));
    const o = w.lies ? w.lies.off : 0, S = w.seat && hypot(a.x - w.seat.x, a.y - w.seat.y) < 60 ? w.seat : null, k = S ? S.k * S.k * (3 - 2 * S.k) : 0, it = { actor: a, id, x: a.x + (o && cos(look) * o) + (k && (S.x - a.x) * k), y: a.y + (o && sin(look) * o) + (k && (S.y - a.y) * k), s, seat: S && { q: S.q, over: !k || sin(look) > -0.4 || S.q.kind === 'bench' || S.q.kind === 'stool' }, show: me ? 1 : w.show, r: (D.shoulder || 5) + 3.4, air: kind === 'drone' && !a.down, flat: pose === 'down' && kind !== 'drone' ? look : null };
    if (k) it.at = it.y - S.up * k - 5 * sin(k * PI) * (S.up > 0 && k < 1);
    if (me) { this.wear(it, pose, 0, 1.5, a); if (pose === 'roll' && (!this.ghosts.length || t - this.ghosts.at(-1).t > 0.045)) this.ghosts.push({ m: s.m, x: round(a.x) - s.ox, y: round(a.y) - s.oy, t }); }
    else if (!a.down && a.mode !== 'sleep' && !(a.floor > (sim.tick || 0))) { const hot = a.mood === 'hunting', warm = a.awareness > 0.05, eyes = a.facing + (a.glance || 0); if (LENS[kind] || warm) it.beam = { x: a.x + cos(eyes) * 7, y: a.y + sin(eyes) * 7, facing: eyes, half: a.fov || 0.62, R: kind !== 'drone' && list(sim.clouds).some((q) => hypot(q.x - a.x, q.y - a.y) < q.r - 13) ? 36 : reachOf(a), color: hot ? TORCH[2] : warm ? TORCH[1] : kind === 'drone' ? DRONE : TORCH[0], power: LENS[kind] ? 1 : 0.4 }; }
    if (s.anchors.steam && w.show > 0.5 && this.fx.rnd() < 0.05) this.fx.steam(a.x + s.anchors.steam[0], a.y, -s.anchors.steam[1]);
    return it;
  }
}
const level = (sim, base, key) => sim[key] || base[key];
