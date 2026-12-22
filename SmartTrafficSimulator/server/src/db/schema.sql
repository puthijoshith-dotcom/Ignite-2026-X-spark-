-- Smart Traffic Signal Optimization Simulator — SQLite Schema (Session 2)

PRAGMA foreign_keys = ON;

-- 1. Saved signal timing configurations
CREATE TABLE IF NOT EXISTS signal_configs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  fixed_green_duration REAL NOT NULL,
  yellow_duration REAL NOT NULL,
  all_red_duration REAL NOT NULL,
  dynamic_min_green REAL NOT NULL,
  dynamic_max_green REAL NOT NULL,
  starvation_threshold REAL NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 2. Simulation sessions
CREATE TABLE IF NOT EXISTS simulation_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  mode TEXT NOT NULL CHECK(mode IN ('FIXED', 'DYNAMIC', 'ML_ASSISTED')),
  scenario_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'COMPLETED' CHECK(status IN ('RUNNING', 'PAUSED', 'COMPLETED')),
  config_id INTEGER REFERENCES signal_configs(id) ON DELETE SET NULL,
  timing_json TEXT NOT NULL,
  arrival_rates_json TEXT NOT NULL,
  sim_duration_sec REAL NOT NULL DEFAULT 0,
  seed INTEGER,
  notes TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 3. Traffic metrics snapshots (time-series / checkpoints per session)
CREATE TABLE IF NOT EXISTS traffic_metrics (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES simulation_sessions(id) ON DELETE CASCADE,
  sim_time REAL NOT NULL,
  average_waiting_time REAL NOT NULL DEFAULT 0,
  avg_completed_wait_time REAL NOT NULL DEFAULT 0,
  total_vehicles_passed INTEGER NOT NULL DEFAULT 0,
  total_active_vehicles INTEGER NOT NULL DEFAULT 0,
  total_queue_length INTEGER NOT NULL DEFAULT 0,
  max_queue_length INTEGER NOT NULL DEFAULT 0,
  average_queue_length REAL NOT NULL DEFAULT 0,
  average_density REAL NOT NULL DEFAULT 0,
  throughput_per_minute REAL NOT NULL DEFAULT 0,
  direction_metrics_json TEXT,
  recorded_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 4. Final summarized simulation results (1-to-1 with simulation_sessions)
CREATE TABLE IF NOT EXISTS simulation_results (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL UNIQUE REFERENCES simulation_sessions(id) ON DELETE CASCADE,
  average_waiting_time REAL NOT NULL,
  avg_completed_wait_time REAL NOT NULL DEFAULT 0,
  total_vehicles_passed INTEGER NOT NULL,
  max_queue_length INTEGER NOT NULL,
  max_total_queue_length INTEGER NOT NULL DEFAULT 0,
  average_queue_length REAL NOT NULL,
  average_density REAL NOT NULL DEFAULT 0,
  throughput_per_minute REAL NOT NULL DEFAULT 0,
  cycle_count INTEGER NOT NULL DEFAULT 0,
  safety_violations INTEGER NOT NULL DEFAULT 0,
  vehicle_type_counts_json TEXT,
  direction_summary_json TEXT,
  timeline_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 5. Fixed-Time vs Dynamic Adaptive comparisons
CREATE TABLE IF NOT EXISTS comparisons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  label TEXT NOT NULL,
  scenario_id TEXT NOT NULL,
  duration_sec REAL NOT NULL,
  seed INTEGER NOT NULL,
  config_id INTEGER REFERENCES signal_configs(id) ON DELETE SET NULL,
  timing_json TEXT NOT NULL,
  arrival_rates_json TEXT NOT NULL,
  total_scheduled_arrivals INTEGER NOT NULL,
  fixed_session_id INTEGER REFERENCES simulation_sessions(id) ON DELETE SET NULL,
  dynamic_session_id INTEGER REFERENCES simulation_sessions(id) ON DELETE SET NULL,
  fixed_avg_wait REAL NOT NULL,
  dynamic_avg_wait REAL NOT NULL,
  fixed_vehicles_passed INTEGER NOT NULL,
  dynamic_vehicles_passed INTEGER NOT NULL,
  fixed_max_queue INTEGER NOT NULL,
  dynamic_max_queue INTEGER NOT NULL,
  fixed_avg_queue REAL NOT NULL,
  dynamic_avg_queue REAL NOT NULL,
  fixed_safety_violations INTEGER NOT NULL DEFAULT 0,
  dynamic_safety_violations INTEGER NOT NULL DEFAULT 0,
  fixed_phase_switches INTEGER NOT NULL DEFAULT 0,
  dynamic_phase_switches INTEGER NOT NULL DEFAULT 0,
  wait_improvement_pct REAL NOT NULL,
  throughput_improvement_pct REAL NOT NULL,
  fixed_timeline_json TEXT,
  dynamic_timeline_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_sessions_mode ON simulation_sessions(mode);
CREATE INDEX IF NOT EXISTS idx_sessions_scenario ON simulation_sessions(scenario_id);
CREATE INDEX IF NOT EXISTS idx_sessions_created ON simulation_sessions(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_metrics_session ON traffic_metrics(session_id, sim_time);
CREATE INDEX IF NOT EXISTS idx_comparisons_created ON comparisons(created_at DESC);

-- 6. Trained ML traffic prediction models (Session 3)
CREATE TABLE IF NOT EXISTS ml_models (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  algorithm TEXT NOT NULL,
  horizon_sec INTEGER NOT NULL DEFAULT 15,
  data_source TEXT NOT NULL,
  historical_samples INTEGER NOT NULL DEFAULT 0,
  synthetic_samples INTEGER NOT NULL DEFAULT 0,
  total_samples INTEGER NOT NULL DEFAULT 0,
  demand_mae REAL NOT NULL,
  demand_rmse REAL NOT NULL,
  demand_r2 REAL NOT NULL,
  queue_mae REAL NOT NULL,
  queue_rmse REAL NOT NULL,
  queue_r2 REAL NOT NULL,
  feature_names_json TEXT NOT NULL,
  weights_json TEXT NOT NULL,
  evaluation_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 7. Stored ML traffic demand & queue predictions (Session 3)
CREATE TABLE IF NOT EXISTS ml_predictions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  model_id INTEGER NOT NULL REFERENCES ml_models(id) ON DELETE CASCADE,
  session_id INTEGER REFERENCES simulation_sessions(id) ON DELETE SET NULL,
  scenario_id TEXT NOT NULL,
  sim_time REAL NOT NULL DEFAULT 0,
  horizon_sec INTEGER NOT NULL DEFAULT 15,
  overall_congestion TEXT NOT NULL,
  recommended_ns_green INTEGER NOT NULL,
  recommended_ew_green INTEGER NOT NULL,
  priority_phase TEXT NOT NULL,
  predictions_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_ml_predictions_created ON ml_predictions(created_at DESC);

-- 8. Saved custom environments (PNG/JPG background + scenery objects)
CREATE TABLE IF NOT EXISTS custom_environments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  config_json TEXT NOT NULL,
  background_image TEXT,
  scenery_objects_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
