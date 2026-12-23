# Smart Traffic Signal Optimization Simulator

**Ignite-2026-X-spark-**

**Final Prototype — React + Express.js + SQLite + Lightweight ML Prediction**

A complete, real-time, modular web-based traffic signal simulation and optimization platform featuring:
- **Session 1:** Physics-driven four-way intersection simulation (cars, buses, motorcycles, trucks), safety interlocks, Fixed-Time and Dynamic Adaptive controllers, and deterministic benchmarks.
- **Session 2:** Node.js + Express.js REST API, relational SQLite database (`better-sqlite3`), signal timing preset management, session saving/retrieval, and historical performance viewer.
- **Session 3 (Final):** Lightweight pure-JS **Multivariate Ridge Regression** traffic predictor (`L2=1.5`, zero extra ML dependencies), SQLite model/prediction storage, real holdout **MAE / RMSE / R²** evaluation metrics, **ML-Assisted Adaptive** third controller, and **3-way deterministic comparison** (`Fixed-Time` vs `Dynamic Adaptive` vs `ML-Assisted`).

---

## Vercel deployment

The repository root is configured to build the Vite frontend and deploy the existing Express API as a Vercel serverless function. Vercel rewrites `/api/*` requests to `api/index.js`, which forwards each request to the existing Express app while preserving its `/api/*` routes. The production frontend always calls the same-origin `/api` path; local development continues to use Vite's proxy to `http://localhost:3001`.

Set Vercel's Root Directory to the repository root or the nested `SmartTrafficSimulator` folder; both project copies include the Vercel configuration and serverless API entry point. The selected folder must contain `vercel.json`, `api/index.js`, and its root `package.json`. Deploy with the default settings. The configuration installs both frontend and backend dependencies, builds the frontend, includes the SQLite schema in the serverless function, and rewrites `/api/*` requests to the shared Express function. After deployment, check `https://YOUR-DEPLOYMENT.vercel.app/api/health`.

### SQLite persistence limitation

Vercel serverless functions do not provide persistent local disks. In Vercel, the API uses an on-disk SQLite database at `/tmp/traffic_simulator.db` (or `DATABASE_PATH` if set), not an in-memory database. This allows the current SQLite-backed API to initialize, but records are temporary and can differ between function instances or disappear on cold starts/redeployments. The health response reports `databasePersistence: "ephemeral"` and includes a warning. Do not rely on saved configurations, simulation history, comparisons, environments, or ML records persisting on Vercel.

For durable data, migrate the SQLite data layer to a managed PostgreSQL provider such as Neon's free tier and set `DATABASE_URL` to its pooled PostgreSQL connection string in Vercel's environment variables. The current backend does not read `DATABASE_URL`; this requires a PostgreSQL adapter/schema migration before setting it will have any effect. Review the provider's current free-tier quotas before use. Local development remains SQLite-backed and needs no database environment variable.

## Core Features

### 1. Live Traffic Simulation & Safety
- Four-way right-hand intersection (North, South, East, West) with painted lanes, crosswalks, corner signal heads, and countdown indicators.
- Mixed vehicle physics (cars, buses, motorcycles, trucks) with anti-overlap spacing, red-light stopping, yellow commitment, brake lights, and post-exit counting.
- Real-time KPIs: average waiting time, vehicles passed, throughput/min, active/max/average queue length, traffic density, and per-direction breakdown.
- Hard safety interlock: zero conflicting green/yellow signals, safe YELLOW and ALL_RED clearance transitions.

### 2. Three Signal Controllers
1. **Fixed-Time (Baseline):** Repeatable configurable green/yellow/all-red cycles.
2. **Dynamic Adaptive:** Transparent rule-based priority scoring (`0.35·Q + 0.20·D + 0.30·W + 0.15·A`) with bounded `[minGreen, maxGreen]`, early gap-out, and anti-starvation.
3. **ML-Assisted Adaptive:** Blends live intersection telemetry (`60%`) with forward-looking ML-predicted demand and queue length (`40%`), respecting `[minGreen, maxGreen]`, safe transitions, and anti-starvation protection.

### 3. Machine Learning Traffic Prediction
- **Algorithm:** Multivariate Ridge Linear Regression (`server/src/ml/ridgeRegression.js`) solved via Gaussian elimination with partial pivoting (zero external ML libraries).
- **Targets (+15s horizon, per approach N/S/E/W):**
  - Predicted traffic demand (vehicles/minute) & expected arrivals
  - Predicted future queue length (vehicles)
  - Congestion classification (`LOW`, `MODERATE`, `HIGH`, `CRITICAL`)
  - Recommended North–South & East–West green durations (clamped strictly to `[minGreen, maxGreen]`)
- **Training Data:** Uses real historical direction-level snapshots from SQLite (`simulation_sessions` + `traffic_metrics`). When fewer than `40` historical pairs exist, it clearly labels and supplements training with synthetic runs generated by the actual headless `TrafficEngine` across all four scenarios.
- **Evaluation:** Reports real out-of-sample **MAE**, **RMSE**, and **R²** on an 80/20 holdout split (no fabricated metrics).
- **Persistence:** Models are saved in `ml_models` and predictions in `ml_predictions`.

### 4. SQLite Database Schema (7 Tables)
1. `signal_configs` — saved signal timing configurations (3 seeded defaults)
2. `simulation_sessions` — simulation session metadata (`FIXED`, `DYNAMIC`, `ML_ASSISTED`)
3. `traffic_metrics` — time-series & per-direction metric snapshots
4. `simulation_results` — summarized outcomes (1-to-1 with sessions)
5. `comparisons` — Fixed-Time vs Dynamic Adaptive benchmarks with linked sessions
6. `ml_models` — trained Ridge regression weights, sample counts, and MAE/RMSE/R² metrics
7. `ml_predictions` — stored N/S/E/W forecasts, congestion levels, and green recommendations

---

## Running on a Fresh Machine

### Prerequisites
- **Node.js** v20+ (verified on v22.14.0)
- **npm** v10+

### 1. Install Dependencies
```bash
# Frontend
cd SmartTrafficSimulator
npm install

# Backend
cd SmartTrafficSimulator/server
npm install
```

### 2. Initialize the SQLite Database
```bash
cd SmartTrafficSimulator/server
npm run init-db
```

### 3. Start the Full Application
```bash
cd SmartTrafficSimulator
npm.cmd start
```
This starts the Express API on `http://localhost:3001` and the React frontend on
`http://localhost:5173` in one terminal. Vite proxies `/api/*` to the backend.
The API health check is `http://localhost:3001/api/health`.

> **Windows PowerShell note:** Use `npm.cmd` instead of `npm` if script execution policy blocks `npm.ps1`.

---

## Hackathon Demonstration Walkthrough

1. Open `http://localhost:5173` and verify the top-right badge reads **API / DB: ONLINE**.
2. Click **Start** to run the live four-way intersection simulation.
3. Switch between **Fixed**, **Dynamic**, and **ML-Assisted** in the Control Panel and observe real-time signal timing and vehicle flow changes.
4. Scroll to **ML Traffic Prediction & Signal Optimization**:
   - Click **Train Model** (or **Retrain Model**) to view real holdout **MAE / RMSE / R²** and sample sources.
   - Click **Predict Now** (or enable **Auto-predict (live)**) to generate N/S/E/W demand forecasts, congestion badges, and recommended green times stored in SQLite.
   - Click **Use ML Controller** to inject the live forecast into the active simulation engine.
5. Scroll to **Fixed-Time vs Dynamic vs ML-Assisted Comparison** and click **Run Fair Comparison** to execute a deterministic 3-way benchmark with identical seeded arrivals.
6. Click **Save Run** or **Save Comparison** and verify persistence in **Saved History & Performance Records**.

---

## REST API Reference

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/health` | API & SQLite connectivity check |
| `GET/POST/PUT/DELETE` | `/api/configs` | Saved signal timing presets CRUD |
| `GET/POST/DELETE` | `/api/simulations` | Save/list/view/delete simulation sessions |
| `GET/POST` | `/api/simulations/:id/metrics` | Save/retrieve time-series metrics |
| `GET/POST` | `/api/simulations/:id/results` | Save/retrieve final session result |
| `GET/POST/DELETE` | `/api/comparisons` | Save/list/view/delete comparisons |
| `GET` | `/api/ml/status` | Latest trained model metadata & MAE/RMSE/R² |
| `POST` | `/api/ml/train` | Train/retrain Ridge regression models |
| `POST` | `/api/ml/predict` | Generate & store traffic prediction + green times |
| `GET` | `/api/ml/predictions` | Retrieve recent stored predictions |

---

## Tests & Production Build

```bash
# Session 1 & 3 simulation engine tests (13 tests)
cd SmartTrafficSimulator
npm test

# Session 2 & 3 backend API, SQLite & ML tests (6 tests)
cd SmartTrafficSimulator/server
npm test

# Production build (outputs to dist/)
cd SmartTrafficSimulator
npm run build
```

## Scope

Final Session 3 prototype is complete. No further development sessions are planned.
