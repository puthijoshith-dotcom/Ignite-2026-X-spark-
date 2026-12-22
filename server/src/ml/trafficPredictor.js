import { DEFAULT_TIMING, DIRECTIONS } from '../../../src/core/constants.js';
import {
  evaluatePredictions,
  predictRidge,
  trainRidgeRegression,
} from './ridgeRegression.js';
import {
  extractFeatures,
  FEATURE_NAMES,
  FORECAST_HORIZON_SEC,
  generateSyntheticTrainingSamples,
  loadHistoricalTrainingSamples,
  MIN_HISTORICAL_SAMPLES,
} from './trainingData.js';

function deterministicShuffle(items, seed = 1337) {
  const arr = [...items];
  let s = seed >>> 0;
  for (let i = arr.length - 1; i > 0; i--) {
    s = (1664525 * s + 1013904223) >>> 0;
    const j = s % (i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

export function classifyCongestion(predictedQueue, predictedDemandPerMin) {
  const load = predictedQueue + predictedDemandPerMin * 0.2;
  if (load >= 14) return 'CRITICAL';
  if (load >= 9) return 'HIGH';
  if (load >= 4.5) return 'MODERATE';
  return 'LOW';
}

export function recommendGreenDurations(predictionsByDir, timing = DEFAULT_TIMING) {
  const minG = Number(timing.dynamicMinGreen ?? DEFAULT_TIMING.dynamicMinGreen);
  const maxG = Number(timing.dynamicMaxGreen ?? DEFAULT_TIMING.dynamicMaxGreen);

  const nsQueue =
    predictionsByDir.NORTH.predictedQueueLength + predictionsByDir.SOUTH.predictedQueueLength;
  const ewQueue =
    predictionsByDir.EAST.predictedQueueLength + predictionsByDir.WEST.predictedQueueLength;

  const nsDemand =
    predictionsByDir.NORTH.predictedDemandPerMin + predictionsByDir.SOUTH.predictedDemandPerMin;
  const ewDemand =
    predictionsByDir.EAST.predictedDemandPerMin + predictionsByDir.WEST.predictedDemandPerMin;

  const nsPressure = nsQueue * 1.4 + nsDemand * 0.35;
  const ewPressure = ewQueue * 1.4 + ewDemand * 0.35;
  const totalPressure = nsPressure + ewPressure;
  const span = Math.max(0, maxG - minG);

  const nsShare = totalPressure > 0.2 ? nsPressure / totalPressure : 0.5;
  const ewShare = totalPressure > 0.2 ? ewPressure / totalPressure : 0.5;

  const nsGreen = Math.round(
    Math.max(minG, Math.min(maxG, minG + span * Math.min(1, Math.max(0, (nsShare - 0.15) / 0.7))))
  );
  const ewGreen = Math.round(
    Math.max(minG, Math.min(maxG, minG + span * Math.min(1, Math.max(0, (ewShare - 0.15) / 0.7))))
  );

  return {
    NS: nsGreen,
    EW: ewGreen,
    bounds: { minGreen: minG, maxGreen: maxG },
    priorityPhase: nsPressure >= ewPressure ? 'NS' : 'EW',
    nsPressure: Number(nsPressure.toFixed(2)),
    ewPressure: Number(ewPressure.toFixed(2)),
  };
}

function trainAndEvaluateDirection(dirSamples, lambda = 1.5) {
  const shuffled = deterministicShuffle(dirSamples, 4242);
  const splitIdx = Math.max(4, Math.floor(shuffled.length * 0.8));
  const trainSet = shuffled.slice(0, splitIdx);
  const testSet = shuffled.slice(splitIdx);

  const XTrain = trainSet.map((s) => s.features);
  const yDemandTrain = trainSet.map((s) => s.targetDemandPerMin);
  const yQueueTrain = trainSet.map((s) => s.targetQueueLength);

  const demandModel = trainRidgeRegression(XTrain, yDemandTrain, lambda);
  const queueModel = trainRidgeRegression(XTrain, yQueueTrain, lambda);

  const demandActual = testSet.map((s) => s.targetDemandPerMin);
  const demandPred = testSet.map((s) => predictRidge(demandModel, s.features, 0, 120));
  const queueActual = testSet.map((s) => s.targetQueueLength);
  const queuePred = testSet.map((s) => predictRidge(queueModel, s.features, 0, 30));

  return {
    demandModel,
    queueModel,
    trainCount: trainSet.length,
    testCount: testSet.length,
    demandMetrics: evaluatePredictions(demandActual, demandPred),
    queueMetrics: evaluatePredictions(queueActual, queuePred),
  };
}

function averageMetric(perDir, targetKey, metricKey) {
  const sum = DIRECTIONS.reduce((acc, d) => acc + perDir[d][targetKey][metricKey], 0);
  return Number((sum / DIRECTIONS.length).toFixed(3));
}

export function trainTrafficPredictor(db, { forceSynthetic = false } = {}) {
  const historical = forceSynthetic
    ? { NORTH: [], SOUTH: [], EAST: [], WEST: [] }
    : loadHistoricalTrainingSamples(db);

  const historicalCount = DIRECTIONS.reduce((acc, d) => acc + historical[d].length, 0);

  let synthetic = { NORTH: [], SOUTH: [], EAST: [], WEST: [] };
  let syntheticCount = 0;
  let dataSource = 'historical_sqlite';

  if (historicalCount < MIN_HISTORICAL_SAMPLES) {
    synthetic = generateSyntheticTrainingSamples();
    syntheticCount = DIRECTIONS.reduce((acc, d) => acc + synthetic[d].length, 0);
    dataSource = historicalCount > 0 ? 'hybrid_sqlite_and_synthetic' : 'synthetic_simulation_engine';
  }

  const models = {};
  const evaluationPerDir = {};

  for (const dir of DIRECTIONS) {
    const combined = [...historical[dir], ...synthetic[dir]];
    const trained = trainAndEvaluateDirection(combined, 1.5);
    models[dir] = {
      demandModel: trained.demandModel,
      queueModel: trained.queueModel,
    };
    evaluationPerDir[dir] = {
      sampleCount: combined.length,
      trainCount: trained.trainCount,
      testCount: trained.testCount,
      demand: trained.demandMetrics,
      queue: trained.queueMetrics,
    };
  }

  const evaluation = {
    horizonSec: FORECAST_HORIZON_SEC,
    demand: {
      mae: averageMetric(evaluationPerDir, 'demand', 'mae'),
      rmse: averageMetric(evaluationPerDir, 'demand', 'rmse'),
      r2: averageMetric(evaluationPerDir, 'demand', 'r2'),
      unit: 'vehicles/min',
    },
    queue: {
      mae: averageMetric(evaluationPerDir, 'queue', 'mae'),
      rmse: averageMetric(evaluationPerDir, 'queue', 'rmse'),
      r2: averageMetric(evaluationPerDir, 'queue', 'r2'),
      unit: 'vehicles',
    },
    perDirection: evaluationPerDir,
  };

  const totalSamples = historicalCount + syntheticCount;
  const info = db
    .prepare(`
      INSERT INTO ml_models (
        algorithm, horizon_sec, data_source,
        historical_samples, synthetic_samples, total_samples,
        demand_mae, demand_rmse, demand_r2,
        queue_mae, queue_rmse, queue_r2,
        feature_names_json, weights_json, evaluation_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      'Multivariate Ridge Regression (L2=1.5)',
      FORECAST_HORIZON_SEC,
      dataSource,
      historicalCount,
      syntheticCount,
      totalSamples,
      evaluation.demand.mae,
      evaluation.demand.rmse,
      evaluation.demand.r2,
      evaluation.queue.mae,
      evaluation.queue.rmse,
      evaluation.queue.r2,
      JSON.stringify(FEATURE_NAMES),
      JSON.stringify(models),
      JSON.stringify(evaluation)
    );

  return getModelById(db, Number(info.lastInsertRowid), false);
}

export function mapModelRow(row, includeWeights = false) {
  if (!row) return null;
  const mapped = {
    id: row.id,
    algorithm: row.algorithm,
    horizonSec: row.horizon_sec,
    dataSource: row.data_source,
    historicalSamples: row.historical_samples,
    syntheticSamples: row.synthetic_samples,
    totalSamples: row.total_samples,
    metrics: {
      demand: {
        mae: row.demand_mae,
        rmse: row.demand_rmse,
        r2: row.demand_r2,
        unit: 'vehicles/min',
      },
      queue: {
        mae: row.queue_mae,
        rmse: row.queue_rmse,
        r2: row.queue_r2,
        unit: 'vehicles',
      },
    },
    featureNames: JSON.parse(row.feature_names_json),
    evaluation: JSON.parse(row.evaluation_json),
    createdAt: row.created_at,
  };
  if (includeWeights) {
    mapped.weights = JSON.parse(row.weights_json);
  }
  return mapped;
}

export function getModelById(db, id, includeWeights = false) {
  const row = db.prepare('SELECT * FROM ml_models WHERE id = ?').get(id);
  return mapModelRow(row, includeWeights);
}

export function getLatestModel(db, includeWeights = false) {
  const row = db.prepare('SELECT * FROM ml_models ORDER BY id DESC LIMIT 1').get();
  return mapModelRow(row, includeWeights);
}

export function runTrafficPrediction(
  db,
  { directions, simTime = 0, scenarioId = 'asymmetric', timing = DEFAULT_TIMING, sessionId = null }
) {
  let model = getLatestModel(db, true);
  if (!model) {
    trainTrafficPredictor(db);
    model = getLatestModel(db, true);
  }

  const perDirection = {};
  for (const dir of DIRECTIONS) {
    const curStats = directions[dir] || {};
    const features = extractFeatures(curStats, simTime, scenarioId);
    const dirModels = model.weights[dir];

    const predictedDemandPerMin = Number(
      predictRidge(dirModels.demandModel, features, 0, 120).toFixed(2)
    );
    const predictedQueueLength = Number(
      predictRidge(dirModels.queueModel, features, 0, 30).toFixed(1)
    );
    const congestionLevel = classifyCongestion(predictedQueueLength, predictedDemandPerMin);

    perDirection[dir] = {
      currentQueue: Number(curStats.queueLength ?? 0),
      currentArrivalPerMin: Number(((curStats.arrivalRate ?? 0) * 60).toFixed(1)),
      predictedDemandPerMin,
      expectedArrivalsInHorizon: Number(
        ((predictedDemandPerMin / 60) * model.horizonSec).toFixed(1)
      ),
      predictedQueueLength,
      congestionLevel,
    };
  }

  const recommendedGreen = recommendGreenDurations(perDirection, timing);
  const overallQueue = DIRECTIONS.reduce((acc, d) => acc + perDirection[d].predictedQueueLength, 0);
  const overallDemand = DIRECTIONS.reduce(
    (acc, d) => acc + perDirection[d].predictedDemandPerMin,
    0
  );
  const overallCongestion = classifyCongestion(overallQueue / 2, overallDemand / 2);

  const info = db
    .prepare(`
      INSERT INTO ml_predictions (
        model_id, session_id, scenario_id, sim_time, horizon_sec,
        overall_congestion, recommended_ns_green, recommended_ew_green,
        priority_phase, predictions_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      model.id,
      sessionId || null,
      scenarioId,
      Number(simTime) || 0,
      model.horizonSec,
      overallCongestion,
      recommendedGreen.NS,
      recommendedGreen.EW,
      recommendedGreen.priorityPhase,
      JSON.stringify(perDirection)
    );

  const saved = db.prepare('SELECT * FROM ml_predictions WHERE id = ?').get(info.lastInsertRowid);
  return mapPredictionRow(saved, model);
}

export function mapPredictionRow(row, modelMeta = null) {
  if (!row) return null;
  return {
    id: row.id,
    modelId: row.model_id,
    sessionId: row.session_id,
    scenarioId: row.scenario_id,
    simTime: row.sim_time,
    horizonSec: row.horizon_sec,
    overallCongestion: row.overall_congestion,
    recommendedGreen: {
      NS: row.recommended_ns_green,
      EW: row.recommended_ew_green,
      priorityPhase: row.priority_phase,
    },
    directions: JSON.parse(row.predictions_json),
    model: modelMeta
      ? {
          id: modelMeta.id,
          algorithm: modelMeta.algorithm,
          dataSource: modelMeta.dataSource,
          metrics: modelMeta.metrics,
        }
      : undefined,
    createdAt: row.created_at,
  };
}

export function listPredictions(db, limit = 20) {
  const parsedLimit = Math.min(100, Math.max(1, Number(limit) || 20));
  const rows = db
    .prepare('SELECT * FROM ml_predictions ORDER BY id DESC LIMIT ?')
    .all(parsedLimit);
  return rows.map((r) => mapPredictionRow(r));
}
