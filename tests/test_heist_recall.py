"""The runner with a memory of its own: learning goes over exactly what playing did, and a new night starts from nothing."""

from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import numpy as np
import pytest

torch = pytest.importorskip("torch")
pytestmark = pytest.mark.skipif(shutil.which("node") is None, reason="Node plays the game")

from ghostline.heist.team import bridge  # noqa: E402
from ghostline.heist.team.export import export_runner  # noqa: E402
from ghostline.heist.team.recall import PAGES, Player, Runner  # noqa: E402
from ghostline.heist.team.school import Config, School  # noqa: E402

N = 12


@pytest.fixture(scope="module")
def nights():
    worker = bridge.workers(N, 1, hold=2)[0]
    # short lessons between whole nights with everybody in them, so that nights end and begin at different moments
    worker.add([{"id": i, "runner": 0, "team": "script", "setup": {"rung": (2.1, 4.5, 7.0)[i % 3], "seed": 3000 + i}} for i in range(400)])
    worker.start()
    yield worker
    worker.close()


def _walk(worker, player, steps, seed, record=False):
    """Hold a heading for a second and press things at random, so that a lot of floor and every button comes by."""

    rng, said, pressed = torch.Generator().manual_seed(seed), [], []
    buttons = worker.schema["mask"]
    if record:
        player.record(steps)
    for t in range(steps):
        if t % 10 == 0:
            push = torch.randn(N, buttons, generator=rng) * 6
        took = torch.from_numpy((worker.status >> 4).astype(np.int64)) + 1
        pads, lp = player.step(torch.from_numpy(worker.obs).clone(), torch.from_numpy(worker.mask).bool(), torch.from_numpy((worker.status & bridge.BEGUN) > 0), push, took)
        said.append(lp)
        pressed.append(pads)
        worker.send_step(pads.numpy().astype(np.uint8), np.zeros(N, np.uint8))
        worker.receive()
    return torch.stack(said, 1), torch.stack(pressed, 1)


def test_learning_goes_over_what_playing_did(nights):
    net = Runner(nights.schema, seed=1)
    player = Player(net, N)
    _walk(nights, player, 300, 0)
    said, pressed = _walk(nights, player, 120, 1, record=True)
    stretch = player.seats.tape.cut()
    with torch.no_grad():
        again, _ = net.stretch(stretch, pressed)
    assert int(stretch.fresh.sum()) > 0, "no night began inside the stretch"
    assert int(player.seats.there[:, :PAGES].sum()) > 10 * N, "hardly anything was written down"
    assert float((said - again).abs().max()) < 2e-5


def test_every_weight_of_the_runner_learns(nights):
    net = Runner(nights.schema, seed=1)
    with torch.no_grad():
        net.close.out.weight.normal_(0, 0.01)  # which starts at nothing, and what lies behind it learns once it says something
    player = Player(net, N)
    _walk(nights, player, 300, 0)
    _, pressed = _walk(nights, player, 120, 1, record=True)
    stretch = player.seats.tape.cut()
    said, variety = net.stretch(stretch, pressed)
    (said.sum() + variety.sum()).backward()
    never = [f"eight.{part}.{i}." for i, (at, rows, cols, _) in enumerate(net.eight.fields) for part in ("turned", "plain") if not bool(stretch.obs[..., at : at + rows * cols : cols].any())]  # say, no dart flew by
    idle = [name for name, p in net.named_parameters() if p.grad is None or not float(p.grad.abs().max()) > 0]
    assert len(never) <= 4 and all(name.startswith(("recite", *never)) for name in idle), idle  # the recital is an exercise of its own


def test_a_runner_from_before_the_close_look_plays_as_it_did(nights):
    """Its weights lack the seven arrays of ``Close``: it says nothing at first, minds nobody, and can learn."""

    net, other = Runner(nights.schema, seed=1), Runner(nights.schema, seed=9)
    _, pressed = _walk(nights, Player(net, N), 200, 0)
    player = Player(net, N)
    _, pressed = _walk(nights, player, 60, 1, record=True)
    stretch = player.seats.tape.cut()
    people = net.senses.parts["people"]
    assert bool(stretch.obs[..., people["at"]].any())  # somebody is about
    with torch.no_grad():
        other.close.out.weight.normal_()
        new, close = net.get(), len(net.close.state_dict())
        said = net.stretch(stretch, pressed)[0]
        assert not torch.allclose(other.set(new[:-close]).stretch(stretch, pressed)[0], other.set([*new[:-1], new[-1] + 1]).stretch(stretch, pressed)[0])
        assert torch.equal(other.set(new[:-close]).stretch(stretch, pressed)[0], said)
    with pytest.raises(ValueError):
        other.set(new[:-1])
    other.stretch(stretch, pressed)[0].sum().backward()
    assert float(other.close.out.weight.grad.abs().max()) > 0


def test_a_new_night_starts_from_nothing(nights):
    net = Runner(nights.schema, seed=2)
    used, new = Player(net, N), Player(net, N)
    _walk(nights, used, 200, 3)
    used.seats.clock += 9000  # and it had been a very long night
    used.seats.time += 9000 * used.seats.there
    obs, can = torch.from_numpy(nights.obs).clone(), torch.from_numpy(nights.mask).bool()
    everybody = torch.ones(N, dtype=torch.bool)
    push = torch.randn(N, nights.schema["mask"], generator=torch.Generator().manual_seed(5))
    for _ in range(3):
        a, b = used.step(obs, can, everybody, push), new.step(obs, can, everybody, push)
        assert torch.isfinite(a[1]).all()
        assert torch.equal(a[0], b[0])
        assert float((a[1] - b[1]).abs().max()) < 1e-5
        everybody = torch.zeros(N, dtype=torch.bool)


def test_a_page_is_where_the_steps_say(nights):
    """Nobody tells the runner where it is: its places are its own steps added up since the night began."""

    net = Runner(nights.schema, seed=4)
    player, at = Player(net, N), np.zeros((N, 2))
    steps, stride = net.senses.steps, nights.schema["stride"]
    rng = np.random.default_rng(0)
    for t in range(150):
        obs, new = nights.obs.copy(), (nights.status & bridge.BEGUN) > 0
        at[new] = 0
        at += obs[:, steps] * stride
        player.step(torch.from_numpy(obs), torch.from_numpy(nights.mask).bool(), torch.from_numpy(new), None)
        assert np.abs(player.seats.at.numpy() - at).max() < 0.05
        if t % 12 == 0:
            way = rng.integers(1, 9, N)
        nights.send_step(np.stack([way, np.zeros(N, int), np.zeros(N, int)], 1).astype(np.uint8), np.zeros(N, np.uint8))
        nights.receive()


def test_a_night_the_tutor_leads_teaches_by_example_only(tmp_path):
    school = School(Config(out=str(tmp_path), envs=4, workers=1, ranks=1, fast=False, horizon=48, batch=4, tutor="explorer", led=1.0, tutor_for=1e4))
    try:
        first = school.play()
        told = (first["advice"] < 255).all(-1)
        assert bool(told.any()) and not bool(first["own"].any())  # every night is led while the tutor is whole
        assert torch.equal(first["pads"][told], first["advice"][told])
        on, walk, straight = first["heading"][..., 0] > 0, first["heading"][..., 3], first["heading"][..., 1:3].norm(dim=-1) * 440
        assert float(on.float().mean()) > 0.8  # it knows where it is going, and no walk is shorter than the straight line there
        assert bool((500 * walk[on] / (1 - walk[on]) * 2**0.5 + 30 >= straight[on]).all())
        before = [p.clone() for p in school.judge.parameters()]
        log = school.learn(first)
        assert log["off_the_tutor"] > 0 and log["away"] == 0
        assert not any(bool((a - b).abs().max() > 1e-3) for a, b in zip(before, school.judge.parameters()))  # the judge has nothing to go by
        school.played = 10_000  # the tutor has gone
        assert school._lead() == 0 and school.learn(first)["tutor_worth"] == 0
        assert not any(n["led"] for n in school.lessons.deal(0, 20, school._lead()))
        school.save(0)
        assert json.loads(str(np.load(tmp_path / "runner.npz")["meta"]))["tutor"] == "explorer"  # and the file says it had one
    finally:
        school.close()


def test_it_watches_first_and_practises_after(tmp_path):
    school = School(Config(out=str(tmp_path), envs=4, workers=1, ranks=1, fast=False, horizon=48, batch=4, tutor="explorer", watch=1e4, led=0.0, tutor_worth=0.3, tutor_for=1e4))
    try:
        assert school._lead() == 1.0  # led through every night at first
        before = [p.clone() for p in school.net.parameters()]
        assert school.learn(school.play())["tutor_worth"] == 1.0  # only the tutor's word counts
        assert any(bool((a - b).abs().max() > 1e-4) for a, b in zip(before, school.net.parameters()))
        school.played = 9_000
        assert school._lead() == 0.5 and school._tutor() == 1.0
        school.played = 15_000  # it has watched enough: the rest is its own practice, with fainter and fainter hints
        assert school._lead() == 0.0 and abs(school.c.tutor_worth * school._tutor() - 0.15) < 1e-9
        school.played = 20_000
        assert school._tutor() == 0.0
    finally:
        school.close()


def test_a_tutor_who_can_fight_whispers_on_nights_with_guards(tmp_path):
    a = School(Config(out=str(tmp_path / "a"), envs=4, workers=1, ranks=1, fast=False, horizon=48, batch=4))
    a.save(0)
    a.close()
    school = School(Config(out=str(tmp_path / "b"), envs=4, workers=1, ranks=1, fast=False, horizon=48, batch=4, start=str(tmp_path / "a" / "runner.npz"), tutor="fighter", watch=1e4, whisper="all", hard=True, level=6.0, seen_first=0.25))
    try:
        assert all(torch.equal(p, q) for p, q in zip(a.net.parameters(), school.net.parameters()))  # it goes on from a runner alone
        rungs = [n["setup"]["rung"] for n in school.lessons.deal(0, 400, 1.0)]
        assert set(r >= 3.5 or r == 3 for r in rungs) == {True} and 0.15 < sum(r == 3 for r in rungs) / 400 < 0.35 and max(rungs) > 5.8
        assert school._lead() == 1.0  # all led at first, none by half-way, and then it plays itself and is told what the tutor would do
        school.played = 2_500
        assert school._lead() == 0.5
        school.played = 6_000
        assert school._lead() == 0.0
        school.led = [np.zeros_like(x) for x in school.led]
        r = school.play()
        assert bool(r["own"].all()) and bool((r["advice"] < 255).any())
        log = school.learn(r)
        assert log["tutor_worth"] == 1.0 and log["off_the_tutor"] > 0
        school.c.whisper = "fights"  # and with this only when somebody is after it
        told = (school.play()["advice"] < 255).all(-1).float().mean()
        assert 0 < told < 0.7 < (r["advice"] < 255).all(-1).float().mean()
    finally:
        school.close()
    school = School(Config(out=str(tmp_path / "c"), envs=4, workers=1, ranks=1, fast=False, horizon=48, batch=4, start=str(tmp_path / "a" / "runner.npz"), tutor="shade", watch=1e4, whisper="fights", hard=True, level=6.0, seen_first=0.25))
    try:
        school.led = [np.zeros_like(x) for x in school.led]
        said = school.play()
        said = {**said, "own": torch.ones_like(said["own"])}
        way, pace = said["advice"][..., 0] < 255, said["advice"][..., 1:] < 255
        assert bool((pace.all(-1) == pace.any(-1)).all()) and way.float().mean() < 0.5 < pace[..., 0].float().mean()  # it says how to go and what to press, and leaves the way to the runner
        assert school.learn(said)["off_the_tutor"] > 0
    finally:
        school.close()


BROWSER = """
import { readFileSync, writeFileSync } from 'node:fs';
const [, , code, dir] = process.argv, load = (n) => import(new URL(n, code)), { Recall } = await load('recall.js'), read = (n) => new Uint8Array(readFileSync(`${dir}/${n}`));
const net = new Recall(JSON.parse(readFileSync(`${dir}/net.json`, 'utf8'))), obs = new Float32Array(read('obs').buffer), can = read('can'), fresh = read('new'), pads = read('pads'), n = fresh.length, S = obs.length / n, M = can.length / n, out = [];
const press = net.press; let i = 0; net.press = function (g, ...a) { press.call(this, g, ...a); return pads[i * 3 + g]; }; // go where the other one went
for (; i < n; i++) { if (fresh[i]) net.clear(); net.step(obs.subarray(i * S, i * S + S), can.subarray(i * M, i * M + M)); for (const p of net.probs) out.push(...p); }
writeFileSync(`${dir}/out`, new Uint8Array(Float32Array.from(out).buffer)); 
// one night in training's own loop, and the same night on a page that steps the game itself
const { Explorer } = await load('explorer-pilot.js'), { TeamBatch } = await load('batch.js'), { loadGame } = await load('../source.js'), { nightOf } = await load('../pilot.js');
const file = JSON.parse(readFileSync(`${dir}/net.json`, 'utf8')), game = await loadGame(), bank = game.bank(2), setup = { rung: 6, seed: 1000321 }, chance = () => { let a = 7; return () => { a = (Math.imul(a, 1103515245) + 12345) >>> 0; return a / 4294967296; }; };
const batch = new TeamBatch({ Sim: game.Sim, bank, envs: 1, judge: false }), here = [], there = [], mind = new Recall(file, chance()); batch.add([{ id: 0, runner: 0, team: 'script', setup }]); batch.start();
while (here.length < 400 && batch.slots[0].night) { const [m, p, a] = mind.step(batch.obs, batch.mask), pad = m + 9 * p + 27 * a; here.push(pad); batch.step([m, p, a], [0]); }
const night = nightOf({ setup }), { level } = bank.get(night.levelSeed, night.levelDifficulty), sim = new game.Sim(level, night.sim), pilot = new Explorer(file, chance()).reset(sim, level), said = new Set();
for (let k = 0; there.length < here.length && k < 6 * here.length; k++) { const due = pilot.due, input = pilot.act(); if (due) { const [m, p, a] = pilot.choice; there.push(m + 9 * p + 27 * a); said.add(pilot.doing); } sim.step(input); pilot.after(); }
console.log(JSON.stringify({ pages: net.pages.length, same: here.length === there.length && here.every((a, i) => a === there[i]), n: here.length, kinds: new Set(here).size, said: [...said] }));
"""


def test_the_browser_thinks_the_same(nights, tmp_path):
    net = Runner(nights.schema, seed=5)
    with torch.no_grad():  # a new network hardly minds what it sees, so make it opinionated
        for layer in (net.act, net.step, net.then):
            layer.weight *= 40
        net.close.out.weight.normal_(0, 0.5, generator=torch.Generator().manual_seed(8))
    player, tape = Player(net, N), []
    rng = torch.Generator().manual_seed(6)
    for t in range(260):
        if t % 10 == 0:
            push = torch.randn(N, nights.schema["mask"], generator=rng) * 6
        fresh = (nights.status & bridge.BEGUN) > 0 if t else np.ones(N, bool)
        obs, can = nights.obs.copy(), nights.mask.copy()
        pads, lp = player.step(torch.from_numpy(nights.obs).clone(), torch.from_numpy(nights.mask).bool(), torch.from_numpy(fresh), push)
        tape.append((obs, can, fresh, pads.numpy().astype(np.uint8), lp.exp().numpy()))
        nights.send_step(pads.numpy().astype(np.uint8), np.zeros(N, np.uint8))
        nights.receive()
    people = net.senses.parts["people"]
    crowd = sum(row[0][:, people["at"] : people["at"] + 2 * people["cols"] : people["cols"]].all(1).astype(int) for row in tape)  # moments with two at once in sight
    pages = player.seats.there.sum(1).numpy()
    one = int(np.argmax(pages * (crowd > 20)))  # the night with the fullest notebook, of those that tell whether it looks at both
    assert crowd[one] > 20 and pages[one] > 2, (crowd, pages)
    tape = [tuple(x[one : one + 1] for x in row) for row in tape]
    for name, part, kind in zip(("obs", "can", "new", "pads"), zip(*tape), ("<f4", "u1", "u1", "u1")):
        np.concatenate(part).astype(kind).tofile(tmp_path / name)
    export_runner(net, nights.schema, tmp_path / "net.json")
    (tmp_path / "play.mjs").write_text(BROWSER)
    code = Path(__file__).parents[1] / "web/arcade/src/heist/rl/team/recall.js"
    told = json.loads(subprocess.run(["node", str(tmp_path / "play.mjs"), code.as_uri(), str(tmp_path)], check=True, capture_output=True, text=True).stdout)
    assert told["same"] and told["n"] > 100 and told["kinds"] > 20, told  # on a page it plays the night it would have played in training
    here, there = np.concatenate([row[-1] for row in tape]), np.fromfile(tmp_path / "out", "<f4").reshape(len(tape), -1)
    assert told["pages"] == pages[one]
    # one byte a weight, so not to the bit
    assert np.abs(here - there).max() < 0.05 and np.abs(here - there).mean() < 2e-3


def test_a_steady_hand_likes_the_same_things_only_more_so(nights):
    net, heats = Runner(nights.schema, seed=3), (0.7, 0.3, 0.5)
    player = Player(net, N)
    _, pressed = _walk(nights, player, 60, 4, record=True)
    stretch = player.seats.tape.cut()
    split = lambda lp: lp.split(net.actions, -1)  # noqa: E731
    with torch.no_grad():
        before, _ = net.stretch(stretch, pressed)
        net.steady(heats)
        after, _ = net.stretch(stretch, pressed)
        for old, new, h in zip(split(before), split(after), heats):
            assert torch.allclose(torch.log_softmax(old / h, -1).clamp(min=-30), new.clamp(min=-30), atol=1e-3)
        assert torch.allclose(net.doubted(after, heats).clamp(min=-30), before.clamp(min=-30), atol=1e-3)
        net.steady(heats, already=heats)  # asked for what it already has: nothing changes
        assert torch.allclose(net.stretch(stretch, pressed)[0].clamp(min=-30), after.clamp(min=-30), atol=1e-3)


def test_a_turn_is_judged_by_where_it_goes_not_by_when():
    """Only the ways that would be a turn are weighed against each other, so nothing in it says how often to turn."""

    from ghostline.heist.team.school import whither

    lp = torch.log_softmax(torch.randn(5, 20), -1).requires_grad_()
    before = torch.zeros(5, 20)
    before[[0, 1, 2, 3], [3, 3, 0, 8]] = 1  # walking way 3, 3, standing, way 8, and nothing pressed yet
    way = torch.tensor([4, 7, 2, 1, 255])  # 45 degrees, right round, sets out, 45 degrees across the seam, says nothing
    miss, turns = whither(lp, before, way)
    assert turns.tolist() == [False, True, True, False, False] and miss[~turns].abs().max() == 0
    odds = lp[1, [1, 5, 6, 7, 8]]  # all but 45 degrees to either side of way 3
    torch.testing.assert_close(miss[1], torch.logsumexp(odds, -1) - lp[1, 7])
    torch.testing.assert_close(miss[2], torch.logsumexp(lp[2, 1:9], -1) - lp[2, 2])
    miss.sum().backward()
    assert lp.grad[:, 9:].abs().max() == 0 and lp.grad[1, [0, 2, 3, 4]].abs().max() == 0
    torch.testing.assert_close(lp.grad.sum(-1), torch.zeros(5), atol=1e-6, rtol=0)  # what it gives to one way it takes from the other turns, and from nothing else
