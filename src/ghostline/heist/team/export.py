"""Trained networks as small files for the browser: one signed byte a weight, with a scale for each input."""

from __future__ import annotations

import base64
import json
from pathlib import Path
from typing import Any

import numpy as np

from .nets import GuardNet


def _text(x: np.ndarray) -> str:
    return base64.b64encode(x.tobytes()).decode()


def layers(weights: list[np.ndarray]) -> list[dict[str, Any]]:
    out = []
    for w in weights:
        if w.ndim == 1:
            out.append({"shape": list(w.shape), "f16": _text(w.astype("<f2"))})
            continue
        scale = np.maximum(np.abs(w).max(1), 1e-6).astype("<f4") / 127
        out.append({"shape": list(w.shape), "i8": _text(np.rint(w / scale[:, None]).astype("<i1")), "scale": _text(scale)})
    return out


def export(side: str, weights: list[np.ndarray], schema: dict[str, Any], path: str | Path, **meta: Any) -> None:
    """``runner`` for ``rl/policy.js``, ``guards`` for ``rl/team/net.js``. A path ending in .js gets a module that exports BRAIN."""

    if side == "runner":
        file = {"ghostline": "heist-policy", "version": 2, "obs": schema["obs"], "heads": schema["actions"], "layers": layers(weights), **meta}
    else:
        file = {"ghostline": "heist-team", "version": 1, "ctx": schema["ctx_names"], "row": schema["row_names"], "habit": GuardNet.HABIT, "layers": layers(weights), **meta}
    text = json.dumps(file)
    Path(path).write_text(f"export const BRAIN = {text};\n" if Path(path).suffix == ".js" else text)
