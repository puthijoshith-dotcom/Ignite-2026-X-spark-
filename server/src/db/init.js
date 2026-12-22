import { config } from '../config.js';
import { closeDb, initDatabase } from './database.js';

const db = initDatabase(config.databasePath);
const tables = db
  .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
  .all()
  .map((row) => row.name);
const configCount = db.prepare('SELECT COUNT(*) AS cnt FROM signal_configs').get().cnt;

console.log(`Database initialized at: ${config.databasePath}`);
console.log(`Tables ready (${tables.length}): ${tables.join(', ')}`);
console.log(`Default signal configs present: ${configCount}`);

db.close();
closeDb();
