import { createApp } from './app.js';
import { config } from './config.js';
import { closeDb, getDb } from './db/database.js';

// Initialize SQLite database and default presets before accepting traffic
getDb();

const app = createApp();
const server = app.listen(config.port, () => {
  console.log(`Smart Traffic Simulator API listening on http://localhost:${config.port}`);
  console.log(`Health check: http://localhost:${config.port}/api/health`);
  console.log(`Database: ${config.databasePath}`);
});

function shutdown() {
  server.close(() => {
    closeDb();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
