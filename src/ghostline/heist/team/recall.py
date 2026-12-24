"""The runner that finds its own way: a network with a memory of its own.

It gets only what the runner senses at this moment (``heist/rl/team/sense.js``).
Everything it knows about the building it has to have seen, and to have kept:

``legs``   it adds up the steps it feels itself take, so it knows where it stands
           relative to where the night began. That can drift from no map, since
           there is none.
``mood``   a recurrent layer (GRU) for the last seconds.
``pages``  a notebook of its own past senses: one page for each patch of floor it
           has stood on, written when it walks on, in its own words and at its own
           step count. The network leafs through them by what they show and by how
           far back along its own steps they lie, twice for every decision.

A new night starts with an empty notebook. Nothing in here reads the game: the
only way in is the row of senses.

Playing goes one decision at a time (``Seats`` holds the memories), learning goes
over whole stretches of a night at once (``Runner.stretch``). Both give the same
numbers, which ``tests/test_heist_team.py`` checks.
"""

from __future__ import annotations

from typing import Any, Sequence

import numpy as np
import torch
from torch import Tensor, nn
from torch.nn import functional as F

PATCH = 64.0  # units: the size of the patch of floor one page stands for
PAGES = 160  # the notebook's size; the oldest page goes first
TIES = 12  # how many numbers say where a page lies seen from here


def _linear(a: int, b: int, gain: float = 2**0.5) -> nn.Linear:
    layer = nn.Linear(a, b)
    nn.init.orthogonal_(layer.weight, gain)
    nn.init.zeros_(layer.bias)
    return layer


class Senses:
    """Where to find things in the row of senses. All sizes come from the game."""

    def __init__(self, schema: dict[str, Any]):
        self.size, self.view, self.stride = schema["obs"], float(schema["view"]), float(schema["stride"])
        self.parts = {p["name"]: p for p in schema["layout"]}
        at = lambda field, column, row=0: self.parts[field]["at"] + row * self.parts[field]["cols"] + self.parts[field]["columns"].index(column)  # noqa: E731
        self.steps = [at("self", "steps taken x"), at("self", "steps taken y")]
        page: list[int] = []  # what is worth writing down: what stands still
        for field in ("things", "doors", "hides", "gadgets", "sight"):
            p = self.parts[field]
            page += range(p["at"], p["at"] + p["rows"] * p["cols"])
        page += [at("walls", "free distance to walk", r) for r in range(self.parts["walls"]["rows"])]
        night = self.parts["night"]["columns"]
        page += [at("night", c) for c in night if c.startswith("standing in a room") or c.startswith("keys in my pocket")]
        self.page = page
        rows, kinds = range(self.parts["things"]["rows"]), ("is key", "is vault", "is exit")
        self.telling = [at("things", k, r) for r in rows for k in kinds] + [at("doors", "has a keyhole", r) for r in range(self.parts["doors"]["rows"])]  # a page shows the moment that had most of these in view


class Runner(nn.Module):
    """Senses and memory -> move, pace, act."""

    def __init__(self, schema: dict[str, Any], wide: int = 256, mood: int = 192, page: int = 48, heads: int = 4, counts: int = 6, seed: int = 0):
        super().__init__()
        self.shape = {"wide": wide, "mood": mood, "page": page, "heads": heads, "counts": counts}
        self.senses, self.actions = Senses(schema), tuple(schema["actions"])
        self.cuts = np.cumsum((0, *self.actions)).tolist()
        self.heads, self.counts, self.key, self.mood_size, self.page_size = heads, counts, 16, mood, page
        with torch.random.fork_rng(devices=[]):
            torch.manual_seed(seed)
            self.look = nn.Sequential(_linear(self.senses.size, wide), nn.LayerNorm(wide), nn.SiLU(), _linear(wide, mood), nn.LayerNorm(mood), nn.SiLU())
            self.gru = nn.GRU(mood + sum(self.actions), mood, batch_first=True)
            for name, p in self.gru.named_parameters():
                nn.init.orthogonal_(p) if p.dim() > 1 else nn.init.zeros_(p)
            self.write = nn.Sequential(_linear(len(self.senses.page), 96), nn.SiLU(), _linear(96, page), nn.LayerNorm(page))
            found = heads * (page // 2 + TIES) + counts * (1 + TIES)
            self.asks = nn.ModuleList([_linear(2 * mood + hop * found, (heads + counts) * (self.key + TIES + 1), 0.5) for hop in range(2)])
            self.keys = nn.ModuleList([_linear(page, (heads + counts) * self.key, 1.0) for _ in range(2)])
            self.says = nn.ModuleList([_linear(page, heads * (page // 2), 1.0) for _ in range(2)])
            self.mix = nn.Sequential(_linear(2 * mood + 2 * found, wide), nn.LayerNorm(wide), nn.SiLU())
            self.act = _linear(wide, sum(self.actions), 0.01)
            self.recite = _linear(wide, RECITE, 0.1)  # training only: say where the things it has seen are

    # ------------------------------------------------------------ the notebook
    @staticmethod
    def ties(away: Tensor, age: Tensor, visits: Tensor) -> Tensor:
        """Where a page lies: ``away`` (..., 2) in units from here, how long ago, how often stood on."""

        x, y = away[..., 0], away[..., 1]
        d = torch.sqrt(x * x + y * y + 1.0)
        near = torch.exp(-d / 90.0)
        return torch.stack((x / 440, y / 440, x / d, y / d, near, torch.exp(-d / 250.0), d / 1000, near * x / 64, near * y / 64, torch.exp(-age / 60.0), torch.exp(-age / 600.0), visits / 4), -1)

    def leaf(self, hop: int, ask: Tensor, shown: tuple[Tensor, Tensor], ties: Tensor, there: Tensor) -> Tensor:
        """Look something up. ask (E,T,*), keys (E,K,H,k), says (E,K,h,v), ties (E,T,K,TIES), there (E,T,K)."""

        (e, t, k, _), h, n = ties.shape, self.heads, self.heads + self.counts
        q = ask.view(e, t, n, self.key + TIES + 1)
        keys, says = shown
        fit = torch.einsum("etnk,epnk->etnp", q[..., : self.key], keys) / self.key**0.5
        fit = fit + torch.einsum("etnf,etpf->etnp", q[..., self.key : self.key + TIES], ties) + q[..., -1:]
        gone = ~there[:, :, None]
        # one empty page is always there, so an empty notebook is no special case
        a = torch.softmax(torch.cat((fit[:, :, :h].masked_fill(gone, -1e9), torch.zeros_like(fit[:, :, :h, :1])), -1), -1)[..., :-1]
        c = torch.sigmoid(fit[:, :, h:]).masked_fill(gone, 0.0) / 8.0
        words = torch.einsum("ethp,ephv->ethv", a, says)
        return torch.cat((words.flatten(2), torch.einsum("ethp,etpf->ethf", a, ties).flatten(2), c.sum(-1), torch.einsum("etcp,etpf->etcf", c, ties).flatten(2)), -1)

    def shelve(self, words: Tensor) -> list[tuple[Tensor, Tensor]]:
        return [(k(words).unflatten(-1, (self.heads + self.counts, self.key)), s(words).unflatten(-1, (self.heads, -1))) for k, s in zip(self.keys, self.says)]

    def think(self, x: Tensor, h: Tensor, shelf: list[tuple[Tensor, Tensor]], ties: Tensor, there: Tensor) -> Tensor:
        now, found = torch.cat((x, h), -1), []
        for hop in range(2):
            found.append(self.leaf(hop, self.asks[hop](torch.cat((now, *found), -1)), shelf[hop], ties, there))
        return self.mix(torch.cat((now, *found), -1))

    def choose(self, z: Tensor, can: Tensor) -> Tensor:
        logits = self.act(z)
        logits = logits.masked_fill(~can, -1e9)
        return torch.cat([torch.log_softmax(part, -1) for part in logits.split(self.actions, -1)], -1)

    # ------------------------------------------------------------ learning
    def moods(self, x: Tensor, h: Tensor, fresh: Tensor) -> Tensor:
        """The recurrent layer over (nights, time), forgetting where a new night begins (``fresh``)."""

        out, at, t = [], 0, x.shape[1]
        cuts = [i for i in torch.nonzero(fresh.any(0))[:, 0].tolist()] + [t]
        h = h[None]
        for end in cuts:
            if end > at:
                y, h = self.gru(x[:, at:end], h)
                out.append(y)
            if end < t:
                h = h * (~fresh[:, end]).to(h.dtype)[None, :, None]
            at = end
        return torch.cat(out, 1)

    def stretch(self, s: "Stretch") -> tuple[Tensor, Tensor]:
        """Log-probabilities of every button at every moment of a stretch, and what was thought on the way."""

        x = self.look(s.obs)
        h = self.moods(torch.cat((x, s.before), -1), s.mood, s.fresh)
        away = s.page_at[:, None] - s.at[:, :, None]
        clock = s.clock[:, :, None]
        there = (s.page_from[:, None] <= clock) & (clock < s.page_to[:, None])
        ties = self.ties(away, (clock - s.page_time[:, None]).to(away.dtype).clamp(min=0), s.page_visits[:, None].expand_as(there))
        z = self.think(x, h, self.shelve(self.write(s.page_raw.to(x.dtype))), ties, there)
        return self.choose(z, s.can), z


RECITE = 10  # for the nearest key, the vault and the nearest way out: seen already, and where from here; and how much of the building it has looked through


class Stretch:
    """A piece of many nights, (nights, time, ...), with the notebooks as they were at each moment."""

    FIELDS = ("obs", "can", "before", "mood", "fresh", "at", "clock", "page_raw", "page_at", "page_time", "page_visits", "page_from", "page_to")

    def __init__(self, **parts: Tensor):
        for name in self.FIELDS:
            setattr(self, name, parts[name])

    def pick(self, nights: Tensor) -> "Stretch":
        parts = {name: getattr(self, name)[nights] for name in self.FIELDS}
        used = (parts["page_from"] < NEVER).any(0)
        top = int(torch.nonzero(used)[-1]) + 1 if bool(used.any()) else 1
        for name in ("page_raw", "page_at", "page_time", "page_visits", "page_from", "page_to"):
            parts[name] = parts[name][:, :top]
        return Stretch(**parts)

    @staticmethod
    def join(parts: Sequence["Stretch"]) -> "Stretch":
        return Stretch(**{name: torch.cat([getattr(p, name) for p in parts]) for name in Stretch.FIELDS})


NEVER = 2**30


class Seats:
    """The memories of the runners at one worker's nights. ``record`` keeps what learning needs to go over them again."""

    def __init__(self, senses: Senses, nights: int, mood: int, page: int, device: str = "cpu"):
        self.senses, self.n, self.device = senses, nights, device
        z = lambda *shape, kind=torch.float32: torch.zeros(shape, dtype=kind, device=device)  # noqa: E731
        k = PAGES + 1  # the last one is the page being written
        self.mood = z(nights, mood)
        self.at, self.clock = z(nights, 2), z(nights, kind=torch.int64)
        self.raw, self.words = z(nights, k, len(senses.page), kind=torch.float16), z(nights, k, page)
        self.page_at, self.time, self.visits = z(nights, k, 2), z(nights, k, kind=torch.int64), z(nights, k)
        self.patch = z(nights, k, 2, kind=torch.int64)
        self.there = z(nights, k, kind=torch.bool)
        self.score = z(nights) - 1
        self.here = z(nights, 2, kind=torch.int64)
        self.before = z(nights, 0)
        self.tape: Tape | None = None

    def clear(self, who: Tensor) -> None:
        """A new night: everything is forgotten."""

        self.mood[who] = 0
        self.at[who] = 0
        self.clock[who] = 0
        self.there[who] = False
        self.score[who] = -1
        self.before[who] = 0

    def sense(self, obs: Tensor) -> None:
        """Take in this moment's senses: count the steps, and write up the patch of floor just left."""

        s = self.senses
        self.at = self.at + obs[:, s.steps] * s.stride
        patch = torch.floor(self.at / PATCH).to(torch.int64)
        first = self.score < 0
        self.here = torch.where(first[:, None], patch, self.here)
        left = ((patch != self.here).any(1) & ~first).nonzero()[:, 0]
        if len(left):
            self._file(left)
            self.here[left] = patch[left]
            self.score[left] = -1
        telling = obs[:, s.telling].sum(1)
        note = telling >= self.score
        who = note.nonzero()[:, 0]
        self.raw[who, PAGES] = obs[who][:, s.page].to(torch.float16)
        self.page_at[who, PAGES], self.time[who, PAGES] = self.at[who], self.clock[who]
        self.score = torch.where(note, telling, self.score)

    def _file(self, who: Tensor) -> None:
        same = self.there[who, :PAGES] & (self.patch[who, :PAGES] == self.here[who, None]).all(-1)
        known = same.any(1)
        # over the old page of this patch, else into an empty place, else over the oldest
        order = torch.where(self.there[who, :PAGES], self.time[who, :PAGES], -1)
        slot = torch.where(known, same.to(torch.int64).argmax(1), order.argmin(1))
        visits = torch.where(known, self.visits[who, slot], 0.0) + 1
        if self.tape is not None:
            self.tape.filed(self, who, slot, visits)
        self.raw[who, slot], self.page_at[who, slot], self.time[who, slot] = self.raw[who, PAGES], self.page_at[who, PAGES], self.time[who, PAGES]
        self.visits[who, slot], self.patch[who, slot], self.there[who, slot] = visits, self.here[who], True
        self.fresh_words = (who, slot)

    def keep(self) -> dict[str, np.ndarray]:
        names = ("mood", "at", "clock", "raw", "page_at", "time", "visits", "patch", "there", "score", "here", "before")
        return {name: getattr(self, name).cpu().numpy() for name in names}

    def load(self, saved: dict[str, np.ndarray]) -> None:
        for name, value in saved.items():
            setattr(self, name, torch.as_tensor(value).to(self.device))


class Tape:
    """Everything a stretch of nights needs so that learning sees each moment with the notebook it had."""

    def __init__(self, seats: Seats, time: int, mask: int):
        n, d, s = seats.n, seats.device, seats.senses
        self.t, self.time = 0, time
        self.obs, self.can = torch.zeros(n, time, s.size, device=d), torch.zeros(n, time, mask, dtype=torch.bool, device=d)
        self.before, self.fresh = torch.zeros(n, time, mask, device=d), torch.zeros(n, time, dtype=torch.bool, device=d)
        self.at, self.mood = torch.zeros(n, time, 2, device=d), seats.mood.clone()
        k = PAGES + time
        self.raw = torch.zeros(n, k, len(s.page), dtype=torch.float16, device=d)
        self.page_at, self.page_time, self.visits = torch.zeros(n, k, 2, device=d), torch.zeros(n, k, dtype=torch.int64, device=d), torch.zeros(n, k, device=d)
        self.start, self.stop = torch.full((n, k), NEVER, device=d), torch.full((n, k), NEVER, device=d)
        # pages from before this stretch, packed to the front; times are counted from the start of the stretch
        self.used = seats.there[:, :PAGES].sum(1)
        order = torch.argsort(seats.there[:, :PAGES].to(torch.int8), dim=1, descending=True, stable=True)
        take = lambda x: torch.gather(x[:, :PAGES], 1, order.view(n, PAGES, *([1] * (x.dim() - 2))).expand(n, PAGES, *x.shape[2:]))  # noqa: E731
        there = take(seats.there)
        self.raw[:, :PAGES], self.page_at[:, :PAGES], self.visits[:, :PAGES] = take(seats.raw), take(seats.page_at), take(seats.visits)
        self.page_time[:, :PAGES] = take(seats.time) - seats.clock[:, None]
        self.start[:, :PAGES] = torch.where(there, -1, NEVER)
        self.where = torch.zeros(n, PAGES, dtype=torch.int64, device=d)  # which place on the tape holds the page in this place of the notebook
        self.where.scatter_(1, order, torch.arange(PAGES, device=d).expand(n, PAGES))
        self.zero = -seats.clock.clone()  # what to add to a night's own clock to get the stretch's

    def filed(self, seats: Seats, who: Tensor, slot: Tensor, visits: Tensor) -> None:
        old = seats.there[who, slot]
        self.stop[who[old], self.where[who, slot][old]] = self.t
        to = self.used[who]
        self.raw[who, to], self.page_at[who, to], self.visits[who, to] = seats.raw[who, PAGES], seats.page_at[who, PAGES], visits
        self.page_time[who, to] = seats.time[who, PAGES] + self.zero[who]
        self.start[who, to] = self.t
        self.where[who, slot] = to
        self.used[who] += 1

    def cleared(self, who: Tensor) -> None:
        """A night ended: its pages are gone from this moment on."""

        self.stop[who] = torch.where((self.start[who] < NEVER) & (self.stop[who] == NEVER), self.t, self.stop[who])
        self.fresh[who, self.t] = True
        self.zero[who] = self.t

    def moment(self, seats: Seats, obs: Tensor, can: Tensor) -> None:
        self.obs[:, self.t], self.can[:, self.t], self.before[:, self.t], self.at[:, self.t] = obs, can, seats.before, seats.at
        self.t += 1

    def cut(self) -> Stretch:
        n = len(self.obs)
        clock = torch.arange(self.time, device=self.obs.device).expand(n, self.time)
        return Stretch(obs=self.obs, can=self.can, before=self.before, mood=self.mood, fresh=self.fresh, at=self.at, clock=clock, page_raw=self.raw, page_at=self.page_at, page_time=self.page_time, page_visits=self.visits, page_from=self.start, page_to=self.stop)


class Player:
    """A network in its seats: takes senses, gives buttons."""

    def __init__(self, net: Runner, nights: int, device: str = "cpu"):
        self.net, self.device, self.mask = net, device, sum(net.actions)
        self.seats = Seats(net.senses, nights, net.mood_size, net.page_size, device)
        self.seats.before = torch.zeros(nights, self.mask, device=device)

    def record(self, time: int) -> None:
        self.seats.tape = Tape(self.seats, time, self.mask)

    def reread(self) -> None:
        """After the network has changed: its old pages in its new words."""

        s = self.seats
        with torch.no_grad():
            top = int(s.there[:, :PAGES].sum(1).max())
            if top:
                who, slot = s.there[:, :PAGES].nonzero(as_tuple=True)
                s.words[who, slot] = self.net.write(s.raw[who, slot].float())

    @torch.no_grad()
    def step(self, obs: Tensor, can: Tensor, new: Tensor, noise: Tensor | None) -> tuple[Tensor, Tensor]:
        """``new``: whose night has just begun. Returns the buttons (nights, 3) and all log-probabilities."""

        s, net = self.seats, self.net
        who = new.nonzero()[:, 0]
        if len(who):
            if s.tape is not None:
                s.tape.cleared(who)
            s.clear(who)
        s.fresh_words = None
        s.sense(obs)
        if s.fresh_words is not None:
            who, slot = s.fresh_words
            s.words[who, slot] = net.write(s.raw[who, slot].float())
        if s.tape is not None:
            s.tape.moment(s, obs, can)
        x = net.look(obs)[:, None]
        h, last = net.gru(torch.cat((x[:, 0], s.before), -1)[:, None], s.mood[None])
        s.mood = last[0]
        # a notebook is filled from the front, so nobody has to look past the last page in use
        top = max(1, int(s.there[:, :PAGES].any(0).nonzero()[-1]) + 1 if bool(s.there[:, :PAGES].any()) else 1)
        there = s.there[:, None, :top]
        ties = net.ties(s.page_at[:, None, :top] - s.at[:, None, None], (s.clock[:, None, None] - s.time[:, None, :top]).float(), s.visits[:, None, :top])
        lp = net.choose(net.think(x, h, net.shelve(s.words[:, :top]), ties, there), can[:, None])[:, 0]
        score = lp if noise is None else lp + noise
        pads = torch.stack([part.argmax(-1) for part in score.split(net.actions, -1)], -1)
        s.before = torch.cat([F.one_hot(pads[:, i], a) for i, a in enumerate(net.actions)], -1).float()
        s.clock += 1
        return pads, lp
