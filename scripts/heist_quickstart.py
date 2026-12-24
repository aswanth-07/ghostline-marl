"""Heist training in one file: look, act, train a minute, score, export.

    python scripts/heist_quickstart.py

Needs Node 18 or newer beside this package. Everything lands in runs/quickstart.
"""

from __future__ import annotations

import os

# one matrix thread each: the games need the cores more
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
os.environ.setdefault("MKL_NUM_THREADS", "1")

import numpy as np  # noqa: E402

from ghostline.heist import HeistBatch  # noqa: E402
from ghostline.heist.learn import Config, train  # noqa: E402
from ghostline.heist.protocol import compare, episodes, play, score  # noqa: E402

OUT = "runs/quickstart"


def look() -> None:
    """Step a few games by hand."""

    rng = np.random.default_rng(0)
    with HeistBatch(8, difficulty=2.0) as games:
        games.reset(seed=1)
        print(f"{games.num_envs} games, {games.obs_size} numbers each, choices {games.action_sizes}")
        people = games.unpack("people")  # one named part of the observation, (games, 8, columns)
        print(f"people in view in each game: {people[..., 0].sum(-1).astype(int).tolist()}")
        for _ in range(600):  # a minute of play
            games.step(np.stack([rng.integers(0, n, games.num_envs) for n in games.action_sizes], 1))
            for end in games.ends:
                print(f"  {end['outcome']:>8} after {end['seconds']:.0f} s with {end['goals']} of {end['goals_total']} goals, seen {end['spotted']} times")


def main() -> None:
    look()
    print("\nTraining for a minute. The lesson rises by itself as the agent wins.")
    rows = []
    policy = train(Config(minutes=1.0, out=OUT), lambda row: rows.append(row) or (len(rows) % 10 == 1 and print(f"  {row['seconds']:>4.0f} s  lesson {row['frontier']:.1f}")))
    print("\nAgainst the scripted players at difficulty 1, on 40 buildings nobody trained on:")
    fixed = episodes("validation", rungs=[4.0], count=40)
    print(compare([{"player": name, **score(play(who, fixed))} for name, who in (("random", "random"), ("walker", "walker"), ("this agent", policy))]))
    policy.export(f"{OUT}/agent.json")  # the browser game and clip.mjs play this file
    print(f"\nWatch it: node web/arcade/src/heist/rl/clip.mjs run.mp4 --players {OUT}/agent.json --rung 4 --seed 100000 --look game")


if __name__ == "__main__":
    main()
