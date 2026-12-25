// What the runner's stealth and tools came to: how often it was made out, and for
// every tool and weapon how often it was used and how often that changed something.
// A coin counts as good for something when it sent a guard to look, a pulse when it
// blinded a camera or dazzled a guard, smoke when it broke off a chase, a blow when it
// put somebody on the floor, a slammed locker when a guard set out for that locker.
// `hauled` is how often it was pulled out of a locker, `broke` how often it pushed past
// at the moment the door gave. Only counted, never paid for.
import { Exact } from '../../level/exact.js';
import * as V from '../adapter.js';

export const USES = Object.freeze(['spotted', 'screamed', 'on_camera', 'watched', 'hunted', 'clean', 'hides', 'coins', 'coins_worked', 'ringers', 'ringers_worked', 'guards_sent', 'pulses', 'pulses_worked', 'smokes', 'smokes_worked', 'glues', 'glues_worked', 'shots_worked', 'quiet_outs', 'pockets', 'armed', 'slams', 'slams_worked', 'disarms', 'hauled', 'broke']);
// Somebody who knows which locker you are in, and stands beside a guard, can say so again on every tick: that is one cry, not hundreds.
const LULL = 300;
const KINDS = [...V.TOOLS, ...V.CAPSULES], LASTS = { coin: 8, ringer: 16, pulse: 6, smoke: 6, glue: 20, slam: 4 }, LURE = { clink: 'coin', coin: 'coin', ring: 'ringer', slam: 'slam' }, TRICKS = Object.keys(LURE);
const fooled = (a) => TRICKS.reduce((n, k) => n + (a.habit?.[k] || 0), 0); // how many noises they fell for, or thought about

export class Uses {
  reset(sim) { this.sim = sim; this.left = KINDS.map((k) => V.toolCount(sim, k)); this.going = []; this.t = Object.fromEntries(USES.map((k) => [k, 0])); this.dark = 9; this.was = { ...sim.stats }; this.arm = V.weaponOf(sim); this.minds = sim.actors.map((a) => a.mode); this.heard = sim.actors.map(fooled); this.door = sim.actors.map((a) => a.hideId); this.then = sim.tick; this.shot = -999; this.made = 0; this.cried = 0; this.criedAt = -999; return this; }
  // After every decision, dt seconds since the last; returns how many made it out just now.
  look(dt, chased) {
    const { sim, t, was } = this, p = sim.player, st = sim.stats, now = sim.tick, seen = p.seen > 0; this.dark = seen ? 0 : this.dark + dt;
    // what was used
    KINDS.forEach((k, i) => { const n = V.toolCount(sim, k); if (n < this.left[i]) { t[`${k}s`]++; this.going.push({ k, until: now + LASTS[k] * 60, chased: chased || seen, good: false }); } this.left[i] = n; });
    if (st.slams > was.slams) { t.slams++; this.going.push({ k: 'slam', until: now + LASTS.slam * 60, chased: chased || seen, good: false }); }
    // what came of it
    for (let i = this.minds.length; i < sim.actors.length; i++) { this.minds.push(''); this.heard.push(0); this.door.push(-1); }
    const good = (k) => { const g = this.going.find((q) => q.k === k && !q.good); if (g) { g.good = true; t[`${k}s_worked`]++; } };
    sim.actors.forEach((a, i) => {
      const n = fooled(a), lure = LURE[a.fkind], off = a.mode === 'notice' || a.mode === 'fetch' ? a.mode !== this.minds[i] || a.since > this.then : n > this.heard[i] && ((a.mode === 'search' && a.since > this.then) || (a.hideId >= 0 && a.hideId !== this.door[i]));
      if (lure && off && this.going.some((q) => q.k === lure)) { t.guards_sent++; good(lure); } this.heard[i] = n; this.door[i] = a.hideId;
      if (a.mode !== this.minds[i]) { if (a.mode === 'strike' && a.step === 3 && Exact.hypot(a.x - p.x, a.y - p.y) < 135) good('pulse'); if (a.down && a.kind === 'drone') good('pulse'); } this.minds[i] = a.mode;
    });
    if (this.going.some((q) => q.k === 'pulse' && !q.good) && sim.cameras.some((c) => c.off > now && Exact.hypot(c.x - p.x, c.y - p.y) < c.range + 60)) good('pulse');
    if (this.dark > 2 && this.dark < 2.5) { const g = this.going.find((q) => q.k === 'smoke' && q.chased && !q.good); if (g) good('smoke'); }
    if (st.trips > was.trips) good('glue'); if (st.shots > was.shots) this.shot = now; if (st.floored > was.floored && now - this.shot < 60) { t.shots_worked++; this.shot = -999; }
    if (st.takedowns > was.takedowns && sim.alarm.phase === 0 && !chased) t.quiet_outs++; const arm = V.weaponOf(sim); if (arm >= 0 && this.arm < 0) t.armed++; this.arm = arm;
    this.going = this.going.filter((q) => q.until > now); const made = st.spotted + st.cameraLocks; let fresh = made - this.made; this.made = made;
    if (st.screams > this.cried) { if (now - this.criedAt > LULL) { t.screamed++; fresh++; } this.cried = st.screams; this.criedAt = now; } Object.assign(was, st); this.then = now; return fresh;
  }
  into(t) { const st = this.sim.stats; Object.assign(t, this.t, { spotted: st.spotted, on_camera: st.cameraLocks, watched: st.seenTicks / 60, hunted: st.huntTicks / 60, clean: st.spotted + st.screams + st.cameraLocks ? 0 : 1, hides: st.hides, pockets: st.lifts, disarms: st.disarms, hauled: st.hauls, broke: st.breaks }); }
}
