import {
  CONTROLLER_MODES,
  DEFAULT_SCENARIO_ID,
  DEFAULT_TIMING,
  DIRECTIONS,
  FIXED_TIME_STEP,
  GEOMETRY,
  LANE_POSITIONS,
  MAX_VEHICLES_PER_LANE,
  SCENARIOS,
  SIGNAL_STATES,
  WAIT_SPEED_THRESHOLD,
} from './constants.js';
import { stepDynamicController } from './controllers/dynamicController.js';
import { stepFixedController } from './controllers/fixedController.js';
import { stepMlAssistedController } from './controllers/mlController.js';
import {
  advanceTransitionStage,
  beginYellowTransition,
  createInitialSignalState,
  enforceSignalSafety,
  sanitizeTiming,
} from './controllers/signalController.js';
import {
  createDefaultScenarioConfig,
  EMERGENCY_TYPES,
  ENVIRONMENTS,
  INCIDENT_TYPES,
  LANE_SUB_OFFSETS,
  PEDESTRIAN_SHIRTS,
  PEDESTRIAN_SKIN_TONES,
  PEDESTRIAN_TYPES,
  WEATHER_CONDITIONS,
} from './scenarioConfig.js';
import {
  computeMetricsSnapshot,
  createMetricsAccumulator,
  recordArrival,
  recordVehiclePassed,
} from './metrics.js';
import {
  getForwardProjection,
  getVehiclePriorityRank,
  getVehicleWorldPose,
  vehiclesOverlap2D,
} from './intersectionModel.js';
import { createSeededRng } from './rng.js';
import { pickVehicleType } from './vehicleTypes.js';

/**
 * Computes effective arrival rates for a scenario at time `simTime`.
 * Handles wave-based shifting rush hours cleanly.
 */
export function getEffectiveArrivalRates(baseRates, scenarioId, simTime) {
  const scenario = SCENARIOS[scenarioId];
  if (!scenario || !scenario.wave) {
    return baseRates;
  }
  const period = scenario.wavePeriod || 45;
  const cycleIndex = Math.floor(simTime / period);
  const swapAxes = cycleIndex % 2 === 1;
  if (!swapAxes) {
    return baseRates;
  }
  return {
    NORTH: baseRates.EAST,
    SOUTH: baseRates.WEST,
    EAST: baseRates.NORTH,
    WEST: baseRates.SOUTH,
  };
}

/**
 * Headless Traffic Simulation Engine.
 * Completely decoupled from React/DOM/requestAnimationFrame so it can run:
 *   - Inside a browser canvas dashboard at variable frame rates
 *   - Inside Node.js unit tests
 *   - Inside fair Fixed vs Dynamic benchmark comparisons
 */
export class TrafficEngine {
  constructor(options = {}) {
    this.mode = options.mode ?? CONTROLLER_MODES.DYNAMIC;
    this.scenarioId = options.scenarioId ?? DEFAULT_SCENARIO_ID;
    this.seed = options.seed ?? 20261222;
    this.timing = sanitizeTiming(options.timing ?? DEFAULT_TIMING);
    const defaultRates = (SCENARIOS[this.scenarioId] ?? SCENARIOS[DEFAULT_SCENARIO_ID]).rates;
    this.arrivalRates = { ...(options.arrivalRates ?? defaultRates) };
    // Optional pre-generated arrival queue for 100% deterministic comparison runs
    this.arrivalSchedule = options.arrivalSchedule ?? null;
    this.mlForecast = options.mlForecast ?? null;
    const baseCfg = createDefaultScenarioConfig();
    if (options.scenarioConfig) {
      this.scenarioConfig = {
        ...baseCfg,
        ...options.scenarioConfig,
        toggles: { ...baseCfg.toggles, ...(options.scenarioConfig.toggles || {}) },
      };
    } else {
      this.scenarioConfig = baseCfg;
    }
    this.reset();
  }

  reset() {
    this.simTime = 0;
    this.nextVehicleId = 1;
    this.nextPedId = 1;
    this.nextIncidentId = 1;
    this.rng = createSeededRng(this.seed);
    this.lanes = {
      NORTH: [],
      SOUTH: [],
      EAST: [],
      WEST: [],
    };
    this.spawnAccumulator = {
      NORTH: 0,
      SOUTH: 0,
      EAST: 0,
      WEST: 0,
    };
    this.scheduleCursor = 0;
    // Arrived vehicles waiting upstream for room. Never dropped.
    this.backlog = { NORTH: [], SOUTH: [], EAST: [], WEST: [] };
    this.pedestrians = [];
    this.incidents = [];
    this.notifications = [];
    this.nextNotifId = 1;
    this.emergencyPriority = null; // { activePhase, vehicleId, type }
    this.signal = createInitialSignalState(this.mode, this.timing);
    this.accumulator = createMetricsAccumulator();
    this.metrics = computeMetricsSnapshot(this.lanes, this.accumulator, 0, false, this.backlog);
    this.history = [];
    this.nextHistoryTime = 5;
    this._laneChangeReservations = [];
  }

  _pushNotification(message, level = 'info') {
    this.notifications.unshift({
      id: this.nextNotifId++,
      message,
      level,
      simTime: Number(this.simTime.toFixed(1)),
    });
    if (this.notifications.length > 6) {
      this.notifications.pop();
    }
  }

  dismissNotification(id) {
    this.notifications = this.notifications.filter((n) => n.id !== id);
  }

  setScenarioConfig(partial) {
    if (!partial) return;
    this.scenarioConfig = {
      ...this.scenarioConfig,
      ...partial,
      toggles: {
        ...this.scenarioConfig.toggles,
        ...(partial.toggles || {}),
      },
    };
    // Clear inactive optional entities cleanly when toggled OFF
    if (!this.scenarioConfig.toggles.pedestrians) {
      this.pedestrians = [];
    }
    if (
      !this.scenarioConfig.toggles.randomIncidents &&
      !this.scenarioConfig.toggles.animalCrossings &&
      !this.scenarioConfig.toggles.accidents
    ) {
      this.incidents = [];
    }
  }

  getActiveWeather() {
    if (!this.scenarioConfig.toggles.weatherEffects) {
      return WEATHER_CONDITIONS.sunny;
    }
    return WEATHER_CONDITIONS[this.scenarioConfig.weather] ?? WEATHER_CONDITIONS.sunny;
  }

  getPedestrianSignals() {
    const lights = this.signal.lights;
    // Crosswalk across N/S road (top/bottom zebra) is WALK when N/S lights are RED
    // Crosswalk across E/W road (left/right zebra) is WALK when E/W lights are RED
    const nsAllRed = lights.NORTH === SIGNAL_STATES.RED && lights.SOUTH === SIGNAL_STATES.RED;
    const ewAllRed = lights.EAST === SIGNAL_STATES.RED && lights.WEST === SIGNAL_STATES.RED;
    const noEmergency = !this.emergencyPriority;
    return {
      NORTH: nsAllRed && noEmergency ? 'WALK' : 'STOP',
      SOUTH: nsAllRed && noEmergency ? 'WALK' : 'STOP',
      EAST: ewAllRed && noEmergency ? 'WALK' : 'STOP',
      WEST: ewAllRed && noEmergency ? 'WALK' : 'STOP',
    };
  }

  triggerEvent(forcedType = null, forcedDirection = null) {
    const env = ENVIRONMENTS[this.scenarioConfig.environment] ?? ENVIRONMENTS.city;
    let typeId = forcedType;
    if (!typeId) {
      const candidates = env.events.filter((id) => {
        const meta = INCIDENT_TYPES[id];
        if (!meta) return false;
        if (meta.category === 'animal') return this.scenarioConfig.toggles.animalCrossings || this.scenarioConfig.toggles.randomIncidents;
        if (meta.category === 'accident') return this.scenarioConfig.toggles.accidents || this.scenarioConfig.toggles.randomIncidents;
        return this.scenarioConfig.toggles.randomIncidents;
      });
      typeId = candidates.length > 0
        ? candidates[Math.floor(this.rng() * candidates.length)]
        : env.events[0];
    }

    const meta = INCIDENT_TYPES[typeId];
    if (!meta) return null;

    const direction = forcedDirection || DIRECTIONS[Math.floor(this.rng() * DIRECTIONS.length)];
    const laneIndex = this.scenarioConfig.toggles.laneChanging
      ? Math.floor(this.rng() * 2)
      : 0;
    const s = 170 + Math.floor(this.rng() * 70);
    const duration = Number(this.scenarioConfig.eventDuration || meta.defaultDuration);

    const incident = {
      id: this.nextIncidentId++,
      type: meta.id,
      label: meta.label,
      category: meta.category,
      direction,
      laneIndex,
      s,
      length: meta.length,
      color: meta.color,
      startTime: this.simTime,
      expiresAt: this.simTime + duration,
    };

    // Cap simultaneous incidents to keep roads playable
    if (this.incidents.length >= 3) {
      this.incidents.shift();
    }
    this.incidents.push(incident);
    const laneText = this.scenarioConfig.toggles.laneChanging ? ` (Lane ${laneIndex + 1})` : '';
    this._pushNotification(
      `${meta.label} on ${direction}${laneText} — active for ${duration}s`,
      meta.category === 'accident' ? 'alert' : 'warn'
    );
    return incident;
  }

  clearIncidents() {
    this.incidents = [];
    this._pushNotification('All active road incidents cleared.', 'info');
  }

  spawnEmergencyVehicle(typeId = 'ambulance', forcedDirection = null) {
    const spec = EMERGENCY_TYPES[typeId] ?? EMERGENCY_TYPES.ambulance;
    const direction = forcedDirection || DIRECTIONS[Math.floor(this.rng() * DIRECTIONS.length)];
    const lane = this.lanes[direction];
    const spawnS = spec.length * 0.5 + 4;
    const laneIndex = this.scenarioConfig.toggles.laneChanging ? 0 : 0;
    const lateralOffset = this.scenarioConfig.toggles.laneChanging
      ? LANE_SUB_OFFSETS[laneIndex]
      : GEOMETRY.LANE_OFFSET;

    const vehicle = {
      id: this.nextVehicleId++,
      direction,
      type: spec.type,
      label: spec.label,
      color: spec.colors[0],
      accent: spec.accent,
      isEmergency: true,
      emergencyType: spec.type,
      laneIndex,
      targetLaneIndex: laneIndex,
      lateralOffset,
      targetLateralOffset: lateralOffset,
      turn: 'straight',
      s: spawnS,
      length: spec.length,
      width: spec.width,
      maxSpeed: spec.maxSpeed,
      speed: spec.maxSpeed * 0.72,
      accel: spec.accel,
      decel: spec.decel,
      pcu: spec.pcu,
      braking: false,
      isWaiting: false,
      spawnTime: this.simTime,
      waitTime: 0,
      crossed: false,
      crossTime: null,
    };

    lane.push(vehicle);
    recordArrival(this.accumulator, direction, this.simTime, 'car');
    this._pushNotification(
      `EMERGENCY: ${spec.label} approaching from ${direction} — prioritizing route.`,
      'alert'
    );
    return vehicle;
  }

  spawnPedestrian(forcedDirection = null) {
    if (this.pedestrians.length >= 16) return null;
    const direction = forcedDirection || DIRECTIONS[Math.floor(this.rng() * DIRECTIONS.length)];
    const arch = PEDESTRIAN_TYPES[Math.floor(this.rng() * PEDESTRIAN_TYPES.length)];
    const skinTone = PEDESTRIAN_SKIN_TONES[Math.floor(this.rng() * PEDESTRIAN_SKIN_TONES.length)];
    const shirtColor = PEDESTRIAN_SHIRTS[Math.floor(this.rng() * PEDESTRIAN_SHIRTS.length)];
    const fromSide = this.rng() < 0.5 ? -1 : 1; // -1 or +1 edge of crosswalk

    const ped = {
      id: this.nextPedId++,
      direction, // Which road's zebra crosswalk this pedestrian crosses
      type: arch.id,
      label: arch.label,
      speed: arch.speed,
      radius: arch.radius,
      skinTone,
      shirtColor,
      fromSide,
      progress: 0, // 0 = starting curb, 1 = destination curb
      state: 'WAITING', // 'WAITING' | 'CROSSING' | 'DONE'
      waitTime: 0,
    };
    this.pedestrians.push(ped);
    return ped;
  }

  setMlForecast(forecast) {
    this.mlForecast = forecast || null;
  }

  setMode(mode) {
    if (
      mode !== CONTROLLER_MODES.FIXED &&
      mode !== CONTROLLER_MODES.DYNAMIC &&
      mode !== CONTROLLER_MODES.ML_ASSISTED
    ) {
      return;
    }
    if (this.mode === mode) return;
    this.mode = mode;
    // Safely preserve current light phase without violating safety invariants
    if (mode === CONTROLLER_MODES.FIXED) {
      this.signal = {
        ...this.signal,
        targetGreenDuration: this.timing.fixedGreenDuration,
        decisionReason: 'Switched to Fixed-Time controller',
      };
    } else if (mode === CONTROLLER_MODES.ML_ASSISTED) {
      const clampedTarget = Math.max(
        this.timing.dynamicMinGreen,
        Math.min(this.timing.dynamicMaxGreen, this.signal.targetGreenDuration)
      );
      this.signal = {
        ...this.signal,
        targetGreenDuration: clampedTarget,
        decisionReason: 'Switched to ML-Assisted Adaptive controller',
      };
    } else {
      const clampedTarget = Math.max(
        this.timing.dynamicMinGreen,
        Math.min(this.timing.dynamicMaxGreen, this.signal.targetGreenDuration)
      );
      this.signal = {
        ...this.signal,
        targetGreenDuration: clampedTarget,
        decisionReason: 'Switched to Dynamic Adaptive controller',
      };
    }
  }

  setTiming(partialTiming) {
    this.timing = sanitizeTiming({ ...this.timing, ...partialTiming });
  }

  setArrivalRates(rates) {
    const next = { ...this.arrivalRates };
    for (const dir of DIRECTIONS) {
      if (rates[dir] !== undefined) {
        next[dir] = Math.max(0, Math.min(0.85, Number(rates[dir])));
      }
    }
    this.arrivalRates = next;
  }

  setScenario(scenarioId) {
    const scenario = SCENARIOS[scenarioId];
    if (!scenario) return;
    this.scenarioId = scenarioId;
    this.arrivalRates = { ...scenario.rates };
  }

  /**
   * Places a vehicle on the visible lane if there is room (prevents overlap).
   * Returns false if the spawn point is blocked. `queued` carries a backlog entry.
   */
  spawnVehicle(direction, forcedType = null, forcedColor = null, queued = null) {
    const lane = this.lanes[direction];
    if (lane.length >= MAX_VEHICLES_PER_LANE) return false;

    const { spec, color } = forcedType
      ? { spec: forcedType, color: forcedColor ?? forcedType.colors[0] }
      : pickVehicleType(this.rng);
    const spawnS = spec.length * 0.5 + 4; // Front bumper enters viewport cleanly

    // Prevent spawn overlap with trailing vehicle in lane (sub-lane aware when enabled)
    const multiLane = this.scenarioConfig.toggles.laneChanging;
    const laneIndex = multiLane ? Math.floor(this.rng() * 2) : 0;
    const lateralOffset = multiLane ? LANE_SUB_OFFSETS[laneIndex] : GEOMETRY.LANE_OFFSET;
    const turnRoll = multiLane ? this.rng() : 0.5;
    const turn = multiLane
      ? turnRoll < 0.2
        ? 'right'
        : turnRoll < 0.4
          ? 'left'
          : 'straight'
      : 'straight';

    if (lane.length > 0) {
      const blockingAtSpawn = multiLane
        ? lane.filter((item) => {
            const itemLat = item.lateralOffset ?? LANE_SUB_OFFSETS[item.laneIndex ?? 0];
            return (
              (item.laneIndex ?? 0) === laneIndex ||
              Math.abs(itemLat - lateralOffset) < (spec.width + item.width) * 0.5 + 4
            );
          })
        : lane;
      if (blockingAtSpawn.length > 0) {
        const rearMost = blockingAtSpawn.reduce((best, item) => (item.s < best.s ? item : best));
        if (rearMost.s - rearMost.length < spawnS + GEOMETRY.MIN_VEHICLE_GAP + 6) return false;
      }
    }

    const vehicle = {
      id: this.nextVehicleId++,
      direction,
      type: spec.type,
      label: spec.label,
      color,
      isEmergency: false,
      laneIndex,
      targetLaneIndex: laneIndex,
      lateralOffset,
      targetLateralOffset: lateralOffset,
      turn,
      s: spawnS,
      length: spec.length,
      width: spec.width,
      maxSpeed: spec.maxSpeed,
      speed: spec.maxSpeed * 0.65,
      accel: spec.accel,
      decel: spec.decel,
      pcu: spec.pcu,
      braking: false,
      isWaiting: false,
      spawnTime: queued?.arrivalTime ?? this.simTime,
      waitTime: queued?.waitTime ?? 0,
      crossed: false,
      crossTime: null,
    };

    lane.push(vehicle);
    if (!queued) recordArrival(this.accumulator, direction, this.simTime, vehicle.type);
    return true;
  }

  _enqueueArrival(direction, spec, color) {
    this.backlog[direction].push({ spec, color, arrivalTime: this.simTime, waitTime: 0 });
    recordArrival(this.accumulator, direction, this.simTime, spec.type);
  }

  _processSpawns(dt) {
    if (this.arrivalSchedule) {
      const schedule = this.arrivalSchedule;
      while (
        this.scheduleCursor < schedule.length &&
        schedule[this.scheduleCursor].time <= this.simTime
      ) {
        const { direction, spec, color } = schedule[this.scheduleCursor++];
        this._enqueueArrival(direction, spec, color);
      }
    } else {
      const rates = getEffectiveArrivalRates(this.arrivalRates, this.scenarioId, this.simTime);
      for (const dir of DIRECTIONS) {
        const rate = rates[dir] ?? 0;
        if (rate <= 0) continue;
        // Type is drawn at arrival time, so lane state cannot alter the random stream
        if (this.rng() < 1 - Math.exp(-rate * dt)) {
          const { spec, color } = pickVehicleType(this.rng);
          this._enqueueArrival(dir, spec, color);
        }
      }
    }

    // Admit FIFO per approach; a full lane never blocks the other approaches
    for (const dir of DIRECTIONS) {
      const queue = this.backlog[dir];
      if (queue.length && this.spawnVehicle(dir, queue[0].spec, queue[0].color, queue[0])) {
        queue.shift();
      }
      for (const entry of queue) entry.waitTime += dt;
    }
  }

  /** True while any vehicle body is past a stop line and has not cleared the box. */
  _isIntersectionOccupied() {
    return DIRECTIONS.some((dir) =>
      this.lanes[dir].some(
        (v) => v.s > LANE_POSITIONS.STOP_LINE_S && v.s - v.length < LANE_POSITIONS.BOX_EXIT_S
      )
    );
  }

  _updatePedestriansAndEvents(dt) {
    // Expire finished incidents
    if (this.incidents.length > 0) {
      this.incidents = this.incidents.filter((inc) => inc.expiresAt > this.simTime);
    }

    // Random incident spawning when enabled
    const toggles = this.scenarioConfig.toggles;
    if (toggles.randomIncidents || toggles.animalCrossings || toggles.accidents) {
      const probPerSec = Math.max(0, Math.min(0.25, Number(this.scenarioConfig.eventProbability ?? 0.04)));
      if (this.incidents.length < 2 && this.rng() < probPerSec * dt) {
        this.triggerEvent();
      }
    }

    // Optional automatic emergency vehicle spawning
    if (toggles.emergencyVehicles) {
      const hasActiveEmergency = DIRECTIONS.some((d) =>
        this.lanes[d].some((v) => v.isEmergency && !v.crossed)
      );
      if (!hasActiveEmergency && this.rng() < 0.025 * dt) {
        const types = ['ambulance', 'fire_engine', 'police'];
        this.spawnEmergencyVehicle(types[Math.floor(this.rng() * types.length)]);
      }
    }

    // Pedestrians update
    if (!toggles.pedestrians) {
      this.pedestrians = [];
      return;
    }

    if (this.pedestrians.length < 10 && this.rng() < 0.25 * dt) {
      this.spawnPedestrian();
    }

    const pedSignals = this.getPedestrianSignals();
    const crossingDistance = GEOMETRY.HALF_ROAD * 2; // 128 world units

    for (const ped of this.pedestrians) {
      if (ped.state === 'WAITING') {
        if (pedSignals[ped.direction] === 'WALK') {
          ped.state = 'CROSSING';
        } else {
          ped.waitTime += dt;
        }
      } else if (ped.state === 'CROSSING') {
        ped.progress += (ped.speed * dt) / crossingDistance;
        if (ped.progress >= 1) {
          ped.progress = 1;
          ped.state = 'DONE';
        }
      }
    }

    this.pedestrians = this.pedestrians.filter((p) => p.state !== 'DONE');
  }

  _hasCrossingPedestrians() {
    return this.pedestrians.some((p) => p.state === 'CROSSING');
  }

  _findActiveEmergency() {
    for (const dir of DIRECTIONS) {
      for (const v of this.lanes[dir]) {
        if (v.isEmergency && v.s - v.length < LANE_POSITIONS.BOX_EXIT_S) {
          return {
            vehicleId: v.id,
            type: v.emergencyType,
            direction: dir,
            activePhase: dir === 'NORTH' || dir === 'SOUTH' ? 'NS' : 'EW',
          };
        }
      }
    }
    return null;
  }

  /**
   * Collects live 2D oriented poses for all vehicles across all 4 approaches.
   */
  _buildVehiclePoseList() {
    const list = [];
    for (const dir of DIRECTIONS) {
      const lane = this.lanes[dir];
      for (let i = 0; i < lane.length; i++) {
        const v = lane[i];
        list.push({
          vehicle: v,
          pose: getVehicleWorldPose(v),
          insideBox:
            v.s > LANE_POSITIONS.STOP_LINE_S + 1 &&
            v.s - v.length < LANE_POSITIONS.BOX_EXIT_S + 6,
        });
      }
    }
    return list;
  }

  /**
   * Checks whether `v` has a conflict ahead with any vehicle on a crossing/merging path
   * (same approach different turn/lane during merge, or another approach inside/exiting box).
   * Returns { blocked, mustYield, minClearanceDist }.
   */
  _check2DPathConflict(v, curPose, allPoses, multiLane, stopLineS) {
    const isBeforeBox = !v.crossed && v.s <= stopLineS + 2;
    const isInsideBox =
      v.s > stopLineS + 1 && v.s - v.length < LANE_POSITIONS.BOX_EXIT_S + 10;
    const myRank = getVehiclePriorityRank(v, isInsideBox);

    let blocked = false;
    let mustYield = false;
    let minAheadDist = Infinity;

    // Sample predicted path positions ahead of the vehicle
    const lookaheadSteps = isBeforeBox
      ? (v.turn && v.turn !== 'straight' ? [18, 42, 68, 96, 122] : [20, 44])
      : [12, 26, 42];
    const futurePoses = lookaheadSteps.map((ds) => ({
      ds,
      pose: getVehicleWorldPose(v, v.s + ds),
    }));

    for (let i = 0; i < allPoses.length; i++) {
      const entry = allPoses[i];
      const other = entry.vehicle;
      if (other.id === v.id) continue;

      // Skip vehicles far away (fast bounding check)
      const dx = entry.pose.x - curPose.x;
      const dy = entry.pose.y - curPose.y;
      if (dx * dx + dy * dy > 165 * 165) continue;

      // Only check cross-approach conflicts, or same-approach vehicles with lateral proximity
      // (during lane-change interpolation or exit merge).
      if (other.direction === v.direction) {
        const latDiff = Math.abs((other.lateralOffset ?? GEOMETRY.LANE_OFFSET) - (v.lateralOffset ?? GEOMETRY.LANE_OFFSET));
        const maxLat = (v.width + other.width) * 0.5 + 4;
        if (multiLane && latDiff >= maxLat && !entry.insideBox && !isInsideBox) {
          continue;
        }
        // If same lane and behind us, never yield to vehicle behind us
        if (other.s < v.s - 1) continue;
      }

      const otherRank = getVehiclePriorityRank(other, entry.insideBox);
      const otherHasPriority =
        otherRank > myRank || (otherRank === myRank && other.id < v.id);

      // 1. Pre-entry turning path check: wait before stop line if our turning/box path is occupied
      //    OR if a higher-priority opposing vehicle is simultaneously entering the conflict zone.
      const otherEnteringBox =
        other.direction !== v.direction &&
        !other.crossed &&
        other.s > stopLineS - 28 &&
        other.s <= stopLineS + 2 &&
        otherHasPriority;

      if (isBeforeBox && (entry.insideBox || otherEnteringBox)) {
        const myTurn = v.turn && v.turn !== 'straight';
        // Turning vehicles check the whole turning curve; straight vehicles check box entry & conflicts
        const checkPad = myTurn ? 12 : 8;
        const otherTargetPoses = [
          entry.pose,
          getVehicleWorldPose(other, other.s + 36),
          getVehicleWorldPose(other, other.s + 72),
        ];

        let pathHit = false;
        for (let k = 0; k < futurePoses.length && !pathHit; k++) {
          for (let m = 0; m < otherTargetPoses.length; m++) {
            if (vehiclesOverlap2D(futurePoses[k].pose, otherTargetPoses[m], checkPad)) {
              if (myTurn || otherHasPriority || other.direction !== v.direction) {
                const dist = Math.max(0, stopLineS - v.s);
                if (dist < minAheadDist) minAheadDist = dist;
                blocked = true;
                mustYield = true;
                pathHit = true;
                break;
              }
            }
          }
        }
        continue;
      }

      // 2. Inside intersection or on exit road: prevent 2D physical overlap & merging collisions
      if (!isBeforeBox) {
        const fwdProj = getForwardProjection(curPose, entry.pose);
        // Only yield to vehicles physically ahead of us (or overlapping with higher priority)
        const currentlyTooClose = vehiclesOverlap2D(curPose, entry.pose, 6);
        if (fwdProj > -4 || (currentlyTooClose && otherHasPriority)) {
          for (let k = 0; k < futurePoses.length; k++) {
            const fp = futurePoses[k];
            if (vehiclesOverlap2D(fp.pose, entry.pose, 7)) {
              // If already inside intersection and the other vehicle is STILL behind its stop line, don't deadlock
              if (isInsideBox && !entry.insideBox && other.s <= stopLineS + 2) {
                continue;
              }
              // Tie-break when both are inside the intersection so they never freeze facing each other
              if (isInsideBox && entry.insideBox && other.direction !== v.direction && !otherHasPriority) {
                continue;
              }
              const gap = Math.max(0, fp.ds - 14);
              if (gap < minAheadDist) minAheadDist = gap;
              if (gap <= 10 || currentlyTooClose) {
                blocked = true;
              }
              mustYield = true;
              break;
            }
          }
        }
      }
    }

    return { blocked, mustYield, minAheadDist };
  }

  _updateLaneVehicles(direction, dt, allPoses = null) {
    const lane = this.lanes[direction];
    const light = this.signal.lights[direction];
    const stopLineS = LANE_POSITIONS.STOP_LINE_S;
    const multiLane = this.scenarioConfig.toggles.laneChanging;
    const weather = this.getActiveWeather();
    const activeIncidents = this.incidents.filter((inc) => inc.direction === direction);
    const poses = allPoses || this._buildVehiclePoseList();

    // Keep vehicles sorted by progress `s` descending so leader lookup is accurate
    if (multiLane && lane.length > 1) {
      lane.sort((a, b) => b.s - a.s);
    }

    for (let i = 0; i < lane.length; i++) {
      const v = lane[i];
      const vLane = multiLane ? (v.laneIndex ?? 0) : 0;

      // A lane change is a reserved, continuous manoeuvre. Keep the logical lane
      // unchanged until the vehicle has physically reached its target lane.
      if (multiLane) {
        const currentLane = v.laneIndex ?? 0;
        const targetLane = v.targetLaneIndex ?? currentLane;
        const targetLat = LANE_SUB_OFFSETS[targetLane];
        v.targetLateralOffset = targetLat;
        const curLat = v.lateralOffset ?? LANE_SUB_OFFSETS[currentLane];
        const diff = targetLat - curLat;
        const maxLatStep = 34 * dt;
        const nextLat = Math.abs(diff) < 0.35
          ? targetLat
          : curLat + Math.sign(diff) * Math.min(Math.abs(diff), maxLatStep);

        if (Math.abs(diff) > 0.35) {
          const candidatePose = getVehicleWorldPose(v, v.s + v.speed * dt, nextLat);
          const sweptBlocked = poses.some((entry) => {
            if (entry.vehicle.id === v.id || entry.vehicle.direction !== v.direction) return false;
            const other = entry.vehicle;
            const otherNextS = other.s + (other.speed || 0) * dt;
            const otherTarget = other.targetLateralOffset ?? LANE_SUB_OFFSETS[other.laneIndex ?? 0];
            const otherLat = other.lateralOffset ?? otherTarget;
            const otherNextLat = otherLat + Math.sign(otherTarget - otherLat) *
              Math.min(Math.abs(otherTarget - otherLat), 34 * dt);
            return vehiclesOverlap2D(candidatePose, getVehicleWorldPose(other, otherNextS, otherNextLat), 5);
          });
          if (!sweptBlocked) v.lateralOffset = nextLat;
        } else {
          v.lateralOffset = targetLat;
          v.laneIndex = targetLane;
          v.targetLaneIndex = targetLane;
        }
      } else {
        v.lateralOffset = GEOMETRY.LANE_OFFSET;
        v.laneIndex = 0;
        v.targetLaneIndex = 0;
      }

      const myLat = v.lateralOffset ?? GEOMETRY.LANE_OFFSET;

      // Find the nearest physically relevant leader, including vehicles currently
      // crossing between lanes. Logical lane equality alone is not sufficient.
      const findLeader = (targetLaneIdx) => {
        let best = null;
        for (const cand of lane) {
          if (cand.id === v.id || cand.s <= v.s) continue;
          const candLat = cand.lateralOffset ?? LANE_SUB_OFFSETS[cand.laneIndex ?? 0];
          const candTarget = cand.targetLateralOffset ?? candLat;
          const lateralReach = Math.min(Math.abs(candLat - myLat), Math.abs(candTarget - myLat));
          const physicalOverlapBand = lateralReach < (v.width + cand.width) * 0.5 + 4;
          const sameLane = !multiLane || (cand.laneIndex ?? 0) === targetLaneIdx ||
            (cand.targetLaneIndex ?? cand.laneIndex ?? 0) === targetLaneIdx;
          if (sameLane || physicalOverlapBand) {
            if (!best || cand.s < best.s) best = cand;
          }
        }
        return best;
      };

      let leader = findLeader(v.targetLaneIndex ?? vLane);

      // Check lane-blocking incident ahead in the vehicle's current lane.
      let blocker = null;
      for (const inc of activeIncidents) {
        if ((!multiLane || inc.laneIndex === vLane) && inc.s - inc.length > v.s - 2) {
          if (!blocker || inc.s < blocker.s) blocker = inc;
        }
      }

      // Request a change only before the intersection. Requests are processed in
      // deterministic front-to-back order and reserve a longitudinal target corridor,
      // so two vehicles cannot claim the same gap during one simulation tick.
      if (multiLane && (v.targetLaneIndex ?? vLane) === vLane &&
          v.s < stopLineS - 28 && !v.crossed) {
        const blockedByIncident = blocker && blocker.s - blocker.length - v.s < 70;
        const slowedByLeader = leader && leader.speed < v.maxSpeed * 0.45 &&
          leader.s - leader.length - v.s < 48;
        if (blockedByIncident || slowedByLeader) {
          const altLane = vLane === 0 ? 1 : 0;
          const altLat = LANE_SUB_OFFSETS[altLane];
          const altIncidentBlocked = activeIncidents.some((inc) =>
            inc.laneIndex === altLane && Math.abs(inc.s - v.s) < 82);
          const reservationConflict = this._laneChangeReservations.some((r) =>
            r.direction === direction && r.targetLane === altLane &&
            v.s + v.length + GEOMETRY.MIN_VEHICLE_GAP >= r.rear &&
            v.s - GEOMETRY.MIN_VEHICLE_GAP <= r.front);
          const pathBlocked = (() => {
            const duration = Math.abs(altLat - myLat) / 34;
            const samples = Math.max(4, Math.ceil(duration / 0.1));
            for (let sample = 1; sample <= samples; sample++) {
              const t = duration * sample / samples;
              const lat = myLat + (altLat - myLat) * sample / samples;
              const predictedS = v.s + v.speed * t;
              const candidate = getVehicleWorldPose(v, predictedS, lat);
              for (const other of lane) {
                if (other.id === v.id) continue;
                const otherLat = other.lateralOffset ?? LANE_SUB_OFFSETS[other.laneIndex ?? 0];
                const otherTargetLat = other.targetLateralOffset ?? otherLat;
                const otherDuration = Math.abs(otherTargetLat - otherLat) / 34;
                const otherPredLat = otherDuration > 0
                  ? otherLat + (otherTargetLat - otherLat) * Math.min(1, t / otherDuration)
                  : otherLat;
                const otherPredS = other.s + (other.speed || 0) * t;
                if (vehiclesOverlap2D(candidate,
                    getVehicleWorldPose(other, otherPredS, otherPredLat), 5)) return true;
              }
            }
            return false;
          })();
          if (!altIncidentBlocked && !reservationConflict && !pathBlocked) {
            const front = v.s + v.length * 0.5 + 18;
            const rear = v.s - v.length * 0.5 - 18;
            this._laneChangeReservations.push({ direction, targetLane: altLane, front, rear, vehicleId: v.id });
            v.targetLaneIndex = altLane;
            v.targetLateralOffset = altLat;
            leader = findLeader(altLane);
            blocker = null;
          }
        }
      }
      // Check if vehicle is actively executing a turn inside the intersection box
      const inTurnArc =
        v.turn &&
        v.turn !== 'straight' &&
        v.s > LANE_POSITIONS.BOX_ENTER_S &&
        v.s - v.length < LANE_POSITIONS.BOX_EXIT_S;
      const turnSpeedFactor = inTurnArc ? (v.turn === 'right' ? 0.62 : 0.68) : 1.0;

      const effMaxSpeed =
        v.maxSpeed * weather.speedMultiplier * turnSpeedFactor * (v.isEmergency ? 1.12 : 1.0);
      const effAccel = v.accel * weather.accelMultiplier;
      const effDecel = v.decel * (weather.id === 'snowy' ? 0.85 : 1.0);
      let targetSpeed = effMaxSpeed;
      let mustBrake = false;

      // 1. Signal control constraint (only applies BEFORE crossing stop line)
      if (!v.crossed && v.s <= stopLineS + 1) {
        const distToStop = stopLineS - v.s;
        if (light === SIGNAL_STATES.RED) {
          if (distToStop <= 2) {
            targetSpeed = 0;
            mustBrake = true;
          } else {
            const safeApproachSpeed = Math.sqrt(Math.max(0, 2 * effDecel * 0.82 * distToStop));
            if (safeApproachSpeed < targetSpeed) {
              targetSpeed = safeApproachSpeed;
              mustBrake = true;
            }
          }
        } else if (light === SIGNAL_STATES.YELLOW) {
          const stoppingDist = (v.speed * v.speed) / (2 * effDecel * 0.88);
          if (distToStop > Math.max(8, stoppingDist * 0.72)) {
            const safeApproachSpeed = Math.sqrt(
              Math.max(0, 2 * effDecel * 0.82 * Math.max(0, distToStop - 1))
            );
            if (safeApproachSpeed < targetSpeed) {
              targetSpeed = safeApproachSpeed;
              mustBrake = true;
            }
          }
        }
      }

      // 1b. Incident blocking constraint
      if (blocker) {
        const netGap = blocker.s - blocker.length - v.s - GEOMETRY.MIN_VEHICLE_GAP;
        if (netGap <= 1) {
          targetSpeed = 0;
          mustBrake = true;
        } else {
          const safeStop = Math.sqrt(Math.max(0, 2 * effDecel * 0.85 * netGap));
          if (safeStop < targetSpeed) {
            targetSpeed = safeStop;
            mustBrake = true;
          }
        }
      }

      // 2. Leader vehicle car-following constraint (prevents overlap, smooth deceleration)
      if (leader) {
        const leaderRear = leader.s - leader.length;
        const netGap = leaderRear - v.s - GEOMETRY.MIN_VEHICLE_GAP;
        if (netGap <= 0.5) {
          targetSpeed = 0;
          mustBrake = true;
        } else if (netGap < 10) {
          // Very small following distance -> crawl slowly or match slow leader
          const crawlSpeed = Math.min(leader.speed * 0.9, 10);
          if (crawlSpeed < targetSpeed) {
            targetSpeed = crawlSpeed;
            mustBrake = true;
          }
        } else {
          const safeFollowSpeed = Math.sqrt(Math.max(0, 2 * effDecel * 0.82 * netGap));
          const cappedFollow = Math.min(safeFollowSpeed, leader.speed + netGap * 0.8);
          if (cappedFollow < targetSpeed) {
            targetSpeed = cappedFollow;
            mustBrake = true;
          }
        }
      }

      // 2b. 2D turning path & cross-approach conflict detection
      const curPose = getVehicleWorldPose(v);
      const conflict = this._check2DPathConflict(v, curPose, poses, multiLane, stopLineS);
      if (conflict.blocked) {
        targetSpeed = 0;
        mustBrake = true;
      } else if (conflict.mustYield && Number.isFinite(conflict.minAheadDist)) {
        const yieldSpeed = Math.sqrt(
          Math.max(0, 2 * effDecel * 0.78 * Math.max(0, conflict.minAheadDist))
        );
        if (yieldSpeed < targetSpeed) {
          targetSpeed = yieldSpeed;
          mustBrake = true;
        }
      }

      // 3. Smooth kinematic velocity update (gradual accel & decel)
      const prevSpeed = v.speed;
      if (v.speed < targetSpeed) {
        v.speed = Math.min(targetSpeed, v.speed + effAccel * dt);
      } else if (v.speed > targetSpeed) {
        v.speed = Math.max(targetSpeed, v.speed - effDecel * dt);
      }

      // Clamp very small creeping speed to clean full stop
      if (
        (targetSpeed < 1.2 && leader && leader.speed < 0.5) ||
        (targetSpeed === 0 && v.speed < 2.5)
      ) {
        v.speed = 0;
      }

      v.braking = mustBrake && v.speed <= prevSpeed + 0.1;

      // 4. Position integration
      let nextS = v.s + v.speed * dt;

      // Hard safety clamp at stop line on RED so no rounding drift ever crosses red
      if (light === SIGNAL_STATES.RED && v.s <= stopLineS + 0.5 && nextS > stopLineS) {
        nextS = stopLineS;
        v.speed = 0;
        v.braking = true;
      }

      // Hard safety clamp at stop line when turning path is occupied
      if (!v.crossed && conflict.blocked && v.s <= stopLineS + 0.5 && nextS > stopLineS) {
        nextS = stopLineS;
        v.speed = 0;
        v.braking = true;
      }

      // Hard anti-overlap clamp behind leader
      if (leader) {
        const maxAllowedS = leader.s - leader.length - GEOMETRY.MIN_VEHICLE_GAP;
        if (nextS > maxAllowedS) {
          nextS = Math.max(v.s, maxAllowedS);
          v.speed = Math.min(v.speed, leader.speed);
          v.braking = true;
        }
      }

      // Hard stop before incident blocker
      if (blocker) {
        const maxBeforeIncident = blocker.s - blocker.length - GEOMETRY.MIN_VEHICLE_GAP;
        if (nextS > maxBeforeIncident) {
          nextS = Math.max(v.s, maxBeforeIncident);
          v.speed = 0;
          v.braking = true;
        }
      }

      // Final 2D SAT anti-collision clamp inside intersection / exit merge
      if (nextS > v.s && (v.s > stopLineS - 4 || v.crossed)) {
        const nextPose = getVehicleWorldPose(v, nextS);
        const curDistToOther = (otherPose) => {
          const dx = otherPose.x - curPose.x;
          const dy = otherPose.y - curPose.y;
          return dx * dx + dy * dy;
        };
        const nextDistToOther = (otherPose) => {
          const dx = otherPose.x - nextPose.x;
          const dy = otherPose.y - nextPose.y;
          return dx * dx + dy * dy;
        };
        const myRank = getVehiclePriorityRank(
          v,
          v.s > stopLineS + 1 && v.s - v.length < LANE_POSITIONS.BOX_EXIT_S + 10
        );
        for (let k = 0; k < poses.length; k++) {
          const entry = poses[k];
          if (entry.vehicle.id === v.id) continue;
          // Never let a vehicle inside/exiting the box be stopped by someone still behind their stop line
          if (!entry.insideBox && entry.vehicle.s <= stopLineS + 2 && entry.vehicle.direction !== v.direction) {
            continue;
          }
          if (!vehiclesOverlap2D(nextPose, entry.pose, 3.0)) continue;
          const movingCloser = nextDistToOther(entry.pose) <= curDistToOther(entry.pose) + 0.5;
          // Physical non-overlap invariant: never drive into a stopped or already-present vehicle
          const otherStopped = entry.vehicle.speed < 2.0;
          const otherRank = getVehiclePriorityRank(entry.vehicle, entry.insideBox);
          const otherWins =
            entry.vehicle.direction === v.direction ||
            otherStopped ||
            otherRank > myRank ||
            (otherRank === myRank && entry.vehicle.id < v.id);
          if (movingCloser && otherWins) {
            nextS = v.s;
            v.speed = Math.min(v.speed, 0);
            v.braking = true;
            break;
          }
        }
      }

      v.s = nextS;

      // Update live pose entry so subsequent vehicles in the same tick see our new position
      const selfEntry = poses.find((p) => p.vehicle.id === v.id);
      if (selfEntry) {
        selfEntry.pose = getVehicleWorldPose(v);
        selfEntry.insideBox =
          v.s > stopLineS + 1 && v.s - v.length < LANE_POSITIONS.BOX_EXIT_S + 6;
      }

      // 5. Waiting time accumulation (only before crossing stop line)
      const beforeStopLine = v.s <= stopLineS + 2 && !v.crossed;
      if (beforeStopLine && v.speed < WAIT_SPEED_THRESHOLD) {
        v.isWaiting = true;
        v.waitTime += dt;
      } else {
        v.isWaiting = false;
      }

      // 6. Count vehicle ONLY after its rear bumper fully exits the intersection box
      if (!v.crossed && v.s - v.length >= LANE_POSITIONS.BOX_EXIT_S) {
        v.crossed = true;
        v.crossTime = this.simTime;
        recordVehiclePassed(this.accumulator, v);
      }
    }

    // 7. Despawn vehicles cleanly once far past exit (prevents memory leaks)
    lane.sort((a, b) => b.s - a.s);
    while (lane.length > 0 && lane[0].s - lane[0].length > LANE_POSITIONS.TOTAL_LANE_LENGTH) {
      lane.shift();
    }
  }

  /**
   * Advances simulation by a single fixed timestep `dt`.
   */
  step(dt = FIXED_TIME_STEP) {
    this.simTime += dt;

    // 1. Spawn incoming vehicles & update optional pedestrians / incidents
    this._processSpawns(dt);
    this._updatePedestriansAndEvents(dt);

    // 2. Move vehicles according to current signal state, 2D path conflicts, and leader spacing
    const allPoses = this._buildVehiclePoseList();
    this._laneChangeReservations = [];
    for (const dir of DIRECTIONS) {
      this._updateLaneVehicles(dir, dt, allPoses);
    }

    // 3. Recompute metrics BEFORE controller evaluation so dynamic controller uses live state
    this.metrics = computeMetricsSnapshot(this.lanes, this.accumulator, this.simTime, true, this.backlog);

    // 4. Advance active traffic signal controller (with safe emergency priority across ALL 3 modes)
    this.emergencyPriority = this._findActiveEmergency();
    const holdAllRed =
      this.signal.stage === 'ALL_RED' &&
      this.signal.elapsedInStage + dt >= this.timing.allRedDuration &&
      (this._isIntersectionOccupied() || this._hasCrossingPedestrians());

    if (holdAllRed) {
      const { NS, EW } = this.signal.timeSinceServed;
      this.signal = {
        ...this.signal,
        timeSinceServed: { NS: NS + dt, EW: EW + dt },
        decisionReason: this._hasCrossingPedestrians()
          ? 'All-red held until pedestrians finish crossing'
          : 'All-red held until the intersection is clear',
      };
    } else if (this.emergencyPriority) {
      const targetPhase = this.emergencyPriority.activePhase;
      const label = targetPhase === 'NS' ? 'North–South' : 'East–West';
      if (this.signal.stage === 'GREEN' && this.signal.activePhase === targetPhase) {
        this.signal = enforceSignalSafety({
          ...this.signal,
          elapsedInStage: this.signal.elapsedInStage + dt,
          timeSinceServed: {
            ...this.signal.timeSinceServed,
            [targetPhase]: 0,
          },
          decisionReason: `EMERGENCY PRIORITY: ${this.emergencyPriority.type.replace('_', ' ').toUpperCase()} on ${label}`,
        });
      } else if (this.signal.stage === 'GREEN' && this.signal.activePhase !== targetPhase) {
        this.signal = beginYellowTransition(
          this.signal,
          `EMERGENCY preemption: clearing for ${label}`
        );
      } else {
        this.signal = advanceTransitionStage(this.signal, dt, this.timing, () => ({
          targetGreenDuration: this.timing.dynamicMaxGreen,
          reason: `EMERGENCY GREEN granted to ${label}`,
        }));
      }
    } else if (this.mode === CONTROLLER_MODES.FIXED) {
      this.signal = stepFixedController(this.signal, dt, this.timing);
    } else if (this.mode === CONTROLLER_MODES.ML_ASSISTED) {
      this.signal = stepMlAssistedController(
        this.signal,
        dt,
        this.metrics.directions,
        this.timing,
        this.mlForecast
      );
    } else {
      this.signal = stepDynamicController(this.signal, dt, this.metrics.directions, this.timing);
    }

    // 5. Record lightweight time-series history (capped at 120 points to avoid memory growth)
    if (this.simTime >= this.nextHistoryTime) {
      const directionMetrics = {};
      for (const dir of DIRECTIONS) {
        const d = this.metrics.directions[dir];
        directionMetrics[dir] = {
          queueLength: d.queueLength,
          density: Number(d.density.toFixed(4)),
          avgWaitingTime: Number(d.avgWaitingTime.toFixed(2)),
          arrivalRate: Number(d.arrivalRate.toFixed(4)),
          approachCount: d.approachCount,
        };
      }
      this.history.push({
        time: Math.round(this.simTime),
        avgWait: Number(this.metrics.averageWaitingTime.toFixed(2)),
        totalQueue: this.metrics.totalQueueLength,
        passed: this.metrics.totalVehiclesPassed,
        directionMetrics,
      });
      if (this.history.length > 120) {
        this.history.shift();
      }
      this.nextHistoryTime += 5;
    }
  }

  /**
   * Returns a read-only snapshot suitable for UI rendering.
   */
  getSnapshot() {
    return {
      simTime: this.simTime,
      mode: this.mode,
      scenarioId: this.scenarioId,
      timing: { ...this.timing },
      arrivalRates: { ...this.arrivalRates },
      signal: {
        ...this.signal,
        lights: { ...this.signal.lights },
        timeSinceServed: { ...this.signal.timeSinceServed },
        lastScores: { ...this.signal.lastScores },
        lastBreakdown: {
          NS: { ...this.signal.lastBreakdown.NS },
          EW: { ...this.signal.lastBreakdown.EW },
        },
      },
      lanes: this.lanes,
      metrics: this.metrics,
      history: this.history,
      scenarioConfig: this.scenarioConfig,
      weather: this.getActiveWeather(),
      pedestrians: this.pedestrians,
      pedestrianSignals: this.getPedestrianSignals(),
      incidents: this.incidents,
      notifications: this.notifications,
      emergencyPriority: this.emergencyPriority,
    };
  }
}
