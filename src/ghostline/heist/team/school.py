"""Where the runner learns to find its way, before it meets guards who learn.

It starts from nothing: no script to copy, no released agent. The nights grow
with it (``heist/rl/tasks.js``): first only the way out is left to find in an
empty building, then more and more of the heist, then the whole of it, then the
usual cast walks in, and at last the dial goes up. The next step comes when it
gets through most nights of the one before.

Plain PPO over stretches of nights, with the memory of ``recall.py`` learned
through time. Two things exist only here and never reach the player: a judge who
sees the whole building and says how a night is going, and an exercise in which
the network has to recite where the things it *has already seen* are, which
teaches the notebook to be worth keeping.
"""

from __future__ import annotations

import json
import os
import time
from collections import deque
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

import numpy as np
import torch
from torch import Tensor, nn
from torch.nn import functional as F

from . import bridge
from .nights import SEEDS
from .recall import Player, Runner, Stretch, _linear


@dataclass
class Config:
    out: str = "runs/school"
    envs: int = 128
    workers: int = os.cpu_count() or 4
    horizon: int = 128
    minutes: float = 30.0
    decisions: float = 1e12
    seed: int = 1
    device: str = "cpu"
    start: str | None = None  # weights to begin from
    level: float = 2.1  # the hardest rung on offer; it goes up by itself
    level_max: float = 9.0
    step_up: float = 0.1
    ready: float = 0.7  # share of the hardest nights won before the next step
    fresh: float = 0.5  # share of nights in a building nobody has seen yet
    recent: int = 24
    lr: float = 4e-4
    lr_judge: float = 5e-4
    passes: int = 3
    batch: int = 32  # nights a batch, each a whole stretch
    clip: float = 0.2
    variety: float = 0.008
    fade: float = 0.998  # credit fades with this per tenth of a second
    trust: float = 0.95
    recite: float = 0.2
    pay: dict[str, float] = field(default_factory=lambda: {"goal": 0.5, "escaped": 1.0, "caught": -1.0, "timeout": -0.5, "newly seen": 1.0, "hearts lost": -0.1, "idle": -0.003, "walk covered": 0.0})
    save_minutes: float = 5.0


class Judge(nn.Module):
    """The whole building -> what the rest of the night is worth, in units of its own running spread."""

    def __init__(self, size: int, wide: int = 256, seed: int = 5):
        super().__init__()
        with torch.random.fork_rng(devices=[]):
            torch.manual_seed(seed)
            self.net = nn.Sequential(_linear(size, wide), nn.LayerNorm(wide), nn.SiLU(), _linear(wide, wide), nn.LayerNorm(wide), nn.SiLU(), _linear(wide, 1, 0.1))
        self.register_buffer("mean", torch.zeros(()))
        self.register_buffer("spread", torch.ones(()))

    def forward(self, x: Tensor) -> Tensor:
        return self.net(x)[..., 0]

    def value(self, x: Tensor) -> Tensor:
        return self(x) * self.spread + self.mean

    def follow(self, returns: Tensor, rate: float = 0.02) -> None:
        """Move to a new scale without changing what is said."""

        mean, spread = self.mean.clone(), self.spread.clone()
        self.mean += rate * (returns.mean() - self.mean)
        self.spread += rate * (returns.std().clamp(min=0.05) - self.spread)
        last = self.net[-1]
        last.weight.data *= spread / self.spread
        last.bias.data = (last.bias.data * spread + mean - self.mean) / self.spread


class Lessons:
    """Which night comes next."""

    def __init__(self, c: Config, workers: int):
        self.c, self.level, self.count = c, c.level, 0
        self.rng = np.random.default_rng(c.seed * 7 + 3)
        self.known: list[list[tuple[int, float]]] = [[] for _ in range(workers)]
        self.top: deque[bool] = deque(maxlen=120)

    def deal(self, worker: int, n: int) -> list[dict[str, Any]]:
        out, c = [], self.c
        for _ in range(n):
            seed = SEEDS["train"] + self.count
            self.count += 1
            low = max(2.0, self.level - 0.25) if self.rng.random() < 0.6 else 2.0
            rung = float(self.rng.uniform(low, self.level))
            setup: dict[str, Any] = {"rung": rung, "seed": seed}
            hard, known = max(1.0, rung - 3), self.known[worker]
            near = [k for k in known if abs(k[1] - hard) < 0.5]
            if len(near) < 4 or self.rng.random() < c.fresh:
                known.append((seed, round(hard, 2)))
                del known[: -c.recent]
                place = known[-1]
            else:
                place = near[int(self.rng.integers(len(near)))]
            setup["building"] = {"seed": place[0], "difficulty": place[1]}
            if rung < 3:
                setup["options"] = {"clock": 45 + 150 * (rung - 2)}  # time to search; the usual limit would give the distance away
            out.append({"id": seed, "runner": 0, "team": "script", "setup": setup})
        return out

    def result(self, night: dict[str, Any], won: bool) -> None:
        if night["setup"]["rung"] > self.level - 0.25:
            self.top.append(won)
            if len(self.top) == self.top.maxlen and np.mean(self.top) >= self.c.ready and self.level < self.c.level_max:
                self.level = min(self.c.level_max, round(self.level + self.c.step_up, 3))
                self.top.clear()


class Whole:
    """Where the judge's numbers hold what the exercise asks for."""

    def __init__(self, schema: dict[str, Any]):
        parts = {p["name"]: p for p in schema["whole_layout"]}
        self.need, self.out, self.share = parts["need"], parts["way out"], parts["search"]["at"]

    def recital(self, whole: Tensor) -> tuple[Tensor, Tensor]:
        """For the nearest seen key, the vault and the nearest seen way out: seen (…,3), and where from here (…,3,2) / 440."""

        n, o = self.need, self.out
        need = whole[..., n["at"] : n["at"] + n["rows"] * n["cols"]].unflatten(-1, (n["rows"], n["cols"]))
        out = whole[..., o["at"] : o["at"] + o["rows"] * o["cols"]].unflatten(-1, (o["rows"], o["cols"]))
        col = lambda part, name: part["columns"].index(name)  # noqa: E731
        groups = []
        for rows, part, kind in ((need, n, "key"), (need, n, "vault"), (out, o, "present")):
            ok = rows[..., col(part, kind)] * rows[..., col(part, "has been seen")] > 0
            at = rows[..., [col(part, "x"), col(part, "y")]] * 600 / 440
            groups.append((ok, at))
        seen, where = [], []
        for ok, at in groups:
            best = torch.where(ok, (at**2).sum(-1), 1e9).argmin(-1, keepdim=True)
            seen.append(ok.any(-1))
            where.append(torch.gather(at, -2, best[..., None].expand(*best.shape, 2))[..., 0, :])
        return torch.stack(seen, -1), torch.stack(where, -2)


class School:
    def __init__(self, c: Config, resume: bool = False):
        self.c, self.dev = c, torch.device(c.device)
        self.path = Path(c.out)
        self.path.mkdir(parents=True, exist_ok=True)
        self.workers = bridge.workers(c.envs, c.workers)
        self.schema = s = self.workers[0].schema
        self.net = Runner(s, seed=c.seed).to(self.dev)
        self.judge = Judge(s["whole"], seed=c.seed + 5).to(self.dev)
        self.whole = Whole(s)
        self.opt = torch.optim.Adam(self.net.parameters(), lr=c.lr, eps=1e-5)
        self.opt_judge = torch.optim.Adam(self.judge.parameters(), lr=c.lr_judge, eps=1e-5)
        self.players = [Player(self.net, w.n, c.device) for w in self.workers]
        self.lessons = Lessons(c, len(self.workers))
        self.waiting: list[list[dict[str, Any]]] = [[] for _ in self.workers]
        self.playing: list[list[Any]] = [[None] * w.n for w in self.workers]
        self.gen = torch.Generator().manual_seed(c.seed)
        self.rng = np.random.default_rng(c.seed)
        self.update = self.played = 0
        self.spent = {"play": 0.0, "learn": 0.0}
        self.last: deque[dict[str, Any]] = deque(maxlen=300)
        names = s["signals"]
        self.pay = np.zeros(len(names), np.float32)
        for name, value in c.pay.items():
            if name in names:
                self.pay[names.index(name)] = value
        self.goals = [names.index("keys taken"), names.index("vault opened")]
        if c.start:
            self.read(c.start)
        if resume and (self.path / "state.pt").exists():
            self.load()
        else:
            (self.path / "config.json").write_text(json.dumps(asdict(c), indent=1))
            (self.path / "progress.jsonl").write_text("")
        for i, w in enumerate(self.workers):
            self._add(i, self.lessons.deal(i, w.n + w.n // 2))
            w.start()
            self._follow(i)

    def close(self) -> None:
        for w in self.workers:
            w.close()

    # ------------------------------------------------------------ playing
    def _add(self, i: int, nights: list[dict[str, Any]]) -> None:
        self.waiting[i] += nights
        self.workers[i].add(nights)

    def _follow(self, i: int) -> list[tuple[dict[str, Any], dict[str, Any]]]:
        w, seats = self.workers[i], self.playing[i]
        ended = [(seats[e["env"]], e) for e in w.ends]
        for env in np.flatnonzero(w.status & bridge.BEGUN):
            seats[env] = self.waiting[i].pop(0)
        return ended

    def play(self) -> dict[str, Any]:
        c = self.c
        t0 = time.perf_counter()
        torch.set_num_threads(1)
        rolls = []
        for w, p in zip(self.workers, self.players):
            p.record(c.horizon)
            rolls.append({"pads": torch.zeros(w.n, c.horizon, 3, dtype=torch.int64), "lp": torch.zeros(w.n, c.horizon, p.mask), "whole": torch.zeros(w.n, c.horizon + 1, self.schema["whole"]), "pay": torch.zeros(w.n, c.horizon), "over": torch.zeros(w.n, c.horizon, dtype=torch.bool)})
        for t in range(c.horizon + 1):
            for i, (w, p, r) in enumerate(zip(self.workers, self.players, rolls)):
                if t:
                    w.receive()
                    pay = w.signals @ self.pay
                    # every key and the vault are worth the same, and all of them together what a building's worth of goals is
                    for night, e in self._follow(i):
                        env = e["env"]
                        r["over"][env, t - 1] = True
                        pay[env] += c.pay[e["outcome"]]
                        won = e["outcome"] == "escaped"
                        self.lessons.result(night, won)
                        self.last.append({"rung": night["setup"]["rung"], "won": won, "end": e["outcome"], "seconds": e["seconds"], "goals": e["goals"] / max(1, e["goals_total"]), "searched": e["life"]["searched"], "walked": e["life"]["walked"]})
                    pay += c.pay["goal"] * w.signals[:, self.goals].sum(1)
                    r["pay"][:, t - 1] = torch.from_numpy(pay)
                r["whole"][:, t] = torch.from_numpy(w.whole)
                if t == c.horizon:
                    continue
                noise = -torch.log(-torch.log(torch.rand(w.n, p.mask, generator=self.gen).clamp(1e-9, 1 - 1e-7)))
                pads, lp = p.step(torch.from_numpy(w.obs).to(self.dev, copy=True), torch.from_numpy(w.mask).to(self.dev).bool(), torch.from_numpy((w.status & bridge.BEGUN) > 0).to(self.dev), noise.to(self.dev))
                pads = pads.cpu()
                w.send_step(pads.numpy().astype(np.uint8), np.zeros(w.n, np.uint8))
                r["pads"][:, t], r["lp"][:, t] = pads, lp.cpu()
        for i, w in enumerate(self.workers):
            short = w.n // 2 - len(self.waiting[i])
            if short > 0:
                nights = self.lessons.deal(i, short)
                self._add(i, nights)
                w.stock([n["setup"] for n in nights])
        self.played += c.envs * c.horizon
        self.spent["play"] += time.perf_counter() - t0
        out = {k: torch.cat([r[k] for r in rolls]).to(self.dev) for k in rolls[0]}
        out["stretch"] = Stretch.join([p.seats.tape.cut() for p in self.players])
        return out

    # ------------------------------------------------------------ learning
    def learn(self, r: dict[str, Any]) -> dict[str, float]:
        c = self.c
        t0 = time.perf_counter()
        torch.set_num_threads(os.cpu_count() or 1)
        n, time_, size = len(r["pads"]), c.horizon, r["whole"].shape[-1]
        with torch.no_grad():
            value = self.judge.value(r["whole"].view(-1, size)).view(n, time_ + 1)
        gain, run = torch.zeros(n, time_, device=self.dev), torch.zeros(n, device=self.dev)
        for t in reversed(range(time_)):
            go = (~r["over"][:, t]).float()
            step = r["pay"][:, t] + c.fade * go * value[:, t + 1] - value[:, t]
            run = step + c.fade * c.trust * go * run
            gain[:, t] = run
        returns = gain + value[:, :-1]
        explained = 1 - (returns - value[:, :-1]).var() / returns.var().clamp(min=1e-6)
        self.judge.follow(returns)
        want = (returns - self.judge.mean) / self.judge.spread
        whole = r["whole"][:, :-1]
        for _ in range(2):
            for pick in torch.randperm(n * time_, generator=self.gen).to(self.dev).split(4096):
                miss = F.smooth_l1_loss(self.judge(whole.reshape(-1, size)[pick]), want.reshape(-1)[pick], beta=1.0)
                self.opt_judge.zero_grad()
                miss.backward()
                nn.utils.clip_grad_norm_(self.judge.parameters(), 1.0)
                self.opt_judge.step()
        gain = ((gain - gain.mean()) / (gain.std() + 1e-6)).clamp(-5, 5)
        seen, where = self.whole.recital(whole)
        share = whole[..., self.whole.share]
        cuts, sums, count = self.net.cuts, np.zeros(6), 0
        index = r["pads"] + torch.tensor(cuts[:-1], device=self.dev)
        for _ in range(c.passes):
            for pick in torch.randperm(n, generator=self.gen).to(self.dev).split(c.batch):
                s = r["stretch"].pick(pick)
                lp, z = self.net.stretch(s)
                old = r["lp"][pick]
                now, then = (torch.gather(x, -1, index[pick]).sum(-1) for x in (lp, old))
                ratio = torch.exp(now - then)
                g = gain[pick]
                push = -torch.minimum(g * ratio, g * ratio.clamp(1 - c.clip, 1 + c.clip)).mean()
                p = lp.exp()
                variety = -(p * lp.clamp(min=-30)).sum(-1).mean()
                said = self.net.recite(z)
                ok = seen[pick]
                recite = F.binary_cross_entropy_with_logits(said[..., :3], ok.float()) + (F.smooth_l1_loss(said[..., 3:9].unflatten(-1, (3, 2)), where[pick], beta=0.2, reduction="none").sum(-1) * ok).sum() / ok.sum().clamp(min=1) + F.mse_loss(said[..., 9], share[pick])
                loss = push - c.variety * variety + c.recite * recite
                self.opt.zero_grad()
                loss.backward()
                norm = nn.utils.clip_grad_norm_(self.net.parameters(), 0.5)
                self.opt.step()
                with torch.no_grad():
                    off = (((said[..., 3:9].unflatten(-1, (3, 2)) - where[pick]) ** 2).sum(-1).sqrt() * ok).sum() / ok.sum().clamp(min=1) * 440
                    sums += [float((then - now).mean()), float(((ratio - 1).abs() > c.clip).float().mean()), float(variety), float(recite), float(off), float(norm)]
                count += 1
        for p in self.players:
            p.reread()
        self.spent["learn"] += time.perf_counter() - t0
        sums /= max(1, count)
        return dict(zip(("away", "clipped", "variety", "recite", "recite_off", "norm"), sums.tolist())) | {"judge_explains": float(explained), "pay": float(r["pay"].sum(1).mean())}

    # ------------------------------------------------------------ running
    def run(self) -> None:
        c, began, saved = self.c, time.perf_counter(), time.perf_counter()
        while (time.perf_counter() - began) / 60 < c.minutes and self.played < c.decisions and not (self.path / "STOP").exists():
            log = self.learn(self.play())
            self.update += 1
            if self.update % 10 == 0:
                top = [x for x in self.last if x["rung"] > self.lessons.level - 0.25]
                mean = lambda key, rows: float(np.mean([x[key] for x in rows])) if rows else 0.0  # noqa: E731
                row = {"update": self.update, "played": self.played, "minutes": round((time.perf_counter() - began) / 60, 2), "level": self.lessons.level, "won_top": mean("won", top), "won": mean("won", list(self.last)), "goals": mean("goals", top), "seconds": mean("seconds", top), "searched": mean("searched", top), "caught": float(np.mean([x["end"] == "caught" for x in top])) if top else 0.0, **log, "play_s": round(self.spent["play"], 1), "learn_s": round(self.spent["learn"], 1)}
                with (self.path / "progress.jsonl").open("a") as file:
                    file.write(json.dumps(row) + "\n")
            if time.perf_counter() - saved > c.save_minutes * 60:
                self.save()
                saved = time.perf_counter()
        self.save()

    def save(self) -> None:
        part = self.path / "state.part"
        torch.save({"net": self.net.state_dict(), "shape": self.net.shape, "judge": self.judge.state_dict(), "opt": self.opt.state_dict(), "opt_judge": self.opt_judge.state_dict(), "level": self.lessons.level, "count": self.lessons.count, "update": self.update, "played": self.played, "spent": self.spent}, part)
        part.replace(self.path / "state.pt")

    def read(self, path: str | Path) -> dict[str, Any]:
        saved = torch.load(path, map_location=self.dev, weights_only=True)
        self.net.load_state_dict(saved["net"])
        self.judge.load_state_dict(saved["judge"])
        return saved

    def load(self) -> None:
        saved = self.read(self.path / "state.pt")
        self.opt.load_state_dict(saved["opt"])
        self.opt_judge.load_state_dict(saved["opt_judge"])
        self.lessons.level, self.lessons.count = saved["level"], saved["count"]
        self.update, self.played, self.spent = saved["update"], saved["played"], saved["spent"]
