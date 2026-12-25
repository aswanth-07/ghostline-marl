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

Who is around it is looked at person by person from close up (``Close``): in a
fight a hand's breadth and a tenth of a second decide.

A new night starts with an empty notebook. Nothing in here reads the game: the
only way in is the row of senses.

Playing goes one decision at a time (``Seats`` holds the memories), learning goes
over whole stretches of a night at once (``Runner.stretch``). Both give the same
numbers, which ``tests/test_heist_recall.py`` checks.
"""

from __future__ import annotations

from functools import partial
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
        for field in ("things", "doors", "hides", "gadgets", "arms", "sight"):
            p = self.parts[field]
            page += range(p["at"], p["at"] + p["rows"] * p["cols"])
        page += [at("walls", "free distance to walk", r) for r in range(self.parts["walls"]["rows"])]
        night = self.parts["night"]["columns"]
        page += [at("night", c) for c in night if c.startswith("standing in a room") or c.startswith("keys in my pocket")]
        self.page = page
        rows, kinds = range(self.parts["things"]["rows"]), ("is key", "is vault", "is exit")
        self.telling = [at("things", k, r) for r in rows for k in kinds] + [at("doors", "has a keyhole", r) for r in range(self.parts["doors"]["rows"])]  # a page shows the moment that had most of these in view


class Eight(nn.Module):
    """What speaks for each of the eight ways to walk, all judged by the same yardstick.

    The world looks alike whichever way it is turned, so a doorway to the left
    and one ahead need to be learned only once. For every way this turns what is
    in sight, what the notebook brought up and how much of the notebook lies that
    way, near and far, lately and long ago, so that this way is always "ahead".
    """

    PAIRS = (("dx", "dy"), ("velocity x", "velocity y"), ("looking cos", "looking sin"), ("direction cos", "direction sin"), ("flying cos", "flying sin"))
    BANDS = ((0.0, 90.0), (90.0, 200.0), (200.0, 400.0), (400.0, 1e9))

    def __init__(self, senses: Senses, finds: int, z: int, wide: int = 64, each: int = 12, around: int = 4):
        super().__init__()
        self.wide, self.each = wide, each
        way = torch.arange(8) * np.pi / 4
        cos, sin = torch.cos(way), torch.sin(way)
        self.register_buffer("turn", torch.stack((torch.stack((cos, sin), -1), torch.stack((-sin, cos), -1)), 1).float(), persistent=False)  # (8, along or across, x or y)
        walls, sight = senses.parts["walls"], senses.parts["sight"]
        step = walls["rows"] // 8
        ray = (torch.arange(8)[:, None] * step + torch.arange(-around, around + 1)[None]) % walls["rows"]
        self.register_buffer("rays", torch.cat((walls["at"] + (ray[..., None] * walls["cols"] + torch.arange(walls["cols"])).flatten(1), sight["at"] + ray), 1), persistent=False)
        self.register_buffer("feel", torch.stack([senses.parts[f]["at"] + 1 + torch.arange(8) for f in ("danger", "blows")], 1), persistent=False)
        own = senses.parts["self"]
        at = lambda c: own["at"] + own["columns"].index(c)  # noqa: E731
        self.register_buffer("own", torch.tensor([[at("velocity x"), at("velocity y")], [at("steps taken x"), at("steps taken y")], [at("facing cos"), at("facing sin")]]), persistent=False)
        self.register_buffer("last", 1 + (torch.arange(8)[:, None] + torch.arange(8)[None]) % 8, persistent=False)
        self.fields, self.turned, self.plain = [], nn.ModuleList(), nn.ModuleList()
        for name in ("things", "people", "cameras", "sounds", "doors", "hides", "gadgets", "darts", "arms", "clouds", "puddles"):
            p = senses.parts[name]
            pairs = [[p["columns"].index(a), p["columns"].index(b)] for a, b in self.PAIRS if a in p["columns"]]
            self.fields.append((p["at"], p["rows"], p["cols"], pairs))
            self.turned.append(nn.Linear(2 * len(pairs), each, bias=False))
            self.plain.append(_linear(p["cols"], each))
        size = self.rays.shape[1] + 2 + 6 + 8 + each * len(self.fields) + finds * 6 + 2 * len(self.BANDS) * 3
        self.first = _linear(size, wide)
        self.also = _linear(z, wide)
        self.second = _linear(wide, wide)
        self.level = nn.LayerNorm(wide)

    def forward(self, obs: Tensor, before: Tensor, z: Tensor, where: Tensor, ties: Tensor, there: Tensor, near: Tensor) -> Tensor:
        """obs (E,T,S), before (E,T,buttons), z (E,T,Z), where (E,T,N,TIES), ties (E,T,K,TIES), there (E,T,K), near (E,T,8,wide) -> (E,T,8,wide)."""

        turn = self.turn
        parts = [obs[..., self.rays], obs[..., self.feel], torch.einsum("etpc,wac->etwpa", obs[..., self.own], turn).flatten(3), before[..., self.last]]
        for (at, rows, cols, pairs), turned, plain in zip(self.fields, self.turned, self.plain):
            x = obs[..., at : at + rows * cols].unflatten(-1, (rows, cols))
            ahead = torch.einsum("etrpc,wac->etwrpa", x[..., pairs], turn).flatten(4)
            parts.append((F.silu(turned(ahead) + plain(x)[:, :, None]) * x[:, :, None, :, :1]).sum(3))
        found = torch.stack((where[..., 0:2], where[..., 2:4], where[..., 7:9]), 3)
        parts.append(torch.einsum("etnpc,wac->etwnpa", found, turn).flatten(3))
        # how much of the notebook lies that way
        cos = torch.einsum("etkc,wc->etwk", ties[..., 2:4], turn[:, 0])
        cone = torch.stack((torch.exp(4 * (cos - 1)), torch.exp(20 * (cos - 1))), 2)  # (E,T,2,8,K)
        d = ties[..., 6] * 1000
        band = torch.stack([((d >= a) & (d < b)) & there for a, b in self.BANDS], -1).to(cos.dtype)
        kind = torch.stack((torch.ones_like(d), ties[..., 9], ties[..., 11]), -1)
        weight = (band[..., None] * kind[..., None, :]).flatten(3)  # (E,T,K,bands * 3)
        parts.append(torch.einsum("etcwk,etkf->etwcf", cone, weight).flatten(3) / 4)
        x = F.silu(self.first(torch.cat(parts, -1)) + self.also(z)[:, :, None] + near)
        return F.silu(self.level(self.second(x)))


class Close(nn.Module):
    """A close look at everybody in sight, one by one, for each of the eight ways to walk.

    ``Eight`` hears of people as it does of doors and lockers, in one glance and
    all of them added up. That will do to walk round somebody. In a fight it
    was a blur: whether to step in, step back, meet a blow or roll through it
    hangs on several things about one person at once, all within an arm's
    length. So here every person gets two layers of their own, together with
    what the runner feels in its own body, and what lies near is magnified. The
    numbers are the very same senses.
    """

    NEAR = 8.0  # how much closer it looks

    def __init__(self, senses: Senses, wide: int, first: int = 32):
        super().__init__()
        p, second = senses.parts["people"], first * 3 // 4
        self.at, self.rows, self.cols = p["at"], p["rows"], p["cols"]
        self.pairs = [[p["columns"].index(a), p["columns"].index(b)] for a, b in Eight.PAIRS if a in p["columns"]]
        self.soon, self.me = p["columns"].index("seconds until the blow"), senses.parts["hands"]["at"] + senses.parts["hands"]["cols"]  # its body and its hands come first in the row of senses
        self.who = _linear(self.cols + self.me + 4, first)
        self.turned = nn.Linear(2 * len(self.pairs) + 2, first, bias=False)
        self.next = _linear(first, second)
        self.out = _linear(2 * second, wide)
        nn.init.zeros_(self.out.weight)  # it starts out saying nothing, so a runner that learned without it plays as before

    def forward(self, obs: Tensor, turn: Tensor) -> Tensor:
        """obs (E,T,S), turn (8, along or across, x or y) -> (E,T,8,wide)"""

        x = obs[..., self.at : self.at + self.rows * self.cols].unflatten(-1, (self.rows, self.cols))
        place, soon, here = x[..., self.pairs[0]], x[..., self.soon : self.soon + 1], x[:, :, None, :, :1]
        far = torch.sqrt((place * place).sum(-1, keepdim=True))
        near = place * self.NEAR / (far * self.NEAR / 4).clamp(min=1)
        plain = self.who(torch.cat((x, obs[..., : self.me][:, :, None].expand(-1, -1, self.rows, -1), far, (far * self.NEAR).clamp(max=4), (soon * 4).clamp(max=4), (soon * 10).clamp(max=4)), -1))
        ahead = torch.einsum("etrpc,wac->etwrpa", torch.cat((x[..., self.pairs], near[..., None, :]), -2), turn).flatten(4)
        each = F.silu(self.next(F.silu(plain[:, :, None] + self.turned(ahead)))) * here
        return self.out(torch.cat((each.sum(3) / 2, (each - 1000 * (1 - here)).amax(3).clamp(min=-1)), -1))


class Runner(nn.Module):
    """Senses and memory -> move, pace, act."""

    def __init__(self, schema: dict[str, Any], wide: int = 256, mood: int = 192, page: int = 48, heads: int = 4, counts: int = 6, close: int = 32, seed: int = 0):
        super().__init__()
        self.shape = {"wide": wide, "mood": mood, "page": page, "heads": heads, "counts": counts, "close": close}
        self.senses, self.actions = Senses(schema), tuple(schema["actions"])
        self.cuts = np.cumsum((0, *self.actions)).tolist()
        self.heads, self.counts, self.key, self.mood_size, self.page_size = heads, counts, 16, mood, page
        self.fast_glance = self.fast_ponder = None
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
            with torch.no_grad():  # throwing things about and lashing out start out rare: a pocket emptied by accident teaches nothing
                self.act.bias[self.cuts[2] + 2 :] = -2.0
            # A hand on a stick mostly stays where it is. Starting out that way makes the first aimless
            # walks long ones, and a held button held; how much of it to keep is learned like the rest.
            self.eight = Eight(self.senses, 2 * (heads + counts), wide)
            self.step = _linear(self.eight.wide, 1, 0.01)
            self.then = _linear(self.eight.wide, sum(self.actions[1:]), 0.01)
            self.keep = nn.Parameter(torch.tensor([3.0, 1.5, 1.5]))
            self.recite = _linear(wide, RECITE, 0.1)  # training only: say where the things it has seen are
            self.close = Close(self.senses, self.eight.wide, close)  # last, so that weights from before it had this still fit (``set``)

    # ------------------------------------------------------------ the notebook
    @staticmethod
    def ties(away: Tensor, age: Tensor, visits: Tensor) -> Tensor:
        """Where a page lies: ``away`` (..., 2) in units from here, how long ago, how often stood on."""

        # a page torn out after a long night looks as if it came from the future, and e to the power of that is no number
        x, y, age = away[..., 0], away[..., 1], age.clamp(min=0)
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
        where = torch.einsum("etnp,etpf->etnf", torch.cat((a, c), 2), ties)
        return torch.cat((words.flatten(2), where.flatten(2), c.sum(-1)), -1), where

    def shelve(self, words: Tensor) -> list[tuple[Tensor, Tensor]]:
        return [(k(words).unflatten(-1, (self.heads + self.counts, self.key)), s(words).unflatten(-1, (self.heads, -1))) for k, s in zip(self.keys, self.says)]

    def think(self, x: Tensor, h: Tensor, shelf: list[tuple[Tensor, Tensor]], ties: Tensor, there: Tensor) -> tuple[Tensor, Tensor]:
        now, found, where = torch.cat((x, h), -1), [], []
        for hop in range(2):
            leaf, at = self.leaf(hop, self.asks[hop](torch.cat((now, *found), -1)), shelf[hop], ties, there)
            found.append(leaf)
            where.append(at)
        return self.mix(torch.cat((now, *found), -1)), torch.cat(where, 2)

    def choose(self, z: Tensor, ways: Tensor, can: Tensor, before: Tensor, pads: Tensor | None = None, noise: Tensor | None = None) -> tuple[Tensor, Tensor]:
        """Where to first, then how fast and what the hands do on the way there. ``pads``: the buttons that were pressed, to go over them again."""

        moves = self.actions[0]
        logits = self.act(z) + torch.cat([part * k for part, k in zip(before.split(self.actions, -1), self.keep)], -1)
        logits = logits.masked_fill(~can, -1e9)
        go = logits[..., :moves] + F.pad(self.step(ways)[..., 0].masked_fill(~can[..., 1:moves], 0.0), (1, 0))
        parts = [torch.log_softmax(go, -1)]
        move = pads[..., 0] if pads is not None else (parts[0] if noise is None else parts[0] + noise[..., :moves]).argmax(-1)
        along = torch.gather(F.pad(ways, (0, 0, 1, 0)), -2, move[..., None, None].expand(*move.shape, 1, ways.shape[-1]))[..., 0, :]
        rest = (logits[..., moves:] + self.then(along)).masked_fill(~can[..., moves:], -1e9)
        parts += [torch.log_softmax(part, -1) for part in rest.split(self.actions[1:], -1)]
        if pads is None:
            chosen, at = [move], moves
            for part in parts[1:]:
                chosen.append((part if noise is None else part + noise[..., at : at + part.shape[-1]]).argmax(-1))
                at += part.shape[-1]
            pads = torch.stack(chosen, -1)
        return torch.cat(parts, -1), pads

    def steady(self, heats: Sequence[float], already: Sequence[float] = (1.0, 1.0, 1.0)) -> None:
        """A surer hand, for the way, the pace and the hands each: the same likes and dislikes, but at a heat of a half the odds
        of everything are squared, so what it would seldom do it does far more seldom. A runner that learned by watching
        carries every doubt it had into its fingers, ten times a second. ``already``: the heats it was given before."""

        heats = [h / a for h, a in zip(heats, already, strict=True)]
        by = torch.repeat_interleave(torch.tensor([1.0 / h for h in heats]), torch.tensor(self.actions)).to(self.keep)
        with torch.no_grad():
            self.keep /= torch.tensor(list(heats)).to(self.keep)
            for layer, k in ((self.act, by), (self.then, by[self.actions[0] :]), (self.step, by[:1])):
                layer.weight *= k[:, None]
                layer.bias *= k

    def doubted(self, lp: Tensor, heats: Sequence[float]) -> Tensor:
        """The odds as they would be without ``steady``. What a tutor presses is learned as these: one tutor's choice looks like
        chance to somebody who sees less, and a runner that has to give those odds with its fingers fidgets."""

        return torch.cat([torch.log_softmax(part * h, -1) for part, h in zip(lp.split(self.actions, -1), heats)], -1)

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

    def stretch(self, s: "Stretch", pads: Tensor) -> tuple[Tensor, Tensor]:
        """Log-probabilities of every button at every moment of a stretch, and what was thought on the way."""

        return self._along(s, pads)[0]

    def along(self, s: "Stretch", pads: Tensor) -> tuple[Tensor, Tensor]:
        """The log-probabilities, and the mood at the end of the stretch, for whoever goes on from there."""

        (lp, _), h = self._along(s, pads)
        return lp, h[:, -1].clone()

    def _along(self, s: "Stretch", pads: Tensor) -> tuple[tuple[Tensor, Tensor], Tensor]:
        x = self.look(s.obs)
        h = self.moods(torch.cat((x, s.before), -1), s.mood, s.fresh)
        return (self.fast_ponder or self.ponder)(x, h, s.obs, s.before, s.can, pads, s.at, s.clock, s.page_raw.to(x.dtype), s.page_at, s.page_time, s.page_visits, s.page_from, s.page_to), h

    def ponder(self, x: Tensor, h: Tensor, obs: Tensor, before: Tensor, can: Tensor, pads: Tensor, at: Tensor, clock: Tensor, raw: Tensor, page_at: Tensor, page_time: Tensor, visits: Tensor, begin: Tensor, end: Tensor) -> tuple[Tensor, Tensor]:
        away = page_at[:, None] - at[:, :, None]
        moment = torch.arange(x.shape[1], device=x.device)[None, :, None]
        there = (begin[:, None] <= moment) & (moment < end[:, None])
        ties = self.ties(away, (clock[:, :, None] - page_time[:, None]).to(away.dtype), visits[:, None].expand_as(there))
        z, where = self.think(x, h, self.shelve(self.write(raw)), ties, there)
        return self.choose(z, self.eight(obs, before, z, where, ties, there, self.close(obs, self.eight.turn)), can, before, pads)[0], z

    # ------------------------------------------------------------ playing
    def glance(self, obs: Tensor, before: Tensor, mood: Tensor, away: Tensor, age: Tensor, visits: Tensor, there: Tensor, keys0: Tensor, says0: Tensor, keys1: Tensor, says1: Tensor, can: Tensor, noise: Tensor) -> tuple[Tensor, Tensor, Tensor]:
        """One moment of many nights, with the notebook already in the network's words."""

        x = self.look(obs)[:, None]
        h, last = self.gru(torch.cat((x, before[:, None]), -1), mood[None])
        ties, there = self.ties(away, age, visits)[:, None], there[:, None]
        z, where = self.think(x, h, [(keys0, says0), (keys1, says1)], ties, there)
        obs = obs[:, None]
        lp, pads = self.choose(z, self.eight(obs, before[:, None], z, where, ties, there, self.close(obs, self.eight.turn)), can[:, None], before[:, None], None, noise[:, None])
        return lp[:, 0], pads[:, 0], last[0]

    # ------------------------------------------------------------ keeping
    @property
    def params(self) -> list[Tensor]:
        return list(self.parameters())

    def get(self) -> list[np.ndarray]:
        return [p.detach().cpu().numpy().copy() for p in self.parameters()]

    def set(self, values: Sequence[np.ndarray]) -> "Runner":
        mine, close = self.params, self.close.state_dict()
        if len(values) == len(mine) - len(close):  # from before it had the close look: that says nothing until it learns
            values = [*values, *(np.zeros_like(p.cpu().numpy()) if name.startswith("out") else p.cpu().numpy() for name, p in close.items())]
        if [tuple(p.shape) for p in mine] != [tuple(v.shape) for v in values]:
            raise ValueError("these weights belong to a runner of another shape")
        with torch.no_grad():
            for p, v in zip(mine, values):
                p.copy_(torch.as_tensor(np.asarray(v, np.float32)))
        return self

    def speed_up(self) -> "Runner":
        """Let PyTorch turn both ways through the network into machine code. The first call of each takes half a minute, for all runners together."""

        if not _FAST:
            _FAST.update(glance=torch.compile(Runner.glance, dynamic=True), ponder=torch.compile(Runner.ponder, dynamic=True))
        self.fast_glance, self.fast_ponder = partial(_FAST["glance"], self), partial(_FAST["ponder"], self)
        return self


_FAST: dict[str, Any] = {}  # the machine code, shared by the runner who learns and all its earlier selves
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

    def __init__(self, senses: Senses, nights: int, mood: int, shelf: Sequence[tuple[int, ...]], device: str = "cpu"):
        self.senses, self.n, self.device = senses, nights, device
        z = lambda *shape, kind=torch.float32: torch.zeros(shape, dtype=kind, device=device)  # noqa: E731
        k = PAGES + 1  # the last one is the page being written
        self.mood = z(nights, mood)
        self.at, self.clock = z(nights, 2), z(nights, kind=torch.int64)
        self.raw = z(nights, k, len(senses.page), kind=torch.float16)
        self.shelf = [z(nights, PAGES, *shape) for shape in shelf]  # the same pages in the network's own words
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

    KEPT = ("mood", "at", "clock", "raw", "page_at", "time", "visits", "patch", "there", "score", "here", "before")

    def tensors(self) -> dict[str, Tensor]:
        """All there is to a memory. The pages in the network's own words follow from these (``Player.reread``)."""

        return {name: getattr(self, name) for name in self.KEPT}

    def keep(self) -> dict[str, np.ndarray]:
        return {name: x.cpu().numpy().copy() for name, x in self.tensors().items()}

    def load(self, saved: dict[str, np.ndarray]) -> None:
        for name, value in saved.items():
            setattr(self, name, torch.as_tensor(value).to(self.device))


class Tape:
    """Everything a stretch of nights needs so that learning sees each moment with the notebook it had."""

    def __init__(self, seats: Seats, time: int, mask: int):
        n, d, s = seats.n, seats.device, seats.senses
        self.t, self.time = 0, time
        self.now, self.clock = torch.zeros(n, dtype=torch.int64, device=d), torch.zeros(n, time, dtype=torch.int64, device=d)  # tenths of a second since the stretch began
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
        self.zero[who] = self.now[who]

    def moment(self, seats: Seats, obs: Tensor, can: Tensor) -> None:
        self.obs[:, self.t], self.can[:, self.t], self.before[:, self.t], self.at[:, self.t], self.clock[:, self.t] = obs, can, seats.before, seats.at, self.now
        self.t += 1

    def cut(self) -> Stretch:
        return Stretch(obs=self.obs, can=self.can, before=self.before, mood=self.mood, fresh=self.fresh, at=self.at, clock=self.clock, page_raw=self.raw, page_at=self.page_at, page_time=self.page_time, page_visits=self.visits, page_from=self.start, page_to=self.stop)


class Player:
    """A network in its seats: takes senses, gives buttons."""

    def __init__(self, net: Runner, nights: int, device: str = "cpu"):
        self.net, self.device, self.mask = net, device, sum(net.actions)
        shelf = [(net.heads + net.counts, net.key), (net.heads, net.page_size // 2)] * 2
        self.seats = Seats(net.senses, nights, net.mood_size, shelf, device)
        self.seats.before = torch.zeros(nights, self.mask, device=device)

    def record(self, time: int) -> None:
        self.seats.tape = Tape(self.seats, time, self.mask)

    def _word(self, who: Tensor, slot: Tensor) -> None:
        s = self.seats
        told = [part for pair in self.net.shelve(self.net.write(s.raw[who, slot].float())) for part in pair]
        for place, part in zip(s.shelf, told):
            place[who, slot] = part

    @torch.no_grad()
    def reread(self) -> None:
        """After the network has changed: its old pages in its new words."""

        who, slot = self.seats.there[:, :PAGES].nonzero(as_tuple=True)
        if len(who):
            self._word(who, slot)

    @torch.no_grad()
    def step(self, obs: Tensor, can: Tensor, new: Tensor, noise: Tensor | None, took: Tensor | int = 1) -> tuple[Tensor, Tensor]:
        """``new``: whose night has just begun. ``took``: tenths of a second since the last decision. Returns the buttons (nights, 3) and all log-probabilities."""

        s, net = self.seats, self.net
        s.clock += took
        if s.tape is not None:
            s.tape.now += took
        who = new.nonzero()[:, 0]
        if len(who):
            if s.tape is not None:
                s.tape.cleared(who)
            s.clear(who)
        s.fresh_words = None
        s.sense(obs)
        if s.fresh_words is not None:
            self._word(*s.fresh_words)
        if s.tape is not None:
            s.tape.moment(s, obs, can)
        # a notebook is filled from the front, so nobody has to look past the last page in use
        used = s.there[:, :PAGES].any(0)
        top = max(2, int(used.nonzero()[-1]) + 1 if bool(used.any()) else 1)
        if noise is None:
            noise = torch.zeros_like(can, dtype=obs.dtype)
        lp, pads, s.mood = (net.fast_glance or net.glance)(obs, s.before, s.mood, s.page_at[:, :top] - s.at[:, None], (s.clock[:, None] - s.time[:, :top]).to(obs.dtype), s.visits[:, :top], s.there[:, :top], *(part[:, :top] for part in s.shelf), can, noise)
        s.before = torch.cat([F.one_hot(pads[:, i], a) for i, a in enumerate(net.actions)], -1).to(obs.dtype)
        return pads, lp
