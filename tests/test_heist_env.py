"""The heist training environment, from Python. Needs Node; skips without it."""

from __future__ import annotations

import json
import shutil
import subprocess

import numpy as np
import pytest

pytestmark = pytest.mark.skipif(shutil.which("node") is None, reason="Node is needed to run the game rules")

from ghostline.heist.bridge import BridgeError, HeistBatch, find_worker  # noqa: E402
from ghostline.heist.curriculum import LadderCurriculum  # noqa: E402
from ghostline.heist.net import Policy, habits  # noqa: E402
from ghostline.heist.protocol import cleared, episodes, interval, play, score  # noqa: E402


@pytest.mark.parametrize("game", ["sample", "heist"])
def test_promises_hold_on_the_rules(game):
    """Repeatability, exact saves, bounds, no leaks, honest shaping, endings, batching."""

    run = subprocess.run(["node", str(find_worker().parent / "check.mjs"), game], capture_output=True, text=True, timeout=900)
    assert run.returncode == 0, run.stdout + run.stderr


def rollout(batch, steps, seed):
    rng = np.random.default_rng(seed)
    out = []
    for _ in range(steps):
        batch.step(np.stack([rng.integers(0, n, batch.num_envs) for n in batch.action_sizes], 1))
        out.append((batch.obs.copy(), batch.reward.copy(), batch.terminated.copy()))
    return out


def test_workers_do_not_change_the_games_and_seeds_do():
    setups = [{"rung": 3.5, "seed": 10 + i} for i in range(6)]
    runs = []
    for workers in (1, 3):
        with HeistBatch(6, workers=workers) as batch:
            batch.reset(setups=setups)
            runs.append(rollout(batch, 40, 0))
    for a, b in zip(*runs):
        for x, y in zip(a, b):
            np.testing.assert_array_equal(x, y)
    with HeistBatch(2, workers=1, rung=3.5) as batch:
        first = batch.reset(1).copy()
        again = batch.reset(1).copy()
        other = batch.reset(2).copy()
    np.testing.assert_array_equal(first, again)
    assert (first != other).any()


def test_a_moment_survives_json_and_continues_exactly():
    with HeistBatch(3, workers=2, rung=4.5) as batch, HeistBatch(1, workers=1) as copy:
        batch.reset(5)
        rollout(batch, 30, 1)
        moment = json.loads(json.dumps(batch.save(2)))
        np.testing.assert_array_equal(copy.load(moment), batch.obs[2])
        actions = np.random.default_rng(3).integers(0, batch.action_sizes, (25, 3))
        for a in actions:
            batch.step(np.stack([a, a, a]))
            copy.step(a[None])
            np.testing.assert_array_equal(copy.obs[0], batch.obs[2])
        moment["checksum"] = "wrong"
        with pytest.raises(BridgeError):
            copy.load(moment)
        assert copy.call("summary")["length"] > 0  # still alive after a refusal


def test_ends_carry_the_reason_and_the_last_view():
    with HeistBatch(4, workers=1, rung=0.2, maxDecisions=15) as batch:
        batch.reset(3)
        for _ in range(15):
            batch.step(np.zeros((4, 3), np.uint8))
        assert batch.truncated.all() and not batch.terminated.any()
        assert [e["env"] for e in batch.ends] == [0, 1, 2, 3]
        assert all(e["outcome"] == "cut" and e["length"] == 15 and e["last_obs"].shape == (batch.obs_size,) for e in batch.ends)
        assert all(not np.array_equal(e["last_obs"], batch.obs[e["env"]]) for e in batch.ends)


def test_rungs_apply_from_the_next_episode():
    with HeistBatch(2, workers=1, rung=0.0, maxDecisions=3) as batch:
        batch.reset(1)
        batch.set_rung([1.5, 5.0])
        seen = []
        for _ in range(6):
            batch.step(np.zeros((2, 3), np.uint8))
            seen += [(e["env"], round(e["rung"], 2)) for e in batch.ends]
    assert seen == [(0, 0.0), (1, 0.0), (0, 1.5), (1, 5.0)]


def test_bad_actions_are_refused():
    with HeistBatch(1) as batch:
        batch.reset(1)
        with pytest.raises(ValueError):
            batch.step(np.array([[9, 0, 0]]))


def test_layout_names_every_number():
    with HeistBatch(1) as batch:
        batch.reset(1)
        assert sum(rows * cols for _, (rows, cols), _ in batch.fields.values()) == batch.obs_size
        assert batch.unpack("people").shape == (1, *batch.fields["people"][1])
        assert set(batch.describe()) == set(batch.fields)


def test_training_never_draws_the_held_out_buildings():
    with HeistBatch(8, workers=2, rung=0.0, maxDecisions=2) as batch:
        batch.reset(1)
        seeds = []
        for _ in range(60):
            batch.step(np.zeros((8, 3), np.uint8))
            seeds += [e["seed"] for e in batch.ends]
    held_out = {e["seed"] for split in ("validation", "test") for e in episodes(split)}
    assert len(set(seeds)) > 200 and min(seeds) >= 1_000_000 > max(held_out)
    assert not {e["seed"] for e in episodes("validation")} & {e["seed"] for e in episodes("test")}


def test_a_fixed_list_is_played_once_each_in_order():
    setups = episodes("validation", (0.0, 0.5), 7)
    with HeistBatch(1) as batch:
        policy = Policy(batch.obs_size, batch.action_sizes, (8,))
    results = play(policy, setups, envs=5, workers=2, maxDecisions=40)
    assert [(e["rung"], e["seed"]) for e in results] == [(s["rung"], s["seed"]) for s in setups]
    scripted = play("walker", setups, workers=2)
    assert score(scripted)["points"][0]["success"] == 1.0


def test_scoring_arithmetic():
    low, high = interval(5, 10)
    assert 0.23 < low < 0.25 and 0.75 < high < 0.77 and interval(0, 20)[0] == 0
    points = [{"difficulty": d, "success": s} for d, s in ((1, 1.0), (2, 0.7), (3, 0.2))]
    assert cleared(points) == 2.4 and cleared([{"difficulty": 1, "success": 0.1}]) is None


def test_the_ladder_moves_with_success():
    ladder = LadderCurriculum(start=2.0, window=20)
    dealt = ladder.deal(4000)
    assert dealt.min() >= 0 and dealt.max() <= 3.0 and np.mean(np.abs(dealt - 1.85) < 0.26) > 0.6
    for _ in range(20):
        ladder.record(2.0, True)
    assert 2.15 < ladder.frontier < 2.25
    for _ in range(20):
        ladder.record(ladder.frontier, False)
    assert ladder.frontier < 2.2
    ladder.record(0.1, False)
    assert not ladder.results  # review episodes do not count


def test_policy_gradient_matches_finite_differences():
    rng = np.random.default_rng(0)
    from ghostline.heist.learn import Config, _update

    policy = Policy(6, (4, 3), (7,), 0)
    policy.actor.params = [rng.standard_normal(p.shape) * 0.3 for p in policy.actor.params]
    n, rows = 12, np.arange(12)
    obs, mask = rng.standard_normal((n, 6)), np.ones((n, 7), np.uint8)
    mask[:3, 2] = 0
    act, _ = policy.act(obs, mask, rng)
    logs = policy.log_probs(obs, mask)
    old = logs[rows, act[:, 0]] + logs[rows, 4 + act[:, 1]] + rng.normal(size=n) * 0.15
    adv = rng.standard_normal(n)
    adv = (adv - adv.mean()) / (adv.std() + 1e-8)

    def loss():
        lp = policy.log_probs(obs, mask)
        ratio = np.exp(lp[rows, act[:, 0]] + lp[rows, 4 + act[:, 1]] - old)
        p = np.exp(lp)
        return -np.minimum(adv * ratio, adv * np.clip(ratio, 0.8, 1.2)).mean() + 0.3 * np.where(p > 0, p * lp, 0).sum(1).mean()

    class Catch:
        def step(self, grads, _):
            self.grads = grads

    class Straight:
        def permutation(self, k):
            return np.arange(k)

    caught = Catch()
    _update(policy, caught, Catch(), Config(epochs=1, batches=1, target_kl=9), Straight(), 0.3, obs, act, mask, old, adv, np.zeros(n))
    for p, g in zip(policy.actor.params, caught.grads):
        for index in list(np.ndindex(p.shape))[:12]:
            keep = p[index]
            p[index] = keep + 1e-5
            up = loss()
            p[index] = keep - 1e-5
            down = loss()
            p[index] = keep
            assert abs((up - down) / 2e-5 - g[index]) < 1e-5


@pytest.mark.parametrize("teacher", ["skilled", "expert"])
def test_a_teacher_advises_and_its_moves_can_be_learned(teacher):
    from ghostline.heist.imitate import Lessons, allowed, fit, imitate
    from ghostline.heist.net import Adam

    seen, masks, told = [], [], []
    with HeistBatch(8, workers=2, rung=3.5, seed=3, teacher=teacher) as batch:
        batch.reset(3)
        policy = Policy(batch.obs_size, batch.action_sizes, (32,), 1)
        for _ in range(60):
            advice = batch.advice.copy()
            assert (advice < batch.action_sizes).all()
            allowed(advice, batch.mask, policy.cuts)
            seen.append(batch.obs.copy()), masks.append(batch.mask.copy()), told.append(advice)
            batch.step(advice)
    seen, masks, told = (np.concatenate(a) for a in (seen, masks, told))
    adam = Adam(policy.actor.params, 1e-2)
    first = fit(policy, adam, seen, masks, told)
    for _ in range(60):
        last = fit(policy, adam, seen, masks, told)
    assert last[0] < first[0] * 0.6 and last[1] > 0.6
    if teacher == "skilled":  # the whole loop, briefly
        policy = imitate(Lessons(max_steps=1200, minutes=1, envs=8, workers=1, hidden=(16,), size=32, buffer=600, teacher=teacher))
        assert all(np.isfinite(p).all() for p in policy.actor.params)


def test_exported_policy_agrees_with_python(tmp_path):
    with HeistBatch(1, workers=1, rung=4) as batch:
        obs, mask = batch.reset(4).copy(), batch.mask.copy()
        policy = Policy(batch.obs_size, batch.action_sizes, (32, 16), 3)
        policy.habits = h = habits(batch.fields)
    for p in policy.actor.params:
        p[...] = p.astype(np.float16)
    policy.export(tmp_path / "p.json")
    obs = np.repeat(obs[:1], 4, 0)
    mask = np.ones((4, mask.shape[1]), np.uint8)
    obs[0, h["inside"]] = 30 / 40  # half a minute in a locker
    obs[1, [h["beside"], h["left"]]] = 1, 0.8  # just out of one, and still beside it
    obs[2, h["speed"] : h["speed"] + 2] = 0  # standing in a corner, walls to the right and below
    obs[2, h["walls"] :: h["step"]][:32] = 0.5
    obs[2, h["walls"] + h["step"] * np.array([0, 8])] = 0.02
    nudge = policy.nudge(obs)
    assert nudge[0, 13] == 12 and nudge[1, 13] < -3 and np.flatnonzero(nudge[2]).tolist() == [1, 2, 3]
    script = """
import { readFileSync } from 'node:fs'; const { Policy } = await import(process.argv[1]);
const { file, obs, mask } = JSON.parse(readFileSync(process.argv[2])); const p = new Policy(JSON.parse(readFileSync(file))); console.log(JSON.stringify(obs.map((o, i) => p.forward(Float32Array.from(o), mask[i]).flatMap((q) => [...q]))));
"""
    (tmp_path / "in.json").write_text(json.dumps({"file": str(tmp_path / "p.json"), "obs": obs.tolist(), "mask": mask.tolist()}))
    out = subprocess.run(["node", "--input-type=module", "-e", script, (find_worker().parent / "policy.js").as_uri(), str(tmp_path / "in.json")], capture_output=True, text=True, check=True)
    np.testing.assert_allclose(json.loads(out.stdout), np.exp(policy.log_probs(obs, mask)), atol=1e-4)
