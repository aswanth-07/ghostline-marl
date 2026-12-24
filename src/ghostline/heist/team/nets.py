"""The three networks, with their own gradients, on NumPy or on PyTorch.

``RunnerNet`` presses buttons from what the runner sees. ``GuardNet`` scores the
choices one guard has, any number of them, with the same weights for every guard.
``Judge`` sees the whole building and says how likely each ending is; it exists
only while training. Sizes always come from the game, never from here.

The same few lines run on both libraries: ``Math("numpy")`` splits a batch over
the processor's cores, ``Math("cuda")`` hands it whole to a graphics card.
"""

from __future__ import annotations

import os
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Callable, Sequence

import numpy as np

Array = Any


class Math:
    """What NumPy and PyTorch spell differently, and nothing more."""

    def __init__(self, device: str = "numpy", threads: int | None = None):
        self.device, self.torch = device, None
        if device != "numpy":
            import torch

            torch.set_grad_enabled(False)
            self.torch = torch
            if device.startswith("cuda") and not torch.cuda.is_available():
                raise RuntimeError("PyTorch sees no graphics card here: use --device cpu or numpy")
        self.threads = 1 if self.torch else max(1, threads or os.cpu_count() or 1)
        self.pool = ThreadPoolExecutor(self.threads) if self.threads > 1 else None

    def busy(self, learning: bool) -> None:
        """On a processor PyTorch gets every core to learn with and one while the game needs the others."""

        if self.torch is not None and self.device == "cpu":
            self.torch.set_num_threads((os.cpu_count() or 1) if learning else 1)

    def take(self, x: np.ndarray) -> Array:
        return x if self.torch is None else self.torch.as_tensor(np.ascontiguousarray(x)).to(self.device)

    def give(self, x: Array) -> np.ndarray:
        return x if self.torch is None else x.cpu().numpy()

    def zeros(self, like: Array) -> Array:
        return np.zeros_like(like) if self.torch is None else self.torch.zeros_like(like)

    def tanh(self, x: Array) -> Array:
        return np.tanh(x) if self.torch is None else self.torch.tanh(x)

    def relu(self, x: Array) -> Array:
        return np.maximum(x, 0.0) if self.torch is None else self.torch.relu(x)

    def exp(self, x: Array) -> Array:
        return np.exp(x) if self.torch is None else self.torch.exp(x)

    def log(self, x: Array) -> Array:
        return np.log(x) if self.torch is None else self.torch.log(x)

    def sqrt(self, x: Array) -> Array:
        return np.sqrt(x) if self.torch is None else self.torch.sqrt(x)

    def top(self, x: Array) -> Array:
        return x.max(-1, keepdims=True) if self.torch is None else x.amax(-1, keepdim=True)

    def real(self, x: Array) -> Array:
        return x.astype(np.float32) if self.torch is None else x.float()

    def log_softmax(self, logits: Array, can: Array) -> Array:
        """Over the last axis, among what is allowed. What is not allowed gets a log-probability of -1e4."""

        z = logits * can - 1e4 * (1.0 - can)
        z = z - self.top(z)
        z = z - self.log(self.exp(z).sum(-1, keepdims=True))
        return z * can - 1e4 * (1.0 - can)

    def split(self, n: int) -> list[slice]:
        parts = min(self.threads, max(1, n // 64))
        cuts = [n * i // parts for i in range(parts + 1)]
        return [slice(a, b) for a, b in zip(cuts, cuts[1:])]

    def spread(self, job: Callable[[slice], tuple[list[Array], np.ndarray]], n: int) -> tuple[list[Array], np.ndarray]:
        """Run ``job`` on parts of a batch and add up the gradients and the sums it returns, always in the same order."""

        parts = self.split(n)
        done = [job(p) for p in parts] if len(parts) == 1 or self.pool is None else list(self.pool.map(job, parts))
        grads, sums = done[0]
        for g, s in done[1:]:
            for a, b in zip(grads, g):
                a += b
            sums = sums + s
        return grads, sums

    def each(self, job: Callable[[slice], np.ndarray], n: int) -> np.ndarray:
        if n == 0:
            return job(slice(0, 0))
        parts = self.split(n)
        done = [job(p) for p in parts] if len(parts) == 1 or self.pool is None else list(self.pool.map(job, parts))
        return done[0] if len(done) == 1 else np.concatenate(done)


def _start(rng: np.random.Generator, a: int, b: int, gain: float) -> np.ndarray:
    q, r = np.linalg.qr(rng.standard_normal((max(a, b), min(a, b))))
    q = q * np.sign(np.diag(r))
    return (gain * (q if a >= b else q.T)).astype(np.float32)


class Net:
    """Weights as a flat list, with names, so that files stay readable and layouts can grow."""

    def __init__(self, math: Math, shapes: Sequence[tuple[str, int, int, float]], seed: int):
        rng = np.random.default_rng(seed)
        self.math, self.names, self.params = math, [], []
        for name, a, b, gain in shapes:
            self.names += [f"{name}.w", f"{name}.b"]
            self.params += [math.take(_start(rng, a, b, gain)), math.take(np.zeros(b, np.float32))]

    def get(self) -> list[np.ndarray]:
        return [np.array(self.math.give(p)) for p in self.params]

    def set(self, values: Sequence[np.ndarray]) -> "Net":
        for p, v in zip(self.params, values):
            if tuple(p.shape) != tuple(v.shape):
                raise ValueError(f"these weights are {v.shape}, the game now wants {tuple(p.shape)}")
            p[...] = self.math.take(np.asarray(v, np.float32))
        return self


class RunnerNet(Net):
    """What the runner sees -> move, pace, act. The shape of the released agent, so that one can be loaded."""

    def __init__(self, math: Math, obs: int, heads: Sequence[int], hidden: Sequence[int] = (384, 384), seed: int = 0):
        sizes = [obs, *hidden, sum(heads)]
        self.heads, self.hidden = tuple(heads), tuple(hidden)
        self.cuts = np.cumsum((0, *heads)).tolist()
        super().__init__(math, [(f"l{i}", a, b, 0.01 if i == len(hidden) else 2**0.5) for i, (a, b) in enumerate(zip(sizes, sizes[1:]))], seed)

    def forward(self, obs: Array, can: Array) -> tuple[Array, Any]:
        kept, x, last = [obs], obs, len(self.params) // 2 - 1
        for i in range(last + 1):
            x = x @ self.params[2 * i] + self.params[2 * i + 1]
            if i < last:
                x = self.math.tanh(x)
                kept.append(x)
        for a, b in zip(self.cuts, self.cuts[1:]):
            x[:, a:b] = self.math.log_softmax(x[:, a:b], can[:, a:b])
        return x, kept

    def backward(self, kept: Any, grad: Array) -> list[Array]:
        out: list[Array] = [None] * len(self.params)
        for i in reversed(range(len(kept))):
            if i < len(kept) - 1:
                y = kept[i + 1]
                grad = grad * (1.0 - y * y)
            out[2 * i], out[2 * i + 1] = kept[i].T @ grad, grad.sum(0)
            if i:
                grad = grad @ self.params[2 * i].T
        return out


class GuardNet(Net):
    """One guard's moment and the choices open to them -> how good each one looks.

    Every choice goes through the same weights, so a new kind of choice or more
    of them changes nothing but the size of a row. ``habit`` is a head start for
    the first choice, carrying on: a fresh team plays close to the script.
    """

    HABIT = 2.5

    def __init__(self, math: Math, ctx: int, row: int, wide: int = 128, deep: int = 96, seed: int = 0):
        self.sizes = {"ctx": ctx, "row": row, "wide": wide, "deep": deep}
        super().__init__(math, [("moment", ctx, wide, 2**0.5), ("more", wide, wide, 2**0.5), ("choice", row, deep, 2**0.5), ("both", wide, deep, 1.0), ("mix", deep, 64, 2**0.5), ("score", 64, 1, 0.1)], seed)

    def forward(self, ctx: Array, rows: Array, can: Array) -> tuple[Array, Any]:
        relu, p = self.math.relu, self.params
        a = relu(ctx @ p[0] + p[1])
        b = relu(a @ p[2] + p[3])
        c = relu(rows @ p[4] + p[5] + (b @ p[6] + p[7])[:, None, :])
        d = relu(c @ p[8] + p[9])
        z = (d @ p[10])[..., 0]
        z[:, 0] += self.HABIT + p[11][0]
        return self.math.log_softmax(z, can), (ctx, rows, a, b, c, d)

    def backward(self, kept: Any, grad: Array) -> list[Array]:
        ctx, rows, a, b, c, d = kept
        p, real, flat = self.params, self.math.real, lambda x: x.reshape(-1, x.shape[-1])
        out: list[Array] = [None] * 12
        g = grad[..., None]
        out[10], out[11] = flat(d).T @ flat(g), grad[:, 0].sum(0, keepdims=True) if self.math.torch is None else grad[:, 0].sum(0, keepdim=True)
        g = (g @ p[10].T) * real(d > 0)
        out[8], out[9] = flat(c).T @ flat(g), flat(g).sum(0)
        g = (g @ p[8].T) * real(c > 0)
        out[4], out[5] = flat(rows).T @ flat(g), flat(g).sum(0)
        g = g.sum(1)
        out[6], out[7] = b.T @ g, g.sum(0)
        g = (g @ p[6].T) * real(b > 0)
        out[2], out[3] = a.T @ g, g.sum(0)
        g = (g @ p[2].T) * real(a > 0)
        out[0], out[1] = ctx.T @ g, g.sum(0)
        return out


class Judge(Net):
    """The whole building -> log-chances of the three endings, and what style is still worth to either side."""

    ENDS = ("escaped", "caught", "timeout")

    def __init__(self, math: Math, size: int, hidden: Sequence[int] = (256, 256), extra: int = 2, seed: int = 0):
        sizes = [size, *hidden, len(self.ENDS) + extra]
        super().__init__(math, [(f"l{i}", a, b, 0.1 if i == len(hidden) else 2**0.5) for i, (a, b) in enumerate(zip(sizes, sizes[1:]))], seed)

    def forward(self, x: Array) -> tuple[Array, Any]:
        kept, last = [x], len(self.params) // 2 - 1
        for i in range(last + 1):
            x = x @ self.params[2 * i] + self.params[2 * i + 1]
            if i < last:
                x = self.math.relu(x)
                kept.append(x)
        k = len(self.ENDS)
        x[:, :k] = x[:, :k] - self.math.top(x[:, :k])
        x[:, :k] = x[:, :k] - self.math.log(self.math.exp(x[:, :k]).sum(-1, keepdims=True))
        return x, kept

    def backward(self, kept: Any, grad: Array) -> list[Array]:
        out: list[Array] = [None] * len(self.params)
        for i in reversed(range(len(kept))):
            if i < len(kept) - 1:
                grad = grad * self.math.real(kept[i + 1] > 0)
            out[2 * i], out[2 * i + 1] = kept[i].T @ grad, grad.sum(0)
            if i:
                grad = grad @ self.params[2 * i].T
        return out


class Adam:
    def __init__(self, net: Net, eps: float = 1e-5):
        self.net, self.eps, self.t = net, eps, 0
        self.m = [net.math.zeros(p) for p in net.params]
        self.v = [net.math.zeros(p) for p in net.params]

    def step(self, grads: Sequence[Array], lr: float, limit: float = 0.5) -> float:
        norm = float(sum(float((g * g).sum()) for g in grads)) ** 0.5
        if not np.isfinite(norm):
            raise FloatingPointError("the gradients are not numbers any more")
        scale = min(1.0, limit / (norm + 1e-8))
        self.t += 1
        rate = lr * (1 - 0.999**self.t) ** 0.5 / (1 - 0.9**self.t)
        for p, g, m, v in zip(self.net.params, grads, self.m, self.v):
            g = g * scale
            m += 0.1 * (g - m)
            v += 0.001 * (g * g - v)
            p -= rate * m / (self.net.math.sqrt(v) + self.eps)
        return norm

    def get(self) -> list[np.ndarray]:
        return [np.array(self.net.math.give(x)) for x in (*self.m, *self.v)] + [np.array(self.t)]

    def set(self, values: Sequence[np.ndarray]) -> None:
        for x, v in zip((*self.m, *self.v), values):
            x[...] = self.net.math.take(v)
        self.t = int(values[-1])


def choice_gradient(math: Math, lp: Array, old: Array, anchor: Array | None, picked: Array, push: Array, can: Array, last: float, pull: float, variety: float) -> tuple[Array, Array, Array]:
    """The gradient of one categorical choice with respect to its logits.

    ``push`` is the derivative of the policy loss by the log-probability of what
    was picked. ``last`` weighs the pull towards the policy that played, ``pull``
    the one towards the anchor, ``variety`` the reward for keeping options open.
    Returns the gradient, the divergence from the old policy and the variety.
    """

    p, ok = math.exp(lp) * can, lp * can
    grad = push[..., None] * (picked - p)
    away = ((ok - old * can) * p).sum(-1, keepdims=True)
    grad = grad + last * p * ((ok - old * can) - away)
    if anchor is not None and pull:
        d = ok - anchor * can
        grad = grad + pull * p * (d - (d * p).sum(-1, keepdims=True))
    mixed = -(p * ok).sum(-1, keepdims=True)
    grad = grad + variety * p * (ok + mixed)
    return grad, away[..., 0], mixed[..., 0]
