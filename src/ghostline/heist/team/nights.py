"""Who plays whom, and in which building.

A cast is a pair of names. ``live`` is the side that is learning now, ``old:7``
an earlier self, ``start`` the network this run began with, ``led`` the learning
runner with a tutor's hands on its own, and any other name a scripted player of
``heist/rl/team/players.js``. Networks are played by Python, so to the game they
are all player number 0.
"""

from __future__ import annotations

from collections import deque
from dataclasses import dataclass, field
from typing import Any

import numpy as np

SEEDS = {"train": 1_000_000, "check": 100_000, "final": 500_000}  # ranges that never meet

NETWORKS = ("live", "start", "led", "old:", "file:")


def played_by_python(name: str) -> bool:
    return name.startswith(NETWORKS)


@dataclass
class Plan:
    """The mix of nights a run is made of. ``choose`` picks opponents and buildings by how much there is left to learn from them."""

    runners: tuple[str, ...] = ("skilled", "expert", "start")  # outsiders the guards also meet
    teams: tuple[str, ...] = ("script", "random", "search")  # outsiders the runner also meets
    outside: float = 0.24  # share of nights against somebody who does not learn, split evenly between the sides
    plain: float = 0.5  # of the nights the runner meets a scripted team, how many are the game's own guards, whom a player meets first
    led: float = 0.0  # share of all nights in which the tutor presses the learning runner's buttons, a third of them against the game's own guards
    learn: tuple[str, ...] = ("runner", "guards")
    difficulty: tuple[float, float] = (2.0, 6.0)
    quiet: float = 0.0  # share of buildings with nobody in them: the long nights in which a runner has only its memory to go by
    fresh: float = 0.3  # share of nights in a building nobody has seen yet
    recent: int = 32  # buildings each worker keeps going back to
    choose: bool = False
    first_seed: int = SEEDS["train"]


@dataclass
class Record:
    """A fading count of results."""

    n: float = 0.0
    won: float = 0.0

    def add(self, won: float, memory: float = 0.97) -> None:
        self.n, self.won = self.n * memory + 1, self.won * memory + won

    @property
    def rate(self) -> float:
        return (self.won + 1) / (self.n + 2)


@dataclass
class Nights:
    plan: Plan
    workers: int
    rng: np.random.Generator
    old: dict[str, list[int]] = field(default_factory=lambda: {"runner": [], "guards": []})
    count: int = 0
    rank: int = 0  # of ``ranks`` processes that deal at the same time and never the same night
    ranks: int = 1
    tables: dict[str, Record] = field(default_factory=dict)
    buildings: list[dict[str, dict[str, Any]]] = field(default_factory=list)

    def __post_init__(self) -> None:
        self.buildings = self.buildings or [{} for _ in range(self.workers)]

    # ------------------------------------------------------------ who
    def _outsider(self, side: str) -> str:
        names = list(self.plan.runners if side == "runner" else self.plan.teams)
        old = [f"old:{k}" for k in self.old[side]]
        if not self.plan.choose:
            pick = old if old and (not names or self.rng.random() < 0.5) else names
            if pick is names and side == "guards" and "script" in names and self.rng.random() < self.plan.plain:
                return "script"
            return pick[int(self.rng.integers(len(pick)))]
        everyone = names + old  # the ones that still beat the learner come up more often
        weight = np.array([1 - self.tables.get(f"{side}|{n}", Record()).rate + 0.05 for n in everyone])
        weight /= weight.sum()
        return everyone[int(self.rng.choice(len(everyone), p=weight))]

    def _cast(self) -> tuple[str, str]:
        learn = self.plan.learn
        if self.plan.led and self.rng.random() < self.plan.led:
            return "led", "live" if "guards" in learn and self.rng.random() < 2 / 3 else "script"
        if learn == ("runner",):
            return "live", self._outsider("guards")
        if learn == ("guards",):
            return self._outsider("runner"), "live"
        u = self.rng.random()
        if u < self.plan.outside / 2:
            return "live", self._outsider("guards")
        if u < self.plan.outside:
            return self._outsider("runner"), "live"
        return "live", "live"

    # ------------------------------------------------------------ where
    def _building(self, worker: int, seed: int) -> dict[str, Any]:
        known, plan = self.buildings[worker], self.plan
        if len(known) < 4 or self.rng.random() < plan.fresh:
            low, high = plan.difficulty
            place = {"seed": seed, "difficulty": round(float(self.rng.uniform(low, high)), 3), "n": 0.0, "won": 0.0}
            if plan.quiet and self.rng.random() < plan.quiet:
                place |= {"quiet": True, "difficulty": max(1.0, place["difficulty"])}
            if len(known) >= plan.recent:
                keys = list(known)
                # out goes the oldest, or the one with least left to teach
                known.pop(min(keys, key=lambda k: self._worth(known[k])) if plan.choose else keys[0])
            known[str(seed)] = place
            return place
        places = list(known.values())
        if not plan.choose:
            return places[int(self.rng.integers(len(places)))]
        weight = np.array([self._worth(p) for p in places])
        weight = 0.85 * weight / weight.sum() + 0.15 / len(places)
        return places[int(self.rng.choice(len(places), p=weight / weight.sum()))]

    @staticmethod
    def _worth(place: dict[str, Any]) -> float:
        p = (place["won"] + 1) / (place["n"] + 2)
        return p * (1 - p)

    def deal(self, worker: int, n: int) -> list[dict[str, Any]]:
        out = []
        for _ in range(n):
            seed = self.plan.first_seed + self.count * self.ranks + self.rank
            self.count += 1
            place, (runner, team) = self._building(worker, seed), self._cast()
            rung = 3 if place.get("quiet") else 3 + place["difficulty"]
            out.append({"id": seed, "runner": runner, "team": team, "setup": {"rung": rung, "seed": seed, "building": {"seed": place["seed"], "difficulty": place["difficulty"]}}})
        return out

    @staticmethod
    def for_game(night: dict[str, Any]) -> dict[str, Any]:
        return {**night, **{k: 0 for k in ("runner", "team") if played_by_python(night[k])}}

    def result(self, worker: int, night: dict[str, Any], outcome: str) -> None:
        away = float(outcome == "escaped")
        place = self.buildings[worker].get(str(night["setup"]["building"]["seed"]))
        if place:
            place["n"], place["won"] = place["n"] * 0.9 + 1, place["won"] * 0.9 + away

    def met(self, runner: str, team: str, outcome: str) -> None:
        """How the ones who learn do against each outsider."""

        away = float(outcome == "escaped")
        if runner == "live" and team != "live":
            self.tables.setdefault(f"guards|{team}", Record()).add(away)
        if team == "live" and runner != "live":
            self.tables.setdefault(f"runner|{runner}", Record()).add(1 - away)

    # ------------------------------------------------------------ keeping
    def get(self) -> dict[str, Any]:
        return {"old": self.old, "count": self.count, "tables": {k: [r.n, r.won] for k, r in self.tables.items()}, "buildings": self.buildings}

    def set(self, saved: dict[str, Any]) -> None:
        self.old, self.count, self.buildings = saved["old"], saved["count"], saved["buildings"]
        self.tables = {k: Record(*v) for k, v in saved["tables"].items()}


class Score:
    """Recent endings of one kind of night, for the log."""

    def __init__(self, keep: int = 200):
        self.last: deque[str] = deque(maxlen=keep)

    def __str__(self) -> str:
        n = max(1, len(self.last))
        return "/".join(f"{100 * sum(o == e for o in self.last) / n:.0f}" for e in ("escaped", "caught", "timeout"))
