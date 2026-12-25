#!/usr/bin/env python3
"""Teach the runner to find its own way, from nothing.

    python scripts/heist_team_school.py --out runs/school --minutes 60
    python scripts/heist_team_school.py --out runs/school --minutes 60 --resume

Needs PyTorch. ``--device cuda`` learns on a graphics card. A file called STOP in
the run's folder ends it after the update it is in, with everything saved.
"""

from __future__ import annotations

import argparse
from dataclasses import fields

import heist_team_common  # noqa: F401

from ghostline.heist.team.school import Config, run


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--resume", action="store_true")
    parser.add_argument("--pay", nargs="*", default=[], help="name=value, to change what something is worth")
    parser.add_argument("--steady", nargs=3, type=float, help="how sure the runner's way, pace and hands are; below 1 is surer than what it learned by watching")
    for f in fields(Config):
        if f.default is None or isinstance(f.default, (int, float, str)):
            parser.add_argument(f"--{f.name.replace('_', '-')}", type=str if f.default is None else (lambda x: x.lower() in ("1", "true", "yes", "on")) if isinstance(f.default, bool) else type(f.default))
    args = {k: v for k, v in vars(parser.parse_args()).items() if v is not None}
    resume, pay = args.pop("resume"), args.pop("pay")
    config = Config(**{k: tuple(v) if isinstance(v, list) else v for k, v in args.items()})
    config.pay |= {k: float(v) for k, v in (p.rsplit("=", 1) for p in pay)}
    run(config, resume)


if __name__ == "__main__":
    main()
