import { getDb } from '../db/database.js';

export function getHealth(_req, res, next) {
  try {
    const db = getDb();
    db.prepare('SELECT 1 AS ok').get();

    const sessionCount = db.prepare('SELECT COUNT(*) AS cnt FROM simulation_sessions').get().cnt;
    const configCount = db.prepare('SELECT COUNT(*) AS cnt FROM signal_configs').get().cnt;
    const comparisonCount = db.prepare('SELECT COUNT(*) AS cnt FROM comparisons').get().cnt;

    res.json({
      status: 'ok',
      service: 'smart-traffic-simulator-api',
      database: 'connected',
      timestamp: new Date().toISOString(),
      counts: {
        sessions: sessionCount,
        configs: configCount,
        comparisons: comparisonCount,
      },
    });
  } catch (err) {
    next(err);
  }
}
