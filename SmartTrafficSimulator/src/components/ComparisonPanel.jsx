import React, { useEffect, useMemo, useState } from 'react';
import { runFairComparison } from '../core/comparisonRunner.js';
import { SCENARIOS } from '../core/constants.js';

function BarComparisonChart({ label, unit, fixedVal, dynamicVal, mlVal, lowerIsBetter }) {
  const maxVal = Math.max(1, fixedVal, dynamicVal, mlVal ?? 0) * 1.15;
  const fixedPct = (fixedVal / maxVal) * 100;
  const dynamicPct = (dynamicVal / maxVal) * 100;
  const mlPct = mlVal !== undefined && mlVal !== null ? (mlVal / maxVal) * 100 : 0;
  const compareVal = mlVal !== undefined && mlVal !== null ? mlVal : dynamicVal;
  const delta = fixedVal > 0 ? ((compareVal - fixedVal) / fixedVal) * 100 : 0;
  const improved = lowerIsBetter ? delta < -0.5 : delta > 0.5;
  const worse = lowerIsBetter ? delta > 0.5 : delta < -0.5;

  return (
    <div className="cmp-metric-card">
      <div className="cmp-metric-head">
        <span className="cmp-metric-title">{label}</span>
        <span
          className={`cmp-delta mono ${
            improved ? 'delta-good' : worse ? 'delta-bad' : 'delta-neutral'
          }`}
        >
          {delta > 0 ? '+' : ''}
          {delta.toFixed(1)}%
        </span>
      </div>

      <div className="cmp-bar-row">
        <span className="cmp-bar-label">Fixed</span>
        <div className="cmp-bar-track">
          <div className="cmp-bar-fill fill-fixed" style={{ width: `${fixedPct}%` }} />
        </div>
        <span className="cmp-bar-val mono">
          {Number.isInteger(fixedVal) ? fixedVal : fixedVal.toFixed(1)}
          {unit}
        </span>
      </div>

      <div className="cmp-bar-row">
        <span className="cmp-bar-label">Dynamic</span>
        <div className="cmp-bar-track">
          <div className="cmp-bar-fill fill-dynamic" style={{ width: `${dynamicPct}%` }} />
        </div>
        <span className="cmp-bar-val mono">
          {Number.isInteger(dynamicVal) ? dynamicVal : dynamicVal.toFixed(1)}
          {unit}
        </span>
      </div>

      {mlVal !== undefined && mlVal !== null && (
        <div className="cmp-bar-row">
          <span className="cmp-bar-label">ML-Assist</span>
          <div className="cmp-bar-track">
            <div className="cmp-bar-fill fill-ml" style={{ width: `${mlPct}%` }} />
          </div>
          <span className="cmp-bar-val mono">
            {Number.isInteger(mlVal) ? mlVal : mlVal.toFixed(1)}
            {unit}
          </span>
        </div>
      )}
    </div>
  );
}

function TimelineSvgChart({ fixedTimeline, dynamicTimeline, mlTimeline }) {
  const chartData = useMemo(() => {
    const width = 560;
    const height = 160;
    const padL = 36;
    const padR = 14;
    const padT = 16;
    const padB = 26;
    const innerW = width - padL - padR;
    const innerH = height - padT - padB;

    const maxTime = Math.max(
      1,
      fixedTimeline[fixedTimeline.length - 1]?.time ?? 1,
      dynamicTimeline[dynamicTimeline.length - 1]?.time ?? 1,
      mlTimeline?.[mlTimeline.length - 1]?.time ?? 1
    );
    const maxWait = Math.max(
      5,
      ...fixedTimeline.map((p) => p.avgWait),
      ...dynamicTimeline.map((p) => p.avgWait),
      ...(mlTimeline ? mlTimeline.map((p) => p.avgWait) : [])
    ) * 1.12;

    const toPath = (points) =>
      points
        .map((pt, idx) => {
          const x = padL + (pt.time / maxTime) * innerW;
          const y = padT + innerH - (pt.avgWait / maxWait) * innerH;
          return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(' ');

    return {
      width,
      height,
      padL,
      padR,
      padT,
      padB,
      innerW,
      innerH,
      maxTime,
      maxWait,
      fixedPath: toPath(fixedTimeline),
      dynamicPath: toPath(dynamicTimeline),
      mlPath: mlTimeline && mlTimeline.length > 0 ? toPath(mlTimeline) : null,
    };
  }, [fixedTimeline, dynamicTimeline, mlTimeline]);

  return (
    <div className="timeline-box">
      <div className="timeline-header">
        <span>Average Waiting Time Over Simulation Horizon</span>
        <div className="legend-inline">
          <span>
            <i className="legend-swatch swatch-fixed" />
            Fixed-Time
          </span>
          <span>
            <i className="legend-swatch swatch-dynamic" />
            Dynamic Adaptive
          </span>
          {chartData.mlPath && (
            <span>
              <i className="legend-swatch swatch-ml" />
              ML-Assisted
            </span>
          )}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${chartData.width} ${chartData.height}`}
        className="timeline-svg"
        role="img"
        aria-label="Average waiting time comparison line chart"
      >
        {[0, 0.5, 1].map((frac) => {
          const y = chartData.padT + chartData.innerH * (1 - frac);
          return (
            <g key={frac}>
              <line
                x1={chartData.padL}
                y1={y}
                x2={chartData.width - chartData.padR}
                y2={y}
                stroke="rgba(148,163,184,0.16)"
                strokeDasharray="3 3"
              />
              <text
                x={chartData.padL - 6}
                y={y + 3}
                textAnchor="end"
                fontSize="10"
                fill="#94a3b8"
              >
                {(chartData.maxWait * frac).toFixed(0)}s
              </text>
            </g>
          );
        })}

        <path d={chartData.fixedPath} fill="none" stroke="#f59e0b" strokeWidth="2.2" />
        <path d={chartData.dynamicPath} fill="none" stroke="#38bdf8" strokeWidth="2.2" />
        {chartData.mlPath && (
          <path d={chartData.mlPath} fill="none" stroke="#a78bfa" strokeWidth="2.2" />
        )}

        <text
          x={chartData.padL}
          y={chartData.height - 6}
          fontSize="10"
          fill="#94a3b8"
        >
          0s
        </text>
        <text
          x={chartData.padL + chartData.innerW / 2}
          y={chartData.height - 6}
          textAnchor="middle"
          fontSize="10"
          fill="#94a3b8"
        >
          {Math.round(chartData.maxTime / 2)}s
        </text>
        <text
          x={chartData.width - chartData.padR}
          y={chartData.height - 6}
          textAnchor="end"
          fontSize="10"
          fill="#94a3b8"
        >
          {chartData.maxTime}s
        </text>
      </svg>
    </div>
  );
}

export default function ComparisonPanel({
  scenarioId,
  timing,
  arrivalRates,
  backendOnline = false,
  onSaveComparison,
  loadedComparison = null,
}) {
  const [durationSec, setDurationSec] = useState(180);
  const [result, setResult] = useState(() =>
    runFairComparison({ durationSec: 180, scenarioId, timing, baseRates: arrivalRates })
  );
  const [isRunning, setIsRunning] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState('');

  useEffect(() => {
    if (!loadedComparison) return;
    setResult({
      durationSec: loadedComparison.durationSec,
      scenarioId: loadedComparison.scenarioId,
      seed: loadedComparison.seed,
      timing: loadedComparison.timing,
      arrivalRates: loadedComparison.arrivalRates,
      totalScheduledArrivals: loadedComparison.totalScheduledArrivals,
      fixed: loadedComparison.fixed,
      dynamic: loadedComparison.dynamic,
    });
    setDurationSec(loadedComparison.durationSec);
    setSaveMessage(`Loaded saved comparison #${loadedComparison.id}`);
  }, [loadedComparison]);

  const handleRunComparison = () => {
    setIsRunning(true);
    setSaveMessage('');
    // Run asynchronously on next frame so button feedback paints cleanly
    requestAnimationFrame(() => {
      const nextResult = runFairComparison({
        durationSec,
        scenarioId,
        timing,
        baseRates: arrivalRates,
        seed: 424242,
      });
      setResult(nextResult);
      setIsRunning(false);
    });
  };

  const handleSaveComparison = async () => {
    if (!onSaveComparison || !backendOnline) return;
    setIsSaving(true);
    setSaveMessage('');
    try {
      const saved = await onSaveComparison({
        label: `${SCENARIOS[result.scenarioId]?.label ?? result.scenarioId} (${result.durationSec}s)`,
        scenarioId: result.scenarioId,
        durationSec: result.durationSec,
        seed: result.seed ?? 424242,
        totalScheduledArrivals: result.totalScheduledArrivals ?? 0,
        timing: result.timing ?? timing,
        arrivalRates: result.arrivalRates ?? arrivalRates,
        fixed: result.fixed,
        dynamic: result.dynamic,
      });
      if (saved) {
        setSaveMessage(`Saved as Comparison #${saved.id}`);
      }
    } catch (err) {
      setSaveMessage(`Save failed: ${err.message}`);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <section className="panel comparison-panel" aria-label="Fixed vs Dynamic fair comparison">
      <div className="panel-header comparison-header">
        <div>
          <h2>Fixed-Time vs Dynamic vs ML-Assisted Comparison</h2>
          <p className="panel-subtitle">
            Headless deterministic benchmark &middot; Identical seeded arrival stream (
            {result.totalScheduledArrivals} vehicles over {result.durationSec}s,{' '}
            {SCENARIOS[result.scenarioId]?.label ?? 'Custom'})
          </p>
        </div>

        <div className="comparison-actions">
          <select
            className="select-input compact-select"
            aria-label="Benchmark duration"
            value={durationSec}
            onChange={(e) => setDurationSec(Number(e.target.value))}
          >
            <option value={120}>120s run</option>
            <option value={180}>180s run</option>
            <option value={300}>300s run</option>
          </select>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleRunComparison}
            disabled={isRunning}
          >
            {isRunning ? 'Running…' : 'Run Fair Comparison'}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleSaveComparison}
            disabled={!backendOnline || isSaving || isRunning}
            title={
              !backendOnline
                ? 'Start the Express backend to save comparisons'
                : 'Save Fixed vs Dynamic benchmark to SQLite'
            }
          >
            {isSaving ? 'Saving…' : 'Save Comparison'}
          </button>
        </div>
      </div>

      {saveMessage && <p className="save-notice comparison-save-notice">{saveMessage}</p>}

      <div className="cmp-cards-grid">
        <BarComparisonChart
          label="Average Waiting Time"
          unit="s"
          fixedVal={result.fixed.averageWaitingTime}
          dynamicVal={result.dynamic.averageWaitingTime}
          mlVal={result.mlAssisted?.averageWaitingTime}
          lowerIsBetter
        />
        <BarComparisonChart
          label="Total Vehicles Passed"
          unit=""
          fixedVal={result.fixed.totalVehiclesPassed}
          dynamicVal={result.dynamic.totalVehiclesPassed}
          mlVal={result.mlAssisted?.totalVehiclesPassed}
          lowerIsBetter={false}
        />
        <BarComparisonChart
          label="Maximum Queue Length"
          unit=""
          fixedVal={result.fixed.maxQueueLength}
          dynamicVal={result.dynamic.maxQueueLength}
          mlVal={result.mlAssisted?.maxQueueLength}
          lowerIsBetter
        />
        <BarComparisonChart
          label="Average Queue Length"
          unit=""
          fixedVal={result.fixed.averageQueueLength}
          dynamicVal={result.dynamic.averageQueueLength}
          mlVal={result.mlAssisted?.averageQueueLength}
          lowerIsBetter
        />
      </div>

      <TimelineSvgChart
        fixedTimeline={result.fixed.timeline}
        dynamicTimeline={result.dynamic.timeline}
        mlTimeline={result.mlAssisted?.timeline}
      />

      <div className="cmp-footnote">
        <span>
          Fixed conflicts: <strong className="mono">{result.fixed.safetyViolations}</strong>
        </span>
        <span>
          Dynamic conflicts:{' '}
          <strong className="mono">{result.dynamic.safetyViolations}</strong>
        </span>
        {result.mlAssisted && (
          <span>
            ML-Assisted conflicts:{' '}
            <strong className="mono">{result.mlAssisted.safetyViolations}</strong>
          </span>
        )}
        <span>
          Switches (F / D{result.mlAssisted ? ' / ML' : ''}):{' '}
          <strong className="mono">
            {result.fixed.phaseSwitches} / {result.dynamic.phaseSwitches}
            {result.mlAssisted ? ` / ${result.mlAssisted.phaseSwitches}` : ''}
          </strong>
        </span>
        <span className="formula-note">
          Identical seeded arrival stream &middot; % badge compares {result.mlAssisted ? 'ML-Assisted' : 'Dynamic'} vs Fixed
        </span>
      </div>
    </section>
  );
}
