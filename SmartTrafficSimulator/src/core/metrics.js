import {
  ARRIVAL_WINDOW_SEC,
  DIRECTIONS,
  GEOMETRY,
  LANE_POSITIONS,
  WAIT_SPEED_THRESHOLD,
} from './constants.js';

/**
 * Computes real-time per-direction and aggregate metrics strictly from live
 * simulation state. No synthetic or hardcoded figures.
 */
export function createEmptyMetrics() {
  const directions = {};
  for (const dir of DIRECTIONS) {
    directions[dir] = {
      queueLength: 0,
      queuePcu: 0,
      waitingCount: 0,
      approachCount: 0,
      avgWaitingTime: 0,
      maxCurrentWait: 0,
      maxQueueLength: 0,
      vehiclesPassed: 0,
      density: 0,
      arrivalRate: 0,
      cumulativeQueueSamples: 0,
      avgQueueLength: 0,
      avgPassWaitTime: 0,
    };
  }

  return {
    directions,
    totalVehiclesPassed: 0,
    totalActiveVehicles: 0,
    totalQueueLength: 0,
    totalWaitingVehicles: 0,
    averageWaitingTime: 0,     // Combined average waiting time across passed + currently waiting vehicles
    avgCompletedWaitTime: 0,   // Average wait of vehicles that have cleared the intersection
    maxQueueLength: 0,         // Peak single-direction queue observed
    maxTotalQueueLength: 0,    // Peak intersection-wide queue observed
    averageQueueLength: 0,     // Time-averaged total intersection queue length
    averageDensity: 0,         // Mean approach occupancy [0..1]
    throughputPerMinute: 0,    // Vehicles passed per minute of simulation time
  };
}

export function createMetricsAccumulator() {
  const perDir = {};
  for (const dir of DIRECTIONS) {
    perDir[dir] = {
      maxQueueLength: 0,
      queueSum: 0,
      passedCount: 0,
      completedWaitSum: 0,
      arrivalTimestamps: [],
    };
  }
  return {
    perDir,
    sampleCount: 0,
    totalQueueSum: 0,
    maxSingleQueue: 0,
    maxTotalQueue: 0,
    totalPassed: 0,
    totalCompletedWaitSum: 0,
    vehicleTypeCounts: { car: 0, motorcycle: 0, bus: 0, truck: 0 },
  };
}

/**
 * Records a new vehicle arrival timestamp for rolling arrival-rate calculations.
 */
export function recordArrival(accumulator, direction, simTime, vehicleType) {
  const d = accumulator.perDir[direction];
  d.arrivalTimestamps.push(simTime);
  // Prune timestamps older than the rolling window
  const cutoff = simTime - ARRIVAL_WINDOW_SEC;
  while (d.arrivalTimestamps.length > 0 && d.arrivalTimestamps[0] < cutoff) {
    d.arrivalTimestamps.shift();
  }
  if (accumulator.vehicleTypeCounts[vehicleType] !== undefined) {
    accumulator.vehicleTypeCounts[vehicleType] += 1;
  }
}

/**
 * Records a vehicle that has successfully cleared the intersection box.
 */
export function recordVehiclePassed(accumulator, vehicle) {
  const d = accumulator.perDir[vehicle.direction];
  d.passedCount += 1;
  d.completedWaitSum += vehicle.waitTime;
  accumulator.totalPassed += 1;
  accumulator.totalCompletedWaitSum += vehicle.waitTime;
}

/**
 * Samples current simulation state and returns a fresh metrics snapshot.
 */
export function computeMetricsSnapshot(lanes, accumulator, simTime, advanceSamples = true, backlog = null) {
  const directions = {};
  let totalActive = 0;
  let totalQueue = 0;
  let totalWaiting = 0;
  let totalDensity = 0;
  let currentWaitSumAll = 0;
  let currentWaitingVehiclesAll = 0;

  // Average wait = total wait / every arrived vehicle (passed, on road, or backlogged),
  // including vehicles that never had to stop
  let allTrackedWaitSum = accumulator.totalCompletedWaitSum;
  let allTrackedCount = accumulator.totalPassed;

  if (advanceSamples) {
    accumulator.sampleCount += 1;
  }

  for (const dir of DIRECTIONS) {
    const lane = lanes[dir];
    const acc = accumulator.perDir[dir];

    // Prune rolling arrival window
    const cutoff = simTime - ARRIVAL_WINDOW_SEC;
    while (acc.arrivalTimestamps.length > 0 && acc.arrivalTimestamps[0] < cutoff) {
      acc.arrivalTimestamps.shift();
    }

    let queueLength = 0;
    let queuePcu = 0;
    let waitingCount = 0;
    let approachCount = 0;
    let approachVehicleLengthSum = 0;
    let dirWaitSum = 0;
    let maxCurrentWait = 0;

    for (const v of lane) {
      totalActive += 1;

      const beforeStopLine = v.s <= LANE_POSITIONS.STOP_LINE_S + 2;
      if (beforeStopLine && !v.crossed) {
        approachCount += 1;
        approachVehicleLengthSum += v.length + GEOMETRY.MIN_VEHICLE_GAP;

        if (v.speed < WAIT_SPEED_THRESHOLD) {
          queueLength += 1;
          queuePcu += v.pcu;
          waitingCount += 1;
          dirWaitSum += v.waitTime;
          currentWaitSumAll += v.waitTime;
          currentWaitingVehiclesAll += 1;
          if (v.waitTime > maxCurrentWait) maxCurrentWait = v.waitTime;
        }
      }

      if (!v.crossed) {
        allTrackedWaitSum += v.waitTime;
        allTrackedCount += 1;
      }
    }

    // Vehicles still upstream of the visible lane are queued and waiting too
    for (const b of backlog?.[dir] ?? []) {
      totalActive += 1;
      approachCount += 1;
      approachVehicleLengthSum += b.spec.length + GEOMETRY.MIN_VEHICLE_GAP;
      queueLength += 1;
      queuePcu += b.spec.pcu;
      waitingCount += 1;
      dirWaitSum += b.waitTime;
      currentWaitSumAll += b.waitTime;
      currentWaitingVehiclesAll += 1;
      if (b.waitTime > maxCurrentWait) maxCurrentWait = b.waitTime;
      allTrackedWaitSum += b.waitTime;
      allTrackedCount += 1;
    }

    // Approach lane occupancy density clamped to [0, 1]
    const density = Math.min(1, approachVehicleLengthSum / GEOMETRY.APPROACH_ZONE_LENGTH);
    const effectiveWindow = Math.max(1, Math.min(ARRIVAL_WINDOW_SEC, simTime || 1));
    const arrivalRate = acc.arrivalTimestamps.length / effectiveWindow;

    if (advanceSamples) {
      acc.queueSum += queueLength;
      if (queueLength > acc.maxQueueLength) {
        acc.maxQueueLength = queueLength;
      }
      if (queueLength > accumulator.maxSingleQueue) {
        accumulator.maxSingleQueue = queueLength;
      }
    }

    const avgQueueLength = accumulator.sampleCount > 0 ? acc.queueSum / accumulator.sampleCount : 0;

    directions[dir] = {
      queueLength,
      queuePcu: Number(queuePcu.toFixed(2)),
      waitingCount,
      approachCount,
      avgWaitingTime: waitingCount > 0 ? dirWaitSum / waitingCount : 0,
      maxCurrentWait,
      maxQueueLength: acc.maxQueueLength,
      vehiclesPassed: acc.passedCount,
      density,
      arrivalRate,
      avgQueueLength,
      avgPassWaitTime: acc.passedCount > 0 ? acc.completedWaitSum / acc.passedCount : 0,
    };

    totalQueue += queueLength;
    totalWaiting += waitingCount;
    totalDensity += density;
  }

  if (advanceSamples) {
    accumulator.totalQueueSum += totalQueue;
    if (totalQueue > accumulator.maxTotalQueue) {
      accumulator.maxTotalQueue = totalQueue;
    }
  }

  const avgCompletedWaitTime =
    accumulator.totalPassed > 0 ? accumulator.totalCompletedWaitSum / accumulator.totalPassed : 0;
  const averageWaitingTime = allTrackedCount > 0 ? allTrackedWaitSum / allTrackedCount : 0;
  const averageQueueLength =
    accumulator.sampleCount > 0 ? accumulator.totalQueueSum / accumulator.sampleCount : 0;
  const throughputPerMinute = simTime > 1 ? (accumulator.totalPassed / simTime) * 60 : 0;

  return {
    directions,
    totalVehiclesPassed: accumulator.totalPassed,
    totalActiveVehicles: totalActive,
    totalQueueLength: totalQueue,
    totalWaitingVehicles: totalWaiting,
    currentAvgWait: currentWaitingVehiclesAll > 0 ? currentWaitSumAll / currentWaitingVehiclesAll : 0,
    averageWaitingTime,
    avgCompletedWaitTime,
    maxQueueLength: accumulator.maxSingleQueue,
    maxTotalQueueLength: accumulator.maxTotalQueue,
    averageQueueLength,
    averageDensity: totalDensity / DIRECTIONS.length,
    throughputPerMinute,
    vehicleTypeCounts: { ...accumulator.vehicleTypeCounts },
  };
}
