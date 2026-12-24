"""What the runner's own memory is worth, measured on buildings it never saw.

The same nights are played by the runner as it is, by the same runner with its
memory wiped now and then, and by a plain explorer script on the same senses.
Counted: who gets through, how much of the building was looked through before the
things needed were found, and how straight the way is to a place that was passed
earlier: from the last key to the vault door, and from the vault to a way out.
"""

from __future__ import annotations

from collections import defaultdict
from typing import Any

import numpy as np
import torch

from . import bridge
from .nights import SEEDS
from .recall import Player, Runner
from .school import clock


def _far(share: float) -> float:
    """The judge's numbers hold a walk of d as d / (d + 500)."""

    return 500 * share / max(1e-6, 1 - share)


def _columns(schema: dict[str, Any], part: str) -> tuple[int, int, list[str], int]:
    p = next(q for q in schema["whole_layout"] if q["name"] == part)
    return p["at"], p["cols"], p["columns"], p["rows"]


def play(net: Runner | str, setups: list[dict[str, Any]], wipe: float | str | None = None, loose: float = 0.0, workers: int = 4, hold: int = 1, team: str = "script", seed: int = 7) -> list[dict[str, Any]]:
    """Play the nights. ``wipe``: seconds between two wipes, or "key" / "vault" for one wipe at the moment the last key / the prize is taken.
    ``loose``: 0 presses the likeliest buttons, 1 draws them by chance as in training, in between is in between."""

    script = isinstance(net, str)
    nights = [{"id": i, "runner": net if script else 0, "team": team, "setup": s} for i, s in enumerate(setups)]
    crew = bridge.workers(min(64, len(nights)), workers, hold=hold)
    gen = torch.Generator().manual_seed(seed)
    out: list[dict[str, Any]] = []
    try:
        schema = crew[0].schema
        at, cols, names, rows = _columns(schema, "need")
        o_at, o_cols, o_names, o_rows = _columns(schema, "way out")
        key, vault, walk, there = names.index("key"), names.index("vault"), names.index("walk"), names.index("present")
        ox, oy = o_names.index("walk"), o_names.index("has been seen")
        doors = next(p for p in schema["layout"] if p["name"] == "doors")
        hole = [doors["at"] + r * doors["cols"] + doors["columns"].index("has a keyhole") for r in range(doors["rows"])]
        own = next(p for p in schema["layout"] if p["name"] == "self")
        sx = own["at"] + own["columns"].index("steps taken x")
        for i, w in enumerate(crew):
            w.add(nights[i :: len(crew)])
            w.queue = nights[i :: len(crew)]
            w.start()
        players = [None if script else Player(net, w.n) for w in crew]
        state = [[None] * w.n for w in crew]
        for w, st in zip(crew, state):
            for env in np.flatnonzero(w.status & bridge.BEGUN):
                st[env] = {"night": w.queue.pop(0), "t": 0, "legs": 0.0, "marks": {}, "gate": None, "pads": []}
        while any(s is not None for st in state for s in st):
            for w, p, st in zip(crew, players, state):
                if all(s is None for s in st):
                    continue
                new = np.array([s is not None and s["t"] == 0 for s in st])
                need = w.whole[:, at : at + rows * cols].reshape(w.n, rows, cols)
                ways = w.whole[:, o_at : o_at + o_rows * o_cols].reshape(w.n, o_rows, o_cols)
                for env, s in enumerate(st):
                    if s is None:
                        continue
                    s["legs"] += float(np.hypot(*w.obs[env, sx : sx + 2])) * schema["stride"] if s["t"] else 0.0
                    if s["gate"] is None and w.obs[env, hole].any():
                        s["gate"] = s["t"]
                    keys = [r for r in need[env] if r[there] and r[key]]
                    prize = [r for r in need[env] if r[there] and r[vault]]
                    if not keys and prize and "key" not in s["marks"]:
                        s["marks"]["key"] = (s["t"], s["legs"], _far(float(prize[0][walk])), s["gate"] is not None and s["gate"] < s["t"] - 5)
                        s["wipe"] = s["t"] > 0
                    if not keys and not prize and "vault" not in s["marks"]:
                        seen = [_far(float(r[ox])) for r in ways[env] if r[0] and r[oy]]
                        s["marks"]["vault"] = (s["t"], s["legs"], min(seen) if seen else float("nan"), True)
                        s["wipe_out"] = s["t"] > 0
                if p is not None:
                    if wipe is not None:
                        for env, s in enumerate(st):
                            if s is not None and ((wipe == "key" and s.pop("wipe", False)) or (wipe == "vault" and s.pop("wipe_out", False)) or (not isinstance(wipe, str) and s["t"] and s["t"] % int(wipe * 10) == 0)):
                                new[env] = True
                    noise = None if not loose else -loose * torch.log(-torch.log(torch.rand(w.n, p.mask, generator=gen).clamp(1e-9, 1 - 1e-7)))
                    pads, _ = p.step(torch.from_numpy(w.obs), torch.from_numpy(w.mask).bool(), torch.from_numpy(new), noise)
                    pads = pads.numpy().astype(np.uint8)
                    for s, (move, pace, act) in zip(st, pads.tolist()):
                        if s is not None:
                            s["pads"].append(move + 9 * pace + 27 * act)
                    w.send_step(pads, np.zeros(w.n, np.uint8))
                else:
                    w.send_step(np.zeros((w.n, 3), np.uint8), np.zeros(w.n, np.uint8))
                w.receive()
                for s in st:
                    if s is not None:
                        s["t"] += 1
                for e in w.ends:
                    s = st[e["env"]]
                    legs = e["life"]["walked"]
                    row = {"id": s["night"]["id"], "outcome": e["outcome"], "seconds": e["seconds"], "goals": e["goals"] / max(1, e["goals_total"]), "searched": e["life"]["searched"], "walked": legs, "stillest": e["life"]["stillest"], "night": s["night"], "pads": s["pads"]}
                    m = s["marks"]
                    if "key" in m and m["key"][0] > 0:
                        # how many times the shortest walk it took from the last key to the vault
                        row["knew_vault"] = m["key"][3]
                        if "vault" in m:
                            row["to_vault"] = (m["vault"][1] - m["key"][1]) / max(60.0, m["key"][2])
                    if "vault" in m and m["vault"][0] > 0 and e["outcome"] == "escaped":
                        row["to_exit"] = (legs - m["vault"][1]) / max(60.0, m["vault"][2])
                    out.append(row)
                    st[e["env"]] = None
                for env in np.flatnonzero(w.status & bridge.BEGUN):
                    st[env] = {"night": w.queue.pop(0), "t": 0, "legs": 0.0, "marks": {}, "gate": None, "pads": []}
    finally:
        for w in crew:
            w.close()
    return sorted(out, key=lambda r: r["id"])


def setups(rung: float, count: int, kind: str = "check") -> list[dict[str, Any]]:
    out = []
    for i in range(count):
        s: dict[str, Any] = {"rung": rung, "seed": SEEDS[kind] + i}
        if rung < 3:
            s["options"] = {"clock": clock(rung)}
        out.append(s)
    return out


def table(rows: list[dict[str, Any]]) -> dict[str, float]:
    n = len(rows)
    kept: dict[str, list[float]] = defaultdict(list)
    for r in rows:
        kept["away"].append(r["outcome"] == "escaped")
        kept["caught"].append(r["outcome"] == "caught")
        kept["clock"].append(r["outcome"] == "timeout")
        for k in ("goals", "seconds", "searched", "walked", "stillest"):
            kept[k].append(r[k])
        if "to_vault" in r:
            kept["to_vault_known" if r["knew_vault"] else "to_vault_new"].append(r["to_vault"])
        if "to_exit" in r:
            kept["to_exit"].append(r["to_exit"])
    out = {k: float(np.mean(v)) for k, v in kept.items()}
    out |= {k: float(np.median(kept[k])) for k in ("to_vault_known", "to_vault_new", "to_exit") if kept[k]}
    return {"nights": n, "n_known": len(kept["to_vault_known"]), **{k: round(v, 3) for k, v in out.items()}}
