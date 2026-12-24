#!/usr/bin/env python3
"""Train a runner and a team of guards against each other.

    python scripts/heist_team_train.py --out runs/team --decisions 20e6
    python scripts/heist_team_train.py --out runs/team --resume

``--device cuda`` learns on a graphics card (needs PyTorch), everything else is
the same. Stop it with Ctrl-C, or by making a file called STOP in the run's
folder: it finishes the update, saves and says so. ``--resume`` goes on from the
last save as if it had never stopped.
"""

from __future__ import annotations

import argparse
from dataclasses import fields
from pathlib import Path

from heist_team_common import BRAIN

from ghostline.heist.team.trainer import Config, Trainer, config_from


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--resume", action="store_true")
    parser.add_argument("--fresh-runner", action="store_true", help="start the runner from nothing instead of the released agent")
    parser.add_argument("--updates", type=int, help="stop after this many updates, for a test")
    for f in fields(Config):
        if f.default is None or isinstance(f.default, (int, float, str)):
            parser.add_argument(f"--{f.name.replace('_', '-')}", type=str if f.default is None else type(f.default))
    parser.add_argument("--learn", nargs="+", choices=("runner", "guards"))
    parser.add_argument("--difficulty", nargs=2, type=float)
    args = {k: v for k, v in vars(parser.parse_args()).items() if v is not None}
    resume, fresh, updates = args.pop("resume"), args.pop("fresh_runner"), args.pop("updates", None)
    args = {k: tuple(v) if isinstance(v, list) else v for k, v in args.items()}
    saved = Path(args.get("out", Config.out)) / "config.json"
    if resume and saved.exists():
        config = config_from(saved)
        for k, v in args.items():
            setattr(config, k, v)
    else:
        config = Config(**{**({} if fresh else {"runner_from": str(BRAIN)}), **args})
    trainer = Trainer(config, resume)
    try:
        trainer.run(updates)
    finally:
        trainer.close()


if __name__ == "__main__":
    main()
