// Which buildings and which rules the training environment runs on.
import { LevelBank } from './env.js';

export async function loadGame(want = 'auto') {
  if (want !== 'standin') {
    try {
      const [{ generateLevel }, { HeistSim }] = await Promise.all([import('../level/index.js'), import('../sim/index.js')]);
      return { name: 'heist', Sim: HeistSim, bank: (size) => new LevelBank((s, d) => generateLevel(s, d), size) };
    } catch (error) { if (want === 'heist') throw error; }
  }
  const [{ StandinSim }, { sampleLevel }] = await Promise.all([import('./standin.js'), import('../sample-level.js')]);
  const one = sampleLevel(1, 1); // one hand-made building at every seed
  return { name: 'standin', Sim: StandinSim, bank: (size) => new LevelBank((seed, difficulty) => ({ ...one, seed, difficulty }), size) };
}
