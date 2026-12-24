"""The runner with a memory of its own: learning goes over exactly what playing did, and a new night starts from nothing."""

from __future__ import annotations

import shutil

import numpy as np
import pytest

torch = pytest.importorskip("torch")
pytestmark = pytest.mark.skipif(shutil.which("node") is None, reason="Node plays the game")

from ghostline.heist.team import bridge  # noqa: E402
from ghostline.heist.team.recall import PAGES, Player, Runner  # noqa: E402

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
