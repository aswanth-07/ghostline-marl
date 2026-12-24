"""Learn from a skilled scripted player before learning alone, in NumPy.

    from ghostline.heist.imitate import Lessons, imitate
    imitate(Lessons(minutes=15, out="runs/lessons"))

A teacher sits beside every game and says, at every decision, what it would
press there (``HeistBatch(teacher="skilled")``). It has the agent's own eyes and
buttons, so what it does can be copied. At first it plays and the agent watches.
Soon the agent plays and the teacher only comments, so the agent also learns the
way back from its own mistakes, which a recording of good play never shows
(this is DAgger: Ross, Gordon and Bagnell, 2011).

The result is an ordinary policy: score it, play it, or let ``learn.train`` go on
from it with ``resume=``.
"""

from __future__ import annotations

import json
import os
import time
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any, Callable

import numpy as np

from ghostline.heist.bridge import HeistBatch
from ghostline.heist.net import Adam, Policy


@dataclass
class Lessons:
    out: str | None = None
    minutes: float = 15.0
    max_steps: int = 10**12
    envs: int = 96
    workers: int = max(1, (os.cpu_count() or 2) - 1)
    hidden: tuple[int, ...] = (384, 192)
    lr: float = 1e-3
    lr_end: float = 1e-4
    size: int = 512  # decisions learned from while the games take one step
    buffer: int = 300_000  # the latest decisions, kept to learn from more than once
    watch: float = 0.2  # share of the run over which the teacher hands over the pad
    low: float = 3.0  # rungs are dealt evenly from here
    high: float = 9.0  # to here
    seed: int = 1
    keep: float = 0  # also keep the agent every so many minutes, for a learning curve
    resume: str | None = None
    teacher: str = "skilled"  # any scripted player, see heist/rl/bots.js, or "expert"
    game: str = "heist"
    options: dict[str, Any] = field(default_factory=dict)


def imitate(config: Lessons, report: Callable[[dict[str, Any]], None] | None = None) -> Policy:
    c = config
    rng = np.random.default_rng(c.seed)
    batch = HeistBatch(c.envs, workers=c.workers, rung=c.low, seed=c.seed, game=c.game, teacher=c.teacher, **{"fresh": 0.25, **c.options})
    out = Path(c.out) if c.out else None
    try:
        policy = Policy.load(c.resume)[0] if c.resume else Policy(batch.obs_size, batch.action_sizes, c.hidden, c.seed)
        optimizer = Adam(policy.actor.params, c.lr)
        if out:
            out.mkdir(parents=True, exist_ok=True)
            (out / "config.json").write_text(json.dumps(asdict(c), indent=1))
            log = open(out / "progress.jsonl", "a")
        size = max(c.size, c.buffer)
        seen = np.empty((size, batch.obs_size), np.float16)  # half precision is plenty here and halves the memory
        masks, told = np.empty((size, batch.mask_size), np.uint8), np.empty((size, 3), np.uint8)
        N, at, full, steps = c.envs, 0, 0, 0
        deal = lambda: rng.uniform(c.low, c.high, N)  # noqa: E731
        batch.set_rung(deal())
        batch.reset(c.seed)
        teaching = np.ones(N, bool)  # who holds the pad in each game
        ends: list[tuple[float, bool, bool]] = []
        losses: list[tuple[float, float]] = []
        began = marked = kept = time.time()
        while time.time() - began < c.minutes * 60 and steps < c.max_steps:
            progress = min(1.0, max((time.time() - began) / (c.minutes * 60), steps / c.max_steps))
            obs, mask, advice = batch.obs.copy(), batch.mask.copy(), batch.advice.copy()
            allowed(advice, mask, policy.cuts)
            action = np.where(teaching[:, None], advice, policy.act(obs, mask, rng)[0]).astype(np.uint8)
            batch.step_send(action)
            for i in range(N):  # a ring of the latest decisions
                seen[at], masks[at], told[at] = obs[i], mask[i], advice[i]
                at = (at + 1) % size
            full = min(size, full + N)
            steps += N
            if full >= 4 * c.size:  # learn while the games are stepping
                optimizer.lr = c.lr + (c.lr_end - c.lr) * progress
                index = rng.integers(0, full, c.size)
                losses.append(fit(policy, optimizer, seen[index].astype(np.float32), masks[index], told[index]))
            batch.step_wait()
            if batch.ends:
                hand = max(0.0, 1 - progress / max(c.watch, 1e-9))
                for e in batch.ends:
                    ends.append((e["rung"], bool(e["success"]), bool(teaching[e["env"]])))
                    teaching[e["env"]] = rng.random() < hand
                batch.set_rung(deal())
            if time.time() - marked > 20:
                marked = time.time()
                mine = [e for e in ends if not e[2]]
                rate = lambda lo, hi, who: (lambda r: round(float(np.mean(r)), 3) if r else None)([e[1] for e in who if lo <= e[0] < hi])  # noqa: E731
                row = {
                    "step": steps, "seconds": round(marked - began, 1), "steps_per_second": round(steps / (marked - began)),
                    "loss": round(float(np.mean([x[0] for x in losses])), 3), "agrees": round(float(np.mean([x[1] for x in losses])), 3),
                    "teacher_plays": round(float(teaching.mean()), 2), "episodes": len(mine),
                    "wins_company": rate(3, 4, mine), "wins_1_to_2": rate(4, 5, mine), "wins_2_to_4": rate(5, 7, mine), "wins_4_to_6": rate(7, 9.1, mine),
                    "teacher_wins_1_to_2": rate(4, 5, [e for e in ends if e[2]]),
                }
                ends, losses = ends[-400:], []
                if out:
                    log.write(json.dumps(row) + "\n")
                    log.flush()
                    policy.save(out / "policy.npz", steps=steps, seconds=marked - began)
                    if c.keep and marked - kept >= 60 * c.keep - 10:
                        kept = marked
                        policy.save(out / f"step-{steps:09d}.npz", steps=steps, seconds=marked - began)
                if report:
                    report(row)
        if out:
            log.close()
            policy.save(out / "policy.npz", steps=steps, seconds=time.time() - began)
    finally:
        batch.close()
    return policy


def allowed(advice: np.ndarray, mask: np.ndarray, cuts: list[int]) -> None:
    """Turn advice that could not be pressed right now into the choice that does nothing."""

    rows = np.arange(len(advice))
    for i, start in enumerate(cuts[:-1]):
        advice[:, i] = np.where(mask[rows, start + advice[:, i]] > 0, advice[:, i], 0)


def fit(policy: Policy, optimizer: Adam, obs: np.ndarray, mask: np.ndarray, told: np.ndarray, max_norm: float = 1.0) -> tuple[float, float]:
    """One step of cross-entropy towards what the teacher said. Returns the loss and how often the move agrees."""

    logp = policy.log_probs(obs, mask, keep=True)
    rows, n = np.arange(len(obs)), len(obs)
    grad, loss = np.exp(logp), 0.0
    for i, start in enumerate(policy.cuts[:-1]):
        pick = start + told[:, i]
        grad[rows, pick] -= 1.0
        loss -= float(logp[rows, pick].mean())
    agrees = float((logp[:, : policy.cuts[1]].argmax(1) == told[:, 0]).mean())
    optimizer.step(policy.actor.backward((grad / n).astype(np.float32)), max_norm)
    return loss, agrees
