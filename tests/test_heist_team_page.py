"""What a training run learned goes on the game's page as files, or is refused in words."""

from __future__ import annotations

import json
import shutil
import subprocess
import sys
from pathlib import Path

import numpy as np
import pytest

ROOT = Path(__file__).resolve().parents[1]
NETS = ROOT / "web" / "arcade" / "src" / "heist" / "shell" / "nets"
SENSES = ROOT / "web" / "arcade" / "src" / "heist" / "rl" / "team" / "sense.js"
pytestmark = pytest.mark.skipif(shutil.which("node") is None, reason="needs Node")


def page(name: str, folder: Path = NETS) -> dict:
    return json.loads((folder / name).read_text(encoding="utf-8").removeprefix("export const BRAIN = ").rstrip().removesuffix(";"))


def write(path: Path, shapes: list[list[int]], **meta: object) -> None:
    rng = np.random.default_rng(1)
    np.savez(path, meta=json.dumps(meta), **{f"w{i}": rng.standard_normal(s).astype(np.float32) for i, s in enumerate(shapes)})


def put(run: Path, out: Path, *more: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run([sys.executable, str(ROOT / "scripts" / "heist_team_page.py"), str(run), "--out", str(out), *more], capture_output=True, text=True)


def test_a_run_becomes_the_files_the_page_reads(tmp_path: Path) -> None:
    runner, guards = page("runner.js"), page("guards.js")
    parts = json.loads(subprocess.run(["node", "--input-type=module", "-e", "console.log(JSON.stringify((await import(process.argv[1])).SENSES))", SENSES.as_uri()], check=True, capture_output=True, text=True).stdout)
    names = [f"{p['name']}/{row}/{c}" for p in parts for row in range(p["rows"]) for c in p["columns"]]
    # In the order training writes them: the recital, which only training needs, stands before the close look at people.
    plain, wide = [t["shape"] for name, t in runner["tensors"].items() if not name.startswith("close.")] + [[256, 4], [4]], guards["layers"][2]["shape"][0]
    close = [[32, 85], [32], [32, 8], [24, 32], [24], [64, 48], [64]]
    body = [w["shape"] for w in guards["layers"][:12]]
    both, m = len(guards["ctx"]) + len(guards["row"]), 96
    memory = [[both, 3 * m], [3 * m], [m, 3 * m], [3 * m], [m, wide], [wide], [m, 2], [2]]
    write(tmp_path / "runner.npz", plain + close, columns=names)
    write(tmp_path / "guards.npz", body + memory, ctx=guards["ctx"], row=guards["row"])

    done = put(tmp_path, tmp_path / "out")
    assert done.returncode == 0, done.stderr
    made, team = page("runner.js", tmp_path / "out"), page("guards.js", tmp_path / "out")
    assert {k: t["shape"] for k, t in made["tensors"].items()} == {k: t["shape"] for k, t in runner["tensors"].items()}
    assert (made["senses"], made["actions"], made["shape"]) == (runner["senses"], runner["actions"], runner["shape"])
    assert made["shape"]["close"] == 32 and made["tensors"]["close.out.weight"]["shape"] == [64, 48] and not any(name.startswith("recite") for name in made["tensors"])
    assert len(team["layers"]) == 18 and "early" not in made and "early" not in team  # the guess at the end is for training only
    assert "EARLY = false" in (tmp_path / "out" / "early.js").read_text(encoding="utf-8")

    # A runner from before it looked at people from close up still plays, without that.
    write(tmp_path / "runner.npz", plain, columns=names)
    assert put(tmp_path, tmp_path / "out").returncode == 0
    made = page("runner.js", tmp_path / "out")
    assert "close" not in made["shape"] and list(made["tensors"]) == [name for name in runner["tensors"] if not name.startswith("close.")]

    # Guards from before the last few numbers were added still play; the new numbers say nothing to them.
    write(tmp_path / "guards.npz", [[len(guards["ctx"]) - 6, wide], *body[1:]], ctx=guards["ctx"][6:], row=guards["row"])
    done = put(tmp_path, tmp_path / "out", "--early")
    assert done.returncode == 0 and "no memory" in done.stdout
    assert page("guards.js", tmp_path / "out")["early"] and "EARLY = true" in (tmp_path / "out" / "early.js").read_text(encoding="utf-8")

    write(tmp_path / "runner.npz", plain + close, columns=names[:-1])
    done = put(tmp_path, tmp_path / "out")
    assert done.returncode and "trained on other senses" in done.stderr


def test_the_page_says_still_learning_as_long_as_they_are() -> None:
    early = "EARLY = true" in (NETS / "early.js").read_text(encoding="utf-8")
    assert early == bool(page("runner.js").get("early") or page("guards.js").get("early"))
