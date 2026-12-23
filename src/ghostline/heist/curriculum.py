"""An automatic curriculum that slides along the 0 to 9 task ladder.

The frontier is one number. Most games are dealt a band around it, a share is
dealt anything below it so early skills are not forgotten, and a few look ahead.
The frontier moves by how often the band is won, so it creeps rather than jumps:
there is never a moment when every game turns too hard at once.
"""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np


@dataclass
class LadderCurriculum:
    start: float = 0.0
    top: float = 9.0
    below: float = 0.4  # the band reaches this far under the frontier
    above: float = 0.1  # and this far over it
    review: float = 0.2  # share of episodes drawn from the whole ladder so far
    peek: float = 0.1  # share drawn up to one rung ahead
    promote: float = 0.75  # band success that moves the frontier up
    demote: float = 0.40  # and down
    step: float = 0.05
    window: int = 100  # band episodes between moves
    seed: int = 0
    frontier: float = field(init=False)

    def __post_init__(self) -> None:
        self.frontier = float(self.start)
        self.rng = np.random.default_rng(self.seed)
        self.results: list[bool] = []
        self.success = float("nan")

    def deal(self, count: int) -> np.ndarray:
        """Rungs for the next episode of ``count`` games."""

        f = self.frontier
        kind = self.rng.random(count)
        rungs = f + self.rng.uniform(-self.below, self.above, count)
        rungs = np.where(kind < self.review, self.rng.uniform(0.0, max(f, 0.05), count), rungs)
        rungs = np.where(kind > 1.0 - self.peek, f + self.rng.uniform(0.0, 1.0, count), rungs)
        return np.clip(rungs, 0.0, self.top).astype(np.float32)

    def record(self, rung: float, success: bool) -> None:
        if not self.frontier - self.below - 1e-6 <= rung <= self.frontier + self.above + 1e-6:
            return
        self.results.append(bool(success))
        if len(self.results) < self.window:
            return
        self.success = float(np.mean(self.results))
        if self.success >= self.promote:
            # a band that is won almost every time is far too easy, so step further
            self.frontier += self.step * (1 + 3 * (self.success - self.promote) / (1 - self.promote))
        elif self.success < self.demote:
            self.frontier -= self.step
        self.frontier = float(np.clip(self.frontier, 0.0, self.top))
        self.results.clear()

    def state(self) -> dict[str, float]:
        return {"frontier": self.frontier}

    def load(self, state: dict[str, float]) -> None:
        self.frontier = float(state["frontier"])
        self.results.clear()
