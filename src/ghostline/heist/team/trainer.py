"""Both sides learn from the same nights.

One update: every worker plays ``horizon`` tenths of a second, then the judge
says how each night was likely to end at every moment, and whoever's choices made
that better or worse than expected is pushed the same way. The three picks differ
in one thing each, so that a comparison says something:

  turns   one side learns at a time, the other stands still, in blocks
  both    both sides learn from every night
  chosen  ``both``, with opponents and buildings picked by how much they still teach

Everything needed to go on is in ``state.npz``, ``state.json`` and
``games.json.gz``: a stopped run continues as if it had never stopped, nights in
progress included.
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

from . import bridge
from .nets import Adam, GuardNet, Judge, Math, RunnerNet, choice_gradient
from .nights import Nights, Plan, Record, Score, played_by_python

ENDS = Judge.ENDS
# What an ending is worth. A night that runs out of time is a loss for the runner and nothing for
# the guards, so standing on the exit until morning pays nobody.
WORTH = {"runner": np.array([1.0, -1.0, -1.0], np.float32), "guards": np.array([-1.0, 1.0, 0.0], np.float32)}
CASTS = ("runner live", "runner old", "runner script", "team live", "team old", "team script")


@dataclass
class Config:
    out: str = "runs/heist-team"
    pick: str = "both"  # turns, both or chosen
    decisions: float = 2e6  # tenths of a second played, over all nights
    envs: int = 128
    workers: int = os.cpu_count() or 4
    horizon: int = 128
    seed: int = 1
    device: str = "numpy"  # numpy, cpu (PyTorch) or cuda
    runner_from: str | None = None  # a saved runner; without one it starts from nothing
    guards_from: str | None = None
    judge_from: str | None = None
    against: str | None = None  # with learn = one side: a fixed opponent, a file or a scripted name. This is the exploiter
    learn: tuple[str, ...] = ("runner", "guards")
    difficulty: tuple[float, float] = (2.0, 6.0)
    outside: float = 0.24
    fresh: float = 0.3
    turn: int = 25  # updates before the sides swap, with pick = turns
    # learning
    lr_runner: float = 2.5e-4
    lr_guards: float = 1e-3
    lr_judge: float = 5e-4
    lr_end: float = 0.3  # share of the learning rate left at the end
    passes: int = 4
    passes_guards: int = 6  # a guard is asked once for every six buttons of the runner: go over it more often, in smaller steps
    judge_passes: int = 2
    replay: int = 120_000  # moments of finished nights the judge keeps going back to, with how they really ended
    replay_step: int = 8  # one moment in so many
    batch: int = 2048
    batch_guards: int = 512
    clip: float = 0.2
    keep_top: float = 0.5  # learn from the choices that mattered most, by the size of their advantage
    keep_top_guards: float = 1.0
    last_pull: float = 0.1
    anchor: float = 0.05  # pull towards where the run began, fading as 1 / n^0.3
    variety_runner: float = 0.003
    variety_guards: float = 0.01
    look_runner: float = 0.97  # credit fades with this per tenth of a second
    look_guards: float = 0.99
    look_judge: float = 0.985
    average: float = 0.98  # what is kept and scored is a running average with this memory per update
    warm: int = 8  # updates in which only the judge learns
    keep_every: int = 40  # updates between two old selves
    keep_old: int = 10
    save_minutes: float = 10.0
    # what is nice to watch, small beside winning (which is worth 2)
    style_runner: dict[str, float] = field(default_factory=lambda: {"idle": -0.002, "in hiding": -0.0005, "blows slipped": 0.02, "tools used": 0.005})
    style_guards: dict[str, float] = field(default_factory=lambda: {"guards standing": -0.0004, "guards camping": -0.0008, "both sides": 0.002, "in a chase": 0.0002})
    style_look: float = 0.99


def load_released_runner(source: Path) -> list[np.ndarray]:
    """The trained single agent, from the small file the game ships (``heist/rl/brain.js``)."""

    import base64

    text = source.read_text()
    data = json.loads(text[text.index("{") : text.rindex("}") + 1])
    out = []
    for layer in data["layers"]:
        raw = lambda key: base64.b64decode(layer[key])  # noqa: E731, B023
        if "f16" in layer:
            out.append(np.frombuffer(raw("f16"), "<f2").astype(np.float32).reshape(layer["shape"]))
        else:
            out.append(np.frombuffer(raw("i8"), "<i1").astype(np.float32).reshape(layer["shape"]) * np.frombuffer(raw("scale"), "<f4")[:, None])
    return out


def read_weights(path: str | Path) -> tuple[list[np.ndarray], dict[str, Any]]:
    path = Path(path)
    if path.suffix == ".js":
        return load_released_runner(path), {}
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

    def __init__(self, math: Math, schema: dict[str, Any]):
        self.math, self.schema = math, schema
        self.names = {"runner": columns(schema["layout"]), "ctx": list(schema["ctx_names"]), "row": list(schema["row_names"])}
        self.seats: dict[tuple[str, str], Any] = {}

    def fresh(self, side: str, seed: int = 0, like: list[np.ndarray] | None = None) -> Any:
        """A new network, or one with room for the weights ``like``."""

        s = self.schema
        if side == "runner":
            return RunnerNet(self.math, s["obs"], s["actions"], [w.shape[1] for w in like[:-2:2]] if like else (384, 384), seed)
        wide, deep = (like[0].shape[1], like[4].shape[1]) if like else (128, 96)
        return GuardNet(self.math, s["ctx"], s["row"], wide, deep, seed)

    def read(self, side: str, path: str | Path) -> list[np.ndarray]:
        weights, meta = read_weights(path)
        if side == "runner":
            return grown(weights, meta.get("columns"), self.names["runner"])
        weights = grown(weights, meta.get("ctx"), self.names["ctx"])
        return [*weights[:4], *grown(weights[4:], meta.get("row"), self.names["row"])]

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


class Table:
    """The workers and who sits where. It plays; it does not learn."""

    def __init__(self, envs: int, workers: int, networks_seed: int = 0, math: Math | None = None, **options: Any):
        self.workers = bridge.workers(envs, workers, **options)
        self.schema = self.workers[0].schema
        self.math = math or Math("numpy")
        self.nets = Networks(self.math, self.schema)
        self.cuts = np.cumsum((0, *self.schema["actions"])).tolist()
        self.waiting: list[list[dict[str, Any]]] = [[] for _ in self.workers]
        self.playing: list[list[dict[str, Any] | None]] = [[None] * w.n for w in self.workers]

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

    def think(self, i: int, rng: np.random.Generator, sample: bool = True) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
        """Buttons for every runner and an answer for every guard who was asked, with their log-probabilities."""

        w, seats, s = self.workers[i], self.playing[i], self.schema
        pads, answers = np.zeros((w.n, 3), np.uint8), np.zeros(w.n, np.uint8)
        lp_pads, lp_answers = np.zeros((w.n, s["mask"]), np.float32), np.zeros((len(w.who), s["rows"]), np.float32)
        noise = rng.gumbel(size=lp_pads.shape).astype(np.float32) if sample else 0.0
        groups: dict[str, list[int]] = {}
        for env in np.flatnonzero(w.status & bridge.RUNS):
            groups.setdefault(seats[env]["runner"], []).append(int(env))
        for name, envs in groups.items():
            lp, _ = self.nets.seat("runner", name).forward(self.math.take(w.obs[envs]), self.math.take(w.mask[envs].astype(np.float32)))
            lp_pads[envs] = self.math.give(lp)
        for h, (a, b) in enumerate(zip(self.cuts, self.cuts[1:])):
            pads[:, h] = (lp_pads + noise)[:, a:b].argmax(1)
        if len(w.who):
            noise = rng.gumbel(size=lp_answers.shape).astype(np.float32) if sample else 0.0
            groups = {}
            for k, env in enumerate(w.who):
                groups.setdefault(seats[env]["team"], []).append(k)
            for name, ks in groups.items():
                lp, _ = self.nets.seat("guards", name).forward(self.math.take(w.ctx[ks]), self.math.take(w.rows[ks]), self.math.take(w.can[ks].astype(np.float32)))
                lp_answers[ks] = self.math.give(lp)
            answers[w.who] = (lp_answers + noise).argmax(1)
        return pads, answers, lp_pads, lp_answers


class Rollout:
    """What one worker's nights looked like over a horizon."""

    def __init__(self, t: int, w: bridge.Worker):
        s, n = w.schema, w.n
        self.obs, self.mask = np.zeros((t, n, s["obs"]), np.float32), np.zeros((t, n, s["mask"]), np.uint8)
        self.whole, self.cast = np.zeros((t + 1, n, s["whole"]), np.float32), np.zeros((t + 1, n, len(CASTS)), np.float32)
        self.signals, self.end = np.zeros((t, n, len(s["signals"])), np.float32), np.full((t, n), -1, np.int8)
        self.on, self.learns = np.zeros((t + 1, n), bool), np.zeros((t, n), bool)  # a night is being played; the runner in it is learning
        self.pads, self.lp = np.zeros((t, n, 3), np.uint8), np.zeros((t, n, s["mask"]), np.float32)
        self.asks: list[tuple[Any, ...]] = []  # (t, envs, ctx, rows, can, picked, lp)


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
    def __init__(self, config: Config, resume: bool = False):
        self.c = c = config
        self.out = Path(c.out)
        self.out.mkdir(parents=True, exist_ok=True)
        self.math = Math(c.device)
        self.rng = np.random.default_rng(c.seed)
        self.table = Table(c.envs, c.workers, math=self.math)
        self.schema, self.nets = self.table.schema, self.table.nets
        base = {"runner": c.runner_from, "guards": c.guards_from}
        self.live, self.adam, self.anchor, self.mean = {}, {}, {}, {}
        for i, side in enumerate(("runner", "guards")):
            weights = self.nets.read(side, base[side]) if base[side] else self.nets.fresh(side, seed=c.seed * 10 + i).get()
            self.live[side] = self.nets.seat(side, "live", weights)
            self.anchor[side] = self.nets.seat(side, "start", weights)
            self.adam[side], self.mean[side] = Adam(self.live[side]), [w.copy() for w in weights]
        self.judge = Judge(self.math, self.schema["whole"] + len(CASTS), seed=c.seed * 10 + 5)
        if c.judge_from:
            weights, meta = read_weights(c.judge_from)
            self.judge.set(grown(weights, meta.get("columns"), columns(self.schema["whole_layout"]) + list(CASTS)))
        self.judge_adam = Adam(self.judge)
        self.memory = Memory(c.replay, self.schema["whole"] + len(CASTS), c.envs)
        plan = Plan(learn=tuple(c.learn), outside=c.outside, fresh=c.fresh, difficulty=tuple(c.difficulty), choose=c.pick == "chosen")
        if not c.runner_from:
            plan.runners = tuple(n for n in plan.runners if n != "start")
        if c.against:
            plan.runners = plan.teams = (c.against,)
        self.plan = plan
        self.nights = Nights(plan, len(self.table.workers), self.rng)
        names = self.schema["signals"]
        self.style = np.zeros((len(names), 2), np.float32)
        for k, part in enumerate((c.style_runner, c.style_guards)):
            for name, value in part.items():
                self.style[names.index(name), k] = value
        self.update = self.played = 0
        self.seconds = {"play": 0.0, "learn": 0.0}
        self.scores = {k: Score() for k in ("both", "runner", "guards")}
        self.stopping = False
        if resume and (self.out / "state.json").exists():
            self.load()
        else:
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
                x[k + (0 if name == "live" else 1 if played_by_python(name) else 2)] = 1
        return x

    def play(self) -> list[Rollout]:
        c, table = self.c, self.table
        rolls = [Rollout(c.horizon, w) for w in table.workers]
        casts = [np.stack([self._cast(n) for n in seats]) for seats in table.playing]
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
                pads, answers, lp_pads, lp_answers = table.think(i, self.rng)
                w.send_step(pads, answers)
                r.obs[t], r.mask[t], r.pads[t], r.lp[t] = w.obs, w.mask, pads, lp_pads
                r.learns[t] = [n is not None and n["runner"] == "live" for n in seats]
                ks = [k for k, env in enumerate(w.who) if seats[env]["team"] == "live"]
                if ks:
                    r.asks.append((t, w.who[ks].astype(np.int64), w.ctx[ks], w.rows[ks], w.can[ks], answers[w.who[ks]].astype(np.int64), lp_answers[ks]))
        self.played += int(sum(r.on[:-1].sum() for r in rolls))
        # deal the next nights now, and let the workers draw their buildings while the networks learn
        for i, w in enumerate(table.workers):
            short = self._spare(w) - len(table.waiting[i])
            empty = sum(n is None for n in table.playing[i])
            if short > 0 or empty:
                nights = self.nights.deal(i, max(short, 0) + empty)
                table.add(i, nights)
                if empty:
                    w.start()
                    table.follow(i)
                w.stock([Nights.for_game(n)["setup"] for n in nights])
        return rolls

    def _ended(self, i: int, night: dict[str, Any], e: dict[str, Any]) -> None:
        self.nights.result(i, night, e["outcome"])
        kind = "both" if night["runner"] == night["team"] == "live" else "runner" if night["runner"] == "live" else "guards"
        self.scores[kind].last.append(e["outcome"])
        row = {"update": self.update, "runner": night["runner"], "team": night["team"], **{k: e[k] for k in ("outcome", "difficulty", "seed", "length", "life")}, "orders": e["orders"]}
        with (self.out / "nights.jsonl").open("a") as file:
            file.write(json.dumps(row) + "\n")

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
        again = c.batch // 2 if self.memory.n > c.batch * 4 else 0  # a third of every batch is remembered
        live = np.flatnonzero(j["on"].reshape(-1))
        sums = np.zeros(2)
        count = 0
        for _ in range(c.judge_passes):
            order = self.rng.permutation(live)[: len(live) // 2]  # neighbours in time are nearly the same: half of them is plenty
            for at in range(0, len(order) - c.batch // 2, c.batch):
                pick = order[at : at + c.batch]
                xs, wants, styles, counts = x[pick], target[pick], style[pick], np.ones((len(pick), 1), np.float32)
                if again:
                    old_x, old_end = self.memory.draw(self.rng, again)
                    xs, wants = np.concatenate([xs, old_x]), np.concatenate([wants, old_end])
                    styles, counts = np.concatenate([styles, np.zeros((again, style.shape[1]), np.float32)]), np.concatenate([counts, np.zeros((again, 1), np.float32)])

                def job(part: slice) -> tuple[list[Any], np.ndarray]:
                    out, kept = self.judge.forward(m.take(xs[part]))
                    want, extra, new = m.take(wants[part]), m.take(styles[part]), m.take(counts[part])
                    grad, off = m.zeros(out), (out[:, 3:] - extra) * new
                    grad[:, :3], grad[:, 3:] = (m.exp(out[:, :3]) - want) / len(xs), off / len(pick)
                    miss = -(want * out[:, :3] * new).sum() / len(pick), (off**2).sum() / len(pick)
                    return self.judge.backward(kept, grad), np.array([float(v) for v in miss])

                grads, s = m.spread(job, len(xs))
                self.judge_adam.step(grads, lr)
                sums += s
                count += 1
        sums /= max(1, count)
        on = j["on"]
        spread = j["target"][on].var(0).sum()
        return {"judge_miss": sums[0], "style_miss": sums[1], "judge_explains": float(1 - ((j["target"] - j["chance"])[on] ** 2).sum(-1).mean() / max(spread, 1e-6))}

    # ------------------------------------------------------------ learning
    @staticmethod
    def _best(gain: np.ndarray, share: float) -> tuple[np.ndarray, np.ndarray]:
        """Scaled advantages, and the choices that mattered most."""

        gain = np.clip((gain - gain.mean()) / (gain.std() + 1e-6), -6, 6)
        k = max(1, int(len(gain) * share))
        return gain, np.argpartition(-np.abs(gain), k - 1)[:k]

    def _learn_side(self, side: str, data: dict[str, np.ndarray], gain: np.ndarray, lr: float) -> dict[str, float]:
        """``data``: what was seen, what was allowed, what was picked (one column a head) and the log-probabilities at the time."""

        c, m, net = self.c, self.math, self.live[side]
        mine = side == "runner"
        passes, batch = (c.passes, c.batch) if mine else (c.passes_guards, c.batch_guards)
        gain, best = self._best(gain, c.keep_top if mine else c.keep_top_guards)
        heads = net.cuts if side == "runner" else [0, data["can"].shape[1]]
        pull = c.anchor / max(1, self.update - c.warm + 1) ** 0.3
        variety = c.variety_runner if side == "runner" else c.variety_guards
        stats, count = np.zeros(4), 0

        def seen(net: Any, rows: np.ndarray) -> tuple[Any, Any]:
            can = m.take(data["can"][rows].astype(np.float32))
            return net.forward(m.take(data["obs"][rows]), can) if side == "runner" else net.forward(m.take(data["ctx"][rows]), m.take(data["rows"][rows]), can)

        anchor = np.zeros_like(data["lp"])
        anchor[best] = m.each(lambda part: m.give(seen(self.anchor[side], best[part])[0]), len(best))
        for _ in range(passes):
            order = self.rng.permutation(best)
            for at in range(0, max(1, len(order) - batch // 3), batch):
                pick = order[at : at + batch]

                def job(part: slice) -> tuple[list[Any], np.ndarray]:
                    rows = pick[part]
                    lp, kept = seen(net, rows)
                    can, old, home = m.take(data["can"][rows].astype(np.float32)), m.take(data["lp"][rows]), m.take(anchor[rows])
                    chosen = np.zeros((len(rows), data["can"].shape[1]), np.float32)
                    for h, a in enumerate(heads[:-1]):
                        chosen[np.arange(len(rows)), a + data["picked"][rows, h]] = 1
                    chosen, g = m.take(chosen), m.take(gain[rows])
                    ratio = m.exp(((lp - old) * chosen).sum(-1))
                    inside = m.real(((g > 0) & (ratio < 1 + c.clip)) | ((g <= 0) & (ratio > 1 - c.clip)))
                    push, grad = -g * ratio * inside / len(pick), m.zeros(lp)
                    away = mixed = 0.0
                    for a, b in zip(heads, heads[1:]):
                        grad[:, a:b], d, v = choice_gradient(m, lp[:, a:b], old[:, a:b], home[:, a:b], chosen[:, a:b], push, can[:, a:b], c.last_pull / len(pick), pull / len(pick), variety / len(pick))
                        away, mixed = away + float(d.sum()), mixed + float(v.sum())
                    return net.backward(kept, grad), np.array([away, mixed, float((1 - inside).sum()), len(rows)], np.float64)

                grads, s = m.spread(job, len(pick))
                self.adam[side].step(grads, lr)
                stats += s
                count += 1
        for mean, now in zip(self.mean[side], net.get()):
            mean += (1 - c.average) * (now - mean)
        n = max(1.0, stats[3])
        return {f"{side}_away": stats[0] / n, f"{side}_variety": stats[1] / n, f"{side}_clipped": stats[2] / n, f"{side}_choices": len(gain)}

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
            learns = np.concatenate([r.learns for r in rolls], 1)
            cat = lambda name: np.concatenate([getattr(r, name) for r in rolls], 1)[learns]  # noqa: E731
            if learns.any():
                log |= self._learn_side("runner", {"obs": cat("obs"), "can": cat("mask"), "picked": cat("pads").astype(np.int64), "lp": cat("lp")}, j["runner"][learns], c.lr_runner * fade)
        if "guards" in sides:
            first, asks, gains = 0, [], []
            for r in rolls:
                for t, envs, *rest in r.asks:
                    asks.append(rest)
                    gains.append(j["guards"][t, first + envs])
                first += r.on.shape[1]
            if asks:
                ctx, rows, can, picked, lp = (np.concatenate(x) for x in zip(*asks))
                # someone with one thing to do had no choice to learn from
                real = can.sum(1) > 1
                log |= self._learn_side("guards", {"ctx": ctx[real], "rows": rows[real], "can": can[real], "picked": picked[real, None], "lp": lp[real]}, np.concatenate(gains)[real], c.lr_guards * fade)
        if (self.update + 1) % c.keep_every == 0:
            for side in c.learn:
                old = self.nights.old[side]
                old.append(self.update + 1)
                self.nets.seat(side, f"old:{self.update + 1}", self.mean[side])
                if len(old) > c.keep_old:  # thin out the middle, keep the first and the latest
                    self.nets.seats.pop((side, f"old:{old.pop(1 + int(self.rng.integers(len(old) - 3)))}"), None)
        return log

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
            t2 = time.monotonic()
            self.update += 1
            self.seconds["play"] += t1 - t0
            self.seconds["learn"] += t2 - t1
            row = {"update": self.update, "played": self.played, "minutes": round(sum(self.seconds.values()) / 60, 2), "play": round(t1 - t0, 2), "learn": round(t2 - t1, 2), **{k: str(v) for k, v in self.scores.items()}, **{k: round(float(v), 4) for k, v in log.items()}}
            with (self.out / "progress.jsonl").open("a") as file:
                file.write(json.dumps(row) + "\n")
            if self.update % 10 == 0:
                print(json.dumps(row), flush=True)
            if (self.out / "STOP").exists():
                self.stopping = True
                (self.out / "STOP").unlink()
            if self.stopping or time.monotonic() - saved > c.save_minutes * 60:
                self.save()
                saved, last = time.monotonic(), self.update
            if self.stopping:
                print(f"stopped and saved after {self.played} decisions; the same command with --resume goes on", flush=True)
                break
        if last != self.update:
            self.save()

    # ------------------------------------------------------------ keeping
    def save(self) -> None:
        arrays: dict[str, np.ndarray] = {}

        def put(name: str, values: list[np.ndarray]) -> None:
            arrays.update({f"{name}/{i}": v for i, v in enumerate(values)})

        for (side, name), net in self.nets.seats.items():
            put(f"seat/{side}/{name}", net.get())
        for side in WORTH:
            put(f"mean/{side}", self.mean[side])
            put(f"adam/{side}", self.adam[side].get())
        put("judge", self.judge.get())
        put("adam/judge", self.judge_adam.get())
        put("memory", self.memory.get())
        games = [w.ask("keep") for w in self.table.workers]
        state = {"update": self.update, "played": self.played, "seconds": self.seconds, "rng": self.rng.bit_generator.state, "nights": self.nights.get(), "waiting": self.table.waiting, "playing": self.table.playing, "scores": {k: list(v.last) for k, v in self.scores.items()}}
        with (self.out / "state.npz.part").open("wb") as file:
            np.savez(file, **arrays)
        (self.out / "games.json.gz.part").write_bytes(gzip.compress(json.dumps(games).encode(), 3))
        (self.out / "state.json.part").write_text(json.dumps(state))
        for name in ("state.npz", "games.json.gz", "state.json"):
            (self.out / f"{name}.part").replace(self.out / name)
        for side in self.c.learn:
            self.nets.write(side, self.out / f"{side}.npz", self.mean[side], played=self.played, pick=self.c.pick)
        self._write_judge()

    def _write_judge(self) -> None:
        write_weights(self.out / "judge.npz", self.judge.get(), columns=columns(self.schema["whole_layout"]) + list(CASTS))

    def load(self) -> None:
        state = json.loads((self.out / "state.json").read_text())
        with np.load(self.out / "state.npz") as data:
            groups: dict[str, dict[int, np.ndarray]] = {}
            for key in data.files:
                name, i = key.rsplit("/", 1)
                groups.setdefault(name, {})[int(i)] = data[key]
        get = {name: [v[i] for i in range(len(v))] for name, v in groups.items()}
        for name, values in get.items():
            if name.startswith("seat/"):
                _, side, who = name.split("/", 2)
                if (side, who) in self.nets.seats:
                    self.nets.seats[side, who].set(values)
                else:
                    self.nets.seat(side, who, values)
        for side in WORTH:
            self.mean[side] = [v.copy() for v in get[f"mean/{side}"]]
            self.adam[side].set(get[f"adam/{side}"])
        self.judge.set(get["judge"])
        self.judge_adam.set(get["adam/judge"])
        self.memory.set(get["memory"])
        self.update, self.played, self.seconds = state["update"], state["played"], state["seconds"]
        self.rng.bit_generator.state = state["rng"]
        self.nights.set(state["nights"])
        self.table.waiting, self.table.playing = state["waiting"], state["playing"]
        for k, v in state["scores"].items():
            self.scores[k].last.extend(v)
        games = json.loads(gzip.decompress((self.out / "games.json.gz").read_bytes()))
        for w, g in zip(self.table.workers, games):
            w.send_load(g)
        for w in self.table.workers:
            w.receive()
        # the log goes back to where the save was, so nothing is counted twice
        for name in ("progress.jsonl", "nights.jsonl"):
            path = self.out / name
            if path.exists():
                path.write_text("".join(line + "\n" for line in path.read_text().splitlines() if json.loads(line)["update"] < self.update + (name == "progress.jsonl")))

    def close(self) -> None:
        self.table.close()


def config_from(path: str | Path) -> Config:
    data = json.loads(Path(path).read_text())
    known = {f.name for f in fields(Config)}
    return Config(**{k: tuple(v) if isinstance(v, list) else v for k, v in data.items() if k in known})
