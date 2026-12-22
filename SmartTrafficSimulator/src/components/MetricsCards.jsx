import React from 'react';

export default function MetricsCards({ metrics }) {
  const cards = [
    {
      label: 'Avg Waiting Time',
      value: `${metrics.averageWaitingTime.toFixed(1)}s`,
      sub: `Completed: ${metrics.avgCompletedWaitTime.toFixed(1)}s`,
      tone: metrics.averageWaitingTime > 20 ? 'tone-amber' : 'tone-blue',
    },
    {
      label: 'Vehicles Passed',
      value: metrics.totalVehiclesPassed,
      sub: `${metrics.throughputPerMinute.toFixed(1)} / min throughput`,
      tone: 'tone-green',
    },
    {
      label: 'Active Queue',
      value: metrics.totalQueueLength,
      sub: `Waiting right now: ${metrics.totalWaitingVehicles}`,
      tone: metrics.totalQueueLength >= 10 ? 'tone-red' : 'tone-default',
    },
    {
      label: 'Max Queue Length',
      value: metrics.maxQueueLength,
      sub: `Peak total: ${metrics.maxTotalQueueLength}`,
      tone: 'tone-default',
    },
    {
      label: 'Avg Queue Length',
      value: metrics.averageQueueLength.toFixed(1),
      sub: 'Time-averaged total',
      tone: 'tone-default',
    },
    {
      label: 'Traffic Density',
      value: `${Math.round(metrics.averageDensity * 100)}%`,
      sub: `Active on road: ${metrics.totalActiveVehicles}`,
      tone: metrics.averageDensity > 0.65 ? 'tone-amber' : 'tone-default',
    },
  ];

  return (
    <section className="metrics-grid" aria-label="Live simulation KPIs">
      {cards.map((card) => (
        <div className={`kpi-card ${card.tone}`} key={card.label}>
          <span className="kpi-label">{card.label}</span>
          <span className="kpi-value mono">{card.value}</span>
          <span className="kpi-sub">{card.sub}</span>
        </div>
      ))}
    </section>
  );
}
