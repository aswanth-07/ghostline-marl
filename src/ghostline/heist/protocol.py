"""How agents are scored, so two numbers can be compared.

Buildings come from seeds. Three sets never overlap:

* training: 1,000,000 and up, drawn at random by the environment
* validation: 100,000 and up, for choosing between runs as often as you like
* test: 500,000 and up, for the number you publish. Look once, at the end

The score is the success rate on the full game from the front door, on fixed
episodes at eleven settings of the difficulty dial, 1.0 to 6.0 in halves.
"""

from __future__ import annotations

import math
from collections import defaultdict
from typing import Any, Callable, Iterable, Sequence

import numpy as np

from ghostline.heist.bridge import HeistBatch
from ghostline.heist.net import Policy

SPLITS = {"validation": 100_000, "test": 500_000}
DIAL = tuple(1.0 + 0.5 * i for i in range(11))
LADDER = (0.5, 1.0, 1.5, 2.0, 2.25, 2.5, 2.75, 3.0, 3.25, 3.5, 3.75, 4.0)
PER_POINT = 50

Player = Callable[[np.ndarray, np.ndarray], np.ndarray]


def episodes(split: str = "validation", rungs: Iterable[float] | None = None, count: int = PER_POINT) -> list[dict[str, float]]:
    """The fixed list for a split: ``count`` buildings at each rung (default: the whole dial)."""

    points = [3.0 + d for d in DIAL] if rungs is None else list(rungs)
    return [{"rung": round(float(r), 3), "seed": SPLITS[split] + 1_000 * int(round(r * 20)) + i} for r in points for i in range(count)]


def interval(wins: int, count: int, z: float = 1.96) -> tuple[float, float]:
    """The 95% Wilson interval of a success rate."""

    if not count:
        return 0.0, 1.0
    p, d = wins / count, 1 + z * z / count
    mid, half = (p + z * z / (2 * count)) / d, z * math.sqrt(p * (1 - p) / count + z * z / (4 * count * count)) / d
    return max(0.0, mid - half), min(1.0, mid + half)


def play(player: str | Policy | Player, setups: Sequence[dict[str, float]], *, envs: int = 64, workers: int = 4, game: str = "heist", greedy: bool = False, seed: int = 0, **options: Any) -> list[dict[str, Any]]:
    """Play a fixed list once each and return every episode's numbers.

    ``player`` is a scripted player's name, a :class:`Policy`, or any function
    from (observations, masks) to actions.
    """

    if isinstance(player, str):
        with HeistBatch(workers, workers=workers, game=game) as batch:
            return batch.bots(player, setups, **options)["episodes"]
    if isinstance(player, Policy):
        rng = None if greedy else np.random.default_rng(seed)
        choose: Player = lambda obs, mask: player.act(obs, mask, rng)[0]  # noqa: E731
    else:
        choose = player
    done: list[dict[str, Any]] = []
    with HeistBatch(min(envs, len(setups)), workers=workers, game=game, **options) as batch:
        batch.play(setups)
        while len(done) < len(setups):
            batch.step(choose(batch.obs, batch.mask))
            for end in batch.ends:
                end.pop("last_obs")
                end.pop("env")
                done.append(end)
    order = {(round(s["rung"], 3), s["seed"]): i for i, s in enumerate(setups)}
    return sorted(done, key=lambda e: order[(round(e["rung"], 3), e["seed"])])


def score(results: Iterable[dict[str, Any]]) -> dict[str, Any]:
    """Success with its interval at every point, and the summary numbers."""

    groups: dict[float, list[dict[str, Any]]] = defaultdict(list)
    for e in results:
        groups[round(e["rung"], 3)].append(e)
    points = []
    for rung in sorted(groups):
        g = groups[rung]
        wins = [e for e in g if e["success"]]
        low, high = interval(len(wins), len(g))
        points.append(
            {
                "rung": rung,
                "difficulty": round(rung - 3, 3) if rung >= 4 else None,
                "episodes": len(g),
                "success": len(wins) / len(g),
                "low": low,
                "high": high,
                "caught": sum(e["outcome"] == "caught" for e in g) / len(g),
                "timeout": sum(e["outcome"] == "timeout" for e in g) / len(g),
                "seconds": _mean(e["seconds"] for e in wins),
                "seen_seconds": _mean(e["seen_seconds"] for e in g),
                "unseen_wins": sum(e["spotted"] == 0 for e in wins) / len(g),
                "efficiency": _mean(e["efficiency"] for e in wins),
            }
        )
    dial = [p for p in points if p["difficulty"] is not None]
    return {"points": points, "score": _mean(p["success"] for p in dial), "cleared": cleared(dial), "episodes": sum(p["episodes"] for p in points)}


def cleared(points: Sequence[dict[str, Any]], bar: float = 0.5) -> float | None:
    """The difficulty up to which at least half the heists succeed, between the points."""

    if not points or points[0]["success"] < bar:
        return None
    for a, b in zip(points[:-1], points[1:]):
        if b["success"] < bar:
            return round(a["difficulty"] + (b["difficulty"] - a["difficulty"]) * (a["success"] - bar) / (a["success"] - b["success"]), 2)
    return points[-1]["difficulty"]


def _mean(values: Iterable[float]) -> float | None:
    values = list(values)
    return float(np.mean(values)) if values else None


def table(scored: dict[str, Any]) -> str:
    """The points as a Markdown table."""

    rows = ["| Difficulty | Success | 95% interval | Caught | Out of time | Seen, seconds | Wins unseen |", "|---|---|---|---|---|---|---|"]
    for p in scored["points"]:
        name = f"{p['difficulty']:.1f}" if p["difficulty"] is not None else f"rung {p['rung']:g}"
        rows.append(f"| {name} | {p['success']:.0%} | {p['low']:.0%} to {p['high']:.0%} | {p['caught']:.0%} | {p['timeout']:.0%} | {p['seen_seconds']:.1f} | {p['unseen_wins']:.0%} |")
    return "\n".join(rows)


def compare(scored: Sequence[dict[str, Any]]) -> str:
    """Several players' success side by side, as a Markdown table."""

    points = scored[0]["points"]
    dial = points[0]["difficulty"] is not None
    rows = ["| Player | " + " | ".join(f"{p['difficulty'] if dial else p['rung']:g}" for p in points) + (" | Score |" if dial else " |"), "|---" * (len(points) + (2 if dial else 1)) + "|"]
    for s in scored:
        rows.append(f"| {s['player']} | " + " | ".join(f"{p['success']:.0%}" for p in s["points"]) + (f" | {s['score']:.1%} |" if dial else " |"))
    return "\n".join(rows)
