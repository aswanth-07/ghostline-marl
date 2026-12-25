#!/usr/bin/env python3
"""Train a runner and a team of guards against each other.

    python scripts/heist_team_train.py --out runs/team --decisions 20e6 --runner-from runs/school/runner.npz --guards-from runs/taught.npz
    python scripts/heist_team_train.py --out runs/team --resume

Needs PyTorch. ``--device cuda`` learns on a graphics card, everything else is
the same. Stop it with Ctrl-C, or by making a file called STOP in the run's
folder: it finishes the update, saves and says so. ``--resume`` goes on from the
last save as if it had never stopped.
"""

from __future__ import annotations

import argparse
from dataclasses import fields
from pathlib import Path

import heist_team_common  # noqa: F401

from ghostline.heist.team.trainer import Config, config_from, run


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--resume", action="store_true")
    parser.add_argument("--updates", type=int, help="stop after this many updates, for a test")
    for f in fields(Config):
        if f.default is None or isinstance(f.default, (int, float, str)):
            kind = str if f.default is None else (lambda x: x.lower() in ("1", "true", "yes", "on")) if isinstance(f.default, bool) else type(f.default)
            parser.add_argument(f"--{f.name.replace('_', '-')}", type=kind)
    parser.add_argument("--learn", nargs="+", choices=("runner", "guards"))
    parser.add_argument("--difficulty", nargs=2, type=float)
    parser.add_argument("--steady", nargs=3, type=float, help="how sure the runner's way, pace and hands are; below 1 is surer than what it learned by watching")
    args = {k: v for k, v in vars(parser.parse_args()).items() if v is not None}
    resume, updates = args.pop("resume"), args.pop("updates", None)
    args = {k: tuple(v) if isinstance(v, list) else v for k, v in args.items()}
    saved = Path(args.get("out", Config.out)) / "config.json"
    if resume and saved.exists():
        config = config_from(saved)
        for k, v in args.items():
            setattr(config, k, v)
    else:
        config = Config(**args)
    run(config, resume, updates)


if __name__ == "__main__":
    main()
