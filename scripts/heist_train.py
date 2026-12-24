"""Train an agent from scratch with nothing but NumPy and Node.

    python scripts/heist_train.py --minutes 10 --out runs/heist
    python scripts/heist_eval.py runs/heist/policy.npz

The lessons climb by themselves as the agent wins. Add --resume to go on.
"""

from __future__ import annotations

import argparse
import os

# The games need the cores more than the matrix products do: one thread each is 1.6 times faster overall.
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
os.environ.setdefault("MKL_NUM_THREADS", "1")

from ghostline.heist.learn import Config, train  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--minutes", type=float, default=10)
    parser.add_argument("--out", default="runs/heist")
    parser.add_argument("--resume", help="a policy.npz to go on from")
    parser.add_argument("--seed", type=int, default=1)
    parser.add_argument("--envs", type=int, default=128)
    parser.add_argument("--workers", type=int, default=Config.workers, help="game processes, by default one fewer than the cores")
    parser.add_argument("--rung", type=float, help="stay on one rung instead of the automatic lessons")
    parser.add_argument("--steps", type=int, default=Config.max_steps, help="stop after this many decisions")
    parser.add_argument("--gamma", type=float, default=Config.gamma)
    parser.add_argument("--epochs", type=int, default=Config.epochs, help="times each batch of play is learned from")
    parser.add_argument("--lr", type=float, default=Config.lr)
    parser.add_argument("--critic-lr", type=float, help="learning rate of the critic, by default the same")
    parser.add_argument("--horizon", type=int, default=Config.horizon, help="decisions per game between updates")
    parser.add_argument("--lam", type=float, default=Config.lam)
    parser.add_argument("--average", type=float, default=0.0, help="save a running average of the agent, 0.98 remembers about 50 updates")
    parser.add_argument("--promote", type=float, default=Config.promote, help="share of wins that moves the lesson up")
    parser.add_argument("--keep-every", type=int, default=0, help="also keep the agent every so many decisions, for a learning curve")
    parser.add_argument("--start", type=float, default=0.0)
    parser.add_argument("--spread", type=float, nargs=2, metavar=("LOW", "HIGH"), help="deal every rung between these evenly instead, for an agent that already plays")
    parser.add_argument("--warm", type=int, default=0, help="first teach only the critic for this many updates, after heist_imitate.py")
    parser.add_argument("--entropy", type=float, default=Config.entropy, help="how much to value variety")
    parser.add_argument("--reward", choices=("sparse", "milestones"), default="sparse")
    parser.add_argument("--shaping", choices=("none", "potential", "progress"), default="progress")
    parser.add_argument("--shaping-scale", type=float, default=1 / 400, help="what a unit of the way is worth, beside 1 for the win")
    parser.add_argument("--seen-cost", type=float, default=0.0, help="taken off for each second in someone's view")
    parser.add_argument("--hit-cost", type=float, default=0.0, help="taken off for each heart lost")
    parser.add_argument("--habits", action="store_true", help="practise with an urge to leave a hiding place that grows with the wait")
    parser.add_argument("--guide", choices=("route", "compass"), default="route")
    parser.add_argument("--game", default="heist", choices=("heist", "sample"))
    args = parser.parse_args()
    count = [0]

    def report(row: dict) -> None:
        count[0] += 1
        if count[0] % 10 == 1:
            print(f"{row['step']:>10,} steps  {row['seconds']:>6.0f} s  lesson {row['frontier']:.2f}  wins {(row['success'] or 0):>4.0%}  caught {(row['caught'] or 0):>4.0%}  {row['steps_per_second']:,} steps/s", flush=True)

    options = {"reward": args.reward, "shaping": args.shaping, "shapingScale": args.shaping_scale, "seenCost": args.seen_cost, "hitCost": args.hit_cost, "guide": args.guide}
    train(Config(out=args.out, minutes=args.minutes, max_steps=args.steps, gamma=args.gamma, epochs=args.epochs, lr=args.lr, critic_lr=args.critic_lr, horizon=args.horizon, lam=args.lam, average=args.average, promote=args.promote, keep_every=args.keep_every, resume=args.resume, seed=args.seed, envs=args.envs, workers=args.workers, rung=args.rung, start=args.start, spread=args.spread, warm=args.warm, habits=args.habits, entropy=args.entropy, entropy_end=min(args.entropy, Config.entropy_end), game=args.game, options=options), report)


if __name__ == "__main__":
    main()
