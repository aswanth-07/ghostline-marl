---
title: Many minds
updated: 2026-12-25
status: active
---

# Many minds

How the guards of [the heist](heist.md) become agents. The code is `web/arcade/src/heist/rl/team`, and the orders they
give themselves are carried out by `web/arcade/src/heist/sim/orders.js`. [How both sides learn](heist-training.md) has the
trainer. The pair from the end of its long run is on the page. The guards of *Play* still follow the script.

## Who decides, and when

Guards, door sentries, the captain and any backup are agents, up to about ten in a building, all with the same mind and
their own view. Dogs, drones and the people who work there keep their habits.

Nobody is asked anything on a quiet night. A guard is asked when something is up as far as they know (an alarm, their own
nerves, a sighting) and there is a real decision to make: they have just finished or started something, somebody came into
view, there is a new call, their idea of where you are has moved, or 2.5 seconds have gone by. Never twice within
1.2 seconds. Reflexes such as shouting, striking and helping somebody up are never interrupted.

The team is looked at ten times a second and **at most one guard is asked each time**, whoever has waited longest. So
each one knows what their mates have already chosen, and learning sees a plain sequence of decisions. In an alarm a team
makes two to three choices a second.

## The choices

| Row | Choice |
|---|---|
| 0 | carry on, which is exactly what the scripted guard would do |
| 1 | call it in |
| 2 to 4 | chase: straight, from one side, from the other |
| 5 | stand still and listen |
| 6, 7 | go to where they last were, or to where they are heading |
| 8 to 14 | take a room: the seven likeliest for the walk |
| 15 to 18 | open a hiding place near where they last were |
| 19 to 23 | hold a doorway they may come through |
| 24 to 27 | hold a way out |
| 28 | stand by the vault |
| 29 to 31 | stand by a key |
| 32 | keep away: stay in sight, out of arm's reach |
| 33 | fetch their own weapon from the floor |

Rows that make no sense now are masked. So is a post that somebody has, one this guard left in the last ten seconds, and
any new post when a third of the team is standing guard already. Sentries stay near their door. An order begins with the
same short beat as everything people do in the game, so a player can read it.

## What a guard knows

- What they see and hear themselves, as the game already keeps for each person. That includes what you last had in your
  hand and whether you were slowed, but only from when they saw it.
- Smoke in front of them, and glue only if they saw it land or saw somebody trip in it.
- What the radio says, while their radio works. Everybody on the air knows where their mates are and what they are up to.
  A stolen radio, a jammed one or a knock on the head cuts them off with what they knew at that moment.
- Colleagues in plain sight.
- The building. Who works there knows where the doors, lockers, keys and ways out are.
- Their own guess at which room you are in, which spreads to the rooms next door as time passes and fades where somebody
  has just looked.

`tests/heist-team.test.js` moves the runner, the staff and every note the game keeps for itself, and checks that no number
a guard is shown changes.

Everything is laid out from where the guard stands, with the first axis towards where they think you are, so "left" means the
same in every building: `CTX_NAMES` and `ROW_NAMES` in `observe.js` name each number.

## Write a team

```js
import { TeamMind, ROWS, ROW } from './src/heist/rl/team/mind.js';

const brain = { choose(ctx, rows, mask, team, id) { return 0; } }; // the row to take; 0 carries on
const team = new TeamMind(brain).attach(sim);
while (!sim.done) { sim.step(input); team.after(); }
```

`team.log` holds every order as `[tick, guard, row]`; `new TeamMind(new Echo(log))` plays the same night again.
Leave the brain out and `after()` returns the id of the guard to ask, for a trainer that answers many games at once with
`observe(id, ctx, rows, mask, slot)` and `give(id, row)`. `snapshot()` and `restore()` go with the sim's own.

## Put a trained pair on the page

```
python scripts/heist_team_page.py runs/team               # a folder with runner.npz and guards.npz; add --early while they still learn
node --test web/arcade/tests/heist-duel.test.js           # do they fit, and do they play?
node web/arcade/build.mjs
```

The first command writes `runner.js`, `guards.js` and `early.js` into `web/arcade/src/heist/shell/nets`, and nothing else has to
change. It needs NumPy and Node. Weights for other senses or choices are refused in words, and so is a page that calls finished
ones early or early ones finished. `shell/watch.js` draws the line-up and everything a person sees over a player's shoulder;
`shell/duel.js` seats both sides and only reads the night. A page that cannot fetch the guards plays on with the script.

## Add a move or a weapon

One line in `LAYOUT` in `options.js` gives it its rows, one line further down fills them for the guard who is asking,
and one case in `sim/orders.js` carries it out with a beat before it. `ROWS`, `ROW` and `CTX` follow, so read them
rather than writing the numbers down. A net trained before the change does not fit after it.

## Compare teams

```
cd web/arcade
node src/heist/rl/team/nights.mjs 3 60 none,rule skilled        # difficulty, nights, teams, runner
node src/heist/rl/team/nights.mjs 3 60 none,rule hands:expert   # a runner who hits back and uses every tool
node src/heist/rl/team/nights.mjs 3 50 none,rule trained        # the agent that watch mode opens with
```

Every team plays the same check nights, which no training may use. `rule.js` is the hand-written rule: the bar for a
trained team, and a teacher to start one from.

## Measured so far

On 24 December 2026, on one machine, difficulty 3, with the new fights. Each runner plays the same nights against both teams:

| Runner | Team | Gets away | Caught | Out of time |
|---|---|---:|---:|---:|
| `skilled`, runs and hides, 60 nights | the script | 63% | 35% | 2% |
| | a hand-written rule | 27% | 32% | 42% |
| `hands:expert`, fights back, 60 nights | the script | 80% | 15% | 5% |
| | a hand-written rule | 43% | 42% | 15% |
| `trained`, the earlier agent, 50 nights | the script | 86% | 14% | 0% |
| | a hand-written rule | 74% | 18% | 8% |

With 60 nights a line can be off by 13 either way. The table shows that the choices matter, not that the rule is a good
opponent: against a runner who hides it wins mostly by running the clock down. The rule hardly ever keeps away or fetches a
weapon, so those two choices are there for a team that learns when they pay. Asking costs 0.2 to 0.3 ms a question.
