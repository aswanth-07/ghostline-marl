"""How fast the heist environment runs here, and where the time goes.

    python scripts/heist_benchmark.py [--seconds 4] [--game heist|sample] [--out speed.json]

Every figure includes building the observation, rewards, resets and the trip to
Python. Actions are random, so agents that survive longer see fewer resets.
"""

from __future__ import annotations

import argparse
import json
import os
import platform
import time

import numpy as np

from ghostline.heist import HeistBatch


def measure(envs: int, workers: int, rung: float, seconds: float, game: str) -> dict[str, float]:
    rng = np.random.default_rng(0)
    with HeistBatch(envs, workers=workers, rung=rung, game=game, seed=3) as batch:
        batch.reset()
        actions = np.stack([rng.integers(0, n, (64, envs)) for n in batch.action_sizes], -1).astype(np.uint8)
        for i in range(20):
            batch.step(actions[i % 64])
        start, steps, episodes = time.perf_counter(), 0, 0
        while time.perf_counter() - start < seconds:
            batch.step(actions[steps % 64])
            episodes += len(batch.ends)
            steps += 1
        spent = time.perf_counter() - start
    return {"envs": envs, "workers": workers, "rung": rung, "steps_per_second": round(steps * envs / spent), "round_trip_us": round(spent / steps * 1e6), "episodes": episodes}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--seconds", type=float, default=3.0)
    parser.add_argument("--game", default="heist")
    parser.add_argument("--rungs", type=float, nargs="+", default=[0.5, 4.0, 6.5, 9.0])
    parser.add_argument("--out")
    args = parser.parse_args()
    cores = os.cpu_count() or 1
    rows, profiles = [], []
    for rung in args.rungs:
        for envs, workers in ((1, 1), (32, 1), (32 * cores, cores)):
            rows.append(measure(envs, workers, rung, args.seconds, args.game))
            print("rung {rung:<4} {envs:>4} games on {workers} workers: {steps_per_second:>8,} steps/s ({round_trip_us} us a round trip)".format(**rows[-1]), flush=True)
        with HeistBatch(1, rung=rung, game=args.game) as batch:
            game = batch.schema["game"]
            profiles.append(batch.call("profile", rung=rung, steps=4000))
        us = profiles[-1]["us"]
        print("          per decision: " + ", ".join(f"{k.replace('_', ' ')} {v:.0f} us" for k, v in us.items()), flush=True)
    if args.out:
        with open(args.out, "w", encoding="utf-8") as handle:
            json.dump({"game": game, "cores": cores, "machine": platform.machine(), "python": platform.python_version(), "speed": rows, "profile": profiles}, handle, indent=1)


if __name__ == "__main__":
    main()
