"""A trained team or runner as a small file for the browser: one signed byte a weight, with a scale for each row of them."""

from __future__ import annotations

import base64
import json
from pathlib import Path
from typing import Any

import numpy as np

from .guards import Guards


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


def export(weights: list[np.ndarray], schema: dict[str, Any], path: str | Path, **meta: Any) -> None:
    """A team for ``rl/team/net.js``, without what only training needs. A path ending in .js gets a module that exports BRAIN."""

    file = {"ghostline": "heist-team", "version": 1, "ctx": schema["ctx_names"], "row": schema["row_names"], "habit": Guards.HABIT, "layers": layers(weights[: Guards.OLD + 6]), **meta}
    text = json.dumps(file)
    Path(path).write_text(f"export const BRAIN = {text};\n" if Path(path).suffix == ".js" else text)


def export_runner(net: Any, schema: dict[str, Any], path: str | Path, **meta: Any) -> None:
    """A runner (``recall.Runner``) for ``rl/team/recall.js``, without what only training needs. A path ending in .js gets a module that exports BRAIN."""

    kept = {name: p.detach().cpu().numpy() for name, p in net.named_parameters() if not name.startswith("recite.")}
    names = [f"{p['name']} {p['rows']}: {', '.join(p['columns'])}" for p in schema["layout"]]
    file = {"ghostline": "heist-runner", "version": 1, "senses": names, "actions": list(schema["actions"]), "shape": net.shape, "tensors": dict(zip(kept, layers(list(kept.values())))), **meta}
    text = json.dumps(file)
    Path(path).write_text(f"export const BRAIN = {text};\n" if Path(path).suffix == ".js" else text)
