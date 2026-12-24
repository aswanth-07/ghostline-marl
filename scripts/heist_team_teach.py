#!/usr/bin/env python3
"""Give a new team a head start by copying a scripted one.

    python scripts/heist_team_teach.py --out runs/taught.npz --team rule --nights 400

Then train from there: scripts/heist_team_train.py --guards-from runs/taught.npz
"""

from __future__ import annotations

import argparse
import time
from pathlib import Path

import heist_team_common  # noqa: F401

from ghostline.heist.team import lessons
from ghostline.heist.team.trainer import Math, Table


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--team", default="rule")
    parser.add_argument("--nights", type=int, default=400)
    parser.add_argument("--passes", type=int, default=8)
    parser.add_argument("--device", default="numpy")
    a = parser.parse_args()
    table = Table(1, 1, math=Math(a.device))
    table.close()
    began = time.monotonic()
    data = lessons.collect(table.schema, a.nights, a.team)
    print(f"{len(data[3])} answers from {a.nights} nights in {(time.monotonic() - began) / 60:.1f} minutes", flush=True)
    net = table.nets.fresh("guards", seed=11)
    about = lessons.teach(net, data, a.passes)
    a.out.parent.mkdir(parents=True, exist_ok=True)
    table.nets.write("guards", a.out, net.get(), teacher=a.team, **about)
    print(f"saved {a.out} after {(time.monotonic() - began) / 60:.1f} minutes")


if __name__ == "__main__":
    main()
