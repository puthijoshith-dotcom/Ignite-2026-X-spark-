import {
  CONTROLLER_MODES,
  DIRECTIONS,
  FIXED_TIME_STEP,
  SCENARIOS,
} from '../../../src/core/constants.js';
import { TrafficEngine } from '../../../src/core/trafficEngine.js';

export const FORECAST_HORIZON_SEC = 15;
export const MIN_HISTORICAL_SAMPLES = 40;

const FEATURE_NAMES = [
  'queueLength',
  'density',
  'avgWaitingTime',
  'arrivalRatePerMin',
  'approachCount',
  'sinPhase',
  'cosPhase',
  'isWaveScenario',
];

export { FEATURE_NAMES };

/**
 * Extracts the fixed-length numerical feature vector for one direction at a point in time.
 */
export function extractFeatures(dirStats, simTime = 0, scenarioId = 'balanced') {
  const wavePeriod = SCENARIOS[scenarioId]?.wavePeriod || 45;
  const angle = (2 * Math.PI * (simTime % (wavePeriod * 2))) / (wavePeriod * 2);

  return [
    Number(dirStats?.queueLength ?? 0),
    Number(dirStats?.density ?? 0),
    Number(dirStats?.avgWaitingTime ?? 0),
    Number((dirStats?.arrivalRate ?? 0) * 60), // convert veh/sec -> veh/min
    Number(dirStats?.approachCount ?? 0),
    Math.sin(angle),
    Math.cos(angle),
    scenarioId === 'wave' ? 1 : 0,
  ];
}

/**
 * Loads historical training pairs (t -> t + FORECAST_HORIZON_SEC) from SQLite.
 * Only rows that contain `direction_metrics_json` with consecutive horizon pairs are used.
 */
export function loadHistoricalTrainingSamples(db) {
  const samples = { NORTH: [], SOUTH: [], EAST: [], WEST: [] };

  const sessions = db
    .prepare('SELECT id, scenario_id FROM simulation_sessions ORDER BY id DESC LIMIT 100')
    .all();

  const metricsStmt = db.prepare(`
    SELECT sim_time, direction_metrics_json
    FROM traffic_metrics
    WHERE session_id = ? AND direction_metrics_json IS NOT NULL
    ORDER BY sim_time ASC
  `);

  for (const session of sessions) {
    const rows = metricsStmt.all(session.id);
    if (rows.length < 2) continue;

    const parsed = rows
      .map((r) => {
        try {
          return { simTime: r.sim_time, directions: JSON.parse(r.direction_metrics_json) };
        } catch {
          return null;
        }
      })
      .filter((r) => r && r.directions);

    for (let i = 0; i < parsed.length; i++) {
      const current = parsed[i];
      // Find earliest snapshot at least FORECAST_HORIZON_SEC later (within 10s tolerance)
      const future = parsed.find(
        (candidate) =>
          candidate.simTime >= current.simTime + FORECAST_HORIZON_SEC - 2 &&
          candidate.simTime <= current.simTime + FORECAST_HORIZON_SEC + 10
      );
      if (!future) continue;

      for (const dir of DIRECTIONS) {
        const curDir = current.directions[dir];
        const futDir = future.directions[dir];
        if (!curDir || !futDir) continue;

        samples[dir].push({
          features: extractFeatures(curDir, current.simTime, session.scenario_id),
          targetDemandPerMin: Number(((futDir.arrivalRate ?? 0) * 60).toFixed(3)),
          targetQueueLength: Number(futDir.queueLength ?? 0),
          source: 'historical',
        });
      }
    }
  }

  return samples;
}

/**
 * Generates clearly-labelled synthetic training data by running the real headless
 * TrafficEngine across all four built-in scenarios with reproducible seeds.
 */
export function generateSyntheticTrainingSamples({
  durationSec = 180,
  sampleIntervalSec = 5,
} = {}) {
  const samples = { NORTH: [], SOUTH: [], EAST: [], WEST: [] };
  const scenarioConfigs = [
    { scenarioId: 'balanced', mode: CONTROLLER_MODES.DYNAMIC, seed: 101 },
    { scenarioId: 'asymmetric', mode: CONTROLLER_MODES.DYNAMIC, seed: 202 },
    { scenarioId: 'asymmetric', mode: CONTROLLER_MODES.FIXED, seed: 303 },
    { scenarioId: 'wave', mode: CONTROLLER_MODES.DYNAMIC, seed: 404 },
    { scenarioId: 'wave', mode: CONTROLLER_MODES.FIXED, seed: 505 },
    { scenarioId: 'heavy', mode: CONTROLLER_MODES.DYNAMIC, seed: 606 },
  ];

  const stepsPerSample = Math.round(sampleIntervalSec / FIXED_TIME_STEP);
  const totalSteps = Math.round(durationSec / FIXED_TIME_STEP);
  const horizonOffset = Math.round(FORECAST_HORIZON_SEC / sampleIntervalSec);

  for (const cfg of scenarioConfigs) {
    const engine = new TrafficEngine({
      mode: cfg.mode,
      scenarioId: cfg.scenarioId,
      seed: cfg.seed,
    });

    const snapshots = [];
    for (let step = 0; step < totalSteps; step++) {
      engine.step(FIXED_TIME_STEP);
      if ((step + 1) % stepsPerSample === 0) {
        const clonedDirs = {};
        for (const dir of DIRECTIONS) {
          clonedDirs[dir] = { ...engine.metrics.directions[dir] };
        }
        snapshots.push({
          simTime: engine.simTime,
          directions: clonedDirs,
        });
      }
    }

    for (let i = 0; i + horizonOffset < snapshots.length; i++) {
      const current = snapshots[i];
      const future = snapshots[i + horizonOffset];
      for (const dir of DIRECTIONS) {
        samples[dir].push({
          features: extractFeatures(current.directions[dir], current.simTime, cfg.scenarioId),
          targetDemandPerMin: Number((future.directions[dir].arrivalRate * 60).toFixed(3)),
          targetQueueLength: Number(future.directions[dir].queueLength),
          source: 'synthetic',
        });
      }
    }
  }

  return samples;
}
