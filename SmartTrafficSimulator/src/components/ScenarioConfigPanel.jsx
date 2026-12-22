import React, { useState } from 'react';
import {
  ENVIRONMENTS,
  INCIDENT_TYPES,
  WEATHER_CONDITIONS,
} from '../core/scenarioConfig.js';

const TOGGLE_LABELS = [
  ['pedestrians', 'Pedestrians'],
  ['laneChanging', 'Lane Changing & Turns'],
  ['weatherEffects', 'Weather Effects'],
  ['randomIncidents', 'Random Incidents'],
  ['emergencyVehicles', 'Emergency Vehicles'],
  ['animalCrossings', 'Animal Crossings'],
  ['accidents', 'Accidents'],
  ['customScenery', 'Custom Scenery'],
];

export default function ScenarioConfigPanel({
  scenarioConfig,
  weather,
  activeIncidents = [],
  pedestrianCount = 0,
  emergencyPriority = null,
  backendOnline = false,
  savedEnvironments = [],
  customBackgroundImage = null,
  sceneryObjects = [],
  selectedSceneryId = null,
  onUpdateConfig,
  onTriggerEvent,
  onClearIncidents,
  onDispatchEmergency,
  onUploadBackground,
  onClearBackground,
  onAddScenery,
  onUpdateScenery,
  onRemoveScenery,
  onSaveEnvironment,
  onLoadEnvironment,
  onDeleteEnvironment,
}) {
  const [expanded, setExpanded] = useState(true);
  const [envName, setEnvName] = useState('');
  const [envNotice, setEnvNotice] = useState('');

  const toggles = scenarioConfig?.toggles || {};
  const selectedObj = sceneryObjects.find((o) => o.id === selectedSceneryId) || null;
  const activeEnv = ENVIRONMENTS[scenarioConfig?.environment] ?? ENVIRONMENTS.city;

  const handleToggle = (key) => {
    onUpdateConfig({ toggles: { [key]: !toggles[key] } });
  };

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!/^image\/(png|jpeg|jpg)$/i.test(file.type)) {
      setEnvNotice('Only PNG and JPG images are supported.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      onUploadBackground(reader.result);
      onUpdateConfig({ toggles: { customScenery: true } });
      setEnvNotice(`Loaded background: ${file.name}`);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSaveEnv = async () => {
    if (envName.trim().length < 2) return;
    try {
      await onSaveEnvironment(envName.trim());
      setEnvNotice(`Saved "${envName.trim()}"`);
      setEnvName('');
    } catch (err) {
      setEnvNotice(`Save failed: ${err.message}`);
    }
  };

  return (
    <section className="panel scenario-panel" aria-label="Optional Scenario Configuration">
      <div className="panel-header scenario-header">
        <div>
          <h2>Optional Scenario Configuration</h2>
          <p className="panel-subtitle">
            All features are optional and independent of Fixed-Time, Dynamic Adaptive, and ML-Assisted controllers.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-secondary btn-compact"
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? 'Hide Options' : 'Show Options'}
        </button>
      </div>

      {expanded && (
        <div className="scenario-grid">
          {/* Independent ON/OFF Toggles */}
          <div className="scenario-box">
            <h3>Feature Toggles</h3>
            <div className="toggle-list">
              {TOGGLE_LABELS.map(([key, label]) => (
                <label key={key} className="toggle-item">
                  <input
                    type="checkbox"
                    checked={Boolean(toggles[key])}
                    onChange={() => handleToggle(key)}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
            <div className="scenario-live-stats mono">
              <span>Incidents: {activeIncidents.length}</span>
              <span>Pedestrians: {pedestrianCount}</span>
              {emergencyPriority && (
                <span className="text-red">EMERGENCY: {emergencyPriority.type.toUpperCase()}</span>
              )}
            </div>
          </div>

          {/* Environment, Weather & Events */}
          <div className="scenario-box">
            <h3>Environment, Weather &amp; Events</h3>
            <div className="inline-form-row">
              <label className="mini-label" htmlFor="env-select">Environment</label>
              <select
                id="env-select"
                className="select-input compact-select"
                value={scenarioConfig.environment}
                onChange={(e) => onUpdateConfig({ environment: e.target.value })}
              >
                {Object.values(ENVIRONMENTS).map((env) => (
                  <option key={env.id} value={env.id}>{env.label}</option>
                ))}
              </select>
            </div>

            <div className="inline-form-row">
              <label className="mini-label" htmlFor="weather-select">Weather</label>
              <select
                id="weather-select"
                className="select-input compact-select"
                value={scenarioConfig.weather}
                onChange={(e) => onUpdateConfig({ weather: e.target.value })}
              >
                {Object.values(WEATHER_CONDITIONS).map((w) => (
                  <option key={w.id} value={w.id}>{w.label}</option>
                ))}
              </select>
            </div>

            <p className="control-hint mono">
              Speed: {Math.round((weather?.speedMultiplier ?? 1) * 100)}% &middot; Visibility:{' '}
              {Math.round((weather?.visibility ?? 1) * 100)}%
            </p>

            <div className="slider-item">
              <div className="slider-meta">
                <span>Event Probability</span>
                <span className="mono">{Math.round((scenarioConfig.eventProbability ?? 0.04) * 100)}%/s</span>
              </div>
              <input
                type="range"
                min="0"
                max="0.2"
                step="0.01"
                value={scenarioConfig.eventProbability ?? 0.04}
                onChange={(e) => onUpdateConfig({ eventProbability: Number(e.target.value) })}
              />
            </div>

            <div className="slider-item">
              <div className="slider-meta">
                <span>Event Duration</span>
                <span className="mono">{scenarioConfig.eventDuration ?? 18}s</span>
              </div>
              <input
                type="range"
                min="6"
                max="45"
                step="1"
                value={scenarioConfig.eventDuration ?? 18}
                onChange={(e) => onUpdateConfig({ eventDuration: Number(e.target.value) })}
              />
            </div>

            <div className="btn-row-wrap">
              {activeEnv.events.map((evId) => (
                <button
                  key={evId}
                  type="button"
                  className="btn-inline"
                  onClick={() => onTriggerEvent(evId)}
                >
                  Trigger {INCIDENT_TYPES[evId]?.label ?? evId}
                </button>
              ))}
              {activeIncidents.length > 0 && (
                <button type="button" className="btn-inline btn-danger-inline" onClick={onClearIncidents}>
                  Clear Events
                </button>
              )}
            </div>

            <div className="btn-row-wrap">
              <span className="mini-label">Dispatch Emergency:</span>
              <button type="button" className="btn-inline" onClick={() => onDispatchEmergency('ambulance')}>
                Ambulance
              </button>
              <button type="button" className="btn-inline" onClick={() => onDispatchEmergency('fire_engine')}>
                Fire Engine
              </button>
              <button type="button" className="btn-inline" onClick={() => onDispatchEmergency('police')}>
                Police
              </button>
            </div>
          </div>

          {/* Custom Environment Studio */}
          <div className="scenario-box">
            <h3>Custom Environment Studio</h3>
            <p className="control-hint">
              Upload PNG/JPG scenery and place objects safely outside roads, intersections, and signals. Drag placed objects on the canvas.
            </p>

            <div className="btn-row-wrap">
              <label className="btn-inline file-btn">
                Upload PNG/JPG
                <input type="file" accept="image/png,image/jpeg" hidden onChange={handleFileChange} />
              </label>
              {customBackgroundImage && (
                <button type="button" className="btn-inline btn-danger-inline" onClick={onClearBackground}>
                  Remove BG
                </button>
              )}
            </div>

            <div className="btn-row-wrap">
              <button type="button" className="btn-inline" onClick={() => onAddScenery('tree')}>+ Tree</button>
              <button type="button" className="btn-inline" onClick={() => onAddScenery('building')}>+ Building</button>
              <button type="button" className="btn-inline" onClick={() => onAddScenery('mountain')}>+ Mountain</button>
            </div>

            {selectedObj && (
              <div className="selected-obj-box">
                <div className="slider-meta">
                  <span>Selected: {selectedObj.kind}</span>
                  <button
                    type="button"
                    className="btn-inline btn-danger-inline"
                    onClick={() => onRemoveScenery(selectedObj.id)}
                  >
                    Remove
                  </button>
                </div>
                <div className="slider-item">
                  <div className="slider-meta"><span>Size</span><span className="mono">{selectedObj.size}px</span></div>
                  <input
                    type="range"
                    min="24"
                    max="96"
                    step="2"
                    value={selectedObj.size}
                    onChange={(e) => onUpdateScenery(selectedObj.id, { size: Number(e.target.value) })}
                  />
                </div>
              </div>
            )}

            <div className="inline-form-row">
              <input
                type="text"
                className="text-input"
                placeholder="Environment name…"
                value={envName}
                onChange={(e) => setEnvName(e.target.value)}
                maxLength={60}
              />
              <button
                type="button"
                className="btn btn-secondary btn-compact"
                onClick={handleSaveEnv}
                disabled={!backendOnline || envName.trim().length < 2}
              >
                Save Env
              </button>
            </div>

            {savedEnvironments.length > 0 && (
              <div className="env-saved-list">
                {savedEnvironments.map((env) => (
                  <div key={env.id} className="env-saved-row">
                    <span>{env.name}</span>
                    <div className="row-actions">
                      <button type="button" className="btn-inline" onClick={() => onLoadEnvironment(env)}>Load</button>
                      <button type="button" className="btn-inline btn-danger-inline" onClick={() => onDeleteEnvironment(env.id)}>Del</button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {envNotice && <p className="save-notice">{envNotice}</p>}
          </div>
        </div>
      )}
    </section>
  );
}
