# Web and Vercel deployment

The site is one static build of `web/arcade` with two pages. `index.html` is [the heist](heist.md), the game people land on. `classic.html` is the earlier browser studio with the released rules and policy, described below. An address made for the studio (`map`, `level`, `seed`, `mode`, `layout`, `embed`, `autoplay` or `debug` in the query) is sent on to `classic.html`. The heist may weigh 256 KiB gzip at first load and fetches its sound at the first press; the studio keeps its 200 KiB limit. Nothing of the studio, the policy included, loads with the heist.

The browser studio in `web/arcade` is a dependency-free JavaScript build that runs the released rules and policy entirely in the page. Its initial interface is under 200 KiB (about 193 KiB counting gzip-compressed HTML, JavaScript, and CSS plus the self-hosted Manrope and JetBrains Mono variable fonts). The build rejects an interface above 200 KiB and parses both output bundles before writing. Cleaned release sprite atlases load asynchronously with content-hashed immutable URLs. The earlier Pygbag build remains available locally and is described at the end of this page.

## Browser studio (`web/arcade`)

### What it is

The browser studio presents the unchanged deterministic simulation in an Architectural Noir interface powered by the project's cleaned three-quarter sprite atlases (with articulated 4-frame walking animations across all 8 directions including North/South) and analytic straight-line visibility geometry. Watch AI launches Ghostline Core (Level 6) with the Neural Policy Inspector docked on desktop screens (`>= 1180 px`), a live AI Decision Telemetry strip, and in-world Masked Entity Attention tethers. Play starts a six-sector campaign at Skyline Offices and continues at the next uncleared sector, without downloading the policy. Watch AI, Play and the AI Ghost all run the same **Tactical** heist: collect every access key in any order, let the last key open the vault and wake the building, download the vault, then escape. The Sector Browser also offers a one-click `v1 Benchmark` toggle for exact head-to-head runs against recorded `GhostlineEnv-v1` benchmark times. Visitors can press `Tab` (or tap `Map`) to open the Full Facility Blueprint Map, take control mid-run (`T`), or race a translucent hologram of the trained policy on the identical layout (`G`). AI sensor overlays — 24-ray LiDAR (`V`), strict Agent Sight Only (`O`), look-ahead waypoints, entity attention tethers, and off-screen target arrows — appear exclusively when the AI policy is active and stay hidden during human play. Browse 6 Sectors presents all six validation contracts plus a procedural seed generator:

| Sector | Facility | Level | Seed | Recorded v1 run | Tactical AI run |
|---|---|---:|---:|---|---|
| 01 | Skyline Offices | 1 | 1,000,001 | success, 19.2 s | success, 24.1 s |
| 02 | Signal Concourse (`neon`) | 2 | 1,008,017 | success, 17.4 s | success, 45.7 s |
| 03 | Botanical Lab (`greenhouse`) | 3 | 1,016,006 | success, 23.4 s | success, 50.1 s |
| 04 | Cryo Vault | 4 | 1,024,014 | success, 25.5 s | success, 83.8 s |
| 05 | Ember Foundry | 5 | 1,032,013 | success, 28.8 s | success, 107.0 s |
| 06 | Ghostline Core | 6 | 1,040,011 | success, 29.9 s | success, 151.5 s |

The contracts come from the validation seed namespace. `scripts/select_web_showcase.py` runs the ONNX policy over validation seeds for one level and prints each outcome; the sectors were chosen from those runs. A separate Random facility section generates a facility at any level. The agent is not guaranteed to succeed there, and the page says so.

The Tactical column is the same policy on each sector's signature heist. It was never trained on these layouts. A time appears on a sector card only when that run extracted, and a test replays all six through the browser session and requires each to match. Human challenge comes first, so a sector may ship without an AI record. `node web/arcade/tools/tactical-eval.mjs --seeds 20` runs the policy headless on the six sectors plus 20 other seeds per level. It extracts on 114 of 120: every seed on Levels 1 and 2, 19 of 20 on Levels 3 and 4, and 18 of 20 on Levels 5 and 6, averaging 7.8 detections and 0.5 lost integrity. With `--v1` the same seeds give 119 of 120 on the benchmark layouts, and the six sectors reproduce their recorded times.

### The Tactical heist

Each sector is one recognisable building (`src/game/facilities.js`). The signature seed always produces the hand-placed version. Any other seed stretches, mirrors and re-cuts the same building, moves its keys, cover, patrols and cameras, and produces a different floor plan.

| Sector | Building | Keys | Guards | Cameras | Pulses | Drone at | Starred key, for 12 s | Par |
|---|---|---:|---:|---:|---:|---:|---|---:|
| Skyline Offices | Twin towers joined by skybridges, exit by helipad from the gap or the far stair | 1 | 1 | 1 | 1 | none | none | 40 s |
| Signal Concourse | Broadcast rings around a transmitter vault, with two outer feeds | 2 | 2 | 2 | 1 | none | Every camera goes dark | 58 s |
| Botanical Lab | Glasshouse petals around a seed vault | 3 | 3 | 3 | 2 | none | Nearby guards cannot use radio | 75 s |
| Cryo Vault | A snowflake of cold stores with side barbs and back passages | 4 | 4 | 4 | 2 | 90 trace | The response drone cannot launch | 98 s |
| Ember Foundry | Meshing gears, a smelter and loading bays linked at the back | 4 | 6 | 4 | 2 | 84 trace | The freight crossing goes unwatched | 120 s |
| Ghostline Core | Four wings around an octagonal vault, 112 by 64 tiles | 4 | 7 | 4 | 2 | 74 trace | Cameras stop sending guards and radios jam | 135 s |

Rules that differ from the v1 benchmark:

- The vault stays locked until every key is linked. The last key raises the alarm once. Backup leaves after 6 seconds when the runner was never seen, after 3 seconds for one or two sightings, and at once for three or more. One guard heads for the vault, and from Level 4 a second covers the way out. Starred key effects never cancel this alarm.
- Downloads continue while guards give chase. Leaving the ring keeps the progress made.
- An empty dash stays unavailable until it recovers to 35%. A hit empties it. Dash noise carries further in deeper sectors.
- A steady chase is slower than a walk. From Level 3 a guard with a clear view inside 145 px warns for 0.45 seconds, then sprints faster than a walk (up to 126% in Core) for 1.4 seconds and needs 4.5 seconds to recover. Turning a corner or using a pulse cancels it.
- Guards search the place where the runner was last seen and never track through walls. From Level 4 interceptors head for a point between that report and the next objective. Full trace adds one more search response.
- Pushing straight into a single-tile wall lip slides the runner past it, for people and the policy alike.

Every accepted layout passes the same checks: all floor is reachable, spawn and exit are outside every camera sweep, each key and the vault have at least two approaches outside every sweep, patrol posts are clear, and every sector keeps a second escape route after the first is walled off. Large rooms and exits carry loose cover: on the signature maps a runner five tiles from a guard averages under 4.5 steps to break its sight, and under 5 in the exit room. A seed that fails is redrawn deterministically up to eight times, then falls back to the signature map. `node web/arcade/tools/heist-check.mjs 10000` audits 10,000 layouts across all six sectors: every one passes, all 10,000 floor plans are different, 235 needed a redraw and none fell back.

The same tool scripts four strategies that know the whole map and ignore every guard. They compare rules and resources and say nothing about how often people win. Over 40 Core layouts, walking escapes 0 times, holding dash 22, spending pulses on the first keys 29, and saving them for the last key and the vault 30.

Themes, lighting, sprites, particles and sound are presentation only. They never enter the simulation or the observation.

### How the port is kept exact

`web/arcade/src/core` re-implements the parts of the Python package the game depends on:

- `pcg64.js`: numpy's `SeedSequence`, `PCG64` and the `Generator` methods the level generator calls (`integers`, `random`, `uniform`, `shuffle`), including numpy's buffered 32-bit draws and Lemire bounded integers.
- `pymath.js`: CPython 3.13 `math.hypot` (its own correctly rounded vector norm, not the platform `hypot`), Python float floor division and modulo, and round-half-even.
- `generation.js`, `simulation.js` and `observation.js`: line-for-line ports of `generation.py`, `simulation.py` and `GhostlineEnv._observation`, including the environment's step semantics. Masked actions keep only their movement, the mask is checked once per decision, the sticky objective terminal is updated at reset and at each 6-tick decision boundary, and presentation reads it through a non-mutating accessor.
- `policy.js`: the forward pass of `models/ghostline-policy.onnx` (three convolutions, MLP encoders, masked attention pooling, LayerNorm, a 384-unit GRU with the ONNX `z, r, h` gate order and `linear_before_reset`, and the actor and critic heads).

numpy float32 arithmetic is reproduced with `Math.fround`. For addition, subtraction, multiplication, division and square root, computing in double precision and rounding once to float32 gives the correctly rounded float32 result. Promotion follows numpy 2 (NEP 50): a float32 array multiplied by a Python float stays float32, but multiplied by a numpy float64 scalar it becomes float64. `_segment_navigable` iterates `np.arange`, so its samples are float64, and the port matches that.

`scripts/export_web_parity.py` records what the Python package does, and `node --test web/arcade/tests/*.test.js` checks the port against it:

| Check | Coverage |
|---|---|
| RNG streams | SeedSequence states and mixed `integers`, `random`, `uniform` and `shuffle` streams, bit-identical |
| `math.hypot` | 1,000 random pairs, bit-identical |
| Generated levels | 720 levels (120 seeds at each level), identical canonical digests |
| Policy episodes | 25 episodes, 6,256 decisions: identical observation bytes and simulation state after every decision |
| Human-style episodes | 19 episodes, 103,946 ticks of held random inputs: identical state digests |
| Policy forward pass | 6,256 of 6,256 actions equal to ONNX Runtime; largest logit difference 2.1e-5 |
| Closed loop | the browser session loop, fed uneven frame times, reproduces every sector's recorded action sequence and duration |

Canonical states record angles that pass through `sin`, `cos` or `atan2` at float32 precision. Neither the Windows C runtime nor V8's fdlibm port is correctly rounded for these functions, so they disagree in the last bit of a double for a few percent of inputs (the test prints the rate). CPython on another operating system or CPU shows the same kind of difference. The rules consume these values only through float32 casts and coarse thresholds, and the episode replays above show no divergence.

### Inference in the page

The build repacks the ONNX initializers into one little-endian float32 file (1,452,839 parameters, 5.8 MB) without changing any value, after checking that the model metadata carries the released environment fingerprint. The page fetches it at low priority only when Watch, Let AI play, or a watch deep link requests inference. Human play and the title make no policy request. Download progress, retry, and a human-play fallback remain available while loading. A download with no progress for 30 seconds fails with recovery guidance.

A Web Worker runs the network; the page falls back to in-page inference when a worker cannot start. At each decision boundary the simulation holds until the decision arrives, so frame timing cannot change what the policy does. A failed or unresponsive worker releases pending requests. Retrying after a worker fails during a run starts that AI mission again, preserving a fresh recurrent state. Switching scenes or controllers fences late replies from the retired session.

Mission events and objectives appear by default. Inspect AI opens the policy's actual 15x15 local observation and current action, with inference latency. A disclosure shows direction probabilities, the critic's value estimate, and the 384 recurrent memory values. The optional world overlay adds the 24 sensor rays and look-ahead waypoint. These outputs are labeled as measurements, rather than explanations of the policy's reasoning. Inspection pauses the mission on phones and sits beside the live world on larger screens.

How the AI works is addressable at `/#research`. It presents the held-out results, intervals, behavior-cloning and Dataset Aggregation training, the rejected reinforcement-learning pilot, and links to the evidence and known limits.

### Rendering, visibility optics, sound and input

- The viewport renders at native device pixel ratio (up to 2×) with sub-tick actor interpolation, smooth critically damped camera follow, gentle desktop cursor lookahead, and scroll-wheel tactical zoom.
- Terrain renders at 2× resolution (64 px per tile) in chunks around the camera, with a bounded cache, and uses room-role floor materials (carpets, raised server grating, ceramic lab tiles, bolted vault steel, floor vents, cable conduits), beveled three-quarter walls with glazed partitions and wall sconces, animated pneumatic doors, and the cleaned environment-atlas props inside their exact collision footprints. Runners, guards, cameras, and response drones render from the cleaned character and diagonal-locomotion release atlases.
- `visibility.js` merges contiguous wall and blocking-prop boundaries into minimal axis-aligned segments once per facility and computes corner-aware analytic ray-segment intersections. Both guard/camera vision cones and the runner's 360-degree visibility polygon project straight-line shadow edges that slide cleanly around walls, consoles, and doorways over a bright, readable explored-memory veil rather than stepping along tile squares.
- `tactical.js` extends the published simulation for the heist without modifying `core/`. `createMission` is the only way a mission is built, so people, Watch AI, the ghost worker and the title share one set of rules. Guards take distinct routes, start spread out, and glance left and right at each post. Cameras ease across a stored arc, hold at each end, and freeze briefly when they first notice the runner; a lock raises the alarm and sends one free guard to the reported point. A per-level responder cap keeps the other guards on their routes, and a pulse breaks a chase and dazzles nearby guards for 1.5 s. `v1 Benchmark` runs use the exact `GhostlineEnv-v1` generator and rules.
- `security.js` observes every tick in both layouts without changing simulation state. It derives the alarm phase (Calm, Caution, Alert, Lockdown), pursuer and searcher counts, exposure, and the threats in view, and adds presentation events: guard barks (suspicious, alerted, investigating, searching, returning), camera noticing, lock and offline, radio dispatches, and alarm phase changes. These drive the HUD alarm meter and phase banner, in-world threat indicators, and positional sound. A test replays a v1 run with and without the monitor and requires identical actions and state digests.
- A live bottom-left Tactical Facility Map and expandable Full Facility Blueprint (`Tab` or `Map`) render room-role floorplans, doorways, keys and the vault (or active `+N` data nodes on v1), room names, both escape routes, extraction markers, guard patrol routes, camera sweeps, runner heading, and live AI Ghost position.
- The Web Worker reuses its loaded weight buffer to simulate deterministic AI Ghost trajectories on either Tactical Play or verified `v1` layouts without blocking rendering, letting human players race a translucent policy hologram head-to-head.
- The Neural Policy Inspector updates smoothly at 60 FPS using exponentially smoothed high-DPI canvases for the 15×15 local tensor (with `ALL`, `DANGER`, `GEOM`, and `MEM` channel filters), 36-action probability compass, Dash/Pulse/Top-1 bars, policy entropy, rolling Critic value trajectory with event ticks, 384-D GRU hidden state matrix with norm/drift readouts, and active masked entity attention slots.
- Sound effects and the adaptive espionage score are synthesised with WebAudio at runtime; the site ships no audio files. The score adds layers as the alarm phase rises, stays up once the vault alarm sounds, and adds a siren in lockdown. Keys, the vault, backup, guard sprints and the escape each have their own cue and caption, and in-world events are panned and attenuated by their position relative to the runner.
- Keyboard controls stay active during play without requiring repeated canvas clicks: `WASD` or arrows to move, `Shift` to dash, `Space` or `E` to pulse, `Tab` for the Full Facility Blueprint Map, `T` to switch controllers, `G` for AI Ghost, `I` for Inspector, `V` / `O` for AI-only 24-ray LiDAR and strict Agent Sight, `X` for watch speed, `R` to restart, `M` to mute, `F` for fullscreen, and `Esc`/`P` to pause. Touch screens receive an on-screen thumbstick and Dash/Pulse controls.
- Settings (sound, effects and music volume, screen shake, reduced motion, CRT, ghost racing) and personal bests per sector and layout stay in `localStorage` with an in-memory fallback when storage is unavailable. Data saved by earlier releases still loads.
- A mission opens with a briefing card (objective, threat intel taken from the level's spec, controls) that holds the simulation until it is dismissed; Watch AI and `?debug=1` sessions dismiss it after a countdown. `Esc` or `P` opens a pause menu with Resume, Restart, Sectors, Settings, Controls, and Quit to title.
- Results show duration, data secured, detections, max trace, damage, pulses, a rank from S to D, and a route replay with a time slider that marks keys, the alarm, the vault, sightings and hits. Heists add keys, sightings before the alarm, and the time to the alarm, the vault and the exit. A run starts at 100 points and loses up to 25 for time beyond the sector par, up to 30 for detections, 15 per lost integrity and 10 for a lockdown. The vault alarm costs nothing. Benchmark runs keep the recorded AI time as par.
- Campaign clears count only signature heists. Custom seeds, v1 runs and earlier Tactical layouts keep separate records (`heist-2`, `heist-2-custom`, `heist-1`, `v1`) and are never compared with each other. A sector cleared on an earlier layout stays cleared in the campaign.

### Links and embedding

These open the studio, from `/` as well as from `/classic.html`.

- `/?map=cryo&mode=watch` opens a sector directly; `mode=play` starts the player on it. Sector ids are `skyline`, `neon`, `greenhouse`, `cryo`, `foundry` and `core`.
- `/?level=4&seed=123456&mode=play` opens any generated contract.
- `layout=v1` selects the benchmark layout and `layout=heist-2` the Tactical heist. Older `heist-1` links open the current buildings.
- `/?autoplay=1` opens the level-6 sector in watch mode.
- Share mission uses the browser share sheet or clipboard, with a visible link fallback. It encodes the selected sector or exact generated level and seed with `mode=play`.
- `/?embed=1` keeps the display-only portfolio message contract described in the classic section: one `ready` message, then one `run-complete` message per finished run, sent only to the resolved parent origin.

### Build, test and deploy

```powershell
node web/arcade/build.mjs            # writes .web-build/arcade
node web/arcade/build.mjs --serve    # builds and serves http://localhost:8080
node web/arcade/build.mjs --serve --live --out .web-build/arcade-dev --port 8092   # rebuilds on every page load
node --test web/arcade/tests/*.test.js
node web/arcade/tools/tactical-eval.mjs --seeds 20 --jobs 6   # headless policy runs on the Tactical layout (--v1 for the benchmark layout)
node web/arcade/tools/heist-check.mjs 10000 40 1,2,3,4,5,6     # audit layouts, then script four strategies on every sector
.\.venv\Scripts\python.exe scripts\export_web_parity.py   # refresh the fixtures after a rules change
```

The build needs only Node. It writes content-hashed `app.*.js`, `style.*.css`, `worker.*.js`, `policy.*.bin`, and `atlases/*.png` files, self-hosted Manrope and JetBrains Mono fonts with OFL licenses, project notices, icons generated from source, the social preview image from `web/arcade/public/og.png`, and `build-report.json` with byte counts. `vercel.json` runs this build, serves hashed assets, fonts, and atlases as immutable, revalidates the HTML, and sends a Content Security Policy that allows only same-origin scripts, workers and requests.

`?debug=1` runs inference in the page and exposes `ghostline.debugStep(seconds)` for deterministic captures. The static `1200×630` social preview card ships from `web/arcade/public/og.png`.

## Classic Pygbag build

The previous browser release runs the Python package itself through Pygbag. It is kept for local use and is no longer the Vercel target. The rest of this page describes it.

### Architecture

- `web/main.py` starts the same `GameApp` through its cooperative async loop.
- `web/runtime.py` is the only Python adapter. It exposes level/seed launch, current-run agent takeover, exact portfolio-run replay, return-to-human control, touch-device detection, and player-equivalent observation serialization. It queues inference from the exact state at each 10 Hz boundary; if a browser result misses the next render frame, simulation time waits instead of advancing with a fabricated neutral action.
- `web/static/policy-bridge.mjs` owns asynchronous inference, legal-action enforcement, persistent GRU state, latency telemetry, and backend selection. Threaded WASM is the measured release default for this compact recurrent graph; `?backend=webgpu` retains the WebGPU comparison path with automatic WASM fallback.
- `web/static/matched-runs.mjs` admits comparison cards only when both completed
  runs have the exact same level and seed. Refused comparisons display
  `NOT COMPARED` with an explicit reason, so an unmatched pair is never quietly
  presented as a like-for-like result.
- `web/static/embed-bridge.mjs` owns the versioned, origin-scoped portfolio message contract. It never accepts gameplay commands from the parent page.
- `web/ghostline.tmpl` and `web/static/ghostline.css` provide the responsive loading, focus, fullscreen, Agent Lab, and human-versus-agent shell.
- `scripts/build_web.py` SHA-256-locks and self-hosts Pygbag's 0.9.3
  CPython 3.12 runtime, locks and verifies the ONNX Runtime and BrowserFS npm
  tarballs, validates the selected model's input/output shapes,
  dtypes, and environment fingerprint, derives the GRU
  width instead of assuming it, generates content-addressed model filenames,
  invokes Pygbag, and writes `bundle-report.json`.
- `.vercelignore` excludes local virtual environments, training artifacts, evidence ledgers, QA output, caches, and desktop packages from the remote build upload. Vercel receives only the locked build inputs, selected deployment model, runtime source/assets, license documents, and web shell.
- `vercel.json` explicitly selects the `Other` framework preset (`framework: null`) and disables Vercel's inferred install phase. This prevents the repository's packaging `pyproject.toml` from being mistaken for a Python Function; the locked custom build command remains the only install/build authority.
- The custom command creates `.vercel-venv` and installs through that isolated interpreter. Vercel's uv-managed Python image enforces PEP 668, so the release never mutates the system environment or uses `--break-system-packages`.
- The Pygbag archive is assembled from an explicit runtime-module allowlist plus
  the exact three runtime atlases declared by `assets/licenses.json`. Copying an
  allowlist rather than the package means the browser bundle cannot silently
  grow when a module is added. Training, evaluation, export, packaging,
  recording, screenshots, source drafts, retired key art, and unused web
  derivatives are never copied into the browser stage.

The model is never fetched on ordinary human play. ONNX Runtime and the content-addressed model are requested only after `AGENT TAKEOVER`, `REPLAY PORTFOLIO AGENT RUN`, or `?autoplay=1`. The replay action always starts a fresh level-6 seed-2,000,000 run, while ordinary takeover preserves an already active human contract.
Campaign progression and settings use the desktop JSON contract inside the Python runtime and are mirrored to browser `localStorage`, so refreshes retain unlocked levels without introducing a second save schema. Storage denial in a restricted iframe falls back to a fresh in-memory profile.

Coarse-pointer phones enable the in-canvas movement stick, dash, pulse, pause,
context contacts before the first mission frame; a
hybrid touch laptop that still reports a fine primary pointer remains in the
desktop layout. The canvas uses `touch-action: none` so browser panning cannot
steal a held direction; HTML contract controls remain native pointer/touch
targets. Mouse and touch selection inside the Pygame menus is mapped through
the same letterbox transform used for rendering. Portrait phones receive an
explicit rotate-to-landscape readability gate rather than a silently compressed
playfield. Landscape uses dynamic viewport height and safe-area insets, offers
fullscreen from the launch gesture, and contains the fixed 16:9 framebuffer
instead of stretching it to the phone's physical aspect ratio. Because phones
downsample the 1280x720 backing canvas into a smaller CSS viewport, they select
browser-quality interpolation instead of nearest-neighbour CSS downscaling;
desktop retains the crisp pixel presentation. Contract and telemetry controls
remain in a dismissible `RUN SETUP` drawer that behaves as a modal while open,
makes the background inert, and restores focus to the initiating control or
game canvas when it closes.

#### Cold-load cost

The human-only first run transfers 24.2 MB, and 21.1 MB of that is the Pygbag
CPython runtime: a 13.4 MB WebAssembly interpreter and a 6.7 MB standard-library
image, compressing to roughly 4.4 MB each in transit. The application archive is
2.7 MB, of which 2.5 MB is the three authored atlases; those are already near
their lossless floor, so re-encoding them recovers under 4% and is not worth
altering authored art for.

Two consequences worth stating plainly rather than rediscovering:

- **Cold-load time is dominated by a dependency, not by this project.** The
  runtime is fetched before any game code and cannot be trimmed without leaving
  Pygbag. Repeat visits are fast because `/runtime/`, `/vendor/` and `/models/`
  are served immutable; only the first visit pays.
- **NumPy is not part of the shipped runtime.** The bundled interpreter carries
  Pygame but not NumPy, while the simulation depends on it, so a cold boot
  resolves it through Pygbag's own package index rather than from this origin.
  That is an external dependency on every cold load and the first thing to
  examine if the loader stalls before the game canvas is sized.

The ONNX Runtime and the 5.8 MB policy stay lazy: they load only when a visitor
asks for agent takeover, so a human-play visit never pays for them.

### Portfolio embed contract

Use `?embed=1&autoplay=0` for the portfolio presentation. Embed mode removes only
the redundant standalone brand header and legal footer; it retains the explicit
audio/focus gate, human/agent controls, contract launcher, live telemetry, and
matched-run cards. At narrow widths the playfield comes first and the lab moves
into the accessible `RUN SETUP` drawer; no policy or telemetry functionality is
removed. `autoplay=0` never bypasses Chrome's user-activation
gate and never loads the policy without an explicit takeover.

Because the portfolio and game are separate Vercel origins, the iframe includes
`webgpu` in its Permissions Policy `allow` attribute for the optional
`?backend=webgpu` comparison path. The release defaults to threaded ONNX Runtime
Web WASM because the selected 5.83 MB GRU measured substantially faster there
on the target Chrome machine. An unavailable or failed WebGPU request falls
back to the same WASM path.

When embedded in a frame, Ghostline sends these display-only messages to the
parent after resolving the parent origin from `document.referrer` and Chrome's
`ancestorOrigins`. It does not use a wildcard target origin and suppresses the
message if the two origin signals disagree:

```json
{"source":"ghostline","version":1,"type":"ready","modelAvailable":true}
{"source":"ghostline","version":1,"type":"run-complete","controller":"agent","level":6,"seed":2000071,"success":true,"duration":41.25}
```

`modelAvailable: false` identifies a valid human-only fallback, not a failed
game load. `controller` is `human`, `agent`, or `hybrid`; mixed-control results
remain excluded from the in-game matched benchmark. The portfolio must validate
`event.origin`, `source`, `version`, and `type`, and must treat these events as
telemetry only. Ghostline intentionally has no parent-to-game command channel.

The one-shot `ready` event describes the secure web shell, not completion of the
Python game loop. It is emitted as soon as the policy manifest is known, before
the self-hosted runtime reaches Chrome's required user-activation gate. The
parent can therefore reveal Ghostline's own accurate download and audio-focus
progress instead of obscuring it with a competing timeout. `gameReady` remains
false until the Python adapter has initialized the real canvas and deterministic
game loop. The Pygbag template must never declare `ready` on its own; doing so
would expose its still-1×1 bootstrap canvas as a blank playable surface.

Losing tab or iframe focus pauses an active human mission and never steals focus
back automatically; the player explicitly clicks the game before resuming. A
mission that switches controllers is labeled `hybrid`, including takeover time
and data, and is excluded from the pure human-versus-agent result cards.
After a run ends, its resolved level and procedural seed are pinned into the
launcher so the other controller replays the identical contract by default.
If inference fails after takeover, the bridge immediately invalidates recurrent
memory and its prior action, emits only neutral action zero, and asks the Python
adapter to close the policy environment and restore human control. The active
run becomes `hybrid`; a failed backend can never keep replaying stale movement.
JavaScript owns the asynchronous ONNX session load and enqueues a plain
`agent-ready` command only after initialization succeeds. Python performs the
synchronous environment handoff from that command; it never awaits a JavaScript
Promise across the Pygbag boundary.

Takeover uses an explicit three-state handshake: `HUMAN CONTROL`, `AGENT
HANDOFF`, and `AGENT CONTROL`. The shell mirrors model-download progress,
provides a cancellable handoff, and does not claim agent control until the
browser returns the first recurrent inference. Each asynchronous inference is
identified by the bridge's monotonic completion count. Python retains an
outstanding generation until that exact result is ready, rather than clearing
it to `HOLD`. The next observation is captured only after all six ticks of the
previous action complete, so live WASM/WebGPU decisions use the same state
sequence as Python evaluation and recording. A late backend pauses simulation
time at the decision boundary without replaying stale actions or issuing a
duplicate request. The takeover click also satisfies the launch/focus gesture: if
the Python canvas is still starting, the shell enters it automatically when it
becomes ready instead of leaving the policy active behind a second launch gate.

Pygbag writes a device-pixel-ratio-adjusted inline canvas size during startup.
The Ghostline shell deliberately overrides that hint and scales the fixed 16:9
framebuffer across the complete game frame. The WebAssembly presentation path
also scales the logical 640x360 scene to the exact browser canvas dimensions,
so browser zoom and intermediate viewport widths cannot fall back to a small
centered image. Desktop builds retain crisp integer-only scaling.

The standalone shell also exposes an `INTEL PANEL` toggle. Wide-screen users
can collapse the full launcher/telemetry column and give the 16:9 playfield the
workspace; live telemetry and matched-run analysis remain opt-in disclosures.
Entering a contract now collapses that rail automatically, expanding the game
from the setup layout while leaving `SHOW INTEL` available for level, seed, and
matched-run analysis. The standalone shell follows the portfolio's
research-index system rather than a neon dashboard treatment. A fixed project
rail at desktop widths gives the game, run setup, and case study a numbered
index; narrower screens replace it with a compact release header, while the
game controls continue to open the same modal run-setup drawer. Surfaces stay
pure black with sharp `#424242` rules. Segoe UI and Consolas lead the
portfolio-matched typography stack, with the already self-hosted Manrope and
JetBrains Mono files as portable fallbacks. Blue identifies links and focus,
green identifies verified/ready states, purple identifies policy control,
yellow identifies warnings, and red is reserved for the active human-control
marker and launch rule. The stylesheet URL is release-keyed so an updated shell
cannot be paired with a stale cached theme.

The launch gate is an editorial release record: it names the immutable
`GhostlineEnv-v1` contract, WebAssembly runtime, recurrent ONNX policy,
36-action interface, and matched level/seed evaluation before asking for the
audio and keyboard gesture. The game remains the dominant artifact once
entered, and the project rail stays visible without imitating editor chrome.
The intel toggle carries `aria-controls`/`aria-expanded`, restores focus on
close, and leaves the deterministic simulation and model interface untouched.
Rapid 5 Hz raw telemetry is deliberately not an `aria-live` region;
controller and run-state changes use the lower-frequency status notice so
assistive technology is not flooded with continuously changing numbers.

Visitor-facing difficulty language uses **Level 1–6** throughout the launcher,
menus, HUD, telemetry, and comparison copy. The underlying compatibility
contract deliberately retains `tier` in command-line flags, saved progression,
runtime selectors, and bridge payloads, so the clearer label does not invalidate
existing URLs, recordings, integrations, or deterministic run identities.

### Build commands

Install the browser build extra once:

```powershell
.\.venv\Scripts\python.exe -m pip install -e ".[web]"
```

Build an explicitly non-release, human-only diagnostic:

```powershell
.\.venv\Scripts\python.exe scripts\build_web.py --human-only
```

Build the final release (the selected model is mandatory by default):

```powershell
.\.venv\Scripts\python.exe scripts\build_web.py --model models\ghostline-policy.onnx
```

Recheck the generated payload without rebuilding:

```powershell
.\.venv\Scripts\python.exe scripts\build_web.py --check-only
# Only for an existing diagnostic bundle:
.\.venv\Scripts\python.exe scripts\build_web.py --check-only --human-only
node --test web\tests\*.test.mjs
```

With a bundled model, execute two real ONNX Runtime Web/WASM recurrent transitions from Node before opening Chrome:

```powershell
node web\tests\onnx-wasm-smoke.mjs .web-build\ghostline\build\web
```

`bundle-report.json` distinguishes the complete local human bundle from the lazy WASM and WebGPU agent payloads. The human figure includes `pythons.js`, `cpythonrc.py`, `empty.ogg`, and the CPython 3.12 `main.js`, `main.wasm`, and `main.data`; there is no uncounted external core bootstrap. The build verifies every published runtime hash and fails over 25 MiB for the local human bundle or 50 MiB for the aggregate local human-plus-WASM-agent path.

The local byte figure is deliberately not described as the complete cold
browser transfer. Pygbag's PEP-723 installer still obtains its small cp312
package index plus browser wheels for NumPy and pygame-ce from the Pygbag/PyPI
package repositories.
Those package requests are distinct from the now-self-hosted core runtime and
must be measured in Chrome. As of the 2026-07 release audit, the NumPy and
pygame-ce wheel bodies total about 14.0 MB; their repository selection is not
part of Ghostline's static checksum lock. The 24.1 MB local bundle plus those
wheel bodies is about 38.1 MB of raw artifacts, so the original under-25-MB
total cold-transfer target is not established by this build and remains an
explicit release limitation.
Only production Chrome transfer traces can account for Vercel compression,
browser caching, and the package installer's actual request set.

The production post-build removes Pygbag's unused `ghostline.apk`; Vercel serves
only the browser `ghostline.tar.gz`. The launch gate uses the same flat facility
grid language as the 2D game and does not ship or display the retired
three-quarter-view key art.

The Pygbag runtime is downloaded only during the controlled build, verified
against six reviewed upstream SHA-256 values, and published beneath
`runtime/pygbag-0.9.3/`. Its `pythons.js` output has a second fixed hash after a
single narrow patch removes the erroneous console log from Pygbag's caught
cross-origin `window.top.blanker` probe. The optional top-window blanker is not
part of Ghostline and the patch changes no Python, WebAssembly, input, audio, or
rendering behavior. The shell requests only `snd,gui`; the unused `vtx` feature
is excluded so it cannot import the external terminal bootstrap.

Every web bundle includes `THIRD_PARTY_NOTICES.md`, BrowserFS's MIT license,
and—when the agent runtime is present—the checksum-locked ONNX Runtime license
and full upstream third-party notices. Missing legal documents fail bundle
validation just like a missing WASM binary.

The PEP 723 block in `web/main.py` intentionally uses the bare browser
repository name `numpy`. Pygbag 0.9.3's installer resolves that literal name and
does not parse desktop-style `==` constraints. Gymnasium is deliberately absent
from the browser package set: its unused vector imports pull in
`multiprocessing.sharedctypes`, which CPython/WASM does not provide. The web
policy adapter installs a narrow in-memory compatibility module containing only
the `Env.reset` seed contract and `Discrete`/`Box`/`Dict` space records used by
`GhostlineEnv`; desktop, tests, and training continue to use the real locked
Gymnasium package. This removes the failing import and keeps human startup free
of an unnecessary wheel without changing observations or simulation behavior.

### Chrome-only QA

Use Google Chrome for interactive release QA. Start the local build server in one terminal:

```powershell
.\.venv\Scripts\python.exe scripts\build_web.py --serve --model models\ghostline-policy.onnx
```

Then open the printed URL in Google Chrome, normally:

```powershell
Start-Process "$env:ProgramFiles\Google\Chrome\Application\chrome.exe" "http://localhost:8000/?autoplay=0"
```

Verify in Chrome DevTools:

1. Loading progress is readable, the audio-authorization gate works, and `FOCUS GAME` restores keyboard input.
2. WASD, Shift, Space, Escape, restart, menus, fullscreen, level selection, and deterministic seed selection work.
3. `AGENT TAKEOVER` continues an active human mission on its exact seed, updates backend/latency telemetry, and `TAKE CONTROL` returns the same mission to the player. From the menu or `autoplay=1`, a blank seed is pinned to the selected level's disclosed passing validation showcase so the first Watch Agent view is representative rather than a random failure-tail sample.
4. Complete human and agent runs on an identical level/seed and confirm the matched cards appear; then use a different seed and confirm comparison is explicitly refused.
5. Disable WebGPU and confirm WASM fallback; block the model request and confirm human-only fallback. Also interrupt a live inference request and confirm action zero followed by manual-control restoration and a `hybrid` run label.
6. Use the Network panel with cache disabled to record usable-start time and transfer size. Use Performance for 60 FPS and ten policy calls per second.
7. Test both the standalone URL and the portfolio iframe at desktop widths. Keyboard input must remain opt-in through the focus button.
8. In the iframe, confirm one `ready` message reports the bundled-model state and one `run-complete` message is emitted for each terminal contract state. Confirm a different parent/referrer origin receives no message.
9. Confirm all six core files, including `runtime/pygbag-0.9.3/cpython312/main.wasm`, are served from the Ghostline origin and the console contains no `window.top.blanker` error. External package-index/wheel requests are allowed and recorded separately; external `0.9.3/pythons.js`, `0.9.3/cpython312/*`, `vtx.js`, `vt/*`, or `xtermjsixel/*` requests are release failures.

The Pygbag test server does not reproduce Vercel's isolation headers. Repeat policy-threading and embed checks on the Vercel preview. Vercel retains
`Cross-Origin-Embedder-Policy: credentialless` for the standalone threaded-WASM
path, but all CPython bootstrap resources now come from Ghostline's own origin.
The versioned `runtime/` tree receives immutable caching; HTML, the policy
manifest, and the game archive continue to revalidate.

### Deploying the classic build

The repository's `vercel.json` deploys the arcade. To deploy the classic build instead, a Vercel project installs the locked `[web]` extra and runs the strict model build, which fails closed when `models/ghostline-policy.onnx` is absent or incompatible, so the diagnostic human-only bundle is never published by accident. That project publishes `.web-build/ghostline/build/web`, supplies COOP/COEP for threaded WASM, disables caching for the HTML and manifest, and applies immutable caching only to versioned runtime and content-addressed model assets. A `--human-only` build is diagnostic; the release build requires the champion policy. GitHub Actions workflows are disabled and removed.

```powershell
npx vercel link
npx vercel deploy
npx vercel --prod
```

Recommended portfolio embed:

```html
<iframe
  src="https://YOUR-GHOSTLINE-DEPLOYMENT.vercel.app/?embed=1&amp;autoplay=0"
  title="Play Ghostline or watch its recurrent RL agent"
  allow="autoplay; fullscreen; gamepad; cross-origin-isolated"
  loading="lazy"
  style="width:100%;aspect-ratio:16/10;border:0"
></iframe>
```

Final publication currently requires the published-v1 policy. Its immutable
ONNX metadata uses the historical internal contract label
`ghostline.contract=GhostlineEnv-v2` plus the published environment
fingerprint. The shell presents that exact graph as public v1; the builder must
not rewrite its metadata. It rejects stale or unlabelled graphs even when their
tensor dimensions happen to match, and it never offers that 36-action policy
for the published contract.
