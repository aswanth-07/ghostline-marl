"""A head start: a new team learns to answer as a scripted one does.

The script plays the nights (``heist/rl/team/lessons.mjs``), every question put to
a guard is written down with the script's answer, and the network copies those.
It is only where training begins. From there both sides learn by playing.
"""

from __future__ import annotations

import json
import os
import subprocess
from typing import Any

import numpy as np
import torch

from .. import bridge as base
from .guards import DOING, FREE, Guards
from .nets import Adam

FIRST = 2_000_000  # nights of its own, away from training, checking and the final test


def collect(schema: dict[str, Any], nights: int, team: str = "rule", procs: int | None = None, first: int = FIRST) -> list[np.ndarray]:
    """ctx, rows, can, picked and the night's process, from ``nights`` nights."""

    procs = procs or os.cpu_count() or 1
    script = str(base.find_worker().parent / "team" / "lessons.mjs")
    c, r, k = schema["ctx"], schema["row"], schema["rows"]
    kind = np.dtype([("ctx", "<f4", c), ("rows", "<f4", (k, r)), ("can", "u1", k), ("picked", "u1"), ("nothing", "u1", 3)])
    ask = lambda i: json.dumps({"team": team, "first": first + i, "every": procs, "nights": nights // procs + (i < nights % procs)})  # noqa: E731
    runs = [subprocess.Popen([base.find_node(), script, ask(i)], stdout=subprocess.PIPE) for i in range(procs)]
    parts: list[list[list[np.ndarray]]] = [[] for _ in runs]

    def read(i: int) -> None:
        while data := runs[i].stdout.read(kind.itemsize * 256):  # type: ignore[union-attr]
            x = np.frombuffer(data, kind)
            parts[i].append([x["ctx"].astype(np.float16), x["rows"].astype(np.float16), x["can"].copy(), x["picked"].copy()])

    from concurrent.futures import ThreadPoolExecutor

    with ThreadPoolExecutor(procs) as pool:
        list(pool.map(read, range(procs)))
    if any(p.wait() for p in runs):
        raise RuntimeError("a teacher stopped before its nights were over")
    # the end of every process's list is kept aside, to see what was learned and what only remembered
    whole = [[np.concatenate(column) for column in zip(*p)] for p in parts]
    cut = [int(len(p[3]) * 0.95) for p in whole]
    out = [np.concatenate([p[j][:n] for p, n in zip(whole, cut)] + [p[j][n:] for p, n in zip(whole, cut)]) for j in range(4)]
    return [*out, np.arange(len(out[3])) >= sum(cut)]


def teach(net: Guards, lessons: list[np.ndarray], passes: int = 8, batch: int = 512, lr: float = 2e-3, doubt: float = 0.05, seed: int = 0, say: Any = print) -> dict[str, float]:
    """Copy the answers, with a little ``doubt`` spread over the other choices so that there is something left to try."""

    ctx, rows, can, picked, aside = lessons
    picked = np.where(can[np.arange(len(can)), picked] == DOING, 0, picked)  # to go on with it is to carry on
    learn, check = np.flatnonzero(~aside), np.flatnonzero(aside)
    rng, adam, dev = np.random.default_rng(seed), Adam(net), net.params[0].device
    take = lambda x: torch.from_numpy(np.ascontiguousarray(x)).to(dev)  # noqa: E731

    def answers(at: np.ndarray) -> torch.Tensor:
        """The questions stand alone here, so the memory is left out of it."""

        c, r, ok = (take(x) for x in (ctx[at].astype(np.float32), rows[at].astype(np.float32), can[at]))
        return net.answer(c, r, ok, c.new_zeros(len(at), net.MEMORY))

    def right() -> float:
        with torch.no_grad():
            return float(np.mean([m for at in np.array_split(check, max(1, len(check) // 2048)) for m in answers(at).argmax(1).cpu().numpy() == picked[at]]))

    steps, n = passes * (len(learn) // batch), 0
    for k in range(passes):
        order = rng.permutation(learn)
        for i in range(0, len(order) - batch + 1, batch):
            at = order[i : i + batch]
            free = (can[at] == FREE).astype(np.float32)
            want = doubt * free / free.sum(1, keepdims=True)
            want[np.arange(batch), picked[at]] += 1 - doubt
            net.zero_grad()
            (-(take(want) * answers(at)).sum() / batch).backward()
            with torch.no_grad():
                adam.step([w.grad if w.grad is not None else torch.zeros_like(w) for w in net.params], lr * (1 - 0.9 * n / steps))
            n += 1
        if say:
            say(f"after {k + 1} of {passes}: answers as the teacher does {100 * right():.1f}% of the time")
    return {"lessons": len(learn), "right": right()}
