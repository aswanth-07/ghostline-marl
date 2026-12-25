"""The guards' network: one set of weights for everybody, and a memory for each.

A guard on alert is asked every second or two what to do next. The network gets
that guard's moment and the choices open to them, any number of choices, and
says how good each one looks. Between two questions it keeps a memory of its
own (a gated recurrent unit), which hears the moment and what the guard did
last, starts empty with the night and belongs to that one guard. It is what lets
a guard follow a plan, or notice that the same corner has been empty twice.

What a guard is doing already is offered to the network but is no choice of its
own: taking it is to carry on, so it adds to the first row and is never picked.

Weights are kept as a flat list, (into, out of) every layer, in the order the
browser reads them (``rl/team/net.js``).
"""

from __future__ import annotations

from typing import Any, Sequence

import numpy as np
import torch
from torch import Tensor, nn

from .nets import Math, _start

FREE, DOING = 1, 2  # in ``can``: a choice, and what the guard is doing already


class Guards(nn.Module):
    """``HABIT`` is a head start for the first choice, carrying on: a fresh team plays close to the script."""

    HABIT = 2.5
    MEMORY = 96
    OLD = 12  # arrays in files from before the guards had a memory

    def __init__(self, math: Math, ctx: int, row: int, wide: int = 128, deep: int = 96, seed: int = 0):
        super().__init__()
        m = self.MEMORY
        self.math, self.sizes = math, {"ctx": ctx, "row": row, "wide": wide, "deep": deep, "memory": m}
        rng = np.random.default_rng(seed)
        shapes = [("moment", ctx, wide, 2**0.5), ("more", wide, wide, 2**0.5), ("choice", row, deep, 2**0.5), ("both", wide, deep, 1.0), ("mix", deep, 64, 2**0.5), ("score", 64, 1, 0.1)]
        shapes += [("heard", ctx + row, m, 1.0), ("kept", m, m, 1.0), ("tell", m, wide, 0.1), ("guess", m, 2, 0.1)]
        for name, a, b, gain in shapes:
            w = np.concatenate([_start(rng, a, b, gain) for _ in range(3)], 1) if name in ("heard", "kept") else _start(rng, a, b, gain)
            for part, value in (("w", w), ("b", np.zeros(w.shape[1], np.float32))):
                self.register_parameter(f"{name}_{part}", nn.Parameter(torch.from_numpy(value.copy()).to(math.device if math.torch else "cpu")))

    # ------------------------------------------------------------ remembering
    def remember(self, x: Tensor, h: Tensor) -> tuple[Tensor, Tensor]:
        """``x`` (guards, questions, moment and last answer) and what each remembered before -> after every question, and at the end."""

        weights = [self.heard_w.t(), self.kept_w.t(), self.heard_b, self.kept_b]
        y, last = torch._VF.gru(x, h[None], weights, True, 1, 0.0, False, False, True)  # type: ignore[attr-defined]
        return y, last[0]

    def answer(self, ctx: Tensor, rows: Tensor, can: Tensor, h: Tensor) -> Tensor:
        """Log-chances of every choice. What cannot be chosen gets -1e4."""

        a = torch.relu(ctx @ self.moment_w + self.moment_b)
        b = torch.relu(a @ self.more_w + self.more_b + h @ self.tell_w + self.tell_b)
        c = torch.relu(rows @ self.choice_w + self.choice_b + (b @ self.both_w + self.both_b)[:, None])
        z = (torch.relu(c @ self.mix_w + self.mix_b) @ self.score_w)[..., 0]
        carry = z[:, :1] + self.HABIT + self.score_b
        same, free = can == DOING, can == FREE
        carry = torch.logsumexp(torch.cat((carry, z[:, 1:].masked_fill(~same[:, 1:], -1e9)), 1), 1, keepdim=True)
        z = torch.cat((carry, z[:, 1:]), 1).masked_fill(~free, -1e9)
        return torch.log_softmax(z, -1).masked_fill(~free, -1e4)

    def step(self, ctx: Tensor, rows: Tensor, can: Tensor, last: Tensor, h: Tensor) -> tuple[Tensor, Tensor]:
        """One question each to several guards."""

        _, h = self.remember(torch.cat((ctx, last), -1)[:, None], h)
        return self.answer(ctx, rows, can, h), h

    def guess(self, h: Tensor) -> Tensor:
        """An exercise for the memory, in training only: where is the runner, seen from here?"""

        return h @ self.guess_w + self.guess_b

    # ------------------------------------------------------------ keeping
    @property
    def params(self) -> list[Tensor]:
        return list(self.parameters())

    def get(self) -> list[np.ndarray]:
        return [p.detach().cpu().numpy().copy() for p in self.parameters()]

    def set(self, values: Sequence[np.ndarray]) -> "Guards":
        """Weights from before there was a memory play exactly as they did: the memory starts out saying nothing."""

        mine = self.params[: self.OLD] if len(values) == self.OLD else self.params
        if [tuple(p.shape) for p in mine] != [tuple(v.shape) for v in values]:
            raise ValueError(f"these weights are {[v.shape for v in values]}, the game now wants {[tuple(p.shape) for p in mine]}")
        with torch.no_grad():
            for p, v in zip(mine, values):
                p.copy_(torch.as_tensor(np.asarray(v, np.float32)))
            if len(values) == self.OLD:
                self.tell_w.zero_()
                self.tell_b.zero_()
        return self


class Story:
    """What one guard was asked in one night, in order: the moment and their last answer, as the memory hears them."""

    __slots__ = ("x",)

    def __init__(self, x: Sequence[np.ndarray] = ()):
        self.x = list(x)


class Minds:
    """What the guards at one worker's nights remember. Learning goes over a guard's whole night again, so their stories are kept until it ends."""

    def __init__(self, nights: int, ctx: int, row: int):
        self.n, self.ctx, self.row = nights, ctx, row
        self.h, self.last = np.zeros((nights, 0, Guards.MEMORY), np.float32), np.zeros((nights, 0, row), np.float32)
        self.stories: list[dict[int, Story]] = [{} for _ in range(nights)]

    def clear(self, nights: np.ndarray) -> None:
        self.h[nights], self.last[nights] = 0, 0
        for night in nights:
            self.stories[night] = {}

    def room(self, seats: int) -> None:
        more = seats - self.h.shape[1]
        if more > 0:
            self.h, self.last = (np.concatenate([x, np.zeros((self.n, more, x.shape[2]), np.float32)], 1) for x in (self.h, self.last))

    def step(self, net: Guards, nights: np.ndarray, seats: np.ndarray, ctx: np.ndarray, rows: np.ndarray, can: np.ndarray, noise: np.ndarray | float, story: bool) -> tuple[np.ndarray, np.ndarray, list[tuple[Story, int]]]:
        """The answers of the guards who were asked, their log-chances, and where in their stories that was."""

        dev = net.params[0].device
        take = lambda x: torch.from_numpy(np.ascontiguousarray(x)).to(dev)  # noqa: E731
        last = self.last[nights, seats]
        with torch.no_grad():
            lp, h = net.step(take(ctx), take(rows), take(can), take(last), take(self.h[nights, seats]))
        lp = lp.cpu().numpy()
        picked = (lp + noise).argmax(1)
        self.h[nights, seats] = h.cpu().numpy()
        self.last[nights, seats] = rows[np.arange(len(rows)), picked]
        at = []
        if story:
            for k, (night, seat) in enumerate(zip(nights.tolist(), seats.tolist())):
                s = self.stories[night].setdefault(seat, Story())
                s.x.append(np.concatenate((ctx[k], last[k])))
                at.append((s, len(s.x) - 1))
        return picked, lp, at

    def reread(self, net: Guards) -> None:
        """After learning: what these weights would remember of the nights so far."""

        who = [(night, seat, s) for night, seats in enumerate(self.stories) for seat, s in seats.items()]
        if who:
            x, length = padded([s for _, _, s in who])
            dev = net.params[0].device
            with torch.no_grad():
                y, _ = net.remember(torch.from_numpy(x).to(dev), torch.zeros(len(who), net.MEMORY, device=dev))
            y = y.cpu().numpy()
            for k, (night, seat, _) in enumerate(who):
                self.h[night, seat] = y[k, length[k] - 1]

    def keep(self) -> list[np.ndarray]:
        who = [(night, seat, s) for night, seats in enumerate(self.stories) for seat, s in seats.items()]
        x = [row for _, _, s in who for row in s.x]
        return [self.h, self.last, np.array([(night, seat, len(s.x)) for night, seat, s in who], np.int64).reshape(-1, 3), np.stack(x) if x else np.zeros((0, self.ctx + self.row), np.float32)]

    def load(self, saved: list[np.ndarray]) -> None:
        self.h, self.last = saved[0].copy(), saved[1].copy()
        self.stories = [{} for _ in range(self.n)]
        at = 0
        for night, seat, n in saved[2].tolist():
            self.stories[night][seat] = Story(list(saved[3][at : at + n]))
            at += n


def padded(stories: list[Story]) -> tuple[np.ndarray, np.ndarray]:
    length = np.array([len(s.x) for s in stories])
    x = np.zeros((len(stories), int(length.max()), len(stories[0].x[0])), np.float32)
    for k, s in enumerate(stories):
        x[k, : length[k]] = s.x
    return x, length


class Lesson:
    """The questions one update learns from, each at its place in the story of the guard who was asked."""

    def __init__(self, asks: list[dict[str, Any]], device: str = "cpu"):
        """An ask: ``at`` (story, place), ``rows``, ``can``, ``picked``, ``lp`` when it was answered, ``truth``, ``gain``."""

        index: dict[int, int] = {}
        stories: list[Story] = []
        where = np.zeros((len(asks), 2), np.int64)
        for k, a in enumerate(asks):
            story, place = a["at"]
            if id(story) not in index:
                index[id(story)] = len(stories)
                stories.append(story)
            where[k] = index[id(story)], place
        self.n, self.stories, self.device = len(stories), stories, device
        order = np.argsort(where[:, 0], kind="stable")
        self.cuts = np.searchsorted(where[order, 0], np.arange(self.n + 1))  # the asks of story i are order[cuts[i]:cuts[i + 1]]
        self.order, self.where = order, where
        stack = lambda name, kind: np.stack([np.asarray(a[name]) for a in asks]).astype(kind) if asks else None  # noqa: E731
        self.rows, self.can, self.picked, self.lp, self.truth, self.gain = stack("rows", np.float32), stack("can", np.uint8), stack("picked", np.int64), stack("lp", np.float32), stack("truth", np.float32), stack("gain", np.float32)
        self.free = (self.can == FREE).sum(1) > 1 if asks else np.zeros(0, bool)  # somebody with one thing to do had no choice to learn from

    def part(self, stories: np.ndarray) -> dict[str, Tensor]:
        """Some of the stories from their beginning, and the questions in them that are new."""

        asks = np.concatenate([self.order[self.cuts[i] : self.cuts[i + 1]] for i in stories])
        mine = np.concatenate([np.full(self.cuts[i + 1] - self.cuts[i], k) for k, i in enumerate(stories)])
        x, _ = padded([self.stories[i] for i in stories])
        out = {"x": x, "who": mine, "place": self.where[asks, 1], "asks": asks, "on": self.free[asks].astype(np.float32)}
        out |= {name: getattr(self, name)[asks] for name in ("rows", "can", "picked", "lp", "truth", "gain")}
        return {name: torch.from_numpy(np.ascontiguousarray(v)).to(self.device) for name, v in out.items()}

    @staticmethod
    def read(net: Guards, part: dict[str, Tensor]) -> tuple[Tensor, Tensor]:
        """Log-chances at the new questions, and what was remembered there, over the night as it went."""

        x = part["x"]
        y, _ = net.remember(x, x.new_zeros(len(x), net.MEMORY))
        h = y[part["who"], part["place"]]
        return net.answer(x[part["who"], part["place"]][:, : net.sizes["ctx"]], part["rows"], part["can"], h), h
