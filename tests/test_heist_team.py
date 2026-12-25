"""The two-sided trainer: honest gradients, exact saves, nights that do not depend on who is watching."""

from __future__ import annotations

import json
import shutil
from types import SimpleNamespace

import numpy as np
import pytest

torch = pytest.importorskip("torch")  # the two sides learn with it; without it there is nothing here to test

from ghostline.heist.team import bridge
from ghostline.heist.team.guards import DOING, FREE, Guards, Lesson, Minds
from ghostline.heist.team.crew import Crew
from ghostline.heist.team.nets import Adam, Judge, Math
from ghostline.heist.team.nights import Nights, Plan
from ghostline.heist.team.recall import Stretch
from ghostline.heist.team.trainer import CASTS, WORTH, Config, Trainer, grown, run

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


def _guards(seed=0, loud=True):
    """A small team's network whose memory has something to say."""

    math = Math("cpu")
    torch.set_grad_enabled(True)
    net = Guards(math, 7, 5, 12, 10, seed=seed)
    if loud:
        with torch.no_grad():
            net.tell_w.normal_(0, 0.3, generator=torch.Generator().manual_seed(seed))
            net.score_w.mul_(20)
    return net


def _questions(rng, n, choices=9):
    ctx, rows = rng.standard_normal((n, 7)).astype(np.float32), rng.standard_normal((n, choices, 5)).astype(np.float32)
    can = rng.choice(3, (n, choices), p=(0.3, 0.6, 0.1)).astype(np.uint8)
    can[:, 0] = FREE
    return ctx, rows, can


def _night(net, rng, asks=40, nights=3, seats=4, minds=None, play=None):
    """Questions to a few guards of a few nights in any order, as the trainer writes them down."""

    minds, out = minds or Minds(nights, 7, 5), []
    minds.room(seats)
    for _ in range(asks):
        who = rng.permutation(nights)[: rng.integers(1, nights + 1)]
        seat, (ctx, rows, can) = rng.integers(seats, size=len(who)), _questions(rng, len(who))
        picked, lp, at = minds.step(net, who, seat, ctx, rows, can, rng.gumbel(size=can.shape), True)
        out += [{"at": at[k], "rows": rows[k], "can": can[k], "picked": picked[k], "lp": lp[k], "truth": np.zeros(2), "gain": 0.0} for k in range(len(who))]
    return minds, out


def test_what_a_guard_is_doing_already_is_no_choice_of_its_own():
    """Its odds go to carrying on, so weights from before play as they did: there, taking it changed nothing."""

    net, rng = _guards(1), np.random.default_rng(0)
    ctx, rows, can = (torch.from_numpy(x) for x in _questions(rng, 50))
    h = torch.zeros(50, net.MEMORY)
    apart, joined = net.answer(ctx, rows, (can > 0).to(torch.uint8), h).exp(), net.answer(ctx, rows, can, h).exp()
    doing = can == DOING
    assert doing.any() and torch.allclose(joined[:, 0], apart[:, 0] + (apart * doing).sum(1), atol=1e-5)
    assert (joined[doing] == 0).all() and torch.allclose((joined * (can == FREE))[:, 1:], (apart * ~doing)[:, 1:], atol=1e-5)


def test_weights_from_before_guards_remembered_play_as_they_did():
    old, new, rng = _guards(1, loud=False), _guards(2), np.random.default_rng(0)
    new.set(old.get()[: Guards.OLD])
    ctx, rows, can = (torch.from_numpy(x) for x in _questions(rng, 20))
    assert torch.equal(new.answer(ctx, rows, can, torch.randn(20, new.MEMORY)), old.answer(ctx, rows, can, torch.zeros(20, new.MEMORY)))


def test_learning_goes_over_a_guards_night_as_it_was_played():
    """The same memory and the same odds as at the table, also after a guard's night was put away and taken out again."""

    net, rng = _guards(3), np.random.default_rng(1)
    minds, first = _night(net, rng)
    kept = Minds(3, 7, 5)
    kept.load(minds.keep())
    assert np.array_equal(kept.h, minds.h) and np.array_equal(kept.last, minds.last)
    before = kept.h.copy()
    kept.reread(net)
    assert np.abs(kept.h - before).max() < 1e-5
    minds.clear(np.array([1]))
    assert not minds.h[1].any() and minds.h[0].any() and not minds.stories[1]
    _, then = _night(net, rng, minds=minds)
    lesson = Lesson(first + then)
    part = lesson.part(np.arange(lesson.n))
    lp, _ = lesson.read(net, part)
    assert len(part["asks"]) == len(first + then) and sorted(part["asks"].tolist()) == list(range(len(first + then)))
    assert float((lp - part["lp"]).abs().max().detach()) < 1e-3
    wiped = net.answer(part["x"][part["who"], part["place"]][:, :7], part["rows"], part["can"], torch.zeros(len(part["who"]), net.MEMORY))
    assert float((wiped - part["lp"]).abs().max().detach()) > 0.1  # and the memory matters to them


def test_every_weight_of_the_guards_learns():
    net, rng = _guards(3), np.random.default_rng(1)
    _, asks = _night(net, rng)
    lesson = Lesson(asks)
    lp, h = lesson.read(net, lesson.part(np.arange(lesson.n)))
    (-lp.gather(1, torch.from_numpy(lesson.picked[lesson.order])[:, None]).sum() + (net.guess(h) - 1).square().sum()).backward()
    for name, p in net.named_parameters():
        assert p.grad is not None and float(p.grad.abs().max()) > 0, name


def test_judge_gradient():
    rng = np.random.default_rng(0)
    judge, x = _double(Judge(M, 11, (8, 6), seed=3)), rng.standard_normal((5, 11))
    want, extra = rng.dirichlet(np.ones(3), 5), rng.standard_normal((5, 2))
    out, kept = judge.forward(x)
    assert np.allclose(np.exp(out[:, :3]).sum(1), 1)
    loss = lambda o: float(-(want * o[:, :3]).sum() + 0.5 * ((o[:, 3:] - extra) ** 2).sum())  # noqa: E731
    grad = np.concatenate([np.exp(out[:, :3]) - want, out[:, 3:] - extra], 1)
    assert _slope(lambda: loss(judge.forward(x)[0]), judge.params, judge.backward(kept, grad), rng) < 1e-5


def _trainer(net, **more):
    """A trainer without a game, to look at one part of it."""

    t = Trainer.__new__(Trainer)
    t.c, t.crew, t.math, t.rng, t.update = Config(warm=0, **more), Crew(), M, np.random.default_rng(5), 0
    t.live, t.anchor, t.adam = {"guards": net}, {"guards": net}, {"guards": Adam(net)}
    return t


def test_a_guard_learns_what_only_a_memory_can_tell():
    """A sign at the first question of a night says which of two choices will be right at the fifth."""

    math = Math("cpu")
    torch.set_grad_enabled(True)
    net, rng, n = Guards(math, 7, 5, 32, 24, seed=1), np.random.default_rng(2), 64
    t = _trainer(net, batch_guards=512, anchor=0.0, guess=0.0)
    rows = np.zeros((n, 3, 5), np.float32)
    rows[:, 1, 0] = rows[:, 2, 1] = 1

    def night(wipe):
        minds, sign = Minds(n, 7, 5), rng.integers(2, size=n)
        minds.room(1)
        for k in range(5):
            ctx, can = np.zeros((n, 7), np.float32), np.full((n, 3), FREE, np.uint8)
            can[:, 1:] = FREE if k == 4 else 0
            if k == 0:
                ctx[:, 0], ctx[:, 1] = sign, 1 - sign
            if wipe:
                minds.h[:] = 0
            picked, lp, at = minds.step(net, np.arange(n), np.zeros(n, np.int64), ctx, rows, can, rng.gumbel(size=can.shape), True)
        return picked == 1 + sign, [{"at": at[i], "rows": rows[i], "can": can[i], "picked": picked[i], "lp": lp[i], "truth": np.zeros(2), "gain": 1.0 if picked[i] == 1 + sign[i] else -1.0} for i in range(n)]

    for _ in range(25):
        t._learn_guards(Lesson(night(False)[1]), 3e-3)
    assert night(False)[0].mean() > 0.9 and night(True)[0].mean() < 0.75


def test_what_a_moment_was_worth_when_the_night_ends():
    """Against the sum written out: an ending is worth what it is worth, and nothing leaks in from the next night."""

    rng, size, n, steps = np.random.default_rng(4), 6, 3, 9
    t = Trainer.__new__(Trainer)
    t.c, t.math, t.judge = Config(), M, Judge(M, size + len(CASTS), (8,), seed=2)
    t.style = rng.normal(size=(4, 2)).astype(np.float32) * 0.1
    end = np.full((steps, n), -1, np.int8)
    end[4, 0], end[8, 1], end[2, 2], end[6, 2] = 0, 1, 2, 1
    roll = SimpleNamespace(whole=rng.normal(size=(steps + 1, n, size)).astype(np.float32), cast=np.zeros((steps + 1, n, len(CASTS)), np.float32), signals=rng.normal(size=(steps, n, 4)).astype(np.float32), end=end, on=np.ones((steps + 1, n), bool))
    out = t._judge([roll])
    seen = t.judge.forward(np.concatenate([roll.whole, roll.cast], 2).reshape(-1, size + len(CASTS)))[0].reshape(steps + 1, n, -1)
    chance, style, reward = np.exp(seen[..., :3]), seen[..., 3:], roll.signals @ t.style
    for k in range(steps):
        for i in range(n):
            last = next((x for x in range(k, steps) if end[x, i] >= 0), None)
            stop = steps - 1 if last is None else last
            for s, (side, look) in enumerate((("runner", 0.97), ("guards", 0.99))):
                value = lambda x: chance[x, i] @ WORTH[side] + style[x, i, s]  # noqa: B023, E731
                total = 0.0
                for x in range(k, stop + 1):
                    over = x == last
                    then = WORTH[side][end[x, i]] if over else chance[x + 1, i] @ WORTH[side] + 0.99 * style[x + 1, i, s]
                    total += look ** (x - k) * (reward[x, i, s] + then - value(x))
                assert abs(total - out[side][k, i]) < 1e-4
            if k == last:
                assert out["target"][k, i].tolist() == np.eye(3)[end[k, i]].tolist() and np.allclose(out["style"][k, i], reward[k, i], atol=1e-6)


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


def test_some_nights_have_nobody_in_the_building():
    dealt = Nights(Plan(difficulty=(0.5, 3.5), quiet=0.2), 1, np.random.default_rng(1)).deal(0, 2000)
    quiet = [n["setup"] for n in dealt if n["setup"]["rung"] == 3]
    assert 0.1 < len(quiet) / len(dealt) < 0.3 and min(q["building"]["difficulty"] for q in quiet) == 1
    assert all(n["setup"]["rung"] == 3 + n["setup"]["building"]["difficulty"] for n in dealt if n["setup"]["rung"] != 3)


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
    plain = dict(envs=4, workers=2, horizon=64, warm=1, turn=2, keep_every=2, decisions=10**9, batch=64, batch_runner=3, passes=1, fresh=0.5, replay=500, outside=0.5, fast=False, try_roll=0.5, quiet=0.2)
    return Config(out=str(path), pick=pick, **plain | more)


def _starters(path):
    """A runner to begin from, and guards from before there was a memory."""

    from ghostline.heist.team.trainer import Table

    table = Table(1, 1, math=M)
    try:
        table.nets.write("runner", path / "runner.npz", table.nets.fresh("runner", seed=5).get())
        table.nets.write("guards", path / "guards.npz", table.nets.fresh("guards", seed=6).get()[: Guards.OLD])
    finally:
        table.close()
    return {"runner_from": str(path / "runner.npz"), "guards_from": str(path / "guards.npz")}


def _saved(path):
    with np.load(path / "state.npz") as data:
        return {key: data[key] for key in data.files}


@needs_node
@pytest.mark.parametrize("pick, ranks", [("both", 1), ("chosen", 1), ("turns", 2)])
def test_a_stopped_run_goes_on_as_if_it_had_not(tmp_path, pick, ranks):
    """Weights, dice, nights in progress, what the runner remembers of them and what a tutor has seen in them."""

    more = {"ranks": ranks, **(_starters(tmp_path) if pick == "both" else {"tutor": "shade", "tutor_for": 4000})}
    run(_config(tmp_path / "a", pick, **more), updates=4)
    run(_config(tmp_path / "b", pick, **more), updates=2)
    run(_config(tmp_path / "b", pick, **more), resume=True, updates=2)
    whole, parts = _saved(tmp_path / "a"), _saved(tmp_path / "b")
    assert whole.keys() == parts.keys() and any("old:" in key for key in whole)
    for key, value in whole.items():
        assert np.array_equal(value, parts[key]), key
    assert (tmp_path / "a" / "nights.jsonl").read_text() == (tmp_path / "b" / "nights.jsonl").read_text()
    strip = lambda name: [{k: v for k, v in json.loads(line).items() if k not in ("minutes", "play", "learn")} for line in (tmp_path / name / "progress.jsonl").read_text().splitlines()]  # noqa: E731
    assert strip("a") == strip("b")


@needs_node
def test_what_is_kept_of_the_guards_holds_their_memory(tmp_path):
    """Also when they began from a file without one: the average, the file for the game and the earlier selves they meet."""

    config = _config(tmp_path / "a", "both", ranks=1, **_starters(tmp_path))
    run(config, updates=4)
    saved, tell = _saved(tmp_path / "a"), Guards.OLD + 4
    with np.load(tmp_path / "a" / "guards.npz") as data:
        assert len(data.files) - 1 == len([k for k in saved if k.startswith("seat/guards/live/")]) > Guards.OLD
        assert np.abs(data[f"w{tell}"]).max() > 0 and np.array_equal(data[f"w{tell}"], saved[f"mean/guards/{tell}"])
    assert np.abs(saved[f"seat/guards/old:4/{tell}"]).max() > 0 and not saved[f"seat/guards/start/{tell}"].any()
    # a run that was saved with the short average takes the rest from the guards of now
    np.savez(tmp_path / "a" / "state.npz", **{k: v for k, v in saved.items() if not (k.startswith("mean/guards/") and int(k.rsplit("/", 1)[1]) >= Guards.OLD)})
    trainer = Trainer(config, resume=True)
    try:
        assert all(np.array_equal(a, b) for a, b in zip(trainer.mean["guards"][Guards.OLD :], trainer.live["guards"].get()[Guards.OLD :], strict=True))
    finally:
        trainer.table.close()


@needs_node
def test_the_pull_towards_the_start_is_nothing_at_the_start(tmp_path):
    """The runner of the start follows the same nights with a train of thought of its own; before any lesson it is the same one."""

    trainer = Trainer(_config(tmp_path / "a", "both", ranks=1, warm=1, quiet=0.0, outside=0.0, **_starters(tmp_path)))
    try:
        for k in range(3):
            rolls = trainer.play()
            stretch, pads = Stretch.join([r.stretch for r in rolls]), torch.from_numpy(np.concatenate([r.pads for r in rolls], 1)).transpose(0, 1)
            learns, lp = np.concatenate([r.learns for r in rolls], 1).T, np.concatenate([r.lp for r in rolls], 1).swapaxes(0, 1)
            home = trainer._home(rolls, stretch, pads.long()).numpy()
            off = np.abs(np.exp(home) - np.exp(lp))[learns].max()
            assert off < 1e-3 if k < 2 else off > 1e-3
            trainer.update += 1
            if k == 1:  # the live one changes, the one of the start does not
                with torch.no_grad():
                    trainer.live["runner"].params[-1].add_(0.5)
                    for w in trainer.live["runner"].params:
                        w.mul_(1.1)
                trainer._tidy()
    finally:
        trainer.table.close()


@needs_node
def test_a_tutor_in_the_long_run_speaks_of_fights_and_tools_and_never_of_the_way(tmp_path):
    trainer = Trainer(_config(tmp_path / "a", "both", ranks=1, warm=0, quiet=0.0, outside=0.0, difficulty=(3.0, 4.0), horizon=192, tutor="shade", tutor_worth=0.5, tutor_for=3 * 4 * 192))
    try:
        said, worth = [], []
        for _ in range(3):
            rolls = trainer.play()
            said.append(np.concatenate([r.advice for r in rolls], 1).reshape(-1, 3) < 255)
            log = trainer.learn(rolls)
            trainer._tidy()
            trainer.update += 1
            worth.append(log.get("tutor_worth", 0.0))
            assert not said[-1].any() or log["runner_off_the_tutor"] > 0
        said = np.concatenate(said)
        assert said.any() and not said.all(1).all() and (said[:, 1] == said[:, 2]).all() and not (said[:, 0] & ~said[:, 1]).any()
        assert worth[0] > worth[-1] == 0  # and it goes quiet
    finally:
        trainer.table.close()


@needs_node
def test_a_tutor_heard_on_the_hands_alone_says_nothing_of_the_way(tmp_path):
    """With its word on the way turned round, what is learned stays the same; with its word on the hands turned round, it doesn't."""

    trainer = Trainer(_config(tmp_path / "a", "both", ranks=1, warm=0, quiet=0.0, outside=0.0, difficulty=(3.0, 4.0), horizon=192, tutor="shade", tutor_worth=0.5, tutor_for=1e9, tutor_hands=True, own_gains=0.0))
    try:
        rolls = trainer.play()
        net, start = trainer.live["runner"], [w.copy() for w in trainer.live["runner"].get()]
        words = [r.advice.copy() for r in rolls]
        assert any((w < 255).all(-1).any() for w in words)

        def learned(head=None):
            for r, w in zip(rolls, words, strict=True):
                r.advice = w.copy()
                if head is not None:
                    r.advice[..., head] = np.where(w[..., head] < 255, (w[..., head] + 1) % (9, 3, 8)[head], 255)
            trainer.rng = np.random.default_rng(1)
            net.set([w.copy() for w in start])
            trainer.adam["runner"] = type(trainer.adam["runner"])(net)
            trainer._learn_runner(rolls, np.zeros_like(np.concatenate([r.learns for r in rolls], 1), np.float32), 1e-3)
            return np.concatenate([w.ravel() for w in net.get()])

        plain = learned()
        assert np.abs(learned(0) - plain).max() == 0 and np.abs(learned(2) - plain).max() > 1e-4
    finally:
        trainer.table.close()


@needs_node
def test_the_runners_own_gains_can_be_turned_down(tmp_path):
    """At nought, how its choices went changes nothing in what it learns; at one it does."""

    trainer = Trainer(_config(tmp_path / "a", "both", ranks=1, warm=0, quiet=0.0, outside=0.0))
    try:
        rolls = trainer.play()
        net, draws = trainer.live["runner"], np.random.default_rng(3)
        gain, start = draws.normal(size=np.concatenate([r.learns for r in rolls], 1).shape).astype(np.float32), [w.copy() for w in net.get()]

        def learned(own_gains, gain):
            trainer.c.own_gains, trainer.rng = own_gains, np.random.default_rng(1)
            net.set([w.copy() for w in start])
            trainer.adam["runner"] = type(trainer.adam["runner"])(net)
            trainer._learn_runner(rolls, gain, 1e-3)
            return np.concatenate([w.ravel() for w in net.get()])

        off = lambda x: np.abs(learned(x, gain) - learned(x, -gain)).max()  # noqa: E731
        assert off(0.0) == 0 and off(1.0) > 1e-4
    finally:
        trainer.table.close()


@needs_node
def test_a_led_night_is_the_tutors_and_the_runner_learns_from_it_only_by_watching(tmp_path):
    trainer = Trainer(_config(tmp_path / "a", "both", ranks=1, warm=0, quiet=0.0, difficulty=(1.0, 2.0), tutor="shade", tutor_for=1e9, led=0.6))
    try:
        rolls = trainer.play()
        pads, advice, watches, learns, on, end = (np.concatenate([getattr(r, k) for r in rolls], 1) for k in ("pads", "advice", "watches", "learns", "on", "end"))
        assert watches.any() and learns.any() and not (watches & learns).any()
        assert (pads[watches] == advice[watches]).all() and (advice[watches] < 255).all()
        lp = np.concatenate([r.lp for r in rolls], 1)[watches][np.arange(watches.sum()), pads[watches][:, 0]]
        assert (lp < np.log(0.9)).mean() > 0.5  # the odds that are kept are the runner's own
        both = [n for seats in trainer.table.playing for n in seats if n and n["runner"] == "led"]
        assert {n["team"] for n in both} <= {"live", "script"} and all(Nights.for_game(n)["runner"] == 0 for n in both)
        before = trainer._cast({"runner": "led", "team": "live"})
        assert before.tolist() == trainer._cast({"runner": "shade", "team": "live"}).tolist()  # to the judge it is a scripted runner
        log = trainer.learn(rolls)
        assert log["runner_off_the_tutor"] > 0 and log["runner_choices"] == int(learns.sum())
    finally:
        trainer.table.close()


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
    with torch.no_grad():
        net.score_w.mul_(20)
        net.tell_w.normal_(0, 0.1, generator=torch.Generator().manual_seed(1))
    export(net.get(), s, tmp_path / "team.json")
    n = 40
    ctx, rows = rng.normal(size=(n, s["ctx"])).astype("<f4") / 2, rng.normal(size=(n, s["rows"], s["row"])).astype("<f4") / 2
    can = rng.choice(3, (n, s["rows"]), p=(0.4, 0.5, 0.1)).astype(np.uint8)
    can[:, 0] = FREE
    (tmp_path / "x.bin").write_bytes(ctx.tobytes() + rows.tobytes() + can.tobytes())
    script = f"""
import {{ readFileSync }} from 'node:fs'; import {{ TeamNet }} from '{(find_worker().parent / "team" / "net.js").as_uri()}';
const net = new TeamNet(JSON.parse(readFileSync('{tmp_path.as_posix()}/team.json'))), n = {n}, C = {s["ctx"]}, R = {s["row"]}, K = {s["rows"]};
const raw = new Uint8Array(readFileSync('{tmp_path.as_posix()}/x.bin')).slice().buffer, ctx = new Float32Array(raw, 0, n * C), rows = new Float32Array(raw, 4 * n * C, n * K * R), can = new Uint8Array(raw, 4 * n * (C + K * R));
const out = [], team = {{ know: {{ byId: [{{}}, {{}}] }} }}; // two guards take turns
for (let i = 0; i < n; i++) {{ const row = net.choose(ctx.subarray(i * C, (i + 1) * C), rows.subarray(i * K * R, (i + 1) * K * R), can.subarray(i * K, (i + 1) * K), team, i % 2), all = net.odds.reduce((a, b) => a + b, 0); out.push([row, [...net.odds].map((p) => p / all), [...team.know.byId[i % 2].mind.h]]); }} console.log(JSON.stringify(out));
"""
    (tmp_path / "run.mjs").write_text(script)
    out = json.loads(__import__("subprocess").run([find_node(), str(tmp_path / "run.mjs")], capture_output=True, text=True, check=True).stdout)
    minds, same = Minds(2, s["ctx"], s["row"]), 0
    minds.room(1)
    for i, (row, odds, h) in enumerate(out):
        picked, lp, _ = minds.step(net, np.array([i % 2]), np.array([0]), ctx[i : i + 1], rows[i : i + 1], can[i : i + 1], 0.0, False)
        assert np.abs(np.exp(lp[0]) - odds).max() < 0.05 and np.abs(minds.h[i % 2, 0] - h).max() < 0.05
        same += picked[0] == row
        minds.last[i % 2, 0] = rows[i, row]  # go on from the same answer
    assert same > 0.9 * n


def test_stealth_and_tools_are_counted_by_the_night():
    from ghostline.heist.team import score

    life = dict.fromkeys(("spotted", "screamed", "on_camera", "watched", "hunted", "longest_unseen", "clean", "coins", "coins_worked", "ringers", "ringers_worked", "pulses", "pulses_worked", "smokes", "smokes_worked", "glues", "glues_worked", "shots", "shots_worked", "strikes", "met", "floored", "dashes", "slips", "takedowns", "quiet_outs", "slams", "slams_worked", "disarms", "hides", "hauled"), 0.0)
    ghost = {"outcome": "escaped", "seconds": 100.0, "life": {**life, "clean": 1, "coins": 3, "coins_worked": 2, "longest_unseen": 100.0}}
    seen = {"outcome": "escaped", "seconds": 100.0, "life": {**life, "spotted": 2, "on_camera": 1, "watched": 40.0, "hunted": 20.0, "strikes": 7, "slams": 2, "slams_worked": 1, "hides": 3, "hauled": 1, "disarms": 1, "shots": 1, "shots_worked": 1, "met": 1, "floored": 2}}
    lost = {"outcome": "caught", "seconds": 200.0, "life": {**life, "clean": 1}}
    s, t = score.stealth([ghost, seen, lost]), score.tools([ghost, seen, lost])
    assert s["made_out"] == 1 and s["ghost"] == 1 / 3 and s["out_of_sight"] == 0.9 and s["hunted"] == 0.05  # caught unseen is no quiet getaway
    assert t["coins"] == (1.0, 2 / 3) and t["blows"] == (4 / 3, 0.5) and t["shots"] == (1 / 3, 1.0) and t["glues"] == (0.0, 0.0)
    assert t["slams"] == (2 / 3, 0.5) and t["weapons taken"] == (1 / 3, 1.0) and s["hides"] == 1 and s["pulled_out"] == 1 / 3  # a slammed locker is not a blow
    table = score.quiet_table({("a", "b"): {"stealth": s, "tools": t}})
    assert "1.0 (67%)" in table and "| 33% |" in table
