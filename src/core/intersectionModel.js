import { GEOMETRY, LANE_POSITIONS, PHASE_DIRECTIONS, SIGNAL_STATES } from './constants.js';

/**
 * Conflict matrix defining incompatible approach pairs.
 * Right-hand traffic: N/S conflict with E/W.
 */
export const CONFLICT_MAP = {
  NORTH: ['EAST', 'WEST'],
  SOUTH: ['EAST', 'WEST'],
  EAST: ['NORTH', 'SOUTH'],
  WEST: ['NORTH', 'SOUTH'],
};

function straightWorldPos(direction, centerS, laneOffset) {
  const { CENTER, SPAWN_DIST } = GEOMETRY;
  switch (direction) {
    case 'NORTH':
      return { x: CENTER - laneOffset, y: CENTER - SPAWN_DIST + centerS, angle: Math.PI / 2 };
    case 'SOUTH':
      return { x: CENTER + laneOffset, y: CENTER + SPAWN_DIST - centerS, angle: -Math.PI / 2 };
    case 'EAST':
      return { x: CENTER + SPAWN_DIST - centerS, y: CENTER - laneOffset, angle: Math.PI };
    case 'WEST':
      return { x: CENTER - SPAWN_DIST + centerS, y: CENTER + laneOffset, angle: 0 };
    default:
      throw new Error(`Unknown direction: ${direction}`);
  }
}

/**
 * Returns the exit direction for a given approach and turn maneuver.
 */
export function getTurnExitDirection(direction, turn) {
  if (!turn || turn === 'straight') return direction;
  const rightMap = { NORTH: 'WEST', SOUTH: 'EAST', EAST: 'NORTH', WEST: 'SOUTH' };
  const leftMap = { NORTH: 'EAST', SOUTH: 'WEST', EAST: 'SOUTH', WEST: 'NORTH' };
  return turn === 'right' ? rightMap[direction] : leftMap[direction];
}

function quadBezier(p0, p1, p2, t) {
  const u = 1 - t;
  const x = u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x;
  const y = u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y;
  const dx = 2 * u * (p1.x - p0.x) + 2 * t * (p2.x - p1.x);
  const dy = 2 * u * (p1.y - p0.y) + 2 * t * (p2.y - p1.y);
  return { x, y, angle: Math.atan2(dy, dx) };
}

/**
 * Converts 1D lane progress `frontS` into 2D world coordinates (x, y, angle).
 * Supports:
 *  - Classic single-lane straight movement (default, backwards compatible)
 *  - Custom lateral `laneOffsetOverride` for multi-lane & smooth lane changing
 *  - Smooth Bézier `left` / `right` turns inside the normal intersection box
 *    (no roundabout or ring road).
 */
export function laneProgressToWorld(
  direction,
  frontS,
  vehicleLength,
  laneOffsetOverride = null,
  turn = 'straight'
) {
  const centerS = frontS - vehicleLength / 2;
  const laneOffset = laneOffsetOverride !== null ? laneOffsetOverride : GEOMETRY.LANE_OFFSET;

  if (!turn || turn === 'straight' || centerS <= LANE_POSITIONS.BOX_ENTER_S) {
    return straightWorldPos(direction, centerS, laneOffset);
  }

  const enterS = LANE_POSITIONS.BOX_ENTER_S;
  const exitS = LANE_POSITIONS.BOX_EXIT_S;
  const arcLen = exitS - enterS; // 128 units across intersection box
  const exitDir = getTurnExitDirection(direction, turn);

  const p0 = straightWorldPos(direction, enterS, laneOffset);
  const p2 = straightWorldPos(exitDir, exitS, laneOffset);

  // Control point at intersection of entry and exit lane lines
  let p1;
  if (direction === 'NORTH' || direction === 'SOUTH') {
    p1 = { x: p0.x, y: p2.y };
  } else {
    p1 = { x: p2.x, y: p0.y };
  }

  if (centerS < exitS) {
    const t = Math.max(0, Math.min(1, (centerS - enterS) / arcLen));
    return quadBezier(p0, p1, p2, t);
  }

  // Continue straight along exit road after completing the turn
  return straightWorldPos(exitDir, centerS, laneOffset);
}

/**
 * Builds the 4-direction signal light dictionary from active phase & stage.
 */
export function buildLightsForPhase(activePhase, stage) {
  const lights = {
    NORTH: SIGNAL_STATES.RED,
    SOUTH: SIGNAL_STATES.RED,
    EAST: SIGNAL_STATES.RED,
    WEST: SIGNAL_STATES.RED,
  };

  if (stage === 'ALL_RED' || !activePhase) {
    return lights;
  }

  const phaseState = stage === 'YELLOW' ? SIGNAL_STATES.YELLOW : SIGNAL_STATES.GREEN;
  for (const dir of PHASE_DIRECTIONS[activePhase]) {
    lights[dir] = phaseState;
  }
  return lights;
}

/**
 * Returns true if the given light dictionary has NO conflicting non-RED signals.
 */
export function isSignalStateSafe(lights) {
  for (const [dir, state] of Object.entries(lights)) {
    if (state === SIGNAL_STATES.RED) continue;
    const conflicts = CONFLICT_MAP[dir] || [];
    for (const conflictDir of conflicts) {
      if (lights[conflictDir] !== SIGNAL_STATES.RED) {
        return false;
      }
    }
  }
  return true;
}

/**
 * Computes the exact 2D oriented world pose of a vehicle (matching IntersectionCanvas rendering).
 */
export function getVehicleWorldPose(v, sOverride = null, lateralOverride = null) {
  const s = sOverride !== null ? sOverride : v.s;
  const lat = lateralOverride !== null ? lateralOverride : (v.lateralOffset ?? null);
  const { x, y, angle } = laneProgressToWorld(
    v.direction,
    s,
    v.length,
    lat,
    v.turn ?? 'straight'
  );
  return {
    x,
    y,
    angle,
    length: v.length,
    width: v.width,
    halfL: v.length / 2,
    halfW: v.width / 2,
  };
}

function getObbAxes(pose) {
  const c = Math.cos(pose.angle);
  const s = Math.sin(pose.angle);
  return [
    { x: c, y: s },
    { x: -s, y: c },
  ];
}

function getObbRadiusAlongAxis(pose, axis, pad) {
  const [u, v] = getObbAxes(pose);
  return (
    Math.abs(u.x * axis.x + u.y * axis.y) * (pose.halfL + pad) +
    Math.abs(v.x * axis.x + v.y * axis.y) * (pose.halfW + pad)
  );
}

/**
 * Exact 2D Separating Axis Theorem (SAT) overlap test between two oriented
 * vehicle bounding boxes with an optional safety clearance padding on each side.
 */
export function vehiclesOverlap2D(poseA, poseB, totalClearance = 4) {
  const dx = poseB.x - poseA.x;
  const dy = poseB.y - poseA.y;

  // Fast bounding-circle rejection before SAT projections
  const maxR = poseA.halfL + poseA.halfW + poseB.halfL + poseB.halfW + totalClearance;
  if (dx * dx + dy * dy > maxR * maxR) return false;

  const pad = totalClearance * 0.5;
  const axes = [...getObbAxes(poseA), ...getObbAxes(poseB)];

  for (const axis of axes) {
    const dist = Math.abs(dx * axis.x + dy * axis.y);
    const rA = getObbRadiusAlongAxis(poseA, axis, pad);
    const rB = getObbRadiusAlongAxis(poseB, axis, pad);
    if (dist >= rA + rB) {
      return false; // Separating axis found — no overlap
    }
  }
  return true;
}

/**
 * Checks whether a point/box `targetPose` lies roughly ahead of `selfPose`
 * along `selfPose`'s forward heading vector.
 */
export function getForwardProjection(selfPose, targetPose) {
  const dx = targetPose.x - selfPose.x;
  const dy = targetPose.y - selfPose.y;
  const fx = Math.cos(selfPose.angle);
  const fy = Math.sin(selfPose.angle);
  return dx * fx + dy * fy;
}

/**
 * Returns a deterministic maneuver priority rank (higher wins ties).
 * Prevents deadlocks when two permitted vehicles meet in a turning conflict zone.
 */
export function getVehiclePriorityRank(v, isInsideBox) {
  let rank = 0;
  if (isInsideBox) rank += 1000;
  if (v.isEmergency) rank += 500;
  if (!v.turn || v.turn === 'straight') rank += 20;
  else if (v.turn === 'right') rank += 10;
  // Left turns yield to straight and right-turning traffic by standard road rules
  return rank;
}
