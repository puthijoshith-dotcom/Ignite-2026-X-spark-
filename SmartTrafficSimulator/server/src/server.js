import { createApp } from './app.js';
import { config } from './config.js';
import { closeDb, getDb } from './db/database.js';

// Initialize SQLite database and default presets before accepting traffic
getDb();

const app = createApp();
const host = config.nodeEnv === 'production' ? '0.0.0.0' : 'localhost';
const onListening = () => {
  console.log(`Smart Traffic Simulator listening on http://${host}:${config.port}`);
  console.log(`Health check: /api/health`);
};
const server =
  config.nodeEnv === 'production'
    ? app.listen(config.port, host, onListening)
    : app.listen(config.port, onListening);

function shutdown() {
  server.close(() => {
    closeDb();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
