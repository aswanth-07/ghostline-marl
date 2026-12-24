"""Shared start for the heist_team scripts. They need NumPy and Node, nothing else."""

from __future__ import annotations

import importlib.util
import os
import sys
import types
from pathlib import Path

os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")  # the trainer splits its batches over the cores itself
os.environ.setdefault("OMP_NUM_THREADS", "1")
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
if importlib.util.find_spec("gymnasium") is None:  # only the older game in this package wants Gymnasium: leave it asleep
    package = types.ModuleType("ghostline")
    package.__path__ = [str(ROOT / "src" / "ghostline")]
    sys.modules["ghostline"] = package

BRAIN = ROOT / "web" / "arcade" / "src" / "heist" / "rl" / "brain.js"
