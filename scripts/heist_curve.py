"""Score the snapshots of a training run on fixed buildings and draw the learning curve.

    python scripts/heist_train.py --minutes 60 --keep-every 2000000 --out runs/heist
    python scripts/heist_curve.py runs/heist
    python scripts/heist_curve.py runs/lessons runs/heist      # one curve through both
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
from pathlib import Path

os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
os.environ.setdefault("MKL_NUM_THREADS", "1")

from ghostline.heist.bridge import find_worker  # noqa: E402
from ghostline.heist.net import Policy  # noqa: E402
from ghostline.heist.protocol import episodes, play, score  # noqa: E402

NAMES = {"skilled": "Its teacher, a skilled script", "careful": "Careful scripted player", "walker": "Shortest way, no care", "random": "Random buttons"}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("runs", type=Path, nargs="+", help="one run, or the lessons and then the run that went on from them")
    parser.add_argument("--count", type=int, default=40, help="buildings at each of the six difficulties")
    parser.add_argument("--players", nargs="*", default=["skilled", "careful"])
    parser.add_argument("--title", default="Heists won as the agent trains")
    parser.add_argument("--workers", type=int, default=os.cpu_count() or 4)
    args = parser.parse_args()
    setups = episodes("validation", (4, 5, 6, 7, 8, 9), args.count)
    run = args.runs[-1]
    first = Policy.load(str(run / "policy.npz"))[0]
    untrained = Policy(first.obs_size, first.heads)
    points = [{"x": 0.0, "steps": 0, "score": score(play(untrained, setups, workers=args.workers))["score"]}]
    for file in [f for r in args.runs for f in [*sorted(r.glob("step-*.npz")), r / "policy.npz"]]:
        policy, meta = Policy.load(str(file))
        if meta["steps"] <= points[-1]["steps"]:
            continue
        won = score(play(policy, setups, workers=args.workers))["score"]
        points.append({"x": round(float(meta["seconds"]) / 60, 1), "steps": int(meta["steps"]), "score": won})
        print(f"{points[-1]['x']:>6.1f} min  {points[-1]['steps']:>12,} decisions  {won:.1%}", flush=True)
    lines = [{"name": NAMES.get(p, p), "score": score(play(p, setups, workers=args.workers))["score"]} for p in args.players]
    ends = [round(float(Policy.load(str(r / "policy.npz"))[1]["seconds"]) / 60, 1) for r in args.runs]
    phases = [{"x": ends[0], "names": ["copying its teacher", "practising alone"]}] if len(ends) == 2 else []
    note = f"Average over difficulty 1 to 6, {len(setups)} buildings it never trained on"
    (run / "curve.json").write_text(json.dumps({"title": args.title, "note": note, "unit": "minutes of training on one four-core machine", "phases": phases, "points": points, "lines": lines}, indent=1))
    subprocess.run(["node", str(find_worker().with_name("curve.mjs")), str(run / "curve.json"), str(run / "curve.png")], check=True)
    print(run / "curve.png")


if __name__ == "__main__":
    main()
