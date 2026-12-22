/**
 * Core simulation constants and default configurations.
 * Pure module — no DOM or React dependencies.
 */

export const DIRECTIONS = ['NORTH', 'SOUTH', 'EAST', 'WEST'];

export const DIRECTION_LABELS = {
  NORTH: 'North',
  SOUTH: 'South',
  EAST: 'East',
  WEST: 'West',
};

export const SIGNAL_STATES = {
  RED: 'RED',
  YELLOW: 'YELLOW',
  GREEN: 'GREEN',
};

export const PHASES = {
  NS: 'NS',
  EW: 'EW',
};

export const PHASE_DIRECTIONS = {
  NS: ['NORTH', 'SOUTH'],
  EW: ['EAST', 'WEST'],
};

export const OPPOSING_PHASE = {
  NS: 'EW',
  EW: 'NS',
};

export const CONTROLLER_MODES = {
  FIXED: 'FIXED',
  DYNAMIC: 'DYNAMIC',
  ML_ASSISTED: 'ML_ASSISTED',
};

export const SIM_STATUS = {
  IDLE: 'IDLE',
  RUNNING: 'RUNNING',
  PAUSED: 'PAUSED',
};

/**
 * Logical intersection coordinate space (800 x 800 units).
 * Center is at (400, 400).
 * Vehicles travel in 1D progress `s` from 0 (spawn) to TOTAL_LANE_LENGTH (despawn),
 * where `s` denotes the vehicle's FRONT bumper position.
 */
export const GEOMETRY = {
  WORLD_SIZE: 800,
  CENTER: 400,
  HALF_ROAD: 64,       // Road spans [336, 464]
  LANE_OFFSET: 32,     // Right-hand lane center offset from road centerline
  CROSSWALK_WIDTH: 16, // Crosswalk runs from 64 to 80 from center
  STOP_LINE_DIST: 86,  // Stop line sits 86 units from intersection center
  SPAWN_DIST: 430,     // Spawn distance outside center
  DESPAWN_DIST: 470,   // Despawn distance past center
  MIN_VEHICLE_GAP: 11, // Minimum bumper-to-bumper safety clearance (world units)
  APPROACH_ZONE_LENGTH: 344, // Length from spawn to stop line (SPAWN_DIST - STOP_LINE_DIST)
};

export const LANE_POSITIONS = {
  STOP_LINE_S: GEOMETRY.SPAWN_DIST - GEOMETRY.STOP_LINE_DIST, // 344
  BOX_ENTER_S: GEOMETRY.SPAWN_DIST - GEOMETRY.HALF_ROAD,      // 366
  BOX_EXIT_S: GEOMETRY.SPAWN_DIST + GEOMETRY.HALF_ROAD,       // 494
  TOTAL_LANE_LENGTH: GEOMETRY.SPAWN_DIST + GEOMETRY.DESPAWN_DIST, // 900
};

/**
 * Fixed physics simulation step (seconds).
 * Keeps vehicle integration independent of display frame rate.
 */
export const FIXED_TIME_STEP = 0.05; // 20 Hz simulation tick
export const WAIT_SPEED_THRESHOLD = 8; // px/s below which a pre-stopline vehicle is counted as waiting
export const ARRIVAL_WINDOW_SEC = 20;  // Rolling window for arrival rate calculation
export const MAX_VEHICLES_PER_LANE = 16; // Queue physical cap inside visible/approach segment

export const DEFAULT_TIMING = {
  fixedGreenDuration: 15,
  yellowDuration: 3,
  allRedDuration: 1,
  dynamicMinGreen: 8,
  dynamicMaxGreen: 35,
  starvationThreshold: 38, // Max seconds an opposing phase may wait before forced switch
};

export const SCENARIOS = {
  balanced: {
    id: 'balanced',
    label: 'Balanced Flow',
    description: 'Equal traffic demand across all four approaches.',
    rates: { NORTH: 0.24, SOUTH: 0.24, EAST: 0.24, WEST: 0.24 }, // vehicles / sec
  },
  asymmetric: {
    id: 'asymmetric',
    label: 'Asymmetric Rush (N–S)',
    description: 'Heavy North–South arterial corridor with light East–West cross traffic.',
    rates: { NORTH: 0.42, SOUTH: 0.40, EAST: 0.11, WEST: 0.10 },
  },
  wave: {
    id: 'wave',
    label: 'Shifting Wave',
    description: 'Surge alternates between North–South and East–West every 45 seconds.',
    rates: { NORTH: 0.36, SOUTH: 0.34, EAST: 0.14, WEST: 0.14 },
    wave: true,
    wavePeriod: 45,
  },
  heavy: {
    id: 'heavy',
    label: 'Heavy Congestion',
    description: 'High arrival rate across all four approaches testing peak saturation.',
    rates: { NORTH: 0.36, SOUTH: 0.36, EAST: 0.34, WEST: 0.34 },
  },
};

export const DEFAULT_SCENARIO_ID = 'asymmetric';
