# The heist as a training environment

Agents play the game people play. The rules live once, in JavaScript (`web/arcade/src/heist/sim`); Python starts a few
Node processes that step many games each and sends packed arrays back and forth. An agent trained here runs in the
browser on the same senses, the same buttons and the same rules, and a check compares the two decision by decision.

```bash
python scripts/heist_quickstart.py                                   # look, act, train a minute, score, export
python scripts/heist_train.py --minutes 20 --out runs/heist          # the lessons rise by themselves
python scripts/heist_eval.py random walker careful runs/heist/policy.npz
python scripts/heist_benchmark.py                                    # speed on your machine
node web/arcade/src/heist/rl/check.mjs                               # seventeen promises, tested on the real rules
```

It needs Python with NumPy and Node 18 or newer. PyTorch is not needed: the learner here is plain NumPy.

## Use it

```python
from ghostline.heist import HeistBatch

with HeistBatch(64, difficulty=3.4) as games:      # or rung=0 to 9, see the ladder
    obs = games.reset(seed=1)                       # (64, 752) float32
    games.step(actions)                             # (64, 3) small integers
    games.obs, games.reward, games.terminated, games.truncated, games.mask, games.cost
    for end in games.ends:                          # finished games restart in the same step
        end["outcome"], end["last_obs"]             # why it ended and what the agent last saw
```

Gymnasium, single or many:

```python
import gymnasium as gym, ghostline.heist.gym_env
env = gym.make("ghostline/Heist-v0", difficulty=3.4, render_mode="rgb_array")   # look="game" or "plan"
envs = gym.make_vec("ghostline/Heist-v0", num_envs=64, difficulty=3.4)
```

The Gymnasium layer is thin and its logic is tested against a stand-in for the library, not yet against the real one.

## Actions

Ten decisions a second, three choices each, `MultiDiscrete([9, 3, 5])`. They are the player's own buttons.

| Choice | Values |
|---|---|
| move | 0 stay, 1 to 8 the eight directions clockwise from right (3 is down) |
| pace | 0 walk, 1 sneak, 2 dash |
| hands | 0 nothing, 1 interact, 2 throw a coin, 3 leave a ringing phone, 4 pulse |

Interact is held for as long as it is chosen, so a lock or a key takes several decisions in a row. A dash or a tool is one
press. Tools go the way the agent moves, or ahead if it stands still. `mask` (17 numbers) says which choices can do
something now; a masked choice is allowed and does nothing.

## Observation: 752 numbers

The rule is simple: only what a player could know. People and cameras appear only in a clear line of sight within 440
units, or while a hacked console shows them. Someone who slips out of sight stays where they were last seen and fades
over 8 seconds. Sounds give a direction and a loudness through walls, not a position. Goals are the marks on the
player's own display, and loot counts only once it has been seen. A check moves everyone the agent cannot see, hear or
remember somewhere else and demands that not one number changes.

Attacks are there to be read, not guessed. While somebody in view winds up, their row says which blow it is, the seconds until
it comes and how far it reaches, as their pose shows a player. `darts` holds the nearest two in the air, and `blows` marks which
of the nine steps lie in the way of anything coming. A dash protects for its first 0.2 seconds, so the answer is timing: a check
meets 24 blows, and standing still is hit 23 times while a dash as the blow lands is hit once.

`ways` is the glance a player takes before running: for each of the eight directions, how far it goes, whether it leads out
of sight or to a hiding place, who is that way, and how much of a head start it gives on whoever is hunting. `hands` tells
how shaken the vault is while it is being worked (sneaking hands take longer and keep it calm) and whether a pocket is
within reach, and `people` says who has lost their radio to the agent and cannot call it in.

A few things a player would simply remember are numbers too: how long the agent has been in this hiding place, how
long ago it was last watched and which hiding places it has just left. A place where it was found is no use for a while, and
its row says for how long, as the red edge does on screen. Its own velocity is the distance its legs really covered, so an
agent that pushes against a wall can tell.

Everything is in the world's frame (+x right, +y down), because the moves are. Offsets are divided by 440, speeds by 220,
closeness is exp(-distance / 120), and every number lies within -2 and 2.

| Part | Starts at | Rows x numbers | Each row |
|---|---|---|---|
| `self` | 0 | 1 x 23 | velocity x, velocity y, facing cos, facing sin, energy, health, can dash, light on me, noise I make, hidden, my locker is being opened, reeling from a hit, cannot be hit yet, blending in with staff, dragging someone, coin left /3, ringer left /3, pulse left /3, takedowns left /3, blows pass through me, legs slow from a dart, next heart growing back, seconds in this hiding place, t / (t + 10) |
| `hands` | 23 | 1 x 17 | hold progress, button still down, seconds left to hold, t / (t + 6), how shaken the vault is, the vault has called for help, interact would: take, interact would: vault, interact would: hide, interact would: leave hiding, interact would: door, interact would: pick lock, interact would: switch, interact would: console, interact would: vent, interact would: takedown, interact would: body, interact would: pocket |
| `mission` | 40 | 1 x 15 | time left, time left, last 20 s, keys still needed /3, prize taken, loot carried /4, alarm 0, alarm 1, alarm 2, alarm 3, strongest suspicion of me, watched now, seconds since I was watched, t / (t + 10), standing in a room that is public, standing in a room that is staff, standing in a room that is secure |
| `goals` | 55 | 4 x 11 | present, required, is marker, is key, is vault, is exit, is loot, direction cos, direction sin, straight distance, available now |
| `route` | 99 | 1 x 5 | on, next turn cos, next turn sin, next turn distance, walking distance to goal |
| `walls` | 104 | 32 x 5 | free distance to walk, closed door, hiding place, glass, low furniture |
| `sight` | 264 | 16 x 1 | clear distance to look |
| `people` | 280 | 8 x 29 | present, in view now, seconds since seen, dx, dy, closeness, velocity x, velocity y, looking cos, looking sin, awareness of me, sees me, about to strike, seconds until the blow, how far it reaches, blow is a swing, blow is a lunge, blow is a leap, blow is a dart, is guard, is sentry, is hound, is drone, is staff, mood calm, mood suspicious, mood hunting, mood out, lost their radio to me |
| `cameras` | 512 | 4 x 9 | present, dx, dy, closeness, looking cos, looking sin, awareness of me, sees me, switched off |
| `sounds` | 548 | 4 x 10 | present, direction cos, direction sin, loudness here, seconds ago, is steps, is voice, is door, is alarm, is other |
| `doors` | 588 | 4 x 6 | present, dx, dy, closeness, shut, locked |
| `hides` | 612 | 3 x 6 | present, dx, dy, closeness, how recently I left it, no use for now: seconds left / 60 |
| `gadgets` | 630 | 4 x 9 | present, dx, dy, closeness, on or ready, is switch, is console, is vent, is body |
| `darts` | 666 | 2 x 6 | present, dx, dy, flying cos, flying sin, seconds until it passes me |
| `danger` | 678 | 9 x 1 | in a visible watcher's cone if I step there (stay, then the 8 moves) |
| `blows` | 687 | 9 x 1 | in the way of a blow or dart I can see coming if I walk there (stay, then the 8 moves) |
| `ways` | 696 | 8 x 5 | how far that way goes, a place out of sight that way, a hiding place that way, someone that way, head start on whoever is after me |
| `trail` | 736 | 16 x 1 | how recently I was there (8 moves at 50 units, then at 130) |

`games.unpack("people")` gives one part as an array, `games.describe()` one game's numbers with their names. In
JavaScript `slot("people", "awareness of me")` gives the index.

Options that make it harder or cleaner to study:

* `memory=False` drops last-seen people, faded sounds, the trail and what it remembers of hiding places, for agents that must remember by themselves.
* `guide="compass"` drops the walking route and leaves only the straight direction to each goal, so finding the way is
  part of the problem.

## Reward and endings

| `reward` | Pays |
|---|---|
| `"sparse"` (default) | 1 for getting away with the prize. Nothing else |
| `"milestones"` | the same 1, in equal parts for each key, the vault and the way out |
| `"score"` | the game's own points / 2000 |

| `shaping` | Adds |
|---|---|
| `"none"` (default) | nothing |
| `"potential"` | discounted change in walking distance left (1/400 per unit). It cannot change which policy is best, and a check proves it on real runs |
| `"progress"` | the same without the refund at the end. Easier to learn from, but an agent that gets far and is caught keeps what it earned |

`seenCost` takes off that much per second in someone's view, `hitCost` that much per heart lost. Time in view is always reported beside the reward, in `cost`,
so safe-learning methods can use it on its own.

An episode **terminates** when the runner escapes, is caught or runs out of time; the clock is part of the game and in the
observation. It is **truncated** only by your own `maxDecisions`. Every end carries: outcome, success, lesson, difficulty,
seed, building, return, length, seconds, goals done and asked for, distance left, seconds seen, times spotted, hits, darts
taken, blows dodged, hearts regained, alarm reached, hides, tools, takedowns, loot, score and how direct the way was.

## The ladder: one number from 0 to 9

| Rung | Lesson | What changes along it |
|---|---|---|
| 0 to 1 | Walk | reach a marker 70 to 500 units away, empty building |
| 1 to 2 | Cross | reach a marker 500 units away, up to anywhere in the building |
| 2 to 3 | Finish | the heist in an empty building, begun part-way: first only the way out, then more and more of it |
| 3 to 4 | Company | the whole heist from the front door, while the usual cast fades in from nobody to everybody |
| 4 to 9 | Dial | the full game at difficulty 1.0 to 6.0, the same dial the player slides |

`HeistBatch(rung=2.5)`, `games.set_rung(...)` (one number, or one per game, from each game's next episode on) and
`LadderCurriculum` in `curriculum.py`, which deals 70% of episodes near the frontier, 20% from anything already learned and
10% ahead, and moves the frontier by how often the near ones are won.

## Fixed tests

Buildings come from seeds, and three sets never overlap: training from 1,000,000, validation from 100,000, test from
500,000. The score is the average success on the full game over eleven settings of the dial, 1.0 to 6.0 in halves,
50 buildings each. Choose between runs on validation as often as you like. Look at test once.

| Player | 1 | 1.5 | 2 | 2.5 | 3 | 3.5 | 4 | 4.5 | 5 | 5.5 | 6 | Score |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| the trained agent, as the page plays it | 100% | 100% | 98% | 94% | 90% | 80% | 62% | 44% | 38% | 16% | 18% | 67.3% |
| `skilled`: the script that taught it | 100% | 100% | 94% | 80% | 64% | 60% | 34% | 28% | 20% | 10% | 8% | 54.4% |
| `expert`: the game's own scripted player | 86% | 72% | 56% | 40% | 32% | 16% | 4% | 4% | 0% | 2% | 0% | 28.4% |
| `careful`: sneaks, waits, hides, dodges | 62% | 44% | 42% | 36% | 16% | 14% | 12% | 2% | 4% | 2% | 0% | 21.3% |
| `walker`: takes the route, ignores everyone | 18% | 24% | 6% | 6% | 4% | 0% | 0% | 0% | 0% | 0% | 0% | 5.3% |

The test set, scored on 24 December with the rules and buildings of that day, before the new fights and weapons came in. With 50 nights a point, one cell can be off by 14
either way and the score by 4. Change the rules and every row has to be scored again.

A policy draws its moves at random by its own odds unless you ask for `--greedy`, which always takes the likeliest. The page
is greedy, so its agent is scored that way (drawn at random it scores 62.4%). Python and the page agree night for night: 240
validation nights with the file the page loads ended the same way in the same second in both.

## What the trained agent learned

It practised for 2 hours and 14 minutes on four cores, 21.1 million decisions, counted from nothing. Its wins on 60 validation
nights a setting along the way, with moves drawn at random as in practice:

| After | Decisions | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|
| 11 minutes of lessons | 1.9 million | 93% | 58% | 30% | 13% |
| 28 minutes, lessons over | 5.8 million | 98% | 68% | 32% | 20% |
| 43 minutes, alone since | 9.1 million | 92% | 77% | 35% | 23% |
| 84 minutes | 15.3 million | 93% | 77% | 47% | 23% |
| 134 minutes, the agent on the page | 21.1 million | 97% | 92% | 48% | 30% |

The practice took it past its teacher: 90 to 64% at 3 and 62 to 34% at 4 on the test set, while it is seen for 34 seconds a night
at 3 against the teacher's 63. Above 5 it still loses more than four nights in five.

## Learning from a player first

Learning from nothing stalls near difficulty 2: one mistake ends a night, and the win is two thousand decisions or more
away. So the agent on the page began by copying.

```bash
python scripts/heist_imitate.py --minutes 25 --out runs/lessons      # a scripted player sits beside it and says what it would do
python scripts/heist_train.py --resume runs/lessons/policy.npz --out runs/heist --minutes 90 --spread 4.8 8.4 --warm 6 \
    --lr 2.5e-4 --critic-lr 4e-4 --average 0.98 --gamma 0.9998 --lam 0.97 --horizon 128 --entropy 0.001 \
    --shaping-scale 0.0002 --hit-cost 0.1
python scripts/heist_curve.py runs/lessons runs/heist                # one learning curve through both, as a picture
```

The agent plays more and more of the night by itself while the teacher keeps advising (DAgger), then goes on alone with
PPO at every difficulty at once. `--keep 5` saves the agent every five minutes of lessons and `--keep-every` every so many
decisions of practice; the curve is drawn from those.

What made the practice work, after three tries that barely beat the lessons or fell below them:

* **Make the win worth most.** With progress at 1/400 a unit a night pays about 6.5 for walking and 1 for getting away, so
  the agent rushed: better at 4 to 6, worse at 1 to 3. At 0.0002 the win is what counts.
* **Look far ahead.** A night at 3 is 2,000 to 2,600 decisions, so gamma is 0.9998.
* **Save a running average.** Each update moves the agent a little at random, and over hours that undoes what the lessons
  taught. `--average 0.98` saves the mean of the recent agents. With it, and a
  lower learning rate, the score rose; without them it fell.

`--teacher` picks who teaches:

* `skilled` (default) decides from the 752 numbers alone and keeps almost nothing in mind, so what it does can be learned.
  The habit that matters most: it never dashes to run away, because the dash that saves a heart is the one kept for the
  blow. That took it from 24 to 49% at 3, on the rules of that day.
* `expert` is the game's own scripted player, told only about people the agent has seen or heard. It follows a route it worked out earlier and keeps to itself, so an agent without that plan can copy only 36%
  of its moves when hunted, against 76% of the skilled one's. Use it to study agents with memory.

`HeistBatch(..., teacher="skilled")` gives the same advice, `games.advice`, to a learner of your own.

## Habits: three nudges for a network without a memory

An agent that always takes its likeliest move can get stuck. In a locker with nobody near, nothing it sees changes, so if
"stay" is the likeliest move now it is the likeliest a second later too. The trained agent once hid for 504 seconds. On 480
validation nights it sat somewhere for more than a minute on 54 of them and lost 19 to the clock.

So its file carries three small rules that push its odds before it chooses. They read only the 752 numbers:

* **Out of hiding:** after 6 seconds in one place the wish to leave grows by 0.5 a second. The agent still decides: with
  somebody at the door it stays.
* **Not straight back in:** going back into the place it has just left loses up to 4.
* **Not into a wall:** while it stands still, a step into a bare wall right beside it loses 4.

On the same 480 nights the longest stay is now 39 seconds and 7 nights end by the clock. It wins 76% of them against 70% before, but
on the test set 67.3% against 69.1%, so count its strength as unchanged. Once in the 480 nights it still stood in one spot for 166
seconds, outside a locker.

`policy.habits = habits(games.fields)` switches them on for any policy, `--habits` does it in `heist_train.py` so that the agent
practises with them, and `policy.save` and `policy.export` write them into the file. A longer memory or a clock for standing still
in the observation would be the deeper cure.

## Speed

Four cores, random actions, everything included: rules, observation, reward, new episodes and the trip to Python.

| Difficulty | One game | 32 games, one process | 128 games, four processes |
|---|---|---|---|
| lesson 0.5 | 2,061 | 4,149 | 4,723 |
| 1 | 1,556 | 2,662 | 4,202 |
| 3.5 | 1,344 | 2,354 | 3,294 |
| 6 | 1,256 | 2,161 | 2,995 |

Decisions a second; one decision is six ticks of the game, a tenth of a second of play. At difficulty 3.5 a decision costs
202 microseconds of rules, 150 of observation and 27 of reward and goals.

Drawing a new building takes about 0.15 s, as long as many hundred decisions. So by default 85% of episodes are another
night in one of the last 40 buildings of similar difficulty: other people, other habits. `fresh=1.0` draws a new one every
time, `buildings=N` trains on the same N only, to study how agents generalise, and `games.stock(rungs)` draws new ones while
a learner is busy with its update, which is how `heist_train.py` never waits.

## Repeat, save, watch

* The same `{"rung", "seed"}` and the same actions give the same run to the last bit, whatever else ran before.
  `reset(setups=[{"rung": 4.0, "seed": 7}, ...])` pins episodes.
* `games.save(env)` is any moment as a small JSON object: how the run began and every action so far. `games.load(file)`
  returns to it exactly, `up_to=120` to any earlier decision. A recording made on other rules or buildings is refused.
* A night is the same in Chrome's engine and in Safari's: the rules, the senses and an agent's choices use only maths that
  both round alike. Three players played six nights each in both, and every position and every number they saw matched.
* `HeistBatch(..., record=True)` attaches such a file to every ending.
* `python scripts/heist_train.py` writes `progress.jsonl` (a row per update), `episodes.jsonl` (a row per episode), the
  policy, and the policy as it was at each whole lesson.
* `node web/arcade/src/heist/rl/clip.mjs out.mp4 --players a.json,careful --rung 6 --seed 100002 --look game` films players
  side by side. Players are scripted ones, exported policies or saved runs.
* In the browser, `rl/pilot.js` lets any of them play the page's own game. Watch mode shows the trained agent, `new Pilot(BRAIN)`
  with the file in `brain.js`. `new Pilot("skilled")` is the script that taught it, and `new Pilot(file)` takes any exported policy
  or saved run. A check puts everyone a pilot has neither seen nor heard somewhere else and demands that it never moves
  differently.
* An exported policy is JSON (or a module, if its name ends in `.js`), one byte a weight, about half a megabyte for a network of 384 and 192. It picks the same action
  as the Python one in more than 99 of 100 decisions.

## Files

| Python, `src/ghostline/heist/` | |
|---|---|
| `bridge.py` | `HeistBatch`: the Node processes and the arrays |
| `gym_env.py` | Gymnasium classes |
| `curriculum.py` | the sliding lessons |
| `protocol.py` | fixed episodes, scoring, tables |
| `imitate.py` | the lessons: copying a scripted player, decision by decision |
| `learn.py`, `net.py` | PPO and a small network in NumPy, export for the browser |

| JavaScript, `web/arcade/src/heist/rl/` | |
|---|---|
| `env.js`, `batch.js`, `worker.mjs` | one game, many games, the far side of the bridge |
| `observe.js` | the observation, and the names of its numbers |
| `mission.js`, `geom.js`, `ways.js`, `tasks.js` | goals and distances, rays and routes, ways to run, the ladder |
| `adapter.js` | the only file that knows the names the rules use |
| `bots.js`, `teacher.js` | scripted players that see what an agent sees, and the one that sits beside a learner |
| `policy.js`, `pilot.js` | a trained network, watch mode |
| `brain.js` | the trained agent that watch mode shows, written by `Policy.export` |
| `curves.js` | e to the x from plain arithmetic, so browsers agree on the last digit |
| `replay.js`, `clip.mjs`, `overlay.js` | recordings, films, what the agent sees |
| `curve.mjs` | the learning curve as a picture |
| `check.mjs` | the seventeen promises |
