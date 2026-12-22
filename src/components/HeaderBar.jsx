import React from 'react';
import { CONTROLLER_MODES, SIM_STATUS } from '../core/constants.js';

function formatClock(seconds) {
  const whole = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(whole / 60);
  const secs = whole % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export default function HeaderBar({
  status,
  mode,
  simTime,
  cycleCount,
  safetyViolations,
  backendOnline = false,
}) {
  const statusLabel =
    status === SIM_STATUS.RUNNING ? 'LIVE' : status === SIM_STATUS.PAUSED ? 'PAUSED' : 'READY';
  const statusClass =
    status === SIM_STATUS.RUNNING
      ? 'badge-live'
      : status === SIM_STATUS.PAUSED
      ? 'badge-paused'
      : 'badge-idle';

  return (
    <header className="header-bar">
      <div className="header-title-group">
        <div className="logo-mark" aria-hidden="true">
          <span className="dot-red" />
          <span className="dot-amber" />
          <span className="dot-green" />
        </div>
        <div>
          <h1>Smart Traffic Signal Optimization Simulator</h1>
          <p className="header-subtitle">
            Session 3 Final Prototype &middot; React + Express + SQLite + ML
          </p>
        </div>
      </div>

      <div className="header-meta">
        <div className="meta-pill">
          <span className="meta-label">API / DB</span>
          <span className={backendOnline ? 'text-green' : 'text-amber'}>
            {backendOnline ? 'ONLINE' : 'OFFLINE'}
          </span>
        </div>

        <div className="meta-pill">
          <span className="meta-label">MODE</span>
          <span
            className={
              mode === CONTROLLER_MODES.ML_ASSISTED
                ? 'text-purple'
                : mode === CONTROLLER_MODES.DYNAMIC
                  ? 'text-accent'
                  : 'text-amber'
            }
          >
            {mode === CONTROLLER_MODES.ML_ASSISTED
              ? 'ML-ASSISTED'
              : mode === CONTROLLER_MODES.DYNAMIC
                ? 'DYNAMIC ADAPTIVE'
                : 'FIXED-TIME'}
          </span>
        </div>

        <div className="meta-pill">
          <span className="meta-label">SIM TIME</span>
          <span className="mono">{formatClock(simTime)}</span>
        </div>

        <div className="meta-pill">
          <span className="meta-label">CYCLE</span>
          <span className="mono">#{cycleCount + 1}</span>
        </div>

        <div className="meta-pill">
          <span className="meta-label">CONFLICTS</span>
          <span className={safetyViolations === 0 ? 'mono text-green' : 'mono text-red'}>
            {safetyViolations}
          </span>
        </div>

        <span className={`status-badge ${statusClass}`}>
          <span className="status-dot" />
          {statusLabel}
        </span>
      </div>
    </header>
  );
}
