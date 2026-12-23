"""Score a player on the fixed heist episodes.

    python scripts/heist_eval.py careful
    python scripts/heist_eval.py random walker careful runs/heist/policy.npz
    python scripts/heist_eval.py runs/heist/policy.npz --split test --out result.json
"""

from __future__ import annotations

import argparse
import json
import os
import time
from pathlib import Path

# The games need the cores more than the matrix products do: one thread each is 1.6 times faster overall.
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
os.environ.setdefault("MKL_NUM_THREADS", "1")

from ghostline.heist.net import Policy  # noqa: E402
from ghostline.heist.protocol import LADDER, PER_POINT, SPLITS, compare, episodes, play, score, table  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("players", nargs="+", metavar="player", help="random, wander, walker, rusher, careful or a policy .npz")
    parser.add_argument("--split", choices=tuple(SPLITS), default="validation")
    parser.add_argument("--count", type=int, default=PER_POINT, help="episodes at each point")
    parser.add_argument("--rungs", type=float, nargs="*", help="ladder rungs instead of the whole dial")
    parser.add_argument("--ladder", action="store_true", help="score the lessons below the dial")
    parser.add_argument("--greedy", action="store_true", help="always take the likeliest action")
    parser.add_argument("--guide", choices=("route", "compass"), default="route")
    parser.add_argument("--game", default="heist", choices=("heist", "sample"))
    parser.add_argument("--workers", type=int, default=4)
    parser.add_argument("--out", type=Path, help="write every episode's numbers here as JSON")
    args = parser.parse_args()
    setups = episodes(args.split, LADDER if args.ladder else args.rungs, args.count)
    everyone = []
    for name in args.players:
        began = time.time()
        player = Policy.load(name)[0] if name.endswith(".npz") else name
        results = play(player, setups, game=args.game, greedy=args.greedy, guide=args.guide, workers=args.workers)
        scored = {"player": Path(name).stem, "split": args.split, "guide": args.guide, **score(results)}
        everyone.append({**scored, "results": results})
        if len(args.players) == 1:
            print(table(scored))
        if scored["score"] is not None:
            print(f"{scored['player']}: score {scored['score']:.1%} over the dial, half the heists cleared up to difficulty {scored['cleared']}. {scored['episodes']} episodes in {time.time() - began:.0f} s.", flush=True)
    if len(everyone) > 1:
        print("\n" + compare(everyone))
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(json.dumps(everyone, indent=1))


if __name__ == "__main__":
    main()
