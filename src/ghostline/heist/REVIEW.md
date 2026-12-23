# Three environments, one that stalls: review and plan

Written before any code in this folder. It leans on the measurements already in
`docs/gamev2/reviews/rlenv.md`, `docs/gamev2/reviews/learn.md` and `wiki/ops-learning.md`; those numbers are quoted, not
re-run.

## What exists

| | `GhostlineEnv-v1` (main) | `GhostlineStealth-v0` (gamev2) | `GhostlineOps-v0` (tactical-overhaul) |
|---|---|---|---|
| Rules | Released game, Python | Subclass with 12 rule switches, Python | A third rule set, Python |
| Browser plays the same rules? | Yes, by a hand-written JavaScript port | No | No |
| Observation | 2,163 numbers, 1,800 of them a flattened 15 by 15 grid | same | same shape, line of sight only |
| Sees through walls | Yes, guards, cameras and every terminal | No | No |
| Speed, one process | 130 to 190 steps a second | about 325 to 940 | not measured |
| Timeout | `truncated`, with a -6 penalty | `terminated` | inherits v1 |
| Best agent | Imitation of a scripted teacher | none | frozen v1 encoder, new head |
| From-scratch learning | 0 of 20 on Level 1 | 0 of 20 on Level 1 after 379k steps | none |

Three rule sets drift apart, and the one people play in the browser (Tactical) is a fourth that no agent has ever
trained on.

## Why learning stalls at lesson 2

Speed is not the main cause. The gamev2 run had 5 times the steps of the first review and stopped at the same place.

1. **The second lesson is a cliff.** In lesson 1 the terminal is under the player's feet and the exit is in the same
   room: a random player wins 23% of the time. In lesson 2 the terminal is near but the exit goes back to the far end of
   the building: a random player wins 0 of 15. The agent goes from frequent success to none, so there is nothing to
   learn from.
2. **The dense reward does not fill that gap.** Moving toward the goal pays about +0.002 a decision, the same size as the
   time penalty (-0.002). The exploration bonus (+2.6 to +6.2 an episode) is much larger and points nowhere in particular.
3. **The network has to find 40 useful numbers among 2,163.** Most of the input is a flat grid that a plain network
   cannot use well.
4. **Lessons switch for everyone at once.** After a promotion no episode is easy any more, so what lesson 1 taught is
   forgotten while lesson 2 gives no signal.
5. **A game over is reported as a pause.** Standard PPO code then credits a timeout with future reward.

## Plan

1. **One rule set.** Agents step the game's own `heist/sim` in Node. Python never re-implements a rule.
2. **Batched bridge.** A few Node workers each step many games and send packed arrays back. One round trip covers the
   whole batch, so the crossing costs microseconds per game.
3. **One observation, about 500 numbers, built in JavaScript** and shared with the browser. Only what a player could see,
   hear, remember or read off the screen.
4. **A ladder with no cliffs.** One number from 0 to 9: 0 to 4 grows a walk across a room into a full heist in an empty
   building, 4 to 9 is the game's own difficulty dial from 1 to 6. Distances, people and goals grow continuously, and the
   automatic curriculum moves a band of rungs, never the whole batch at once.
5. **Honest rewards.** Default: +1 for escaping with the prize, nothing else. Shaping is potential-based and optional.
   Time in view is reported as a separate cost.
6. **Endings that mean what they say.** Escaped, caught and out of time all terminate. Only an outside step limit truncates.
7. **Fixed splits, fixed scoring, baselines, replays.** Then a first training run sized to 4 cores.
