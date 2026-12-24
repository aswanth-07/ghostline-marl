"""Several processes that learn as one: each plays its own nights, and every step is the mean of what all of them found.

On a processor this is much faster than one process with many threads, because
the networks here are small. On a graphics card there is one process and nothing
in here does anything.
"""

from __future__ import annotations

import os
import tempfile
from typing import Any, Callable, Sequence

import numpy as np
import torch
import torch.distributed as dist
from torch import Tensor


class Crew:
    def __init__(self, rank: int = 0, size: int = 1):
        self.rank, self.size = rank, size

    def mean(self, x: Tensor) -> Tensor:
        """The mean over all processes, in place."""

        if self.size > 1:
            dist.all_reduce(x)
            x /= self.size
        return x

    def mean_of(self, arrays: Sequence[Any]) -> None:
        """The same for a list of NumPy or PyTorch arrays, sent as one."""

        if self.size == 1:
            return
        parts = [torch.from_numpy(a) if isinstance(a, np.ndarray) else a for a in arrays]
        flat = self.mean(torch.cat([p.reshape(-1) for p in parts]))
        for p, new in zip(parts, flat.split([p.numel() for p in parts])):
            p.copy_(new.view_as(p))

    def numbers(self, *values: float) -> list[float]:
        return self.mean(torch.tensor(values, dtype=torch.float64)).tolist()

    def all(self, thing: Any) -> list[Any]:
        """What every process has to say, in the order of the processes."""

        if self.size == 1:
            return [thing]
        out: list[Any] = [None] * self.size
        dist.all_gather_object(out, thing)
        return out


def _one(rank: int, job: Callable[..., None], args: tuple[Any, ...], size: int, meet: str) -> None:
    dist.init_process_group("gloo", init_method=f"file://{meet}", rank=rank, world_size=size)
    try:
        job(Crew(rank, size), *args)
    finally:
        dist.destroy_process_group()


def run(job: Callable[..., None], args: tuple[Any, ...], size: int) -> None:
    """``job(crew, *args)`` in ``size`` processes."""

    if size == 1:
        return job(Crew(), *args)
    with tempfile.TemporaryDirectory() as room:
        torch.multiprocessing.spawn(_one, (job, args, size, os.path.join(room, "meet")), size)
