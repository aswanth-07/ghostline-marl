"""Teach an agent by letting it copy a skilled scripted player.

    python scripts/heist_imitate.py --minutes 15 --out runs/lessons
    python scripts/heist_eval.py runs/lessons/policy.npz
    python scripts/heist_train.py --resume runs/lessons/policy.npz --spread 3 9 --warm 20 --lr 1e-4 --out runs/heist

Needs only NumPy and Node, like heist_train.py.
"""

from __future__ import annotations

import argparse
import os

os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
os.environ.setdefault("MKL_NUM_THREADS", "1")

from ghostline.heist.imitate import Lessons, imitate  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--minutes", type=float, default=Lessons.minutes)
    parser.add_argument("--out", default="runs/lessons")
    parser.add_argument("--resume", help="a policy.npz to go on from")
    parser.add_argument("--seed", type=int, default=1)
    parser.add_argument("--envs", type=int, default=Lessons.envs)
    parser.add_argument("--workers", type=int, default=Lessons.workers)
    parser.add_argument("--steps", type=int, default=Lessons.max_steps, help="stop after this many decisions")
    parser.add_argument("--hidden", type=int, nargs="+", default=list(Lessons.hidden))
    parser.add_argument("--watch", type=float, default=Lessons.watch, help="share of the run over which the teacher hands over the pad")
    parser.add_argument("--low", type=float, default=Lessons.low, help="lowest rung")
    parser.add_argument("--high", type=float, default=Lessons.high, help="highest rung")
    parser.add_argument("--lr", type=float, default=Lessons.lr)
    parser.add_argument("--keep", type=float, default=0, help="also keep the agent every so many minutes, for a learning curve")
    parser.add_argument("--teacher", default=Lessons.teacher, help="skilled, careful, walker, or expert")
    parser.add_argument("--game", default="heist", choices=("heist", "sample"))
    args = parser.parse_args()

    def report(row: dict) -> None:
        show = lambda v: " -- " if v is None else f"{v:>4.0%}"  # noqa: E731
        print(f"{row['step']:>10,} decisions  {row['seconds']:>5.0f} s  copies the move {row['agrees']:>4.0%}  wins alone: 1 to 2 {show(row['wins_1_to_2'])}  2 to 4 {show(row['wins_2_to_4'])}  4 to 6 {show(row['wins_4_to_6'])}  {row['steps_per_second']:,} a second", flush=True)

    imitate(Lessons(out=args.out, minutes=args.minutes, max_steps=args.steps, envs=args.envs, workers=args.workers, hidden=tuple(args.hidden), watch=args.watch, low=args.low, high=args.high, lr=args.lr, seed=args.seed, resume=args.resume, keep=args.keep, teacher=args.teacher, game=args.game), report)


if __name__ == "__main__":
    main()
