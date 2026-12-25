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

from .nights import SEEDS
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
        out[pair] = {"nights": n, **{k: v / n for k, v in share.items()}, "escaped_range": wilson(share["escaped"], n), "caught_range": wilson(share["caught"], n), "seconds": float(np.mean([d["seconds"] for d in g])), "life": life, "orders": (asks / max(1, asks.sum())).round(4).tolist(), "watch": watch(life, float(np.mean([d["seconds"] for d in g]))), "stealth": stealth(g), "tools": tools(g)}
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


def stealth(g: list[dict[str, Any]]) -> dict[str, float]:
    """How well a runner stayed out of sight."""

    total = lambda k: float(sum(d["life"][k] for d in g))  # noqa: E731
    seconds = max(1e-6, sum(d["seconds"] for d in g))
    return {
        "made_out": (total("spotted") + total("screamed") + total("on_camera")) / len(g),  # times a heist a guard, somebody of the staff or a camera was sure of the runner
        "out_of_sight": 1 - total("watched") / seconds,  # share of the time in which nobody at all had it in sight
        "hunted": total("hunted") / seconds,  # share of the time with a guard after it
        "longest_out_of_sight": total("longest_unseen") / len(g),  # seconds, from alarm to alarm
        "ghost": sum(d["outcome"] == "escaped" and d["life"]["clean"] > 0 for d in g) / len(g),  # share of all heists: got away and was never made out
        "hides": total("hides") / len(g),  # times a heist it climbed into a locker
        "pulled_out": total("hauled") / len(g),  # times somebody who knew it was in there had it out
    }


def tools(g: list[dict[str, Any]]) -> dict[str, tuple[float, float]]:
    """For every tool and weapon: uses a heist, and the share of them that were good for something."""

    total = lambda *ks: float(sum(d["life"][k] for d in g for k in ks))  # noqa: E731
    rows = {k: (total(k), total(f"{k}_worked")) for k in ("coins", "ringers", "slams", "pulses", "smokes", "glues", "shots")}
    rows["blows"] = (total("strikes") - total("shots", "slams"), total("met", "floored") - total("shots_worked"))  # threw a guard off balance, or put one on the floor
    rows["rolls"] = (total("dashes"), total("slips"))  # went through a blow
    rows["takedowns"] = (total("takedowns"), total("quiet_outs"))  # with no alarm on and nobody after it
    rows["weapons taken"] = (total("disarms"), total("disarms"))  # off a guard it had put to sleep
    return {k: (used / len(g), min(1.0, max(0.0, good / used)) if used else 0.0) for k, (used, good) in rows.items()}


def quiet_table(table: dict[tuple[str, str], dict[str, Any]], names: dict[str, str] | None = None) -> str:
    """Stealth, and each tool as uses a heist and the share of them that worked, as two Markdown tables."""

    call = lambda n: (names or {}).get(n, n)  # noqa: E731
    lines = ["| runner x team | made out, times a heist | in nobody's sight | hunted | longest unseen | away and never made out | hid, times a heist | pulled out |", "|---|---|---|---|---|---|---|---|"]
    lines += [f"| {call(r)} x {call(t)} | {s['made_out']:.1f} | {100 * s['out_of_sight']:.0f}% | {100 * s['hunted']:.0f}% | {s['longest_out_of_sight']:.0f} s | {100 * s['ghost']:.0f}% | {s['hides']:.1f} | {s['pulled_out']:.2f} |" for (r, t), c in table.items() for s in [c["stealth"]]]
    kinds = list(next(iter(table.values()))["tools"]) if table else []
    lines += ["", "| runner x team | " + " | ".join(kinds) + " |", "|---|" + "---|" * len(kinds)]
    lines += [f"| {call(r)} x {call(t)} | " + " | ".join(f"{used:.1f} ({100 * good:.0f}%)" for used, good in c["tools"].values()) + " |" for (r, t), c in table.items()]
    return "\n".join(lines)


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
