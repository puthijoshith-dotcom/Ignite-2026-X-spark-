import { getDb } from '../db/database.js';
import { ApiError } from '../middleware/errorHandler.js';
import {
  normalizeArrivalRates,
  normalizeTiming,
  parsePositiveId,
  safeJsonParse,
  validateArrivalRates,
  validateTiming,
} from '../middleware/validation.js';

function mapComparisonRow(row, includeTimelines = true) {
  if (!row) return null;
  const item = {
    id: row.id,
    label: row.label,
    scenarioId: row.scenario_id,
    durationSec: row.duration_sec,
    seed: row.seed,
    configId: row.config_id,
    timing: safeJsonParse(row.timing_json, {}),
    arrivalRates: safeJsonParse(row.arrival_rates_json, {}),
    totalScheduledArrivals: row.total_scheduled_arrivals,
    fixedSessionId: row.fixed_session_id,
    dynamicSessionId: row.dynamic_session_id,
    fixed: {
      averageWaitingTime: row.fixed_avg_wait,
      totalVehiclesPassed: row.fixed_vehicles_passed,
      maxQueueLength: row.fixed_max_queue,
      averageQueueLength: row.fixed_avg_queue,
      safetyViolations: row.fixed_safety_violations,
      phaseSwitches: row.fixed_phase_switches,
    },
    dynamic: {
      averageWaitingTime: row.dynamic_avg_wait,
      totalVehiclesPassed: row.dynamic_vehicles_passed,
      maxQueueLength: row.dynamic_max_queue,
      averageQueueLength: row.dynamic_avg_queue,
      safetyViolations: row.dynamic_safety_violations,
      phaseSwitches: row.dynamic_phase_switches,
    },
    waitImprovementPct: row.wait_improvement_pct,
    throughputImprovementPct: row.throughput_improvement_pct,
    createdAt: row.created_at,
  };

  if (includeTimelines) {
    item.fixed.timeline = safeJsonParse(row.fixed_timeline_json, []);
    item.dynamic.timeline = safeJsonParse(row.dynamic_timeline_json, []);
  }

  return item;
}

export function listComparisons(req, res, next) {
  try {
    const db = getDb();
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
    const rows = db
      .prepare('SELECT * FROM comparisons ORDER BY created_at DESC, id DESC LIMIT ?')
      .all(limit);
    res.json({ comparisons: rows.map((r) => mapComparisonRow(r, true)) });
  } catch (err) {
    next(err);
  }
}

export function getComparisonById(req, res, next) {
  try {
    const id = parsePositiveId(req.params.id, 'comparison id');
    const db = getDb();
    const row = db.prepare('SELECT * FROM comparisons WHERE id = ?').get(id);
    if (!row) {
      throw new ApiError(404, `Comparison ${id} not found`);
    }
    res.json({ comparison: mapComparisonRow(row, true) });
  } catch (err) {
    next(err);
  }
}

export function createComparison(req, res, next) {
  try {
    const body = req.body || {};
    const errors = [];

    if (!body.scenarioId || typeof body.scenarioId !== 'string') {
      errors.push('scenarioId is required');
    }
    const durationSec = Number(body.durationSec);
    if (!Number.isFinite(durationSec) || durationSec <= 0) {
      errors.push('durationSec must be a positive number');
    }
    const seed = Number(body.seed ?? 424242);
    if (!Number.isFinite(seed)) {
      errors.push('seed must be a number');
    }

    validateTiming(body.timing, errors);
    validateArrivalRates(body.arrivalRates, errors);

    for (const key of ['fixed', 'dynamic']) {
      if (!body[key] || typeof body[key] !== 'object') {
        errors.push(`${key} result object is required`);
      } else {
        if (!Number.isFinite(Number(body[key].averageWaitingTime))) {
          errors.push(`${key}.averageWaitingTime must be a finite number`);
        }
        if (!Number.isFinite(Number(body[key].totalVehiclesPassed))) {
          errors.push(`${key}.totalVehiclesPassed must be a finite number`);
        }
      }
    }

    if (errors.length > 0) {
      throw new ApiError(400, 'Validation failed', errors);
    }

    const db = getDb();
    let configId = null;
    if (body.configId !== undefined && body.configId !== null && body.configId !== '') {
      const parsed = parsePositiveId(body.configId, 'configId');
      const exists = db.prepare('SELECT id FROM signal_configs WHERE id = ?').get(parsed);
      if (exists) configId = parsed;
    }

    const fixed = body.fixed;
    const dynamic = body.dynamic;
    const timingJson = JSON.stringify(normalizeTiming(body.timing));
    const ratesJson = JSON.stringify(normalizeArrivalRates(body.arrivalRates));
    const fixedAvgWait = Number(fixed.averageWaitingTime);
    const dynamicAvgWait = Number(dynamic.averageWaitingTime);
    const fixedPassed = Math.round(Number(fixed.totalVehiclesPassed));
    const dynamicPassed = Math.round(Number(dynamic.totalVehiclesPassed));

    const waitImprovementPct =
      fixedAvgWait > 0
        ? Number((((fixedAvgWait - dynamicAvgWait) / fixedAvgWait) * 100).toFixed(2))
        : 0;
    const throughputImprovementPct =
      fixedPassed > 0
        ? Number((((dynamicPassed - fixedPassed) / fixedPassed) * 100).toFixed(2))
        : 0;

    const label =
      typeof body.label === 'string' && body.label.trim().length > 0
        ? body.label.trim().slice(0, 120)
        : `Fair Benchmark · ${body.scenarioId} (${Math.round(durationSec)}s)`;

    let comparisonId;
    const tx = db.transaction(() => {
      // Create linked simulation_sessions + simulation_results for both controllers
      const insertSession = db.prepare(`
        INSERT INTO simulation_sessions (
          name, mode, scenario_id, status, config_id,
          timing_json, arrival_rates_json, sim_duration_sec, seed, notes
        ) VALUES (?, ?, ?, 'COMPLETED', ?, ?, ?, ?, ?, ?)
      `);
      const insertResult = db.prepare(`
        INSERT INTO simulation_results (
          session_id, average_waiting_time, avg_completed_wait_time,
          total_vehicles_passed, max_queue_length, max_total_queue_length,
          average_queue_length, average_density, throughput_per_minute,
          cycle_count, safety_violations, timeline_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      const fixedSess = insertSession.run(
        `${label} [Fixed-Time]`,
        'FIXED',
        body.scenarioId,
        configId,
        timingJson,
        ratesJson,
        durationSec,
        Math.round(seed),
        'Auto-linked from fair comparison benchmark'
      );
      const fixedSessionId = Number(fixedSess.lastInsertRowid);
      insertResult.run(
        fixedSessionId,
        fixedAvgWait,
        Number(fixed.avgCompletedWaitTime ?? fixedAvgWait),
        fixedPassed,
        Math.round(Number(fixed.maxQueueLength ?? 0)),
        Math.round(Number(fixed.maxTotalQueueLength ?? fixed.maxQueueLength ?? 0)),
        Number(fixed.averageQueueLength ?? 0),
        Number(fixed.averageDensity ?? 0),
        durationSec > 0 ? Number(((fixedPassed / durationSec) * 60).toFixed(2)) : 0,
        Math.round(Number(fixed.phaseSwitches ?? 0)),
        Math.round(Number(fixed.safetyViolations ?? 0)),
        Array.isArray(fixed.timeline) ? JSON.stringify(fixed.timeline) : null
      );

      const dynamicSess = insertSession.run(
        `${label} [Dynamic Adaptive]`,
        'DYNAMIC',
        body.scenarioId,
        configId,
        timingJson,
        ratesJson,
        durationSec,
        Math.round(seed),
        'Auto-linked from fair comparison benchmark'
      );
      const dynamicSessionId = Number(dynamicSess.lastInsertRowid);
      insertResult.run(
        dynamicSessionId,
        dynamicAvgWait,
        Number(dynamic.avgCompletedWaitTime ?? dynamicAvgWait),
        dynamicPassed,
        Math.round(Number(dynamic.maxQueueLength ?? 0)),
        Math.round(Number(dynamic.maxTotalQueueLength ?? dynamic.maxQueueLength ?? 0)),
        Number(dynamic.averageQueueLength ?? 0),
        Number(dynamic.averageDensity ?? 0),
        durationSec > 0 ? Number(((dynamicPassed / durationSec) * 60).toFixed(2)) : 0,
        Math.round(Number(dynamic.phaseSwitches ?? 0)),
        Math.round(Number(dynamic.safetyViolations ?? 0)),
        Array.isArray(dynamic.timeline) ? JSON.stringify(dynamic.timeline) : null
      );

      const cmpInfo = db.prepare(`
        INSERT INTO comparisons (
          label, scenario_id, duration_sec, seed, config_id,
          timing_json, arrival_rates_json, total_scheduled_arrivals,
          fixed_session_id, dynamic_session_id,
          fixed_avg_wait, dynamic_avg_wait,
          fixed_vehicles_passed, dynamic_vehicles_passed,
          fixed_max_queue, dynamic_max_queue,
          fixed_avg_queue, dynamic_avg_queue,
          fixed_safety_violations, dynamic_safety_violations,
          fixed_phase_switches, dynamic_phase_switches,
          wait_improvement_pct, throughput_improvement_pct,
          fixed_timeline_json, dynamic_timeline_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        label,
        body.scenarioId,
        durationSec,
        Math.round(seed),
        configId,
        timingJson,
        ratesJson,
        Math.round(Number(body.totalScheduledArrivals ?? 0)),
        fixedSessionId,
        dynamicSessionId,
        fixedAvgWait,
        dynamicAvgWait,
        fixedPassed,
        dynamicPassed,
        Math.round(Number(fixed.maxQueueLength ?? 0)),
        Math.round(Number(dynamic.maxQueueLength ?? 0)),
        Number(fixed.averageQueueLength ?? 0),
        Number(dynamic.averageQueueLength ?? 0),
        Math.round(Number(fixed.safetyViolations ?? 0)),
        Math.round(Number(dynamic.safetyViolations ?? 0)),
        Math.round(Number(fixed.phaseSwitches ?? 0)),
        Math.round(Number(dynamic.phaseSwitches ?? 0)),
        waitImprovementPct,
        throughputImprovementPct,
        Array.isArray(fixed.timeline) ? JSON.stringify(fixed.timeline) : null,
        Array.isArray(dynamic.timeline) ? JSON.stringify(dynamic.timeline) : null
      );

      comparisonId = Number(cmpInfo.lastInsertRowid);
    });
    tx();

    const created = db.prepare('SELECT * FROM comparisons WHERE id = ?').get(comparisonId);
    res.status(201).json({ comparison: mapComparisonRow(created, true) });
  } catch (err) {
    next(err);
  }
}

export function deleteComparison(req, res, next) {
  try {
    const id = parsePositiveId(req.params.id, 'comparison id');
    const db = getDb();
    const existing = db.prepare('SELECT id FROM comparisons WHERE id = ?').get(id);
    if (!existing) {
      throw new ApiError(404, `Comparison ${id} not found`);
    }
    db.prepare('DELETE FROM comparisons WHERE id = ?').run(id);
    res.json({ deleted: true, id });
  } catch (err) {
    next(err);
  }
}
