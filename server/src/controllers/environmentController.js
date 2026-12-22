import { getDb } from '../db/database.js';
import { ApiError } from '../middleware/errorHandler.js';
import { parsePositiveId, safeJsonParse } from '../middleware/validation.js';

function mapEnvRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    config: safeJsonParse(row.config_json, {}),
    backgroundImage: row.background_image || null,
    sceneryObjects: safeJsonParse(row.scenery_objects_json, []),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listEnvironments(_req, res, next) {
  try {
    const db = getDb();
    const rows = db
      .prepare('SELECT * FROM custom_environments ORDER BY updated_at DESC, id DESC')
      .all();
    res.json({ environments: rows.map(mapEnvRow) });
  } catch (err) {
    next(err);
  }
}

export function createEnvironment(req, res, next) {
  try {
    const { name, config = {}, backgroundImage = null, sceneryObjects = [] } = req.body || {};
    const errors = [];

    if (!name || typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 80) {
      errors.push('name must be a string between 2 and 80 characters');
    }
    if (backgroundImage !== null && backgroundImage !== undefined) {
      if (
        typeof backgroundImage !== 'string' ||
        !/^data:image\/(png|jpeg|jpg);base64,/i.test(backgroundImage)
      ) {
        errors.push('backgroundImage must be a valid base64 PNG or JPG data URL');
      } else if (backgroundImage.length > 6 * 1024 * 1024) {
        errors.push('backgroundImage exceeds maximum allowed size (~4MB image)');
      }
    }
    if (!Array.isArray(sceneryObjects)) {
      errors.push('sceneryObjects must be an array');
    }

    if (errors.length > 0) {
      throw new ApiError(400, 'Validation failed', errors);
    }

    const db = getDb();
    const info = db
      .prepare(`
        INSERT INTO custom_environments (name, config_json, background_image, scenery_objects_json)
        VALUES (?, ?, ?, ?)
      `)
      .run(
        name.trim(),
        JSON.stringify(config || {}),
        backgroundImage || null,
        JSON.stringify(sceneryObjects.slice(0, 50))
      );

    const created = db
      .prepare('SELECT * FROM custom_environments WHERE id = ?')
      .get(info.lastInsertRowid);
    res.status(201).json({ environment: mapEnvRow(created) });
  } catch (err) {
    next(err);
  }
}

export function deleteEnvironment(req, res, next) {
  try {
    const id = parsePositiveId(req.params.id, 'environment id');
    const db = getDb();
    const existing = db.prepare('SELECT id FROM custom_environments WHERE id = ?').get(id);
    if (!existing) {
      throw new ApiError(404, `Custom environment ${id} not found`);
    }
    db.prepare('DELETE FROM custom_environments WHERE id = ?').run(id);
    res.json({ deleted: true, id });
  } catch (err) {
    next(err);
  }
}
