---
title: Multi-agent v2, the tile study
updated: 2026-12-24
status: kept for reference
---

# Multi-agent v2, the tile study

This is the first multi-agent Ghostline: a Python game on tiles, with a runner
who has tools against up to five learned operatives. The code, commands and
reserved tests still work and are kept as they were. The text below comes from
the earlier architecture page, training page and model card of this repository,
almost word for word. **No policy from it was ever accepted.**

`GhostlineEnv-v1` in the text is the released levels game, described in
[implementation.md](implementation.md) and [training.md](training.md).

## Layer boundaries

- `simulation.py`, `generation.py`, `types.py`, and `config.py` are the frozen
  published-v1 simulation and facility contract.
- `env_v1.py` is the public-name adapter for the exact published environment.
- `simulation_v2.py`, `generation_v2.py`, `types_v2.py`, and `config_v2.py`
  own all new v2 mechanics and content. They inherit stable v1 rules without
  modifying the fingerprinted files.
- `env_v2.py` is the player-equivalent Gymnasium runner contract.
- `security_env.py` is the PettingZoo Parallel API contract for simultaneous
  security control.
- `security_types.py` contains the dependency-light tactical target enum used
  by the player fallback. This prevents importing PettingZoo merely to run
  deterministic adaptive security in the base wheel; a parity test keeps its
  values synchronized with the training environment.
- `model_v2.py` owns the v2 runner network. `security_model.py` owns the shared
  recurrent operative actor and centralized training critic.
- `presentation.py`, `app.py`, and `audio.py` consume simulation state and event
  streams. Pygame never enters simulation or generation imports.
- Human, scripted, and neural controllers emit the same semantic actions.

Simulation runs at 60 Hz. Runner policies decide at 10 Hz through six-tick
action repeat. Security policies decide at 5 Hz through twelve-tick tactical
repeat. Replays are deterministic from contract, tier, seed, and action
sequence.

## Developmental v2 runner contract

`GhostlineEnv-v2` exposes masked `Discrete(288)`:

`9 movement x 2 dash x 2 pulse x 2 decoy x 2 crouch x 2 interact`

The context-sensitive `interact` bit enters a vent or operates a nearby field
panel. Both actions can never be legal on the same tile; the action mask
selects the meaningful interpretation. Every integer from 0 through 287 has a
unique semantic decode.

The v2 observation is:

| Key | Shape | Meaning |
|---|---:|---|
| `ego` | `27` | runner resources, integrity, trace, timer, quota, alert |
| `objective` | `8` | public phase, bearing, range, next door, link state |
| `directive` | `6` | Standard, Ghost, Speed, or Greed contract context |
| `field` | `8` | owned charges and directly readable interaction state |
| `field_targets` | `16 x 13` | explored vents/panels and directly visible sensors |
| `local_grid` | `15 x 15 x 15` | occupancy, doors, objectives, hazards, field content |
| `targets` | `5 x 10` | known terminal records |
| `entities` | `12 x 16` | visible or audibly inferred security with confidence |
| `rays` | `24 x 4` | geometry, occlusion, and danger distances |
| `action_mask` | `288` | legal flattened actions |

Field observations never expose global unseen devices, sensors, projectiles,
or operative coordinates. Static field content appears after map exploration;
dynamic field sensors require direct visibility. Audio supplies quantized
bearing/range rather than a hidden-state lookup.

## V2 field and stealth systems

- Ghost succeeds after a zero-damage extraction with live trace below `95%`.
  A prior lockdown is recoverable; lifetime maximum trace remains debrief and
  evaluation telemetry. The HUD exposes current trace, and the debrief reports
  both exit and maximum trace so the rule never depends on hidden state.
- Crouch moves at 52% speed, reduces footstep radius, scales awareness gain,
  and improves trace cooling. It does not make the runner invisible and cannot
  silence a dash.
- Walking emits deterministic cadence-based footsteps. Dashing is fast and
  loud and carries a trace cost.
- Vents are reciprocal, runner-only, cross-room pairs with a 1.15-second
  committed transit. The runner cannot steer, hack, extract, take damage, or
  trigger a field sensor in transit, while the mission clock and full security
  world continue to advance.
- Field hacks share limited charges. Camera panels disable their camera, light
  panels darken their own room, and a door panel opens only its bound security
  door. No panel can silently affect a random or global target.
- Darkness scales the shared physical visibility predicate for observers and
  targets in the affected room. Detection, policy observations, and rendered
  cones therefore use the same range.
- Decoys create a bounded lure window at their landing point. A crouched throw
  is shorter and quieter.
- Patrol and Interceptor operatives can deploy one non-damaging sensor.
  Sensors require line of sight to trip. Suppressors retain a telegraphed,
  nonlethal projectile instead.
- PINCER and SEAL consume explicit public escape-route or door targets. They do
  not infer the runner's hidden objective, heading, or unseen exact position.
- Direct visual pursuit is a motor-level safety reflex and cannot be demoted by
  a repeated HOLD order. This removes the old detection-reward loop.

## V2 facility generation

`FacilityLayoutV2` starts from a valid published layout, reshapes it
deterministically, adds field content, and validates the final result. It does
not reimplement base reachability rules.

Geometry passes add alcoves, corner recesses, role-specific aisles, pillars,
partitions, and nonblocking environmental detail. Placement uses one reserved
tile contract: essential vents and panels claim space before decorative props,
so a cosmetic object cannot hide or overlap an interaction.

Every accepted seed must satisfy both base validity and v2 readiness:

- reachable quota and extraction, safe spawn, valid patrols, and route loops;
- exact reciprocal vent counts with distinct-room, geodesically separated,
  reachable endpoints;
- exact device counts, valid target type and id, and reachable panel tiles;
- door panels bound to the exact generated security-door tile;
- no overlap among doors, objectives, vents, panels, props, and protected
  doorway throats;
- graph-safe security doors and a positive directive speed par.

Generation makes eight deterministic reshape attempts and then fails loudly.
There is no feature-silent fallback. The release gate is a 10,000-seed audit
through `scripts/fuzz_ghostline_levels.py --adaptive`.

## V2 runner network

`RunnerPolicyV2` uses:

- a convolutional encoder for the 15-channel local grid;
- masked attention pooling for terminals, perceived entities, and field
  targets;
- MLP encoders for ego, objective, rays, and field status;
- FiLM conditioning for the contract directive;
- a 256-, 384-, or 512-unit GRU;
- separate policy and value decoders;
- objective-bearing and danger heads reserved for an auxiliary-loss ablation;
- exact action masking before sampling or argmax.

Hidden layers use orthogonal initialization, action logits use gain `0.01`,
and value heads use gain `1.0`. The v2 checkpoint stores observation contract,
action count, recurrent width, and a normalized source fingerprint covering
all inherited and v2 transition/observation files. Loading fails closed on any
mismatch. No v1 runner checkpoint can load as a v2 runner.

## V2 multi-agent security contract

`GhostlineSecurityParallel-v2` exposes up to five simultaneous operatives.
Each actor action is factorized as:

1. ten semantic intents: patrol, investigate, search, pursue, intercept,
   flank-left, flank-right, hold, pincer, or seal;
2. one of ten public tactical target rows;
3. a discrete radio message;
4. a role-gated ability bit.

The target set includes patrol, perceived contact, heard contact, terminal,
extraction, door, flank, and public escape-route cutoff records. PINCER accepts
an escape-route target. SEAL accepts a door or escape-route target. Invalid
factor combinations fall back safely and are penalized once. An explicit
intent-by-target conditional mask prevents sampling an individually legal
intent and individually legal target that are illegal together.

Actors receive an 8-channel local grid, their own state, perception-gated
runner information, masked teammates, masked targets, and recent radio. The
training-only central state is 72 values: mission context, five fixed-width
operative blocks, facility/door context, and an explicit presence mask.

## Security network and credit assignment

The default learner is parameter-shared recurrent MAPPO:

- one decentralized GRU actor is shared across roles;
- the target head is a pointer over the current target rows rather than a fixed
  index classifier;
- the centralized critic uses a shared operative encoder and masked pooling;
- the critic emits one value per operative, conditioned on global context,
  unordered team context, and that operative's own block;
- active masks exclude padded, absent, and terminated agents from GAE, policy,
  entropy, and value losses;
- rollout hidden state resets exactly at episode boundaries.

The reward ledger separates shared outcomes from attributed shaping. Shared
terms include damage, first contact acquisition, runner data, bounded radio
assist, invalid actions, formation, discount-matched team potential, and
terminal containment/extraction. A small bounded, discount-matched
per-operative potential attributes route coverage and awareness to the agent
that earned it. Components are clipped individually, summed exactly, and
reported in `info`.

The team potential uses geodesic escape-route coverage, awareness, trace, and
runner mission progress. It is not Euclidean tail-chasing. Detection credit is
awarded once per operative per episode, so issuing HOLD cannot manufacture new
contact bonuses.

## Checkpoint compatibility

The following artifact families are intentionally separate:

- published v1 runner checkpoint/ONNX/evidence: valid and immutable, with
  historical internal `GhostlineEnv-v2` metadata;
- pre-migration adaptive security checkpoint and 13M evidence: historical
  only, invalid for the current v2 fingerprint;
- developmental v2 runner checkpoints: must carry the current
  `runner-recurrent-field-policy-v2` fingerprint;
- developmental v2 security checkpoints: must carry the current observation,
  mechanics, generation, reward, and model fingerprint.

No result from an invalidated checkpoint may be described as a current v2
result. Until new training and held-out evaluation finish, v2 uses the
deterministic tactical fallback in player builds.

## Status of the learned policies

Public `GhostlineEnv-v2` is a separate, in-development contract with new maps,
runner actions, observations, mechanics, and multi-agent security control. It
does not reuse the released policy's acceptance result. Its security environment is
`GhostlineSecurityParallel-v2`: up to five operatives use a parameter-shared
recurrent actor, while training uses an agent-specific 72-value centralized
critic state. The security policy selects one of ten semantic intents and one
of ten context-dependent tactical targets through a joint legal-action mask.

The previously bundled security checkpoint, SHA-256
`c7d717d16b6a60c580e3d909043bf9dd107a6a1c6cf009dd77d3c0804308c839`,
and its `4/0/8/16%` tier 3-6 result belong to the retired
`GhostlineSecurityParallel-v0` / pre-migration research contract. They are
preserved as historical negative evidence only. Changes to the observation,
conditional action mask, critic state, rewards, generation, and fingerprint
make that checkpoint invalid for v2; the launcher rejects it and uses the
deterministic tactical fallback when no compatible learned policy is present.
No learned-security or v2-runner acceptance result is claimed yet.

The developmental runner environment is frozen at fingerprint
`01d1b7835d17172edc8dda1158d93e5c24e9362cc3472722b4aee77452c75e8f`;
the current security learning contract is
`97dfb60808aef79add8b9b67992daa03694d8a173c70d2fb1e20687e1d66c7c9`.
Readiness evidence includes 10,000 valid generated facilities, exact
fresh/resume runner and security smokes, and 1,000/1,000 deterministic v2
runner PyTorch/ONNX actions. These are correctness gates, not performance
results. The v2 20M final-test slice remains reserved and unopened.
The current-v2 security ledger likewise reserves 14M against the immutable
published-v1 runner and remains unopened.

The retired security checkpoint remains in the source archive so its negative
result can be audited. It is deliberately absent from the lightweight player
wheel and cannot be selected by the v2 launcher.

# Training

## V2 seed namespaces

Runner-v2 keeps the project-wide procedural schedule under a new environment
fingerprint:

- training: `0-999,999`;
- validation: `1,000,000-1,049,999`, with fixed per-tier strides;
- final test: `2,000,000+`, using a newly declared untouched slice.

The numeric ranges overlap the published runner's historical ranges, but the
environment fingerprint does not: v1 and v2 seeds identify different
distributions and their reports cannot be combined.

The tracked v2 runner ledger reserves `20,000,000` for the first selected
champion: 500 contracts per tier across Standard, Ghost, Speed, and Greed. The
evaluator locks that entry before the first episode and marks every attempted
run consumed or aborted-retired. It has no overwrite or reopen path.

Security-v2 uses its separate opponent-evaluation schedule:

- training: `10,000,000+`;
- validation: `11,000,000+`;
- final test: the tracked one-way `14,000,000` slice.

The retired security contract already consumed 12M and 13M. Current v2 uses a
new numeric window and a new fingerprint. Every opened final slice is retired,
including failed attempts. Exact ranges and consumed slices must be written to
each checkpoint and report. A long run does not begin until the current source
fingerprint, dependency lock, configuration, seed manifest, and smoke report
are archived together.

## V2 runner learner

The current runner environment fingerprint is
`b0b42206bef47cae86ff8a20d4967519e310d2d78d4e865dca3bb06785382a63`.
Every runner checkpoint under the preceding
`01d1b7835d17172edc8dda1158d93e5c24e9362cc3472722b4aee77452c75e8f`
fingerprint—including all `runner-v2-ghost-specialist-*`,
`runner-v2-ghost-curriculum-*`, and `runner-v2-ghost-sil-*` artifacts—is
diagnostic-only. None can be resumed, selected, migrated, or reported under
the current contract. The clean campaign initializes only through the
fingerprint-verified published-v1 overlap transplant.

The Ghost contract now evaluates a recoverable, player-readable outcome:
extract with zero damage while live trace is below `95%`. Lifetime maximum
trace remains telemetry, but no longer makes a recovered run fail forever.
This matches lockdown's design as escalating pressure rather than instant
failure. Dense reward still charges exposure, detections, loud dashes, rising
awareness, and damage; the mission potential now follows live trace so breaking
contact receives discount-correct credit.

The runner uses `RunnerPolicyV2`, a player-equivalent recurrent actor-critic
with:

- local-grid convolution;
- masked attention over terminals, perceived entities, and public field
  targets;
- ego, objective, ray, and field MLPs;
- directive FiLM;
- a GRU with separate policy/value decoders;
- a shared 36-action movement/dash/pulse head plus binary decoy, crouch, and
  interact heads, with a small 288-action residual for full expressivity;
- exact masking across all 288 semantic actions;
- objective-bearing and visible-danger auxiliary heads trained from the same
  recurrent latent using only public observation labels. Their weighted losses
  are enabled in the baseline and accounted separately.

The baseline optimizer is recurrent PPO/GAE with a 512-decision recurrent
window, `gamma = 0.999`, `lambda = 0.98`, and fixed `0.05` reward scaling.
Rollouts retain recurrent
sequence boundaries and reset masks; feedforward flattening is not an allowed
substitute. Checkpoints include optimizer, curriculum, all relevant random
states, live vector-environment episode state, decisions, update count, source
fingerprint, and the full training configuration. Resume fails closed if any
contract field differs.

The version-explicit entry point is:

```powershell
ghostline train-runner-v2 --help
ghostline train-runner-v2 --output artifacts/runner-v2/preflight --published-v1-init models/ghostline-policy.pt --dry-run --cpu
```

It uses asynchronous vector environments by default, samples disjoint
per-worker episode schedules, validates on held-out windows, promotes tiers
after consecutive passes, and can stop after two complete acceptance passes.
`--sync-envs` is reserved for deterministic debugging and smoke tests.
Every fresh campaign writes `experiment-manifest.json` with the dependency,
hardware, source, environment/model/trainer, initialization, opponent, budget,
and seed contracts. A dry run validates all checkpoint bytes without starting
an environment worker.

The recommended campaign initializes through `--published-v1-init`. This is a
provenance-recorded parameter transplant: it verifies the exact published-v1
checkpoint, copies only compatible encoders/recurrent/value parameters, expands
the 36 base action logits across the 288 semantic variants, and keeps new field
channels neutral. It never relaxes the v2 checkpoint fingerprint. The required
ablation trains from orthogonal initialization.

The runner reward stays in `env_v2.py`, never the simulation:

- dominant directive-complete extraction and bounded partial-extraction/data
  rewards;
- potential-based geodesic mission progress toward the directive's actual
  acquisition target;
- time and invalid-behavior costs;
- genuine exposure and first-detection objective costs;
- quiet-data bonus below the trace ceiling;
- exact named component accounting.

Exposure and detection are objective terms, not potentials: the design
intentionally changes the optimum away from a trace-saturated race. Route
progress remains potential-based because it should guide learning without
changing the successful route objective.

### Ghost recovery curriculum

`--ghost-training-stage` is an explicit training-only bridge for the first
human-security lesson. It never changes `GhostlineEnv-v2`, public play, or
release evaluation:

| Stage | Training roster |
|---:|---|
| `0` | full generated security; the only release setting |
| `1` | one guard, no cameras |
| `2` | one guard and one camera |
| `3` | two guards and one camera |

Stages are valid only with `--no-curriculum --directives ghost` and scripted
security. Each run uses a separate training seed range and validation cursor,
and the report/checkpoint records
`training_only_ghost_security_stage`. Partial-tier runs rank checkpoints only
over their declared tier, fixing the former sentinel behavior without allowing
partial evidence to satisfy the six-tier acceptance gate.

The trainer contract is `ghostline-runner-recurrent-ppo-v2.4`. The environment
fingerprint change makes every earlier v2 optimizer and policy snapshot stale,
regardless of trainer version.

Stage-1 diagnostics showed a hard-exploration plateau rather than numerical
instability: the selected policy extracted on 97% of 100 fresh contracts, but
only 35% met Ghost, and failed extractions averaged 96.8 maximum trace. With
security removed, the same policy reached 92% Ghost success. The missing skill
is therefore moving-guard avoidance, not navigation, hacking, or basic noise
budgeting.

V2.4 provides an optional recurrent self-imitation term to PPO. It selects only
complete self-generated successful episodes contained inside a rollout, then
imitates only their positive-advantage decisions. Advantage weights are
detached, normalized, and capped; partial episodes and every failed trajectory
are excluded. The default coefficient remains zero for ordinary baselines.
Under the retired maximum-trace contract, coefficient `0.2` briefly improved
two matched windows from `28/34%` to `34/36%` but then plateaued. That result
does not select a coefficient for the new environment.

Calibration on 100 disjoint Stage-1 validation contracts rejected a simple
maximum-trace threshold change: cutoffs from `75` through `95` moved success
only from `18%` to `30%`, while accepting saturated `100` trace made the rule
nearly unconditional. The recoverable rule produced `47%` for the retired
Stage-1 policy and `57%` for a clean published-v1 transplant. This supplies a
credible PPO starting distribution without making Ghost equivalent to ordinary
extraction.

The clean Stage-1 campaign is:

```powershell
ghostline train-runner-v2 `
  --output artifacts/runner-v2-recoverable-ghost-stage1-r1 `
  --published-v1-init models/ghostline-policy.pt `
  --tiers 3 --directives ghost --ghost-directive-fraction 1 `
  --ghost-training-stage 1 --no-curriculum `
  --training-seed-start 740000 --initial-validation-cursor 6700 `
  --envs 6 --rollout 512 --epochs 4 --minibatch-envs 3 `
  --learning-rate 5e-5 --entropy-coefficient 0.003 --gae-lambda 0.98 `
  --self-imitation-coefficient 0.05 `
  --validation-interval 100 --validation-episodes 100 `
  --validation-batch-size 10 --max-updates 1200
```

Stages 2, 3, and finally 0 initialize from the preceding stage's selected
checkpoint and use non-overlapping seed/cursor allocations. A stage advances
only after two deterministic validation windows reach its declared gate; the
full roster then has to pass the ordinary tier gate. A DAgger corpus is not
collected from the current v1 teacher because its v2 tier-3 qualification is
far below the policy threshold.

V2 success means both extraction and directive completion. Greed keeps the
objective, extraction gate, map cue, and shaping potential on unfinished
terminals after ordinary quota; ghost and speed may still extract after
missing their constraint, but receive only the bounded partial outcome and
cannot pass validation. This prevents reward, observation, mechanics, and
checkpoint selection from optimizing different tasks.

## V2 security learner

The shared dependency change binds the security environment to fingerprint
`1cc51952a7311dba146fe486b0a16babb48f77563fa93a06f5591d2e29a76b9d`.
Every earlier developmental security checkpoint, including those bound to
`97dfb60808aef79add8b9b67992daa03694d8a173c70d2fb1e20687e1d66c7c9`,
is diagnostic evidence only and cannot initialize, oppose, or be selected for
this contract.

The security benchmark uses parameter-shared recurrent MAPPO. One actor serves
all operative roles, but deployment remains decentralized: each agent receives
only its own observation and recurrent state.

The actor applies explicit role FiLM and uses an intent-conditioned target
pointer. It can therefore rank the same public doorway differently for SEAL,
PINCER, PURSUE, and INTERCEPT while retaining exact conditional masking.

The actor factorizes its policy over:

- ten semantic intents;
- ten public target rows;
- five radio messages;
- a binary role-gated ability.

All factors are masked before sampling and loss computation. A conditional
intent-by-target mask is applied during rollout, re-evaluation, and entropy
calculation, so PPO scores the same joint support it sampled. PINCER and SEAL
operate on public escape-route/door targets. The policy never receives the
runner's hidden objective, heading, or unseen exact position.

The centralized training critic is permutation-aware and agent-specific. It
encodes each operative block with shared weights, pools the active team with an
explicit presence mask, combines that with mission/facility context, and emits
one value for each operative slot. This matches the per-agent reward:

`shared team outcome + bounded attributed potential shaping`.

Inactive slots are removed from GAE, value loss, policy loss, entropy, and
normalization. This prevents padded agents and agents that disappear at an
episode boundary from contaminating gradients.

## Security reward ledger

Every security decision reports a bounded component ledger:

| Component | Purpose |
|---|---|
| `damage` | team credit for integrity damage |
| `contact_acquisition` | one first-contact credit per operative and episode |
| `runner_data` | cost when the runner secures data |
| `radio_assist` | capped first-information sharing credit |
| `invalid_action` | cost after mask/compatibility validation |
| `formation` | small bounded anti-stacking cost |
| `potential` | discount-matched team containment shaping |
| `terminal` | dominant stop/extraction outcome |
| per-agent shaping | discount-matched route coverage and awareness attribution |

The operative that establishes a new first contact receives a small one-time
attributed credit. Its per-agent component ledger is exact and the episode-level
contact set prevents reacquisition farming.

The team potential combines geodesic escape-route coverage, awareness, trace,
and the runner's partial mission progress. It is bounded before differencing.
Agent shaping is bounded separately. Reward components are summed exactly once;
tests assert the reported total and prevent repeated HOLD/detection farming.

The potential uses the same discount as GAE. Changing `gamma` without changing
the environment reward discount is a contract error.

## Opponent curriculum

Training one side forever against a fixed scripted opponent overfits the
opponent rather than the game. The first v2 campaigns establish compatible
runner and security snapshots. After those exist, the staged protocol is:

1. verify both deterministic tactical controllers;
2. warm the runner against scripted/frozen security;
3. freeze a runner snapshot and train security against a mixture of scripted,
   published-v1-compatible, and v2 snapshots where contract-compatible;
4. freeze the selected security snapshot and continue runner PPO;
5. alternate only after held-out regression gates pass;
6. preserve an earlier-opponent replay mixture to limit cycling.

`ghostline co-train-v2` automates this as concurrent frozen generations.
Opponent updates occur between generations, never mid-rollout. Every checkpoint records
the exact opponent hashes and mixture. Security accepts a repeatable
`--runner-pool` containing published-v1 adapters and/or native v2 runner
snapshots, with `--scripted-opponent-fraction` retaining the tactical baseline.

The coordinator also owns the host resource contract. Trainer subprocesses run
at below-normal Windows priority, numerical libraries are capped to one thread,
and the full process tree inherits a 50% logical-CPU affinity ceiling. The
long-run laptop baseline uses eight runner and four security environments; the
ceiling is enforced independently of worker behavior rather than inferred from
an average utilization sample.
Runner training accepts a repeatable `--security-opponent`; its actor receives
only the same local observations available during deployment, and exact resume
reconstructs its recurrent opponent state by action replay. Alternation begins
only after both first-stage validated champions exist. A result against one
training opponent is not a general security/runner claim.

## Curriculum and checkpoint selection

Tier promotion requires two consecutive held-out passes. After promotion,
sampling retains earlier tiers to prevent forgetting. At the full v2
distribution, half the budget targets the current difficult distribution and
half replays prior tiers and opponent snapshots.

Runner selection order:

1. worst-tier validation success;
2. tier-6 success;
3. damage;
4. trace;
5. path efficiency;
6. completion time and inference cost.

Security selection order:

1. worst-tier stop rate;
2. tier-6 stop rate;
3. all-tier stop rate;
4. damage and detections caused;
5. delay and path interception quality.

No final-test slice participates in architecture, reward, curriculum, or
checkpoint selection.

## Required baselines and ablations

Compare at equal environment-step budgets and multiple seeds:

- random legal runner/security;
- deterministic fair runner and tactical security;
- feedforward PPO/MAPPO;
- recurrent learner without adaptive curriculum;
- recurrent learner without per-agent critic/credit assignment;
- v2 runner without field-target encoder;
- final recurrent curriculum learner;
- frozen-opponent versus alternating frozen-opponent training.

Comparative claims require confidence intervals, not one run.

## Preflight before long training

All of the following must pass from a clean install:

1. full tests;
2. Gymnasium checker and PettingZoo parallel API;
3. exact 288-action round-trip and all factor masks;
4. 10,000-seed v2 readiness fuzz with zero failures;
5. deterministic replay for representative tiers/directives;
6. finite runner PPO smoke with a checkpoint/resume cycle;
7. finite MAPPO smoke with a checkpoint/resume cycle;
8. environment and optimizer throughput reports;
9. stale-checkpoint rejection for runner and security;
10. a frozen experiment manifest with dependencies, hardware, configuration,
    source commit, fingerprints, and seed namespaces.

Both trainers now implement this manifest and reserve the word `champion` for
a checkpoint selected by held-out validation. A budget-limited smoke without
validation produces `last-policy.pt`, never a misleading champion.

The 2026-07-28 preflight completed the 10,000-seed v2 audit with zero final
readiness failures, runner PPO fresh/resume, MAPPO fresh/resume against a mixed
frozen runner pool, exact terminal reward ledgers, a 1,000-transition v2
PyTorch/ONNX parity pass, isolated-wheel play, source-archive verification,
and the human-only web build. The measured Windows CPU throughput was 2,039
aggregate decisions per second (12,234 simulation ticks per second), below the
aspirational 5,000-decision target; worker count therefore must be calibrated
on the long-run host rather than assumed from core count.

The current pre-migration `models/ghostline-security.pt` is invalid for v2.
It may remain as historical evidence, but training, launcher selection, and
evaluation must reject it until replaced by a current-fingerprint checkpoint.

### What a finite smoke does not cover

The runner and security smokes prove that collection, loss, checkpointing, and
resume run and stay finite. They do not exercise learning dynamics, and the
preflight list must not be read as if they did. A smoke sized to a few hundred
decisions completes zero episodes, so no terminal reward ever reaches a value
target, and its explained variance describes only in-episode shaping.

Two consequences shape the first long campaign:

- Raw ledgers retain the `+20` directive-complete extraction and containment
  outcomes, while both critics train in fixed `0.05` scaled units. This keeps
  the conventional absolute value clip meaningful without a moving
  normalization statistic.
- The published-v1 value head is multiplied by the same fixed scale during
  overlap transplant. The full-horizon CUDA calibration then measured runner
  value loss `0.0045`, explained variance `0.62`, and finite gradients over
  8,192 samples.

## Final evaluation

V2 runner acceptance keeps the published standard:

- at least 95% success on tiers 1-5;
- at least 85% on tier 6;
- 500 unseen seeds per tier;
- Wilson 95% intervals;
- failure taxonomy, time, trace, damage, optional data, and path efficiency;
- Python/ONNX deterministic action parity on at least 1,000 recurrent
  transitions.

Version-explicit release commands are:

```powershell
ghostline evaluate-runner-v2 --model artifacts/runner-v2/ppo/best.pt --directives standard,ghost,speed,greed --episodes-per-tier 500 --seed-start 20000000 --slice-manifest benchmarks/runner-v2/final-test-slices.json --output benchmarks/runner-v2/final-test-20m.json
ghostline export-runner-v2 --model artifacts/runner-v2/ppo/best.pt --output models/ghostline-runner-v2.onnx --parity-samples 1000
```

Security evaluation reports stop rate with Wilson intervals, runner progress,
damage, detections, delay, team formation, reward components, and policy
latency against multiple frozen runner opponents. A security team is not called
strong based only on increasing episode duration or beating one scripted
runner.

No “better than a real player” claim is published until a matched-seed human
cohort is collected under a locked protocol.
