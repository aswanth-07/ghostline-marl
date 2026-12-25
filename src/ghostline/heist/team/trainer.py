"""Both sides learn from the same nights.

One update: every worker plays ``horizon`` tenths of a second, then the judge
says how each night was likely to end at every moment, and whoever's choices made
that better or worse than expected is pushed the same way. The three picks differ
in one thing each, so that a comparison says something:

  turns   one side learns at a time, the other stands still, in blocks
  both    both sides learn from every night
  chosen  ``both``, with opponents and buildings picked by how much they still teach

The runner is the one of ``recall.py``: it is told nothing about the building and
learns over whole stretches of a night with the memory it had at the time. The
guards know their own building, answer one question at a time and each remember
their own night (``guards.py``).

On a processor ``ranks`` processes each play and study their own nights and agree
on every step (``crew.py``). Everything needed to go on is in the run's folder: a
stopped run continues as if it had never stopped, nights and memories in progress
included.
"""

from __future__ import annotations

import gzip
import json
import os
import signal
import time
from dataclasses import asdict, dataclass, field, fields
from pathlib import Path
from typing import Any

import numpy as np
import torch
from torch.nn import functional as F

from . import bridge
from .crew import Crew
from .crew import run as together
from .guards import Guards, Lesson, Minds
from .nets import Adam, Judge, Math
from .nights import Nights, Plan, Score, played_by_python
from .recall import Player, Runner, Stretch
from .school import Whole, whispered, whither

ENDS = Judge.ENDS
# What an ending is worth. A night that runs out of time is a loss for the runner and nothing for
# the guards, so standing on the exit until morning pays nobody.
WORTH = {"runner": np.array([1.0, -1.0, -1.0], np.float32), "guards": np.array([-1.0, 1.0, 0.0], np.float32)}
ROLL = 2  # walk, sneak, roll
LAST_MOMENT = 0.11  # seconds before a blow lands: a roll begun now carries the runner through it, one begun sooner is over too soon
CASTS = ("runner live", "runner old", "runner script", "team live", "team old", "team script")


@dataclass
class Config:
    out: str = "runs/heist-team"
    pick: str = "both"  # turns, both or chosen
    decisions: float = 2e6  # tenths of a second played, over all nights
    envs: int = 128
    workers: int = os.cpu_count() or 4
    ranks: int = 0  # processes that learn together; 0 for one a core, or one on a graphics card
    fast: bool = True  # compile the runner's network (a minute at the start, several times faster after it)
    horizon: int = 128
    seed: int = 1
    device: str = "numpy"  # what the judge learns on: numpy or cuda. The two sides always need PyTorch
    runner_from: str | None = None  # a saved runner; without one it starts from nothing
    guards_from: str | None = None
    judge_from: str | None = None
    against: str | None = None  # with learn = one side: a fixed opponent, a file or a scripted name. This is the exploiter
    learn: tuple[str, ...] = ("runner", "guards")
    difficulty: tuple[float, float] = (2.0, 6.0)
    outside: float = 0.24
    quiet: float = 0.0  # share of buildings with nobody in them
    fresh: float = 0.3
    turn: int = 25  # updates before the sides swap, with pick = turns
    # learning
    lr_runner: float = 1.5e-4
    lr_guards: float = 5e-4
    lr_judge: float = 5e-4
    lr_end: float = 0.3  # share of the learning rate left at the end
    passes: int = 3
    passes_guards: int = 6  # a guard is asked once for every six buttons of the runner: go over it more often, in smaller steps
    judge_passes: int = 2
    replay: int = 120_000  # moments of finished nights the judge keeps going back to, with how they really ended
    replay_step: int = 8  # one moment in so many
    batch: int = 2048  # moments a step of the judge
    batch_runner: int = 32  # nights a step of the runner, each a whole stretch
    batch_guards: int = 512
    clip: float = 0.2
    # Measured on 25 December: one update's worth of the runner's own gains points 0.08 of the way it should (the cosine with what 120 pieces
    # of play agree on), a tutor's word 0.5. So lessons go faster with the first turned down, and learning from wins needs small steps.
    own_gains: float = 1.0  # how much the runner's own gains count beside the tutor's word
    last_pull: float = 0.1
    anchor: float = 0.05  # how hard the guards are pulled towards where the run began, fading as 1 / n^0.3
    anchor_runner: float = 0.03  # the same for the runner
    recite: float = 0.1  # the runner's exercise: say where the things it has seen are
    guess: float = 0.1  # the guards' exercise: say where the runner is by now
    # A bonus for keeping the odds open. It is counted in spreads of the gain (about 0.13, winning being worth 2) and paid at
    # every decision, of which a heist has a thousand: 0.005 for the runner paid as much for one nat more of chance as a
    # third more getaways, and the runner took it. What keeps the odds from closing is the pull towards the start.
    variety_runner: float = 0.0003
    variety_guards: float = 0.001
    try_roll: float = 0.0  # in training only: how often the learning runner is made to roll in the last moment before a blow lands, fading to none by halfway
    show_roll: float = 1.0  # how strongly it learns to press what its hand was led to there, whatever came of it, fading alongside
    tutor: str = ""  # a scripted runner who plays by the same senses ("fighter", "shade") and says what it would press while somebody is after the learning runner or a tool has a use, never which way to go; "" for none
    tutor_worth: float = 0.5  # how much agreeing with it counts at first, beside the runner's own gains
    tutor_for: float = 10e6  # decisions until it has nothing more to say; it goes quiet evenly
    tutor_hands: bool = False  # hear it on the hands alone, so on when to use what, and no longer on the way and the pace
    led: float = 0.0  # share of all nights, at first, in which that tutor presses the runner's buttons and the runner learns by watching itself do it, the way included; the guards learn from these nights like from any other
    turns: float = 0.0  # how much more those nights count where the tutor turns or sets out: only for where it goes then, not for when
    steady: tuple[float, float, float] = (1.0, 1.0, 1.0)  # how much surer than its lessons the runner plays, for the way, the pace and the hands: below one, its odds are sharpened at the start, and what the tutor presses is learned as odds without that
    look_runner: float = 0.97  # credit fades with this per tenth of a second
    look_guards: float = 0.99
    look_judge: float = 0.985
    average: float = 0.99  # what is kept and scored is a running average with this memory per update
    warm: int = 8  # updates in which only the judge learns
    keep_every: int = 40  # updates between two old selves
    keep_old: int = 10
    save_minutes: float = 10.0
    # what is nice to watch, small beside winning (which is worth 2)
    style_runner: dict[str, float] = field(default_factory=lambda: {"newly seen": 0.5, "keys taken": 0.2, "vault opened": 0.2, "idle": -0.002, "in hiding": -0.0005, "blows slipped": 0.02, "staff hurt": -0.05, "made out": -0.03, "watched": -0.0003, "tools used": -0.01})  # nothing for a fight won or a tool used: those have to pay by getting away, and a tool costs a little, so that it is kept for when it helps
    style_guards: dict[str, float] = field(default_factory=lambda: {"guards standing": -0.0004, "guards camping": -0.0008, "both sides": 0.002, "in a chase": 0.0002})
    style_look: float = 0.99


def read_weights(path: str | Path) -> tuple[list[np.ndarray], dict[str, Any]]:
    with np.load(path, allow_pickle=False) as data:
        meta = json.loads(str(data["meta"]))
        return [data[f"w{i}"] for i in range(len(data.files) - 1)], meta


def write_weights(path: str | Path, weights: list[np.ndarray], **meta: Any) -> None:
    path = Path(path)
    part = path.with_suffix(".part.npz")
    np.savez(part, meta=json.dumps(meta), **{f"w{i}": w for i, w in enumerate(weights)})
    part.replace(path)


def grown(weights: list[np.ndarray], old: list[str] | None, new: list[str]) -> list[np.ndarray]:
    """Weights whose input was a shorter list of columns: the old columns keep theirs, new ones start at nothing."""

    if weights[0].shape[0] == len(new) and (old is None or old == new):
        return weights
    if old is None:
        raise ValueError(f"these weights read {weights[0].shape[0]} numbers, the game now gives {len(new)}, and they do not say which")
    at = {name: i for i, name in enumerate(old)}
    first = np.zeros((len(new), weights[0].shape[1]), np.float32)
    for i, name in enumerate(new):
        if name in at:
            first[i] = weights[0][at[name]]
    return [first, *weights[1:]]


def columns(layout: list[dict[str, Any]]) -> list[str]:
    return [f"{part['name']}/{row}/{c}" for part in layout for row in range(part["rows"]) for c in part["columns"]]


class Networks:
    """Every network that may sit in a chair: the ones that learn, their earlier selves, and files."""

    def __init__(self, math: Math, schema: dict[str, Any], fast: bool = False):
        self.math, self.schema, self.fast = math, schema, fast
        self.legs = math if math.torch else Math("cpu")  # what the two sides think with
        torch.set_grad_enabled(True)
        names = columns(schema["layout"])
        self.blows = np.array([k for k, name in enumerate(names) if name.startswith("blows/")])  # a blow it can see coming would land there
        self.striking = np.array([k for k, name in enumerate(names) if name.startswith("people/") and name.endswith("/about to strike")])
        self.lands_in = np.array([k for k, name in enumerate(names) if name.startswith("people/") and name.endswith("/seconds until the blow")])
        self.names = {"runner": columns(schema["layout"]), "ctx": list(schema["ctx_names"]), "row": list(schema["row_names"])}
        self.seats: dict[tuple[str, str], Any] = {}

    def fresh(self, side: str, seed: int = 0, like: list[np.ndarray] | None = None) -> Any:
        """A new network, or one with room for the weights ``like``."""

        s = self.schema
        if side == "runner":
            net = Runner(s, seed=seed).to(self.legs.device)
            net.math = self.legs
            return net.speed_up() if self.fast else net
        wide, deep = (like[0].shape[1], like[4].shape[1]) if like else (128, 96)
        return Guards(self.legs, s["ctx"], s["row"], wide, deep, seed)

    def read(self, side: str, path: str | Path) -> list[np.ndarray]:
        weights, meta = read_weights(path)
        if side == "runner":
            if meta.get("columns") != self.names["runner"]:
                raise ValueError(f"the runner in {path} has other senses than the game now gives")
            return weights
        ctx, row = (meta.get(k) for k in ("ctx", "row"))
        body, memory = weights[: Guards.OLD], weights[Guards.OLD :]
        body = [*grown(body[:4], ctx, self.names["ctx"]), *grown(body[4:], row, self.names["row"])]
        both = lambda c, r: [f"ctx/{n}" for n in c] + [f"row/{n}" for n in r]  # noqa: E731
        return body + (grown(memory, both(ctx, row), both(self.names["ctx"], self.names["row"])) if memory else [])

    def write(self, side: str, path: str | Path, weights: list[np.ndarray], **meta: Any) -> None:
        about = {"columns": self.names["runner"]} if side == "runner" else {"ctx": self.names["ctx"], "row": self.names["row"]}
        write_weights(path, weights, side=side, **about, **meta)

    def seat(self, side: str, name: str, weights: list[np.ndarray] | None = None) -> Any:
        key = (side, name)
        if weights is not None or key not in self.seats:
            if weights is None:
                if not name.startswith("file:"):
                    raise KeyError(f"nobody called {name} plays the {side}")
                weights = self.read(side, name[5:])
            self.seats[key] = self.fresh(side, like=weights).set(weights)
        return self.seats[key]


class Bench:
    """One runner in the chairs of one worker: who sits where, and what each of them remembers.

    There are only as many chairs as were ever needed at once, so an earlier self
    that plays one night costs one night of thinking.
    """

    def __init__(self, net: Runner, nights: int, everybody: bool = False):
        self.net, self.player = net, Player(net, nights if everybody else 2, net.math.device)
        self.at = np.arange(nights) if everybody else np.full(nights, -1)
        self.everybody, self.free = everybody, [] if everybody else [1, 0]

    def _more(self) -> None:
        old, n = self.player, self.player.seats.n
        self.player = Player(self.net, 2 * n, old.device)
        for name, value in old.seats.tensors().items():
            getattr(self.player.seats, name)[:n] = value
        self.player.seats.fresh_words = None
        self.player.reread()
        self.free += reversed(range(n, 2 * n))

    def settle(self, mine: np.ndarray) -> None:
        """``mine``: the nights that this runner plays now. Chairs of nights that ended are free again."""

        if self.everybody:
            return
        gone = np.flatnonzero((self.at >= 0) & ~np.isin(np.arange(len(self.at)), mine))
        if len(gone):
            self.free += self.at[gone].tolist()
            self.at[gone] = -1
        for night in mine[self.at[mine] < 0]:
            if not self.free:
                self._more()
            self.at[night] = self.free.pop()

    def step(self, w: bridge.Worker, mine: np.ndarray, noise: np.ndarray | None) -> tuple[np.ndarray, np.ndarray]:
        self.settle(mine)
        (n, at), size, buttons = (self.player.seats.n, self.at[mine]), w.obs.shape[1], w.mask.shape[1]
        obs, can, new, luck, took = np.zeros((n, size), np.float32), np.ones((n, buttons), bool), np.zeros(n, bool), np.zeros((n, buttons), np.float32), np.ones(n, np.int64)
        obs[at], can[at], new[at], took[at] = w.obs[mine], w.mask[mine] > 0, (w.status[mine] & bridge.BEGUN) > 0, (w.status[mine] >> 4) + 1
        if noise is not None:
            luck[at] = noise[mine]
        pads, lp = self.player.step(*(torch.from_numpy(x).to(self.player.device) for x in (obs, can, new, luck, took)))
        return pads.cpu().numpy()[at], lp.cpu().numpy()[at]

    def keep(self) -> dict[str, Any]:
        return {"at": self.at, "free": np.array(self.free, np.int64), "seats": self.player.seats.keep()}

    def load(self, saved: dict[str, Any]) -> None:
        n = len(saved["seats"]["clock"])
        if n != self.player.seats.n:
            self.player = Player(self.net, n, self.player.device)
        self.at, self.free = saved["at"], saved["free"].tolist()
        self.player.seats.load(saved["seats"])


class Table:
    """The workers and who sits where. It plays; it does not learn."""

    def __init__(self, envs: int, workers: int, math: Math | None = None, fast: bool = False, **options: Any):
        self.workers = bridge.workers(envs, workers, **options)
        self.schema = self.workers[0].schema
        self.math = math or Math("numpy")
        self.nets = Networks(self.math, self.schema, fast)
        self.cuts = np.cumsum((0, *self.schema["actions"])).tolist()
        self.led = [np.zeros(w.n, bool) for w in self.workers]  # whose hand was led to a roll by the last think
        self.waiting: list[list[dict[str, Any]]] = [[] for _ in self.workers]
        self.playing: list[list[dict[str, Any] | None]] = [[None] * w.n for w in self.workers]
        self.benches: list[dict[str, Bench]] = [{} for _ in self.workers]
        self.minds = [Minds(w.n, self.schema["ctx"], self.schema["row"]) for w in self.workers]
        self.told: list[list[Any]] = [[] for _ in self.workers]  # where in their stories the learning guards stood when they were last asked

    def close(self) -> None:
        for w in self.workers:
            w.close()

    def add(self, i: int, nights: list[dict[str, Any]]) -> None:
        self.waiting[i] += nights
        self.workers[i].add([Nights.for_game(n) for n in nights])

    def follow(self, i: int) -> list[tuple[dict[str, Any], dict[str, Any]]]:
        """After a reply: which nights ended, and who sits down to a new one."""

        w, seats = self.workers[i], self.playing[i]
        ended = []
        for e in w.ends:
            ended.append((seats[e["env"]], e))
            seats[e["env"]] = None
        for env in np.flatnonzero(w.status & bridge.BEGUN):
            seats[env] = self.waiting[i].pop(0)
        return ended

    def refill(self, i: int) -> None:
        """New nights for places that ran dry. The others go on, also those whose night began a moment ago."""

        w = self.workers[i]
        was = w.status & bridge.BEGUN
        w.start()
        w.ends = []
        for env in np.flatnonzero((w.status & bridge.BEGUN) & ~was):
            self.playing[i][env] = self.waiting[i].pop(0)

    def bench(self, i: int, name: str) -> Bench:
        """``live`` always has a chair for every night, because learning goes over all of them in one piece."""

        if name not in self.benches[i]:
            self.benches[i][name] = Bench(self.nets.seat("runner", name), self.workers[i].n, name == "live")
        return self.benches[i][name]

    def think(self, i: int, rng: np.random.Generator, sample: bool = True, try_roll: float = 0.0) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
        """Buttons for every runner and an answer for every guard who was asked, with their log-probabilities.

        ``try_roll``: how often the learning runner's hand is forced to a roll in the last moment before a blow that
        it can see coming lands (``LAST_MOMENT``: sooner than that a roll is over before the blow arrives). A habit
        that has all but died out is never tried, so practice alone does not bring it back. The log-probabilities stay
        the runner's own, and ``led`` says whose hand it was.
        """

        w, seats, s = self.workers[i], self.playing[i], self.schema
        pads, answers = np.zeros((w.n, 3), np.uint8), np.zeros(w.n, np.uint8)
        lp_pads, lp_answers = np.zeros((w.n, s["mask"]), np.float32), np.zeros((len(w.who), s["rows"]), np.float32)
        noise = rng.gumbel(size=lp_pads.shape).astype(np.float32) if sample else None
        led = np.zeros(w.n, bool)
        if try_roll > 0:
            nets = self.nets
            now = ((w.obs[:, nets.striking] > 0) & (w.obs[:, nets.lands_in] < LAST_MOMENT)).any(1)
            coming = now & (w.obs[:, nets.blows] > 0).any(1) & np.array([n is not None and n["runner"] == "live" for n in seats])
            led = coming & (w.status & bridge.RUNS > 0) & (w.mask[:, s["actions"][0] + ROLL] > 0) & (rng.random(w.n) < try_roll)
            noise[led, s["actions"][0] + ROLL] = 1e6
        self.led[i] = led
        for env, night in enumerate(seats):  # the tutor's hands on the runner's: its buttons win, whatever the network leans to
            if night is not None and night["runner"] == "led" and (w.advice[env] < 255).all():
                noise[env, w.advice[env] + np.array(self.cuts[:-1])] = 1e6
        groups: dict[str, list[int]] = {}
        if "live" in self.benches[i]:
            groups["live"] = []  # a tape has to hear of every moment, also when somebody else plays all the nights
        for env in np.flatnonzero(w.status & bridge.RUNS):
            groups.setdefault("live" if seats[env]["runner"] == "led" else seats[env]["runner"], []).append(int(env))
        for name, envs in groups.items():
            mine = np.array(envs, np.int64)
            pads[mine], lp_pads[mine] = self.bench(i, name).step(w, mine, noise)
        minds = self.minds[i]
        minds.clear(np.flatnonzero(w.status & bridge.BEGUN))
        self.told[i] = [None] * len(w.who)
        if len(w.who):
            noise = rng.gumbel(size=lp_answers.shape).astype(np.float32) if sample else np.zeros_like(lp_answers)
            minds.room(int(w.seat.max()) + 1)
            groups = {}
            for k, env in enumerate(w.who):
                groups.setdefault(seats[env]["team"], []).append(k)
            for name, ks in groups.items():
                nights = w.who[ks].astype(np.int64)
                answers[nights], lp_answers[ks], at = minds.step(self.nets.seat("guards", name), nights, w.seat[ks].astype(np.int64), w.ctx[ks], w.rows[ks], w.can[ks], noise[ks], name == "live")
                for k, place in zip(ks, at):
                    self.told[i][k] = place
        return pads, answers, lp_pads, lp_answers


class Rollout:
    """What one worker's nights looked like over a horizon."""

    def __init__(self, t: int, w: bridge.Worker):
        s, n = w.schema, w.n
        self.whole, self.cast = np.zeros((t + 1, n, s["whole"]), np.float32), np.zeros((t + 1, n, len(CASTS)), np.float32)
        self.signals, self.end = np.zeros((t, n, len(s["signals"])), np.float32), np.full((t, n), -1, np.int8)
        self.on, self.learns, self.led, self.watches = np.zeros((t + 1, n), bool), np.zeros((t, n), bool), np.zeros((t, n), bool), np.zeros((t, n), bool)  # a night is being played; the runner in it is learning; its hand was led to a roll; the tutor plays the whole night with its hands
        self.pads, self.lp = np.zeros((t, n, 3), np.uint8), np.zeros((t, n, s["mask"]), np.float32)
        self.advice = np.full((t, n, 3), 255, np.uint8)  # what the tutor would press, for the way, the pace and the hands; 255 where it says nothing
        self.asks: list[dict[str, Any]] = []  # what the learning guards were asked and what they said (guards.Lesson)
        self.stretch: Stretch | None = None  # what the runner saw, and its notebook at every moment


class Memory:
    """Moments of nights that are over, and how those ended. A night is one lesson however long it was, so none is wasted."""

    def __init__(self, size: int, width: int, envs: int):
        self.x, self.end = np.zeros((size, width), np.float16), np.zeros(size, np.int8)
        self.n = self.at = 0
        self.open: list[list[np.ndarray]] = [[] for _ in range(envs)]

    def see(self, x: np.ndarray, on: np.ndarray, end: np.ndarray, step: int, clock: int) -> None:
        """``x`` (time, nights, width) as one horizon played out."""

        for t in range(len(x)):
            if (clock + t) % step == 0:
                for env in np.flatnonzero(on[t]):
                    self.open[env].append(x[t, env].astype(np.float16))
            for env in np.flatnonzero(end[t] >= 0):
                for row in self.open[env]:
                    self.x[self.at], self.end[self.at] = row, end[t, env]
                    self.at = (self.at + 1) % len(self.x)
                    self.n = min(self.n + 1, len(self.x))
                self.open[env] = []

    def draw(self, rng: np.random.Generator, n: int) -> tuple[np.ndarray, np.ndarray]:
        pick = rng.integers(self.n, size=n)
        return self.x[pick].astype(np.float32), np.eye(3, dtype=np.float32)[self.end[pick]]

    def get(self) -> list[np.ndarray]:
        rows = [row for night in self.open for row in night]
        return [self.x[: self.n], self.end[: self.n], np.array([self.n, self.at]), np.array([len(night) for night in self.open]), np.stack(rows) if rows else np.zeros((0, self.x.shape[1]), np.float16)]

    def set(self, saved: list[np.ndarray]) -> None:
        self.n, self.at = (int(v) for v in saved[2])
        self.x[: self.n], self.end[: self.n] = saved[0], saved[1]
        cuts = np.cumsum(saved[3])[:-1]
        self.open = [list(part) for part in np.split(saved[4], cuts)]


class Trainer:
    def __init__(self, config: Config, resume: bool = False, crew: Crew | None = None):
        self.c = c = config
        self.crew = crew = crew or Crew()
        self.out = Path(c.out)
        self.out.mkdir(parents=True, exist_ok=True)
        cores = max(1, (os.cpu_count() or 1) // crew.size)
        torch.set_num_threads(cores)
        self.math = Math(c.device, cores)
        self.rng = np.random.default_rng((c.seed, crew.rank))
        self.table = Table(c.envs // crew.size, max(1, c.workers // crew.size), self.math, c.fast, **({"tutor": c.tutor} if c.tutor else {}))
        self.schema, self.nets = self.table.schema, self.table.nets
        self.parts = Whole(self.schema)
        base = {"runner": c.runner_from, "guards": c.guards_from}
        self.live, self.adam, self.anchor, self.mean = {}, {}, {}, {}
        for i, side in enumerate(("runner", "guards")):
            weights = self.nets.read(side, base[side]) if base[side] else self.nets.fresh(side, seed=c.seed * 10 + i).get()
            self.live[side] = self.nets.seat(side, "live", weights)
            if side == "runner":
                self.live[side].steady(c.steady, read_weights(base[side])[1].get("steady", (1.0, 1.0, 1.0)) if base[side] else (1.0, 1.0, 1.0))
                weights = self.live[side].get()
            self.anchor[side] = self.nets.seat(side, "start", weights) if base[side] or side == "guards" else None
            self.adam[side], self.mean[side] = Adam(self.live[side]), self.live[side].get()  # not ``weights``: a file from before the guards' memory is shorter
        self.home_moods = [torch.zeros(w.n, self.live["runner"].mood_size, device=self.nets.legs.device) for w in self.table.workers]  # what the runner of the start would have in mind, at the nights of now
        self.judge = Judge(self.math, self.schema["whole"] + len(CASTS), seed=c.seed * 10 + 5)
        if c.judge_from:
            weights, meta = read_weights(c.judge_from)
            self.judge.set(grown(weights, meta.get("columns"), columns(self.schema["whole_layout"]) + list(CASTS)))
        self.judge_adam = Adam(self.judge)
        self.memory = Memory(c.replay // crew.size, self.schema["whole"] + len(CASTS), c.envs // crew.size)
        plan = Plan(learn=tuple(c.learn), outside=c.outside, quiet=c.quiet, fresh=c.fresh, difficulty=tuple(c.difficulty), choose=c.pick == "chosen")
        if not c.runner_from:
            plan.runners = tuple(n for n in plan.runners if n != "start")
        if c.led and not c.tutor:
            raise ValueError("a share of the nights is to be led, but there is no tutor to lead them")
        plan.led = c.led
        if c.against:
            plan.runners = plan.teams = (c.against,)
        self.plan = plan
        self.nights = Nights(plan, len(self.table.workers), self.rng, rank=crew.rank, ranks=crew.size)
        names = self.schema["signals"]
        self.style = np.zeros((len(names), 2), np.float32)
        for k, part in enumerate((c.style_runner, c.style_guards)):
            for name, value in part.items():
                self.style[names.index(name), k] = value
        self.update = self.played = 0
        self.seconds = {"play": 0.0, "learn": 0.0}
        self.scores = {k: Score() for k in ("both", "runner", "guards", "quiet")}
        self.ended: list[dict[str, Any]] = []
        self.leaving: list[tuple[str, str]] = []
        self.stopping = False
        if resume and (self.out / "state.json").exists():
            self.load()
        else:
            if not crew.rank:
                (self.out / "config.json").write_text(json.dumps(asdict(c), indent=1))
                for name in ("progress.jsonl", "nights.jsonl"):
                    (self.out / name).write_text("")
            for i, w in enumerate(self.table.workers):
                self.table.add(i, self.nights.deal(i, w.n + self._spare(w)))
            for i, w in enumerate(self.table.workers):
                w.start()
                self.table.follow(i)

    @staticmethod
    def _spare(w: bridge.Worker) -> int:
        return max(4, w.n // 3)

    # ------------------------------------------------------------ playing
    def _cast(self, night: dict[str, Any] | None) -> np.ndarray:
        x = np.zeros(len(CASTS), np.float32)
        if night:
            for k, name in ((0, night["runner"]), (3, night["team"])):
                x[k + (0 if name == "live" else 1 if played_by_python(name) and name != "led" else 2)] = 1
        return x

    def _lesson(self) -> float:
        """How much of the lesson in rolling is left: all of it at the start, nothing from halfway, so the rest is its own."""

        return max(0.0, 1 - 2 * self.played / self.c.decisions)

    def _tutor(self) -> float:
        """How much the tutor's word still counts, from 1 down to 0."""

        return max(0.0, 1 - self.played / self.c.tutor_for) if self.c.tutor else 0.0

    def play(self) -> list[Rollout]:
        c, table = self.c, self.table
        rolls = [Rollout(c.horizon, w) for w in table.workers]
        for i in range(len(rolls)):
            table.bench(i, "live").player.record(c.horizon)
            if self.update <= c.warm:  # until the first lesson the runner is still the one of the start
                self.home_moods[i] = table.bench(i, "live").player.seats.mood.clone()
        casts = [np.stack([self._cast(n) for n in seats]) for seats in table.playing]
        lead = c.try_roll * self._lesson()
        for t in range(c.horizon + 1):
            for i, (w, r) in enumerate(zip(table.workers, rolls)):
                if t:
                    w.receive()
                    r.signals[t - 1] = w.signals
                    for night, e in table.follow(i):
                        r.end[t - 1, e["env"]] = ENDS.index(e["outcome"])
                        self._ended(i, night, e)
                    for env in np.flatnonzero(w.status & (bridge.BEGUN | bridge.ENDED)):
                        casts[i][env] = self._cast(table.playing[i][env])
                seats = table.playing[i]
                r.whole[t], r.cast[t], r.on[t] = w.whole, casts[i], [n is not None for n in seats]
                if t == c.horizon:
                    continue
                pads, answers, lp_pads, lp_answers = table.think(i, self.rng, try_roll=lead)
                if c.tutor:
                    r.watches[t] = [n is not None and n["runner"] == "led" for n in seats]
                    r.advice[t] = np.where(r.watches[t][:, None], w.advice, whispered(w.advice, w.pressing))
                w.send_step(pads, answers)
                r.pads[t], r.lp[t], r.led[t] = pads, lp_pads, table.led[i]
                r.learns[t] = [n is not None and n["runner"] == "live" for n in seats]
                for k, (env, place) in enumerate(zip(w.who.tolist(), table.told[i])):
                    if place is not None:
                        r.asks.append({"t": t, "env": env, "at": place, "rows": w.rows[k], "can": w.can[k], "picked": answers[env], "lp": lp_answers[k], "truth": w.truth[k]})
        for i, r in enumerate(rolls):
            r.stretch = table.bench(i, "live").player.seats.tape.cut()
        self.played += round(self.crew.numbers(sum(r.on[:-1].sum() for r in rolls))[0] * self.crew.size)
        everybody = [row for rows in self.crew.all(self.ended) for row in rows]
        self.ended = []
        for row in everybody:
            self.nights.met(row["runner"], row["team"], row["outcome"])
            if row["runner"] == "led" and (row["team"] != "live" or row.get("quiet")):
                continue  # nobody who learns played it
            self.scores["quiet" if row.get("quiet") else "both" if row["runner"] == row["team"] == "live" else "runner" if row["runner"] == "live" else "guards"].last.append(row["outcome"])
        if not self.crew.rank:
            with (self.out / "nights.jsonl").open("a") as file:
                file.write("".join(json.dumps(row) + "\n" for row in everybody))
        self.plan.led = c.led * self._tutor()
        # deal the next nights now, and let the workers draw their buildings while the networks learn
        for i, w in enumerate(table.workers):
            short = self._spare(w) - len(table.waiting[i])
            empty = sum(n is None for n in table.playing[i])
            if short > 0 or empty:
                nights = self.nights.deal(i, max(short, 0) + empty)
                table.add(i, nights)
                if empty:
                    table.refill(i)
                w.stock([Nights.for_game(n)["setup"] for n in nights])
        return rolls

    def _ended(self, i: int, night: dict[str, Any], e: dict[str, Any]) -> None:
        self.nights.result(i, night, e["outcome"])
        quiet = {"quiet": True} if night["setup"]["rung"] == 3 else {}
        self.ended.append({"update": self.update, "runner": night["runner"], "team": night["team"], **quiet, **{k: e[k] for k in ("outcome", "difficulty", "seed", "length", "life")}, "orders": e["orders"]})

    def _batches(self, order: np.ndarray, size: int) -> list[np.ndarray]:
        """``order`` cut into batches: as many as the others make, so that every step is taken together."""

        n = max(1, round(self.crew.numbers(len(order))[0] * self.crew.size / size))
        return np.array_split(order, n)

    def _together(self, grads: list[Any], sums: np.ndarray, n: int) -> tuple[list[Any], np.ndarray]:
        """Gradients and sums over ``n`` things of mine -> their mean over everybody's things."""

        total = max(1.0, self.crew.numbers(n)[0])
        sums = np.asarray(sums, np.float64).copy()
        self.crew.mean_of([*grads])
        self.crew.mean_of([sums])
        for g in grads:
            g /= total
        return grads, sums / total

    # ------------------------------------------------------------ judging
    def _judge(self, rolls: list[Rollout]) -> dict[str, np.ndarray]:
        """Targets for the judge, and what each moment was worth to either side."""

        c = self.c
        whole = np.concatenate([np.concatenate([r.whole, r.cast], 2) for r in rolls], 1)
        on, end = np.concatenate([r.on for r in rolls], 1), np.concatenate([r.end for r in rolls], 1)
        t, n, size = whole.shape
        flat = whole.reshape(-1, size)
        out = self.math.each(lambda part: self.math.give(self.judge.forward(self.math.take(flat[part]))[0]), len(flat)).reshape(t, n, -1)
        chance, style = np.exp(out[..., :3]), out[..., 3:]
        reward = np.concatenate([r.signals for r in rolls], 1) @ self.style
        target, style_target = np.zeros_like(chance[:-1]), np.zeros_like(style[:-1])
        gain = {side: np.zeros((t - 1, n), np.float32) for side in WORTH}
        value = {side: chance @ worth for side, worth in WORTH.items()}
        ahead, ahead_style = chance[-1].copy(), style[-1].copy()
        run = {side: np.zeros(n, np.float32) for side in WORTH}
        looks = {"runner": c.look_runner, "guards": c.look_guards}
        for k in reversed(range(t - 1)):
            over = end[k] >= 0
            sure = np.eye(3, dtype=np.float32)[np.maximum(end[k], 0)]
            after = np.where(over[:, None], sure, chance[k + 1])
            target[k] = np.where(over[:, None], sure, (1 - c.look_judge) * after + c.look_judge * ahead)
            ahead = target[k]
            style_after = np.where(over[:, None], 0, style[k + 1])
            style_target[k] = reward[k] + c.style_look * np.where(over[:, None], 0, (1 - c.look_judge) * style_after + c.look_judge * ahead_style)
            ahead_style = style_target[k]
            for s, side in enumerate(("runner", "guards")):
                step = after @ WORTH[side] - value[side][k] + reward[k, :, s] + c.style_look * style_after[:, s] - style[k, :, s]
                run[side] = step + looks[side] * np.where(over, 0, run[side])
                gain[side][k] = run[side]
        return {"x": whole[:-1], "end": end, "on": on[:-1], "target": target, "style": style_target, "chance": chance[:-1], "style_now": style[:-1], **gain}

    def _learn_judge(self, j: dict[str, np.ndarray], lr: float) -> dict[str, float]:
        c, m = self.c, self.math
        x, target, style = (j[k].reshape(-1, j[k].shape[-1]) for k in ("x", "target", "style"))
        self.memory.see(j["x"], j["on"], j["end"], c.replay_step, self.update * c.horizon)
        again = c.batch // 2 // self.crew.size if self.memory.n > c.batch * 4 // self.crew.size else 0  # a third of every batch is remembered
        live = np.flatnonzero(j["on"].reshape(-1))
        sums, count = np.zeros(2), 0
        for _ in range(c.judge_passes):
            order = self.rng.permutation(live)[: len(live) // 2]  # neighbours in time are nearly the same: half of them is plenty
            for pick in self._batches(order, c.batch):
                xs, wants, styles, counts = x[pick], target[pick], style[pick], np.ones((len(pick), 1), np.float32)
                if again:
                    old_x, old_end = self.memory.draw(self.rng, again)
                    xs, wants = np.concatenate([xs, old_x]), np.concatenate([wants, old_end])
                    styles, counts = np.concatenate([styles, np.zeros((again, style.shape[1]), np.float32)]), np.concatenate([counts, np.zeros((again, 1), np.float32)])
                share = len(pick) / max(1, len(xs))

                def job(part: slice) -> tuple[list[Any], np.ndarray]:
                    out, kept = self.judge.forward(m.take(xs[part]))
                    want, extra, new = m.take(wants[part]), m.take(styles[part]), m.take(counts[part])
                    grad, off = m.zeros(out), (out[:, 3:] - extra) * new
                    grad[:, :3], grad[:, 3:] = (m.exp(out[:, :3]) - want) * share, off
                    miss = -(want * out[:, :3] * new).sum(), (off**2).sum()
                    return self.judge.backward(kept, grad), np.array([float(v) for v in miss])

                grads, s = self._together(*m.spread(job, len(xs)), len(pick))
                self.judge_adam.step(grads, lr)
                sums += s
                count += 1
        sums /= max(1, count)
        on = j["on"]
        spread, miss = self.crew.numbers(float(j["target"][on].var(0).sum()), float(((j["target"] - j["chance"])[on] ** 2).sum(-1).mean()))
        return {"judge_miss": sums[0], "style_miss": sums[1], "judge_explains": 1 - miss / max(spread, 1e-6)}

    # ------------------------------------------------------------ learning
    def _scaled(self, gain: np.ndarray) -> np.ndarray:
        n, total, squares = self.crew.numbers(gain.size, float(gain.sum()), float((gain.astype(np.float64) ** 2).sum()))
        mean = total / max(1, n)
        return np.clip((gain - mean) / (max(squares / max(1, n) - mean**2, 0) ** 0.5 + 1e-6), -5, 5).astype(np.float32)

    def _learn_guards(self, lesson: Lesson, lr: float) -> dict[str, float]:
        """Every guard's night again from its beginning, with the memory as these weights would have it, learning from the new questions."""

        c, net = self.c, self.live["guards"]
        free = lesson.free
        gain = np.zeros(len(free), np.float32)
        gain[free] = self._scaled(lesson.gain[free] if len(free) else gain)
        lesson.gain = gain
        pull = c.anchor / max(1, self.update - c.warm + 1) ** 0.3
        n = max(1, round(self.crew.numbers(int(free.sum()))[0] * self.crew.size / c.batch_guards))
        sums, count = np.zeros(4), 0
        for _ in range(c.passes_guards):
            for stories in np.array_split(self.rng.permutation(lesson.n), n):
                net.zero_grad()
                s, on = torch.zeros(4), torch.zeros(1)
                if len(stories):
                    part = lesson.part(stories)
                    on, old = part["on"], part["lp"]
                    with torch.no_grad():
                        home, _ = lesson.read(self.anchor["guards"], part)
                    lp, h = lesson.read(net, part)
                    now, then = (x.gather(1, part["picked"][:, None])[:, 0] for x in (lp, old))
                    ratio, g, p = torch.exp(now - then), part["gain"], lp.exp()
                    push = -(torch.minimum(g * ratio, g * ratio.clamp(1 - c.clip, 1 + c.clip)) * on).sum()
                    away, far = (((p * (lp - x)).sum(-1) * on).sum() for x in (old, home))
                    mixed = -((p * lp).sum(-1) * on).sum()
                    guess = (F.smooth_l1_loss(net.guess(h), part["truth"], beta=0.2, reduction="none").sum(-1) * on).sum()
                    (push + c.last_pull * away + pull * far - c.variety_guards * mixed + c.guess * guess).backward()
                    s = torch.stack((away, mixed, (((ratio - 1).abs() > c.clip) * on).sum(), guess)).detach().cpu()
                grads, s = self._together([w.grad if w.grad is not None else torch.zeros_like(w) for w in net.params], s.double().numpy(), float(on.sum()))
                with torch.no_grad():
                    self.adam["guards"].step(grads, lr)
                sums += s
                count += 1
        away, mixed, clipped, guess = sums / max(1, count)
        return {"guards_away": away, "guards_variety": mixed, "guards_clipped": clipped, "guards_guess": guess, "guards_choices": int(free.sum()) * self.crew.size}

    def _home(self, rolls: list[Rollout], stretch: Stretch, pads: torch.Tensor) -> torch.Tensor | None:
        """The odds of the runner this run began from, at every moment of the stretch: with the same notebook, but a train of thought of its own."""

        net = self.anchor["runner"]
        if net is None or not self.c.anchor_runner:
            return None
        out, first = [], 0
        with torch.no_grad():
            for i, r in enumerate(rolls):
                n = r.on.shape[1]
                part = stretch.pick(torch.arange(first, first + n, device=pads.device))
                part.mood = self.home_moods[i]
                lp, self.home_moods[i] = net.along(part, pads[first : first + n])
                out.append(lp)
                first += n
        return torch.cat(out)

    def _learn_runner(self, rolls: list[Rollout], gain: np.ndarray, lr: float) -> dict[str, float]:
        """Over whole stretches of a night, with the notebook the runner had at every moment."""

        c, net, dev = self.c, self.live["runner"], self.nets.legs.device
        cat = lambda name: torch.from_numpy(np.concatenate([getattr(r, name) for r in rolls], 1)).to(dev).transpose(0, 1)  # noqa: E731
        learns = np.concatenate([r.learns for r in rolls], 1)
        scaled = np.zeros_like(gain)
        scaled[learns] = self._scaled(gain[learns])
        gain, mine, pads, before, whole = torch.from_numpy(scaled).to(dev).T, cat("learns").float(), cat("pads").long(), cat("lp"), cat("whole")[:, :-1]
        stretch = Stretch.join([r.stretch for r in rolls])
        seen, where = self.parts.recital(whole)
        share, index = whole[..., self.parts.share], pads + torch.tensor(net.cuts[:-1], device=dev)
        home, pull = self._home(rolls, stretch, pads), c.anchor_runner / max(1, self.update - c.warm + 1) ** 0.3
        led, roll, show = cat("led").float(), self.table.schema["actions"][0] + ROLL, c.show_roll * self._lesson()
        advice, watches = cat("advice").long(), cat("watches")
        told = (advice < 255).float() * (mine + watches.float())[..., None]
        if c.tutor_hands:
            told = told * torch.tensor([0.0, 0.0, 1.0], device=dev)
        advised, heard = advice * told.long() + torch.tensor(net.cuts[:-1], device=dev), told.amax(-1).sum()
        moments, words = self.crew.numbers(float(mine.sum()), float(heard))
        hint = c.tutor_worth * self._tutor() * moments / words if words else 0.0  # as much for each word however seldom it speaks
        sums, count = np.zeros(6), 0
        for _ in range(c.passes):
            for rows in self._batches(self.rng.permutation(len(pads)), c.batch_runner):
                pick = torch.from_numpy(rows).to(dev)
                on, old = mine[pick], before[pick]
                lp, z = net.stretch(stretch.pick(pick), pads[pick])
                now, then = (torch.gather(x, -1, index[pick]).sum(-1) for x in (lp, old))
                ratio, g, p = torch.exp(now - then), gain[pick], lp.exp()
                push = -(torch.minimum(g * ratio, g * ratio.clamp(1 - c.clip, 1 + c.clip)) * on).sum()
                away = ((p * (lp - old).clamp(-30, 30)).sum(-1) * on).sum()
                far = ((p * (lp - home[pick]).clamp(-30, 30)).sum(-1) * on).sum() if home is not None else away * 0
                mixed = -((p * lp.clamp(min=-30)).sum(-1) * on).sum()
                said, ok = net.recite(z), seen[pick] * on[..., None]
                recite = (F.binary_cross_entropy_with_logits(said[..., :3], seen[pick].float(), reduction="none").mean(-1) * on).sum() + (F.smooth_l1_loss(said[..., 3:9].unflatten(-1, (3, 2)), where[pick], beta=0.2, reduction="none").sum(-1) * ok).sum() / 3 + ((said[..., 9] - share[pick]) ** 2 * on).sum()
                net.zero_grad()
                shown = -(lp[..., roll] * led[pick]).sum()
                follow = -(torch.gather(net.doubted(lp, c.steady), -1, advised[pick]).clamp(min=-12) * told[pick]).sum()
                turned = whither(net.doubted(lp, c.steady), stretch.before[pick], torch.where(watches[pick], advice[pick][..., 0], 255))[0].sum() if c.turns else follow * 0
                (c.own_gains * push + c.last_pull * away + pull * far - c.variety_runner * mixed + c.recite * recite + show * shown + hint * (follow + c.turns * turned)).backward()
                clipped = (((ratio - 1).abs() > c.clip) * on).sum()
                grads, s = self._together([w.grad if w.grad is not None else torch.zeros_like(w) for w in net.params], torch.stack((away, mixed, clipped, recite, far, follow)).detach().cpu().double().numpy(), float(on.sum()))
                with torch.no_grad():
                    self.adam["runner"].step(grads, lr)
                sums += s
                count += 1
        away, mixed, clipped, recite, far, follow = sums / max(1, count)
        heed = {"runner_off_the_tutor": follow * moments / words, "tutor_worth": c.tutor_worth * self._tutor(), "tutor_speaks": words / max(1, moments)} if words else {}
        return {**heed, "runner_away": away, "runner_far": far, "runner_variety": mixed, "runner_clipped": clipped, "runner_recite": recite, "runner_choices": int(mine.sum()) * self.crew.size}

    def learn(self, rolls: list[Rollout]) -> dict[str, float]:
        c = self.c
        done = min(1.0, self.played / c.decisions)
        fade = 1 - (1 - c.lr_end) * done
        j = self._judge(rolls)
        log = self._learn_judge(j, c.lr_judge * fade)
        if self.update < c.warm:
            return log
        turn = c.pick == "turns" and len(c.learn) == 2
        sides = [c.learn[((self.update - c.warm) // c.turn) % 2]] if turn else list(c.learn)
        if "runner" in sides:
            log |= self._learn_runner(rolls, j["runner"], c.lr_runner * fade)
        if "guards" in sides:
            first, asks = 0, []
            for r in rolls:
                asks += [{**a, "gain": j["guards"][a["t"], first + a["env"]]} for a in r.asks]
                first += r.on.shape[1]
            log |= self._learn_guards(Lesson(asks, self.nets.legs.device), c.lr_guards * fade)
        for side in sides:
            for mean, now in zip(self.mean[side], self.live[side].get(), strict=True):
                mean += (1 - c.average) * (now - mean)
        if (self.update + 1) % c.keep_every == 0:
            draw = np.random.default_rng((c.seed, 77, self.update))  # the same draw in every process
            for side in c.learn:
                old = self.nights.old[side]
                old.append(self.update + 1)
                self.nets.seat(side, f"old:{self.update + 1}", self.mean[side])
                if len(old) > c.keep_old:  # thin out the middle, keep the first and the latest
                    self.leaving.append((side, f"old:{old.pop(1 + int(draw.integers(len(old) - 3)))}"))
        return log

    def _tidy(self) -> None:
        """Old notes and memories as the networks of now would have them; earlier selves who are not dealt again go once their last night is over."""

        for benches in self.table.benches:
            for bench in benches.values():
                bench.player.reread()
        for minds in self.table.minds:
            minds.reread(self.live["guards"])
        busy = {(side, night["runner" if side == "runner" else "team"]) for nights in (*self.table.playing, *self.table.waiting) for night in nights if night for side in WORTH}
        for side, name in list(self.leaving):
            if (side, name) not in busy:
                self.leaving.remove((side, name))
                self.nets.seats.pop((side, name), None)
                if side == "runner":
                    for benches in self.table.benches:
                        benches.pop(name, None)

    # ------------------------------------------------------------ the run
    def run(self, updates: int | None = None) -> None:
        c = self.c
        for name in (signal.SIGINT, signal.SIGTERM):
            signal.signal(name, lambda *_: setattr(self, "stopping", True))
        saved, last, first = time.monotonic(), self.update, self.update
        while self.played < c.decisions and (updates is None or self.update - first < updates):
            t0 = time.monotonic()
            self.math.busy(learning=False)
            rolls = self.play()
            self.math.busy(learning=True)
            t1 = time.monotonic()
            log = self.learn(rolls)
            self._tidy()
            t2 = time.monotonic()
            self.update += 1
            self.seconds["play"] += t1 - t0
            self.seconds["learn"] += t2 - t1
            row = {"update": self.update, "played": self.played, "minutes": round(sum(self.seconds.values()) / 60, 2), "play": round(t1 - t0, 2), "learn": round(t2 - t1, 2), **{k: str(v) for k, v in self.scores.items()}, **{k: round(float(v), 4) for k, v in log.items()}}
            stop = self.out / "STOP"
            if not self.crew.rank:
                with (self.out / "progress.jsonl").open("a") as file:
                    file.write(json.dumps(row) + "\n")
                if self.update % 10 == 0:
                    print(json.dumps(row), flush=True)
                if stop.exists():
                    self.stopping = True
                    stop.unlink()
            wants = self.crew.all((self.stopping, time.monotonic() - saved > c.save_minutes * 60))
            self.stopping = any(w[0] for w in wants)
            if self.stopping or wants[0][1]:
                self.save()
                saved, last = time.monotonic(), self.update
            if self.stopping:
                if not self.crew.rank:
                    print(f"stopped and saved after {self.played} decisions; the same command with --resume goes on", flush=True)
                break
        if last != self.update:
            self.save()

    # ------------------------------------------------------------ keeping
    def _files(self) -> dict[str, Path]:
        r = self.crew.rank
        return {"own": self.out / f"process-{r}.npz", "games": self.out / f"process-{r}.json.gz", **({} if r else {"nets": self.out / "state.npz", "state": self.out / "state.json"})}

    def save(self) -> None:
        """The networks once, and for every process its own nights, memories and dice."""

        c, files = self.c, self._files()
        part = lambda key: files[key].with_name(files[key].name + ".part")  # noqa: E731

        def pack(groups: dict[str, list[np.ndarray]], key: str) -> None:
            with part(key).open("wb") as file:
                np.savez(file, **{f"{name}/{i}": v for name, values in groups.items() for i, v in enumerate(values)})

        own = {"memory": self.memory.get(), "home": [h.cpu().numpy() for h in self.home_moods]} | {f"minds/{i}": minds.keep() for i, minds in enumerate(self.table.minds)}
        benches: list[dict[str, Any]] = []
        for i, seats in enumerate(self.table.benches):
            benches.append({})
            for name, bench in seats.items():
                kept = bench.keep()
                benches[i][name] = list(kept["seats"])
                own[f"bench/{i}/{name}"] = [kept["at"], kept["free"], *kept["seats"].values()]
        pack(own, "own")
        mine = {"rng": self.rng.bit_generator.state, "nights": self.nights.get(), "waiting": self.table.waiting, "playing": self.table.playing, "benches": benches, "leaving": self.leaving, "games": [w.ask("keep") for w in self.table.workers]}
        part("games").write_bytes(gzip.compress(json.dumps(mine).encode(), 3))
        if not self.crew.rank:
            nets = {f"seat/{side}/{name}": net.get() for (side, name), net in self.nets.seats.items()}
            nets |= {f"mean/{side}": self.mean[side] for side in WORTH} | {f"adam/{side}": self.adam[side].get() for side in WORTH}
            pack(nets | {"judge": self.judge.get(), "adam/judge": self.judge_adam.get()}, "nets")
            part("state").write_text(json.dumps({"update": self.update, "played": self.played, "ranks": self.crew.size, "seconds": self.seconds, "scores": {k: list(v.last) for k, v in self.scores.items()}}))
        self.crew.all(None)  # everybody has written; now the new files take the place of the old ones
        for key in files:
            part(key).replace(files[key])
        self.crew.all(None)
        if not self.crew.rank:
            for side in c.learn:
                self.nets.write(side, self.out / f"{side}.npz", self.mean[side], played=self.played, pick=c.pick, **({"steady": c.steady} if side == "runner" else {}))
            write_weights(self.out / "judge.npz", self.judge.get(), columns=columns(self.schema["whole_layout"]) + list(CASTS))

    def load(self) -> None:
        state = json.loads((self.out / "state.json").read_text())
        if state["ranks"] != self.crew.size:
            raise ValueError(f"this run was made by {state['ranks']} processes: go on with --ranks {state['ranks']}")
        files = self._files()

        def unpack(path: Path) -> dict[str, list[np.ndarray]]:
            groups: dict[str, dict[int, np.ndarray]] = {}
            with np.load(path) as data:
                for key in data.files:
                    name, i = key.rsplit("/", 1)
                    groups.setdefault(name, {})[int(i)] = data[key]
            return {name: [v[i] for i in range(len(v))] for name, v in groups.items()}

        get, own = unpack(self.out / "state.npz"), unpack(files["own"])
        for name, values in get.items():
            if name.startswith("seat/"):
                _, side, who = name.split("/", 2)
                if (side, who) in self.nets.seats:
                    self.nets.seats[side, who].set(values)
                else:
                    self.nets.seat(side, who, values)
        for side in WORTH:
            kept, now = [v.copy() for v in get[f"mean/{side}"]], self.live[side].get()
            self.mean[side] = kept + now[len(kept) :]  # runs from before Dec 25 kept no average of the guards' memory
            self.adam[side].set(get[f"adam/{side}"])
        self.judge.set(get["judge"])
        self.judge_adam.set(get["adam/judge"])
        self.memory.set(own["memory"])
        if "home" in own:
            self.home_moods = [torch.from_numpy(h).to(x.device) for h, x in zip(own["home"], self.home_moods, strict=True)]
        self.update, self.played, self.seconds = state["update"], state["played"], state["seconds"]
        for k, v in state["scores"].items():
            self.scores[k].last.extend(v)
        mine = json.loads(gzip.decompress(files["games"].read_bytes()))
        self.rng.bit_generator.state = mine["rng"]
        self.nights.set(mine["nights"])
        self.table.waiting, self.table.playing = mine["waiting"], mine["playing"]
        self.leaving = [tuple(x) for x in mine["leaving"]]
        for i, seats in enumerate(mine["benches"]):
            for name, fields_ in seats.items():
                at, free, *values = own[f"bench/{i}/{name}"]
                self.table.bench(i, name).load({"at": at, "free": free, "seats": dict(zip(fields_, values))})
        for i, minds in enumerate(self.table.minds):
            minds.load(own[f"minds/{i}"])
        for w, g in zip(self.table.workers, mine["games"]):
            w.send_load(g)
        for w in self.table.workers:
            w.receive()
        for benches in self.table.benches:
            for bench in benches.values():
                bench.player.reread()
        # the log goes back to where the save was, so nothing is counted twice
        for name in () if self.crew.rank else ("progress.jsonl", "nights.jsonl"):
            path = self.out / name
            if path.exists():
                path.write_text("".join(line + "\n" for line in path.read_text().splitlines() if json.loads(line)["update"] < self.update + (name == "progress.jsonl")))

    def close(self) -> None:
        self.table.close()


def config_from(path: str | Path) -> Config:
    data = json.loads(Path(path).read_text())
    known = {f.name for f in fields(Config)}
    return Config(**{k: tuple(v) if isinstance(v, list) else v for k, v in data.items() if k in known})


def _go(crew: Crew, c: Config, resume: bool, updates: int | None) -> None:
    trainer = Trainer(c, resume, crew)
    try:
        trainer.run(updates)
    finally:
        trainer.close()


def run(c: Config, resume: bool = False, updates: int | None = None) -> None:
    together(_go, (c, resume, updates), c.ranks or (1 if c.device != "numpy" else max(1, min(c.workers, os.cpu_count() or 1))))
