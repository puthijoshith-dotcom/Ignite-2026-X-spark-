import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../config.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SCHEMA_PATH = path.join(__dirname, 'schema.sql');

let dbInstance = null;

function seedDefaultConfigs(db) {
  const count = db.prepare('SELECT COUNT(*) AS cnt FROM signal_configs').get().cnt;
  if (count > 0) return;

  const insert = db.prepare(`
    INSERT INTO signal_configs (
      name, description,
      fixed_green_duration, yellow_duration, all_red_duration,
      dynamic_min_green, dynamic_max_green, starvation_threshold,
      is_default
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const defaults = [
    [
      'Default Balanced Timing',
      'Standard Session 1 baseline signal timings for mixed urban intersections.',
      15, 3, 1, 8, 35, 38, 1,
    ],
    [
      'Aggressive Adaptive (Short Cycle)',
      'Fast phase responsiveness ideal for shifting traffic waves.',
      12, 3, 1, 6, 26, 30, 0,
    ],
    [
      'High-Volume Arterial',
      'Extended maximum green to clear dense arterial corridors.',
      20, 3.5, 1, 10, 45, 45, 0,
    ],
  ];

  const tx = db.transaction(() => {
    for (const row of defaults) {
      insert.run(...row);
    }
  });
  tx();
}

export function initDatabase(dbPath = config.databasePath) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  const schemaSql = fs.readFileSync(SCHEMA_PATH, 'utf8');
  db.exec(schemaSql);

  seedDefaultConfigs(db);

  return db;
}

export function getDb() {
  if (!dbInstance) {
    dbInstance = initDatabase(config.databasePath);
  }
  return dbInstance;
}

export function setDb(customDb) {
  dbInstance = customDb;
}

export function closeDb() {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}
