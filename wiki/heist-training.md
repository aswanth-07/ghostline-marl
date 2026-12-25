---
title: How both sides learn
updated: 2026-12-25
status: active
---

# How both sides learn

One runner who finds its own way, against a [team of guards](heist-team.md) who know their building. The code is
`src/ghostline/heist/team` (Python, needs PyTorch) and `web/arcade/src/heist/rl/team` (the game's side of it).

**Where it stands on 25 December 2026:** the long run is done, 30 million moves of runner and guards learning from each other. On heists nobody
trained on, settings 1 to 5, the runner gets away from the game's own guards in 85 of 100, and from the guards that learned beside it in 74. The
table and what it took are [below](#the-long-run-that-worked), and so is every try that failed on the way.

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

So the memory shortens the way back and saves time. It does not yet win more heists in an empty building: with its
memory kept, the runner sometimes gets stuck until time is up, and a wipe sets it free. What that is, and what was done
about it, is under [the review](#the-review-before-the-long-run).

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

## The review before the long run

25 December 2026. Both networks were gone through part by part: what each choice does, whether learning reaches every
weight, what each side remembers, and whether anything unseen gets in. Start nets, 240 nights a line at settings 1 to 3,
so a line is good to about 6 points either way.

**What each choice is worth.** Taken away for the whole night, one at a time, runner got away / caught / out of time:

| Runner without | | Guards without | |
|---|---|---|---|
| nothing taken away, twice | 22 / 77 / 2, 25 / 74 / 1 | going to look at a spot | **36 / 61 / 2** |
| **its strike** | **5 / 94 / 1** | hiding in wait | 28 / 70 / 2 |
| coin, ringer, pulse, smoke, glue | 23 / 76 / 1 | calling for help | 26 / 73 / 0 |
| rolling | 23 / 75 / 2 | posts | 26 / 72 / 2 |
| sneaking | 27 / 72 / 1 | fetching a weapon | 25 / 73 / 2 |
| the recurrent layer (wiped at every moment) | 19 / 80 / 1 | listening | 25 / 73 / 2 |
| **the notebook** (wiped at every moment) | **0 / 100 / 0** | shutting doors | 24 / 75 / 1 |

Every button and every order changes the night when it is used, so none was thrown out. The throwing tools, the roll and
sneaking do not change results *yet*: the runner has not learned to use them. That is for the long run to show.

**What did nothing, and is gone now** (`hands.js`, `observe.js`):

- A tool pressed in the middle of a strike or in a duct, the action button while reeling or still held down. Off the list.
- Walking against something that holds you in place, 1 press in 40. Off the list, but only where the body already
  touches it. It is something the runner feels, not something it is told, and a test checks that no way that leads anywhere is lost.
- The guards could choose "what I am doing already" beside "carry on", which is the same thing twice, in half of all
  questions. The two are one choice now, with their chances added up.

**The guards had no memory of their own.** They were asked about 145 times a night and began from nothing each time.
Now each guard has a recurrent memory of 96 numbers, empty when a night begins, which also hears what that guard chose last
(`guards.py`). Learning goes over the whole night from its beginning. In training only there is an exercise: say where the
runner is by now, as a guess from memory. A small test shows the memory works: a guard sees a sign, and five questions later
has to act on it. It learns that to more than nine in ten, and is back at guessing when its memory is wiped. Six new
numbers tell a guard how long ago it was asked and how it has moved since, all of which it knows. Old guards still fit:
they keep every weight, play the same as before, and start with an empty memory.

**Why the runner went round in circles.** It does not. In 14 of 60 empty buildings time ran out, and in those it saw
about 50 places in the first minute and then no more than 5 a minute. It was stuck: pressing for minutes against the
corner between two pieces of furniture with the key in plain sight, waiting at a locked door without a key, or creeping
about lockers with nobody there. With the useless pushes off the list 10 of 60 run out, on the same weights. The rest is
lack of practice: with guards about, a night is over in under two minutes on average, so it hardly ever lives through a
long one. The long run therefore leaves one building in eight empty (`--quiet`).

**What was in order:** credit at the end of a night, checked against adding it up by hand; memory carried through a night,
wiped between nights, and gone over in learning exactly as it was played; every weight of both networks gets a share of
the learning, checked by a test; no pay for camping or for the clock (1 night in 60 ends that way); and nothing unseen in
the runner's numbers.

**Does the new version learn as well as the old one?** Yes, within what this can tell. Both trained for 800,000 moves from
the same start, then every runner met every team on 240 nights at settings 1 to 3. Got away / caught / out of time:

| Runner | team: script | old version | new version |
|---|---|---|---|
| old version | 30 / 68 / 1 | 20 / 77 / 3 | 21 / 77 / 2 |
| new version | 26 / 72 / 2 | 23 / 74 / 2 | 21 / 78 / 2 |

Over all three teams both runners get away on 23% of nights, give or take 4 points. The new guards catch 77.1%, the old
ones 75.6%, which is no proven difference either: 800,000 moves are too few for a new memory to pay off. The new runner
rolls through more blows, 0.22 a minute against 0.14, but is also hit a little more, 1.36 times against 1.27. A move costs about a third more time to learn from, because
the guards' nights are now gone over whole.

## The first try at the long run, and why it was stopped

Early on 25 December. The run is scored as it goes, and at 3.3 million moves the runner had become **worse**. On the same 240 nights at settings 1 to 3,
got away / caught / out of time:

| Runner | against the script | against the guards of the start |
|---|---|---|
| of the start | 31 / 66 / 3 | 25 / 74 / 1 |
| after 3.3 million moves | 20 / 79 / 0 | 17 / 83 / 0 |

What was looked at:

- **The judge is fine.** Over 791 whole new nights its chances come true: where it said 2, 25, 45, 75 and 98 in 100, the runner got away in 7,
  25, 42, 70 and 95.
- **The bonus for open odds was far too big.** It is counted in spreads of a move's worth (0.13, when a whole night is worth 2) and paid at each of
  about a thousand moves. At 0.005 one nat more of chance paid as much as a third more getaways. The runner's odds opened from 1.2 to 1.6 nats, it
  rolled three times as often for nothing, and was hit more. Without its roll the same weights get away on 27 nights of 100, with their odds
  sharpened on 25; the runner of the start, sharpened, on 35.
- **Nothing held the runner to what it could already do.** The guards are pulled gently towards where the run began. The runner was not, so the
  noise of learning wore down a skill that takes hundreds of right moves in a row.

What changed: the bonus is now 0.0003 for the runner and 0.001 for the guards. The runner is held to the runner of the start as the guards are to
theirs, by a pull that fades (`anchor_runner`); that runner follows the same nights with a train of thought of its own. Steps are smaller, 1.5e-4 and
5e-4, and the average that is kept is longer. [Video PreTraining](https://arxiv.org/abs/2206.11795) needed the same pull towards its trained start:
without it, practice wore the start's skills away before they could pay.

A second fault was found at the same time: the guards' running average was started from a file without a memory, so `guards.npz` and the earlier guards the
runner met had none. The guards who were learning always had theirs, and the comparison above was scored with them, so it stands. The average holds the
memory now, and a test checks the file and the earlier selves. The run started over from the same weights as before.

## A teacher who can fight, and one who would rather not be seen

What the runner had copied until then was a script that searches and never fights, so everything it knew of fighting it had found out alone. Two more
scripts play by the runner's own senses and nothing else, so whatever they do can be shown to it:

- **`fighter.js`** meets a swing just before it lands, rolls through what cannot be met, finishes whoever is off balance, and lets off its pulse, smoke or
  glue when there are too many of them.
- **`shade.js`** has the same hands, but would rather not need them. It remembers for a few seconds whom it saw or heard and which way they looked, works
  out on its own sketch where they would see it, goes round, waits, goes on tiptoe near somebody's ears, and slips into a locker while nobody looks.
  When the wait gets long it throws a coin or a ringing phone to have a guard look elsewhere, blinds a camera with its pulse, or comes up behind a
  guard who stands alone. Once somebody is after it, it fights like the other.

Against the game's own guards, 60 nights a cell, seeds that are used for nothing else:

| Script | away at setting 1 / 2 / 3 | made sure of by a guard, a minute | in somebody's sight | away and never made out |
|---|---|---|---|---|
| `fighter` | 98 / 95 / 83 | 2.7 / 3.0 / 2.3 | 21 / 24 / 35% | 0 / 0 / 0 |
| `shade` | 98 / 97 / 77 | 1.1 / 1.6 / 1.6 | 10 / 15 / 27% | 13 / 0 / 0 |

Its tools are there for a reason. Of what `shade` used in those 180 nights a coin had a guard go and look 64 times in 100, a phone 68, the pulse put out a
camera or dazzled a guard 81, glue tripped somebody 45, and smoke broke off a chase 35 (`uses.js` counts this for every runner, and
`heist_team_score.py` prints it).

**How it is taught matters more than by whom.** The script presses the buttons on a part of the nights and the runner learns to press the same. On the nights
the runner plays itself the script may also say what it would press now. When it did so at every step the runner became unsure of its own way: its moves
flickered, and it got away less (9 nights of 100 against 31). When it speaks up only while somebody is after the runner, the same lesson works:

| Runner, settings 1 to 3, 120 nights or more | away / caught / out of time |
|---|---|
| of the start | 31 / 66 / 3 |
| after 3.1 million moves with `fighter` | 43 / 56 / 1 |
| after 5.1 million | 50 / 48 / 3 |

**The quiet way needed the same care.** With `shade` as the tutor, on the runner that had learned to fight:

| What `shade` says on the nights the runner plays itself | away | what happened |
|---|---|---|
| in fights, near guards and when a tool has a use: the way, the pace and the hands | 16 | it threw coins and phones for the first time and was out of sight 83% of the time, but it was told two ways at once and lost its own |
| in fights all three; otherwise only the pace and the hands (tiptoe, throw, hide), never the way | 54, on the new rules below | it kept its way and its tools |

The last one is what the trainer does now (`whispered` in `school.py`). On top of it the runner loses 0.03 each time a guard makes sure of it and 0.0003 for
each tenth of a second in somebody's sight, where a getaway is worth 1 and being caught costs 1: small enough that no heist is better lost unseen than won seen.

## The new rules of hiding (25 December)

A guard who sees the runner get into a locker now pulls it out, a slammed locker can send a guard who lost it the wrong way, and a sleeping guard's weapon
can be taken ([the heist](heist.md)). The size and order of what either side senses and may press did not change, so every trained file still fits. The two scripts
play by them: they never hide in front of anybody, push past when the door gives, take a sleeper's weapon when their hands are empty, and `shade` slams a locker or
throws something the other way once it has shaken a guard off. Nights with nobody else at the table, 40 a cell for `shade`, 30 for `fighter`:

| Script | away at setting 1 / 2 / 3 | guards sent the wrong way, a night |
|---|---|---|
| `fighter` | 100 / 97 / 70 | - |
| `shade` | 100 / 93 / 75 | 5.5 (3 before it could slam) |

The runners, on 120 heists none of them has trained on, 40 each at settings 1 to 3, against the game's own guards:

| Runner | away / caught / out of time | in nobody's sight | made sure of, a night | hunted |
|---|---|---|---|---|
| taught by `fighter` | 47 / 49 / 4 | 71% | 9.1 | 35% of the time |
| and then by `shade`, 2.5 million moves | 54 / 43 / 3 | 76% | 10.3 | 28% |

Neither finished a heist without being made out once.

### Steady hands

A script that knows more than it shows looks like chance to whoever copies it, and the copy keeps those doubts: ten times a
second it pressed what it held for the second or third best. Sharpening its odds, without another lesson, on 240 heists
against the game's own guards at settings 1 to 3 (the runner after 5 million moves with `shade`; give or take 6):

| Heat of its odds: the way / the pace / the hands | away / caught / out of time | hits a minute |
|---|---|---|
| 1 / 1 / 1, as it learned them | 61 / 35 / 4 | 0.4 |
| 1 / 0.3 / 0.3 | 63 / 30 / 8 | 0.33 |
| 0.7 / 0.3 / 0.3, and 0.3 for the way in a fight | 68 / 24 / 8 | 0.27 |
| 0.5 / 0.3 / 0.3 | 67 / 18 / 16 | 0.21 |
| 0.3 / 0.3 / 0.3 | 53 / 17 / 30 | 0.17 |

Too sure of its way and it walks in circles until morning. So `--steady 0.7 0.3 0.3` sharpens the runner once, at the start of
a run, and from then on what the script presses is learned as odds *without* that: it may go on doubting while its fingers
don't. A weights file remembers how steady it is, so nothing is sharpened twice.

In the long run the script may also play a share of the nights with the runner's own hands (`--led 0.25`): two in three of
them against the learning guards, who learn from them like from any other. The runner learns from those only by watching.

### What more lessons brought, and where they stop

From the steady runner on, still with `shade` whispering in fights and playing some nights with the runner's hands, on 240 heists
at settings 1 to 3 against the game's own guards (give or take 5):

| Runner | away / caught / out of time | away at setting 1 / 2 / 3 |
|---|---|---|
| steady hands, nothing else | 71 / 21 / 8 | 91 / 73 / 50 |
| 6.4 million moves later (`--led 0.25`) | 78 / 19 / 3 | 96 / 80 / 59 |
| the average of its last six saves | 79 / 18 / 4 | 96 / 85 / 55 |
| and 4.8 million on where to go at a turn (`--led 0.4 --turns 5`) | 74 / 23 / 3 | 95 / 80 / 48 |
| `shade` itself, 80 heists a setting | 89 | 99 / 98 / 71 |

On the nights it is led the runner names the script's pace 97 times in 100 and its hands 98, but its way only 77: as good as always
while the script walks on, one time in seven where it turns by more than 45 degrees. That is what `--turns` dwells on. It made the
runner better at naming the turn and not better at getting away, and the numbers say why: the runner already needs *less* time for a getaway than the
script (115 to 129 seconds against 152 at setting 1). What is left between them is being made out more often (3.3 to 4.4 times
a heist against 2.7 at setting 1) and tools that do nothing: one coin in five sends somebody off, the script's one in two. So a tool now
costs the runner 0.01 in the long run, a fiftieth of a getaway over a whole heist, and the rest is for practice against guards who learn.

### Why the long run stood still, and the close look

The long run was tried three times more on the new rules, the last time from the average above. Every time both sides stood still,
on 240 heists at settings 1 to 3 (away / caught / out of time, give or take 5):

| Runner, after 3 million moves against guards who learn too | the game's own guards | the guards it started against |
|---|---|---|
| before | 79 / 18 / 4 | 65 / 34 / 1 |
| after | 75 / 20 / 4 | 58 / 37 / 5 |

So first, what does the runner lack? Lend it the script's hands for a part of the night, on the same heists:

| The script's hands | away / caught / out of time |
|---|---|
| never | 79 / 18 / 4 |
| only while somebody is after it | 86 / 11 / 3 |
| only while nobody is | 86 / 10 / 3 |

And why do lessons not close that gap? Take 119,000 moments of fights out of its own nights, and teach the runner nothing but what the script
presses there. On moments it was not taught (share of the script's choices it names):

| How it takes in the people around it | way / pace / hands | loss |
|---|---|---|
| as it was: one glance at each, added up for each of the eight ways | 73 / 99 / 92 | 1.00 |
| a second layer for each person | 79 / 99 / 92 | 0.80 |
| the same, with what is near magnified eight times | 91 / 99 / 94 | 0.48 |

More teaching does not move the first line: a blow comes from 40 units away, on a scale where 440 is one. So the runner now takes a
**close look** at each of the people in sight (`Close` in `recall.py` and `recall.js`, 7,000 weights): two small layers for each person, turned towards each
of the eight ways, their near distances and short times magnified. It gets nothing it did not get before; the senses are the same. Its last layer starts at
nothing, so an older runner plays exactly as it did until it has learned something there. While nobody is about it brings little: there the script's way hangs
on what it remembers.

After 7 million moves of lessons with it (the average of the last eight saves, 240 heists a row, give or take 5):

| Runner | the game's own guards | the guards that had learned | hits a minute |
|---|---|---|---|
| before | 78 / 19 / 3 | 65 / 34 / 1 | 0.31 |
| with the close look | 80 / 16 / 4 | 70 / 26 / 3 | 0.23 |

A small gain. One more idea was measured before teaching it. In quiet moments the script tells the runner how fast to go and what to do with its
hands, but not where to go when it waits, steps back, slips into a locker or comes up behind somebody. Lend the runner those moves alone, and it is
chased a third less but runs out of time in 13 heists of 100 instead of 3, and gets away in 73: waiting only pays together with the script's own
way round. So that is not taught by itself.

### How much of a learning step is luck

From this better start the long run went downhill again: against the guards it learned with, 54 getaways in 100, then 47, then 41 after 2.2 million
moves. So the learning itself was measured. Hold runner and guards still, cut half a million moves of play into 120 pieces, work out the learning step
from each piece apart, and see how far the pieces agree. From that follows how well one whole update (16,384 moves) points the way that endless
play would show (1: exactly, 0: not at all):

| What the step is made from | how well one update points the right way |
|---|---|
| the runner's own gains and losses | 0.07 to 0.08 |
| what the script would have pressed | 0.33 to 0.50 |

A step from its own gains is nearly all luck: it would take a few million moves to make one good one. What little there is to learn sits in the quiet
moments; in the fights (one moment in eight) none could be made out. At the usual size, such steps carry the runner about at random, and they undo what the lessons
taught. That is why the long runs stood still, and it follows that:

- while the runner has lessons, its own gains count for little (`--own-gains 0.15`), and the steps shrink towards the end (`--lr-end 0.1`);
- in the long run the steps are much smaller, and many late saves are averaged.

It was enough.

### The long run that worked

30 million moves, 5 hours of learning on four cores (about 1,750 moves a second), on 25 December. It started from the runner with the close look, after one more round of
lessons in its fights, and from the guards that every earlier try had started from.

**What was different.** Every moment is gone over once instead of three times, and the runner's step is a sixth of what it was
(`--passes 1 --lr-runner 1e-4`), so nearly twice as many heists fit into an hour and no single one of them pushes the runner far. The script keeps speaking up
with a small weight (`--tutor shade --tutor-worth 0.2`), and what is kept is an average over the last hundred updates.

Same 360 heists a cell, settings 1 to 3, away / caught / out of time:

| Runner | the game's own guards | the guards it started against |
|---|---|---|
| of the start | 80 / 17 / 3 | 70 / 26 / 4 |
| 5 million moves | 92 / 6 / 3 | 83 / 15 / 3 |
| 20 million | 92 / 1 / 8 | 88 / 9 / 3 |
| 30 million | **96 / 3 / 1** | **92 / 3 / 4** |

(The first two rows are 240 heists each.)

**Two things were changed on the way**, both between saves, so the run went on from where it was:

- At 14.8 million moves being made out became dearer: 0.08 instead of 0.03 each time, and twice as much for the time spent in somebody's sight. Getting away is worth 2, so it never outweighs
  that. It did little: the runner was made out 7.7 times a heist before and 7.1 after. It fights its way out of trouble rather than avoiding it.
- By 20 million moves it had almost given up coins and phones (0.3 a heist while training): when it wins by fighting, a thing that costs a moment and seldom pays at once goes first. From
  21.1 million on the script was heard on the hands alone (`--tutor-hands true`), no longer on the way or the pace, and a tool cost
  0.004 instead of 0.01. By the end it threw 5 coins and rang a phone nearly once a heist, and won more, not less.

**On the last heists.** Kept for this table only: 250 a cell, 50 at each of the settings 1 to 5. `swarm` (everybody straight at the runner) and `posts` (a guard in every doorway and way out) never
played in training.

| Runner | the game's own guards | the guards that learned beside it | the hand-written plan | `swarm` | `posts` |
|---|---|---|---|---|---|
| before the long run | 56 / 41 / 3 | 46 / 54 / 1 | 56 / 41 / 3 | 55 / 43 / 2 | 66 / 30 / 4 |
| **after it** | **85 / 11 / 4** | **74 / 21 / 5** | **88 / 7 / 5** | **78 / 17 / 4** | **89 / 7 / 4** |
| the script it had lessons from (150 heists) | 67 / 32 / 1 | 57 / 41 / 2 | 70 / 24 / 6 | | |
| `careful` (150) | 15 / 85 / 0 | 9 / 91 / 0 | 11 / 89 / 0 | | |
| `rusher` (150) | 9 / 91 / 0 | 7 / 93 / 0 | 10 / 90 / 0 | | |

Getaways of 100 by setting, 50 heists each:

| | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|
| before, the game's own guards | 96 | 86 | 58 | 32 | 8 |
| after, the game's own guards | 96 | 96 | 94 | 84 | 56 |
| before, the guards that learned | 94 | 76 | 46 | 10 | 2 |
| after, the guards that learned | 96 | 98 | 84 | 58 | 34 |

It is well past the script that taught it, so the rest it found out by itself.

**How it plays** (settings 1 to 5, against the guards that learned). Nobody sees it for 68% of a heist, and its longest stretch unseen is 31 seconds. It
is made out 9.4 times and gets out without ever being made out in 1 heist of 100. So it isn't a ghost: it gets seen, and then it copes. It stands still for 1% of the time,
2 seconds at most, and hides once in five heists. How often it uses each thing, and how often that changes something:

| | coin | phone | door slammed | pulse | smoke | glue | shot | takedown |
|---|---|---|---|---|---|---|---|---|
| times a heist | 4.9 | 0.8 | 1.1 | 1.4 | 0.7 | 1.2 | 1.2 | 2.9 |
| good for something | 28% | 75% | 25% | 66% | 34% | 40% | 66% | |

It takes a sleeping guard's weapon in nine heists of ten.

**The guards learned next to nothing.** The same measure as above, on 80 pieces of play: how well one update points the right way can't be told from nothing for them, whether they are paid
for what happens in the next second or over the whole night. Four or five of them are asked now and then, and most of what happens to them is the runner's doing. Against
the finished runner the guards of the end let 74 of 100 get away and the guards of the start 80, which 250 heists can't tell apart with
any certainty. They were good to begin with: the runner from before the long run got away from them in 47 of 100, and from the game's own guards in 56.

**Looking for weak spots.** Afterwards each side got 3 million moves of practice against the finished other side alone, which stood still. New guards who did nothing but study
this runner hold it to 74 getaways of 100, as before (they learn little from their own nights, so this is a weak test). A new runner who did nothing but study these
guards gets away from them in 72, as before. So neither side hangs on a trick that a little practice finds.

**What its memory is worth now.** The finished runner in buildings of setting 1 that it never saw, with nobody in them, 120 nights a line, same measure as [in the design](#the-runner-that-finds-its-own-way):

| | Away | Seconds | Way to a vault it had seen, over the shortest | Way to an exit |
|---|---|---|---|---|
| Memory kept | 97% | 102 | 1.3 | 1.5 |
| Wiped once, at the last key | 97% | 120 | 2.0 | 1.6 |
| Wiped once, at the vault | 93% | 120 | 1.3 | 2.0 |
| Wiped every 20 seconds | 94% | 133 | 1.4 | 2.2 |
| Wiped every second | 54% | 364 | 2.5 | 4.9 |

It walks almost straight back to what it has passed, and a wipe at the wrong moment makes that walk half as long again. With no memory at all it is lost. And it no longer gets stuck with
its memory kept, as it did in the first table (81% then). In heists at setting 2, with the game's own guards around, a wipe
at the last key costs no getaways either (96% against 94% with its memory kept), but its walk to a vault it had seen is 3.9 times the shortest instead of 1.9. Wiped every second it gets away in 49%.

## Run it

```
python scripts/heist_team_school.py --out runs/school --minutes 60 --tutor explorer --watch 3e6 --tutor-for 5e6 --led 0.25   # the runner learns to find its way
python scripts/heist_team_school.py --out runs/fights --start runs/school/runner.npz --tutor fighter --watch 2e6 --whisper fights --hard true --led 0.25 --tutor-for 10e6 --level 6.5   # it learns to fight; `--tutor shade` for the quiet way
python scripts/heist_team_finds.py runs/school/state.pt --rungs 3.0       # how well, in buildings it never saw
python scripts/heist_team_finds.py runs/school/state.pt --rungs 3.0 --players kept --loose 1 --nights 12 --out nights.json
node web/arcade/src/heist/rl/team/film.mjs out.mp4 nights.json --night 3   # a film: the game beside what it has seen so far
python scripts/heist_team_teach.py --out runs/taught.npz                  # the guards copy the hand-written rule
python scripts/heist_team_train.py --pick both --runner-from runs/school/runner.npz --guards-from runs/taught.npz
python scripts/heist_team_train.py ... --tutor shade --tutor-for 10e6      # the same, with the script still speaking up in fights and about tools for the first 10 million moves
python scripts/heist_team_train.py ... --tutor shade --led 0.25 --steady 0.7 0.3 0.3   # and playing a quarter of the nights with the runner's hands; a runner with a surer hand than its lessons
python scripts/heist_team_train.py --pick both --tutor shade --tutor-worth 0.2 --tutor-for 20e6 --steady 0.7 0.3 0.3 --passes 1 --passes-guards 2 --judge-passes 1 --lr-runner 1e-4 --lr-guards 2e-4 --anchor-runner 0.01 --difficulty 1 5 --quiet 0.06 --outside 0.4 --decisions 30e6 ...   # the long run that worked; its last third with `--tutor-hands true --tutor-worth 0.12 --tutor-for 40e6`
python scripts/heist_team_train.py ... --learn runner --against file:guards.npz --decisions 3e6   # practice against one opponent who stands still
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
- **Attention networks for the guards:** a plain network matched attention at a fifth of the cost in a comparable card game. [2607.06854] Since the review each guard has a small recurrent memory, see above.
- **World models, large models, evolution alone:** far beyond four cores.
- **Muon and other new optimisers:** thin evidence for small networks learning from noisy rewards.
