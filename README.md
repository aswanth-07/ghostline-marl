# Ghostline

A pixel-art heist after dark. Slip into a building, find the keys, open the vault and get out, while guards who see, hear and talk to each other work out where you are.

This repository is where Ghostline becomes a multi-agent game: one runner against a team of guards who each decide for themselves. **That part is still being built and is not on this branch.** What is here is the finished single-agent game: a trained runner against guards who follow a script, ready to play, watch and train on.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Python](https://img.shields.io/badge/Python-3.12–3.14-blue.svg)](pyproject.toml)

## Play it

```bash
git clone https://github.com/aswanth-07/ghostline-marl.git
cd ghostline-marl
node web/arcade/build.mjs --serve      # then open http://localhost:8080
```

It needs only Node 18 or newer. Play with a keyboard and mouse, a gamepad or a touch screen, or watch an agent play and take over whenever you like. One slider sets the difficulty from 1.0 to 6.0, and every seed deals another building in one of six styles. [The heist](wiki/heist.md) has the controls and the rules.

![An agent looks for a key in an office tower at night](assets/screenshots/heist-watch.png)

## How strong the trained runner is

Watch mode opens with Prodigy, an agent that learned by playing. It was scored on 50 buildings at each setting that it never trained on:

| Gets away at difficulty | 1 | 2 | 3 | 4 | 5 | 6 |
|---|---:|---:|---:|---:|---:|---:|
| Prodigy, the trained runner | 100% | 98% | 90% | 62% | 38% | 18% |
| The script that taught it | 100% | 94% | 64% | 34% | 20% | 8% |

With 50 nights each, one figure can be off by 14 points either way. How hard the game is for people has not been measured. The [training notes](src/ghostline/heist/README.md) have the whole table and how it was scored.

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

## Checks

```bash
node --test web/arcade/tests/*.test.js                # the browser games
python -m pip install --constraint requirements.lock -e ".[dev]"
python -m pytest -q                                   # the Python games, the environments and the evidence
```

## Documentation

- [The heist](wiki/heist.md): the game, its controls, rules and code
- [Training an agent](src/ghostline/heist/README.md): the runner's environment
- [Setup and packaging](wiki/setup.md), [architecture of the levels game](wiki/implementation.md), [browser build](wiki/web-deployment.md)
- [Contributing](CONTRIBUTING.md) and [changelog](CHANGELOG.md)

## Assets and license

The heist's art, sound and music are made in code. The sprite atlases of the levels game were made with AI assistance and cleaned by hand; the [asset manifest](assets/licenses.json) and [asset notes](wiki/assets.md) record how.

Ghostline uses the [MIT License](LICENSE). See [third-party notices](THIRD_PARTY_NOTICES.md) for bundled dependencies and assets.
