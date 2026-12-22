import { getDb } from '../db/database.js';
import { ApiError } from '../middleware/errorHandler.js';
import {
  normalizeArrivalRates,
  normalizeTiming,
  parsePositiveId,
  safeJsonParse,
  VALID_MODES,
  VALID_STATUSES,
  validateArrivalRates,
  validateTiming,
} from '../middleware/validation.js';

function mapSessionRow(row) {
  if (!row) return null;
  const session = {
    id: row.id,
    name: row.name,
    mode: row.mode,
    scenarioId: row.scenario_id,
    status: row.status,
    configId: row.config_id,
    timing: safeJsonParse(row.timing_json, {}),
    arrivalRates: safeJsonParse(row.arrival_rates_json, {}),
    simDurationSec: row.sim_duration_sec,
    seed: row.seed,
    notes: row.notes || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };

  if (row.result_id !== undefined && row.result_id !== null) {
    session.result = {
      id: row.result_id,
      sessionId: row.id,
      averageWaitingTime: row.average_waiting_time,
      avgCompletedWaitTime: row.avg_completed_wait_time,
      totalVehiclesPassed: row.total_vehicles_passed,
      maxQueueLength: row.max_queue_length,
      maxTotalQueueLength: row.max_total_queue_length,
      averageQueueLength: row.average_queue_length,
      averageDensity: row.average_density,
      throughputPerMinute: row.throughput_per_minute,
      cycleCount: row.cycle_count,
      safetyViolations: row.safety_violations,
      vehicleTypeCounts: safeJsonParse(row.vehicle_type_counts_json, null),
      directionSummary: safeJsonParse(row.direction_summary_json, null),
      timeline: safeJsonParse(row.timeline_json, []),
      createdAt: row.result_created_at,
    };
  } else {
    session.result = null;
  }

  return session;
}

function mapMetricRow(row) {
  return {
    id: row.id,
    sessionId: row.session_id,
    simTime: row.sim_time,
    averageWaitingTime: row.average_waiting_time,
    avgCompletedWaitTime: row.avg_completed_wait_time,
    totalVehiclesPassed: row.total_vehicles_passed,
    totalActiveVehicles: row.total_active_vehicles,
    totalQueueLength: row.total_queue_length,
    maxQueueLength: row.max_queue_length,
    averageQueueLength: row.average_queue_length,
    averageDensity: row.average_density,
    throughputPerMinute: row.throughput_per_minute,
    directionMetrics: safeJsonParse(row.direction_metrics_json, null),
    recordedAt: row.recorded_at,
  };
}

function validateMetricEntry(entry, errors, label) {
  if (!entry || typeof entry !== 'object') {
    errors.push(`${label} must be an object`);
    return;
  }
  const simTime = Number(entry.simTime ?? entry.time);
  if (!Number.isFinite(simTime) || simTime < 0) {
    errors.push(`${label}.simTime must be a non-negative number`);
  }
}

function insertMetricsBatch(db, sessionId, metricsList) {
  const stmt = db.prepare(`
    INSERT INTO traffic_metrics (
      session_id, sim_time, average_waiting_time, avg_completed_wait_time,
      total_vehicles_passed, total_active_vehicles, total_queue_length,
      max_queue_length, average_queue_length, average_density,
      throughput_per_minute, direction_metrics_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (const m of metricsList) {
    stmt.run(
      sessionId,
      Number(m.simTime ?? m.time ?? 0),
      Number(m.averageWaitingTime ?? m.avgWait ?? 0),
      Number(m.avgCompletedWaitTime ?? 0),
      Math.round(Number(m.totalVehiclesPassed ?? m.passed ?? 0)),
      Math.round(Number(m.totalActiveVehicles ?? 0)),
      Math.round(Number(m.totalQueueLength ?? m.totalQueue ?? 0)),
      Math.round(Number(m.maxQueueLength ?? 0)),
      Number(m.averageQueueLength ?? 0),
      Number(m.averageDensity ?? 0),
      Number(m.throughputPerMinute ?? 0),
      m.directionMetrics ? JSON.stringify(m.directionMetrics) : null
    );
  }
}

function upsertResultRow(db, sessionId, result) {
  db.prepare(`
    INSERT INTO simulation_results (
      session_id, average_waiting_time, avg_completed_wait_time,
      total_vehicles_passed, max_queue_length, max_total_queue_length,
      average_queue_length, average_density, throughput_per_minute,
      cycle_count, safety_violations, vehicle_type_counts_json,
      direction_summary_json, timeline_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(session_id) DO UPDATE SET
      average_waiting_time = excluded.average_waiting_time,
      avg_completed_wait_time = excluded.avg_completed_wait_time,
      total_vehicles_passed = excluded.total_vehicles_passed,
      max_queue_length = excluded.max_queue_length,
      max_total_queue_length = excluded.max_total_queue_length,
      average_queue_length = excluded.average_queue_length,
      average_density = excluded.average_density,
      throughput_per_minute = excluded.throughput_per_minute,
      cycle_count = excluded.cycle_count,
      safety_violations = excluded.safety_violations,
      vehicle_type_counts_json = excluded.vehicle_type_counts_json,
      direction_summary_json = excluded.direction_summary_json,
      timeline_json = excluded.timeline_json
  `).run(
    sessionId,
    Number(result.averageWaitingTime ?? 0),
    Number(result.avgCompletedWaitTime ?? 0),
    Math.round(Number(result.totalVehiclesPassed ?? 0)),
    Math.round(Number(result.maxQueueLength ?? 0)),
    Math.round(Number(result.maxTotalQueueLength ?? result.maxQueueLength ?? 0)),
    Number(result.averageQueueLength ?? 0),
    Number(result.averageDensity ?? 0),
    Number(result.throughputPerMinute ?? 0),
    Math.round(Number(result.cycleCount ?? 0)),
    Math.round(Number(result.safetyViolations ?? 0)),
    result.vehicleTypeCounts ? JSON.stringify(result.vehicleTypeCounts) : null,
    result.directionSummary ? JSON.stringify(result.directionSummary) : null,
    result.timeline ? JSON.stringify(result.timeline) : null
  );
}

const SESSION_WITH_RESULT_SELECT = `
  SELECT
    s.*,
    r.id AS result_id,
    r.average_waiting_time,
    r.avg_completed_wait_time,
    r.total_vehicles_passed,
    r.max_queue_length,
    r.max_total_queue_length,
    r.average_queue_length,
    r.average_density,
    r.throughput_per_minute,
    r.cycle_count,
    r.safety_violations,
    r.vehicle_type_counts_json,
    r.direction_summary_json,
    r.timeline_json,
    r.created_at AS result_created_at
  FROM simulation_sessions s
  LEFT JOIN simulation_results r ON r.session_id = s.id
`;

export function listSimulations(req, res, next) {
  try {
    const db = getDb();
    const { mode, scenarioId, limit = '50' } = req.query;
    const clauses = [];
    const params = [];

    if (mode && VALID_MODES.includes(String(mode).toUpperCase())) {
      clauses.push('s.mode = ?');
      params.push(String(mode).toUpperCase());
    }
    if (scenarioId && typeof scenarioId === 'string') {
      clauses.push('s.scenario_id = ?');
      params.push(scenarioId);
    }

    const parsedLimit = Math.min(200, Math.max(1, Number(limit) || 50));
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const sql = `${SESSION_WITH_RESULT_SELECT} ${whereSql} ORDER BY s.created_at DESC, s.id DESC LIMIT ?`;

    const rows = db.prepare(sql).all(...params, parsedLimit);
    res.json({ simulations: rows.map(mapSessionRow) });
  } catch (err) {
    next(err);
  }
}

export function getSimulationById(req, res, next) {
  try {
    const id = parsePositiveId(req.params.id, 'simulation id');
    const db = getDb();
    const row = db.prepare(`${SESSION_WITH_RESULT_SELECT} WHERE s.id = ?`).get(id);
    if (!row) {
      throw new ApiError(404, `Simulation session ${id} not found`);
    }
    const metricRows = db
      .prepare('SELECT * FROM traffic_metrics WHERE session_id = ? ORDER BY sim_time ASC, id ASC')
      .all(id);

    const simulation = mapSessionRow(row);
    simulation.metrics = metricRows.map(mapMetricRow);

    res.json({ simulation });
  } catch (err) {
    next(err);
  }
}

export function createSimulation(req, res, next) {
  try {
    const body = req.body || {};
    const errors = [];

    const mode = String(body.mode || '').toUpperCase();
    if (!VALID_MODES.includes(mode)) {
      errors.push('mode must be FIXED or DYNAMIC');
    }
    if (!body.scenarioId || typeof body.scenarioId !== 'string') {
      errors.push('scenarioId is required');
    }
    const status = body.status ? String(body.status).toUpperCase() : 'COMPLETED';
    if (!VALID_STATUSES.includes(status)) {
      errors.push('status must be RUNNING, PAUSED, or COMPLETED');
    }

    validateTiming(body.timing, errors);
    validateArrivalRates(body.arrivalRates, errors);

    const simDurationSec = Number(body.simDurationSec ?? 0);
    if (!Number.isFinite(simDurationSec) || simDurationSec < 0) {
      errors.push('simDurationSec must be a non-negative number');
    }

    const metricsList = Array.isArray(body.metrics) ? body.metrics : [];
    metricsList.forEach((m, idx) => validateMetricEntry(m, errors, `metrics[${idx}]`));

    if (errors.length > 0) {
      throw new ApiError(400, 'Validation failed', errors);
    }

    const db = getDb();
    let configId = null;
    if (body.configId !== undefined && body.configId !== null && body.configId !== '') {
      configId = parsePositiveId(body.configId, 'configId');
      const exists = db.prepare('SELECT id FROM signal_configs WHERE id = ?').get(configId);
      if (!exists) {
        configId = null;
      }
    }

    const defaultName = `${mode === 'DYNAMIC' ? 'Dynamic' : 'Fixed'} · ${body.scenarioId} (${Math.round(simDurationSec)}s)`;
    const name =
      typeof body.name === 'string' && body.name.trim().length > 0
        ? body.name.trim().slice(0, 120)
        : defaultName;
    const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 500) : '';
    const seed = Number.isFinite(Number(body.seed)) ? Math.round(Number(body.seed)) : null;

    let sessionId;
    const tx = db.transaction(() => {
      const info = db.prepare(`
        INSERT INTO simulation_sessions (
          name, mode, scenario_id, status, config_id,
          timing_json, arrival_rates_json, sim_duration_sec, seed, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        name,
        mode,
        body.scenarioId,
        status,
        configId,
        JSON.stringify(normalizeTiming(body.timing)),
        JSON.stringify(normalizeArrivalRates(body.arrivalRates)),
        simDurationSec,
        seed,
        notes
      );

      sessionId = Number(info.lastInsertRowid);

      if (metricsList.length > 0) {
        insertMetricsBatch(db, sessionId, metricsList);
      }

      if (body.result && typeof body.result === 'object') {
        upsertResultRow(db, sessionId, body.result);
      }
    });
    tx();

    const createdRow = db.prepare(`${SESSION_WITH_RESULT_SELECT} WHERE s.id = ?`).get(sessionId);
    const createdMetrics = db
      .prepare('SELECT * FROM traffic_metrics WHERE session_id = ? ORDER BY sim_time ASC, id ASC')
      .all(sessionId);

    const simulation = mapSessionRow(createdRow);
    simulation.metrics = createdMetrics.map(mapMetricRow);

    res.status(201).json({ simulation });
  } catch (err) {
    next(err);
  }
}

export function deleteSimulation(req, res, next) {
  try {
    const id = parsePositiveId(req.params.id, 'simulation id');
    const db = getDb();
    const existing = db.prepare('SELECT id FROM simulation_sessions WHERE id = ?').get(id);
    if (!existing) {
      throw new ApiError(404, `Simulation session ${id} not found`);
    }
    db.prepare('DELETE FROM simulation_sessions WHERE id = ?').run(id);
    res.json({ deleted: true, id });
  } catch (err) {
    next(err);
  }
}

export function addSimulationMetrics(req, res, next) {
  try {
    const id = parsePositiveId(req.params.id, 'simulation id');
    const db = getDb();
    const existing = db.prepare('SELECT id FROM simulation_sessions WHERE id = ?').get(id);
    if (!existing) {
      throw new ApiError(404, `Simulation session ${id} not found`);
    }

    const raw = req.body?.metrics ?? req.body;
    const list = Array.isArray(raw) ? raw : [raw];
    const errors = [];
    if (list.length === 0) {
      errors.push('At least one metric snapshot is required');
    }
    list.forEach((m, idx) => validateMetricEntry(m, errors, `metrics[${idx}]`));

    if (errors.length > 0) {
      throw new ApiError(400, 'Validation failed', errors);
    }

    const tx = db.transaction(() => {
      insertMetricsBatch(db, id, list);
      db.prepare("UPDATE simulation_sessions SET updated_at = datetime('now') WHERE id = ?").run(id);
    });
    tx();

    const rows = db
      .prepare('SELECT * FROM traffic_metrics WHERE session_id = ? ORDER BY sim_time ASC, id ASC')
      .all(id);
    res.status(201).json({ metrics: rows.map(mapMetricRow) });
  } catch (err) {
    next(err);
  }
}

export function getSimulationMetrics(req, res, next) {
  try {
    const id = parsePositiveId(req.params.id, 'simulation id');
    const db = getDb();
    const existing = db.prepare('SELECT id FROM simulation_sessions WHERE id = ?').get(id);
    if (!existing) {
      throw new ApiError(404, `Simulation session ${id} not found`);
    }
    const rows = db
      .prepare('SELECT * FROM traffic_metrics WHERE session_id = ? ORDER BY sim_time ASC, id ASC')
      .all(id);
    res.json({ metrics: rows.map(mapMetricRow) });
  } catch (err) {
    next(err);
  }
}

export function saveSimulationResult(req, res, next) {
  try {
    const id = parsePositiveId(req.params.id, 'simulation id');
    const db = getDb();
    const existing = db.prepare('SELECT id FROM simulation_sessions WHERE id = ?').get(id);
    if (!existing) {
      throw new ApiError(404, `Simulation session ${id} not found`);
    }

    const body = req.body || {};
    const errors = [];
    for (const field of ['averageWaitingTime', 'totalVehiclesPassed', 'maxQueueLength', 'averageQueueLength']) {
      if (!Number.isFinite(Number(body[field])) || Number(body[field]) < 0) {
        errors.push(`${field} must be a non-negative number`);
      }
    }
    if (errors.length > 0) {
      throw new ApiError(400, 'Validation failed', errors);
    }

    const tx = db.transaction(() => {
      upsertResultRow(db, id, body);
      db.prepare(
        "UPDATE simulation_sessions SET status = 'COMPLETED', updated_at = datetime('now') WHERE id = ?"
      ).run(id);
    });
    tx();

    const row = db.prepare(`${SESSION_WITH_RESULT_SELECT} WHERE s.id = ?`).get(id);
    res.status(201).json({ simulation: mapSessionRow(row) });
  } catch (err) {
    next(err);
  }
}

export function getSimulationResult(req, res, next) {
  try {
    const id = parsePositiveId(req.params.id, 'simulation id');
    const db = getDb();
    const row = db.prepare(`${SESSION_WITH_RESULT_SELECT} WHERE s.id = ?`).get(id);
    if (!row) {
      throw new ApiError(404, `Simulation session ${id} not found`);
    }
    const simulation = mapSessionRow(row);
    res.json({ result: simulation.result });
  } catch (err) {
    next(err);
  }
}
