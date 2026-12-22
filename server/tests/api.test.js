import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../src/app.js';
import { closeDb, initDatabase, setDb } from '../src/db/database.js';

let server;
let baseUrl;
let db;

const sampleTiming = {
  fixedGreenDuration: 15,
  yellowDuration: 3,
  allRedDuration: 1,
  dynamicMinGreen: 8,
  dynamicMaxGreen: 35,
  starvationThreshold: 38,
};

const sampleRates = {
  NORTH: 0.4,
  SOUTH: 0.38,
  EAST: 0.12,
  WEST: 0.1,
};

async function jsonRequest(path, options = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const body = await res.json();
  return { status: res.status, body };
}

before(async () => {
  db = initDatabase(':memory:');
  setDb(db);
  const app = createApp();
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  closeDb();
});

describe('Smart Traffic Simulator API & SQLite Integration', () => {
  it('GET /api/health returns connected database and seeded config count', async () => {
    const { status, body } = await jsonRequest('/api/health');
    assert.equal(status, 200);
    assert.equal(body.status, 'ok');
    assert.equal(body.database, 'connected');
    assert.ok(body.counts.configs >= 3);
  });

  it('CRUD lifecycle for /api/configs with validation', async () => {
    // Reject invalid timing (min > max)
    const bad = await jsonRequest('/api/configs', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Bad Config',
        timing: { ...sampleTiming, dynamicMinGreen: 40, dynamicMaxGreen: 20 },
      }),
    });
    assert.equal(bad.status, 400);

    // Create valid config
    const created = await jsonRequest('/api/configs', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Rush Hour Test',
        description: 'Custom peak preset',
        timing: { ...sampleTiming, fixedGreenDuration: 18 },
      }),
    });
    assert.equal(created.status, 201);
    const id = created.body.config.id;
    assert.equal(created.body.config.timing.fixedGreenDuration, 18);

    // Read list & single
    const list = await jsonRequest('/api/configs');
    assert.equal(list.status, 200);
    assert.ok(list.body.configs.some((c) => c.id === id));

    const single = await jsonRequest(`/api/configs/${id}`);
    assert.equal(single.status, 200);
    assert.equal(single.body.config.name, 'Rush Hour Test');

    // Update
    const updated = await jsonRequest(`/api/configs/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ name: 'Rush Hour Updated' }),
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.config.name, 'Rush Hour Updated');

    // Delete
    const deleted = await jsonRequest(`/api/configs/${id}`, { method: 'DELETE' });
    assert.equal(deleted.status, 200);
    assert.equal(deleted.body.deleted, true);

    const missing = await jsonRequest(`/api/configs/${id}`);
    assert.equal(missing.status, 404);
  });

  it('saves and retrieves simulation session, metrics, and results', async () => {
    const createRes = await jsonRequest('/api/simulations', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Test Dynamic Run',
        mode: 'DYNAMIC',
        scenarioId: 'asymmetric',
        simDurationSec: 120,
        seed: 20261222,
        timing: sampleTiming,
        arrivalRates: sampleRates,
        metrics: [
          { time: 5, avgWait: 2.1, totalQueue: 3, passed: 2 },
          { time: 10, avgWait: 3.4, totalQueue: 4, passed: 6 },
        ],
        result: {
          averageWaitingTime: 8.5,
          avgCompletedWaitTime: 7.9,
          totalVehiclesPassed: 64,
          maxQueueLength: 7,
          maxTotalQueueLength: 14,
          averageQueueLength: 5.2,
          averageDensity: 0.42,
          throughputPerMinute: 32,
          cycleCount: 6,
          safetyViolations: 0,
        },
      }),
    });

    assert.equal(createRes.status, 201);
    const id = createRes.body.simulation.id;
    assert.equal(createRes.body.simulation.mode, 'DYNAMIC');
    assert.equal(createRes.body.simulation.metrics.length, 2);
    assert.equal(createRes.body.simulation.result.totalVehiclesPassed, 64);

    // Append more metrics
    const appendRes = await jsonRequest(`/api/simulations/${id}/metrics`, {
      method: 'POST',
      body: JSON.stringify({
        metrics: [{ time: 15, avgWait: 4.0, totalQueue: 5, passed: 10 }],
      }),
    });
    assert.equal(appendRes.status, 201);
    assert.equal(appendRes.body.metrics.length, 3);

    // Retrieve metrics and results directly
    const metricsRes = await jsonRequest(`/api/simulations/${id}/metrics`);
    assert.equal(metricsRes.status, 200);
    assert.equal(metricsRes.body.metrics.length, 3);

    const resultsRes = await jsonRequest(`/api/simulations/${id}/results`);
    assert.equal(resultsRes.status, 200);
    assert.equal(resultsRes.body.result.averageWaitingTime, 8.5);

    // Filter list
    const filtered = await jsonRequest('/api/simulations?mode=DYNAMIC');
    assert.equal(filtered.status, 200);
    assert.ok(filtered.body.simulations.some((s) => s.id === id));

    const emptyFilter = await jsonRequest('/api/simulations?mode=FIXED');
    assert.equal(emptyFilter.status, 200);
    assert.equal(emptyFilter.body.simulations.length, 0);

    // Delete cascades cleanly
    const delRes = await jsonRequest(`/api/simulations/${id}`, { method: 'DELETE' });
    assert.equal(delRes.status, 200);
  });

  it('rejects invalid simulation payloads and bad IDs', async () => {
    const badMode = await jsonRequest('/api/simulations', {
      method: 'POST',
      body: JSON.stringify({
        mode: 'INVALID',
        scenarioId: 'balanced',
        timing: sampleTiming,
        arrivalRates: sampleRates,
      }),
    });
    assert.equal(badMode.status, 400);

    const badId = await jsonRequest('/api/simulations/not-a-number');
    assert.equal(badId.status, 400);

    const missingRoute = await jsonRequest('/api/does-not-exist');
    assert.equal(missingRoute.status, 404);
  });

  it('saves, lists, and deletes Fixed vs Dynamic comparison with linked sessions', async () => {
    const cmpRes = await jsonRequest('/api/comparisons', {
      method: 'POST',
      body: JSON.stringify({
        label: 'Asymmetric Test Benchmark',
        scenarioId: 'asymmetric',
        durationSec: 180,
        seed: 424242,
        totalScheduledArrivals: 185,
        timing: sampleTiming,
        arrivalRates: sampleRates,
        fixed: {
          averageWaitingTime: 18.4,
          totalVehiclesPassed: 150,
          maxQueueLength: 14,
          averageQueueLength: 9.2,
          safetyViolations: 0,
          phaseSwitches: 12,
          timeline: [{ time: 0, avgWait: 0 }, { time: 180, avgWait: 18.4 }],
        },
        dynamic: {
          averageWaitingTime: 11.2,
          totalVehiclesPassed: 171,
          maxQueueLength: 9,
          averageQueueLength: 5.8,
          safetyViolations: 0,
          phaseSwitches: 15,
          timeline: [{ time: 0, avgWait: 0 }, { time: 180, avgWait: 11.2 }],
        },
      }),
    });

    assert.equal(cmpRes.status, 201);
    const cmp = cmpRes.body.comparison;
    assert.ok(cmp.fixedSessionId > 0);
    assert.ok(cmp.dynamicSessionId > 0);
    assert.ok(cmp.waitImprovementPct > 35);
    assert.ok(cmp.throughputImprovementPct > 10);

    const listRes = await jsonRequest('/api/comparisons');
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.comparisons.length, 1);

    const getRes = await jsonRequest(`/api/comparisons/${cmp.id}`);
    assert.equal(getRes.status, 200);
    assert.equal(getRes.body.comparison.fixed.timeline.length, 2);

    const delRes = await jsonRequest(`/api/comparisons/${cmp.id}`, { method: 'DELETE' });
    assert.equal(delRes.status, 200);
  });

  it('trains ML Ridge model, reports MAE/RMSE, predicts traffic, and persists predictions', async () => {
    // Initially untrained in fresh in-memory DB
    const statusBefore = await jsonRequest('/api/ml/status');
    assert.equal(statusBefore.status, 200);
    assert.equal(statusBefore.body.trained, false);

    // Train model (uses engine synthetic data since historical DB is empty)
    const trainRes = await jsonRequest('/api/ml/train', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    assert.equal(trainRes.status, 201);
    assert.equal(trainRes.body.trained, true);
    const model = trainRes.body.model;
    assert.equal(model.dataSource, 'synthetic_simulation_engine');
    assert.ok(model.totalSamples > 100);
    assert.ok(Number.isFinite(model.metrics.demand.mae) && model.metrics.demand.mae >= 0);
    assert.ok(Number.isFinite(model.metrics.demand.rmse) && model.metrics.demand.rmse >= 0);
    assert.ok(Number.isFinite(model.metrics.queue.mae) && model.metrics.queue.mae >= 0);
    assert.ok(Number.isFinite(model.metrics.queue.rmse) && model.metrics.queue.rmse >= 0);

    // Generate prediction
    const predictRes = await jsonRequest('/api/ml/predict', {
      method: 'POST',
      body: JSON.stringify({
        simTime: 45,
        scenarioId: 'asymmetric',
        timing: sampleTiming,
        directions: {
          NORTH: { queueLength: 7, density: 0.55, avgWaitingTime: 18, arrivalRate: 0.42, approachCount: 10 },
          SOUTH: { queueLength: 6, density: 0.5, avgWaitingTime: 15, arrivalRate: 0.38, approachCount: 9 },
          EAST: { queueLength: 1, density: 0.12, avgWaitingTime: 6, arrivalRate: 0.1, approachCount: 2 },
          WEST: { queueLength: 1, density: 0.1, avgWaitingTime: 5, arrivalRate: 0.1, approachCount: 2 },
        },
      }),
    });
    assert.equal(predictRes.status, 201);
    const pred = predictRes.body.prediction;
    assert.ok(pred.id > 0);
    assert.ok(pred.recommendedGreen.NS >= sampleTiming.dynamicMinGreen);
    assert.ok(pred.recommendedGreen.NS <= sampleTiming.dynamicMaxGreen);
    assert.ok(pred.recommendedGreen.EW >= sampleTiming.dynamicMinGreen);
    assert.ok(pred.recommendedGreen.EW <= sampleTiming.dynamicMaxGreen);
    assert.ok(['LOW', 'MODERATE', 'HIGH', 'CRITICAL'].includes(pred.overallCongestion));
    assert.equal(pred.directions.NORTH.congestionLevel !== undefined, true);

    // Stored predictions retrievable
    const listRes = await jsonRequest('/api/ml/predictions?limit=5');
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.predictions.length, 1);
    assert.equal(listRes.body.predictions[0].id, pred.id);

    // ML_ASSISTED mode accepted for saving simulation sessions
    const mlSimRes = await jsonRequest('/api/simulations', {
      method: 'POST',
      body: JSON.stringify({
        name: 'ML Run Test',
        mode: 'ML_ASSISTED',
        scenarioId: 'asymmetric',
        simDurationSec: 60,
        timing: sampleTiming,
        arrivalRates: sampleRates,
      }),
    });
    assert.equal(mlSimRes.status, 201);
    assert.equal(mlSimRes.body.simulation.mode, 'ML_ASSISTED');
  });

  it('saves, lists, validates, and deletes custom environments', async () => {
    const bad = await jsonRequest('/api/environments', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Bad Env',
        backgroundImage: 'not-a-data-url',
      }),
    });
    assert.equal(bad.status, 400);

    const png1x1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const created = await jsonRequest('/api/environments', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Mountain Test Env',
        config: { environment: 'mountain', weather: 'snowy' },
        backgroundImage: png1x1,
        sceneryObjects: [{ id: 't1', kind: 'tree', x: 100, y: 100, size: 44 }],
      }),
    });
    assert.equal(created.status, 201);
    const id = created.body.environment.id;

    const list = await jsonRequest('/api/environments');
    assert.equal(list.status, 200);
    assert.ok(list.body.environments.some((e) => e.id === id));

    const del = await jsonRequest(`/api/environments/${id}`, { method: 'DELETE' });
    assert.equal(del.status, 200);
    assert.equal(del.body.deleted, true);
  });
});
