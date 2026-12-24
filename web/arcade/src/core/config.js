// Constants of the released Ghostline contract (src/ghostline/config.py).
// Values that Python derives through libm are copied as the exact doubles the
// reference interpreter produced, so no browser math library can shift them.

export const TILE_SIZE = 32;
export const SIM_HZ = 60;
export const POLICY_REPEAT = 6;
export const PLAYER_RADIUS = 9.0;
export const PLAYER_SPEED = 126.0;
export const PLAYER_PERCEPTION_DISTANCE = 390.0;
export const DASH_SPEED = 226.0;
export const DASH_ENERGY_MAX = 100.0;
export const DASH_DRAIN_PER_SECOND = 34.0;
export const DASH_RECHARGE_PER_SECOND = 23.0;
export const PULSE_RADIUS = 150.0;
export const PULSE_DISABLE_SECONDS = 5.0;
export const HACK_RADIUS = 40.0;
export const DETECTION_GRACE_SECONDS = 0.65;
export const DAMAGE_INVULNERABILITY_SECONDS = 1.75;
export const GUARD_STRIKE_WINDUP_SECONDS = 0.42;
export const DRONE_STRIKE_WINDUP_SECONDS = 0.55;
export const CAMERA_VISION_DISTANCE = 220.0;
export const CAMERA_VISION_COSINE = 0.72;
export const CAMERA_SWEEP_RADIANS = 0.85;
export const GUARD_VISION_BASE_DISTANCE = 205.0;
export const GUARD_VISION_DISTANCE_PER_ALERT = 18.0;
export const GUARD_VISION_COSINE = 0.62;
export const GUARD_GRADE_SPEED_MULTIPLIERS = [1.04, 1.10, 1.16];
export const GUARD_CHASE_SPEED_RATIOS = [0.95, 0.97, 0.99];
export const GUARD_PATROL_DWELL_SECONDS = [0.78, 0.52, 0.36];
export const GUARD_SEARCH_DURATION_MULTIPLIERS = [1.00, 1.18, 1.36];
export const TRACE_MAX = 100.0;
export const LOCAL_GRID_SIZE = 15;
export const MAX_TARGETS = 5;
export const MAX_ENTITIES = 12;
export const RAY_COUNT = 24;
export const ROOM_WIDTH_TILES = 11;
export const ROOM_HEIGHT_TILES = 9;

export const TAU = 6.283185307179586;
// math.acos(0.72) as evaluated by CPython.
export const CAMERA_HALF_ANGLE = 0.7669940078618667;

export const TILE_FLOOR = 0;
export const TILE_WALL = 1;
export const TILE_DOOR = 2;

export const GUARD_MODE = Object.freeze({
  PATROL: 0,
  SUSPICIOUS: 1,
  INVESTIGATE: 2,
  SEARCH: 3,
  CHASE: 4,
  RETURN: 5,
});
export const GUARD_MODE_MAX = 5;
export const GUARD_GRADE = Object.freeze({ STANDARD: 0, INTERCEPTOR: 1, ELITE: 2 });

function tierSpec(number, name, roomColumns, roomRows, terminalCount, quota, cameras, guards, responseDrones, droneTraceThreshold, pulseCharges, missionSeconds, loopChance) {
  return Object.freeze({
    number, name, roomColumns, roomRows, terminalCount, quota, cameras, guards,
    responseDrones, droneTraceThreshold, pulseCharges, missionSeconds, loopChance,
  });
}

export const TIERS = Object.freeze({
  1: tierSpec(1, 'Orientation', 3, 2, 3, 3, 0, 0, false, 101.0, 0, 115, 0.10),
  2: tierSpec(2, 'Surveillance', 3, 2, 4, 4, 2, 0, false, 101.0, 1, 135, 0.24),
  3: tierSpec(3, 'Patrol', 4, 2, 4, 5, 2, 3, false, 101.0, 2, 160, 0.32),
  4: tierSpec(4, 'Countermeasure', 4, 3, 5, 6, 3, 3, false, 101.0, 3, 180, 0.38),
  5: tierSpec(5, 'Lockdown', 5, 3, 5, 7, 4, 3, true, 100.0, 4, 205, 0.46),
  6: tierSpec(6, 'Ghostline', 5, 3, 5, 8, 5, 5, true, 72.0, 3, 225, 0.52),
});
export const MAX_PULSE_CHARGES = 4;
