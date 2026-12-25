// What a new player is told, and when. It arrives with the second file of the page
// (mind.js): nobody is taught anything before a night has begun. It borrows its
// letters and colours from whoever draws it, and has no copy of them.
// First-time teaching: one line, when it is useful, gone once done. The calm ones step aside while somebody has you, and come back another time.
const LESSONS = [
  { id: 'move', when: () => true, done: (c) => c.dist > 90, say: [{ key: 'move' }, ' to move'] },
  { id: 'way', when: (c) => c.trail, done: (c) => c.h.keys > 0, say: ['Follow the marks on the floor to the next thing to do'] },
  { id: 'red', when: (c) => c.red, done: () => false, say: ['Red marks: somebody is looking there. Wait, or go round.'] },
  { id: 'feet', calm: true, when: (c) => c.feet, done: () => false, say: ['A sign with feet: you hear somebody through the wall'] },
  { id: 'ghost', when: (c) => c.ghost, done: () => false, say: ['They think you are where the red ghost is. Keep away from it.'] },
  { id: 'use', when: (c) => c.h.prompt && ['key', 'loot'].includes(c.h.prompt.kind), done: (c) => c.h.hold > 0.3, say: ['Hold ', { key: 'interact' }, ' to take things'] },
  { id: 'sneak', calm: true, when: (c) => c.near < 230, done: (c) => c.sneaked > 0.8, say: ['Hold ', { key: 'sneak' }, ' to sneak past. Steps carry.'] },
  { id: 'hide', when: (c) => c.hide && c.near < 320, done: (c) => c.h.hidden, say: ['Green outline means you can hide there'] },
  { id: 'sleep', when: (c) => c.h.prompt?.kind === 'takedown', done: (c) => c.patched, say: ['Unseen and right behind them: ', { key: 'interact' }, ' puts them to sleep'] },
  { id: 'drag', when: (c) => c.h.prompt?.kind === 'drag', done: (c) => c.load, say: [{ key: 'interact' }, ' drags them. Guards wake a sleeper they find.'] },
  { id: 'tuck', when: (c) => c.load, done: (c) => c.tucked, say: ['Follow the pink marks and put them out of sight'] },
  { id: 'dark', calm: true, when: (c) => c.h.dark && c.near < 300, done: () => false, say: ['It is dark here. They see you much later.'] },
  { id: 'crowd', calm: true, when: (c) => c.h.crowd, done: () => false, say: ['Walk calmly among the staff and you blend in'] },
  { id: 'throw', calm: true, when: (c) => c.near < 260 && c.h.tools.some((t) => t.count > 0), done: (c) => c.threw, say: [{ key: 'tool' }, ' throws a coin. People go and look.'] },
  { id: 'slam', calm: true, when: (c) => c.hide && c.near < 260 && !c.h.hidden, done: (c) => c.slammed, say: [{ key: 'strike' }, ' slams a locker beside you. Who hears it looks in that one.'] },
  { id: 'take', when: (c) => c.h.prompt?.kind === 'arm' && c.load === false, done: (c) => c.armed, say: ['Hold ', { key: 'interact' }, ' to take the weapon off a sleeper'] },
  { id: 'dash', when: (c) => c.swing, done: (c) => c.dashed, say: [{ key: 'dash' }, ' just before it lands and you slip right through'] },
  { id: 'shove', when: (c) => c.open, done: (c) => c.struck, say: ['They are off balance: ', { key: 'strike' }, ' puts them on the floor'] },
  { id: 'weapon', when: (c) => c.h.hands?.max > 0, done: () => false, say: [{ key: 'strike' }, ' uses it. It is loud, and it does not last.'] },
  { id: 'smoke', when: (c) => c.busy && c.h.tools.some((t) => t.icon === 'smoke' && t.count), done: (c) => c.smoked, say: [{ key: 'nextTool' }, ' for smoke, ', { key: 'tool' }, ' to drop it as you run'] },
  { id: 'map', calm: true, when: (c) => c.dist > 700, done: (c) => c.mapped, say: [{ key: 'map' }, ' for the floor plan'] },
];
const HUNTING = new Set(['pursue', 'strike', 'chase', 'haul']);
export class Coach {
  constructor(store) { this.store = store; this.reset(); }
  reset() { this.now = null; this.t = 0; this.rest = 0.6; this.c = { patched: false, sneaked: 0, threw: false, dashed: false, mapped: false, struck: false, smoked: false }; }
  update(dt, run, h, input) {
    const { sim } = run, p = sim.player, c = this.c;
    c.h = h; c.dist = run.stats.dist; c.trail = this.store.get?.('trail'); c.red = c.trail && run.guide?.red; c.feet = run.guide?.prints.length > 2; c.ghost = run.guide?.ghost; if (input.sneak && (input.moveX || input.moveY)) c.sneaked += dt; if (input.tool) c.threw = true; if (input.dash) c.dashed = true; if (input.strike) c.struck = true; if (input.tool === 'smoke' || input.tool === 'glue') c.smoked = true;
    c.open = sim.actors.some((a) => a.open > sim.tick + 12 && !(a.floor > sim.tick) && !a.down && Math.hypot(a.x - p.x, a.y - p.y) < 90);
    c.near = Infinity; c.swing = sim.actors.some((a) => a.attack && a.attackIn > 0 && Math.hypot(a.x - p.x, a.y - p.y) < a.attackReach); for (const a of sim.actors) if (!a.gone && !a.down) c.near = Math.min(c.near, Math.hypot(a.x - p.x, a.y - p.y)); if (sim.stats.takedowns) c.patched = true; c.load = (p.carrying ?? null) !== null; c.tucked = sim.stats.tucked > 0; c.slammed = sim.stats.slams > 0; c.armed = sim.stats.disarms > 0;
    c.hide = run.sim.hides.some((q) => !(q.blown > run.sim.tick) && Math.hypot(q.x - p.x, q.y - p.y) < 110);
    c.busy = c.swing || h.watched || sim.actors.some((a) => !a.down && !a.gone && HUNTING.has(a.mode));
    if (c.busy && this.now?.calm) { if (this.now.done(c) || this.t > 4) this.store.remember(this.now.id); this.now = null; this.rest = 1.4; }
    const now = c.swing ? 'dash' : c.red ? 'red' : ''; if (now && this.now?.id !== now && !this.store.seen(now)) { this.now = LESSONS.find((l) => l.id === now); this.t = 0; } // these cannot wait
    if (this.now) {
      this.t += dt;
      if (this.now.done(c) || this.t > 9) { this.store.remember(this.now.id); this.now = null; this.rest = 1.4; }
      return;
    }
    if ((this.rest -= dt) > 0) return;
    for (const l of LESSONS) if (!this.store.seen(l.id)) { if (l.done(c)) this.store.remember(l.id); else if (!(c.busy && l.calm) && l.when(c)) { this.now = l; this.t = 0; return; } }
  }
  draw(ui, y, { INK, sentence, sentenceWidth }) {
    if (!this.now) return; const { say } = this.now, rows = [[]], fit = ui.w - 30;
    if (sentenceWidth(ui, say) <= fit) rows[0] = say; else for (const p of say.flatMap((q) => (q.key ? q : q.split(/(?<= )/)))) { if (sentenceWidth(ui, [...rows.at(-1), p]) > fit) rows.push([]); rows.at(-1).push(p); } // a tall screen takes it in two lines
    const w = Math.max(...rows.map((r) => sentenceWidth(ui, r))) + 18, x = Math.round((ui.w - w) / 2), h = rows.length * 13 + 6; y -= h - 19;
    ui.fade(Math.min(1, this.t * 5), () => { ui.box(x, y, w, h, INK.night, { edge: INK.edge, alpha: 0.88 }); rows.forEach((r, i) => sentence(ui, r, x + 9, y + 6 + i * 13)); });
  }
}
