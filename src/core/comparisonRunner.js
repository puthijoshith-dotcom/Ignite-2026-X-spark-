import {
  CONTROLLER_MODES,
  DIRECTIONS,
  FIXED_TIME_STEP,
  SCENARIOS,
} from './constants.js';
import { createSeededRng } from './rng.js';
import { getEffectiveArrivalRates, TrafficEngine } from './trafficEngine.js';
import { pickVehicleType } from './vehicleTypes.js';

/**
 * Generates an identical, reproducible arrival schedule for both controllers
 * so the Fixed vs Dynamic comparison is strictly fair.
 */
export function generateArrivalSchedule({
  durationSec = 180,
  scenarioId = 'asymmetric',
  baseRates = null,
  seed = 424242,
}) {
  const rng = createSeededRng(seed);
  const scenario = SCENARIOS[scenarioId] ?? SCENARIOS.asymmetric;
  const rates = baseRates ?? scenario.rates;
  const schedule = [];
  const dt = FIXED_TIME_STEP;

  for (let t = 0; t < durationSec; t += dt) {
    const activeRates = getEffectiveArrivalRates(rates, scenarioId, t);
    for (const dir of DIRECTIONS) {
      const rate = activeRates[dir] ?? 0;
      if (rate <= 0) continue;
      const prob = 1 - Math.exp(-rate * dt);
      if (rng() < prob) {
        const picked = pickVehicleType(rng);
        schedule.push({
          time: Number(t.toFixed(3)),
          direction: dir,
          spec: picked.spec,
          color: picked.color,
        });
      }
    }
  }

  return schedule;
}

/**
 * Runs a single headless simulation to completion for a given controller mode.
 */
function runSingleBenchmark({ mode, schedule, durationSec, timing, scenarioId, baseRates, seed }) {
  const engine = new TrafficEngine({
    mode,
    scenarioId,
    arrivalRates: baseRates,
    timing,
    seed,
    arrivalSchedule: schedule,
  });

  const totalSteps = Math.round(durationSec / FIXED_TIME_STEP);
  const timeline = [];
  const sampleEverySteps = Math.round(5 / FIXED_TIME_STEP);

  for (let i = 0; i < totalSteps; i++) {
    engine.step(FIXED_TIME_STEP);
    if ((i + 1) % sampleEverySteps === 0 || i === totalSteps - 1) {
      timeline.push({
        time: Math.round(engine.simTime),
        avgWait: Number(engine.metrics.averageWaitingTime.toFixed(2)),
        totalQueue: engine.metrics.totalQueueLength,
        passed: engine.metrics.totalVehiclesPassed,
      });
    }
  }

  return {
    mode,
    durationSec,
    totalVehiclesPassed: engine.metrics.totalVehiclesPassed,
    totalArrived: Object.values(engine.metrics.vehicleTypeCounts).reduce((a, b) => a + b, 0),
    remainingAtEnd: engine.metrics.totalActiveVehicles,
    averageWaitingTime: Number(engine.metrics.averageWaitingTime.toFixed(2)),
    avgCompletedWaitTime: Number(engine.metrics.avgCompletedWaitTime.toFixed(2)),
    maxQueueLength: engine.metrics.maxQueueLength,
    maxTotalQueueLength: engine.metrics.maxTotalQueueLength,
    averageQueueLength: Number(engine.metrics.averageQueueLength.toFixed(2)),
    throughputPerMinute: Number(engine.metrics.throughputPerMinute.toFixed(1)),
    safetyViolations: engine.signal.safetyViolations,
    phaseSwitches: engine.signal.phaseSwitchCount,
    directions: engine.metrics.directions,
    timeline,
  };
}

/**
 * Runs a fair Fixed-Time vs Dynamic Adaptive comparison using the exact same
 * generated arrival stream, timing limits, and physics step.
 */
export function runFairComparison({
  durationSec = 180,
  scenarioId = 'asymmetric',
  baseRates = null,
  timing = undefined,
  seed = 424242,
} = {}) {
  const schedule = generateArrivalSchedule({ durationSec, scenarioId, baseRates, seed });
  const fixed = runSingleBenchmark({
    mode: CONTROLLER_MODES.FIXED,
    schedule,
    durationSec,
    timing,
    scenarioId,
    baseRates,
    seed,
  });
  const dynamic = runSingleBenchmark({
    mode: CONTROLLER_MODES.DYNAMIC,
    schedule,
    durationSec,
    timing,
    scenarioId,
    baseRates,
    seed,
  });
  const mlAssisted = runSingleBenchmark({
    mode: CONTROLLER_MODES.ML_ASSISTED,
    schedule,
    durationSec,
    timing,
    scenarioId,
    baseRates,
    seed,
  });

  const pctDiff = (base, next) => {
    if (base === 0) return 0;
    return Number((((next - base) / base) * 100).toFixed(1));
  };

  return {
    scenarioId,
    durationSec,
    seed,
    totalScheduledArrivals: schedule.length,
    fixed,
    dynamic,
    mlAssisted,
    deltas: {
      // Negative = reduction (better for wait/queue); Positive = increase (better for throughput)
      avgWaitPct: pctDiff(fixed.averageWaitingTime, dynamic.averageWaitingTime),
      passedPct: pctDiff(fixed.totalVehiclesPassed, dynamic.totalVehiclesPassed),
      maxQueuePct: pctDiff(fixed.maxQueueLength, dynamic.maxQueueLength),
      avgQueuePct: pctDiff(fixed.averageQueueLength, dynamic.averageQueueLength),
      mlAvgWaitPct: pctDiff(fixed.averageWaitingTime, mlAssisted.averageWaitingTime),
      mlPassedPct: pctDiff(fixed.totalVehiclesPassed, mlAssisted.totalVehiclesPassed),
    },
  };
}
