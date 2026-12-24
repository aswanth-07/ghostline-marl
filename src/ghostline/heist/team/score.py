"""Every runner against every team, on the same nights, and how those nights were to watch.

Nobody learns here. Each cell plays the same buildings and the same dice, so two
cells differ only in who plays. Margins are 95% intervals (Wilson for shares, and
for the difference of two cells a paired one, night by night).
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Iterable, Sequence

import numpy as np

from .nights import SEEDS, Nights
from .trainer import Table

LEVELS = (2.0, 3.0, 4.0, 5.0)


def nights(split: str, count: int, levels: Sequence[float] = LEVELS) -> list[dict[str, Any]]:
    """The same ``count`` nights for everybody, spread evenly over the levels."""

    return [{"rung": 3 + levels[i % len(levels)], "seed": SEEDS[split] + i} for i in range(count)]


def play(pairs: Iterable[tuple[str, str]], setups: Sequence[dict[str, Any]], envs: int = 128, workers: int | None = None, seed: int = 7, sample: bool = True, record: bool = False, say: Any = None) -> list[dict[str, Any]]:
    """Play every pair (runner, team) on every setup. Names as in ``nights.py``; ``file:PATH`` is a saved network."""

    import os

    pairs = list(pairs)
    todo = [{"id": k * 1_000_000 + i, "runner": a, "team": b, "setup": s} for i, s in enumerate(setups) for k, (a, b) in enumerate(pairs)]
    fast = sum(a.startswith("file:") for a, _ in pairs) * len(setups) >= 200  # making the runner's network fast takes a minute
    table = Table(envs, workers or os.cpu_count() or 1, fast=fast, judge=False, record=record)
    try:
        total, done = len(todo), []
        # one stream of chance per worker, so that the result does not depend on their speed
        rngs = [np.random.default_rng([seed, i]) for i in range(len(table.workers))]
        for i, w in enumerate(table.workers):
            table.add(i, todo[i :: len(table.workers)])
            w.start()
            table.follow(i)
        busy = list(range(len(table.workers)))
        for i in busy:
            pads, answers, *_ = table.think(i, rngs[i], sample)
            table.workers[i].send_step(pads, answers)
        while busy:
            for i in list(busy):
                w = table.workers[i]
                w.receive()
                for night, e in table.follow(i):
                    done.append({"night": night["id"] % 1_000_000, **{k: v for k, v in e.items() if k not in ("env", "id")}, "runner": night["runner"], "team": night["team"]})
                    if say and len(done) % 100 == 0:
                        say(f"{len(done)} of {total} nights")
                if all(n is None for n in table.playing[i]):
                    busy.remove(i)
                    continue
                pads, answers, *_ = table.think(i, rngs[i], sample)
                w.send_step(pads, answers)
        return done
    finally:
        table.close()


def wilson(k: float, n: int) -> tuple[float, float]:
    if n == 0:
        return 0.0, 1.0
    z, p = 1.96, k / n
    mid, half = (p + z * z / (2 * n)) / (1 + z * z / n), z * ((p * (1 - p) + z * z / (4 * n)) / n) ** 0.5 / (1 + z * z / n)
    return mid - half, mid + half


def cells(done: list[dict[str, Any]]) -> dict[tuple[str, str], dict[str, Any]]:
    """One line of numbers for each pair."""

    groups: dict[tuple[str, str], list[dict[str, Any]]] = {}
    for d in done:
        groups.setdefault((d["runner"], d["team"]), []).append(d)
    out = {}
    for pair, g in groups.items():
        n = len(g)
        share = {o: sum(d["outcome"] == o for d in g) for o in ("escaped", "caught", "timeout")}
        life = {k: float(np.mean([d["life"][k] for d in g])) for k in g[0]["life"]}
        asks = np.sum([d["orders"] for d in g], 0)
        out[pair] = {"nights": n, **{k: v / n for k, v in share.items()}, "escaped_range": wilson(share["escaped"], n), "caught_range": wilson(share["caught"], n), "seconds": float(np.mean([d["seconds"] for d in g])), "life": life, "orders": (asks / max(1, asks.sum())).round(4).tolist(), "watch": watch(life, float(np.mean([d["seconds"] for d in g])))}
    return out


def watch(life: dict[str, float], seconds: float) -> dict[str, float]:
    """A few plain measures of a night worth watching, per minute or as a share of the night."""

    m = max(1e-6, seconds / 60)
    alarm = max(1e-6, life["alarm"])
    return {
        "still": (life["hide"] + life["idle"]) / seconds,  # share of the night the runner did nothing
        "longest_still": life["stillest"],  # seconds
        "chase": life["chase"] / seconds,  # share of the night being chased
        "chases_a_minute": life["chases"] / m,
        "both_sides_a_minute": life["both_sides_moments"] / m,  # caught between two guards
        "clean_dodges_a_minute": life["slips"] / m,
        "close_calls_a_minute": life["close_calls"] / m,
        "standing": life["standing"] / alarm,  # share of the alarm the guards stood about
        "at_the_exit": life["camping"] / alarm,
    }


def paired(done: list[dict[str, Any]], a: tuple[str, str], b: tuple[str, str], ending: str = "escaped") -> tuple[float, float]:
    """How much more often ``ending`` came with ``a`` than with ``b`` on the same nights, and its margin."""

    get = lambda pair: {d["night"]: d["outcome"] == ending for d in done if (d["runner"], d["team"]) == pair}  # noqa: E731
    x, y = get(a), get(b)
    diff = np.array([float(x[k]) - float(y[k]) for k in x if k in y])
    return float(diff.mean()), float(1.96 * diff.std(ddof=1) / len(diff) ** 0.5)


def matrix(table: dict[tuple[str, str], dict[str, Any]], runners: Sequence[str], teams: Sequence[str], names: dict[str, str] | None = None) -> str:
    """Away / caught / out of time, in percent, as a Markdown table."""

    call = lambda n: (names or {}).get(n, n)  # noqa: E731
    lines = ["| runner \\ team | " + " | ".join(call(t) for t in teams) + " |", "|---|" + "---|" * len(teams)]
    for r in runners:
        row = [f"{100 * c['escaped']:.0f} / {100 * c['caught']:.0f} / {100 * c['timeout']:.0f}" if (c := table.get((r, t))) else "" for t in teams]
        lines.append(f"| {call(r)} | " + " | ".join(row) + " |")
    return "\n".join(lines)


def save(path: str | Path, done: list[dict[str, Any]]) -> None:
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    Path(path).write_text("".join(json.dumps(d) + "\n" for d in done))
