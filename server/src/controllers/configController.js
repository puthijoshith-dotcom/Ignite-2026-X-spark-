import { getDb } from '../db/database.js';
import { ApiError } from '../middleware/errorHandler.js';
import { parsePositiveId, validateTiming } from '../middleware/validation.js';

function mapConfigRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    description: row.description || '',
    timing: {
      fixedGreenDuration: row.fixed_green_duration,
      yellowDuration: row.yellow_duration,
      allRedDuration: row.all_red_duration,
      dynamicMinGreen: row.dynamic_min_green,
      dynamicMaxGreen: row.dynamic_max_green,
      starvationThreshold: row.starvation_threshold,
    },
    isDefault: Boolean(row.is_default),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listConfigs(_req, res, next) {
  try {
    const db = getDb();
    const rows = db
      .prepare('SELECT * FROM signal_configs ORDER BY is_default DESC, created_at DESC, id DESC')
      .all();
    res.json({ configs: rows.map(mapConfigRow) });
  } catch (err) {
    next(err);
  }
}

export function getConfigById(req, res, next) {
  try {
    const id = parsePositiveId(req.params.id, 'config id');
    const db = getDb();
    const row = db.prepare('SELECT * FROM signal_configs WHERE id = ?').get(id);
    if (!row) {
      throw new ApiError(404, `Signal config ${id} not found`);
    }
    res.json({ config: mapConfigRow(row) });
  } catch (err) {
    next(err);
  }
}

export function createConfig(req, res, next) {
  try {
    const { name, description = '', timing } = req.body || {};
    const errors = [];

    if (!name || typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 80) {
      errors.push('name must be a string between 2 and 80 characters');
    }
    if (typeof description !== 'string' || description.length > 300) {
      errors.push('description must be a string up to 300 characters');
    }
    validateTiming(timing, errors);

    if (errors.length > 0) {
      throw new ApiError(400, 'Validation failed', errors);
    }

    const db = getDb();
    const stmt = db.prepare(`
      INSERT INTO signal_configs (
        name, description,
        fixed_green_duration, yellow_duration, all_red_duration,
        dynamic_min_green, dynamic_max_green, starvation_threshold,
        is_default
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)
    `);

    const info = stmt.run(
      name.trim(),
      description.trim(),
      Number(timing.fixedGreenDuration),
      Number(timing.yellowDuration),
      Number(timing.allRedDuration),
      Number(timing.dynamicMinGreen),
      Number(timing.dynamicMaxGreen),
      Number(timing.starvationThreshold)
    );

    const created = db.prepare('SELECT * FROM signal_configs WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json({ config: mapConfigRow(created) });
  } catch (err) {
    next(err);
  }
}

export function updateConfig(req, res, next) {
  try {
    const id = parsePositiveId(req.params.id, 'config id');
    const db = getDb();
    const existing = db.prepare('SELECT * FROM signal_configs WHERE id = ?').get(id);
    if (!existing) {
      throw new ApiError(404, `Signal config ${id} not found`);
    }

    const body = req.body || {};
    const name = body.name !== undefined ? body.name : existing.name;
    const description = body.description !== undefined ? body.description : existing.description;
    const timing =
      body.timing !== undefined
        ? body.timing
        : {
            fixedGreenDuration: existing.fixed_green_duration,
            yellowDuration: existing.yellow_duration,
            allRedDuration: existing.all_red_duration,
            dynamicMinGreen: existing.dynamic_min_green,
            dynamicMaxGreen: existing.dynamic_max_green,
            starvationThreshold: existing.starvation_threshold,
          };

    const errors = [];
    if (!name || typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 80) {
      errors.push('name must be a string between 2 and 80 characters');
    }
    if (typeof description !== 'string' || description.length > 300) {
      errors.push('description must be a string up to 300 characters');
    }
    validateTiming(timing, errors);

    if (errors.length > 0) {
      throw new ApiError(400, 'Validation failed', errors);
    }

    db.prepare(`
      UPDATE signal_configs SET
        name = ?,
        description = ?,
        fixed_green_duration = ?,
        yellow_duration = ?,
        all_red_duration = ?,
        dynamic_min_green = ?,
        dynamic_max_green = ?,
        starvation_threshold = ?,
        updated_at = datetime('now')
      WHERE id = ?
    `).run(
      name.trim(),
      description.trim(),
      Number(timing.fixedGreenDuration),
      Number(timing.yellowDuration),
      Number(timing.allRedDuration),
      Number(timing.dynamicMinGreen),
      Number(timing.dynamicMaxGreen),
      Number(timing.starvationThreshold),
      id
    );

    const updated = db.prepare('SELECT * FROM signal_configs WHERE id = ?').get(id);
    res.json({ config: mapConfigRow(updated) });
  } catch (err) {
    next(err);
  }
}

export function deleteConfig(req, res, next) {
  try {
    const id = parsePositiveId(req.params.id, 'config id');
    const db = getDb();
    const existing = db.prepare('SELECT * FROM signal_configs WHERE id = ?').get(id);
    if (!existing) {
      throw new ApiError(404, `Signal config ${id} not found`);
    }
    db.prepare('DELETE FROM signal_configs WHERE id = ?').run(id);
    res.json({ deleted: true, id });
  } catch (err) {
    next(err);
  }
}
