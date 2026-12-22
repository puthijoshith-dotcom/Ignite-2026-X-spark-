import React, { useState } from 'react';
import {
  CONTROLLER_MODES,
  DIRECTIONS,
  DIRECTION_LABELS,
  SCENARIOS,
  SIM_STATUS,
} from '../core/constants.js';

export default function ControlPanel({
  status,
  mode,
  speed,
  scenarioId,
  timing,
  arrivalRates,
  simTime = 0,
  configs = [],
  activeConfigId = '',
  backendOnline = false,
  isSavingRun = false,
  saveNotice = '',
  onStart,
  onPause,
  onResume,
  onReset,
  onModeChange,
  onSpeedChange,
  onScenarioChange,
  onTimingChange,
  onArrivalRateChange,
  onSaveRun,
  onSelectConfig,
  onSaveConfig,
  onDeleteConfig,
}) {
  const [runName, setRunName] = useState('');
  const [configName, setConfigName] = useState('');
  const [isSavingConfig, setIsSavingConfig] = useState(false);

  const handleSaveRunClick = async () => {
    const ok = await onSaveRun?.(runName.trim());
    if (ok) {
      setRunName('');
    }
  };

  const handleSaveConfigClick = async () => {
    if (!configName.trim()) return;
    setIsSavingConfig(true);
    try {
      const ok = await onSaveConfig?.(configName.trim());
      if (ok) {
        setConfigName('');
      }
    } finally {
      setIsSavingConfig(false);
    }
  };

  const selectedConfig = configs.find((c) => String(c.id) === String(activeConfigId));
  return (
    <section className="panel control-panel" aria-label="Simulation controls">
      <div className="panel-header">
        <h2>Simulation Controls</h2>
        <span className="panel-tag">Engine</span>
      </div>

      {/* Transport Buttons */}
      <div className="btn-row">
        {status === SIM_STATUS.IDLE && (
          <button type="button" className="btn btn-primary" onClick={onStart}>
            Start
          </button>
        )}
        {status === SIM_STATUS.RUNNING && (
          <button type="button" className="btn btn-amber" onClick={onPause}>
            Pause
          </button>
        )}
        {status === SIM_STATUS.PAUSED && (
          <button type="button" className="btn btn-primary" onClick={onResume}>
            Resume
          </button>
        )}
        <button type="button" className="btn btn-secondary" onClick={onReset}>
          Reset
        </button>
      </div>

      {/* Save Current Simulation Session */}
      <div className="control-group save-run-box">
        <label className="control-label" htmlFor="session-name-input">
          Save Session to Database
        </label>
        <div className="inline-form-row">
          <input
            id="session-name-input"
            type="text"
            className="text-input"
            placeholder="Optional run label…"
            value={runName}
            onChange={(e) => setRunName(e.target.value)}
            maxLength={80}
          />
          <button
            type="button"
            className="btn btn-secondary btn-compact"
            onClick={handleSaveRunClick}
            disabled={!backendOnline || isSavingRun}
            title={
              !backendOnline
                ? 'Start the Express backend to save runs'
                : 'Save session, metrics history, and final results to SQLite'
            }
          >
            {isSavingRun ? 'Saving…' : 'Save Run'}
          </button>
        </div>
        {simTime === 0 && backendOnline && (
          <p className="control-hint">Tip: Run simulation briefly to record live metrics.</p>
        )}
        {saveNotice && <p className="save-notice">{saveNotice}</p>}
      </div>

      {/* Controller Mode Selector */}
      <div className="control-group">
        <label className="control-label">Controller Mode</label>
        <div className="segmented-toggle toggle-3" role="group" aria-label="Controller mode">
          <button
            type="button"
            className={mode === CONTROLLER_MODES.FIXED ? 'seg-btn active-amber' : 'seg-btn'}
            onClick={() => onModeChange(CONTROLLER_MODES.FIXED)}
          >
            Fixed
          </button>
          <button
            type="button"
            className={mode === CONTROLLER_MODES.DYNAMIC ? 'seg-btn active-blue' : 'seg-btn'}
            onClick={() => onModeChange(CONTROLLER_MODES.DYNAMIC)}
          >
            Dynamic
          </button>
          <button
            type="button"
            className={mode === CONTROLLER_MODES.ML_ASSISTED ? 'seg-btn active-purple' : 'seg-btn'}
            onClick={() => onModeChange(CONTROLLER_MODES.ML_ASSISTED)}
          >
            ML-Assisted
          </button>
        </div>
      </div>

      {/* Speed Selector */}
      <div className="control-group">
        <label className="control-label">Simulation Speed</label>
        <div className="speed-row">
          {[1, 2, 4].map((val) => (
            <button
              key={val}
              type="button"
              className={speed === val ? 'chip-btn active' : 'chip-btn'}
              onClick={() => onSpeedChange(val)}
            >
              {val}x
            </button>
          ))}
        </div>
      </div>

      {/* Traffic Scenario Preset */}
      <div className="control-group">
        <label className="control-label" htmlFor="scenario-select">
          Traffic Scenario
        </label>
        <select
          id="scenario-select"
          className="select-input"
          value={scenarioId}
          onChange={(e) => onScenarioChange(e.target.value)}
        >
          {Object.values(SCENARIOS).map((sc) => (
            <option key={sc.id} value={sc.id}>
              {sc.label}
            </option>
          ))}
        </select>
        <p className="control-hint">{SCENARIOS[scenarioId]?.description}</p>
      </div>

      {/* Signal Timing Parameters */}
      <div className="control-group">
        <div className="control-label-row">
          <span className="control-label">Signal Timing Parameters</span>
        </div>

        <div className="slider-item">
          <div className="slider-meta">
            <span>Fixed Green</span>
            <span className="mono">{timing.fixedGreenDuration}s</span>
          </div>
          <input
            type="range"
            min="6"
            max="45"
            step="1"
            value={timing.fixedGreenDuration}
            onChange={(e) => onTimingChange({ fixedGreenDuration: Number(e.target.value) })}
          />
        </div>

        <div className="slider-item">
          <div className="slider-meta">
            <span>Dynamic Min Green</span>
            <span className="mono">{timing.dynamicMinGreen}s</span>
          </div>
          <input
            type="range"
            min="5"
            max="20"
            step="1"
            value={timing.dynamicMinGreen}
            onChange={(e) => onTimingChange({ dynamicMinGreen: Number(e.target.value) })}
          />
        </div>

        <div className="slider-item">
          <div className="slider-meta">
            <span>Dynamic Max Green</span>
            <span className="mono">{timing.dynamicMaxGreen}s</span>
          </div>
          <input
            type="range"
            min="15"
            max="60"
            step="1"
            value={timing.dynamicMaxGreen}
            onChange={(e) => onTimingChange({ dynamicMaxGreen: Number(e.target.value) })}
          />
        </div>

        <div className="slider-item">
          <div className="slider-meta">
            <span>Yellow Transition</span>
            <span className="mono">{timing.yellowDuration}s</span>
          </div>
          <input
            type="range"
            min="2"
            max="6"
            step="0.5"
            value={timing.yellowDuration}
            onChange={(e) => onTimingChange({ yellowDuration: Number(e.target.value) })}
          />
        </div>

        {/* Saved Signal Configs */}
        <div className="config-preset-box">
          <label className="control-label" htmlFor="config-select">
            Saved Timing Presets
          </label>
          <div className="inline-form-row">
            <select
              id="config-select"
              className="select-input"
              value={activeConfigId}
              onChange={(e) => onSelectConfig?.(e.target.value)}
              disabled={!backendOnline || configs.length === 0}
            >
              <option value="">— Select preset —</option>
              {configs.map((cfg) => (
                <option key={cfg.id} value={cfg.id}>
                  {cfg.name}
                  {cfg.isDefault ? ' (Default)' : ''}
                </option>
              ))}
            </select>
            {selectedConfig && !selectedConfig.isDefault && (
              <button
                type="button"
                className="btn btn-secondary btn-compact btn-danger-outline"
                onClick={() => onDeleteConfig?.(selectedConfig.id)}
                title="Delete selected preset"
              >
                Del
              </button>
            )}
          </div>
          <div className="inline-form-row">
            <input
              type="text"
              className="text-input"
              placeholder="New preset name…"
              value={configName}
              onChange={(e) => setConfigName(e.target.value)}
              maxLength={60}
            />
            <button
              type="button"
              className="btn btn-secondary btn-compact"
              onClick={handleSaveConfigClick}
              disabled={!backendOnline || isSavingConfig || configName.trim().length < 2}
            >
              {isSavingConfig ? '…' : 'Save'}
            </button>
          </div>
        </div>
      </div>

      {/* Live Arrival Rates per Direction */}
      <div className="control-group">
        <span className="control-label">Arrival Rates (vehicles / min)</span>
        <div className="rate-grid">
          {DIRECTIONS.map((dir) => (
            <div className="slider-item" key={dir}>
              <div className="slider-meta">
                <span>{DIRECTION_LABELS[dir]}</span>
                <span className="mono">{Math.round(arrivalRates[dir] * 60)}/m</span>
              </div>
              <input
                type="range"
                min="0"
                max="0.7"
                step="0.02"
                value={arrivalRates[dir]}
                onChange={(e) => onArrivalRateChange(dir, Number(e.target.value))}
              />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
