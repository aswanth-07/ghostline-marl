#!/usr/bin/env python3
"""Score runners against teams on nights nobody trained on.

    python scripts/heist_team_score.py --runners skilled expert file:runs/team/runner.npz --teams script rule file:runs/team/guards.npz

Every pair plays the same nights (120 of them unless told otherwise, spread over
settings 2 to 5). Shares are away / caught / out of time. Two more tables say how
well each runner stayed out of sight, and for every tool and weapon how often it
used it and how often that was good for something.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

import heist_team_common  # noqa: F401

from ghostline.heist.team import score


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--runners", nargs="+", required=True)
    parser.add_argument("--teams", nargs="+", required=True)
    parser.add_argument("--nights", type=int, default=120)
    parser.add_argument("--levels", nargs="+", type=float, default=list(score.LEVELS))
    parser.add_argument("--split", choices=("check", "final"), default="check")
    parser.add_argument("--skip", nargs="*", default=[], help="pairs to leave out, as runner,team")
    parser.add_argument("--best", action="store_true", help="always the likeliest choice instead of a draw")
    parser.add_argument("--out", type=Path)
    parser.add_argument("--keep", action="store_true", help="with --out: keep every button and answer too, for web/arcade/src/heist/rl/team/film.mjs")
    a = parser.parse_args()
    skip = {tuple(x.split(",")) for x in a.skip}
    pairs = [(r, t) for r in a.runners for t in a.teams if (r, t) not in skip]
    began = time.monotonic()
    done = score.play(pairs, score.nights(a.split, a.nights, a.levels), sample=not a.best, record=a.keep, say=lambda text: print(text, file=sys.stderr))
    table = score.cells(done)
    print(score.matrix(table, a.runners, a.teams))
    print("\n" + score.quiet_table(table))
    print(f"\n{a.nights} nights a cell, settings {a.levels}, {(time.monotonic() - began) / 60:.1f} minutes\n")
    for pair, c in table.items():
        print(" x ".join(pair), f"{c['seconds']:.0f} s", " ".join(f"{k} {v:.2f}" for k, v in c["watch"].items()))
    if a.out:
        score.save(a.out, done)
        a.out.with_suffix(".cells.json").write_text(json.dumps({",".join(k): v for k, v in table.items()}, indent=1))


if __name__ == "__main__":
    main()
