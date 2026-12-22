import React, { useEffect, useRef } from 'react';
import { GEOMETRY, SIGNAL_STATES, SIM_STATUS } from '../core/constants.js';
import { laneProgressToWorld } from '../core/intersectionModel.js';
import {
  clampSceneryToSafeZone,
  ENVIRONMENTS,
  LANE_SUB_OFFSETS,
} from '../core/scenarioConfig.js';

const SIGNAL_COLORS = {
  RED: { on: '#ef4444', glow: 'rgba(239, 68, 68, 0.55)', off: '#3f1515' },
  YELLOW: { on: '#f59e0b', glow: 'rgba(245, 158, 11, 0.55)', off: '#3d2a0d' },
  GREEN: { on: '#22c55e', glow: 'rgba(34, 197, 94, 0.55)', off: '#123320' },
};

function drawRoundedRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawSceneryObject(ctx, obj, isSelected) {
  ctx.save();
  ctx.translate(obj.x, obj.y);
  const s = obj.size || 48;
  const h = s / 2;

  if (obj.kind === 'tree') {
    ctx.fillStyle = 'rgba(2, 6, 23, 0.35)';
    ctx.beginPath();
    ctx.arc(3, 4, h * 0.9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#15803d';
    ctx.beginPath();
    ctx.arc(0, 0, h * 0.9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#22c55e';
    ctx.beginPath();
    ctx.arc(-h * 0.18, -h * 0.18, h * 0.58, 0, Math.PI * 2);
    ctx.fill();
  } else if (obj.kind === 'building') {
    ctx.fillStyle = 'rgba(2, 6, 23, 0.45)';
    drawRoundedRect(ctx, -h + 4, -h + 4, s, s, 5);
    ctx.fill();
    ctx.fillStyle = '#334155';
    drawRoundedRect(ctx, -h, -h, s, s, 5);
    ctx.fill();
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#475569';
    ctx.fillRect(-h + 7, -h + 7, s - 14, s - 14);
  } else if (obj.kind === 'mountain') {
    ctx.fillStyle = '#475569';
    ctx.beginPath();
    ctx.moveTo(0, -h);
    ctx.lineTo(h, h);
    ctx.lineTo(-h, h);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#cbd5e1';
    ctx.beginPath();
    ctx.moveTo(0, -h);
    ctx.lineTo(h * 0.38, -h * 0.22);
    ctx.lineTo(-h * 0.38, -h * 0.22);
    ctx.closePath();
    ctx.fill();
  }

  if (isSelected) {
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(-h - 4, -h - 4, s + 8, s + 8);
    ctx.setLineDash([]);
  }
  ctx.restore();
}

function drawEnvironment(ctx, size, center, halfRoad, envId, customSceneryEnabled, bgImageEl, sceneryObjects, selectedSceneryId) {
  const env = ENVIRONMENTS[envId] ?? ENVIRONMENTS.city;
  ctx.fillStyle = env.bgColor;
  ctx.fillRect(0, 0, size, size);

  const corners = [
    [0, 0, center - halfRoad - 12, center - halfRoad - 12],
    [center + halfRoad + 12, 0, size - (center + halfRoad + 12), center - halfRoad - 12],
    [0, center + halfRoad + 12, center - halfRoad - 12, size - (center + halfRoad + 12)],
    [center + halfRoad + 12, center + halfRoad + 12, size - (center + halfRoad + 12), size - (center + halfRoad + 12)],
  ];

  // Draw corner land blocks & optional uploaded PNG/JPG ONLY inside corner quadrants
  // (never over roads, intersections, lane markings, signals, or vehicle paths!)
  for (const [x, y, w, h] of corners) {
    ctx.fillStyle = env.blockColor;
    drawRoundedRect(ctx, x + 6, y + 6, w - 12, h - 12, 16);
    ctx.fill();

    if (customSceneryEnabled && bgImageEl) {
      ctx.save();
      drawRoundedRect(ctx, x + 6, y + 6, w - 12, h - 12, 16);
      ctx.clip();
      ctx.drawImage(bgImageEl, 0, 0, size, size);
      ctx.restore();
    } else {
      ctx.strokeStyle = env.blockStroke;
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 18, y + 18, w - 36, h - 36);
    }
  }

  // Subtle decorative theme hints (strictly in corners)
  if (!customSceneryEnabled || !bgImageEl) {
    if (envId === 'mountain') {
      drawSceneryObject(ctx, { kind: 'mountain', x: 110, y: 110, size: 70 }, false);
      drawSceneryObject(ctx, { kind: 'mountain', x: 690, y: 110, size: 66 }, false);
      drawSceneryObject(ctx, { kind: 'mountain', x: 110, y: 690, size: 64 }, false);
    } else if (envId === 'countryside') {
      drawSceneryObject(ctx, { kind: 'tree', x: 95, y: 95, size: 42 }, false);
      drawSceneryObject(ctx, { kind: 'tree', x: 155, y: 135, size: 34 }, false);
      drawSceneryObject(ctx, { kind: 'tree', x: 690, y: 690, size: 44 }, false);
      drawSceneryObject(ctx, { kind: 'tree', x: 700, y: 120, size: 38 }, false);
    } else if (envId === 'desert') {
      ctx.fillStyle = 'rgba(217, 119, 6, 0.18)';
      ctx.beginPath();
      ctx.ellipse(135, 135, 85, 36, -0.35, 0, Math.PI * 2);
      ctx.ellipse(665, 675, 90, 38, 0.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Custom scenery objects (always rendered inside safe corner zones)
  if (customSceneryEnabled && Array.isArray(sceneryObjects)) {
    for (const obj of sceneryObjects) {
      const safe = clampSceneryToSafeZone(obj.x, obj.y, obj.size || 48);
      drawSceneryObject(ctx, { ...obj, x: safe.x, y: safe.y }, obj.id === selectedSceneryId);
    }
  }

  // Sidewalk apron around the roads
  ctx.fillStyle = env.sidewalkColor;
  ctx.fillRect(center - halfRoad - 12, 0, (halfRoad + 12) * 2, size);
  ctx.fillRect(0, center - halfRoad - 12, size, (halfRoad + 12) * 2);

  // Asphalt roadbeds (guaranteed drawn ON TOP of any custom background)
  ctx.fillStyle = env.roadColor;
  ctx.fillRect(center - halfRoad, 0, halfRoad * 2, size);
  ctx.fillRect(0, center - halfRoad, size, halfRoad * 2);

  // Slightly darker intersection box
  ctx.fillStyle = '#1a2230';
  ctx.fillRect(center - halfRoad, center - halfRoad, halfRoad * 2, halfRoad * 2);
}

function drawRoadMarkings(ctx, size, center, halfRoad, laneOffset, stopDist, crosswalkWidth, lights, multiLane) {
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.25)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(center - halfRoad + 3, 0); ctx.lineTo(center - halfRoad + 3, center - stopDist);
  ctx.moveTo(center + halfRoad - 3, 0); ctx.lineTo(center + halfRoad - 3, center - stopDist);
  ctx.moveTo(center - halfRoad + 3, center + stopDist); ctx.lineTo(center - halfRoad + 3, size);
  ctx.moveTo(center + halfRoad - 3, center + stopDist); ctx.lineTo(center + halfRoad - 3, size);
  ctx.moveTo(0, center - halfRoad + 3); ctx.lineTo(center - stopDist, center - halfRoad + 3);
  ctx.moveTo(0, center + halfRoad - 3); ctx.lineTo(center - stopDist, center + halfRoad - 3);
  ctx.moveTo(center + stopDist, center - halfRoad + 3); ctx.lineTo(size, center - halfRoad + 3);
  ctx.moveTo(center + stopDist, center + halfRoad - 3); ctx.lineTo(size, center + halfRoad - 3);
  ctx.stroke();

  // Optional dashed sub-lane dividers for 2-lane approaches (NO roundabout)
  if (multiLane) {
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.34)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([12, 10]);
    ctx.beginPath();
    const div = (LANE_SUB_OFFSETS[0] + LANE_SUB_OFFSETS[1]) / 2; // 32
    ctx.moveTo(center - div, 0); ctx.lineTo(center - div, center - stopDist);
    ctx.moveTo(center + div, center + stopDist); ctx.lineTo(center + div, size);
    ctx.moveTo(center + stopDist, center - div); ctx.lineTo(size, center - div);
    ctx.moveTo(0, center + div); ctx.lineTo(center - stopDist, center + div);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Double amber center divider lines
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.65)';
  ctx.lineWidth = 2;
  const sep = 2.5;
  ctx.beginPath();
  ctx.moveTo(center - sep, 0); ctx.lineTo(center - sep, center - stopDist);
  ctx.moveTo(center + sep, 0); ctx.lineTo(center + sep, center - stopDist);
  ctx.moveTo(center - sep, center + stopDist); ctx.lineTo(center - sep, size);
  ctx.moveTo(center + sep, center + stopDist); ctx.lineTo(center + sep, size);
  ctx.moveTo(0, center - sep); ctx.lineTo(center - stopDist, center - sep);
  ctx.moveTo(0, center + sep); ctx.lineTo(center - stopDist, center + sep);
  ctx.moveTo(center + stopDist, center - sep); ctx.lineTo(size, center - sep);
  ctx.moveTo(center + stopDist, center + sep); ctx.lineTo(size, center + sep);
  ctx.stroke();

  // Zebra crosswalks
  ctx.fillStyle = 'rgba(226, 232, 240, 0.42)';
  const stripeCount = 6;
  const stripeSpacing = (halfRoad * 2 - 16) / stripeCount;
  const stripeThick = 10;
  for (let i = 0; i < stripeCount; i++) {
    const offset = -halfRoad + 11 + i * stripeSpacing;
    ctx.fillRect(center + offset, center - halfRoad - crosswalkWidth - 1, stripeThick, crosswalkWidth);
    ctx.fillRect(center + offset, center + halfRoad + 1, stripeThick, crosswalkWidth);
    ctx.fillRect(center - halfRoad - crosswalkWidth - 1, center + offset, crosswalkWidth, stripeThick);
    ctx.fillRect(center + halfRoad + 1, center + offset, crosswalkWidth, stripeThick);
  }

  const drawArrow = (x, y, angle) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.32)';
    ctx.fillStyle = 'rgba(226, 232, 240, 0.32)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-14, 0); ctx.lineTo(8, 0); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(15, 0); ctx.lineTo(4, -7); ctx.lineTo(4, 7); ctx.closePath(); ctx.fill();
    ctx.restore();
  };

  drawArrow(center - laneOffset, 185, Math.PI / 2);
  drawArrow(center + laneOffset, size - 185, -Math.PI / 2);
  drawArrow(size - 185, center - laneOffset, Math.PI);
  drawArrow(185, center + laneOffset, 0);

  const stopBarColor = (state) =>
    state === SIGNAL_STATES.GREEN ? '#22c55e' : state === SIGNAL_STATES.YELLOW ? '#f59e0b' : '#ef4444';
  const drawStopBar = (x1, y1, x2, y2, state) => {
    ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.strokeStyle = stopBarColor(state); ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  };

  drawStopBar(center - halfRoad + 4, center - stopDist, center - 3, center - stopDist, lights.NORTH);
  drawStopBar(center + 3, center + stopDist, center + halfRoad - 4, center + stopDist, lights.SOUTH);
  drawStopBar(center + stopDist, center - halfRoad + 4, center + stopDist, center - 3, lights.EAST);
  drawStopBar(center - stopDist, center + 3, center - stopDist, center + halfRoad - 4, lights.WEST);
}

function drawIncidents(ctx, incidents, multiLane) {
  for (const inc of incidents || []) {
    const lat = multiLane ? LANE_SUB_OFFSETS[inc.laneIndex] : GEOMETRY.LANE_OFFSET;
    const { x, y, angle } = laneProgressToWorld(inc.direction, inc.s, inc.length, lat, 'straight');
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);

    if (inc.type === 'rockslide') {
      ctx.fillStyle = '#475569';
      ctx.beginPath(); ctx.arc(-8, -3, 9, 0, Math.PI * 2); ctx.arc(4, 3, 10, 0, Math.PI * 2); ctx.arc(10, -4, 7, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 1.2; ctx.stroke();
    } else if (inc.type === 'camels' || inc.type === 'animals') {
      ctx.fillStyle = inc.type === 'camels' ? '#d97706' : '#a16207';
      drawRoundedRect(ctx, -12, -6, 24, 12, 5);
      ctx.fill();
      ctx.fillStyle = '#fef3c7';
      ctx.font = 'bold 9px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(inc.type === 'camels' ? 'C' : 'A', 0, 0);
    } else if (inc.type === 'roadwork') {
      ctx.fillStyle = '#f59e0b';
      drawRoundedRect(ctx, -inc.length / 2, -10, inc.length, 20, 3);
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-12, -10); ctx.lineTo(-4, 10);
      ctx.moveTo(0, -10); ctx.lineTo(8, 10);
      ctx.moveTo(12, -10); ctx.lineTo(18, 10);
      ctx.stroke();
    } else {
      // Accident: red hazard box + flashing beacon
      ctx.fillStyle = '#dc2626';
      drawRoundedRect(ctx, -14, -7, 28, 14, 3);
      ctx.fill();
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 2;
      ctx.strokeRect(-16, -9, 32, 18);
    }
    ctx.restore();
  }
}

function drawPedestrians(ctx, pedestrians, pedSignals, center, halfRoad, crosswalkWidth) {
  // Compact WALK / STOP indicators near crosswalks
  const signPositions = [
    { dir: 'NORTH', x: center + halfRoad + 22, y: center - halfRoad - 10 },
    { dir: 'SOUTH', x: center - halfRoad - 22, y: center + halfRoad + 10 },
    { dir: 'EAST', x: center + halfRoad + 10, y: center + halfRoad + 24 },
    { dir: 'WEST', x: center - halfRoad - 10, y: center - halfRoad - 24 },
  ];
  for (const sp of signPositions) {
    const isWalk = pedSignals[sp.dir] === 'WALK';
    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
    drawRoundedRect(ctx, sp.x - 16, sp.y - 8, 32, 16, 4);
    ctx.fill();
    ctx.font = '700 8px Inter, sans-serif';
    ctx.fillStyle = isWalk ? '#4ade80' : '#f87171';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(isWalk ? 'WALK' : 'STOP', sp.x, sp.y);
    ctx.restore();
  }

  for (const ped of pedestrians || []) {
    const offset = -halfRoad + ped.progress * (halfRoad * 2);
    const pos = ped.fromSide === -1 ? offset : -offset;
    let x = center;
    let y = center;
    if (ped.direction === 'NORTH') {
      x = center + pos;
      y = center - halfRoad - crosswalkWidth / 2 - 1;
    } else if (ped.direction === 'SOUTH') {
      x = center + pos;
      y = center + halfRoad + crosswalkWidth / 2 + 1;
    } else if (ped.direction === 'WEST') {
      x = center - halfRoad - crosswalkWidth / 2 - 1;
      y = center + pos;
    } else {
      x = center + halfRoad + crosswalkWidth / 2 + 1;
      y = center + pos;
    }

    ctx.save();
    ctx.translate(x, y);
    if (ped.type === 'wheelchair') {
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, 0, ped.radius + 1.2, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Clothing body
    ctx.fillStyle = ped.shirtColor;
    ctx.beginPath();
    ctx.arc(0, 0, ped.radius, 0, Math.PI * 2);
    ctx.fill();
    // Head / skin tone
    ctx.fillStyle = ped.skinTone;
    ctx.beginPath();
    ctx.arc(0, 0, ped.radius * 0.56, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawSignalHead(ctx, x, y, horizontal, state, label) {
  ctx.save();
  ctx.translate(x, y);
  const w = horizontal ? 54 : 22;
  const h = horizontal ? 22 : 54;
  ctx.fillStyle = 'rgba(2, 6, 23, 0.55)';
  drawRoundedRect(ctx, -w / 2 + 2, -h / 2 + 2, w, h, 7);
  ctx.fill();
  ctx.fillStyle = '#0b1220';
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1.5;
  drawRoundedRect(ctx, -w / 2, -h / 2, w, h, 7);
  ctx.fill();
  ctx.stroke();

  ['RED', 'YELLOW', 'GREEN'].forEach((lamp, idx) => {
    const offset = (idx - 1) * 15;
    const lx = horizontal ? offset : 0;
    const ly = horizontal ? 0 : offset;
    const isOn = state === lamp;
    const colors = SIGNAL_COLORS[lamp];
    if (isOn) {
      ctx.save();
      ctx.shadowColor = colors.glow;
      ctx.shadowBlur = 14;
      ctx.fillStyle = colors.on;
      ctx.beginPath(); ctx.arc(lx, ly, 5.5, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    } else {
      ctx.fillStyle = colors.off;
      ctx.beginPath(); ctx.arc(lx, ly, 5, 0, Math.PI * 2); ctx.fill();
    }
  });

  ctx.font = '700 10px Inter, system-ui, sans-serif';
  ctx.fillStyle = '#cbd5e1';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 0, horizontal ? -19 : -35);
  ctx.restore();
}

function drawVehicle(ctx, v, simTime) {
  const { x, y, angle } = laneProgressToWorld(
    v.direction,
    v.s,
    v.length,
    v.lateralOffset ?? null,
    v.turn ?? 'straight'
  );
  const halfL = v.length / 2;
  const halfW = v.width / 2;

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);

  ctx.fillStyle = 'rgba(2, 6, 23, 0.45)';
  drawRoundedRect(ctx, -halfL + 1.5, -halfW + 2, v.length, v.width, v.type === 'motorcycle' ? 4 : 4.5);
  ctx.fill();

  if (v.isEmergency) {
    ctx.fillStyle = v.color;
    drawRoundedRect(ctx, -halfL, -halfW, v.length, v.width, 4);
    ctx.fill();
    // Accent stripe / cross
    ctx.fillStyle = v.accent || '#ef4444';
    ctx.fillRect(-halfL + 4, -2, v.length - 12, 4);
    if (v.emergencyType === 'ambulance') {
      ctx.fillRect(-2, -halfW + 2, 4, v.width - 4);
    }
    // Flashing red/blue siren bar
    const flash = Math.floor(simTime * 8) % 2 === 0;
    ctx.fillStyle = flash ? '#ef4444' : '#38bdf8';
    ctx.beginPath(); ctx.arc(halfL - 9, -3, 3.2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = flash ? '#38bdf8' : '#ef4444';
    ctx.beginPath(); ctx.arc(halfL - 9, 3, 3.2, 0, Math.PI * 2); ctx.fill();
  } else if (v.type === 'motorcycle') {
    ctx.fillStyle = '#0f172a'; ctx.fillRect(-halfL, -1.5, v.length, 3);
    ctx.fillStyle = v.color; drawRoundedRect(ctx, -halfL + 2, -halfW + 1, v.length - 4, v.width - 2, 3); ctx.fill();
    ctx.fillStyle = '#f8fafc'; ctx.beginPath(); ctx.arc(-1, 0, 3.2, 0, Math.PI * 2); ctx.fill();
  } else if (v.type === 'bus') {
    ctx.fillStyle = v.color; drawRoundedRect(ctx, -halfL, -halfW, v.length, v.width, 4); ctx.fill();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.18)'; drawRoundedRect(ctx, -halfL + 4, -halfW + 3, v.length - 10, v.width - 6, 2); ctx.fill();
    ctx.fillStyle = '#cbd5e1'; ctx.fillRect(-6, -4, 10, 8);
    ctx.fillStyle = '#0f172a'; ctx.fillRect(halfL - 6, -halfW + 2, 4.5, v.width - 4);
  } else if (v.type === 'truck') {
    ctx.fillStyle = '#cbd5e1'; drawRoundedRect(ctx, -halfL, -halfW, v.length - 13, v.width, 3); ctx.fill();
    ctx.fillStyle = v.color; drawRoundedRect(ctx, halfL - 12, -halfW + 1, 12, v.width - 2, 3); ctx.fill();
    ctx.fillStyle = '#0f172a'; ctx.fillRect(halfL - 5, -halfW + 2.5, 3.5, v.width - 5);
  } else {
    ctx.fillStyle = v.color; drawRoundedRect(ctx, -halfL, -halfW, v.length, v.width, 4.5); ctx.fill();
    ctx.fillStyle = '#0f172a'; drawRoundedRect(ctx, -halfL + 6, -halfW + 2.5, v.length - 11, v.width - 5, 2.5); ctx.fill();
    ctx.fillStyle = v.color; drawRoundedRect(ctx, -halfL + 9, -halfW + 3.2, v.length - 18, v.width - 6.4, 2); ctx.fill();
  }

  ctx.fillStyle = 'rgba(254, 249, 195, 0.92)';
  ctx.fillRect(halfL - 1.5, -halfW + 2, 1.8, 3);
  ctx.fillRect(halfL - 1.5, halfW - 5, 1.8, 3);

  if (v.braking || v.speed < 4) {
    ctx.save();
    ctx.shadowColor = 'rgba(239, 68, 68, 0.85)';
    ctx.shadowBlur = 6;
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(-halfL - 0.5, -halfW + 2, 2.2, 3.5);
    ctx.fillRect(-halfL - 0.5, halfW - 5.5, 2.2, 3.5);
    ctx.restore();
  }
  ctx.restore();
}

function drawWeatherOverlay(ctx, size, weather, simTime) {
  if (!weather || weather.id === 'sunny') return;
  if (weather.overlayColor) {
    ctx.fillStyle = weather.overlayColor;
    ctx.fillRect(0, 0, size, size);
  }
  if (weather.particleType === 'rain' || weather.particleType === 'heavy_rain') {
    const isHeavy = weather.particleType === 'heavy_rain';
    ctx.strokeStyle = isHeavy ? 'rgba(186, 230, 253, 0.52)' : 'rgba(186, 230, 253, 0.38)';
    ctx.lineWidth = isHeavy ? 1.8 : 1.2;
    ctx.beginPath();
    const count = isHeavy ? 120 : 65;
    const speedY = isHeavy ? 580 : 420;
    const lenY = isHeavy ? 22 : 16;
    for (let i = 0; i < count; i++) {
      const px = ((i * 73 + simTime * (isHeavy ? 240 : 190)) % size);
      const py = ((i * 47 + simTime * speedY) % size);
      ctx.moveTo(px, py);
      ctx.lineTo(px - (isHeavy ? 8 : 6), py + lenY);
    }
    ctx.stroke();
  } else if (weather.particleType === 'snow') {
    ctx.fillStyle = 'rgba(248, 250, 252, 0.65)';
    for (let i = 0; i < 55; i++) {
      const px = (i * 89 + Math.sin(simTime + i) * 20 + size) % size;
      const py = (i * 53 + simTime * 75) % size;
      ctx.beginPath(); ctx.arc(px, py, 2.2, 0, Math.PI * 2); ctx.fill();
    }
  } else if (weather.particleType === 'sand') {
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.30)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < 40; i++) {
      const px = (i * 97 + simTime * 340) % size;
      const py = (i * 61 + Math.sin(simTime + i) * 14 + size) % size;
      ctx.moveTo(px, py);
      ctx.lineTo(px + 28, py + 3);
    }
    ctx.stroke();
  }
}

function drawRoadBadges(ctx, size, center, halfRoad, metrics, lights) {
  const badgeData = [
    { dir: 'NORTH', x: center - halfRoad - 68, y: 120 },
    { dir: 'SOUTH', x: center + halfRoad + 68, y: size - 120 },
    { dir: 'EAST', x: size - 110, y: center - halfRoad - 52 },
    { dir: 'WEST', x: 110, y: center + halfRoad + 52 },
  ];
  for (const b of badgeData) {
    const stat = metrics.directions[b.dir];
    const accent = SIGNAL_COLORS[lights[b.dir]]?.on ?? '#94a3b8';
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.strokeStyle = 'rgba(51, 65, 85, 0.9)';
    ctx.lineWidth = 1.2;
    drawRoundedRect(ctx, -56, -24, 112, 48, 9);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = accent;
    ctx.beginPath(); ctx.arc(-40, -8, 4.5, 0, Math.PI * 2); ctx.fill();
    ctx.font = '700 11px Inter, system-ui, sans-serif';
    ctx.fillStyle = '#e2e8f0'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(b.dir, -30, -8);
    ctx.font = '600 11px ui-monospace, SFMono-Regular, monospace';
    ctx.fillStyle = stat.queueLength >= 6 ? '#f87171' : '#94a3b8'; ctx.textAlign = 'center';
    ctx.fillText(`Q:${stat.queueLength}  W:${stat.avgWaitingTime.toFixed(0)}s`, 0, 11);
    ctx.restore();
  }
}

function drawCenterIndicator(ctx, center, signal, timing, emergencyPriority) {
  const remaining =
    signal.stage === 'GREEN'
      ? Math.max(0, signal.targetGreenDuration - signal.elapsedInStage)
      : signal.stage === 'YELLOW'
      ? Math.max(0, (timing?.yellowDuration ?? 3) - signal.elapsedInStage)
      : Math.max(0, (timing?.allRedDuration ?? 1) - signal.elapsedInStage);

  ctx.save();
  ctx.translate(center, center);
  ctx.fillStyle = emergencyPriority ? 'rgba(127, 29, 29, 0.88)' : 'rgba(15, 23, 42, 0.72)';
  ctx.strokeStyle = emergencyPriority
    ? '#f87171'
    : signal.stage === 'GREEN'
    ? 'rgba(34, 197, 94, 0.5)'
    : signal.stage === 'YELLOW'
    ? 'rgba(245, 158, 11, 0.5)'
    : 'rgba(239, 68, 68, 0.5)';
  ctx.lineWidth = emergencyPriority ? 2.5 : 1.5;
  ctx.beginPath(); ctx.arc(0, 0, 26, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

  ctx.font = '700 10px Inter, system-ui, sans-serif';
  ctx.fillStyle = emergencyPriority ? '#fecaca' : '#94a3b8';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(emergencyPriority ? 'EMRG' : signal.stage === 'ALL_RED' ? 'CLR' : signal.activePhase, 0, -7);

  ctx.font = '700 13px ui-monospace, SFMono-Regular, monospace';
  ctx.fillStyle = emergencyPriority
    ? '#fef08a'
    : signal.stage === 'GREEN' ? '#4ade80' : signal.stage === 'YELLOW' ? '#fbbf24' : '#f87171';
  ctx.fillText(emergencyPriority ? 'PRIO' : signal.stage === 'ALL_RED' ? 'ALL R' : `${remaining.toFixed(0)}s`, 0, 9);
  ctx.restore();
}

export default function IntersectionCanvas({
  engineRef,
  status,
  fallbackSnapshot,
  customBackgroundImage = null,
  sceneryObjects = [],
  selectedSceneryId = null,
  onSelectScenery,
  onMoveScenery,
}) {
  const canvasRef = useRef(null);
  const bgImgRef = useRef(null);
  const dragIdRef = useRef(null);

  useEffect(() => {
    if (!customBackgroundImage) {
      bgImgRef.current = null;
      return;
    }
    const img = new Image();
    img.onload = () => { bgImgRef.current = img; };
    img.src = customBackgroundImage;
  }, [customBackgroundImage]);

  const toWorldCoords = (e) => {
    const rect = canvasRef.current.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * GEOMETRY.WORLD_SIZE,
      y: ((e.clientY - rect.top) / rect.height) * GEOMETRY.WORLD_SIZE,
    };
  };

  const handlePointerDown = (e) => {
    if (!sceneryObjects.length || !onSelectScenery) return;
    const { x, y } = toWorldCoords(e);
    const hit = [...sceneryObjects].reverse().find((obj) => {
      const r = (obj.size || 48) / 2 + 4;
      return Math.abs(obj.x - x) <= r && Math.abs(obj.y - y) <= r;
    });
    if (hit) {
      dragIdRef.current = hit.id;
      onSelectScenery(hit.id);
    } else {
      onSelectScenery(null);
    }
  };

  const handlePointerMove = (e) => {
    if (!dragIdRef.current || !onMoveScenery) return;
    const { x, y } = toWorldCoords(e);
    onMoveScenery(dragIdRef.current, x, y);
  };

  const handlePointerUp = () => {
    dragIdRef.current = null;
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    let rafId = null;
    const { WORLD_SIZE, CENTER, HALF_ROAD, LANE_OFFSET, STOP_LINE_DIST, CROSSWALK_WIDTH } = GEOMETRY;

    const renderFrame = () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = null;
      const snap = engineRef.current ? engineRef.current.getSnapshot() : fallbackSnapshot;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const targetSize = Math.max(320, Math.round(Math.min(rect.width, rect.height || rect.width)));

      if (canvas.width !== Math.round(targetSize * dpr) || canvas.height !== Math.round(targetSize * dpr)) {
        canvas.width = Math.round(targetSize * dpr);
        canvas.height = Math.round(targetSize * dpr);
      }

      const scale = (targetSize * dpr) / WORLD_SIZE;
      const toggles = snap.scenarioConfig?.toggles || {};
      ctx.save();
      ctx.setTransform(scale, 0, 0, scale, 0, 0);

      drawEnvironment(
        ctx, WORLD_SIZE, CENTER, HALF_ROAD,
        snap.scenarioConfig?.environment || 'city',
        Boolean(toggles.customScenery),
        bgImgRef.current,
        sceneryObjects,
        selectedSceneryId
      );
      drawRoadMarkings(ctx, WORLD_SIZE, CENTER, HALF_ROAD, LANE_OFFSET, STOP_LINE_DIST, CROSSWALK_WIDTH, snap.signal.lights, Boolean(toggles.laneChanging));
      drawIncidents(ctx, snap.incidents, Boolean(toggles.laneChanging));

      for (const dir of ['NORTH', 'SOUTH', 'EAST', 'WEST']) {
        const lane = snap.lanes[dir];
        for (let i = 0; i < lane.length; i++) {
          drawVehicle(ctx, lane[i], snap.simTime);
        }
      }

      if (toggles.pedestrians) {
        drawPedestrians(ctx, snap.pedestrians, snap.pedestrianSignals || {}, CENTER, HALF_ROAD, CROSSWALK_WIDTH);
      }

      drawSignalHead(ctx, CENTER - HALF_ROAD - 30, CENTER - STOP_LINE_DIST - 10, false, snap.signal.lights.NORTH, 'N');
      drawSignalHead(ctx, CENTER + HALF_ROAD + 30, CENTER + STOP_LINE_DIST + 10, false, snap.signal.lights.SOUTH, 'S');
      drawSignalHead(ctx, CENTER + STOP_LINE_DIST + 10, CENTER - HALF_ROAD - 30, true, snap.signal.lights.EAST, 'E');
      drawSignalHead(ctx, CENTER - STOP_LINE_DIST - 10, CENTER + HALF_ROAD + 30, true, snap.signal.lights.WEST, 'W');

      drawCenterIndicator(ctx, CENTER, snap.signal, snap.timing, snap.emergencyPriority);
      drawRoadBadges(ctx, WORLD_SIZE, CENTER, HALF_ROAD, snap.metrics, snap.signal.lights);

      if (toggles.weatherEffects) {
        drawWeatherOverlay(ctx, WORLD_SIZE, snap.weather, snap.simTime);
      }

      ctx.restore();

      if (status === SIM_STATUS.RUNNING) {
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    renderFrame();
    const handleResize = () => renderFrame();
    window.addEventListener('resize', handleResize);
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
    };
  }, [engineRef, status, status === SIM_STATUS.RUNNING ? null : fallbackSnapshot, sceneryObjects, selectedSceneryId, customBackgroundImage]);

  return (
    <div className="intersection-wrapper">
      <canvas
        ref={canvasRef}
        className="intersection-canvas"
        aria-label="Four-way traffic intersection simulation"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
      />
    </div>
  );
}
