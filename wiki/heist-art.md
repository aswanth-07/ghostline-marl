---
title: How the heist looks
updated: 2026-12-23
status: active
---

# How the heist looks

A moonlit heist. Cold blue night falls in from the upper left, people have left warm lamps on, and the runner is the one
pale figure between the two. Everything is drawn by code in `web/arcade/src/heist/art` and lit by
`web/arcade/src/heist/render`. There are no image files.

## Rules

**One pixel is one pixel.** One art pixel is one unit of the world. The camera zooms by whole numbers only and nothing is
smoothed, so a pixel is the same size on a coat, a floor and a spark. Things turn by being drawn again at the new angle, never by turning a picture.

**Five tones.** Every material is a ramp of five: line, shade, base, light, glint. The hue turns as it brightens, from the
building's shadow colour toward its lamp colour. Shade is never the base with black over it. Dithering is for light
falling off and for rough floors, never for skin or cloth.

**One light.** The key light is high, to the left. Shadows fall right and down by a fixed amount per unit of height, for a mug and for a wall.
Lamps add to it and are blocked by walls and shut doors. Darkness is the theme's `ambient` colour, not black, so a dark room can still be read.

**Outlines come from the thing itself.** The edge of each part is that part's own darkest tone. There is no black line around everything.
The runner and anyone you can see show as an outline when furniture is in front of them.

**Shape first, then colour.** Fill a person in with one flat colour and you should still know who it is.

| Who | Shape | Colour |
|---|---|---|
| Runner | pointed hood, long scarf | moon white; the scarf is mint unseen, amber noticed, red hunted |
| Guard | uniform and cap, in four builds: the regular, the heavy in a bright vest, the tall one in a beret and long coat, the quick one with a bun | cobalt and gold |
| Captain | beret, big shoulder boards, cape | crimson |
| Sentry | round helmet with a crest, bulky, pack | grey and orange |
| Cleaner | headscarf, mop | green, yellow, pink |
| Worker | no hat, everyday clothes | muted, and different on each person |
| Hound, drone | low on four legs; hovering above its shadow | dark metal and small lights |

**Mint, amber and red mean something.** Mint: you are safe, or this is for you. Amber: somebody wonders. Red: somebody knows, or this will hurt.
Furniture and floors use them only for small lights.

## Moving

People are small jointed puppets in `art/puppet.js`, posed by functions in `art/poses.js` and drawn in sixteen directions, then kept.
A step is planted by the distance walked, so feet do not slide. A pose has one clear idea and reaches it early: the lean is there in the first third, and the rest is follow-through.
Cloth lags behind the body.

**A blow is seen three times.** On the floor before it lands, filling toward its edge, with a wedge for a swing, a lane for a thrust or a leap and a line for a dart.
On the body, where each kind has its own wind-up. And as a ring that closes on the runner, which is the moment to dash. `render/blows.js` holds all of it.
A dart in flight has a blue tail and a shadow. Blue is for being slowed, red is for losing a heart. A new kind of blow needs one line in `KINDS`, and a test fails without it.

**Nobody lies standing up.** Somebody knocked out falls over backwards and stays as they fell: `tip` in a pose turns the whole puppet over, light and all, so one lying pose serves every direction and every build. They are hauled head first and sit up holding their head.

**People use the furniture.** Somebody resting is drawn on the seat (`SEATS` in `render/index.js` says where each kind is sat on) while the game keeps them standing beside it, so nothing about play changes.

**Nothing covers what matters.** Speech, prompts and marks look for a free place in a fixed order, and none may stand on the runner or on the mark of a coming blow. If there is no room, words give way.

**The vault shows its nerves.** A half-round dial climbs from green to red while it is forced and flashes once it has called for help.
**A vent is one move.** The grating drops open, the runner leaps and dives in head first, hauls themselves arm over arm along a duct cut open like a doll's house, and climbs out into a crouch while the far grating falls shut. The rules only slide a point from one grating to the other in a set time. All of this is drawn over that in `render/duct.js`, from the game's own clock, so it changes nothing about how long a vent takes. Inside, the runner sees only what the far grating shows.

**A way out looks like one, and leaving is a scene.** Every exit is a steel doorway with a lamp for each key and a running man over it, green when it will open. The rules end the night at a touch, and nothing about that has changed. What comes after is a picture only: `render/getaway.js` plays it over the finished night, and no agent is shown any of it. A close-up of the lock shows each key going in, they turn together, the bolts draw back and the doors burst. Then a ride: a car, a bike, a truck, a glider, a zip line, a pod, a sled or a drone, by the kind of exit. The doors slam before whoever was behind the runner gets there. Guards close behind make it quicker. The kinds are in `art/ways.js`, the rides in `art/rides.js` and their sounds under `ride/` in `audio/foley.js`. A new kind of exit needs one line in `WAYS`, and a test fails without it.

## Six buildings

| Style | Night | Lamps | Made of | Moves |
|---|---|---|---|---|
| skyline | deep blue over a city | tungsten | walnut, marble, brass | traffic in the streets below |
| neon | violet, rain | pink and cyan signs | wet tile, dark carpet | rain, traffic, the dance floor |
| greenhouse | green dusk | pale yellow grow lamps | limestone, terracotta, leaves | fireflies |
| cryo | bright blue | white | ice, pale tile | snow |
| foundry | dark red | orange, from below | brick, iron | embers, the furnace |
| core | near black violet | ivory | obsidian, ivory, gold | a shaft with no floor outside |

Change a building in `art/themes.js`. Each ramp is one line of five colours.

## Adding something

- **Furniture:** a painter in `art/props.js`, `art/furnish.js` or `art/things.js`, built from the solids in `art/model.js`. It faces local +y. A test fails if a kind from the maps has no drawing.
- **A floor:** a function in `art/floors.js` that returns a tone for a spot. Follow the room, not the screen, and break any repeat you can see from across the room.
- **A person:** a design in `art/cast.js`. Try it as a black shape beside the others before choosing colours.
- **A pose:** a function of time from 0 to 1 in `art/poses.js`. The tests draw every pose for every person in several directions and fail on an empty or cut-off picture.

## Cost

Buildings are worked out over a few frames and painted in tiles when first seen. People are drawn once for each pose, direction and frame, then reused.
Lamps are worked out again only when a door or a switch changes, a few milliseconds a frame. Lamps at rest are put together once for each tile and drawn with it; one that fades is drawn by itself until it rests. The dark is worked out at half size, and the torches a building needs are made before anybody uses them. `reducedMotion` stills the camera, the pulses and the flashes.

## Watching the agent

Its view is drawn from the numbers it is given and nothing else (`render/senses.js`). What it cannot see is dark, people it sees are framed, people it remembers fade, and sounds are arcs.
If the numbers do not hold something, the picture does not show it.
