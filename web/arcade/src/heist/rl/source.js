// Which buildings the training environment runs in: the game's own generator, or
// ("sample") the one hand-made building, which is quick to load and handy in tests.
import { HeistSim } from '../sim/index.js';
import { LevelBank } from './env.js';

export async function loadGame(want = 'heist') {
  if (want === 'sample') {
    const { sampleLevel } = await import('../sample-level.js');
    return { name: 'sample', Sim: HeistSim, bank: (size) => new LevelBank((seed, difficulty) => ({ ...sampleLevel(1, 1), seed, difficulty }), size) };
  }
  const { generateLevel } = await import('../level/index.js');
  return { name: 'heist', Sim: HeistSim, bank: (size) => new LevelBank((s, d) => generateLevel(s, d), size) };
}
