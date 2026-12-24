"""A small policy and value network in plain NumPy, with its own gradients.

It exists so the quick start, the baselines and the browser agent need nothing
but NumPy. ``Policy.export`` writes the JSON that ``heist/rl/policy.js`` runs.
Use PyTorch for anything bigger or recurrent.
"""

from __future__ import annotations

import base64
import json
from pathlib import Path
from typing import Any, Sequence

import numpy as np


def _orthogonal(rng: np.random.Generator, rows: int, cols: int, gain: float) -> np.ndarray:
    q, r = np.linalg.qr(rng.standard_normal((max(rows, cols), min(rows, cols))))
    q = q * np.sign(np.diag(r))
    return (gain * (q if rows >= cols else q.T)).astype(np.float32)


class MLP:
    """tanh layers with a linear end. Parameters are a flat list: W0, b0, W1, b1, ..."""

    def __init__(self, sizes: Sequence[int], gain: float, rng: np.random.Generator):
        self.params: list[np.ndarray] = []
        for i, (a, b) in enumerate(zip(sizes[:-1], sizes[1:])):
            last = i == len(sizes) - 2
            self.params += [_orthogonal(rng, a, b, gain if last else 2**0.5), np.zeros(b, np.float32)]

    def forward(self, x: np.ndarray, keep: bool = False) -> np.ndarray:
        cache = [x]
        layers = len(self.params) // 2
        for i in range(layers):
            x = x @ self.params[2 * i] + self.params[2 * i + 1]
            if i < layers - 1:
                np.tanh(x, out=x)
            cache.append(x)
        if keep:
            self.cache = cache
        return x

    def backward(self, grad: np.ndarray) -> list[np.ndarray]:
        layers = len(self.params) // 2
        grads: list[Any] = [None] * len(self.params)
        for i in reversed(range(layers)):
            if i < layers - 1:
                y = self.cache[i + 1]
                grad = grad * (1.0 - y * y)
            grads[2 * i] = self.cache[i].T @ grad
            grads[2 * i + 1] = grad.sum(0)
            if i:
                grad = grad @ self.params[2 * i].T
        return grads


class Adam:
    def __init__(self, params: list[np.ndarray], lr: float, eps: float = 1e-5):
        self.params, self.lr, self.eps, self.t = params, lr, eps, 0
        self.m = [np.zeros_like(p) for p in params]
        self.v = [np.zeros_like(p) for p in params]

    def step(self, grads: list[np.ndarray], max_norm: float) -> float:
        norm = float(np.sqrt(sum(float((g * g).sum()) for g in grads)))
        scale = min(1.0, max_norm / (norm + 1e-8))
        self.t += 1
        rate = self.lr * (1 - 0.999**self.t) ** 0.5 / (1 - 0.9**self.t)
        for p, g, m, v in zip(self.params, grads, self.m, self.v):
            g = g * scale
            m += 0.1 * (g - m)
            v += 0.001 * (g * g - v)
            p -= rate * m / (np.sqrt(v) + self.eps)
        return norm


def habits(fields: dict[str, Any], after: float = 6.0, rate: float = 0.5, back: float = 4.0, wall: float = 4.0) -> dict[str, float]:
    """What a person would never do and practice did not quite unlearn, as a nudge on the choices an agent is torn between.

    The urge to leave a hiding place grows by ``rate`` for every second inside beyond ``after``, climbing straight back into the
    one it just left costs up to ``back``, and standing there pushing at a bare wall costs ``wall``, all in the units of its own
    preferences. ``fields`` is ``HeistBatch.fields``. Set the result as ``policy.habits`` before practice, or on a finished agent.
    """

    at = lambda field, column: fields[field][0].start + fields[field][2].index(column)  # noqa: E731
    return {
        "inside": at("self", "seconds in this hiding place, t / (t + 10)"), "beside": at("hands", "interact would: hide"), "left": at("hides", "how recently I left it"),
        "speed": at("self", "velocity x"), "walls": at("walls", "free distance to walk"), "step": fields["walls"][1][1], "touch": 10.5 / 440,
        "use": 13, "after": after, "rate": rate, "back": back, "wall": wall,
    }


class Policy:
    """Three categorical choices (move, pace, act) and a value, from one observation."""

    habits: dict[str, float] | None = None

    def __init__(self, obs_size: int, heads: Sequence[int], hidden: Sequence[int] = (256, 128), seed: int = 0):
        rng = np.random.default_rng(seed)
        self.obs_size, self.heads, self.hidden = int(obs_size), tuple(int(h) for h in heads), tuple(int(h) for h in hidden)
        self.actor = MLP([obs_size, *hidden, sum(heads)], 0.01, rng)
        self.critic = MLP([obs_size, *hidden, 1], 1.0, rng)
        self.cuts = np.cumsum((0, *self.heads)).tolist()

    @property
    def params(self) -> list[np.ndarray]:
        return self.actor.params + self.critic.params

    def log_probs(self, obs: np.ndarray, mask: np.ndarray, keep: bool = False) -> np.ndarray:
        logits = self.actor.forward(obs, keep)
        if self.habits:
            logits = logits + self.nudge(obs)
        logits = np.where(mask > 0, logits, -1e8)
        out = np.empty_like(logits)
        for a, b in zip(self.cuts[:-1], self.cuts[1:]):
            part = logits[:, a:b] - logits[:, a:b].max(1, keepdims=True)
            out[:, a:b] = part - np.log(np.exp(part).sum(1, keepdims=True))
        return out

    def nudge(self, obs: np.ndarray) -> np.ndarray:
        """The same sums as ``habits`` in policy.js. It depends on the observation alone, so gradients are the network's own."""

        h, out = self.habits, np.zeros((len(obs), sum(self.heads)), np.float32)
        inside = 10.0 / (1.0 - np.minimum(0.9999, obs[:, h["inside"]].astype(np.float64))) - 10.0
        out[:, h["use"]] = h["rate"] * np.maximum(0.0, inside - h["after"]) - h["back"] * np.where(obs[:, h["beside"]] != 0, obs[:, h["left"]], 0.0)
        still = np.abs(obs[:, h["speed"]]) + np.abs(obs[:, h["speed"] + 1]) <= 0.01
        rays = h["walls"] + h["step"] * np.arange(0, 32, 8)  # right, down, left, up
        bare = (obs[:, rays] < h["touch"]) & (obs[:, rays + 1] == 0) & still[:, None]
        out[:, [1, 3, 5, 7]] = -h["wall"] * bare
        out[:, [2, 4, 6, 8]] = -h["wall"] * (bare & np.roll(bare, -1, 1))
        return out

    def value(self, obs: np.ndarray, keep: bool = False) -> np.ndarray:
        return self.critic.forward(obs, keep)[:, 0]

    def act(self, obs: np.ndarray, mask: np.ndarray, rng: np.random.Generator | None = None) -> tuple[np.ndarray, np.ndarray]:
        """Actions and their log-probability. Without ``rng`` it takes the likeliest choice."""

        logp = self.log_probs(obs, mask)
        noise = 0.0 if rng is None else rng.gumbel(size=logp.shape).astype(np.float32)
        actions, total = np.empty((len(obs), len(self.heads)), np.uint8), np.zeros(len(obs), np.float32)
        rows = np.arange(len(obs))
        for i, (a, b) in enumerate(zip(self.cuts[:-1], self.cuts[1:])):
            pick = (logp + noise)[:, a:b].argmax(1)
            actions[:, i] = pick
            total += logp[rows, a + pick]
        return actions, total

    # ------------------------------------------------------------- files
    def save(self, path: str | Path, **meta: Any) -> None:
        np.savez_compressed(path, *self.params, meta=json.dumps({"obs": self.obs_size, "heads": self.heads, "hidden": self.hidden, **({"habits": self.habits} if self.habits else {}), **meta}))

    @classmethod
    def load(cls, path: str | Path) -> tuple["Policy", dict[str, Any]]:
        with np.load(path, allow_pickle=False) as data:
            meta = json.loads(str(data["meta"]))
            policy = cls(meta["obs"], meta["heads"], meta["hidden"])
            policy.habits = meta.get("habits")
            for i, p in enumerate(policy.params):
                p[...] = data[f"arr_{i}"]
        return policy, meta

    def export(self, path: str | Path, **meta: Any) -> None:
        """The actor as JSON for the browser: one byte a weight, with a scale for each input. It picks the same action
        in more than 99 of 100 decisions, and the file is half the size of one in half precision. A path ending in ``.js`` gets a module, as the page's watch mode wants it."""

        text = lambda x: base64.b64encode(x.tobytes()).decode()  # noqa: E731
        layers = []
        for p in self.actor.params:
            if p.ndim == 1:
                layers.append({"shape": list(p.shape), "f16": text(p.astype("<f2"))})
                continue
            scale = np.maximum(np.abs(p).max(1), 1e-6).astype("<f4") / 127
            layers.append({"shape": list(p.shape), "i8": text(np.rint(p / scale[:, None]).astype("<i1")), "scale": text(scale)})
        file = json.dumps({"ghostline": "heist-policy", "version": 2, "obs": self.obs_size, "heads": self.heads, "layers": layers, **({"habits": self.habits} if self.habits else {}), **meta})
        Path(path).write_text(f"export const BRAIN = {file};\n" if Path(path).suffix == ".js" else file)
