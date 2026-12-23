import { getDb } from '../db/database.js';
import { config } from '../config.js';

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
      databasePersistence: config.databasePersistence,
      ...(config.databasePersistence === 'ephemeral'
        ? {
            databaseWarning:
              'SQLite data is temporary and may be lost between function instances or deployments.',
          }
        : {}),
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
