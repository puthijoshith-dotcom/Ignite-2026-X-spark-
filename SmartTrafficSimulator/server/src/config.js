import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SERVER_ROOT = path.resolve(__dirname, '..');

dotenv.config({ path: path.join(SERVER_ROOT, '.env') });

const rawDbPath = process.env.DATABASE_PATH || './data/traffic_simulator.db';
const nodeEnv = process.env.NODE_ENV || 'development';

export const config = {
  port: Number(process.env.PORT) || 3001,
  nodeEnv,
  corsOrigin:
    process.env.CORS_ORIGIN ?? (nodeEnv === 'production' ? '' : 'http://localhost:5173'),
  databasePath:
    rawDbPath === ':memory:'
      ? ':memory:'
      : path.isAbsolute(rawDbPath)
        ? rawDbPath
        : path.resolve(SERVER_ROOT, rawDbPath),
  serverRoot: SERVER_ROOT,
};
