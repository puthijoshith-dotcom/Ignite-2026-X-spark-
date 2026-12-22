import React from 'react';
import { DIRECTIONS, DIRECTION_LABELS } from '../core/constants.js';

function formatSourceLabel(source) {
  if (source === 'historical_sqlite') return 'SQLite Historical';
  if (source === 'hybrid_sqlite_and_synthetic') return 'Hybrid (SQLite + Engine)';
  if (source === 'synthetic_simulation_engine') return 'Synthetic (Simulation Engine)';
  return source || 'Not trained';
}

function congestionClass(level) {
  switch (level) {
    case 'CRITICAL':
      return 'cong-critical';
    case 'HIGH':
      return 'cong-high';
    case 'MODERATE':
      return 'cong-moderate';
    default:
      return 'cong-low';
  }
}

export default function PredictionPanel({
  mlModel,
  prediction,
  recentPredictions = [],
  backendOnline = false,
  isTraining = false,
  isPredicting = false,
  autoPredict = false,
  mlNotice = '',
  timing,
  onToggleAutoPredict,
  onTrain,
  onPredict,
  onSwitchToMlMode,
}) {
  return (
    <section className="panel ml-panel" aria-label="ML traffic prediction and recommendations">
      <div className="panel-header ml-header">
        <div>
          <h2>ML Traffic Prediction &amp; Signal Optimization</h2>
          <p className="panel-subtitle">
            {mlModel ? (
              <>
                {mlModel.algorithm} &middot; +{mlModel.horizonSec}s forecast horizon &middot;{' '}
                <strong>{formatSourceLabel(mlModel.dataSource)}</strong> ({mlModel.totalSamples}{' '}
                samples: {mlModel.historicalSamples} SQLite, {mlModel.syntheticSamples} synthetic)
              </>
            ) : (
              'Train the lightweight Ridge Regression model to predict N/S/E/W demand, queue lengths, and optimal green times.'
            )}
          </p>
        </div>

        <div className="ml-actions">
          <label className="auto-toggle">
            <input
              type="checkbox"
              checked={autoPredict}
              onChange={(e) => onToggleAutoPredict?.(e.target.checked)}
              disabled={!backendOnline}
            />
            <span>Auto-predict (live)</span>
          </label>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onTrain}
            disabled={!backendOnline || isTraining}
          >
            {isTraining ? 'Training…' : mlModel ? 'Retrain Model' : 'Train Model'}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={onPredict}
            disabled={!backendOnline || isPredicting || isTraining}
          >
            {isPredicting ? 'Predicting…' : 'Predict Now'}
          </button>
        </div>
      </div>

      {mlNotice && <p className="save-notice ml-notice">{mlNotice}</p>}

      {!backendOnline ? (
        <div className="history-offline-box">
          Start the Express backend (port 3001) to train the ML predictor and store forecasts in
          SQLite.
        </div>
      ) : (
        <div className="ml-content-grid">
          {/* Model Evaluation Metrics */}
          <div className="ml-subcard">
            <div className="ml-subcard-head">
              <h3>Model Evaluation (Holdout Test Set)</h3>
              <span className="panel-tag">80/20 Split</span>
            </div>

            {mlModel ? (
              <div className="eval-grid">
                <div className="eval-box">
                  <span className="eval-title">Demand Prediction (veh/min)</span>
                  <div className="eval-stats mono">
                    <span>
                      MAE <strong>{mlModel.metrics.demand.mae.toFixed(2)}</strong>
                    </span>
                    <span>
                      RMSE <strong>{mlModel.metrics.demand.rmse.toFixed(2)}</strong>
                    </span>
                    <span>
                      R² <strong>{mlModel.metrics.demand.r2.toFixed(2)}</strong>
                    </span>
                  </div>
                </div>
                <div className="eval-box">
                  <span className="eval-title">Queue Prediction (vehicles)</span>
                  <div className="eval-stats mono">
                    <span>
                      MAE <strong>{mlModel.metrics.queue.mae.toFixed(2)}</strong>
                    </span>
                    <span>
                      RMSE <strong>{mlModel.metrics.queue.rmse.toFixed(2)}</strong>
                    </span>
                    <span>
                      R² <strong>{mlModel.metrics.queue.r2.toFixed(2)}</strong>
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <p className="history-empty-note">
                No model trained yet. Click <strong>Train Model</strong> to train on SQLite
                historical data (automatically supplemented with clearly labelled simulation-engine
                synthetic data when fewer than 40 historical samples exist).
              </p>
            )}

            {prediction && (
              <div className="rec-green-box">
                <div className="rec-green-head">
                  <span>Recommended Green Times</span>
                  <span
                    className={`cong-badge ${congestionClass(prediction.overallCongestion)}`}
                  >
                    {prediction.overallCongestion}
                  </span>
                </div>
                <div className="rec-green-values mono">
                  <div>
                    <span className="rec-axis">North–South</span>
                    <strong>{prediction.recommendedGreen.NS}s</strong>
                  </div>
                  <div>
                    <span className="rec-axis">East–West</span>
                    <strong>{prediction.recommendedGreen.EW}s</strong>
                  </div>
                  <button
                    type="button"
                    className="btn-inline"
                    onClick={onSwitchToMlMode}
                    title="Switch active controller to ML-Assisted Adaptive"
                  >
                    Use ML Controller
                  </button>
                </div>
                <p className="control-hint">
                  Bounded strictly within [{timing.dynamicMinGreen}s, {timing.dynamicMaxGreen}s]
                  with anti-starvation ({timing.starvationThreshold}s). Priority:{' '}
                  <strong>
                    {prediction.recommendedGreen.priorityPhase === 'NS'
                      ? 'North–South'
                      : 'East–West'}
                  </strong>
                  .
                </p>
              </div>
            )}
          </div>

          {/* Per-Direction Forecast Table */}
          <div className="ml-subcard">
            <div className="ml-subcard-head">
              <h3>Predicted Traffic Demand &amp; Queues (+{mlModel?.horizonSec ?? 15}s)</h3>
              <span className="panel-tag">
                {prediction ? `Prediction #${prediction.id}` : 'Awaiting run'}
              </span>
            </div>

            {prediction ? (
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Approach</th>
                      <th>Current Q</th>
                      <th>Pred. Demand</th>
                      <th>Exp. Arrivals</th>
                      <th>Pred. Queue</th>
                      <th>Congestion</th>
                    </tr>
                  </thead>
                  <tbody>
                    {DIRECTIONS.map((dir) => {
                      const d = prediction.directions[dir];
                      return (
                        <tr key={dir}>
                          <td className="font-medium">{DIRECTION_LABELS[dir]}</td>
                          <td className="mono">{d.currentQueue}</td>
                          <td className="mono">{d.predictedDemandPerMin.toFixed(1)}/m</td>
                          <td className="mono">{d.expectedArrivalsInHorizon.toFixed(1)}</td>
                          <td className="mono">{d.predictedQueueLength.toFixed(1)}</td>
                          <td>
                            <span
                              className={`cong-badge ${congestionClass(d.congestionLevel)}`}
                            >
                              {d.congestionLevel}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="history-empty-note">
                Click <strong>Predict Now</strong> to generate and store a live forecast in SQLite.
              </p>
            )}

            {recentPredictions.length > 0 && (
              <div className="pred-log">
                <span className="control-label">Recent Stored Predictions (SQLite)</span>
                <div className="pred-log-list mono">
                  {recentPredictions.slice(0, 4).map((item) => (
                    <span key={item.id} className="pred-log-chip">
                      #{item.id} t={Math.round(item.simTime)}s · NS {item.recommendedGreen.NS}s / EW{' '}
                      {item.recommendedGreen.EW}s · {item.overallCongestion}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
