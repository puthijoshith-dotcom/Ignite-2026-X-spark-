/**
 * Optional Scenario Configuration: Environments, Weather, Random Events,
 * Pedestrians, Emergency Vehicles, and Custom Scenery.
 *
 * Pure module — no DOM or React dependencies.
 * All optional toggles default to FALSE so the base simulation stays unchanged.
 */

export const ENVIRONMENTS = {
  city: {
    id: 'city',
    label: 'City',
    bgColor: '#0f172a',
    blockColor: '#162231',
    blockStroke: 'rgba(148, 163, 184, 0.08)',
    sidewalkColor: '#263244',
    roadColor: '#1e2634',
    accent: '#38bdf8',
    events: ['accident', 'roadwork'],
  },
  mountain: {
    id: 'mountain',
    label: 'Mountain',
    bgColor: '#18212b',
    blockColor: '#25313d',
    blockStroke: 'rgba(203, 213, 225, 0.14)',
    sidewalkColor: '#374151',
    roadColor: '#232933',
    accent: '#94a3b8',
    events: ['rockslide'],
  },
  desert: {
    id: 'desert',
    label: 'Desert',
    bgColor: '#422c17',
    blockColor: '#694726',
    blockStroke: 'rgba(251, 191, 36, 0.16)',
    sidewalkColor: '#8c6b45',
    roadColor: '#2b2622',
    accent: '#f59e0b',
    events: ['camels'],
  },
  countryside: {
    id: 'countryside',
    label: 'Countryside',
    bgColor: '#11261a',
    blockColor: '#1c3d29',
    blockStroke: 'rgba(74, 222, 128, 0.14)',
    sidewalkColor: '#38463e',
    roadColor: '#20262b',
    accent: '#22c55e',
    events: ['animals'],
  },
};

export const WEATHER_CONDITIONS = {
  sunny: {
    id: 'sunny',
    label: 'Sunny',
    speedMultiplier: 1.0,
    accelMultiplier: 1.0,
    visibility: 1.0,
    overlayColor: null,
    particleType: null,
  },
  cloudy: {
    id: 'cloudy',
    label: 'Cloudy',
    speedMultiplier: 0.94,
    accelMultiplier: 0.96,
    visibility: 0.92,
    overlayColor: 'rgba(51, 65, 85, 0.14)',
    particleType: null,
  },
  rainy: {
    id: 'rainy',
    label: 'Rain',
    speedMultiplier: 0.78,
    accelMultiplier: 0.82,
    visibility: 0.82,
    overlayColor: 'rgba(15, 23, 42, 0.22)',
    particleType: 'rain',
  },
  heavy_rain: {
    id: 'heavy_rain',
    label: 'Heavy Rain',
    speedMultiplier: 0.62,
    accelMultiplier: 0.68,
    visibility: 0.62,
    overlayColor: 'rgba(15, 23, 42, 0.36)',
    particleType: 'heavy_rain',
  },
  foggy: {
    id: 'foggy',
    label: 'Fog',
    speedMultiplier: 0.65,
    accelMultiplier: 0.75,
    visibility: 0.55,
    overlayColor: 'rgba(203, 213, 225, 0.30)',
    particleType: 'fog',
  },
  snowy: {
    id: 'snowy',
    label: 'Snow',
    speedMultiplier: 0.62,
    accelMultiplier: 0.60,
    visibility: 0.72,
    overlayColor: 'rgba(226, 232, 240, 0.22)',
    particleType: 'snow',
  },
  sandstorm: {
    id: 'sandstorm',
    label: 'Sandstorm',
    speedMultiplier: 0.56,
    accelMultiplier: 0.65,
    visibility: 0.45,
    overlayColor: 'rgba(180, 120, 50, 0.34)',
    particleType: 'sand',
  },
};

export const INCIDENT_TYPES = {
  rockslide: {
    id: 'rockslide',
    label: 'Rockslide',
    category: 'incident',
    env: 'mountain',
    length: 34,
    defaultDuration: 22,
    color: '#64748b',
  },
  camels: {
    id: 'camels',
    label: 'Camels Crossing',
    category: 'animal',
    env: 'desert',
    length: 28,
    defaultDuration: 15,
    color: '#d97706',
  },
  accident: {
    id: 'accident',
    label: 'Vehicle Accident',
    category: 'accident',
    env: 'city',
    length: 38,
    defaultDuration: 24,
    color: '#ef4444',
  },
  roadwork: {
    id: 'roadwork',
    label: 'Roadwork Zone',
    category: 'incident',
    env: 'city',
    length: 44,
    defaultDuration: 28,
    color: '#f59e0b',
  },
  animals: {
    id: 'animals',
    label: 'Animal Crossing',
    category: 'animal',
    env: 'countryside',
    length: 26,
    defaultDuration: 14,
    color: '#a16207',
  },
};

export const PEDESTRIAN_TYPES = [
  { id: 'child', label: 'Child', speed: 24, radius: 3.6 },
  { id: 'adult', label: 'Adult', speed: 34, radius: 4.5 },
  { id: 'elderly', label: 'Elderly', speed: 19, radius: 4.4 },
  { id: 'wheelchair', label: 'Wheelchair User', speed: 21, radius: 5.2 },
];

export const PEDESTRIAN_SKIN_TONES = ['#f5d0b5', '#e6b89c', '#c68642', '#8d5524', '#5c3818'];
export const PEDESTRIAN_SHIRTS = ['#38bdf8', '#f43f5e', '#22c55e', '#eab308', '#a78bfa', '#fb923c', '#e2e8f0'];

export const EMERGENCY_TYPES = {
  ambulance: {
    id: 'ambulance',
    type: 'ambulance',
    label: 'Ambulance',
    length: 34,
    width: 15,
    maxSpeed: 108,
    accel: 68,
    decel: 95,
    pcu: 1.5,
    colors: ['#f8fafc'],
    accent: '#ef4444',
  },
  fire_engine: {
    id: 'fire_engine',
    type: 'fire_engine',
    label: 'Fire Engine',
    length: 44,
    width: 17,
    maxSpeed: 98,
    accel: 54,
    decel: 84,
    pcu: 2.0,
    colors: ['#dc2626'],
    accent: '#facc15',
  },
  police: {
    id: 'police',
    type: 'police',
    label: 'Police Vehicle',
    length: 28,
    width: 14,
    maxSpeed: 118,
    accel: 78,
    decel: 105,
    pcu: 1.2,
    colors: ['#1e3a8a'],
    accent: '#38bdf8',
  },
};

export const LANE_SUB_OFFSETS = [20, 44]; // Inner lane (near center), outer lane (near curb)

export const DEFAULT_SCENARIO_CONFIG = {
  environment: 'city',
  weather: 'sunny',
  eventProbability: 0.04, // chance per second when enabled
  eventDuration: 18,
  toggles: {
    pedestrians: false,
    laneChanging: false,
    weatherEffects: false,
    randomIncidents: false,
    emergencyVehicles: false,
    animalCrossings: false,
    accidents: false,
    customScenery: false,
  },
};

export function createDefaultScenarioConfig() {
  return {
    ...DEFAULT_SCENARIO_CONFIG,
    toggles: { ...DEFAULT_SCENARIO_CONFIG.toggles },
  };
}

/**
 * Checks whether a point/box in world space overlaps the protected road/intersection corridor.
 * Custom scenery must NEVER cover roads, intersections, lane markings, signals, or vehicle paths.
 */
export function isInsideRoadCorridor(x, y, halfSize = 20) {
  const minBound = 400 - 64 - 22; // 314 (includes sidewalk/signals margin)
  const maxBound = 400 + 64 + 22; // 486
  return (x + halfSize > minBound && x - halfSize < maxBound) ||
         (y + halfSize > minBound && y - halfSize < maxBound);
}

/**
 * Clamps a custom scenery object's coordinates into the nearest safe corner quadrant
 * outside the road corridor.
 */
export function clampSceneryToSafeZone(x, y, size = 40) {
  const half = size / 2;
  const minBound = 400 - 64 - 24; // 312
  const maxBound = 400 + 64 + 24; // 488

  let nx = Math.max(half + 4, Math.min(800 - half - 4, Number(x) || 120));
  let ny = Math.max(half + 4, Math.min(800 - half - 4, Number(y) || 120));

  if (nx + half > minBound && nx - half < maxBound) {
    nx = nx < 400 ? minBound - half - 2 : maxBound + half + 2;
  }
  if (ny + half > minBound && ny - half < maxBound) {
    ny = ny < 400 ? minBound - half - 2 : maxBound + half + 2;
  }

  return {
    x: Math.round(Math.max(half + 4, Math.min(800 - half - 4, nx))),
    y: Math.round(Math.max(half + 4, Math.min(800 - half - 4, ny))),
  };
}
