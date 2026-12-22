import React, { useMemo, useState } from 'react';
import { SCENARIOS } from '../core/constants.js';

function formatTimestamp(iso) {
  if (!iso) return '—';
  const normalized = iso.includes('T') ? iso : `${iso.replace(' ', 'T')}Z`;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function MiniMetricsChart({ metrics }) {
  const chart = useMemo(() => {
    if (!metrics || metrics.length < 2) return null;
    const width = 520;
    const height = 110;
    const padL = 34;
    const padR = 12;
    const padT = 12;
    const padB = 22;
    const innerW = width - padL - padR;
    const innerH = height - padT - padB;
    const maxTime = Math.max(1, metrics[metrics.length - 1].simTime);
    const maxWait = Math.max(4, ...metrics.map((m) => m.averageWaitingTime)) * 1.15;

    const path = metrics
      .map((m, idx) => {
        const x = padL + (m.simTime / maxTime) * innerW;
        const y = padT + innerH - (m.averageWaitingTime / maxWait) * innerH;
        return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

    return { width, height, padL, padR, padT, padB, innerW, innerH, maxTime, maxWait, path };
  }, [metrics]);

  if (!chart) {
    return (
      <p className="history-empty-note">
        No time-series metric points recorded yet (run simulation longer than 5s before saving).
      </p>
    );
  }

  return (
    <svg
      viewBox={`0 0 ${chart.width} ${chart.height}`}
      className="timeline-svg history-svg"
      role="img"
      aria-label="Saved simulation average waiting time timeline"
    >
      {[0, 0.5, 1].map((frac) => {
        const y = chart.padT + chart.innerH * (1 - frac);
        return (
          <g key={frac}>
            <line
              x1={chart.padL}
              y1={y}
              x2={chart.width - chart.padR}
              y2={y}
              stroke="rgba(148,163,184,0.16)"
              strokeDasharray="3 3"
            />
            <text x={chart.padL - 5} y={y + 3} textAnchor="end" fontSize="10" fill="#94a3b8">
              {(chart.maxWait * frac).toFixed(0)}s
            </text>
          </g>
        );
      })}
      <path d={chart.path} fill="none" stroke="#38bdf8" strokeWidth="2.2" />
      <text x={chart.padL} y={chart.height - 5} fontSize="10" fill="#94a3b8">
        0s
      </text>
      <text
        x={chart.width - chart.padR}
        y={chart.height - 5}
        textAnchor="end"
        fontSize="10"
        fill="#94a3b8"
      >
        {Math.round(chart.maxTime)}s
      </text>
    </svg>
  );
}

export default function HistoryPanel({
  simulations,
  comparisons,
  selectedSimulation,
  backendOnline,
  isLoading,
  onRefresh,
  onFilterMode,
  filterMode,
  onViewSimulation,
  onDeleteSimulation,
  onLoadComparison,
  onDeleteComparison,
}) {
  const [activeTab, setActiveTab] = useState('simulations');

  const avgWaitReduction = useMemo(() => {
    if (!comparisons || comparisons.length === 0) return null;
    const sum = comparisons.reduce((acc, c) => acc + (c.waitImprovementPct || 0), 0);
    return sum / comparisons.length;
  }, [comparisons]);

  return (
    <section className="panel history-panel" aria-label="Historical simulation results">
      <div className="panel-header history-header">
        <div>
          <h2>Saved History &amp; Performance Records</h2>
          <p className="panel-subtitle">
            SQLite-backed sessions, time-series traffic metrics, and controller benchmarks
          </p>
        </div>

        <div className="history-header-actions">
          <div className="history-stat-chips">
            <span className="history-chip">
              <strong className="mono">{simulations.length}</strong> sessions
            </span>
            <span className="history-chip">
              <strong className="mono">{comparisons.length}</strong> comparisons
            </span>
            {avgWaitReduction !== null && (
              <span className="history-chip chip-good">
                Avg wait delta:{' '}
                <strong className="mono">
                  {avgWaitReduction > 0 ? '-' : '+'}
                  {Math.abs(avgWaitReduction).toFixed(1)}%
                </strong>
              </span>
            )}
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-compact"
            onClick={onRefresh}
            disabled={isLoading || !backendOnline}
          >
            {isLoading ? 'Syncing…' : 'Refresh'}
          </button>
        </div>
      </div>

      {!backendOnline ? (
        <div className="history-offline-box">
          Backend API is offline. Start the Express server (<code>cd server &amp;&amp; npm start</code>)
          to save and retrieve historical simulation data.
        </div>
      ) : (
        <>
          <div className="history-toolbar">
            <div className="tab-group" role="tablist" aria-label="History view">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'simulations'}
                className={activeTab === 'simulations' ? 'tab-btn active' : 'tab-btn'}
                onClick={() => setActiveTab('simulations')}
              >
                Saved Simulations ({simulations.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'comparisons'}
                className={activeTab === 'comparisons' ? 'tab-btn active' : 'tab-btn'}
                onClick={() => setActiveTab('comparisons')}
              >
                Saved Comparisons ({comparisons.length})
              </button>
            </div>

            {activeTab === 'simulations' && (
              <select
                className="select-input compact-select"
                aria-label="Filter simulations by controller mode"
                value={filterMode}
                onChange={(e) => onFilterMode(e.target.value)}
              >
                <option value="">All controllers</option>
                <option value="DYNAMIC">Dynamic Adaptive</option>
                <option value="FIXED">Fixed-Time</option>
              </select>
            )}
          </div>

          {activeTab === 'simulations' ? (
            <>
              {simulations.length === 0 ? (
                <p className="history-empty">
                  No simulation sessions saved yet. Run the simulation and click{' '}
                  <strong>Save Run</strong> in the control panel.
                </p>
              ) : (
                <div className="table-scroll">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>ID</th>
                        <th>Session</th>
                        <th>Mode</th>
                        <th>Scenario</th>
                        <th>Duration</th>
                        <th>Avg Wait</th>
                        <th>Passed</th>
                        <th>Max Queue</th>
                        <th>Saved</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {simulations.map((sim) => {
                        const isSelected = selectedSimulation?.id === sim.id;
                        return (
                          <tr key={sim.id} className={isSelected ? 'row-selected' : ''}>
                            <td className="mono">#{sim.id}</td>
                            <td className="font-medium">{sim.name}</td>
                            <td>
                              <span
                                className={`mode-pill ${
                                  sim.mode === 'DYNAMIC' ? 'pill-dynamic' : 'pill-fixed'
                                }`}
                              >
                                {sim.mode === 'DYNAMIC' ? 'DYNAMIC' : 'FIXED'}
                              </span>
                            </td>
                            <td>{SCENARIOS[sim.scenarioId]?.label ?? sim.scenarioId}</td>
                            <td className="mono">{Math.round(sim.simDurationSec)}s</td>
                            <td className="mono">
                              {sim.result ? `${sim.result.averageWaitingTime.toFixed(1)}s` : '—'}
                            </td>
                            <td className="mono">
                              {sim.result ? sim.result.totalVehiclesPassed : '—'}
                            </td>
                            <td className="mono">
                              {sim.result ? sim.result.maxQueueLength : '—'}
                            </td>
                            <td className="text-muted-sm">{formatTimestamp(sim.createdAt)}</td>
                            <td>
                              <div className="row-actions">
                                <button
                                  type="button"
                                  className="btn-inline"
                                  onClick={() => onViewSimulation(sim.id)}
                                >
                                  {isSelected ? 'Hide' : 'View'}
                                </button>
                                <button
                                  type="button"
                                  className="btn-inline btn-danger-inline"
                                  onClick={() => onDeleteSimulation(sim.id)}
                                >
                                  Delete
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {selectedSimulation && (
                <div className="history-detail-card">
                  <div className="history-detail-head">
                    <div>
                      <h3>
                        Session #{selectedSimulation.id}: {selectedSimulation.name}
                      </h3>
                      <p className="panel-subtitle">
                        {selectedSimulation.mode === 'DYNAMIC'
                          ? 'Dynamic Adaptive'
                          : 'Fixed-Time'}{' '}
                        &middot;{' '}
                        {SCENARIOS[selectedSimulation.scenarioId]?.label ??
                          selectedSimulation.scenarioId}{' '}
                        &middot; Fixed green: {selectedSimulation.timing?.fixedGreenDuration}s,
                        Dynamic: [{selectedSimulation.timing?.dynamicMinGreen}s–
                        {selectedSimulation.timing?.dynamicMaxGreen}s], Yellow:{' '}
                        {selectedSimulation.timing?.yellowDuration}s
                      </p>
                    </div>
                    <span className="panel-tag">
                      {selectedSimulation.metrics?.length ?? 0} metric points
                    </span>
                  </div>

                  {selectedSimulation.result && (
                    <div className="detail-kpi-row">
                      <div>
                        <span>Avg Wait</span>
                        <strong className="mono">
                          {selectedSimulation.result.averageWaitingTime.toFixed(2)}s
                        </strong>
                      </div>
                      <div>
                        <span>Throughput</span>
                        <strong className="mono">
                          {selectedSimulation.result.throughputPerMinute.toFixed(1)}/min
                        </strong>
                      </div>
                      <div>
                        <span>Vehicles Passed</span>
                        <strong className="mono">
                          {selectedSimulation.result.totalVehiclesPassed}
                        </strong>
                      </div>
                      <div>
                        <span>Avg Queue</span>
                        <strong className="mono">
                          {selectedSimulation.result.averageQueueLength.toFixed(1)}
                        </strong>
                      </div>
                      <div>
                        <span>Density</span>
                        <strong className="mono">
                          {Math.round(selectedSimulation.result.averageDensity * 100)}%
                        </strong>
                      </div>
                      <div>
                        <span>Conflicts</span>
                        <strong className="mono">
                          {selectedSimulation.result.safetyViolations}
                        </strong>
                      </div>
                    </div>
                  )}

                  <MiniMetricsChart metrics={selectedSimulation.metrics} />
                </div>
              )}
            </>
          ) : comparisons.length === 0 ? (
            <p className="history-empty">
              No comparisons saved yet. Click <strong>Save Comparison</strong> in the Fixed-Time vs
              Dynamic Adaptive Comparison panel above.
            </p>
          ) : (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Benchmark</th>
                    <th>Scenario</th>
                    <th>Horizon</th>
                    <th>Fixed Wait</th>
                    <th>Dynamic Wait</th>
                    <th>Wait Reduction</th>
                    <th>Passed (F / D)</th>
                    <th>Saved</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {comparisons.map((cmp) => (
                    <tr key={cmp.id}>
                      <td className="mono">#{cmp.id}</td>
                      <td className="font-medium">{cmp.label}</td>
                      <td>{SCENARIOS[cmp.scenarioId]?.label ?? cmp.scenarioId}</td>
                      <td className="mono">{Math.round(cmp.durationSec)}s</td>
                      <td className="mono">{cmp.fixed.averageWaitingTime.toFixed(1)}s</td>
                      <td className="mono">{cmp.dynamic.averageWaitingTime.toFixed(1)}s</td>
                      <td>
                        <span
                          className={`cmp-delta mono ${
                            cmp.waitImprovementPct > 0.5
                              ? 'delta-good'
                              : cmp.waitImprovementPct < -0.5
                                ? 'delta-bad'
                                : 'delta-neutral'
                          }`}
                        >
                          {cmp.waitImprovementPct > 0 ? '-' : '+'}
                          {Math.abs(cmp.waitImprovementPct).toFixed(1)}%
                        </span>
                      </td>
                      <td className="mono">
                        {cmp.fixed.totalVehiclesPassed} / {cmp.dynamic.totalVehiclesPassed}
                      </td>
                      <td className="text-muted-sm">{formatTimestamp(cmp.createdAt)}</td>
                      <td>
                        <div className="row-actions">
                          <button
                            type="button"
                            className="btn-inline"
                            onClick={() => onLoadComparison(cmp)}
                          >
                            Load
                          </button>
                          <button
                            type="button"
                            className="btn-inline btn-danger-inline"
                            onClick={() => onDeleteComparison(cmp.id)}
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
