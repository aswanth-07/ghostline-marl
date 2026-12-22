// Watch mode: an agent plays by the same rules and sees only what the training
// environment lets it see. Any policy that maps that view to a move fits here.
import { DT, NO_INPUT } from '../contract.js';
import { Geometry, Routes } from '../rl/geom.js';
import { MOVES, Perception } from '../rl/observe.js';
import { Mission } from '../rl/mission.js';
import { BOTS } from '../rl/bots.js';
import { drawSenses } from '../rl/overlay.js';
import * as V from '../rl/adapter.js';

const ACTS = ['nothing', 'interact', ...V.TOOLS];
const EVERY = 6; // ticks per decision, as in training
export const AGENTS = [
  { id: 'careful', name: 'Careful', about: 'Waits, sneaks and steps around people.' },
  { id: 'rusher', name: 'Bold', about: 'Runs for it and trusts its luck.' },
];
const GOAL = { key: 'going for a key', vault: 'going for the vault', exit: 'heading for the way out', loot: 'after some loot', marker: 'on the move' };

export class Agent {
  constructor(id = 'careful') { this.id = id; this.doing = ''; }
  reset(sim, level) {
    const base = new Geometry(level); this.routes = new Routes(level, base); this.geo = base.fork();
    this.sim = sim; this.mission = new Mission(sim, this.routes, 'heist'); this.mission.remaining();
    this.eyes = new Perception({ memory: true }); this.eyes.reset(sim, this.geo);
    this.policy = (BOTS[this.id] || BOTS.careful)(level.seed); this.n = 0; this.clock = { left: 1, limit: 1 };
    this.seen = null; this.input = { ...NO_INPUT }; this.choice = [0, 0, 0]; this.pause = 0;
  }
  // The bots call this; it is the same vector training uses.
  observe(out) {
    this.clock.limit = V.timeLimit(this.sim); this.clock.left = V.timeLeft(this.sim);
    this.eyes.write(out, 0, this.mission.goals, this.mission.guide(), this.clock);
    this.seen = out; return out;
  }
  act(sim) {
    if (this.n++ % EVERY === 0) {
      this.eyes.syncDoors(); this.eyes.look(); this.mission.sync(); this.mission.remaining();
      const [move, pace, act] = (this.choice = this.policy(this)), d = MOVES[move], i = this.input;
      i.moveX = d[0]; i.moveY = d[1]; i.sneak = pace === 1; i.dash = pace === 2; i.interact = act === 1; i.tool = act > 1 ? ACTS[act] : null;
      i.aimX = move ? d[0] : Math.cos(sim.player.facing); i.aimY = move ? d[1] : Math.sin(sim.player.facing);
      this.pause = move ? 0 : this.pause + EVERY * DT;
      const hunted = sim.actors.some((a) => a.mood === 'hunting' && Math.hypot(a.x - sim.player.x, a.y - sim.player.y) < 260);
      this.doing = hunted ? 'running for it' : V.holdProgress(sim) > 0 ? 'hands busy' : sim.player.hidden && !move ? 'hiding' : this.pause > 0.5 ? 'waiting for a gap' : pace === 1 ? `sneaking, ${GOAL[this.mission.next?.kind] || ''}` : GOAL[this.mission.next?.kind] || '';
    } else this.input.tool = null;
    return this.input;
  }
  after() { this.eyes.tick(DT); }
  // Draws only what the agent itself knows. ctx is already in world units.
  drawView(ctx, player) { if (this.seen) drawSenses(ctx, this.seen, player.x, player.y); }
}
