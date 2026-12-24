"""Export golden fixtures that pin the JavaScript arcade to the Python game.

The browser arcade re-implements the deterministic generator, simulation and
observation contract in JavaScript so the site loads without a Python runtime.
This script records what the released Python code does, in a form the Node
test suite can check bit for bit:

* numpy RNG streams (SeedSequence, PCG64, integers, random, uniform, shuffle);
* canonical level digests for many seeds at every level;
* policy episodes: per-decision observation and state digests, the ONNX
  action, and a sample of logits;
* human-style episodes driven one tick at a time by held random inputs;
* reference values for the float helpers the port relies on.

Every float is serialised through its IEEE-754 bytes so formatting can never
hide a one-bit difference. Run from the repository root:

    .\\.venv\\Scripts\\python.exe scripts\\export_web_parity.py
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import math
from pathlib import Path
import random
import struct
import sys
import time
from typing import Any, Iterable

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from ghostline.env import GhostlineEnv  # noqa: E402
from ghostline.generation import LevelGenerator  # noqa: E402
from ghostline.simulation import GhostlineSimulation  # noqa: E402
from ghostline.types import Action  # noqa: E402

FIXTURE_DIR = ROOT / "web" / "arcade" / "tests" / "fixtures"
OBSERVATION_KEYS = (
    "ego",
    "objective",
    "local_grid",
    "targets",
    "target_mask",
    "entities",
    "entity_mask",
    "rays",
    "action_mask",
)


def f32(value: float) -> str:
    return struct.pack("<f", float(value)).hex()


def f64(value: float) -> str:
    return struct.pack("<d", float(value)).hex()


def point(values: Iterable[float]) -> str:
    return ",".join(f32(v) for v in values)


def canonical_level(level) -> str:
    lines = [
        " ".join(
            str(item)
            for item in (
                "L",
                level.seed,
                level.tier,
                level.grid.shape[0],
                level.grid.shape[1],
                level.quota,
                level.mission_seconds,
                level.pulse_charges,
                int(level.response_drones),
                f64(level.drone_trace_threshold),
            )
        ),
        "G " + "/".join("".join(str(int(v)) for v in row) for row in level.grid),
    ]
    for room in level.rooms:
        lines.append(
            f"R {room.room_id} {room.column} {room.row} {room.role} {room.x} {room.y} "
            f"{room.width} {room.height} {room.variant}"
        )
    for door in level.doors:
        lines.append(f"D {door.tile[0]} {door.tile[1]} {door.room_a} {door.room_b}")
    for prop in level.props:
        lines.append(
            f"P {prop.kind} {prop.tile_x} {prop.tile_y} {prop.width} {prop.height} {int(prop.blocking)}"
        )
    for terminal in level.terminals:
        lines.append(
            f"T {terminal.terminal_id} {point(terminal.position)} {terminal.value} {f64(terminal.hack_seconds)}"
        )
    for camera in level.cameras:
        lines.append(
            f"C {camera.camera_id} {point(camera.position)} {f64(camera.angle)} "
            f"{f64(camera.base_angle)} {f64(camera.sweep)} {f64(camera.speed)}"
        )
    for guard in level.guards:
        patrol = ";".join(point(p) for p in guard.patrol)
        lines.append(f"U {guard.guard_id} {point(guard.position)} {int(guard.grade)} {patrol}")
    lines.append(f"S {point(level.spawn)}")
    lines.append(f"E {point(level.extraction)}")
    for room_id in sorted(level.adjacency):
        lines.append(f"A {room_id}:{','.join(str(v) for v in level.adjacency[room_id])}")
    return "\n".join(lines)


def canonical_state(sim: GhostlineSimulation) -> str:
    # Angles that pass through sin/cos/atan2 are recorded at float32 precision:
    # platform math libraries (including CPython on different CPUs) may differ
    # in the last bit of a double, which is not a rules difference.
    scalars = [
        "t",
        sim.elapsed_ticks,
        point(sim.player),
        point(sim.velocity),
        point(sim.heading),
        sim.integrity,
        f64(sim.trace),
        f64(sim.trace_floor),
        f64(sim.max_trace),
        f64(sim.dash_energy),
        sim.pulse_charges,
        f64(sim.pulse_cooldown),
        f64(sim.damage_cooldown),
        sim.data,
        int(sim.extracted),
        int(sim.terminated),
        int(sim.truncated),
        sim.fail_reason,
        int(sim.lockdown),
        sim.detections,
        sim.damage_taken,
        sim.damage_by_guard,
        sim.damage_by_drone,
        sim.pulses_used,
        sim.hacks_completed,
        sim.optional_data,
        f64(sim.distance_travelled),
        -1 if sim._active_hack is None else sim._active_hack,
        -1 if sim.objective_terminal_id is None else sim.objective_terminal_id,
        int(sim._was_seen),
        int(sim._pulse_latched),
        int(sim._dash_latched),
        int(sim._drone_warning_emitted),
        int(sim._seen_by_guard),
    ]
    lines = [" ".join(str(v) for v in scalars)]
    lines.append("x " + "".join("1" if v else "0" for v in sim.explored.reshape(-1)))
    for camera in sim.level.cameras:
        lines.append(
            f"c {camera.camera_id} {f32(camera.angle)} {f64(camera.disabled_for)} "
            f"{int(camera.detected)} {f64(camera.awareness)}"
        )
    for guard in sim.level.guards:
        lines.append(
            " ".join(
                str(v)
                for v in (
                    "g",
                    guard.guard_id,
                    point(guard.position),
                    guard.patrol_index,
                    f32(guard.facing),
                    int(guard.mode),
                    f64(guard.mode_seconds),
                    point(guard.last_known),
                    point(guard.velocity),
                    f64(guard.hit_cooldown),
                    f64(guard.radio_jammed_for),
                    f64(guard.awareness),
                    f64(guard.stuck_seconds),
                    f64(guard.attack_windup),
                    f64(guard.patrol_pause_seconds),
                    guard.stimulus,
                )
            )
        )
    for drone in sim.drones:
        lines.append(
            f"d {drone.drone_id} {point(drone.position)} {f32(drone.facing)} {f64(drone.disabled_for)} "
            f"{f64(drone.hit_cooldown)} {f64(drone.attack_windup)}"
        )
    for terminal in sim.level.terminals:
        lines.append(f"m {terminal.terminal_id} {f64(terminal.progress)} {int(terminal.completed)}")
    for guard_id in sorted(sim._guard_waypoints):
        goal, target = sim._guard_waypoints[guard_id]
        lines.append(f"w {guard_id} {goal[0]},{goal[1]} {point(target)}")
    for drone_id in sorted(sim._drone_waypoints):
        goal, target = sim._drone_waypoints[drone_id]
        lines.append(f"v {drone_id} {goal[0]},{goal[1]} {point(target)}")
    return "\n".join(lines)


def digest(text: str, length: int = 16) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:length]


def observation_bytes(observation: dict[str, np.ndarray]) -> bytes:
    chunks = []
    for key in OBSERVATION_KEYS:
        value = np.asarray(observation[key])
        if value.dtype == np.float32:
            chunks.append(value.astype("<f4").tobytes())
        elif value.dtype == np.int8:
            chunks.append(value.tobytes())
        else:
            raise TypeError(f"unexpected observation dtype for {key}: {value.dtype}")
    return b"".join(chunks)


def observation_digest(observation: dict[str, np.ndarray]) -> str:
    return hashlib.sha256(observation_bytes(observation)).hexdigest()[:16]


# ---------------------------------------------------------------- RNG streams
def rng_fixture() -> dict[str, Any]:
    records: list[dict[str, Any]] = []
    for seed, tier, attempt in ((0, 1, 0), (10101, 3, 2), (2_000_000, 6, 0), (1_047_023, 6, 31), (4_294_967_295, 2, 5)):
        state = np.random.SeedSequence([seed, tier, attempt]).generate_state(1)[0]
        records.append({"kind": "seedseq", "entropy": [seed, tier, attempt], "state": int(state)})
    for seed in (0, 1, 12345, 3_141_592_653, 4_294_967_295):
        sequence = np.random.SeedSequence(seed)
        words = [int(v) for v in sequence.generate_state(4, np.uint64)]
        generator = np.random.default_rng(seed)
        draws: list[Any] = []
        for step in range(40):
            mode = step % 5
            if mode == 0:
                draws.append(["integers", step % 7 + 1, int(generator.integers(0, step % 7 + 1))])
            elif mode == 1:
                draws.append(["random", f64(generator.random())])
            elif mode == 2:
                draws.append(["uniform", f64(generator.uniform(0.0, math.tau))])
            elif mode == 3:
                items = list(range(step % 9 + 1))
                generator.shuffle(items)
                draws.append(["shuffle", step % 9 + 1, items])
            else:
                draws.append(["integers", 1000 + step, int(generator.integers(0, 1000 + step))])
        records.append({"kind": "stream", "seed": seed, "words": [str(w) for w in words], "draws": draws})
    return {"records": records}


# ------------------------------------------------------------- level digests
def level_fixture(seeds_per_tier: int, detail_count: int) -> dict[str, Any]:
    generator = LevelGenerator()
    digests: list[list[Any]] = []
    detail: list[dict[str, Any]] = []
    sources = random.Random(7)
    for tier in range(1, 7):
        seeds = [0, 1, 42, 10101, 2_000_000 + tier * 100_000, 1_000_000 + (tier - 1) * 8_000]
        while len(seeds) < seeds_per_tier:
            seeds.append(sources.randrange(0, 2_147_483_647))
        for seed in seeds[:seeds_per_tier]:
            level = generator.generate(seed=seed, tier=tier)
            text = canonical_level(level)
            digests.append([seed, tier, digest(text, 64)])
            if len(detail) < detail_count and seed in (0, 42):
                detail.append({"seed": seed, "tier": tier, "text": text})
    return {"digests": digests, "detail": detail}


# ---------------------------------------------------------- policy episodes
def policy_episode(policy, seed: int, tier: int, *, logits_limit: int) -> dict[str, Any]:
    env = GhostlineEnv(seed=seed, tier=tier)
    observation, _ = env.reset(seed=seed)
    hidden = np.zeros((1, 1, policy.hidden_size), dtype=np.float32)
    actions: list[int] = []
    observations = [observation_digest(observation)]
    states = [digest(canonical_state(env.sim))]
    logits_sample: list[list[str]] = []
    values: list[str] = []
    while True:
        feed = {key: np.expand_dims(np.asarray(value), 0) for key, value in observation.items()}
        feed["hidden"] = hidden
        logits, value, hidden = policy.session.run(None, feed)
        action = int(np.argmax(logits[0]))
        actions.append(action)
        if len(logits_sample) < logits_limit:
            logits_sample.append([f32(v) for v in logits[0]])
            values.append(f32(value[0]))
        observation, _, terminated, truncated, info = env.step(action)
        observations.append(observation_digest(observation))
        states.append(digest(canonical_state(env.sim)))
        if terminated or truncated:
            break
    return {
        "kind": "policy",
        "seed": seed,
        "tier": tier,
        "actions": actions,
        "obs": observations,
        "state": states,
        "logits": logits_sample,
        "values": values,
        "success": bool(env.sim.extracted),
        "fail_reason": env.sim.fail_reason,
        "ticks": int(env.sim.elapsed_ticks),
        "data": int(env.sim.data),
    }


# ------------------------------------------------------ human-style episodes
def human_episode(seed: int, tier: int, *, stream_seed: int, max_ticks: int) -> dict[str, Any]:
    sim = GhostlineSimulation(seed=seed, tier=tier)
    chooser = random.Random(stream_seed)
    runs: list[list[int]] = []
    states: list[list[Any]] = [[0, digest(canonical_state(sim))]]
    ticks = 0
    while ticks < max_ticks and not (sim.terminated or sim.truncated):
        move = chooser.randrange(0, 9)
        dash = chooser.random() < 0.25
        pulse = chooser.random() < 0.08
        action = Action(move=move, dash=dash, pulse=pulse).encode()
        hold = chooser.randrange(3, 40)
        runs.append([action, hold])
        decoded = Action.decode(action)
        for _ in range(hold):
            if sim.terminated or sim.truncated or ticks >= max_ticks:
                break
            sim.advance(decoded, ticks=1)
            ticks += 1
            if ticks % 15 == 0:
                states.append([ticks, digest(canonical_state(sim))])
    states.append([ticks, digest(canonical_state(sim))])
    return {
        "kind": "human",
        "seed": seed,
        "tier": tier,
        "runs": runs,
        "max_ticks": max_ticks,
        "state": states,
        "success": bool(sim.extracted),
        "fail_reason": sim.fail_reason,
    }


# ------------------------------------------------------------ math vectors
def math_fixture(count: int) -> dict[str, Any]:
    chooser = random.Random(99)
    hypot: list[list[str]] = []
    trig: list[list[str]] = []
    atan2: list[list[str]] = []
    dot: list[list[str]] = []
    for _ in range(count):
        a = chooser.uniform(-2000.0, 2000.0)
        b = chooser.uniform(-2000.0, 2000.0)
        if chooser.random() < 0.5:
            a = float(np.float32(a))
            b = float(np.float32(b))
        hypot.append([f64(a), f64(b), f64(math.hypot(a, b))])
        angle = chooser.uniform(-20.0, 20.0)
        trig.append([f64(angle), f64(math.sin(angle)), f64(math.cos(angle))])
        atan2.append([f64(a), f64(b), f64(math.atan2(a, b))])
        u = np.asarray((chooser.uniform(-1, 1), chooser.uniform(-1, 1)), dtype=np.float32)
        v = np.asarray((chooser.uniform(-1, 1), chooser.uniform(-1, 1)), dtype=np.float32)
        dot.append([f32(u[0]), f32(u[1]), f32(v[0]), f32(v[1]), f32(np.dot(u, v))])
    for a, b in ((0.0, 0.0), (0.0, 5.0), (3.0, 4.0), (1e-300, 1e-300), (1.0, 1e-17)):
        hypot.append([f64(a), f64(b), f64(math.hypot(a, b))])
    return {"hypot": hypot, "trig": trig, "atan2": atan2, "dot": dot}


def write_fixture(name: str, payload: dict[str, Any]) -> Path:
    FIXTURE_DIR.mkdir(parents=True, exist_ok=True)
    path = FIXTURE_DIR / f"{name}.json.gz"
    raw = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    path.write_bytes(gzip.compress(raw, mtime=0))
    return path


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--model", type=Path, default=ROOT / "models" / "ghostline-policy.onnx")
    parser.add_argument("--levels-per-tier", type=int, default=120)
    parser.add_argument("--quick", action="store_true", help="smaller fixture for iteration")
    arguments = parser.parse_args()

    started = time.perf_counter()
    print("rng:", write_fixture("rng", rng_fixture()))
    print("math:", write_fixture("math", math_fixture(400 if arguments.quick else 1000)))
    print(
        "levels:",
        write_fixture(
            "levels",
            level_fixture(12 if arguments.quick else arguments.levels_per_tier, detail_count=4),
        ),
    )

    from ghostline.inference import OnnxGhostlinePolicy

    policy = OnnxGhostlinePolicy(arguments.model)
    # The arcade's map selector contracts come first: the closed-loop test
    # replays them with the browser policy and requires the recorded outcome.
    showcase = [
        (1_000_001, 1), (1_008_017, 2), (1_016_006, 3), (1_024_014, 4), (1_032_013, 5),
        (1_040_011, 6), (2_000_000, 6),
    ]
    extra = [] if arguments.quick else [
        (1_007_004, 1), (1_015_005, 2), (1_023_012, 3), (1_031_013, 4), (1_039_028, 5), (1_047_023, 6),
        (10101, 1), (42, 2), (7, 3), (1_024_000, 3), (1_032_000, 4), (99, 4),
        (1_040_111, 5), (5, 5), (1_048_001, 6), (1_048_777, 6), (123_456, 6), (2_600_001, 6),
    ]
    episodes = [
        policy_episode(policy, seed, tier, logits_limit=24)
        for seed, tier in showcase + extra
    ]
    print("policy episodes:", write_fixture("policy-episodes", {"episodes": episodes}))
    summary = [(e["seed"], e["tier"], e["success"], len(e["actions"])) for e in episodes]
    print(summary)

    human_specs = [(10101, 1), (42, 2), (7, 3), (99, 4), (5, 5), (123_456, 6), (2_000_000, 6)]
    if not arguments.quick:
        human_specs += [(seed, tier) for tier in range(3, 7) for seed in (11, 12, 13)]
    humans = [
        human_episode(seed, tier, stream_seed=seed * 7 + tier, max_ticks=3600 if arguments.quick else 9000)
        for seed, tier in human_specs
    ]
    print("human episodes:", write_fixture("human-episodes", {"episodes": humans}))
    print(f"done in {time.perf_counter() - started:.1f}s")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
