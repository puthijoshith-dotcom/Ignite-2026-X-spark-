# Smart Traffic Simulator

**Final prototype — React + Vite + Express + SQLite + ML-assisted traffic prediction**

A four-way traffic simulation and optimization platform with Fixed-Time, Dynamic Adaptive, and ML-Assisted controllers. It includes vehicle physics, traffic analytics, multiple environments, weather, incidents, emergency vehicles, pedestrians, custom environments, saved configurations, simulation history, comparisons, and a lightweight Ridge Regression traffic predictor.

## Requirements

- Node.js 22.x
- npm 10+

## Local development (Windows / PowerShell)

```powershell
npm ci
npm --prefix server ci
npm --prefix server run init-db
npm start
```

Open `http://localhost:5173`. Vite proxies `/api` requests to the Express server on port 3001. If PowerShell blocks `npm.ps1`, use `npm.cmd` in place of `npm`.

## Tests

```powershell
npm test
npm --prefix server test
```

## Vercel deployment

Both the repository root and this `SmartTrafficSimulator` folder contain Vercel configuration and a serverless API entry point. Keep Vercel's Root Directory set to the project copy you intend to deploy; the selected directory must contain `vercel.json`, `api/index.js`, and its root `package.json`. The configuration installs frontend and backend dependencies, builds Vite, includes the SQLite schema in the serverless function, and rewrites `/api/*` to the shared Express function. The production frontend calls the same-origin `/api` path; local development retains Vite's proxy to `http://localhost:3001`.

After deployment, check `https://YOUR-DEPLOYMENT.vercel.app/api/health`. Vercel uses an on-disk SQLite database under `/tmp` by default, not an in-memory database, but that storage is temporary and instance-local. The health response reports `databasePersistence: "ephemeral"`; saved data can disappear across cold starts, instances, or deployments. No database credentials are required for this temporary SQLite mode.

For durable data, migrate the backend's SQLite data layer to a managed PostgreSQL provider such as Neon's free tier and configure `DATABASE_URL` with its pooled connection string in Vercel's environment settings. The current backend does not read `DATABASE_URL`; setting it alone does not provide persistence. Do not expose database credentials through `VITE_*` variables or frontend code.

## Single-service production deployment (Render or Railway)

The production Express server serves both the API and the built Vite application from the same origin. The frontend uses `/api` by default, so no localhost URL is embedded in production builds.

**Build command**

```bash
npm ci && npm --prefix server ci && npm run build
```

**Start command**

```bash
npm --prefix server start
```

Set these environment variables in the hosting dashboard:

| Variable | Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `PORT` | Provided automatically by Render/Railway; do not hardcode |
| `DATABASE_PATH` | Absolute path on persistent storage, e.g. `/var/data/traffic_simulator.db` |
| `CORS_ORIGIN` | Optional comma-separated origins only if a separate frontend needs cross-origin API access |

`GET /api/health` is the health-check endpoint. The server binds to `0.0.0.0` in production. API routes are registered before the frontend SPA fallback, so client-side route refreshes return the app while unknown `/api/*` routes remain API 404 responses.

### Render

A `render.yaml` Blueprint is included. It creates a single Node web service, runs the production build, checks `/api/health`, and mounts a persistent disk at `/var/data`. To deploy:

1. Push the project folder to a GitHub repository (do not upload `.env` files or local database files).
2. In Render, choose **New → Blueprint** and connect the repository.
3. Review the service and persistent disk settings from `render.yaml`, then apply.
4. Wait for the build and deploy to complete. Open the Render-generated service URL; no URL is hardcoded in this project.
5. Confirm `https://YOUR-SERVICE.onrender.com/api/health` reports `status: ok` and `database: connected`.

Persistent disks require a paid Render service plan. The included `starter` plan is set in the Blueprint; confirm current pricing/availability in Render before deploying.

### Railway

1. Push the project to GitHub and create a Railway project from that repository.
2. Add a volume and mount it at `/var/data`.
3. Set `NODE_ENV=production` and `DATABASE_PATH=/var/data/traffic_simulator.db` in service variables.
4. Set the build command to `npm ci && npm --prefix server ci && npm run build`.
5. Set the start command to `npm --prefix server start`.
6. Generate a public domain in Railway and verify `/api/health`.

### SQLite persistence and security

- SQLite creates the database's parent directory automatically.
- The database uses WAL mode; keep its `.db`, `-wal`, and `-shm` files on the same persistent mounted volume.
- Do not store the database under the ephemeral application directory in production.
- Do not commit `.env`, secrets, or database files. `.env.example` files contain placeholders/local defaults only.
- Back up the persistent volume before destructive maintenance or schema changes.

## Troubleshooting

- **Build fails:** confirm Node 22.x, npm 10+, and run `npm ci` followed by `npm --prefix server ci` from the project root.
- **Health check fails:** inspect service logs and confirm the database volume is writable and `DATABASE_PATH` points inside its mount.
- **Saved history disappears after redeploy:** the database path is likely on ephemeral storage; attach a persistent disk/volume and set `DATABASE_PATH` to it.
- **Frontend loads but API is unavailable:** check `/api/health`, `NODE_ENV`, service logs, and that the start command is `npm --prefix server start`.
- **A frontend route returns 404:** ensure production mode is active and the frontend build generated `dist/index.html`.
- **Cross-origin requests fail:** for a separately hosted frontend only, add its exact origin to `CORS_ORIGIN`; same-origin deployment does not need CORS configuration.

## API reference

| Method | Endpoint | Description |
| --- | --- | --- |
| GET | `/api/health` | API and SQLite health |
| GET/POST/PUT/DELETE | `/api/configs` | Signal timing presets |
| GET/POST/DELETE | `/api/simulations` | Simulation history and results |
| GET/POST | `/api/simulations/:id/metrics` | Time-series metrics |
| GET/POST | `/api/simulations/:id/results` | Simulation result |
| GET/POST/DELETE | `/api/comparisons` | Controller comparisons |
| GET | `/api/ml/status` | ML model status |
| POST | `/api/ml/train` | Train the traffic predictor |
| POST | `/api/ml/predict` | Generate and persist predictions |
| GET | `/api/ml/predictions` | Recent predictions |
| GET/POST/DELETE | `/api/environments` | Custom environments |

## Project structure

- `src/` — React UI, simulation engine, controllers, metrics, and API client
- `tests/` — frontend/simulation engine automated tests
- `server/src/` — Express API, controllers, SQLite persistence, and ML predictor
- `server/tests/` — backend API and SQLite integration tests
- `render.yaml` — Render single-service deployment Blueprint
