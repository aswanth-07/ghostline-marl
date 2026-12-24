---
title: Many minds
updated: 2026-12-24
status: active
---

# Many minds

How the guards of [the heist](heist.md) become agents. The code is `web/arcade/src/heist/rl/team`, and the orders they
give themselves are carried out by `web/arcade/src/heist/sim/orders.js`. No team has been trained with it yet.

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

Rows that make no sense now are masked. So is a post that somebody has, one this guard left in the last ten seconds, and
any new post when a third of the team is standing guard already. Sentries stay near their door. An order begins with the
same short beat as everything people do in the game, so a player can read it.

## What a guard knows

- What they see and hear themselves, as the game already keeps for each person.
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

## Add a move or a weapon

One line in `LAYOUT` in `options.js` gives it its rows, one line further down fills them for the guard who is asking,
and one case in `sim/orders.js` carries it out with a beat before it. `ROWS`, `ROW` and `CTX` follow, so read them
rather than writing the numbers down. A net trained before the change does not fit after it.

## Compare teams

```
cd web/arcade
node src/heist/rl/team/nights.mjs 3 60 none,rule skilled   # difficulty, nights, teams, runner
```

Every team plays the same check nights, which no training may use. `rule.js` is the hand-written rule: the bar for a
trained team, and a teacher to start one from.

## Measured so far

On 24 December 2026, on one machine, runner `skilled`, difficulty 3, the same 60 nights each:

| Team | Runner gets away | Caught | Out of time |
|---|---:|---:|---:|
| Scripted, or always carrying on | 68% | 20% | 12% |
| A hand-written rule over the thirty-two choices | 28% | 18% | 53% |

It shows that the choices matter, not that the rule is a good opponent: it wins mostly by running the clock down. Asking costs about
0.2 ms a question, and 180 ms over a night of five to six minutes.
