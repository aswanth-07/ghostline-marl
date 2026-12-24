// Watch mode: an agent plays a game that the page made and steps. It is the
// training environment's own code, so an agent sees and does here exactly what
// it saw and did in training.
//
//   const pilot = new Pilot('expert');             // or new Pilot(new Policy(file))
//   pilot.reset(sim, level);
//   each tick:  sim.step(pilot.act(sim)); pilot.after();
//
// act() returns the sim's own input. Its aim is a spot on the floor, not a
// direction, so it goes to the sim as it is.
//
// A saved file works too: new Pilot(await (await fetch('agent.json')).json()) for a
// trained agent, or a replay, which needs the night it was recorded in:
//
//   const n = nightOf(file), level = generateLevel(n.levelSeed, n.levelDifficulty);
//   new Pilot(file).reset(new HeistSim(level, n.sim), level);
import { Exact } from '../level/exact.js';
import { HeistEnv } from './env.js';
import { OBS_SIZE } from './observe.js';
import { BOTS } from './bots.js';
import { Teacher } from './teacher.js';
import { Policy } from './policy.js';
import { replayActions } from './replay.js';
import { plan } from './tasks.js';
import * as V from './adapter.js';

const GOAL = { key: 'going for a key', vault: 'going for the vault', exit: 'heading for the way out', loot: 'after some loot', marker: 'on the move' };
const HANDS = { key: ['taking the key', 'taking the key'], vault: ['cracking the vault, fast', 'cracking the vault, quietly'], pick: ['picking the lock', 'picking the lock'], loot: ['helping itself', 'light fingers'] };

// The building and the night a replay was recorded in.
export function nightOf(file) {
  const p = plan(file.setup); if (p.task !== 'heist') throw new Error('only whole heists can be played on the page, this is a lesson');
  return { levelSeed: p.levelSeed, levelDifficulty: p.levelDifficulty, sim: { difficulty: p.difficulty, seed: p.simSeed, people: p.people, cameras: p.cameras } };
}
const fromFile = (file) => (file.ghostline === 'heist-policy' ? new Policy(file) : { act: ((list) => (env) => list[env.decisions] || [0, 0, 0])(replayActions(file)) });

export class Pilot {
  // player: the name of a scripted player ('expert' is the best of them), a trained Policy, a saved agent or replay, or any (env) => [move, pace, act]
  constructor(player = 'careful') { this.player = player?.ghostline ? fromFile(player) : player; this.env = new HeistEnv({}); this.seen = new Float32Array(OBS_SIZE); this.choice = [0, 0, 0]; this.doing = ''; }
  reset(sim, level) {
    const p = this.player; this.env.attach(sim, level); this.due = true; this.still = 0; this.doing = '';
    this.hand = p === 'expert' ? new Teacher(this.env, { seed: sim.seed }) : null; // plays with the pad itself, sixty times a second
    this.pick = this.hand ? () => this.hand.choice : typeof p === 'string' ? (BOTS[p] || BOTS.careful)(sim.seed) : typeof p === 'function' ? p : (env) => p.act(env);
    this.env.observe(this.seen); return this;
  }
  get input() { return this.hand ? this.hand.now : this.env.input; }
  act() {
    const { env } = this;
    if (this.due) { this.due = false; this.choice = this.pick(env); env.decide(...this.choice); this.still = this.choice[0] ? 0 : this.still + 1; this.doing = this.say(); }
    return this.input;
  }
  after() {
    const { env } = this; if (env.done) return;
    const due = env.after(); if (this.hand) this.hand.look();
    if (due) { env.settle(); env.observe(this.seen); this.due = !env.done; }
  }
  // A few words on what it is up to, for the caption.
  say() {
    const { env } = this, { sim, mission } = env, p = sim.player, near = (a) => V.moodOf(a) === 2 && V.isThreat(a) && Exact.hypot(a.x - p.x, a.y - p.y) < 260, goal = GOAL[mission.next?.kind] || '', soft = this.input.sneak;
    if (V.inDuct(sim)) return 'through the air duct';
    if (V.isInside(sim)) return 'hiding';
    if (V.holdProgress(sim) > 0) return HANDS[p.prompt?.kind]?.[soft ? 1 : 0] || 'hands busy';
    if (sim.actors.some(near)) return 'running for it';
    if (this.still > 5) return 'waiting for a gap';
    return soft ? `sneaking, ${goal}` : goal;
  }
}
