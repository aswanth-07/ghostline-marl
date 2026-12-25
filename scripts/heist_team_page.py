#!/usr/bin/env python3
"""Put the runner and the guards of a training run on the game's page.

    python scripts/heist_team_page.py runs/team                 # finished ones: runner.npz and guards.npz in that folder
    python scripts/heist_team_page.py runs/team --early         # the page says that they are still learning
    node --test web/arcade/tests/heist-duel.test.js             # do they fit, and do they play?
    node web/arcade/build.mjs                                   # then the page has them

It writes three files in web/arcade/src/heist/shell/nets: runner.js, guards.js and
early.js. Weights made for other senses, buttons or choices are refused here, in
words. It needs NumPy and Node, and no PyTorch: a file of weights is a plain list,
and ``RUNNER`` below is the order ``recall.Runner`` keeps its own in.
"""

from __future__ import annotations

import argparse
import base64
import json
import subprocess
from pathlib import Path
from typing import Any

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
GAME = ROOT / "web" / "arcade" / "src" / "heist"
ASK = """
const team = new URL('rl/team/', process.argv[1]);
const [{ SENSES }, { LAYOUT }, { ACTION_SIZES }, { CTX_NAMES, ROW_NAMES }] = await Promise.all(['sense.js', 'recall.js', 'hands.js', 'observe.js'].map((f) => import(new URL(f, team))));
console.log(JSON.stringify({ parts: SENSES, senses: LAYOUT, actions: ACTION_SIZES, ctx: CTX_NAMES, row: ROW_NAMES }));
"""


def _both(*names: str) -> list[str]:
    return [f"{name}.{part}" for name in names for part in ("weight", "bias")]


RUNNER = [
    "keep",
    *_both("look.0", "look.1", "look.3", "look.4"),
    *(f"gru.{part}_l0" for part in ("weight_ih", "weight_hh", "bias_ih", "bias_hh")),
    *_both("write.0", "write.2", "write.3", "asks.0", "asks.1", "keys.0", "keys.1", "says.0", "says.1", "mix.0", "mix.1", "act"),
    *(f"eight.turned.{i}.weight" for i in range(11)),
    *_both(*(f"eight.plain.{i}" for i in range(11)), "eight.first", "eight.also", "eight.second", "eight.level", "step", "then", "recite"),
    "close.who.weight",
    "close.who.bias",
    "close.turned.weight",
    *_both("close.next", "close.out"),
]
SHAPE = {"wide": 256, "mood": 192, "page": 48, "heads": 4, "counts": 6, "close": 32}
BODY, MEMORY = 12, 6  # the guards' arrays: what they decide with, and what they remember with


def layer(w: np.ndarray) -> dict[str, Any]:
    """One signed byte a weight, with a scale for each row, as in ``ghostline.heist.team.export``."""

    def text(x: np.ndarray) -> str:
        return base64.b64encode(x.tobytes()).decode()

    if w.ndim == 1:
        return {"shape": list(w.shape), "f16": text(w.astype("<f2"))}
    scale = np.maximum(np.abs(w).max(1), 1e-6).astype("<f4") / 127
    return {"shape": list(w.shape), "i8": text(np.rint(w / scale[:, None]).astype("<i1")), "scale": text(scale)}


def read(path: Path) -> tuple[list[np.ndarray], dict[str, Any]]:
    with np.load(path, allow_pickle=False) as data:
        return [data[f"w{i}"] for i in range(len(data.files) - 1)], json.loads(str(data["meta"]))


def runner(path: Path, game: dict[str, Any]) -> dict[str, Any]:
    weights, meta = read(path)
    if meta.get("columns") != [f"{p['name']}/{row}/{c}" for p in game["parts"] for row in range(p["rows"]) for c in p["columns"]]:
        raise SystemExit(f"{path}: this runner was trained on other senses than the game now gives")
    if len(weights) not in (len(RUNNER), len(RUNNER) - 7):  # a runner from before the close look at people lacks its seven arrays, and plays without it
        raise SystemExit(f"{path}: {len(weights)} arrays, and a runner has {len(RUNNER)}")
    tensors = {name: w for name, w in zip(RUNNER, weights) if not name.startswith("recite")}  # the recital only training needs
    if tensors["act.weight"].shape != (sum(game["actions"]), SHAPE["wide"]) or tensors["gru.weight_hh_l0"].shape != (3 * SHAPE["mood"], SHAPE["mood"]):
        raise SystemExit(f"{path}: this runner has another shape, or other buttons, than the game now has")
    return {"ghostline": "heist-runner", "version": 1, "senses": game["senses"], "actions": game["actions"], "shape": {k: v for k, v in SHAPE.items() if k != "close" or "close.out.weight" in tensors}, "tensors": {name: layer(w) for name, w in tensors.items()}}


def guards(path: Path, game: dict[str, Any]) -> dict[str, Any]:
    weights, meta = read(path)
    if meta.get("row") != game["row"]:
        raise SystemExit(f"{path}: these guards choose from other choices than the game now gives")
    known, now = meta.get("ctx") or [], game["ctx"]
    if known != now:
        if len(weights) > BODY or not set(known) <= set(now) or weights[0].shape[0] != len(known):
            raise SystemExit(f"{path}: these guards were trained on other numbers than the game now gives")
        first = np.zeros((len(now), weights[0].shape[1]), np.float32)  # numbers that came later say nothing to them
        first[[now.index(name) for name in known]] = weights[0]
        weights = [first, *weights[1:]]
    if len(weights) == BODY:
        print(f"note: the guards in {path} have no memory of their own")
    return {"ghostline": "heist-team", "version": 1, "ctx": now, "row": game["row"], "habit": 2.5, "layers": [layer(w) for w in weights[: BODY + MEMORY]]}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("run", type=Path, help="a folder with runner.npz and guards.npz")
    parser.add_argument("--early", action="store_true", help="they are still learning, and the page has to say so")
    parser.add_argument("--out", type=Path, default=GAME / "shell" / "nets")
    a = parser.parse_args()
    game = json.loads(subprocess.run(["node", "--input-type=module", "-e", ASK, GAME.as_uri() + "/"], check=True, capture_output=True, text=True).stdout)
    a.out.mkdir(parents=True, exist_ok=True)
    for name, make in (("runner", runner), ("guards", guards)):
        text = json.dumps(make(a.run / f"{name}.npz", game) | ({"early": True} if a.early else {}))
        (a.out / f"{name}.js").write_text(f"export const BRAIN = {text};\n", encoding="utf-8")
        print(f"{name}.js: {len(text) / 1024:.0f} KiB")
    says = "true" if a.early else "false"
    (a.out / "early.js").write_text(
        "// Whether the two networks beside this file are still early ones, from the middle\n"
        "// of training. The screens say so wherever they are offered. All three files are\n"
        "// written by scripts/heist_team_page.py, and tests/heist-duel.test.js holds them together.\n"
        f"export const EARLY = {says};\n",
        encoding="utf-8",
    )


if __name__ == "__main__":
    main()
