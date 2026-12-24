#!/usr/bin/env python3
"""How well the runner finds its way in buildings it never saw, with its memory and without.

    python scripts/heist_team_finds.py runs/school/state.pt --rungs 3 4 6 --nights 120
"""

from __future__ import annotations

import argparse
import json

import torch
import heist_team_common  # noqa: F401

from ghostline.heist.team import bridge
from ghostline.heist.team.finds import play, setups, table
from ghostline.heist.team.recall import Runner


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("state")
    parser.add_argument("--rungs", type=float, nargs="+", default=[3.0])
    parser.add_argument("--nights", type=int, default=120)
    parser.add_argument("--kind", default="check")
    parser.add_argument("--team", default="script")
    parser.add_argument("--players", nargs="+", default=["kept", "wiped at last key", "wiped at vault", "wiped every 20 s", "explorer"])
    parser.add_argument("--loose", type=float, default=0.0, help="0 presses the likeliest buttons, 1 draws them by chance as in training")
    parser.add_argument("--out", help="every night with its buttons, also for web/arcade/src/heist/rl/team/film.mjs")
    args = parser.parse_args()
    one = bridge.workers(1, 1)
    schema = one[0].schema
    one[0].close()
    saved = torch.load(args.state, map_location="cpu", weights_only=True)
    net = Runner(schema, **saved["shape"])
    net.load_state_dict(saved["net"])
    net.eval()
    torch.set_num_threads(2)
    wipes = {"kept": None, "wiped at last key": "key", "wiped at vault": "vault", "wiped every 20 s": 20.0}
    out = []
    for rung in args.rungs:
        for name in args.players:
            rows = play(net if name in wipes else name, setups(rung, args.nights, args.kind), wipes.get(name), args.loose, team=args.team)
            line = {"rung": rung, "player": name, "loose": args.loose, **table(rows)}
            print(json.dumps(line), flush=True)
            out.append({**line, "rows": rows})
    if args.out:
        with open(args.out, "w") as file:
            json.dump(out, file)


if __name__ == "__main__":
    main()
