---
title: How both sides learn
updated: 2026-12-24
status: active
---

# How both sides learn

One runner who finds its own way, against a [team of guards](heist-team.md) who know their building. The code is
`src/ghostline/heist/team` (Python, needs PyTorch) and `web/arcade/src/heist/rl/team` (the game's side of it).

**Where it stands on 24 December 2026:** the trainer works and is tested. **No runner and no team from it has been
accepted yet, and no weights are published.** The first results are [below](#the-first-equal-comparison), bad ones too.

## The runner that finds its own way

**What it gets.** Only what it can see, hear and feel at this moment, 840 numbers (`sense.js`): its own body, hands
and pockets, 32 rays, and people, cameras, doors, lockers, gadgets, darts, weapons on the floor, smoke and glue *in
clear sight*, sounds by direction and loudness. A key, the vault or a way out counts only while it stands in clear
sight. No direction, route, distance or count of anything unseen, and the game keeps no notes for it: whoever steps out
of sight is gone. `tests/heist-team-senses.test.js` moves, opens, locks or takes everything the runner cannot see and
demands that not one of its numbers changes.

**The number of keys.** It starts without it. The vault stands behind a door that stays shut until all keys are held, so
it reads the locks still shut off that door when the door is in clear sight, as a person does.

**In the browser.** `rl/team/recall.js` is the same network written again for the page, about 1.5 MB with one byte a
weight (`export_runner` in `export.py`). Over 1,200 moments its chances differ from the trained one's by at most
0.0002, and it thinks for 3 ms ten times a second. `rl/team/explorer-pilot.js` plays with it on a page that steps the
game itself, and presses the same buttons there as in training. Its caption only names what it has in sight.

**Its memory is the network's own** (`recall.py`, about a million weights, wiped every night):

- a recurrent layer for the last seconds;
- a notebook: for each patch of floor it leaves, the network writes one page, in its own words, of what it saw from
  there. It looks things up twice for every decision, by what a page says and by where it lies. "Where" comes from
  counting its own steps from the front door, nothing else;
- one yardstick for the eight ways to walk: for each way, what is in sight there, and how much of its own notebook lies
  that way, near or far, lately or long ago. This tells it nothing new, it only lays out what it already has. It is a
  design choice of ours and not something it learned, so we say so.

Why a notebook and not only a recurrent layer:

- A recurrent layer alone can hold a map: agents that felt only their own steps reached 95% in new houses, with maps in
  their memory. But that took about 2 billion steps. [2301.13261]
- A memory that keeps every past look and searches it beat recurrent ones at long searches in buildings. [1903.03878]
- DeepMind's Capture the Flag agents had an external memory beside a fast and a slow recurrent layer. [1807.01281]
- Recurrent plain policy gradients, set up with care, beat six special methods in 18 of 21 hidden-information tasks. So
  the learning method stays the same, only the network changes. [2110.05038]
- Judging every direction by the same yardstick made recurrent agents learn from fewer tries. [2408.14336]

**Its school** (`school.py`, `scripts/heist_team_school.py`). PPO in an empty building first, then the whole heist, then
the usual cast, then the dial. Pay: keys, the vault, getting away, and every bit of the building it lays eyes on for the
first time, as papers on exploring agents do. [1903.01959, 2001.02192] No pay for getting nearer to something it has not
seen: that would use hidden distances.

It can learn from nothing or with a **tutor** (`--tutor explorer`). The tutor is a plain search script with exactly the
same senses (`explorer.js`): it counts its own steps, sketches what it has looked at and walks to the nearest edge of the
sketch. The tutor never knows more than the runner. A runner that had one says so in its file (`tutor`), and any table
must say so too. What we learned about learning from it, each from one run of 10 to 30 minutes on four cores:

- **From nothing it did not work here.** After 14 minutes 29% of shortened heists and no whole one, and no better later.
- **Hints during practice hardly helped**: 2% of whole heists. With half of the nights led by the tutor it stopped at
  about half of the shortened ones.
- **Watch first, practise after** (`--watch`) did. For the first million or two decisions the tutor presses the buttons on
  every night and the runner only learns to press the same. Then it practises alone, with a share of led nights that
  fades to nothing. [1803.03835]
- **Advice on the runner's own nights made it dither** (`--whisper`, now off): 27% where the same time of only watching
  had given 65%, on the same 48 nights.
- **Saying where the tutor would be going** (`--foresee`) came with the biggest step, from 53% to 81% of whole heists.
  That place is mostly the nearest one not looked at yet, worked out from the tutor's own sketch of what was in sight, so
  the runner could know it too. It is asked only in training and is no part of the runner. Two more things changed in the
  same run, a second stretch of watching and a small price on time, so which of the three did it is not settled.

**What exists only in training and never reaches the player:** a judge that sees the whole building and says how the
night is going, and an exercise where the network must say where the keys, vault and ways out *it has already seen* lie.

**How it is checked** (`scripts/heist_team_finds.py`): always in buildings it never trained in; with its memory kept
against wiped; how straight it goes back to a place it passed earlier; and how much of a building it looks through,
beside the search script. Buttons are drawn by chance as in training; always pressing the likeliest gets it stuck.

**Where it stands.** 120 whole heists from the front door in unseen, empty buildings, with the usual limit of nine to ten
minutes, after about 6 million decisions in all (52 minutes of school on four cores, with a tutor). Play on 76bffa4.
A margin is about 8 points either way.

| | Away | Seconds | Building looked through | Way back to an exit it had seen, over the shortest |
|---|---|---|---|---|
| Memory kept | 81% | 205 | 85% | 1.3 |
| Wiped once, at the vault | 82% | 220 | 89% | 2.3 |
| Wiped once, at the last key | 73% | 261 | 87% | 1.7 |
| Wiped every 20 seconds | 88% | 239 | 92% | 3.1 |
| Search script, same senses | 95% | 99 | 84% | 0.9 |

So the memory shortens the way back and saves time. It does not yet win more heists: with its memory kept, the runner
sometimes walks the same circle until time is up, and a wipe breaks the circle.

## What the evidence says

1. **Plain policy gradients with enough regularisation win in hidden-information games.** A test of 7,000 runs on five
   games with exact exploitability found PPO, PPG and MMD ahead and about level, R-NaD a little behind, NFSP further
   behind, PSRO and ESCHER not competitive. The one setting that mattered most was the pull towards variety, 0.05 to
   0.2 instead of the usual 0.01. [2502.08938]
2. **Two recent superhuman agents were made that way, cheaply.** Stratego: self-play, a clipped policy gradient, a
   pull towards the last policy and towards a fixed one that fades, a value net that predicts win, draw or loss as
   chances, and learning only from the quarter of decisions that mattered most. [2511.07312] Generals.io: the same recipe; of everything tried, a running average of the weights (+32 to +65
   Elo) and learning from the top quarter of advantages (+150 to +250 Elo at equal time) made the measurable
   difference. [2606.23348]
3. **Self-play alone can rot unseen.** In a competitive game the score against a fixed outsider fell from 74% to 22%
   while self-play still read 50%. One night in five against opponents that do not learn cured it. [2604.04983] So:
   always some nights against scripts and old selves, and always score against outsiders.
4. **For a team, MAPPO is as good as anything and the cheapest.** One shared actor per guard and a critic that sees
   everything; few epochs, big batches, small clip. [2103.01955, 2502.04773]
5. **Guards decide at different moments.** Then what an order earned is what happened until its effects are over,
   weighted by elapsed time and not by step count. [1709.06656, 2209.10113]
6. **Start from what already plays.** A policy copied from a script forgets when it is tuned; a pull towards the script
   that fades cures it. [2402.02868]
7. **Nights in buildings that are won about half the time teach most**, p(1 - p), better than random buildings. [2408.15099]
8. **Style is a small extra in the reward, and the bold style was also the strongest** against professionals (92%) in
   Blade & Soul. [1904.03821] Racing drones learned to overtake and block from "win the race" alone, and flew better
   than with a detailed reward. [2512.11781]

## The picks

All three share one trainer (`trainer.py`): one guard mind for the whole team over the list of choices, one judge for
both sides that sees the whole building and predicts the three ways a night can end (away, caught, out of time) as
chances, and credit by elapsed time. The guards start as a copy of the hand-written rule, the runner as it leaves its
school. A pull towards the last policy and a running average of the weights are in all three, and so are nights against
opponents that do not learn: scripts and old selves. A night that runs out of time is a loss for the runner and worth
nothing to the guards, so standing on the exit pays nobody.

| | Pick | The one thing that differs |
|---|---|---|
| A | `turns` | One side learns while the other stands still, 25 updates at a time. The safe classic, but half of every night teaches nobody |
| B | `both` | Both sides learn from every night |
| C | `chosen` | As B, and frozen opponents that still beat you come up more often, and so do buildings that are neither sure wins nor sure losses |

**Exploitability** cannot be computed exactly here. The measure is a fresh learner that trains against one frozen side for
a fixed number of decisions; how far it gets above the best known opponent is how open that side is. [2004.09677]

## The first equal comparison

24 December 2026, rules c80559f, on a rented machine with four processor threads and no graphics card. All three picks
started from the same exploring runner (its school had shown it every guard at setting 1) and from the same guards (a copy of
the hand-written rule), and played 2.4 million moves at settings up to 3. One run each, so this ranks the picks only
as far as the margins below allow.

Then every runner met every team on the same 120 nights it had never trained on, 40 each at settings 1, 2 and 3. **Got
away / caught / out of time, in percent.** A cell is good to about 7 points either way.

| Runner | team: script | rule | taught | both | turns | chosen |
|---|---|---|---|---|---|---|
| where all began | 21 / 78 / 1 | 29 / 71 / 0 | 16 / 84 / 0 | 17 / 83 / 0 | 20 / 80 / 0 | 16 / 84 / 0 |
| **both** | 26 / 74 / 0 | 28 / 69 / 2 | 28 / 72 / 1 | 24 / 75 / 1 | 28 / 71 / 1 | 29 / 69 / 2 |
| **turns** | 23 / 77 / 0 | 22 / 77 / 2 | 22 / 77 / 1 | 16 / 84 / 0 | 18 / 82 / 0 | 22 / 78 / 0 |
| **chosen** | 32 / 68 / 1 | 30 / 68 / 2 | 28 / 72 / 0 | 21 / 79 / 0 | 26 / 74 / 0 | 22 / 76 / 2 |
| search script, same eyes, never fights | 0 / 100 / 0 | 0 / 100 / 0 | 1 / 99 / 0 | 0 / 100 / 0 | 0 / 100 / 0 | 0 / 100 / 0 |
| skilled script that knows the building and hides | 83 / 13 / 3 | 49 / 14 / 37 | 49 / 13 / 38 | 45 / 18 / 37 | 45 / 14 / 41 | 45 / 21 / 34 |

- **Runner:** over all six teams `both` gets away 7.5 points more often than where it began (give or take 3.7), `chosen`
  6.7 (3.4), `turns` 0.8 (3.2). `both` against `chosen`: 0.8 (3.5), which is no difference.
- **Guards:** over all six runners the team from `both` catches 73.3% and lets 20.4% go, the taught team it began as 69.6%
  and 23.9%: 3.8 points more caught (2.9). `turns` 70.3%, `chosen` 71.2%, neither clear of where it began.
- **Speed:** `both` 2,120 moves a second, `turns` 2,430, `chosen` 1,840.
- **By setting:** the runner from `both` gets away on 54% of nights at setting 1, 23% at 2 and 5% at 3.

**The pick is `both`.** It is level with `chosen` on the runner, the only one whose guards clearly improved, the simplest
and a sixth faster. None of the three is strong yet, and all were still getting better when they stopped.

**Always pressing the likeliest button is no better:** 22% against its own team instead of 24%, and its longest freeze
of a night grows from 1 to 43 seconds on average. The draw stays.

**What they cannot do yet: roll through a blow.** Not one of the three does it, though they could afford to at three out of
four blows. They meet swings with a shove instead. On 60 nights 29% of swings and 42% of lunges hit the runner from
`both`; the skilled script, which rolls, was hit by 8% of swings and no lunge out of 41, on 14 nights. The habit had died out in school,
and what is never tried is never learned.

## Teaching it to roll

**Is a roll worth it?** The runner from `both` played about 250 nights each way against its own guards. Led to a roll
whenever a blow it could see was a tenth of a second from landing, it lost 1.16 hearts a minute instead of 1.49 and got
away on 36% of nights instead of 29%. Led to one at any moment a blow was on its way, it did worse than without (1.82
hearts, 48 nights): a roll begun early is over before the blow lands.

Four short runs of 1.2 million moves, one after the other:

| Run | What was done | Its own chance of a roll in that last tenth of a second |
|---|---|---|
| | the runner from `both`, before | 0.1% |
| 1 | led to a roll on 8% of the moments under a blow, early or late | 0.1% |
| 2 | led on up to half of the last moments, learning only from what came of it | 1.6% |
| 3 | the same, and shown the button (weight 1) | 1.9% |
| 4 | on from run 3, shown the button more strongly (weight 8) | 9.2% |

**After run 4 it rolls through blows for the first time**, 85 times in 943 minutes against once in 843 before. On the
same 480 nights as in the table above (script, rule, taught, `both`; settings 1 to 3) it is hit 1.21 times a minute instead
of 1.44. It gets away on 30% of nights instead of 26%, which is 4.2 points give or take 5.6 and so not yet proof of a
stronger runner. It still lets most chances go by.

`--try-roll 0.5 --show-roll 8` is what the long run should use. Both fade to nothing by halfway, so whatever is left after that is what
the runner finds worth doing. **This is a lesson from a rule, and results have to say so.** The rule sees only what the
runner sees: a blow in plain view, and the time until it lands.

## Run it

```
python scripts/heist_team_school.py --out runs/school --minutes 60 --tutor explorer --watch 3e6 --tutor-for 5e6 --led 0.25   # the runner learns to find its way
python scripts/heist_team_finds.py runs/school/state.pt --rungs 3.0       # how well, in buildings it never saw
python scripts/heist_team_finds.py runs/school/state.pt --rungs 3.0 --players kept --loose 1 --nights 12 --out nights.json
node web/arcade/src/heist/rl/team/film.mjs out.mp4 nights.json --night 3   # a film: the game beside what it has seen so far
python scripts/heist_team_teach.py --out runs/taught.npz                  # the guards copy the hand-written rule
python scripts/heist_team_train.py --pick both --runner-from runs/school/runner.npz --guards-from runs/taught.npz
python scripts/heist_team_score.py --help                                 # every runner against every team
```

`--device cuda` learns on a graphics card and leaves the game to the processor. A file called `STOP` in a run's folder
ends it after the update it is in, with everything saved, and `--resume` goes on as if it had never stopped. Training,
lessons, checks and final scores use separate seeds (`nights.py`); the final ones are for the last table only.

## The famous ones left out, and why

- **AlphaStar's full league** with separate exploiter agents: each exploiter is another whole training run. Its cheap part, chosen opponents, is in C; one exploiter per side is trained at the end as the measure.
- **PSRO and double oracle, NFSP, CFR and ESCHER:** behind plain policy gradients at equal budget in point 1, and all need many best responses or a tree of the game.
- **R-NaD (DeepNash):** a little behind, more parts, same idea as B's fading pull.
- **QMIX, QPLEX and other value mixing:** made for teams that all move every step with one shared reward and a scripted enemy; no answer to an opponent who learns.
- **HAPPO, MAT, Sable:** one network hands out everybody's moves in order. Our guards must decide alone, from what each knows, or it stops being fair. The game already asks one guard at a time, so each sees what mates have chosen, which is what these methods add.
- **Looking ahead during play (search):** 1.26 s a move on a graphics card for Stratego; we have a few milliseconds in a browser.
- **Recurrent and attention networks for the guards:** the game keeps each guard's memory, by the rules; a plain network matched attention at a fifth of the cost in a comparable card game. [2607.06854] The runner does have a memory network, see above.
- **World models, large models, evolution alone:** far beyond four cores.
- **Muon and other new optimisers:** thin evidence for small networks learning from noisy rewards.
