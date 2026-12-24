"""PPO on the heist, in NumPy, sized for a laptop.

    from ghostline.heist.learn import Config, train
    train(Config(minutes=10, out="runs/heist"))

Everything a run needs to be repeated or continued lands in ``out``: the
configuration, a row per update in ``progress.jsonl``, a row per episode in
``episodes.jsonl``, the policy, and the policy as it was at each whole lesson.
"""

from __future__ import annotations

import json
import os
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any, Callable

import numpy as np

from ghostline.heist.bridge import HeistBatch
from ghostline.heist.curriculum import LadderCurriculum
from ghostline.heist.net import Adam, Policy, habits

_SIDE = ThreadPoolExecutor(1, thread_name_prefix="critic")


@dataclass
class Config:
    out: str | None = None
    minutes: float = 10.0
    max_steps: int = 10**12
    envs: int = 128
    workers: int = max(1, (os.cpu_count() or 2) - 1)  # leaves a core for the learner
    horizon: int = 64
    epochs: int = 3
    batches: int = 8
    lr: float = 5e-4
    critic_lr: float | None = None  # the same as lr unless given
    gamma: float = 0.995
    lam: float = 0.95
    clip: float = 0.2
    entropy: float = 0.008
    entropy_end: float = 0.003
    value_weight: float = 0.5
    max_norm: float = 0.5
    average: float = 0.0  # what is saved is a running average of the actor with this memory per update, which plays steadier
    target_kl: float = 0.03
    hidden: tuple[int, ...] = (256, 128)
    seed: int = 1
    rung: float | None = None  # None = automatic curriculum
    spread: tuple[float, float] | None = None  # or deal every rung between two evenly, for an agent that already plays
    warm: int = 0  # updates in which only the critic learns: an agent that learned by copying arrives without one
    start: float = 0.0
    top: float = 9.0
    promote: float = 0.75  # share of wins near the frontier that moves it up
    habits: bool = False  # see net.habits: no camping in a locker, no pushing at a wall
    keep_every: int = 0  # also keep the agent every so many decisions, for a learning curve
    resume: str | None = None
    game: str = "heist"
    new_buildings: int = 1  # drawn per worker during every update; episodes reuse the latest 40
    options: dict[str, Any] = field(default_factory=lambda: {"reward": "sparse", "shaping": "progress"})


def train(config: Config, report: Callable[[dict[str, Any]], None] | None = None) -> Policy:
    c = config
    rng = np.random.default_rng(c.seed)
    ladder = LadderCurriculum(start=c.start, top=c.top, promote=c.promote, seed=c.seed)
    out = Path(c.out) if c.out else None
    steps, spent = 0, 0.0
    batch = HeistBatch(c.envs, workers=c.workers, rung=c.rung if c.rung is not None else c.start, seed=c.seed, game=c.game, gamma=c.gamma, **{"fresh": 0.0, **c.options})
    try:
        if c.resume:
            policy, meta = Policy.load(c.resume)
            steps, spent = int(meta.get("steps", 0)), float(meta.get("seconds", 0.0))
            ladder.load({"frontier": meta.get("frontier", c.start)})
            rng = np.random.default_rng([c.seed, steps])
        else:
            policy = Policy(batch.obs_size, batch.action_sizes, c.hidden, c.seed)
        if c.habits:
            policy.habits = habits(batch.fields)
        if out:
            out.mkdir(parents=True, exist_ok=True)
            (out / "config.json").write_text(json.dumps(asdict(c), indent=1))
            log, episodes = open(out / "progress.jsonl", "a"), open(out / "episodes.jsonl", "a")
        actor_opt, critic_opt = Adam(policy.actor.params, c.lr), Adam(policy.critic.params, c.critic_lr or c.lr)
        calm = [p.copy() for p in policy.actor.params]

        def save(name: str) -> None:
            now = [p.copy() for p in policy.actor.params]
            for p, mean in zip(policy.actor.params, calm):
                p[...] = mean
            policy.save(out / name, steps=steps, seconds=spent + time.time() - began, frontier=ladder.frontier)
            for p, own in zip(policy.actor.params, now):
                p[...] = own

        T, N, D = c.horizon, c.envs, batch.obs_size
        obs = np.empty((T, N, D), np.float32)
        act = np.empty((T, N, len(batch.action_sizes)), np.uint8)
        mask = np.empty((T, N, batch.mask_size), np.uint8)
        logp, value, reward, stop, boot = (np.zeros((T, N), np.float32) for _ in range(5))
        deal = (lambda n: np.full(n, c.rung, np.float32)) if c.rung is not None else (lambda n: rng.uniform(*c.spread, n).astype(np.float32)) if c.spread else ladder.deal
        batch.set_rung(deal(N))
        batch.reset(c.seed + steps)
        recent: list[dict[str, Any]] = []
        began, update, mark, first = time.time(), 0, int(ladder.frontier), steps
        kept = steps // c.keep_every if c.keep_every else 0
        while time.time() - began < c.minutes * 60 and steps - first < c.max_steps:
            update += 1
            tick = time.time()
            progress = min(1.0, max((time.time() - began) / (c.minutes * 60), (steps - first) / c.max_steps))
            boot[:] = 0.0
            for t in range(T):
                obs[t], mask[t] = batch.obs, batch.mask
                act[t], logp[t] = policy.act(obs[t], mask[t], rng)
                batch.step_send(act[t])
                value[t] = policy.value(obs[t])  # while the games are stepping
                batch.step_wait()
                reward[t] = batch.reward
                stop[t] = np.maximum(batch.terminated, batch.truncated)
                if batch.ends:
                    cut = [e for e in batch.ends if e["outcome"] == "cut"]
                    if cut:  # an outside step limit is not an ending: credit what was still to come
                        boot[t, [e["env"] for e in cut]] = c.gamma * policy.value(np.stack([e["last_obs"] for e in cut]))
                    for e in batch.ends:
                        ladder.record(e["rung"], e["success"])
                        recent.append(e)
                        if out:
                            episodes.write(json.dumps({"step": steps + t * N, **{k: v for k, v in e.items() if k not in ("last_obs", "env")}}) + "\n")
                    batch.set_rung(deal(N))
            steps += T * N
            gather = time.time() - tick
            if c.new_buildings:
                batch.stock(deal(c.new_buildings * c.workers))
            following, last = policy.value(batch.obs), np.zeros(N, np.float32)
            advantage = np.empty_like(reward)
            for t in reversed(range(T)):
                live = 1.0 - stop[t]
                delta = reward[t] + boot[t] + c.gamma * following * live - value[t]
                last = delta + c.gamma * c.lam * live * last
                advantage[t], following = last, value[t]
            target = advantage + value
            flat = lambda x: x.reshape(T * N, *x.shape[2:])  # noqa: E731
            b_obs, b_act, b_mask, b_logp, b_adv, b_target = map(flat, (obs, act, mask, logp, advantage, target))
            entropy_weight = c.entropy + (c.entropy_end - c.entropy) * progress
            stats = _update(policy, actor_opt if update > c.warm else None, critic_opt, c, rng, entropy_weight, b_obs, b_act, b_mask, b_logp, b_adv, b_target)
            for mean, p in zip(calm, policy.actor.params):
                mean += (1 - c.average) * (p - mean)
            row = {
                "step": steps,
                "seconds": round(spent + time.time() - began, 1),
                "frontier": round(ladder.frontier, 3),
                "band_success": None if np.isnan(ladder.success) else round(ladder.success, 3),
                "success": round(float(np.mean([e["success"] for e in recent])), 3) if recent else None,
                "caught": round(float(np.mean([e["outcome"] == "caught" for e in recent])), 3) if recent else None,
                "seen_seconds": round(float(np.mean([e["seen_seconds"] for e in recent])), 2) if recent else None,
                "episodes": len(recent),
                "explained": round(float(1 - (target - value).var() / (target.var() + 1e-8)), 3),
                "steps_per_second": round(T * N / (time.time() - tick)),
                "gather_share": round(gather / (time.time() - tick), 2),
                **stats,
            }
            recent = []
            if out:
                log.write(json.dumps(row) + "\n")
                if ladder.frontier >= mark + 1:  # keep the agent as it was at each whole lesson, to look back at
                    mark = int(ladder.frontier)
                    save(f"lesson-{mark}.npz")
                if c.keep_every and steps // c.keep_every > kept:
                    kept = steps // c.keep_every
                    save(f"step-{kept * c.keep_every:09d}.npz")
                if update % 10 == 0:
                    log.flush()
                    episodes.flush()
                    save("policy.npz")
            if report:
                report(row)
        if out:
            log.close()
            episodes.close()
            save("policy.npz")
        for p, mean in zip(policy.actor.params, calm):
            p[...] = mean
    finally:
        batch.close()
    return policy


def _update(policy: Policy, actor_opt: Adam | None, critic_opt: Adam, c: Config, rng: np.random.Generator, entropy_weight: float, obs, act, mask, old, adv, target) -> dict[str, float]:
    """One PPO update. The two networks share nothing, so they learn side by side on two cores."""

    size = len(obs) // c.batches
    orders = [rng.permutation(len(obs)) for _ in range(c.epochs)]
    batches = [order[start : start + size] for order in orders for start in range(0, size * c.batches, size)]

    def fit_critic() -> None:
        for index in batches:  # half squared error
            v = policy.value(obs[index], keep=True)
            critic_opt.step(policy.critic.backward(((v - target[index]) * c.value_weight / len(index))[:, None].astype(np.float32)), c.max_norm)

    critic = _SIDE.submit(fit_critic)
    kls, entropies, clips = [], [], []
    for index in batches:
        o, a, m = obs[index], act[index], mask[index]
        n, rows = len(index), np.arange(len(index))
        g = adv[index]
        g = (g - g.mean()) / (g.std() + 1e-8)
        lp = policy.log_probs(o, m, keep=True)
        p = np.exp(lp)
        chosen = np.zeros_like(lp)
        new, entropy = np.zeros(n, np.float32), np.zeros(n, np.float32)
        grad = np.zeros_like(lp)
        for i, (x, y) in enumerate(zip(policy.cuts[:-1], policy.cuts[1:])):
            pick = x + a[:, i]
            chosen[rows, pick] = 1.0
            new += lp[rows, pick]
            plogp = np.where(p[:, x:y] > 0, p[:, x:y] * lp[:, x:y], 0.0)
            h = -plogp.sum(1)
            entropy += h
            # d(-H)/dlogits = p * (log p + H)
            grad[:, x:y] += entropy_weight * (plogp + p[:, x:y] * h[:, None])
        log_ratio = new - old[index]
        ratio = np.exp(log_ratio)
        kl = float((ratio - 1 - log_ratio).mean())
        kls.append(kl)
        entropies.append(float(entropy.mean()))
        clips.append(float((np.abs(ratio - 1) > c.clip).mean()))
        if actor_opt is None or kl > c.target_kl:
            break
        active = ~(((ratio > 1 + c.clip) & (g > 0)) | ((ratio < 1 - c.clip) & (g < 0)))
        weight = -(g * ratio * active)[:, None]
        grad += weight * (chosen - p)
        actor_opt.step(policy.actor.backward((grad / n).astype(np.float32)), c.max_norm)
    critic.result()
    return {"kl": round(float(np.mean(kls)), 4), "entropy": round(float(np.mean(entropies)), 3), "clipped": round(float(np.mean(clips)), 3)}
