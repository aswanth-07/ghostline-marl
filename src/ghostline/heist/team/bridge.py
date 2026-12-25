"""Many two-sided nights stepped by the game's own JavaScript rules.

Each worker is a Node process (``heist/rl/team/worker.mjs``) with a share of the
nights. Python sends buttons for the runners and an answer for every guard who
was asked, and gets back what the next ones see. The workers are independent, so
one can play while Python is thinking about another.
"""

from __future__ import annotations

import json
import os
from typing import Any, Sequence

import numpy as np

from .. import bridge as base

RUNS, ASKED, ENDED, BEGUN = 1, 2, 4, 8


class Worker(base._Worker):
    """One Node process. ``send_*`` returns at once, ``receive`` waits for the answer."""

    def __init__(self, config: dict[str, Any]):
        path = str(base.find_worker().parent / "team" / "worker.mjs")
        self.process = base.subprocess.Popen([base.find_node(), "--max-semi-space-size=32", path], stdin=base.subprocess.PIPE, stdout=base.subprocess.PIPE, bufsize=0)
        self.n = int(config["envs"])
        self.send(b"J", json.dumps(config).encode())
        self.schema = s = self.json()
        n = self.n
        self.obs, self.whole = np.zeros((n, s["obs"]), np.float32), np.zeros((n, s["whole"]), np.float32)
        self.signals = np.zeros((n, len(s["signals"])), np.float32)
        self.mask, self.status = np.zeros((n, s["mask"]), np.uint8), np.zeros(n, np.uint8)
        self.advice = np.full((n, 3), 255, np.uint8)  # what the tutor would press, where there is one
        self.pressing = np.zeros(n, np.uint8)  # 1 where that is about somebody who is after it, or a tool to throw; 2 where only the pace and the hands are; 0 where it is about the way
        self.heading = np.zeros((n, 4), np.float32)  # and where it would be going, from its own sketch
        self.who, self.seat, self.truth = np.zeros(0, np.uint32), np.zeros(0, np.uint32), np.zeros((0, 2), np.float32)  # which night, which of its guards, and where the runner is in their picture (for an exercise only)
        self.ctx, self.rows, self.can = np.zeros((0, s["ctx"]), np.float32), np.zeros((0, s["rows"], s["row"]), np.float32), np.zeros((0, s["rows"]), np.uint8)
        self.ends: list[dict[str, Any]] = []

    def receive(self) -> None:
        (size,) = base._LEN.unpack(self.read(4))
        used = 0
        for array in (self.obs, self.whole, self.signals, self.heading, self.mask, self.status, self.advice, self.pressing):
            view = memoryview(array).cast("B")
            self.read_into(view)
            used += len(view)
        tail = self.read(size - used)
        at = -used % 4
        (k,) = base._LEN.unpack_from(tail, at)
        at += 4
        s = self.schema

        def take(kind: Any, *shape: int) -> np.ndarray:
            nonlocal at
            out = np.frombuffer(tail, kind, int(np.prod(shape)), at).reshape(shape)
            at += out.nbytes
            return out

        self.who, self.seat, self.truth = take(np.uint32, k), take(np.uint32, k), take(np.float32, k, 2)
        self.ctx, self.rows, self.can = take(np.float32, k, s["ctx"]), take(np.float32, k, s["rows"], s["row"]), take(np.uint8, k, s["rows"])
        self.ends = json.loads(tail[at:]) if at < len(tail) else []

    def send_step(self, pads: np.ndarray, answers: np.ndarray) -> None:
        self.send(b"S", np.ascontiguousarray(pads, np.uint8).tobytes() + np.ascontiguousarray(answers, np.uint8).tobytes())

    def ask(self, call: str, **more: Any) -> Any:
        self.send(b"J", json.dumps({"call": call, **more}).encode())
        return self.json()

    def add(self, nights: Sequence[dict[str, Any]]) -> None:
        if nights:
            self.ask("nights", list=list(nights))

    def start(self) -> None:
        self.send(b"J", b'{"call":"start"}')
        self.receive()

    def send_load(self, saved: Any) -> None:
        self.send(b"J", json.dumps({"call": "load", "saved": saved}).encode())

    def stock(self, setups: Sequence[dict[str, Any]]) -> None:
        if setups:
            self.send(b"B", json.dumps(list(setups)).encode())


def workers(envs: int, count: int | None = None, **config: Any) -> list[Worker]:
    count = max(1, min(envs, count or os.cpu_count() or 1))
    out: list[Worker] = []
    try:
        for i in range(count):
            out.append(Worker({**config, "envs": envs // count + (1 if i < envs % count else 0)}))
    except Exception:
        for w in out:
            w.close()
        raise
    return out
