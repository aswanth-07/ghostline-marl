// The whole shell as one state machine that never touches the page, so the same
// code runs in a browser and in a test. dom.js feeds it and shows what it draws.
import { clampDifficulty } from '../contract.js';
import { Agent, AGENTS, Team, mind } from './agent.js';
import { snapDifficulty, suggest } from './dial.js';
import { News, corner, drawHud, drawTouch } from './hud.js';
import { Threat } from './threat.js';
import { Input } from './input.js';
import { makeAudio, makeRenderer, nextSeed, readHud } from './parts.js';
import { Run } from './run.js';
import { SCREENS, mapScreen } from './screens.js';
import { missionCode, missionLink, missionQuery, readMission } from './share.js';
import { Store } from './store.js';
import { INK, NAMES, Ui, sentence, sentenceWidth, uiScale } from './ui.js';

const SPEEDS = [1, 2, 4];
const STILL = { parry: [0.07, 0.26, 24], floor: [0.06, 0.12, 24], block: [0.04, 0, 12], thump: [0.03, 0, 0], zap: [0.03, 0, 30], trip: [0, 0.14, 0] }; // a beat of stillness, then of slowness, and a buzz
const ENDING = 1.35; // seconds between the last tick and the results
const nothing = () => {};

export class App {
  // host: { copy(text), link(), setUrl(query), buzz(ms), reducedMotion }
  constructor({ store = new Store(), host = {}, seed, renderer = makeRenderer(), audio = makeAudio() } = {}) {
    this.host = { copy: nothing, link: () => 'https://ghostline.example/', setUrl: nothing, buzz: nothing, ...host };
    this.store = store; this.ui = new Ui(); this.input = new Input(); this.renderer = renderer; this.audio = audio;
    this.news = new News(); this.threat = new Threat(); this.coach = null;
    seed ??= nextSeed(store.get('recent')); this.mission = { seed, difficulty: snapDifficulty(store.get('difficulty')) };
    this.screen = 'title'; this.screenT = 0; this.under = []; this.run = null; this.attract = null; this.stale = 0; this.veil = 1; this.veilTo = 0;
    this.typed = ''; this.typedBad = false; this.copied = 0; this.speed = 1; this.sight = false; this.agentId = AGENTS[0].id; this.me = this.guards = this.learned = false; this.tool = 0; this.map = false; this.mapT = 0;
    this.goalT = 9; this.goalKey = ''; this.hurt = 0; this.stop = this.slow = 0; this.ending = 0; this.result = null; this.nudge = null; this.beat = null; this.wasWatching = false; this.shownRun = null; this.counted = 0;
    this.follow = -1; this.level = null;
    this.applySettings();
  }
  get watching() { return Boolean(this.run?.driver); }
  // Watching, you can look over anyone's shoulder: the agent, then each person in the building.
  get followed() { const a = this.watching && this.ready && this.follow >= 0 ? this.run.shown.actors.find((q) => q.id === this.follow) : null; return a && !a.gone ? a : null; }
  followNext() { const list = this.run.sim.actors.filter((a) => !a.gone && a.kind !== 'drone').map((a) => a.id); this.follow = list[list.indexOf(this.follow) + 1] ?? -1; this.sight = false; }
  get playing() { return this.screen === 'play'; }
  get menu() { return !this.playing; }

  applySettings() {
    const s = this.store; this.input.sneakToggle = s.get('sneakToggle'); this.ui.still = s.get('reducedMotion');
    this.audio.setEnabled(s.get('sound')); this.audio.setVolumes(s.get('sfx'), s.get('music'));
  }
  // Opens a shared link: "?b=3.4-K7QMZP&watch=1". watch=scout names another agent, guards=1 brings the guards who learned.
  open(query) {
    const q = new URLSearchParams(query), m = readMission(q.get('b') || '');
    if (m) this.mission = { seed: m.seed, difficulty: m.difficulty ?? this.mission.difficulty };
    const w = q.get('watch'); this.guards = this.me = q.get('guards') === '1';
    if (w) { this.me = false; this.learned = this.guards; this.agentId = AGENTS.find((a) => a.id === w)?.id || this.agentId; this.start(true); } else if (this.guards) this.over('lineup'); // a night against the guards who learned waits for you to say go
  }
  go(screen) { if (screen !== this.screen) { this.screenT = 0; this.ui.focus = null; this.ui.hover = null; } this.screen = screen; this.input.clear(); }
  over(screen) { this.under.push(this.screen); this.go(screen); }
  back() { const to = this.under.pop() || (this.run ? 'pause' : 'title'); this.go(to); if (to === 'pause') this.screenT = 1; }

  // ------------------------------------------------------------- the runs
  // A new building is painted over the next frames; the same one again is there at once.
  show(run) { if (run && this.shownRun !== run) { this.shownRun = run; this.level = run.level; this.renderer.setLevel(run.level, run.sim); } }
  get ready() { return this.shownRun !== null && this.renderer.ready !== false && this.run?.driver?.ready !== false && this.run?.team?.ready !== false; } // the building is painted, and the agent has arrived
  makeAgent() { const a = new Agent(this.agentId); const { name, sort } = AGENTS.find((x) => x.id === this.agentId); a.label = name; a.sort = sort || 'Scripted agent'; return a; }
  // The building already on screen, when it is the one asked for: the one behind the title is the one you get.
  same() { const l = this.level, m = this.mission; return l && l.seed === m.seed && l.difficulty === m.difficulty ? l : null; }
  start(watch = false) {
    this.run = new Run(this.mission, { level: this.same(), driver: watch ? this.makeAgent() : null, team: this.learned ? new Team() : null });
    this.attract = null; this.under.length = 0; this.go('play'); this.news.clear(); this.threat.clear(); this.coach?.reset(); this.speed = 1; this.sight = false; this.follow = -1; this.tool = 0; this.map = false; this.ending = 0; this.result = null; this.hurt = 0; this.stop = this.slow = 0; this.goalKey = ''; this.goalT = 9; this.wasWatching = watch;
    this.veil = 0; this.show(this.run); this.met();
    this.audio.start(this.run.level); this.host.setUrl(missionQuery(this.mission, watch && this.agentId, this.learned));
  }
  toTitle() { this.run = null; this.learned = false; this.attract = null; this.audio.stop(); this.under.length = 0; this.go('title'); this.veil = 1; this.veilTo = 0; this.host.setUrl(''); }
  freshBuilding() { this.mission = { ...this.mission, seed: nextSeed(this.store.get('recent')) }; this.met(); }
  // The last few buildings, so the next one can be different.
  met() { const { seed } = this.mission, list = this.store.get('recent').filter((q) => q !== seed); this.store.set('recent', [...list, seed].slice(-6)); }
  setDifficulty(d) {
    const v = snapDifficulty(clampDifficulty(d)); if (v === this.mission.difficulty) return;
    this.mission = { ...this.mission, difficulty: v }; this.store.set('difficulty', v); this.audio.ui('slider');
    if (this.screen === 'title') this.stale = 0.28;
  }
  finish() {
    const r = (this.result = this.run.summary()); this.nudge = null; this.beat = null; this.counted = 0;
    if (!r.helped) { this.beat = this.store.record(missionCode(this.mission), r); this.nudge = suggest(this.mission.difficulty, this.store.get('history')); }
    this.map = false; this.go('results'); this.audio.ui(r.won ? 'win' : 'lose');
  }

  // --------------------------------------------------------- what was pressed
  press(id) {
    const item = this.ui.items.find((i) => i.id === id); if (item?.off) return;
    this.audio.unlock(); const back = ['back', 'title', 'resume'].includes(id); this.audio.ui(back ? 'back' : id === 'play' || id === 'again' ? 'open' : 'select');
    if (id.startsWith('set-')) { const k = id.slice(4); if (k === 'hints') this.store.set('hints', {}); else this.store.set(k, !this.store.get(k)); this.applySettings(); return; }
    switch (id) {
      case 'play': case 'play-this': case 'again': this.start(id === 'again' && this.wasWatching && this.screen === 'pause'); break;
      case 'play-new': this.freshBuilding(); this.start(); break;
      case 'nudge': this.setDifficulty(this.nudge.to); this.start(); break;
      case 'watch': if (this.screen === 'title' && mind()) this.over('lineup'); else this.start(true); break;
      case 'watch-new': this.freshBuilding(); this.start(true); break;
      case 'new': this.freshBuilding(); this.stale = 0.2; break;
      case 'settings': case 'controls': case 'code': this.typed = ''; this.typedBad = false; this.over(id); break;
      case 'code-go': this.enterCode(); break;
      case 'back': this.back(); break;
      case 'resume': this.under.length = 0; this.go('play'); this.audio.pause(false); break;
      case 'title': this.toTitle(); break;
      case 'share': this.host.copy(missionLink(this.host.link(), this.mission, this.wasWatching && this.screen === 'results' && this.agentId, this.learned)); this.copied = 2; break;
      case 'take': this.run.takeOver(); this.speed = 1; this.sight = false; this.follow = -1; this.news.say('Your turn.', INK.mint, 5); break;
      case 'speed': this.speed = SPEEDS[(SPEEDS.indexOf(this.speed) + 1) % SPEEDS.length]; break;
      case 'sight': this.sight = !this.sight; this.follow = -1; break;
      case 'follow': this.followNext(); break;
      case 'agent': this.agentId = AGENTS[(AGENTS.findIndex((a) => a.id === this.agentId) + 1) % AGENTS.length].id; this.start(true); break;
      default: mind()?.pressed(this, id); // the line-up answers its own
    }
  }
  enterCode() {
    const m = this.typed.trim() ? readMission(this.typed) : this.mission; if (!m) { this.typedBad = true; return; }
    this.mission = { seed: m.seed, difficulty: m.difficulty ?? this.mission.difficulty }; this.store.set('difficulty', this.mission.difficulty); this.toTitle();
  }
  slide(id, value) {
    if (id === 'difficulty') this.setDifficulty(value);
    else if (id.startsWith('set-')) { this.store.set(id.slice(4), Math.round(value * 100) / 100); this.applySettings(); this.audio.ui('slider'); }
  }
  type(id, text) { this.typed = text; this.typedBad = false; }
  pause() { if (this.playing && !this.ending) { this.map = false; this.go('pause'); this.audio.pause(true); } }

  // Arrow keys, a gamepad and Enter move through whatever is on screen.
  step(way) {
    const { ui } = this, list = ui.items.filter((i) => i.kind !== 'touch' && !i.off), at = list.find((i) => i.id === ui.focus);
    if (way === 'back' || way === 'pause') { if (this.screen === 'pause') this.press('resume'); else if (this.screen === 'results') this.press('title'); else if (this.screen !== 'title') this.press('back'); return; }
    if (way === 'restart') { if (this.screen === 'results' || this.screen === 'pause') this.press(this.wasWatching && this.screen === 'results' ? 'watch' : 'again'); return; }
    if (way === 'accept') { if (!at) { const main = this.mainId(list); if (main) this.press(main); } else if (at.kind === 'button' || at.kind === 'toggle') this.press(at.id); else if (at.id === 'difficulty') this.press('play'); else if (at.id === 'code-text') this.press('code-go'); return; }
    if (!list.length) return;
    if (!at) { ui.focus = this.mainId(list) || list[0].id; this.audio.ui('move'); return; }
    if (at.kind === 'range' && (way === 'left' || way === 'right')) { this.slide(at.id, Math.min(at.max, Math.max(at.min, at.value + (way === 'left' ? -at.step : at.step)))); return; }
    // The nearest control that way, counting sideways drift double.
    const cx = at.x + at.w / 2, cy = at.y + at.h / 2, flat = way === 'left' || way === 'right', sign = way === 'left' || way === 'up' ? -1 : 1; let best = null, bd = Infinity;
    for (const i of list) { if (i === at) continue; const dx = i.x + i.w / 2 - cx, dy = i.y + i.h / 2 - cy, along = (flat ? dx : dy) * sign, gap = flat ? Math.max(0, Math.abs(dy) - (i.h + at.h) / 2) : Math.max(0, Math.abs(dx) - (i.w + at.w) / 2); if (along < 6) continue; const d = along + gap * 2.5 + Math.abs(flat ? dy : dx) * 0.1; if (d < bd) { bd = d; best = i; } }
    if (best) { ui.focus = best.id; this.audio.ui('move'); }
  }
  mainId(list) { return ['play', 'resume', 'again', 'play-this', 'code-go', 'go', 'back'].find((id) => list.some((i) => i.id === id)); }
  // Keyboard. Returns true when the key was ours.
  key(code, isDown, repeat = false, typing = false) {
    this.ui.device = 'keys';
    if (this.playing) {
      if (this.watching && isDown && !repeat) { const go = { KeyT: 'take', KeyV: 'speed', KeyG: 'sight', KeyF: 'follow', KeyN: 'watch-new' }[code]; if (go) { this.press(go); return true; } }
      return this.input.key(code, isDown, repeat);
    }
    if (!isDown) return false;
    const way = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Enter: 'accept', Escape: 'back' }[code] || (typing ? null : { KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right', Space: 'accept', KeyR: 'restart', KeyP: 'back' }[code]);
    if (!way || (typing && (way === 'left' || way === 'right'))) return false;
    if (repeat && (way === 'accept' || way === 'back' || way === 'restart')) return true;
    this.audio.unlock(); this.step(way); return true;
  }
  // A finger on the glass, in ui pixels. Returns the thumb control under it.
  touchAt(x, y) { const hits = this.ui.items.filter((i) => i.kind === 'touch' && x >= i.x - 4 && x <= i.x + i.w + 4 && y >= i.y - 4 && y <= i.y + i.h + 4); return hits.sort((a, b) => Math.hypot(a.x + a.w / 2 - x, a.y + a.h / 2 - y) - Math.hypot(b.x + b.w / 2 - x, b.y + b.h / 2 - y))[0]?.action || null; }

  // ------------------------------------------------------------- each frame
  commands() {
    for (const c of this.input.takeCommands()) {
      if (c === 'pause') this.ending ? this.input.taps.add(c) : this.pause(); else if (c === 'restart') { this.start(this.watching); return; }
      else if (c === 'map') { this.map = !this.map; this.mapT = 0; if (this.coach) this.coach.c.mapped = true; }
      else if (c === 'nextTool') this.nextTool(1); else if (c.startsWith('slot')) { const i = Number(c.slice(4)) - 1; if (i < this.hud.tools.length) this.tool = i; }
    }
  }
  nextTool(by) { const n = this.hud?.tools.length || 0; for (let i = 0; i < n; i++) { this.tool = (this.tool + by + n) % n; if (this.hud.tools[this.tool].count) return; } }
  aim() {
    const m = this.input.mouse, cam = this.renderer.camera, i = this.input, p = this.run.shown.player;
    if (i.pad.aim.m) return { x: i.pad.aim.x * i.pad.aim.m, y: i.pad.aim.y * i.pad.aim.m };
    if (!m || i.device !== 'keys' || !cam) return null;
    const dx = (m.x - this.W / 2) / cam.zoom + cam.x - p.x, dy = (m.y - this.H / 2) / cam.zoom + cam.y - p.y, l = Math.hypot(dx, dy); if (l < 4) return null;
    const k = Math.min(1, l / 170) / l; return { x: dx * k, y: dy * k };
  }
  react(events) {
    const h = (this.hud = readHud(this.run.sim)); this.news.read(events, h, this.watching ? null : this.run.guide); this.threat.read(events); this.renderer.ingest(events, this.run.sim); this.audio.ingest(this.renderer.gate ? events.map((e) => (e.type === 'escape' ? { ...e, text: 'later' } : e)) : events, this.followed || this.run.sim.player);
    for (const e of events) {
      if (this.ui.still) { if (e.type === 'hit') this.host.buzz(60); } else if (e.type === 'spot') { if (!this.run.sim.player.dash) this.stop = Math.max(this.stop, 0.06); } // never in the middle of a dodge
      else if (e.type === 'near_miss' && e.text === 'slip') { this.stop = Math.max(this.stop, 0.035); this.slow = 0.34; this.host.buzz(18); } // through it by a hair: the world holds its breath
      else if (!this.ui.still && STILL[e.type]) { const q = STILL[e.type]; this.stop = Math.max(this.stop, q[0]); if (q[1]) this.slow = Math.max(this.slow, q[1]); if (q[2]) this.host.buzz(q[2]); }
      if (e.type === 'hit') { this.zapped = e.text === 'dart'; this.hurt = this.zapped ? 0.6 : 1; if (!this.ui.still) { this.stop = Math.max(this.stop, 0.08); this.host.buzz(60); } }
    }
    const key = `${h.keys}${h.prize}`; if (key !== this.goalKey) { if (this.goalKey) this.goalT = 0; this.goalKey = key; }
  }
  play(dt) {
    const { run } = this; this.hud = readHud(run.sim); this.commands(); if (!this.playing || this.run !== run) return 0;
    if (run.over) { // a getaway is shown whole, at the speed it is watched; a fresh press goes straight to the results
      const long = this.renderer.gate?.length, { taps } = this.input, k = !long ? 0.35 : run.driver ? this.speed : 1; this.ending += long ? dt * k : dt; if (this.ending < 0.8) taps.clear();
      if (taps.size || this.ending > (long || ENDING)) this.finish(); return dt * k;
    }
    // A beat of stillness when someone spots you: long enough to feel, too short to annoy.
    if (this.stop > 0) { this.stop -= dt; return 0; }
    if (this.slow > 0) { this.slow -= dt; dt *= this.slow > 0.12 ? 0.32 : 1 - 0.68 * Math.max(0, this.slow) / 0.12; }
    if (this.map && !this.watching) return 0; // reading the plan takes no time
    const input = run.driver ? null : { tool: this.hud.tools[this.tool]?.count ? this.hud.tools[this.tool].name : null };
    const alpha = run.loop.advance(dt, () => { this.react(run.tick(run.driver ? null : this.input.sample({ ...input, aim: this.aim() }))); return !(run.over || this.stop > 0); }, run.driver ? this.speed : 1);
    run.shown = run.view.at(run.over ? 1 : alpha);
    if (run.over) { this.host.buzz(120); this.map = false; }
    if (!run.driver) { const { Coach } = mind() || {}; if (!this.coach && Coach) this.coach = new Coach(this.store); this.coach?.update(dt, run, this.hud, run.last); run.guide?.update(dt); }
    return dt * (run.driver ? this.speed : 1);
  }
  // The title: an agent quietly working the building the slider describes.
  idle(dt) {
    if (this.stale > 0) { this.stale -= dt; if (this.stale < 0.1) this.veilTo = 1; /* the old building stays up while the slider moves */ if (this.stale > 0 || this.veil < 0.95) { if (this.stale <= 0) this.stale = 1e-3; } else { this.stale = 0; this.attract = null; } }
    if (!this.attract) { this.attract = new Run(this.mission, { level: this.same(), driver: new Agent('skilled') }); this.veilTo = 0; this.show(this.attract); }
    const a = this.attract; if (!this.ready) return 0;
    if (a.over) { this.ending += dt; if (this.ending > (this.renderer.gate?.length || 1.6)) { this.ending = 0; const level = a.level; this.attract = new Run(this.mission, { level, driver: new Agent('skilled') }); this.show(this.attract); } return dt; }
    const alpha = a.loop.advance(dt, () => { this.renderer.ingest(a.tick(null), a.sim); return !a.over; }); a.shown = a.view.at(alpha);
    return dt;
  }
  frame(ctx, W, H, { dt = 1 / 60, dpr = 1, pads = null } = {}) {
    const { ui } = this; this.W = W; this.H = H; dt = Math.min(0.1, dt); ui.t += dt; this.screenT += dt; this.mapT += dt;
    this.copied = Math.max(0, this.copied - dt); this.goalT += dt; this.hurt = Math.max(0, this.hurt - dt * 2.4);
    for (const s of this.input.poll(pads, dt, this.menu)) { this.audio.unlock(); this.step(s); }
    if (this.input.pad.on && this.input.device === 'pad') ui.device = 'pad'; if (this.input.device === 'touch') ui.device = 'touch';
    if (this.watching && this.run.driver.lost) { this.run.takeOver(); this.news.say('The agent could not be fetched. Your turn.', INK.gold, 5); }
    if (this.run?.team?.lost) { this.run.team = null; this.learned = false; this.news.say('The learning guards could not be fetched. The usual ones are on.', INK.gold, 6); }
    const world = this.screen === 'play' ? (this.ready ? this.play(dt) : 0) : this.run ? (this.screen === 'results' && this.renderer.gate?.length ? dt : 0) : this.idle(dt), run = this.run || this.attract, scale = uiScale(W / dpr, H / dpr, dpr);
    this.veil += Math.max(-dt * 3.2, Math.min(dt * 7, this.veilTo - this.veil)); if (ui.still && this.veil < 0.6) this.veil = Math.min(this.veil, this.veilTo);
    const tall = H > W * 1.05, onTitle = !this.run, bar = this.watching && this.playing ? 25 * scale : 0;
    const opts = { reducedMotion: ui.still, shake: this.store.get('shake'), sight: false, senses: this.sight && this.watching && this.ready && !this.ending ? this.run.driver.senses : null, keep: { top: this.playing && this.news.now ? 30 * scale : 0, bottom: onTitle || ui.device === 'touch' ? 0 : bar + 14 * scale }, title: onTitle, focus: null, prompt: !this.watching, promptLabel: NAMES[ui.device].interact, insets: onTitle ? (tall ? { top: 70 * scale, bottom: 232 * scale, left: 0, right: 0 } : { top: 0, bottom: 0, left: Math.round(W * 0.36), right: 0 }) : { top: 0, bottom: bar, left: 0, right: 0 } };
    const to = this.run && !this.watching && !run.over ? run.guide?.next : null; opts.way = to && { ...to, ...run.guide.marks, glow: this.store.get('trail') ? Math.min(run.guide.glow, run.sim.player.seen > 0 ? 0.5 : 1) : 0 };
    const who = this.playing && run.sim.outcome !== 'escaped' ? this.followed : null; if (who) { opts.focus = { x: who.x, y: who.y - 14, zoom: 1 }; opts.sight = opts.title = true; opts.prompt = false; opts.senses = null; }
    this.show(run); const up = this.ready; this.renderer.update(up ? world : dt, run.shown, opts); this.renderer.draw(ctx, W, H, run.shown, opts);
    const i = opts.insets, place = (x, y) => { const c = this.renderer.camera, z = c.zoom; return { x: (W + i.left - i.right) / 2 + (x - c.x) * z, y: (H + i.top - i.bottom) / 2 + (y - c.y) * z }; }; place.zoom = this.renderer.camera?.zoom || 1;
    this.threat.update(world); const cues = this.renderer.gate?.cues.splice(0); if (this.run && cues?.length) this.audio.ingest(cues, this.run.sim.player);
    if (this.playing && up) this.audio.update(dt, who ? Object.create(run.sim, { player: { value: { ...run.sim.player, x: who.x, y: who.y } } }) : (this.ending && this.renderer.gate?.sim) || run.sim); // you hear from where you look
    ui.begin(ctx, W, H, scale);
    if (!up && !onTitle) this.loading(ui, run.level);
    else if (this.playing) {
      const h = (this.hud = readHud(run.sim)), o = { tool: this.tool, goalT: this.goalT, hurt: this.hurt, zapped: this.zapped, coaching: Boolean(this.coach?.now), watch: this.watching, px: 1 / scale, next: to };
      this.news.update(dt);
      if (!this.ending) {
        const base = ui.h; if (this.watching) ui.h -= 25; drawHud(ui, h, o); ui.h = base;
        if (ui.device === 'touch' && !this.watching) drawTouch(ui, h, o, this.input); else if (ui.device === 'touch') corner(ui);
        this.threat.draw(ui, run.shown, place); this.news.draw(ui, ui.tall ? 62 : 8, o.goalEnd); if (!this.watching && !h.tip && !(this.threat.t < 0.9)) this.coach?.draw(ui, ui.h - (ui.device !== 'touch' ? 58 : ui.tall ? 160 : 30), { INK, sentence, sentenceWidth });
        if (this.map) mapScreen(ui, this); if (this.watching) mind()?.watching(ui, this, place);
      } else { const k = Math.min(1, this.ending * 4); ui.rect(0, 0, ui.w, 18 * k, INK.night); ui.rect(0, ui.h - 18 * k, ui.w, 18 * k, INK.night); }
    } else {
      if (onTitle && !up) this.veil = 1; if (onTitle && this.veil > 0.01) ui.rect(0, 0, ui.w, ui.h, INK.night, this.veil); // buildings change behind the words
      SCREENS[this.screen](ui, this);
      if (this.screen === 'results' && !ui.still) { const n = Math.floor((this.screenT - 0.35) / 0.22); if (n >= this.counted && this.counted < 4) { this.counted = n + 1; this.audio.ui('count'); } }
    }
    if (ui.focus && !ui.items.some((i) => i.id === ui.focus)) ui.focus = null;
    ui.end();
  }
  // While a building is painted: the runner on the way to it, and what is known about tonight.
  loading(ui, level) { const y = Math.round(ui.h / 2) + 34; if (this.renderer.ready !== false) ui.text('Waking the players...', ui.w / 2, y - 60, { align: 0.5, color: INK.gold }); ui.text(level.name, ui.w / 2, y, { align: 0.5 }); const w = Math.min(230, ui.w - 24); if (level.event) ui.para(level.event.text, Math.round((ui.w - w) / 2), y + 14, w, { align: 0.5, color: INK.soft }); }
  // A shutter of slats rather than a plain fade.
}
