"""Rank candidate showcase contracts for the browser arcade's map selector.

Runs the released ONNX policy on validation-namespace seeds for one level and
prints per-episode outcomes, so the showcase maps can be chosen from real,
recorded agent behaviour rather than asserted. Nothing is written.

    .\\.venv\\Scripts\\python.exe scripts\\select_web_showcase.py --tier 4 --episodes 40
"""

from __future__ import annotations

import argparse
from pathlib import Path
import sys

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from ghostline.env import GhostlineEnv  # noqa: E402
from ghostline.inference import OnnxGhostlinePolicy  # noqa: E402
from ghostline.seeds import validation_seed  # noqa: E402
from ghostline.types import Action  # noqa: E402


def run(policy: OnnxGhostlinePolicy, seed: int, tier: int) -> dict[str, float]:
    env = GhostlineEnv(seed=seed, tier=tier)
    observation, _ = env.reset(seed=seed)
    hidden = None
    dashes = pulses = 0
    guard_chases = 0
    while True:
        action, hidden = policy.act(observation, hidden)
        decoded = Action.decode(action)
        dashes += int(decoded.dash)
        pulses += int(decoded.pulse)
        observation, _, terminated, truncated, _ = env.step(action)
        guard_chases = max(guard_chases, sum(int(g.mode) == 4 for g in env.sim.level.guards))
        if terminated or truncated:
            break
    sim = env.sim
    return {
        "seed": seed,
        "success": bool(sim.extracted),
        "seconds": round(sim.elapsed_seconds, 1),
        "detections": sim.detections,
        "damage": sim.damage_taken,
        "pulses": sim.pulses_used,
        "dash_decisions": dashes,
        "max_trace": round(sim.max_trace, 1),
        "drones": len(sim.drones),
        "max_chasers": guard_chases,
        "data": sim.data,
        "quota": sim.level.quota,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--tier", type=int, required=True)
    parser.add_argument("--episodes", type=int, default=40)
    parser.add_argument("--start", type=int, default=0)
    parser.add_argument("--model", type=Path, default=ROOT / "models" / "ghostline-policy.onnx")
    arguments = parser.parse_args()
    policy = OnnxGhostlinePolicy(arguments.model)
    rows = [
        run(policy, validation_seed(arguments.tier, episode), arguments.tier)
        for episode in range(arguments.start, arguments.start + arguments.episodes)
    ]
    successes = sum(row["success"] for row in rows)
    print(f"level {arguments.tier}: {successes}/{len(rows)} successful")
    header = list(rows[0])
    print("  ".join(header))
    for row in rows:
        print("  ".join(str(row[key]) for key in header))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
