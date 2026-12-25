"""Where the runner learns to find its way, before it meets guards who learn.

It starts from nothing: no script to copy, no released agent, unless it is given
a ``tutor``: a plain search script that plays by the same senses and says, for a
while, what it would press in the runner's place. In a share of the nights
(``led``) the tutor even presses the buttons, so that the runner has been through
a whole heist before it can do one. Those nights only teach by example: they
count for nothing else. All of this fades to nothing by itself.

The nights grow with it (``heist/rl/tasks.js``): first only the way out is left
to find in an empty building, then more and more of the heist, then the whole of
it, then the usual cast walks in, and at last the dial goes up. The next step
comes when it gets through most nights of the one before.

Plain PPO over stretches of nights, with the memory of ``recall.py`` learned
through time. Two things exist only here and never reach the player: a judge who
sees the whole building and says how a night is going, and an exercise in which
the network has to recite where the things it *has already seen* are, which
teaches the notebook to be worth keeping. With a tutor there is a second one:
to say where the tutor would be going now, which is mostly the nearest place
that has not been looked at. The tutor works that out from its own sketch, so
the answer holds nothing the runner could not have remembered itself.

On a processor the work is split over ``ranks`` processes that each play and
study their own nights and agree on every step the network takes (gradients are
averaged), so all of them hold the same network all the time. On a graphics card
one process does it all.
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
from .crew import Crew
from .crew import run as together
from .nights import SEEDS
from .recall import Player, Runner, Stretch, _linear


@dataclass
class Config:
    out: str = "runs/school"
    envs: int = 128
    workers: int = os.cpu_count() or 4
    ranks: int = 0  # processes that learn together; 0 for one a core, or one on a graphics card
    fast: bool = True  # compile the network (half a minute at the start, several times faster after it)
    hold: int = 1  # with nothing to react to, buttons stay as they are for up to this many tenths of a second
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
    fresh: float = 0.3  # share of nights in a building nobody has seen yet
    recent: int = 40
    seen_first: float = 0.0  # share of the nights that are a whole heist in an empty building from the start
    lr: float = 4e-4
    lr_judge: float = 5e-4
    passes: int = 3
    batch: int = 32  # nights a batch, each a whole stretch
    clip: float = 0.2
    variety: float = 0.008
    fade: float = 0.998  # credit fades with this per tenth of a second
    trust: float = 0.95
    recite: float = 0.2
    foresee: float = 0.3  # how much it counts to say where the tutor would be going, as long as there is a tutor
    tutor: str = ""  # a scripted runner who plays by the same senses ("explorer") and says what it would press; "" for none
    tutor_worth: float = 0.5  # how much agreeing with it counts at first
    tutor_for: float = 1.5e6  # decisions until it has nothing more to say; it goes quiet evenly
    turns: float = 0.0  # how much more the led nights count where the tutor turns or sets out: only for where it goes then, not for when
    led: float = 0.0  # share of the nights, at first, in which the tutor presses the buttons: whole heists in empty buildings
    watch: float = 0.0  # decisions at the very start in which the runner only watches: it is led through every night and tries for nothing but to press what the tutor does
    hard: bool = False  # the tutor leads nights with guards too, and a night is as likely to be of one rung as of another, from the whole heist in an empty building up to the hardest on offer; for a tutor who can fight ("fighter")
    whisper: str = ""  # on the nights the runner plays itself the tutor says what it would press: "" never, so only led nights teach by example; "fights" only when somebody is after the runner, and from a tutor who would rather not be seen ("shade") also when to use a tool, press a button or go on tiptoe, but never which way to go; "all" always, which made it dither
    steady: tuple[float, float, float] = (1.0, 1.0, 1.0)  # how much surer than its lessons the runner plays, for the way, the pace and the hands: below one, its odds are sharpened at the start, and what the tutor presses is learned as odds without that
    pay: dict[str, float] = field(default_factory=lambda: {"goal": 0.5, "escaped": 1.0, "caught": -1.0, "timeout": -0.5, "newly seen": 1.0, "hearts lost": -0.1, "idle": -0.003, "walk covered": 0.0, "a tenth of a second": 0.0})
    save_minutes: float = 5.0


def whispered(advice: np.ndarray, pressing: np.ndarray) -> np.ndarray:
    """What the tutor says over the shoulder of a runner that plays itself: all it would press while somebody is after it
    or a tool has a use, the pace and the hands where those keep it unseen, and never the way: that comes from the tutor's
    own sketch of the building, and a runner told two ways at once finds neither."""

    out = advice.copy()
    out[pressing == 0], out[pressing == 2, 0] = 255, 255
    return out


def whither(lp: Tensor, before: Tensor, way: Tensor) -> tuple[Tensor, Tensor]:
    """Where to, given that it turns: how much each moment misses the way the tutor turns to, and which moments are turns.

    Nine moments in ten the tutor only walks on, so a runner that has learned to
    walk on has learned nearly all of what it was shown and still does not know
    the way. Here a moment counts when the tutor sets out from standing or turns
    by more than 45 degrees, and only the ways that would be such a turn are
    weighed against each other: that says where to go and nothing about when, so
    the runner does not learn to turn more often than it was shown.

    lp (..., buttons), before (..., buttons) what it pressed last, way (...) what the tutor presses, 0 for standing and more than 8 for nothing said.
    """

    last = before[..., :9].argmax(-1, keepdim=True)
    off = (torch.arange(8, device=lp.device) - (last - 1)) % 8
    turns = (torch.minimum(off, 8 - off) > 1) | (last == 0)
    to = (way.long() - 1).clamp(0, 7)[..., None]
    counts = (way > 0) & (way < 9) & turns.gather(-1, to)[..., 0]
    odds = lp[..., 1:9].clamp(min=-30).masked_fill(~turns, -1e9)
    miss = torch.logsumexp(odds, -1) - odds.masked_fill(~counts[..., None], 0.0).gather(-1, to)[..., 0]
    return torch.where(counts, miss.clamp(max=12), torch.zeros_like(miss)), counts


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

    def follow(self, middle: Tensor, wide: Tensor, rate: float = 0.02) -> None:
        """Move to a new scale without changing what is said."""

        mean, spread = self.mean.clone(), self.spread.clone()
        self.mean += rate * (middle - self.mean)
        self.spread += rate * (wide.clamp(min=0.05) - self.spread)
        last = self.net[-1]
        last.weight.data *= spread / self.spread
        last.bias.data = (last.bias.data * spread + mean - self.mean) / self.spread


def clock(rung: float) -> float:
    """Seconds for a heist that begins part-way, enough to search in; the usual limit would give the distance away."""

    return 60 + 180 * (rung - 2)


class Lessons:
    """Which night comes next."""

    def __init__(self, c: Config, workers: int, rank: int = 0, ranks: int = 1):
        self.c, self.level, self.count, self.rank, self.ranks = c, c.level, 0, rank, ranks
        self.rng = np.random.default_rng((c.seed * 7 + 3, rank))
        self.known: list[list[tuple[int, float]]] = [[] for _ in range(workers)]
        self.top: deque[bool] = deque(maxlen=120)

    def deal(self, worker: int, n: int, led: float = 0.0) -> list[dict[str, Any]]:
        out, c = [], self.c
        for _ in range(n):
            seed = SEEDS["train"] + self.count * self.ranks + self.rank
            self.count += 1
            low = max(2.0, self.level - 0.25) if self.rng.random() < 0.6 else 2.0
            rung = float(self.rng.uniform(low, self.level))
            if self.rng.random() < c.seen_first:
                rung = 3.0
            shown = led > 0 and self.rng.random() < led
            if c.hard:
                rung = 3.0 if self.rng.random() < c.seen_first else float(self.rng.uniform(min(3.5, self.level), self.level))
            elif shown:
                rung = 3.0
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
                setup["options"] = {"clock": clock(rung)}
            out.append({"id": seed, "runner": 0, "team": "script", "setup": setup, "led": shown})
        return out

    def result(self, rung: float, won: bool) -> None:
        if self.level - 0.25 < rung <= self.level:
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
    def __init__(self, c: Config, resume: bool = False, crew: Crew | None = None):
        self.crew = crew or Crew()
        rank, ranks = self.rank, self.ranks = self.crew.rank, self.crew.size
        self.c, self.dev = c, torch.device(c.device)
        torch.set_num_threads(max(1, (os.cpu_count() or 1) // ranks))
        self.path = Path(c.out)
        self.path.mkdir(parents=True, exist_ok=True)
        self.envs = c.envs // ranks
        self.workers = bridge.workers(self.envs, max(1, c.workers // ranks), hold=c.hold, bank=64, tutor=c.tutor)
        self.schema = s = self.workers[0].schema
        self.net = Runner(s, seed=c.seed).to(self.dev)
        if c.fast:
            self.net.speed_up()
        self.judge = Judge(s["whole"], seed=c.seed + 5).to(self.dev)
        self.whole = Whole(s)
        self.ahead = _linear(self.net.recite.in_features, 3, 0.1).to(self.dev)  # an exercise only: no part of the runner
        self.study = nn.ModuleList((self.net, self.ahead))
        self.opt = torch.optim.Adam(self.study.parameters(), lr=c.lr, eps=1e-5)
        self.opt_judge = torch.optim.Adam(self.judge.parameters(), lr=c.lr_judge, eps=1e-5)
        self.players = [Player(self.net, w.n, c.device) for w in self.workers]
        self.lessons = Lessons(c, len(self.workers), rank, ranks)
        self.waiting: list[list[dict[str, Any]]] = [[] for _ in self.workers]
        self.playing: list[list[Any]] = [[None] * w.n for w in self.workers]
        self.led = [np.zeros(w.n, bool) for w in self.workers]
        self.gen = torch.Generator().manual_seed(c.seed * 1000 + rank)
        self.update = self.played = 0
        self.spent = {"play": 0.0, "learn": 0.0}
        self.last: deque[dict[str, Any]] = deque(maxlen=300)
        self.ended: list[dict[str, Any]] = []
        names = s["signals"]
        self.pay = np.zeros(len(names), np.float32)
        for name, value in c.pay.items():
            if name in names:
                self.pay[names.index(name)] = value
        self.goals = [names.index("keys taken"), names.index("vault opened")]
        self.already = (1.0, 1.0, 1.0)  # how sure the weights it starts from were made
        if c.start:
            self.read(c.start)
        if resume and (self.path / "state.pt").exists():
            self.load()
        elif rank == 0:
            (self.path / "config.json").write_text(json.dumps(asdict(c), indent=1))
            (self.path / "progress.jsonl").write_text("")
        self.net.steady(c.steady, self.already)
        for i, w in enumerate(self.workers):
            self._add(i, self.lessons.deal(i, w.n + w.n // 2, self._lead()))
            w.start()
            self._follow(i)

    def close(self) -> None:
        for w in self.workers:
            w.close()

    def _step(self, net: nn.Module, opt: torch.optim.Optimizer, most: float) -> Tensor:
        """One step of the network that all processes take alike."""

        self.crew.mean_of([p.grad for p in net.parameters() if p.grad is not None])
        norm = nn.utils.clip_grad_norm_(net.parameters(), most)
        if not bool(torch.isfinite(norm)):  # one such step would wipe out the whole network; the last saved state is still good
            raise FloatingPointError(f"the step after {self.played:,} decisions is not a number, so it was not taken")
        opt.step()
        return norm

    # ------------------------------------------------------------ playing
    def _tutor(self) -> float:
        """How much of the tutor is left, from 1 down to 0."""

        return min(1.0, max(0.0, 1 - (self.played - self.c.watch) / self.c.tutor_for)) if self.c.tutor else 0.0

    def _watching(self) -> bool:
        return bool(self.c.tutor) and self.played < self.c.watch

    def _lead(self) -> float:
        """Share of the next nights that the tutor leads."""

        if self._watching() and self.c.whisper == "all":  # from every night down to none by half-way: from then on it only says what it would press
            return max(self.c.led, 1 - 2 * self.played / self.c.watch)
        if self._watching():  # near the end it tries half of them, so that the judge knows how its own nights go before they count
            return 1.0 if self.played < 0.8 * self.c.watch else 0.5
        return self.c.led * self._tutor()

    def _add(self, i: int, nights: list[dict[str, Any]]) -> None:
        self.waiting[i] += nights
        self.workers[i].add(nights)

    def _follow(self, i: int) -> list[tuple[dict[str, Any], dict[str, Any]]]:
        w, seats = self.workers[i], self.playing[i]
        ended = [(seats[e["env"]], e) for e in w.ends]
        for env in np.flatnonzero(w.status & bridge.BEGUN):
            seats[env] = self.waiting[i].pop(0)
            self.led[i][env] = seats[env]["led"]
        return ended

    def play(self) -> dict[str, Any]:
        c = self.c
        t0 = time.perf_counter()
        rolls = []
        for w, p in zip(self.workers, self.players):
            p.record(c.horizon)
            rolls.append({"pads": torch.zeros(w.n, c.horizon, 3, dtype=torch.int64), "lp": torch.zeros(w.n, c.horizon, p.mask), "whole": torch.zeros(w.n, c.horizon + 1, self.schema["whole"]), "pay": torch.zeros(w.n, c.horizon), "took": torch.ones(w.n, c.horizon + 1), "over": torch.zeros(w.n, c.horizon, dtype=torch.bool), "advice": torch.full((w.n, c.horizon, 3), 255, dtype=torch.int64), "heading": torch.zeros(w.n, c.horizon, 4), "own": torch.ones(w.n, c.horizon, dtype=torch.bool)})
        for t in range(c.horizon + 1):
            for i, (w, p, r) in enumerate(zip(self.workers, self.players, rolls)):
                if t:
                    w.receive()
                    pay = w.signals @ self.pay
                    for night, e in self._follow(i):
                        env = e["env"]
                        r["over"][env, t - 1] = True
                        pay[env] += c.pay[e["outcome"]]
                        if not night["led"]:
                            self.ended.append({"rung": night["setup"]["rung"], "won": e["outcome"] == "escaped", "end": e["outcome"], "seconds": e["seconds"], "goals": e["goals"] / max(1, e["goals_total"]), "searched": e["life"]["searched"], "walked": e["life"]["walked"]})
                    pay += c.pay["goal"] * w.signals[:, self.goals].sum(1)
                    pay += c.pay["a tenth of a second"] * ((w.status >> 4) + 1.0)
                    r["pay"][:, t - 1] = torch.from_numpy(pay.astype(np.float32))
                r["whole"][:, t] = torch.from_numpy(w.whole)
                took = torch.from_numpy((w.status >> 4).astype(np.int64)) + 1
                r["took"][:, t] = took
                if t == c.horizon:
                    continue
                said = np.where(self.led[i][:, None], w.advice, whispered(w.advice, w.pressing)) if c.whisper == "fights" else w.advice
                r["advice"][:, t] = torch.from_numpy(said.astype(np.int64))
                r["heading"][:, t] = torch.from_numpy(w.heading)
                noise = -torch.log(-torch.log(torch.rand(w.n, p.mask, generator=self.gen).clamp(1e-9, 1 - 1e-7)))
                led = torch.from_numpy(self.led[i] & (w.advice < 255).all(1))
                if bool(led.any()):  # the tutor's hand on the runner's: its buttons win, whatever the network leans to
                    noise[led] += 1e4 * torch.zeros_like(noise[led]).scatter_(1, r["advice"][led, t] + torch.tensor(self.net.cuts[:-1]), 1.0)
                r["own"][:, t] = ~torch.from_numpy(self.led[i])
                pads, lp = p.step(torch.from_numpy(w.obs).to(self.dev, copy=True), torch.from_numpy(w.mask).to(self.dev).bool(), torch.from_numpy((w.status & bridge.BEGUN) > 0).to(self.dev), noise.to(self.dev), took.to(self.dev))
                pads = pads.cpu()
                w.send_step(pads.numpy().astype(np.uint8), np.zeros(w.n, np.uint8))
                r["pads"][:, t], r["lp"][:, t] = pads, lp.cpu()
        for i, w in enumerate(self.workers):
            short = w.n // 2 - len(self.waiting[i])
            if short > 0:
                nights = self.lessons.deal(i, short, self._lead())
                self._add(i, nights)
                w.stock([n["setup"] for n in nights])
        self.played += self.envs * self.ranks * c.horizon
        self.spent["play"] += time.perf_counter() - t0
        out = {k: torch.cat([r[k] for r in rolls]).to(self.dev) for k in rolls[0]}
        out["stretch"] = Stretch.join([p.seats.tape.cut() for p in self.players])
        return out

    # ------------------------------------------------------------ learning
    def learn(self, r: dict[str, Any]) -> dict[str, float]:
        c, watching = self.c, self.played <= self.c.watch and bool(self.c.tutor)
        t0 = time.perf_counter()
        n, time_, size = len(r["pads"]), c.horizon, r["whole"].shape[-1]
        with torch.no_grad():
            value = self.judge.value(r["whole"].view(-1, size)).view(n, time_ + 1)
        gain, run = torch.zeros(n, time_, device=self.dev), torch.zeros(n, device=self.dev)
        fade = c.fade ** r["took"][:, 1:]  # a longer hold is further away from what comes after it
        for t in reversed(range(time_)):
            go = (~r["over"][:, t]).float()
            step = r["pay"][:, t] + fade[:, t] * go * value[:, t + 1] - value[:, t]
            run = step + fade[:, t] * c.trust * go * run
            gain[:, t] = run
        returns = gain + value[:, :-1]
        own = torch.ones_like(gain) if watching else r["own"].float()  # what the tutor pressed says nothing about how the runner's own choices went
        m = self.crew.mean(torch.stack([(x * own).mean() for x in (returns, returns**2, gain, gain**2, r["pay"] * time_)] + [own.mean()]))
        m = m[:-1] / m[-1].clamp(min=1e-6)
        spread = lambda a, b: (b - a * a).clamp(min=1e-12).sqrt()  # noqa: E731
        explained = 1 - spread(m[2], m[3]) ** 2 / spread(m[0], m[1]).clamp(min=1e-3) ** 2
        self.judge.follow(m[0], spread(m[0], m[1]))
        want = (returns - self.judge.mean) / self.judge.spread
        whole = r["whole"][:, :-1]
        for _ in range(2):
            for pick in torch.randperm(n * time_, generator=self.gen).to(self.dev).split(4096 // self.ranks):
                miss = (F.smooth_l1_loss(self.judge(whole.reshape(-1, size)[pick]), want.reshape(-1)[pick], beta=1.0, reduction="none") * own.reshape(-1)[pick]).mean()
                self.opt_judge.zero_grad()
                miss.backward()
                self._step(self.judge, self.opt_judge, 1.0)
        gain = ((gain - m[2]) / (spread(m[2], m[3]) + 1e-6)).clamp(-5, 5)
        seen, where = self.whole.recital(whole)
        share = whole[..., self.whole.share]
        cuts, sums, count = self.net.cuts, torch.zeros(9, device=self.dev), 0
        hint, advice = 1.0 if watching else c.tutor_worth * self._tutor(), r["advice"]
        told = ((advice < 255) & (torch.tensor(bool(c.whisper), device=self.dev) | ~r["own"])[..., None]).float()  # for the way, the pace and the hands
        advised = advice * told.long() + torch.tensor(cuts[:-1], device=self.dev)
        index = r["pads"] + torch.tensor(cuts[:-1], device=self.dev)
        for _ in range(c.passes):
            for pick in torch.randperm(n, generator=self.gen).to(self.dev).split(max(1, c.batch // self.ranks)):
                s = r["stretch"].pick(pick)
                lp, z = self.net.stretch(s, r["pads"][pick])
                old = r["lp"][pick]
                now, then = (torch.gather(x, -1, index[pick]).sum(-1) for x in (lp, old))
                mine, k = r["own"][pick], own[pick]
                some = k.sum().clamp(min=1)
                now = torch.where(mine, now, then)
                ratio = torch.exp(now - then)
                g = gain[pick]
                push = -(torch.minimum(g * ratio, g * ratio.clamp(1 - c.clip, 1 + c.clip)) * k).sum() / some
                p = lp.exp()
                variety = -(p * lp.clamp(min=-30)).sum(-1).mean()
                said = self.net.recite(z)
                ok = seen[pick]
                recite = F.binary_cross_entropy_with_logits(said[..., :3], ok.float()) + (F.smooth_l1_loss(said[..., 3:9].unflatten(-1, (3, 2)), where[pick], beta=0.2, reduction="none").sum(-1) * ok).sum() / ok.sum().clamp(min=1) + F.mse_loss(said[..., 9], share[pick])
                loss = c.recite * recite if watching else push - c.variety * variety + c.recite * recite
                follow = -(torch.gather(self.net.doubted(lp, c.steady), -1, advised[pick]).clamp(min=-12) * told[pick]).sum() / told[pick].amax(-1).sum().clamp(min=1)
                where_to, turning = whither(self.net.doubted(lp, c.steady), s.before, torch.where(mine, 255, advice[pick][..., 0]))
                on, there = r["heading"][pick].split((1, 3), -1)
                ahead = (F.smooth_l1_loss(self.ahead(z), there.clamp(-3, 3), beta=0.2, reduction="none").sum(-1, keepdim=True) * on).sum() / on.sum().clamp(min=1)
                if hint:
                    loss = loss + hint * (follow + c.turns * where_to.sum() / told[pick].amax(-1).sum().clamp(min=1))
                if self._tutor():
                    loss = loss + c.foresee * ahead
                self.opt.zero_grad()
                loss.backward()
                norm = self._step(self.study, self.opt, 0.5)
                with torch.no_grad():
                    off = (((said[..., 3:9].unflatten(-1, (3, 2)) - where[pick]) ** 2).sum(-1).sqrt() * ok).sum() / ok.sum().clamp(min=1) * 440
                    sums += torch.stack([((then - now) * k).sum() / some, (((ratio - 1).abs() > c.clip).float() * k).sum() / some, variety, recite, off, norm, follow, ahead, where_to.sum() / turning.sum().clamp(min=1)])
                count += 1
        for p in self.players:
            p.reread()
        self.spent["learn"] += time.perf_counter() - t0
        sums = self.crew.mean(sums) / max(1, count)
        return dict(zip(("away", "clipped", "variety", "recite", "recite_off", "norm", "off_the_tutor", "foresee", "off_at_turns"), sums.tolist())) | {"tutor_worth": hint, "judge_explains": float(explained), "pay": float(m[4])}

    # ------------------------------------------------------------ running
    def run(self) -> None:
        c, began, saved = self.c, time.perf_counter(), time.perf_counter()
        go = True
        while go:
            log = self.learn(self.play())
            self.update += 1
            minutes = (time.perf_counter() - began) / 60
            wants = {"ended": self.ended, "stop": minutes >= c.minutes or self.played >= c.decisions or (self.path / "STOP").exists(), "save": time.perf_counter() - saved > c.save_minutes * 60, "count": self.lessons.count}
            self.ended = []
            everybody = self.crew.all(wants)
            for night in (x for one in everybody for x in one["ended"]):
                self.last.append(night)
                self.lessons.result(night["rung"], night["won"])
            go = not everybody[0]["stop"]
            if not go and not self.rank:
                (self.path / "STOP").unlink(missing_ok=True)
            if self.rank:
                continue
            if self.update % 10 == 0:
                top = [x for x in self.last if x["rung"] > self.lessons.level - 0.25]
                mean = lambda key, rows: float(np.mean([x[key] for x in rows])) if rows else 0.0  # noqa: E731
                row = {"update": self.update, "played": self.played, "minutes": round(minutes, 2), "level": self.lessons.level, "won_top": mean("won", top), "won": mean("won", list(self.last)), "goals": mean("goals", top), "seconds": mean("seconds", top), "searched": mean("searched", top), "caught": float(np.mean([x["end"] == "caught" for x in top])) if top else 0.0, **log, "led": self._lead(), "play_s": round(self.spent["play"], 1), "learn_s": round(self.spent["learn"], 1)}
                with (self.path / "progress.jsonl").open("a") as file:
                    file.write(json.dumps(row) + "\n")
            if everybody[0]["save"] or not go:
                self.save(max(one["count"] for one in everybody))
                saved = time.perf_counter()

    def save(self, count: int) -> None:
        part = self.path / "state.part"
        torch.save({"net": self.net.state_dict(), "steady": list(self.c.steady), "shape": self.net.shape, "ahead": self.ahead.state_dict(), "judge": self.judge.state_dict(), "opt": self.opt.state_dict(), "opt_judge": self.opt_judge.state_dict(), "level": self.lessons.level, "count": count, "update": self.update, "played": self.played, "spent": self.spent}, part)
        part.replace(self.path / "state.pt")
        names = [f"{p['name']}/{row}/{c}" for p in self.schema["layout"] for row in range(p["rows"]) for c in p["columns"]]
        with (self.path / "runner.part").open("wb") as file:  # the runner alone, as every other script reads it
            np.savez(file, meta=json.dumps({"side": "runner", "columns": names, "played": self.played, "level": self.lessons.level, "tutor": self.c.tutor, "steady": self.c.steady}), **{f"w{i}": w for i, w in enumerate(self.net.get())})
        (self.path / "runner.part").replace(self.path / "runner.npz")

    def read(self, path: str | Path) -> dict[str, Any]:
        if str(path).endswith(".npz"):  # a runner alone, as the long run leaves it: its judge begins anew
            with np.load(path, allow_pickle=False) as file:
                self.already = tuple(json.loads(str(file["meta"])).get("steady", self.already))
                self.net.set([file[f"w{i}"] for i in range(sum(name[0] == "w" for name in file.files))])
            return {}
        saved = torch.load(path, map_location=self.dev, weights_only=True)
        close = {name: x for name, x in self.net.state_dict().items() if name.startswith("close.")}  # a runner from before it had the close look gets one that says nothing yet
        self.net.load_state_dict({**close, **saved["net"]})
        self.already = tuple(saved.get("steady", (1.0, 1.0, 1.0)))
        self.judge.load_state_dict(saved["judge"])
        if "ahead" in saved:
            self.ahead.load_state_dict(saved["ahead"])
        return saved

    def load(self) -> None:
        saved = self.read(self.path / "state.pt")
        self.opt.load_state_dict(saved["opt"])
        self.opt_judge.load_state_dict(saved["opt_judge"])
        self.lessons.level, self.lessons.count = saved["level"], saved["count"]
        self.update, self.played, self.spent = saved["update"], saved["played"], saved["spent"]


def _go(team: Crew, c: Config, resume: bool) -> None:
    school = School(c, resume, team)
    try:
        school.run()
    finally:
        school.close()


def run(c: Config, resume: bool = False) -> None:
    together(_go, (c, resume), c.ranks or (1 if c.device != "cpu" else max(1, min(c.workers, os.cpu_count() or 1))))
