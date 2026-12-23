"""Gymnasium classes for the heist. Importing this file needs ``gymnasium``.

    import gymnasium as gym
    import ghostline.heist.gym_env  # registers the ids

    env = gym.make("ghostline/Heist-v0", difficulty=3.4)
    envs = gym.make_vec("ghostline/Heist-v0", num_envs=64, difficulty=3.4)

Actions are ``MultiDiscrete([9, 3, 2 + tools])``: where to go, how (walk, sneak,
dash) and what to do with the hands. ``action_masks()`` says which choices can do
something now; a masked choice is allowed and does nothing.
"""

from __future__ import annotations

from typing import Any

import gymnasium as gym
import numpy as np

from ghostline.heist.bridge import HeistBatch


def _spaces(batch: HeistBatch) -> tuple[gym.spaces.Box, gym.spaces.MultiDiscrete]:
    return gym.spaces.Box(-2.0, 2.0, (batch.obs_size,), np.float32), gym.spaces.MultiDiscrete(batch.action_sizes)


class HeistEnv(gym.Env):
    """One heist. ``reset(options={"rung": 2.5, "seed": 7})`` pins an exact episode.

    ``look`` is what ``render()`` draws: ``"game"``, the game's own art, or ``"plan"``, the bare floor plan.
    """

    metadata = {"render_modes": ["rgb_array"], "render_fps": 10}

    def __init__(self, difficulty: float | None = None, rung: float | None = None, render_mode: str | None = None, size: tuple[int, int] = (640, 360), look: str = "game", **options: Any):
        self.render_mode, self.size, self.look = render_mode, size, look
        self.batch = HeistBatch(1, workers=1, difficulty=difficulty, rung=rung, **options)
        self.observation_space, self.action_space = _spaces(self.batch)

    def reset(self, *, seed: int | None = None, options: dict[str, Any] | None = None):
        super().reset(seed=seed)
        options = dict(options or {})
        if "rung" in options and "seed" not in options:
            self.batch.set_rung(options["rung"])
        setups = [{"rung": float(options.get("rung", self.batch.config["rung"])), "seed": int(options["seed"])}] if "seed" in options else None
        self.batch.reset(seed, setups)
        self._last = None
        return self.batch.obs[0].copy(), {"action_mask": self.batch.mask[0].copy()}

    def step(self, action: Any):
        self.batch.step(np.asarray(action)[None])
        reward, ended = float(self.batch.reward[0]), self.batch.ends
        info: dict[str, Any] = {"cost": float(self.batch.cost[0]), "action_mask": self.batch.mask[0].copy()}
        obs = self.batch.obs[0].copy()
        if ended:  # the batch has already begun the next episode; hand back how this one ended
            end = dict(ended[0])
            obs = end.pop("last_obs").copy()
            end.pop("env")
            info["episode_summary"] = end
        return obs, reward, bool(self.batch.terminated[0]), bool(self.batch.truncated[0]), info

    def action_masks(self) -> np.ndarray:
        return self.batch.mask[0].astype(bool)

    def save(self) -> dict[str, Any]:
        """This moment as a small JSON object. :meth:`load` returns to it exactly."""

        return self.batch.save()

    def load(self, moment: dict[str, Any], up_to: int | None = None) -> np.ndarray:
        return self.batch.load(moment, up_to=up_to).copy()

    def render(self) -> np.ndarray | None:
        return self.batch.render(0, *self.size, look=self.look) if self.render_mode == "rgb_array" else None

    def close(self) -> None:
        self.batch.close()


class HeistVectorEnv(gym.vector.VectorEnv):
    """Many heists in a few Node processes. Finished games restart in the same step."""

    metadata = {"render_modes": [], "autoreset_mode": gym.vector.AutoresetMode.SAME_STEP}

    def __init__(self, num_envs: int = 64, difficulty: float | None = None, rung: float | None = None, workers: int | None = None, **options: Any):
        self.num_envs = num_envs
        self.batch = HeistBatch(num_envs, workers=workers, difficulty=difficulty, rung=rung, **options)
        self.single_observation_space, self.single_action_space = _spaces(self.batch)
        self.observation_space = gym.vector.utils.batch_space(self.single_observation_space, num_envs)
        self.action_space = gym.vector.utils.batch_space(self.single_action_space, num_envs)

    def reset(self, *, seed: int | None = None, options: dict[str, Any] | None = None):
        super().reset(seed=seed)
        if options and "rung" in options:
            self.batch.set_rung(options["rung"])
        self.batch.reset(seed)
        return self.batch.obs.copy(), {"action_mask": self.batch.mask.copy()}

    def step(self, actions: Any):
        b = self.batch
        b.step(np.asarray(actions))
        infos: dict[str, Any] = {"cost": b.cost.copy(), "action_mask": b.mask.copy()}
        if b.ends:
            final, summary, here = np.empty(self.num_envs, object), np.empty(self.num_envs, object), np.zeros(self.num_envs, bool)
            for end in b.ends:
                end = dict(end)
                index = end.pop("env")
                final[index], summary[index], here[index] = end.pop("last_obs").copy(), end, True
            infos.update(final_obs=final, _final_obs=here, final_info={"episode_summary": summary, "_episode_summary": here}, _final_info=here)
        return b.obs.copy(), b.reward.astype(np.float64), b.terminated.astype(bool), b.truncated.astype(bool), infos

    def set_rung(self, rungs: float | np.ndarray) -> None:
        self.batch.set_rung(rungs)

    def action_masks(self) -> np.ndarray:
        return self.batch.mask.astype(bool)

    def close_extras(self, **_: Any) -> None:
        self.batch.close()


if "ghostline/Heist-v0" not in gym.registry:
    gym.register("ghostline/Heist-v0", entry_point="ghostline.heist.gym_env:HeistEnv", vector_entry_point="ghostline.heist.gym_env:HeistVectorEnv")
