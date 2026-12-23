import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SERVER_ROOT = path.resolve(__dirname, '..');

dotenv.config({ path: path.join(SERVER_ROOT, '.env') });

const nodeEnv = process.env.NODE_ENV || 'development';
const isVercel = Boolean(process.env.VERCEL);
const rawDbPath =
  process.env.DATABASE_PATH ||
  (isVercel ? '/tmp/traffic_simulator.db' : './data/traffic_simulator.db');

export const config = {
  port: Number(process.env.PORT) || 3001,
  nodeEnv,
  databasePersistence: isVercel ? 'ephemeral' : 'local',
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
