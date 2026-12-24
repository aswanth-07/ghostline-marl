---
title: The heist
updated: 2026-12-23
status: active
---

# The heist

The browser game at the site's front page. Slip into a building, find the keys, open the vault and get out.
People work there, and they have an evening of their own. It lives in `web/arcade/src/heist` and shares nothing with
the released `GhostlineEnv-v1` rules, which stay as published.

## Playing

| | Keyboard and mouse | Gamepad | Touch |
|---|---|---|---|
| Move | `WASD` or arrows | left stick | thumb on the left half |
| Sneak | hold `Shift` | hold a trigger, or tilt gently | small tilt |
| Dash, slip a blow | `Space` | A | Dash |
| Use, take, hide | hold `E` | X | Use |
| Throw or place a tool | `Q` or click | B or right trigger | Tool |
| Next tool | `X`, wheel, `1` to `3` | Y | tap the tool |
| Floor plan | `Tab` | View | Map |
| Pause | `Esc` | Menu | Pause |

Tools are a coin people go and look at, a phone that rings a moment later, and a pulse that kills lamps, cameras and drones.

A few things worth knowing:

- Light matters more than distance. In a dark room a guard can walk right past you.
- Sneaking while you work on a vault takes 1.7 times as long and is nearly silent. Once they know you are there it takes twice as long.
- Running about adds up. Three loud things in a short while and somebody reports it, even if nobody saw you.
- One missing key is odd. A missing key and a stranger is an alarm.
- An alarm calms down after 10 to 12 quiet seconds, until the vault is open.

## Difficulty

One slider from 1.0 to 6.0 in steps of 0.1. Every rule that gets harder reads its own curve through `dial()` in
`contract.js`, and whole things (a guard, a key) come and go by seeded chance, so no value is a cliff. The number of people
in a building hardly changes. What changes is how far they see, how fast they react, how they talk to each other and how long they look.

`node web/arcade/dev/measure.mjs --level gen --n 40` plays whole nights with four scripted players and prints how often each
gets out. Use it after any change to `sim/tuning.js`.

## Buildings

`generateLevel(seed, difficulty, theme)` returns plain data: walls as closed loops at any angle, rooms, doors, furniture,
lamps, and the spots people have a reason to visit. No tiles. There are six styles (skyline, neon, greenhouse, cryo,
foundry, core), each with several floor plans, and three nights in four have something going on: builders, a party, a power
fault, cleaning, a delivery or a late shift. The seed picks the style unless you name one.

`freshSeed(random, recent)` picks a seed whose building differs from the last few, so the dice never deal the same place twice in a row.
`HEIST=$PWD/web/arcade/src/heist/ node web/arcade/dev/plan.mjs out.png '42:3,43:3:cryo'` draws floor plans.

## Links

- `/?b=3.0-00005A` opens one building at one difficulty. Add `&watch=1` to watch an agent there,
  and `&fps=1` to see how smooth it runs (also in `ghostline.frames`; `ghostline.meter.clear()` starts over).
- Links made for the earlier studio (`map`, `level`, `seed`, `mode`, `layout`, `embed`, `autoplay`, `debug`) open it at `classic.html`,
  where the released policy and the benchmark layouts still run.

## How the code is laid out

| Folder | What it does | May import |
|---|---|---|
| `contract.js` | units, the clock, the dial, seeded random numbers, the shape of a level, event and pose names | nothing |
| `level/` | buildings | the contract |
| `sim/` | rules and people: one 1/60 s tick per `step(input)`, no clock, no `Math.random` | the contract |
| `art/`, `render/` | pixel art drawn in code, light, sight, weather | the contract |
| `audio/` | sound and music made at run time, in an audio worklet | the contract |
| `rl/` | the training environment and the agents you can watch | the contract; `source.js` loads the game |
| `shell/` | loop, input, menus, display | all of them, through `parts.js` alone |

The same level, options and inputs give the same night to the bit. `sim.snapshot()` and `sim.restore()` copy a night at any moment.

The menus are painted on the canvas. `shell/dom.js` lays a real, invisible control over each one, so the keyboard, touch and
screen readers get ordinary buttons and a range input. `App` in `shell/app.js` never touches the page, which is why whole
runs can be tested and filmed in Node.

## Training

`rl/env.js` steps the real rules ten decisions a second with 9 moves, 3 paces and 5 things to do with your hands. An agent
senses only what a player could know. `rl/tasks.js` orders the work from crossing an empty room to the hardest heist.
`node web/arcade/src/heist/rl/check.mjs` tests what the environment promises, such as equal runs for equal seeds and no leaks of
hidden people. Watch mode runs the same code, so an agent plays on the page the way it was trained.

## Tests, films and pictures

```bash
node --test web/arcade/tests/*.test.js                                # everything, heist and classic
node --test web/arcade/tests/heist-*.test.js                          # only the heist
node web/arcade/tools/film.mjs out.mp4 script.mjs 1280 720 60         # a film of the game with its sound, no browser
node web/arcade/tools/share-card.mjs web/arcade/public/og.png         # the picture links show
```

The films and the picture need `@napi-rs/canvas` in a folder named by `GHOSTLINE_CANVAS`; films also need ffmpeg.
The game's first load may weigh 256 KiB gzip; it is about 238. Sound (47 KiB) loads at the first press, and the agents (`rl/`, 20 KiB, `shell/mind.js`) in a file of their own right after the title shows. Without that file you can still play.
