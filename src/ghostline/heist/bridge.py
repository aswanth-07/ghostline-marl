"""Run the game's own JavaScript rules from Python, many games at a time.

``HeistBatch`` starts a few Node processes. Each steps a share of the games and
sends back packed arrays, so one round trip covers the whole share. Python never
re-implements a rule: what people play in the browser is what agents train on.

Only NumPy and a Node binary (18 or newer) are needed. The Gymnasium classes in
:mod:`ghostline.heist.gym_env` are thin wrappers around this one.
"""

from __future__ import annotations

import json
import os
import shutil
import struct
import subprocess
from pathlib import Path
from typing import Any, Iterable, Sequence

import numpy as np

_HEAD = struct.Struct("<cI")
_LEN = struct.Struct("<I")


def find_worker() -> Path:
    """The Node worker, from ``GHOSTLINE_HEIST_JS`` or the source checkout."""

    override = os.environ.get("GHOSTLINE_HEIST_JS")
    if override:
        return Path(override) / "rl" / "worker.mjs"
    here = Path(__file__).resolve()
    for base in here.parents:
        candidate = base / "web" / "arcade" / "src" / "heist" / "rl" / "worker.mjs"
        if candidate.exists():
            return candidate
    raise FileNotFoundError("heist/rl/worker.mjs not found: run from a source checkout or set GHOSTLINE_HEIST_JS")


def find_node() -> str:
    node = os.environ.get("GHOSTLINE_NODE") or shutil.which("node")
    if not node:
        raise FileNotFoundError("Node 18 or newer is needed to run the game rules: install it or set GHOSTLINE_NODE")
    return node


class BridgeError(RuntimeError):
    """The Node side stopped or refused a request."""


class _Worker:
    def __init__(self, config: dict[str, Any]):
        self.process = subprocess.Popen(
            [find_node(), "--max-semi-space-size=32", str(find_worker())], stdin=subprocess.PIPE, stdout=subprocess.PIPE, bufsize=0
        )
        self.send(b"J", json.dumps(config).encode())
        self.schema = self.json()

    def send(self, op: bytes, payload: bytes | memoryview) -> None:
        try:
            self.process.stdin.write(_HEAD.pack(op, len(payload)) + bytes(payload))
        except BrokenPipeError as error:
            raise BridgeError(f"the game process stopped (exit code {self.process.poll()}); its message is above") from error

    def read_into(self, view: memoryview) -> None:
        at, size, stream = 0, len(view), self.process.stdout
        while at < size:
            count = stream.readinto(view[at:])
            if not count:
                raise BridgeError(f"the game process stopped (exit code {self.process.wait()}); its message is above")
            at += count

    def read(self, size: int) -> bytearray:
        buffer = bytearray(size)
        self.read_into(memoryview(buffer))
        return buffer

    def json(self) -> Any:
        (size,) = _LEN.unpack(self.read(4))
        value = json.loads(self.read(size))
        if isinstance(value, dict) and set(value) == {"error"}:
            raise BridgeError(value["error"])
        return value

    def close(self) -> None:
        if self.process.poll() is None:
            self.process.stdin.close()
            try:
                self.process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                self.process.kill()
                self.process.wait()
        self.process.stdout.close()


class HeistBatch:
    """``num_envs`` games stepped together.

    After :meth:`reset` and every :meth:`step` read ``obs`` (N, D), ``reward``,
    ``cost`` (share of the last decision spent in someone's view), ``terminated``,
    ``truncated``, ``mask`` (N, 9 + 3 + acts) and ``advice`` (N, 3). The arrays are reused: copy what you keep.
    Finished games restart at once. ``ends`` lists them, each with the reason, the
    episode's numbers and ``last_obs``, the observation the episode ended on.

    Options (all keyword): ``rung`` 0 to 9, or ``difficulty`` 1.0 to 6.0; ``seed``;
    ``fresh`` (share of episodes that open in a building never used before, default
    0.15; the rest are another night in a recent one, 1.0 = always new);
    ``buildings`` (N = only ever the same N buildings); ``game`` ``"heist"`` or
    ``"sample"`` (one hand-made building, quick for tests); ``reward``
    ``"sparse"``, ``"milestones"`` or ``"score"``; ``shaping`` ``"none"``, ``"potential"`` or
    ``"progress"``; ``gamma``; ``seenCost``; ``hitCost``; ``guide`` ``"route"`` or ``"compass"``;
    ``memory``; ``ticks``; ``maxDecisions``; ``record`` (attach a replay to every end);
    ``teacher`` (seat a scripted player beside every game, ``"skilled"`` or another of
    heist/rl/bots.js, or ``"expert"``: ``advice`` then holds what it would press now,
    whoever is playing).
    """

    def __init__(self, num_envs: int = 1, *, workers: int | None = None, difficulty: float | None = None, rung: float | None = None, seed: int = 1, **options: Any):
        if rung is None:
            rung = 3.0 + float(difficulty) if difficulty is not None else 4.0
        elif difficulty is not None:
            raise ValueError("give rung or difficulty, not both")
        workers = max(1, min(num_envs, workers or min(os.cpu_count() or 1, max(1, num_envs // 8))))
        self.num_envs = num_envs
        self.shares = [num_envs // workers + (1 if i < num_envs % workers else 0) for i in range(workers)]
        self.offsets = np.concatenate([[0], np.cumsum(self.shares)]).tolist()
        self.config = {"rung": float(rung), **options}
        self._workers: list[_Worker] = []
        try:
            for index, share in enumerate(self.shares):
                self._workers.append(_Worker({**self.config, "envs": share, "seed": self._seed(seed, index)}))
        except Exception:
            self.close()
            raise
        self.schema = self._workers[0].schema
        self.obs_size = int(self.schema["obs"])
        self.action_sizes = tuple(self.schema["actions"])
        self.mask_size = int(self.schema["mask"])
        self.fields = {f["name"]: (slice(f["at"], f["at"] + f["rows"] * f["cols"]), (f["rows"], f["cols"]), f["columns"]) for f in self.schema["layout"]}
        self.obs = np.zeros((num_envs, self.obs_size), np.float32)
        self.reward = np.zeros(num_envs, np.float32)
        self.cost = np.zeros(num_envs, np.float32)
        self.terminated = np.zeros(num_envs, np.uint8)
        self.truncated = np.zeros(num_envs, np.uint8)
        self.mask = np.zeros((num_envs, self.mask_size), np.uint8)
        self.advice = np.full((num_envs, 3), 255, np.uint8)
        self.ends: list[dict[str, Any]] = []
        self._stepping = False

    @staticmethod
    def _seed(seed: int, index: int) -> int:
        return (int(seed) * 1_000_003 + index * 7_919) & 0x7FFFFFFF

    # ------------------------------------------------------------- stepping
    def _receive(self) -> None:
        self.ends = []
        for worker, start, share in zip(self._workers, self.offsets, self.shares):
            (size,) = _LEN.unpack(worker.read(4))
            used = 0
            for array in (self.obs, self.reward, self.cost, self.terminated, self.truncated, self.mask, self.advice):
                view = memoryview(array[start : start + share]).cast("B")
                worker.read_into(view)
                used += len(view)
            tail = worker.read(size - used)
            (count,) = _LEN.unpack_from(tail)
            if count:
                last = np.frombuffer(tail, np.float32, count * self.obs_size, 4).reshape(count, self.obs_size)
                for end, seen in zip(json.loads(tail[4 + last.nbytes :]), last):
                    end["env"] += start
                    end["last_obs"] = seen
                    self.ends.append(end)

    def reset(self, seed: int | None = None, setups: Sequence[dict[str, Any] | None] | None = None) -> np.ndarray:
        """Start every game afresh. ``setups`` pins episodes: ``{"rung": 4.0, "seed": 7}``."""

        for index, (worker, start, share) in enumerate(zip(self._workers, self.offsets, self.shares)):
            part = list(setups[start : start + share]) if setups else None
            worker.send(b"J", json.dumps({"call": "reset", "seed": None if seed is None else self._seed(seed, index), "setups": part}).encode())
        self._receive()
        return self.obs

    def step_send(self, actions: np.ndarray) -> None:
        """Hand out one decision per game and return at once; :meth:`step_wait` collects."""

        actions = np.ascontiguousarray(actions, np.uint8).reshape(self.num_envs, 3)
        if (actions >= np.asarray(self.action_sizes, np.uint8)).any():
            raise ValueError(f"actions must lie below {self.action_sizes}")
        for worker, start, share in zip(self._workers, self.offsets, self.shares):
            worker.send(b"S", memoryview(actions[start : start + share]).cast("B"))
        self._stepping = True

    def step_wait(self) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
        self._receive()
        self._stepping = False
        return self.obs, self.reward, self.terminated, self.truncated

    def step(self, actions: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
        self.step_send(actions)
        return self.step_wait()

    def set_rung(self, rungs: float | np.ndarray) -> None:
        """Set each game's place on the ladder, from its next episode on."""

        rungs = np.broadcast_to(np.asarray(rungs, np.float32), (self.num_envs,))
        for worker, start, share in zip(self._workers, self.offsets, self.shares):
            worker.send(b"T", np.ascontiguousarray(rungs[start : start + share]).tobytes())

    def stock(self, rungs: np.ndarray) -> None:
        """Draw one new building per rung given, for episodes still to come, and return at once.

        Drawing a building takes about 0.15 s. A learner that calls this just before
        its update (with ``fresh=0``) gets a steady flow of new ones and never waits.
        """

        rungs = np.ascontiguousarray(rungs, np.float32)
        for index, worker in enumerate(self._workers):
            worker.send(b"N", rungs[index :: len(self._workers)].tobytes())

    # ------------------------------------------------------- one-game tools
    def _where(self, env: int) -> tuple[_Worker, int]:
        for worker, start, share in zip(self._workers, self.offsets, self.shares):
            if start <= env < start + share:
                return worker, env - start
        raise IndexError(env)

    def call(self, call: str, *, env: int = 0, **arguments: Any) -> Any:
        worker, local = self._where(env)
        worker.send(b"J", json.dumps({"call": call, "env": local, **arguments}).encode())
        return worker.json()

    def save(self, env: int = 0) -> dict[str, Any]:
        """This very moment as a small JSON object: how the run began and every action so far."""

        return self.call("save", env=env)

    def load(self, file: dict[str, Any], env: int = 0, up_to: int | None = None) -> np.ndarray:
        """Put one game back to a saved moment, or to decision ``up_to`` of a saved run."""

        index = next(i for i in range(len(self.shares)) if self.offsets[i] <= env < self.offsets[i + 1])
        worker, start, share = self._workers[index], self.offsets[index], self.shares[index]
        worker.send(b"J", json.dumps({"call": "load", "env": env - start, "file": file, "upTo": up_to}).encode())
        (size,) = _LEN.unpack(worker.read(4))
        payload = worker.read(size)
        if size < share * self.obs_size * 4:
            raise BridgeError(json.loads(payload)["error"])
        self.obs[start : start + share] = np.frombuffer(payload, np.float32, share * self.obs_size).reshape(share, -1)
        return self.obs[env]

    def describe(self, env: int = 0) -> dict[str, list[dict[str, float]]]:
        """The current observation with every number named."""

        return self.call("describe", env=env)

    def render(self, env: int = 0, width: int = 640, height: int = 360, **options: Any) -> np.ndarray:
        """One game as an (H, W, 3) picture: ``look="plan"``, the floor plan, or ``"game"``, the real art."""

        worker, local = self._where(env)
        worker.send(b"J", json.dumps({"call": "render", "env": local, "width": width, "height": height, "options": options}).encode())
        (size,) = _LEN.unpack(worker.read(4))
        return np.frombuffer(worker.read(size), np.uint8).reshape(height, width, -1)[:, :, :3]

    def bots(self, bot: str, episodes: Iterable[dict[str, Any]], replays: int = 0, **options: Any) -> dict[str, Any]:
        """Let a scripted player play a list of ``{"rung", "seed"}`` episodes, split over the workers."""

        episodes = list(episodes)
        parts = [episodes[i :: len(self._workers)] for i in range(len(self._workers))]
        for index, (worker, part) in enumerate(zip(self._workers, parts)):
            worker.send(b"J", json.dumps({"call": "bots", "bot": bot, "list": part, "options": options, "replays": replays if index == 0 else 0}).encode())
        results = [worker.json() for worker in self._workers]
        merged: list[Any] = [None] * len(episodes)
        for index, result in enumerate(results):
            merged[index :: len(self._workers)] = result["episodes"]
        return {"episodes": merged, "replays": [r for result in results for r in result["replays"]]}

    def play(self, setups: Iterable[dict[str, Any]]) -> np.ndarray:
        """Switch to a fixed list of episodes, each played once (evaluation). Idle games return zeros."""

        setups = list(setups)
        for index, worker in enumerate(self._workers):
            worker.send(b"J", json.dumps({"call": "episodes", "list": setups[index :: len(self._workers)]}).encode())
        self._receive()
        return self.obs

    def unpack(self, name: str, obs: np.ndarray | None = None) -> np.ndarray:
        """One named part of the observation, for example ``people`` as (..., 8, columns)."""

        where, shape, _ = self.fields[name]
        obs = self.obs if obs is None else obs
        return obs[..., where].reshape(*obs.shape[:-1], *shape)

    def close(self) -> None:
        for worker in self._workers:
            worker.close()
        self._workers = []

    def __enter__(self) -> "HeistBatch":
        return self

    def __exit__(self, *_: Any) -> None:
        self.close()

    def __del__(self) -> None:
        try:
            self.close()
        except Exception:
            pass
