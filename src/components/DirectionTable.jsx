import React from 'react';
import { DIRECTIONS, DIRECTION_LABELS } from '../core/constants.js';

export default function DirectionTable({ metrics, lights, vehicleTypeCounts }) {
  return (
    <section className="panel" aria-label="Per-direction traffic statistics">
      <div className="panel-header">
        <h2>Approach Breakdown</h2>
        <span className="panel-tag">Live Data</span>
      </div>

      <div className="table-scroll">
        <table className="data-table">
          <thead>
            <tr>
              <th>Road</th>
              <th>Signal</th>
              <th>Queue</th>
              <th>Waiting</th>
              <th>Avg Wait</th>
              <th>Max Q</th>
              <th>Passed</th>
              <th>Density</th>
              <th>Arrival</th>
            </tr>
          </thead>
          <tbody>
            {DIRECTIONS.map((dir) => {
              const d = metrics.directions[dir];
              const light = lights[dir];
              return (
                <tr key={dir}>
                  <td className="font-medium">{DIRECTION_LABELS[dir]}</td>
                  <td>
                    <span className={`mini-state state-${light.toLowerCase()}`}>{light}</span>
                  </td>
                  <td className="mono">{d.queueLength}</td>
                  <td className="mono">{d.waitingCount}</td>
                  <td className="mono">{d.avgWaitingTime.toFixed(1)}s</td>
                  <td className="mono">{d.maxQueueLength}</td>
                  <td className="mono">{d.vehiclesPassed}</td>
                  <td className="mono">
                    <div className="density-cell">
                      <div className="density-bar">
                        <div
                          className="density-fill"
                          style={{ width: `${Math.min(100, Math.round(d.density * 100))}%` }}
                        />
                      </div>
                      <span>{Math.round(d.density * 100)}%</span>
                    </div>
                  </td>
                  <td className="mono">{(d.arrivalRate * 60).toFixed(0)}/m</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {vehicleTypeCounts && (
        <div className="fleet-strip">
          <span className="meta-label">Generated Fleet:</span>
          <span className="mono">Cars: {vehicleTypeCounts.car}</span>
          <span className="mono">Buses: {vehicleTypeCounts.bus}</span>
          <span className="mono">Trucks: {vehicleTypeCounts.truck}</span>
          <span className="mono">Motorcycles: {vehicleTypeCounts.motorcycle}</span>
        </div>
      )}
    </section>
  );
}
