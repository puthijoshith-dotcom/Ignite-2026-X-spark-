/**
 * Vehicle type definitions supporting cars, buses, motorcycles, and trucks.
 * Each type defines physical dimensions, kinematics, passenger car unit (PCU)
 * equivalence for density/clearance calculations, and visual palette.
 */

export const VEHICLE_TYPES = {
  car: {
    type: 'car',
    label: 'Car',
    length: 30,
    width: 15,
    maxSpeed: 94,
    accel: 60,
    decel: 135,
    pcu: 1.0,
    spawnWeight: 0.60,
    colors: ['#38bdf8', '#e2e8f0', '#94a3b8', '#60a5fa', '#34d399', '#cbd5e1'],
  },
  motorcycle: {
    type: 'motorcycle',
    label: 'Motorcycle',
    length: 18,
    width: 8,
    maxSpeed: 108,
    accel: 82,
    decel: 150,
    pcu: 0.5,
    spawnWeight: 0.15,
    colors: ['#f59e0b', '#fb7185', '#a78bfa', '#facc15'],
  },
  bus: {
    type: 'bus',
    label: 'Bus',
    length: 52,
    width: 18,
    maxSpeed: 74,
    accel: 36,
    decel: 95,
    pcu: 2.2,
    spawnWeight: 0.12,
    colors: ['#f97316', '#eab308', '#0ea5e9'],
  },
  truck: {
    type: 'truck',
    label: 'Truck',
    length: 46,
    width: 18,
    maxSpeed: 78,
    accel: 38,
    decel: 102,
    pcu: 2.0,
    spawnWeight: 0.13,
    colors: ['#64748b', '#475569', '#94a3b8', '#78716c'],
  },
};

export const VEHICLE_TYPE_LIST = Object.values(VEHICLE_TYPES);
const TOTAL_WEIGHT = VEHICLE_TYPE_LIST.reduce((sum, item) => sum + item.spawnWeight, 0);

/**
 * Selects a vehicle type using weighted random sampling.
 */
export function pickVehicleType(rng = Math.random) {
  let roll = rng() * TOTAL_WEIGHT;
  for (const spec of VEHICLE_TYPE_LIST) {
    roll -= spec.spawnWeight;
    if (roll <= 0) {
      const color = spec.colors[Math.floor(rng() * spec.colors.length) % spec.colors.length];
      return { spec, color };
    }
  }
  const fallback = VEHICLE_TYPES.car;
  return { spec: fallback, color: fallback.colors[0] };
}
