import React from 'react';
import { CONTROLLER_MODES, DIRECTIONS, DIRECTION_LABELS } from '../core/constants.js';

export default function SignalStatusStrip({ signal, mode, timing }) {
  const activeStageDuration =
    signal.stage === 'GREEN'
      ? signal.targetGreenDuration
      : signal.stage === 'YELLOW'
      ? timing.yellowDuration
      : timing.allRedDuration;
  const remaining = Math.max(0, activeStageDuration - signal.elapsedInStage);
  const progressPct =
    activeStageDuration > 0 ? Math.min(100, (signal.elapsedInStage / activeStageDuration) * 100) : 100;

  return (
    <section className="panel signal-strip" aria-label="Active traffic signal status">
      <div className="signal-strip-top">
        <div className="signal-pills">
          {DIRECTIONS.map((dir) => {
            const state = signal.lights[dir];
            return (
              <div className={`dir-signal-pill state-${state.toLowerCase()}`} key={dir}>
                <span className="lamp-dot" />
                <span className="dir-name">{DIRECTION_LABELS[dir]}</span>
                <span className="dir-state">{state}</span>
              </div>
            );
          })}
        </div>

        <div className="phase-countdown">
          <span className="meta-label">
            {signal.stage === 'ALL_RED' ? 'CLEARANCE' : `${signal.activePhase} ${signal.stage}`}
          </span>
          <span className="mono countdown-val">{remaining.toFixed(1)}s</span>
        </div>
      </div>

      <div className="phase-progress-track" aria-hidden="true">
        <div
          className={`phase-progress-bar bar-${signal.stage.toLowerCase()}`}
          style={{ width: `${progressPct}%` }}
        />
      </div>

      <div className="signal-reason-row">
        <span className="reason-text">{signal.decisionReason}</span>
        {mode === CONTROLLER_MODES.DYNAMIC && (
          <div className="score-badges mono">
            <span>NS Score: {signal.lastScores.NS.toFixed(2)}</span>
            <span>EW Score: {signal.lastScores.EW.toFixed(2)}</span>
          </div>
        )}
      </div>
    </section>
  );
}
