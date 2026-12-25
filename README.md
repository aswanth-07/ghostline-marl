# Ghostline

A pixel-art heist against people who work together to stop you. Slip into a building, find the keys, open the vault and get out, while guards who see, hear and talk to each other work out where you are. Roll through their blows, hit back while they are off balance, take their weapons, and lose them in smoke.

This repository is where Ghostline becomes a multi-agent game: one runner against a team of guards, each with a mind of its own.

- **Built and playable:** the heist, with the rebuilt dodge, guards who carry their weight, and weapons on both sides. On the page the guards follow their script.
- **On the page, learned by playing:** Scout, a runner who explores with a memory of its own and is told nothing about where things are, and guards who each decide for themselves. *Watch and more* on the title puts them against each other, or against you. Both come from the end of the long run, 30 million moves against each other.
- **The guards of *Play* follow their script.** The guards who decide for themselves gained almost nothing from the long run, so they are there to pick, not the usual ones.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Python](https://img.shields.io/badge/Python-3.12–3.14-blue.svg)](pyproject.toml)

## Play it

```bash
git clone https://github.com/aswanth-07/ghostline-marl.git
cd ghostline-marl
node web/arcade/build.mjs --serve      # then open http://localhost:8080
```

It needs only Node 18 or newer. Play with a keyboard and mouse, a gamepad or a touch screen, or watch an agent play and take over whenever you like. One slider sets the difficulty from 1.0 to 6.0, and every seed deals another building in one of six styles. [The heist](wiki/heist.md) has the controls and the rules.

## The guards' minds

People in these buildings have an evening of their own: rounds, coffee, gossip, a dog to walk. That stays. Once something is wrong, each guard, door sentry and captain becomes an agent that decides what to do next.

- **One question at a time.** Ten times a second, at most one guard on alert is asked. The others already know what their mates chose, so they can split up instead of all running to the same place.
- **Thirty-four choices.** Carry on as they would have, call it in, chase straight or from either side, keep away from a stun gun, fetch a dropped weapon, stop and listen, go to where you were or to where you are heading, take a room, open a locker, hold a doorway, a way out, the vault or a key.
- **Only what that guard could know.** What they saw and heard, and what came over the radio while their own radio worked. Pick a guard's pocket and they are on their own. A test scrambles everything a guard cannot know and checks that not one number they are shown changes.
- **Carrying on is the scripted guard, exactly.** A team that always carries on plays the same night as the scripted game, to the bit, so any difference comes from the choices.

[Many minds](wiki/heist-team.md) explains the design and how to write a team of your own. The code is in [`web/arcade/src/heist/rl/team`](web/arcade/src/heist/rl/team).

## What is measured, and what is not

| | Status |
|---|---|
| The earlier trained runner against scripted guards | Before the new fights, on 50 buildings it never trained on, at each difficulty: gets away in 98%, 90%, 62% and 38% of nights at 2, 3, 4 and 5. With the new fights and no new practice: 98%, 86%, 72% and 40% on 50 other buildings. It never strikes, because it learned before there were weapons |
| Guards choosing by a simple hand-written rule | A first look only, at difficulty 3. A scripted runner who hides and runs gets away in 27% of 60 nights instead of 63%, one who fights back in 43% instead of 80%, and the trained runner in 74% of 50 instead of 86%. Many nights end with the clock, so this team guards well but is not yet fun to play against |
| The finished pair, on the page | On 250 buildings nobody trained on, 50 at each setting from 1 to 5: Scout gets away in 96%, 96%, 94%, 84% and 56% of nights from the scripted guards, and in 96%, 98%, 84%, 58% and 34% from the guards that learned beside it. Before the long run it was 56% and 46% over all five; now it is 85% and 74%. Our own count of the page's files, 30 other buildings a setting: 100%, 100%, 93%, 73% and 60%, and 100%, 97%, 87%, 43% and 40%; 12 of those 300 nights ended by the clock. With 30 nights a number can be off by 18 either way |
| How Scout plays | It is no ghost. It is spotted about six times a night, swings about 50 times, and hides once in four nights. [How it learned](wiki/heist-training.md#the-long-run-that-worked) |
| How hard or how much fun it is for people | Not studied |

## Train an agent

```bash
python -m pip install --constraint requirements.lock -e .
python scripts/heist_quickstart.py            # look, act, train for a minute, score, export
node web/arcade/src/heist/rl/check.mjs        # what the environment promises, tested on the real rules
```

The rules live once, in JavaScript. Python starts Node processes that step many games and exchanges packed arrays with them; the learner is plain NumPy. An agent trained this way runs in the browser on the same senses, buttons and rules. The [environment guide](src/ghostline/heist/README.md) covers the interface and the ladder of lessons.

## Everything that came before is still here

| | What it is | Where |
|---|---|---|
| **The heist** | The game above | [`web/arcade/src/heist`](web/arcade/src/heist), [guide](wiki/heist.md) |
| **Levels** | The first Ghostline: six levels, a Python game and `GhostlineEnv-v1`. Its released policy escaped 89.6% of 500 held-out missions on level 6 | `ghostline play`, [results and evidence](https://github.com/aswanth-07/ghostline#policy-results) |
| **Multi-agent v2** | The earlier multi-agent study on tiles: a runner with tools against up to five learned operatives, co-trained against frozen opponents. **No policy from it was ever accepted, and its final-test slices are unopened** | `ghostline co-train-v2`, [notes](wiki/multi-agent-v2.md) |

The lessons of the tile study carry over: opponents stay frozen while the other side learns, only checkpoints that win on held-out seeds join the pool, and a training-only critic never reaches a guard in play.

## Checks

```bash
node --test web/arcade/tests/*.test.js                # the browser games
python -m pip install --constraint requirements.lock -e ".[dev]"
python -m pytest -q                                   # the Python games, the environments and the evidence
```

## Documentation

- [Many minds](wiki/heist-team.md): the guards as agents, what each one knows, and the choices
- [How both sides learn](wiki/heist-training.md): the runner with a memory of its own, its school, and the trainer
- [The heist](wiki/heist.md): the game, its controls, rules and code
- [Training an agent](src/ghostline/heist/README.md): the runner's environment
- [Setup and packaging](wiki/setup.md), [architecture of the levels game](wiki/implementation.md), [browser build](wiki/web-deployment.md)
- [Contributing](CONTRIBUTING.md) and [changelog](CHANGELOG.md)

## Assets and license

The heist's art, sound and music are made in code. The sprite atlases of the levels game were made with AI assistance and cleaned by hand; the [asset manifest](assets/licenses.json) and [asset notes](wiki/assets.md) record how.

Ghostline uses the [MIT License](LICENSE). See [third-party notices](THIRD_PARTY_NOTICES.md) for bundled dependencies and assets.
