import { getDb } from '../db/database.js';
import { ApiError } from '../middleware/errorHandler.js';
import {
  getLatestModel,
  listPredictions,
  runTrafficPrediction,
  trainTrafficPredictor,
} from '../ml/trafficPredictor.js';

export function getMlStatus(_req, res, next) {
  try {
    const db = getDb();
    const model = getLatestModel(db, false);
    const predictionCount = db.prepare('SELECT COUNT(*) AS cnt FROM ml_predictions').get().cnt;
    res.json({
      trained: Boolean(model),
      model,
      predictionCount,
    });
  } catch (err) {
    next(err);
  }
}

export function trainModel(req, res, next) {
  try {
    const db = getDb();
    const forceSynthetic = Boolean(req.body?.forceSynthetic);
    const model = trainTrafficPredictor(db, { forceSynthetic });
    res.status(201).json({
      trained: true,
      model,
    });
  } catch (err) {
    next(err);
  }
}

export function predict(req, res, next) {
  try {
    const body = req.body || {};
    if (!body.directions || typeof body.directions !== 'object') {
      throw new ApiError(400, 'directions object (NORTH, SOUTH, EAST, WEST) is required');
    }

    const db = getDb();
    const prediction = runTrafficPrediction(db, {
      directions: body.directions,
      simTime: Number(body.simTime ?? 0),
      scenarioId: typeof body.scenarioId === 'string' ? body.scenarioId : 'asymmetric',
      timing: body.timing || undefined,
      sessionId: body.sessionId ? Number(body.sessionId) : null,
    });

    res.status(201).json({ prediction });
  } catch (err) {
    next(err);
  }
}

export function getPredictions(req, res, next) {
  try {
    const db = getDb();
    const limit = Number(req.query.limit) || 20;
    const predictions = listPredictions(db, limit);
    res.json({ predictions });
  } catch (err) {
    next(err);
  }
}
