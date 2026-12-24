"""The two-sided trainer: honest gradients, exact saves, nights that do not depend on who is watching."""

from __future__ import annotations

import json
import shutil

import numpy as np
import pytest

from ghostline.heist.team import bridge
from ghostline.heist.team.nets import GuardNet, Judge, Math, RunnerNet, choice_gradient
from ghostline.heist.team.nights import Nights, Plan
from ghostline.heist.team.trainer import Config, Trainer, grown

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


def test_runner_and_judge_gradient():
    rng = np.random.default_rng(0)
    net = _double(RunnerNet(M, 11, (4, 3), (8, 6), seed=2))
    net.params[-2] += rng.standard_normal(net.params[-2].shape)
    obs, can = rng.standard_normal((5, 11)), (rng.random((5, 7)) < 0.8).astype(float)
    can[:, [0, 4]] = 1
    lp, kept = net.forward(obs, can)
    pull = rng.standard_normal(lp.shape) * can
    grad = np.zeros_like(lp)
    for a, b in ((0, 4), (4, 7)):  # d(sum pull * lp) by the logits
        grad[:, a:b] = pull[:, a:b] - np.exp(lp[:, a:b]) * can[:, a:b] * pull[:, a:b].sum(-1, keepdims=True)
    assert _slope(lambda: float((net.forward(obs, can)[0] * pull).sum()), net.params, net.backward(kept, grad), rng) < 1e-5

    judge = _double(Judge(M, 11, (8, 6), seed=3))
    want, extra = rng.dirichlet(np.ones(3), 5), rng.standard_normal((5, 2))
    out, kept = judge.forward(obs)
    assert np.allclose(np.exp(out[:, :3]).sum(1), 1)
    loss = lambda o: float(-(want * o[:, :3]).sum() + 0.5 * ((o[:, 3:] - extra) ** 2).sum())  # noqa: E731
    grad = np.concatenate([np.exp(out[:, :3]) - want, out[:, 3:] - extra], 1)
    assert _slope(lambda: loss(judge.forward(obs)[0]), judge.params, judge.backward(kept, grad), rng) < 1e-5


def test_weights_follow_their_columns():
    w = [np.arange(6, dtype=np.float32).reshape(3, 2), np.zeros(2)]
    out = grown(w, ["a", "b", "c"], ["a", "new", "c", "b"])
    assert out[0].tolist() == [[0, 1], [0, 0], [4, 5], [2, 3]]
    with pytest.raises(ValueError):
        grown(w, None, ["a", "b", "c", "d"])


def test_choosing_prefers_what_still_teaches():
    nights = Nights(Plan(choose=True, outside=1.0), 1, np.random.default_rng(1))
    for _ in range(60):
        nights.result(0, {"runner": "live", "team": "script", "setup": {"building": {"seed": -1}}}, "escaped")
        nights.result(0, {"runner": "live", "team": "search", "setup": {"building": {"seed": -1}}}, "caught")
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


@needs_node
@pytest.mark.parametrize("pick", ["both", "turns", "chosen"])
def test_a_stopped_run_goes_on_as_if_it_had_not(tmp_path, pick):
    def config(name):
        return Config(out=str(tmp_path / name), pick=pick, envs=6, workers=2, horizon=200, warm=1, turn=2, keep_every=2, decisions=10**9, batch=64, fresh=0.5, replay=500)

    whole = Trainer(config("a"))
    whole.run(6)
    whole.close()
    first = Trainer(config("b"))
    first.run(3)
    first.close()
    second = Trainer(config("b"), resume=True)
    assert second.update == 3
    second.run(3)
    second.close()
    for side in ("runner", "guards"):
        for x, y in zip(whole.live[side].get() + whole.mean[side], second.live[side].get() + second.mean[side]):
            assert np.array_equal(x, y)
    assert (tmp_path / "a" / "nights.jsonl").read_text() == (tmp_path / "b" / "nights.jsonl").read_text() != ""
    strip = lambda name: [{k: v for k, v in json.loads(line).items() if k not in ("minutes", "play", "learn")} for line in (tmp_path / name / "progress.jsonl").read_text().splitlines()]  # noqa: E731
    assert strip("a") == strip("b")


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
    export("guards", net.get(), s, tmp_path / "team.json")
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
