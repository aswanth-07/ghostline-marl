"""The two-sided trainer: honest gradients, exact saves, nights that do not depend on who is watching."""

from __future__ import annotations

import json
import shutil

import numpy as np
import pytest

pytest.importorskip("torch")  # the two sides learn with it; without it there is nothing here to test

from ghostline.heist.team import bridge
from ghostline.heist.team.nets import GuardNet, Judge, Math, choice_gradient
from ghostline.heist.team.nights import Nights, Plan
from ghostline.heist.team.trainer import Config, grown, run

needs_node = pytest.mark.skipif(shutil.which("node") is None, reason="Node plays the game")
M = Math("numpy", 1)


def _slope(loss, params, grads, rng, tries=40, h=1e-4):
    worst = 0.0
    for p, g in zip(params, grads):
        for _ in range(max(2, tries // len(params))):
            at = tuple(int(rng.integers(n)) for n in p.shape)
            keep = p[at]
            p[at] = keep + h
            up = loss()
            p[at] = keep - h
            down = loss()
            p[at] = keep
            worst = max(worst, abs((up - down) / (2 * h) - g[at]))
    return worst


def _double(net):
    net.params = [p.astype(np.float64) for p in net.params]
    return net


def _loss(lp, old, home, chosen, gain, can, w):
    p, ok = np.exp(lp) * can, lp * can
    ratio = np.exp(((lp - old) * chosen).sum(-1))
    return float((-gain * ratio).sum() + w[0] * (p * (ok - old * can)).sum() + w[1] * (p * (ok - home * can)).sum() + w[2] * (p * ok).sum())


def test_guard_gradient():
    rng = np.random.default_rng(0)
    net = _double(GuardNet(M, 7, 5, 12, 10, seed=1))
    ctx, rows, can = rng.standard_normal((6, 7)), rng.standard_normal((6, 9, 5)), (rng.random((6, 9)) < 0.7).astype(float)
    can[:, 0] = 1
    net.params[10] += rng.standard_normal(net.params[10].shape)
    old, home = (M.log_softmax(rng.standard_normal((6, 9)), can) for _ in range(2))
    picked = np.array([rng.choice(np.flatnonzero(c)) for c in can])
    chosen, gain, w = np.eye(9)[picked], rng.standard_normal(6), (0.1, 0.05, 0.02)
    lp, kept = net.forward(ctx, rows, can)
    push = -gain * np.exp(((lp - old) * chosen).sum(-1))
    grad, _, _ = choice_gradient(M, lp, old, home, chosen, push, can, *w)
    assert _slope(lambda: _loss(net.forward(ctx, rows, can)[0], old, home, chosen, gain, can, w), net.params, net.backward(kept, grad), rng) < 1e-5


def test_judge_gradient():
    rng = np.random.default_rng(0)
    judge, x = _double(Judge(M, 11, (8, 6), seed=3)), rng.standard_normal((5, 11))
    want, extra = rng.dirichlet(np.ones(3), 5), rng.standard_normal((5, 2))
    out, kept = judge.forward(x)
    assert np.allclose(np.exp(out[:, :3]).sum(1), 1)
    loss = lambda o: float(-(want * o[:, :3]).sum() + 0.5 * ((o[:, 3:] - extra) ** 2).sum())  # noqa: E731
    grad = np.concatenate([np.exp(out[:, :3]) - want, out[:, 3:] - extra], 1)
    assert _slope(lambda: loss(judge.forward(x)[0]), judge.params, judge.backward(kept, grad), rng) < 1e-5


def test_weights_follow_their_columns():
    w = [np.arange(6, dtype=np.float32).reshape(3, 2), np.zeros(2)]
    out = grown(w, ["a", "b", "c"], ["a", "new", "c", "b"])
    assert out[0].tolist() == [[0, 1], [0, 0], [4, 5], [2, 3]]
    with pytest.raises(ValueError):
        grown(w, None, ["a", "b", "c", "d"])


def test_choosing_prefers_what_still_teaches():
    nights = Nights(Plan(choose=True, outside=1.0), 1, np.random.default_rng(1))
    for _ in range(60):
        nights.met("live", "script", "escaped")
        nights.met("live", "search", "caught")
    met = [nights._outsider("guards") for _ in range(400)]
    assert met.count("search") > 3 * met.count("script")


@needs_node
def test_a_night_is_the_same_whoever_steps_beside_it():
    def play(envs, seeds):
        w = bridge.Worker({"envs": envs, "game": "sample"})
        try:
            w.add([{"id": s, "runner": "skilled", "team": "random", "setup": {"rung": 6, "seed": s}} for s in seeds])
            w.start()
            ends = {}
            while len(ends) < len(seeds):
                w.send_step(np.zeros((envs, 3), np.uint8), np.zeros(envs, np.uint8))
                w.receive()
                ends.update({e["id"]: (e["outcome"], e["length"], e["life"]) for e in w.ends})
            return ends
        finally:
            w.close()

    alone, crowd = play(1, [5, 6]), play(3, [6, 9, 5])
    assert alone[5] == crowd[5] and alone[6] == crowd[6]


def _config(path, pick, **more):
    return Config(out=str(path), pick=pick, envs=4, workers=2, horizon=64, warm=1, turn=2, keep_every=2, decisions=10**9, batch=64, batch_runner=3, passes=1, fresh=0.5, replay=500, outside=0.5, fast=False, try_roll=0.5, **more)


def _saved(path):
    with np.load(path / "state.npz") as data:
        return {key: data[key] for key in data.files}


@needs_node
@pytest.mark.parametrize("pick, ranks", [("both", 1), ("chosen", 1), ("turns", 2)])
def test_a_stopped_run_goes_on_as_if_it_had_not(tmp_path, pick, ranks):
    """Weights, dice, nights in progress and what the runner remembers of them."""

    run(_config(tmp_path / "a", pick, ranks=ranks), updates=4)
    run(_config(tmp_path / "b", pick, ranks=ranks), updates=2)
    run(_config(tmp_path / "b", pick, ranks=ranks), resume=True, updates=2)
    whole, parts = _saved(tmp_path / "a"), _saved(tmp_path / "b")
    assert whole.keys() == parts.keys() and any("old:" in key for key in whole)
    for key, value in whole.items():
        assert np.array_equal(value, parts[key]), key
    assert (tmp_path / "a" / "nights.jsonl").read_text() == (tmp_path / "b" / "nights.jsonl").read_text()
    strip = lambda name: [{k: v for k, v in json.loads(line).items() if k not in ("minutes", "play", "learn")} for line in (tmp_path / name / "progress.jsonl").read_text().splitlines()]  # noqa: E731
    assert strip("a") == strip("b")


@needs_node
def test_a_roll_is_tried_only_at_the_last_moment_and_only_by_who_learns():
    from ghostline.heist.team.trainer import Table

    table = Table(12, 1, math=M)
    try:
        table.nets.seat("runner", "live", table.nets.fresh("runner", seed=1).get())
        table.nets.seat("runner", "old:1", table.nets.fresh("runner", seed=2).get())
        table.add(0, [{"id": k, "runner": "live" if k < 8 else "old:1", "team": "script", "setup": {"rung": 4, "seed": 1_000_000 + k}} for k in range(12)])
        w, rng, roll = table.workers[0], np.random.default_rng(3), table.schema["actions"][0] + 2
        w.start()
        table.follow(0)
        w.obs[:, table.nets.blows] = 0
        w.obs[:, table.nets.striking] = 0
        w.obs[2:, table.nets.blows[5]] = 0.5  # as if a blow were on its way to these
        w.obs[2:, table.nets.striking[1]] = 1
        w.obs[2:4, table.nets.lands_in[1]] = 0.3  # to these two not yet
        w.obs[4:, table.nets.lands_in[1]] = 0.05
        w.mask[:, roll], w.mask[7, roll] = 1, 0  # and this one is out of breath
        pads, _, lp, _ = table.think(0, rng, try_roll=1.0)
        assert (pads[4:7, 1] == 2).all() and pads[7, 1] != 2
        assert (lp[4:7, roll] < np.log(0.9)).all()  # the odds that learning goes by are the runner's own
        assert table.led[0].tolist() == [False] * 4 + [True] * 3 + [False] * 5
        early = sum((table.think(0, rng, try_roll=1.0)[0][2:4, 1] == 2).mean() for _ in range(20)) / 20
        assert early < 0.8
        w.obs[2:, table.nets.striking[1]] = 0
        rolls = sum((table.think(0, rng, try_roll=1.0)[0][:, 1] == 2).mean() for _ in range(20)) / 20
        assert 0.1 < rolls < 0.6  # nobody's hand is forced when nothing is coming
    finally:
        table.close()


@needs_node
def test_an_exported_network_answers_in_javascript_as_it_does_here(tmp_path):
    """One byte a weight is close enough, and both sides read the numbers in the same order."""

    from ghostline.heist.bridge import find_node, find_worker
    from ghostline.heist.team.export import export
    from ghostline.heist.team.trainer import Table

    table = Table(1, 1, math=M)
    table.close()
    s, rng = table.schema, np.random.default_rng(3)
    net = table.nets.fresh("guards", seed=4)
    net.params[10] *= 20
    export(net.get(), s, tmp_path / "team.json")
    n = 40
    ctx, rows = rng.normal(size=(n, s["ctx"])).astype("<f4"), rng.normal(size=(n, s["rows"], s["row"])).astype("<f4")
    can = (rng.random((n, s["rows"])) < 0.6).astype(np.uint8)
    can[:, 0] = 1
    (tmp_path / "x.bin").write_bytes(ctx.tobytes() + rows.tobytes() + can.tobytes())
    script = f"""
import {{ readFileSync }} from 'node:fs'; import {{ TeamNet }} from '{(find_worker().parent / "team" / "net.js").as_uri()}';
const net = new TeamNet(JSON.parse(readFileSync('{tmp_path.as_posix()}/team.json'))), n = {n}, C = {s["ctx"]}, R = {s["row"]}, K = {s["rows"]};
const raw = new Uint8Array(readFileSync('{tmp_path.as_posix()}/x.bin')).slice().buffer, ctx = new Float32Array(raw, 0, n * C), rows = new Float32Array(raw, 4 * n * C, n * K * R), can = new Uint8Array(raw, 4 * n * (C + K * R));
const out = []; for (let i = 0; i < n; i++) out.push([...net.score(ctx, rows, can, i)].map((v) => (v === -Infinity ? null : v))); console.log(JSON.stringify(out));
"""
    (tmp_path / "run.mjs").write_text(script)
    out = json.loads(__import__("subprocess").run([find_node(), str(tmp_path / "run.mjs")], capture_output=True, text=True, check=True).stdout)
    theirs = np.array([[-1e9 if v is None else v for v in row] for row in out])
    theirs -= np.where(can, theirs, -np.inf).max(1, keepdims=True)
    lp, _ = net.forward(ctx, rows, can.astype(np.float32))
    mine = lp - np.where(can, lp, -np.inf).max(1, keepdims=True)
    assert np.abs((mine - theirs)[can.astype(bool)]).max() < 0.25
    assert (mine.argmax(1) == np.where(can, theirs, -np.inf).argmax(1)).mean() > 0.9
