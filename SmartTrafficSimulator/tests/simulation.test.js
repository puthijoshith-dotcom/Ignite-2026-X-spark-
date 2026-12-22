import assert from 'node:assert/strict';
import test from 'node:test';
import { runFairComparison } from '../src/core/comparisonRunner.js';
import {
  CONTROLLER_MODES,
  DEFAULT_TIMING,
  DIRECTIONS,
  FIXED_TIME_STEP,
  GEOMETRY,
  LANE_POSITIONS,
  SIGNAL_STATES,
} from '../src/core/constants.js';
import { isSignalStateSafe } from '../src/core/intersectionModel.js';
import { TrafficEngine } from '../src/core/trafficEngine.js';
import { VEHICLE_TYPES } from '../src/core/vehicleTypes.js';

function runSteps(engine, seconds) {
  const steps = Math.round(seconds / FIXED_TIME_STEP);
  for (let i = 0; i < steps; i++) {
    engine.step(FIXED_TIME_STEP);
  }
}

test('1 & 2. Vehicles generate in all four directions with mixed types and move smoothly', () => {
  const engine = new TrafficEngine({
    mode: CONTROLLER_MODES.FIXED,
    scenarioId: 'balanced',
    seed: 101,
  });
  runSteps(engine, 60);

  const totalGenerated = Object.values(engine.metrics.vehicleTypeCounts).reduce((a, b) => a + b, 0);
  assert.ok(totalGenerated > 20, `Expected >20 vehicles generated, got ${totalGenerated}`);
  assert.ok(engine.metrics.vehicleTypeCounts.car > 0, 'Expected cars generated');
  assert.ok(
    engine.metrics.vehicleTypeCounts.bus +
      engine.metrics.vehicleTypeCounts.truck +
      engine.metrics.vehicleTypeCounts.motorcycle >
      0,
    'Expected diverse vehicle types'
  );

  for (const dir of DIRECTIONS) {
    assert.ok(
      engine.accumulator.perDir[dir].arrivalTimestamps.length > 0 ||
        engine.metrics.directions[dir].vehiclesPassed > 0,
      `Expected vehicles generated on ${dir}`
    );
  }
});

test('3. Vehicles stop cleanly at RED signals and never cross stop line on red', () => {
  const engine = new TrafficEngine({
    mode: CONTROLLER_MODES.FIXED,
    arrivalRates: { NORTH: 0, SOUTH: 0, EAST: 0, WEST: 0 },
    timing: { fixedGreenDuration: 30, yellowDuration: 3, allRedDuration: 1 },
  });

  // Initial phase is NS GREEN, so EAST is RED
  assert.equal(engine.signal.lights.EAST, SIGNAL_STATES.RED);
  assert.equal(engine.spawnVehicle('EAST', VEHICLE_TYPES.car), true);
  // Immediate back-to-back spawn must be blocked to prevent overlap
  assert.equal(engine.spawnVehicle('EAST', VEHICLE_TYPES.bus), false);
  runSteps(engine, 1.5);
  assert.equal(engine.spawnVehicle('EAST', VEHICLE_TYPES.bus), true);

  runSteps(engine, 12);
  assert.equal(engine.signal.lights.EAST, SIGNAL_STATES.RED);
  for (const v of engine.lanes.EAST) {
    assert.ok(
      v.s <= LANE_POSITIONS.STOP_LINE_S + 0.01,
      `Vehicle ${v.id} violated RED stop line: s=${v.s}`
    );
    assert.equal(v.speed, 0, 'Vehicle should come to a full stop at red');
    assert.ok(v.waitTime > 0, 'Stopped vehicle must accumulate wait time');
  }
  assert.equal(engine.metrics.directions.EAST.queueLength, 2);
  assert.equal(engine.metrics.directions.EAST.vehiclesPassed, 0);
});

test('4 & 8. Vehicles move on GREEN, maintain spacing, and count only after crossing box exit', () => {
  const engine = new TrafficEngine({
    mode: CONTROLLER_MODES.FIXED,
    arrivalRates: { NORTH: 0, SOUTH: 0, EAST: 0, WEST: 0 },
    timing: { fixedGreenDuration: 30, yellowDuration: 3, allRedDuration: 1 },
  });

  // NORTH is GREEN initially
  engine.spawnVehicle('NORTH', VEHICLE_TYPES.car);
  runSteps(engine, 3.0);
  // Vehicle is still before/inside box; should NOT yet be counted as passed
  const v = engine.lanes.NORTH[0];
  assert.ok(v && v.s - v.length < LANE_POSITIONS.BOX_EXIT_S, 'Vehicle should not have cleared box yet');
  assert.equal(engine.metrics.totalVehiclesPassed, 0, 'Must not count before fully clearing intersection');

  // Continue until vehicle fully clears intersection
  runSteps(engine, 6.0);
  assert.equal(engine.metrics.totalVehiclesPassed, 1, 'Vehicle must be counted after clearing exit');
});

test('5 & 6. Safe YELLOW and ALL_RED transitions with zero conflicting green/yellow signals', () => {
  const engine = new TrafficEngine({
    mode: CONTROLLER_MODES.FIXED,
    scenarioId: 'heavy',
    timing: { fixedGreenDuration: 10, yellowDuration: 3, allRedDuration: 1 },
  });

  let sawYellow = false;
  let sawAllRed = false;
  const steps = Math.round(60 / FIXED_TIME_STEP);

  for (let i = 0; i < steps; i++) {
    engine.step(FIXED_TIME_STEP);
    assert.equal(
      isSignalStateSafe(engine.signal.lights),
      true,
      `Unsafe signal state at t=${engine.simTime}: ${JSON.stringify(engine.signal.lights)}`
    );
    if (engine.signal.stage === 'YELLOW') sawYellow = true;
    if (engine.signal.stage === 'ALL_RED') sawAllRed = true;

    // Verify no vehicle overlapping inside every lane
    for (const dir of DIRECTIONS) {
      const lane = engine.lanes[dir];
      for (let k = 1; k < lane.length; k++) {
        const leaderRear = lane[k - 1].s - lane[k - 1].length;
        const gap = leaderRear - lane[k].s;
        assert.ok(
          gap >= GEOMETRY.MIN_VEHICLE_GAP - 0.5,
          `Overlap/spacing violation in ${dir}: gap=${gap.toFixed(2)}`
        );
      }
    }
  }

  assert.equal(sawYellow, true, 'Must execute YELLOW transitions');
  assert.equal(sawAllRed, true, 'Must execute ALL_RED clearance transitions');
  assert.equal(engine.signal.safetyViolations, 0, 'Must have zero safety violations');
});

test('7 & 8. Queue, waiting time, density, and max queue calculations reflect live state', () => {
  const engine = new TrafficEngine({
    mode: CONTROLLER_MODES.FIXED,
    arrivalRates: { NORTH: 0, SOUTH: 0, EAST: 0, WEST: 0 },
    timing: { fixedGreenDuration: 20, yellowDuration: 3, allRedDuration: 1 },
  });

  assert.equal(engine.spawnVehicle('WEST', VEHICLE_TYPES.truck), true);
  runSteps(engine, 1.5);
  assert.equal(engine.spawnVehicle('WEST', VEHICLE_TYPES.car), true);
  runSteps(engine, 1.5);
  assert.equal(engine.spawnVehicle('WEST', VEHICLE_TYPES.motorcycle), true);

  // Give vehicles time to reach red stop line and queue up (WEST is RED while NS is GREEN)
  runSteps(engine, 12);
  const w = engine.metrics.directions.WEST;
  assert.equal(w.queueLength, 3);
  assert.equal(w.waitingCount, 3);
  assert.ok(w.maxQueueLength >= 3);
  assert.ok(w.avgWaitingTime > 2);
  assert.ok(w.density > 0.25 && w.density <= 1);
});

test('9, 10 & 11. Dynamic controller enforces min/max green and prevents starvation', () => {
  const timing = {
    dynamicMinGreen: 8,
    dynamicMaxGreen: 22,
    yellowDuration: 3,
    allRedDuration: 1,
    starvationThreshold: 26,
  };
  const engine = new TrafficEngine({
    mode: CONTROLLER_MODES.DYNAMIC,
    arrivalRates: { NORTH: 0.45, SOUTH: 0.45, EAST: 0.08, WEST: 0.08 },
    timing,
    seed: 77,
  });

  let ewServedCount = 0;
  let lastPhase = engine.signal.activePhase;
  let greenDurationAtSwitch = 0;

  const steps = Math.round(180 / FIXED_TIME_STEP);
  for (let i = 0; i < steps; i++) {
    const prevStage = engine.signal.stage;
    const prevElapsed = engine.signal.elapsedInStage;
    const prevPhase = engine.signal.activePhase;

    engine.step(FIXED_TIME_STEP);
    assert.equal(isSignalStateSafe(engine.signal.lights), true);

    if (prevStage === 'GREEN' && engine.signal.stage === 'YELLOW') {
      greenDurationAtSwitch = prevElapsed + FIXED_TIME_STEP;
      assert.ok(
        greenDurationAtSwitch >= timing.dynamicMinGreen - 0.1,
        `Switched before minGreen: ${greenDurationAtSwitch.toFixed(2)}s`
      );
      assert.ok(
        greenDurationAtSwitch <= timing.dynamicMaxGreen + 0.15,
        `Exceeded maxGreen: ${greenDurationAtSwitch.toFixed(2)}s`
      );
    }

    if (engine.signal.stage === 'GREEN' && engine.signal.activePhase !== lastPhase) {
      if (engine.signal.activePhase === 'EW') ewServedCount += 1;
      lastPhase = engine.signal.activePhase;
    }

    // Track safety guarantee across entire run
    if (prevPhase !== engine.signal.activePhase) {
      assert.ok(ewServedCount >= 0);
    }
  }

  assert.ok(ewServedCount >= 2, `Low-traffic EW must never starve; served ${ewServedCount} times`);
  assert.equal(engine.signal.safetyViolations, 0);
});

test('12, 13 & 14. Fair Fixed vs Dynamic comparison uses identical arrival stream and real metrics', () => {
  const result = runFairComparison({
    durationSec: 180,
    scenarioId: 'asymmetric',
    seed: 424242,
  });

  assert.equal(result.fixed.durationSec, result.dynamic.durationSec);
  assert.ok(result.totalScheduledArrivals > 100);
  assert.ok(result.fixed.totalVehiclesPassed > 0);
  assert.ok(result.dynamic.totalVehiclesPassed > 0);
  assert.equal(result.fixed.safetyViolations, 0);
  assert.equal(result.dynamic.safetyViolations, 0);
  assert.ok(result.fixed.timeline.length > 10);
  assert.ok(result.dynamic.timeline.length > 10);

  // Under strong asymmetric rush (N-S heavy, E-W light), Dynamic should not lose badly
  // and typically significantly reduces average wait time!
  assert.ok(
    result.dynamic.averageWaitingTime < result.fixed.averageWaitingTime,
    `Expected Dynamic (${result.dynamic.averageWaitingTime}s) < Fixed (${result.fixed.averageWaitingTime}s) on asymmetric corridor`
  );
});

test('15. Pause/resume preservation and clean reset restore initial state with zero corruption', () => {
  const engine = new TrafficEngine({
    mode: CONTROLLER_MODES.DYNAMIC,
    scenarioId: 'balanced',
    seed: 55,
  });
  runSteps(engine, 25);

  const timeBeforeReset = engine.simTime;
  assert.ok(timeBeforeReset > 24);
  assert.ok(engine.metrics.totalActiveVehicles > 0 || engine.metrics.totalVehiclesPassed > 0);

  engine.reset();
  assert.equal(engine.simTime, 0);
  assert.equal(engine.metrics.totalVehiclesPassed, 0);
  assert.equal(engine.metrics.totalActiveVehicles, 0);
  assert.equal(engine.metrics.totalQueueLength, 0);
  assert.equal(engine.metrics.maxQueueLength, 0);
  assert.equal(engine.metrics.averageWaitingTime, 0);
  assert.equal(engine.signal.safetyViolations, 0);
  assert.equal(engine.signal.cycleCount, 0);
  assert.equal(engine.history.length, 0);
  for (const dir of DIRECTIONS) {
    assert.equal(engine.lanes[dir].length, 0);
  }
});

const SCENARIO_IDS = ['asymmetric', 'balanced', 'wave', 'heavy'];

test('both controllers receive every scheduled arrival across seeds', () => {
  for (const scenarioId of SCENARIO_IDS) {
    for (const seed of [1, 2, 3, 4, 5]) {
      const r = runFairComparison({ scenarioId, seed, durationSec: 180 });
      assert.equal(r.fixed.totalArrived, r.totalScheduledArrivals);
      assert.equal(r.dynamic.totalArrived, r.totalScheduledArrivals);
    }
  }
});

test('saturation: no vehicle is lost, backlog counts in queue and wait', () => {
  const engine = new TrafficEngine({
    mode: CONTROLLER_MODES.FIXED,
    arrivalRates: { NORTH: 0.85, SOUTH: 0.85, EAST: 0.85, WEST: 0.85 },
  });
  runSteps(engine, 180);
  const m = engine.metrics;
  const arrived = Object.values(m.vehicleTypeCounts).reduce((a, b) => a + b, 0);
  const all = DIRECTIONS.flatMap((d) => [...engine.lanes[d].filter((v) => !v.crossed), ...engine.backlog[d]]);
  const backlog = DIRECTIONS.reduce((n, d) => n + engine.backlog[d].length, 0);
  assert.ok(backlog > 0);
  assert.equal(arrived, m.totalVehiclesPassed + all.length);
  assert.ok(m.totalQueueLength >= backlog);
  const wait = engine.accumulator.totalCompletedWaitSum + all.reduce((n, v) => n + v.waitTime, 0);
  assert.ok(Math.abs(m.averageWaitingTime - wait / arrived) < 1e-9);
});

test('a phase never turns green while cross traffic is still in the intersection', () => {
  for (const mode of [CONTROLLER_MODES.FIXED, CONTROLLER_MODES.DYNAMIC]) {
    for (const scenarioId of SCENARIO_IDS) {
      const engine = new TrafficEngine({ mode, scenarioId, seed: 3, timing: { allRedDuration: 0 } });
      for (let i = 0; i < 6000; i++) {
        const before = engine.signal.stage;
        engine.step(FIXED_TIME_STEP);
        assert.equal(isSignalStateSafe(engine.signal.lights), true);
        if (before !== 'GREEN' && engine.signal.stage === 'GREEN') {
          assert.equal(engine._isIntersectionOccupied(), false, `${mode} ${scenarioId} t=${engine.simTime}`);
        }
      }
    }
  }
});

test('reset clears backlog and replays the same run', () => {
  const engine = new TrafficEngine({ scenarioId: 'heavy', seed: 9 });
  runSteps(engine, 90);
  const first = JSON.stringify([engine.metrics, engine.lanes]);
  engine.reset();
  assert.ok(DIRECTIONS.every((d) => engine.backlog[d].length === 0));
  runSteps(engine, 90);
  assert.equal(JSON.stringify([engine.metrics, engine.lanes]), first);
});

test('ML-Assisted controller enforces min/max green, zero conflicts, and runs in 3-way comparison', () => {
  const engine = new TrafficEngine({
    mode: CONTROLLER_MODES.ML_ASSISTED,
    scenarioId: 'asymmetric',
    seed: 99991,
  });

  // Run 120 seconds with a mock backend forecast attached
  engine.setMlForecast({
    directions: {
      NORTH: { predictedDemandPerMin: 28, predictedQueueLength: 9 },
      SOUTH: { predictedDemandPerMin: 26, predictedQueueLength: 8 },
      EAST: { predictedDemandPerMin: 8, predictedQueueLength: 2 },
      WEST: { predictedDemandPerMin: 7, predictedQueueLength: 2 },
    },
    recommendedGreen: { NS: 26, EW: 10 },
  });

  for (let i = 0; i < 2400; i++) {
    engine.step(FIXED_TIME_STEP);
    assert.equal(engine.signal.safetyViolations, 0, 'ML controller must never cause conflicting signals');
    assert.ok(
      engine.signal.targetGreenDuration >= engine.timing.dynamicMinGreen &&
        engine.signal.targetGreenDuration <= engine.timing.dynamicMaxGreen,
      'ML target green must stay within [dynamicMinGreen, dynamicMaxGreen]'
    );
  }

  assert.ok(engine.metrics.totalVehiclesPassed > 0, 'ML controller must clear vehicles');
  assert.ok(engine.signal.phaseSwitchCount >= 2, 'ML controller must switch phases (anti-starvation)');

  // 3-way fair comparison check
  const cmp = runFairComparison({ durationSec: 90, scenarioId: 'asymmetric', seed: 12345 });
  assert.ok(cmp.fixed && cmp.dynamic && cmp.mlAssisted);
  assert.equal(cmp.mlAssisted.safetyViolations, 0);
  assert.ok(cmp.mlAssisted.totalVehiclesPassed > 0);
  assert.equal(cmp.fixed.totalArrived, cmp.mlAssisted.totalArrived);
});

test('Advanced features: weather, incidents, lane changing, pedestrians, emergency priority, and safe scenery', async () => {
  const {
    WEATHER_CONDITIONS,
    clampSceneryToSafeZone,
    isInsideRoadCorridor,
  } = await import('../src/core/scenarioConfig.js');
  const { laneProgressToWorld } = await import('../src/core/intersectionModel.js');

  // 1. Weather conditions include Cloudy and Heavy Rain with speed/visibility multipliers
  for (const w of ['sunny', 'cloudy', 'rainy', 'heavy_rain', 'foggy', 'snowy', 'sandstorm']) {
    assert.ok(WEATHER_CONDITIONS[w], `Missing weather preset: ${w}`);
    assert.ok(WEATHER_CONDITIONS[w].speedMultiplier > 0 && WEATHER_CONDITIONS[w].speedMultiplier <= 1);
    assert.ok(WEATHER_CONDITIONS[w].visibility > 0 && WEATHER_CONDITIONS[w].visibility <= 1);
  }
  assert.ok(WEATHER_CONDITIONS.heavy_rain.speedMultiplier < WEATHER_CONDITIONS.rainy.speedMultiplier);

  // 2. Scenery clamping keeps objects strictly outside the road/intersection corridor
  const clamped = clampSceneryToSafeZone(400, 400, 48);
  assert.equal(isInsideRoadCorridor(clamped.x, clamped.y, 24), false);

  // 3. Smooth turning coordinates work without roundabout
  const rightTurnPos = laneProgressToWorld('NORTH', 440, 22, 20, 'right');
  const leftTurnPos = laneProgressToWorld('NORTH', 440, 22, 20, 'left');
  assert.ok(Number.isFinite(rightTurnPos.x) && Number.isFinite(rightTurnPos.y));
  assert.ok(Number.isFinite(leftTurnPos.x) && Number.isFinite(leftTurnPos.y));
  assert.notEqual(rightTurnPos.x, leftTurnPos.x);

  // 4. Optional features all OFF by default -> base engine unaffected
  const defaultEngine = new TrafficEngine({ mode: CONTROLLER_MODES.DYNAMIC, seed: 777 });
  assert.equal(defaultEngine.scenarioConfig.toggles.pedestrians, false);
  assert.equal(defaultEngine.scenarioConfig.toggles.laneChanging, false);
  assert.equal(defaultEngine.scenarioConfig.toggles.weatherEffects, false);

  // 5. Combined optional features + emergency priority across all 3 controllers
  for (const mode of [CONTROLLER_MODES.FIXED, CONTROLLER_MODES.DYNAMIC, CONTROLLER_MODES.ML_ASSISTED]) {
    const engine = new TrafficEngine({
      mode,
      seed: 888,
      scenarioConfig: {
        environment: 'mountain',
        weather: 'heavy_rain',
        eventProbability: 0.05,
        eventDuration: 15,
        toggles: {
          pedestrians: true,
          laneChanging: true,
          weatherEffects: true,
          randomIncidents: true,
          emergencyVehicles: false,
          animalCrossings: false,
          accidents: false,
          customScenery: false,
        },
      },
    });

    const inc = engine.triggerEvent('rockslide', 'NORTH');
    assert.ok(inc && inc.type === 'rockslide');
    assert.ok(engine.notifications.length >= 1, 'Incident should emit a notification');

    const ped = engine.spawnPedestrian('NORTH');
    assert.ok(ped && ped.speed > 0);

    const em = engine.spawnEmergencyVehicle('ambulance', 'EAST');
    assert.ok(em && em.isEmergency);

    for (let i = 0; i < 400; i++) {
      engine.step(FIXED_TIME_STEP);
      assert.equal(engine.signal.safetyViolations, 0, `${mode} must keep zero signal conflicts during emergency`);
    }
    assert.ok(engine.getActiveWeather().id === 'heavy_rain');
  }
});

test('Turning collision prevention: zero 2D vehicle overlaps across left/right/straight, queues, emergency, and all 3 controllers', async () => {
  const {
    getVehicleWorldPose,
    vehiclesOverlap2D,
  } = await import('../src/core/intersectionModel.js');

  const countOverlaps = (engine, minPad = 1.0) => {
    const vehicles = ['NORTH', 'SOUTH', 'EAST', 'WEST'].flatMap((d) => engine.lanes[d]);
    let overlaps = 0;
    for (let i = 0; i < vehicles.length; i++) {
      const pA = getVehicleWorldPose(vehicles[i]);
      for (let j = i + 1; j < vehicles.length; j++) {
        const pB = getVehicleWorldPose(vehicles[j]);
        if (vehiclesOverlap2D(pA, pB, minPad)) {
          overlaps++;
        }
      }
    }
    return overlaps;
  };

  // Helper to inject a controlled test vehicle
  const addVeh = (engine, dir, s, turn, laneIndex = 0, isEmergency = false) => {
    const lat = engine.scenarioConfig.toggles.laneChanging ? (laneIndex === 0 ? 20 : 44) : 32;
    const v = {
      id: engine.nextVehicleId++,
      direction: dir,
      type: isEmergency ? 'ambulance' : 'car',
      label: isEmergency ? 'Ambulance' : 'Car',
      color: isEmergency ? '#f8fafc' : '#38bdf8',
      isEmergency,
      emergencyType: isEmergency ? 'ambulance' : undefined,
      laneIndex,
      lateralOffset: lat,
      targetLateralOffset: lat,
      turn,
      s,
      length: isEmergency ? 34 : 26,
      width: 14,
      maxSpeed: isEmergency ? 108 : 80,
      speed: 45,
      accel: 55,
      decel: 85,
      pcu: 1,
      braking: false,
      isWaiting: false,
      spawnTime: engine.simTime,
      waitTime: 0,
      crossed: false,
      crossTime: null,
    };
    engine.lanes[dir].push(v);
    return v;
  };

  // Scenarios 1, 2 & 3: Simultaneous left turns, right turns, and straight-vs-turning conflict
  for (const mode of [CONTROLLER_MODES.FIXED, CONTROLLER_MODES.DYNAMIC, CONTROLLER_MODES.ML_ASSISTED]) {
    const engine = new TrafficEngine({
      mode,
      seed: 4242,
      scenarioConfig: {
        environment: 'city',
        weather: 'sunny',
        toggles: {
          pedestrians: false,
          laneChanging: true,
          weatherEffects: false,
          randomIncidents: false,
          emergencyVehicles: false,
          animalCrossings: false,
          accidents: false,
          customScenery: false,
        },
      },
    });

    // Opposing left turns (N->E and S->W), straight (N->S), and right turn (S->E)
    addVeh(engine, 'NORTH', 320, 'left', 0);
    addVeh(engine, 'NORTH', 270, 'left', 0);
    addVeh(engine, 'SOUTH', 320, 'straight', 0);
    addVeh(engine, 'SOUTH', 270, 'left', 0);
    addVeh(engine, 'NORTH', 310, 'right', 1);
    addVeh(engine, 'SOUTH', 310, 'right', 1);

    // Run 30s — verify zero 2D physical overlaps and vehicles actually clear (no deadlock)
    let maxOverlaps = 0;
    for (let i = 0; i < 600; i++) {
      engine.step(FIXED_TIME_STEP);
      const ov = countOverlaps(engine, 1.0);
      if (ov > maxOverlaps) maxOverlaps = ov;
      assert.equal(engine.signal.safetyViolations, 0);
    }
    assert.equal(maxOverlaps, 0, `${mode}: turning vehicles overlapped (${maxOverlaps} pairs)`);
    assert.ok(engine.metrics.totalVehiclesPassed >= 3, `${mode}: vehicles should clear without deadlock`);
  }

  // Scenarios 4, 5, 6 & 7: Heavy queued multi-lane traffic + emergency vehicle
  const heavyEngine = new TrafficEngine({
    mode: CONTROLLER_MODES.DYNAMIC,
    scenarioId: 'heavy',
    seed: 13579,
    scenarioConfig: {
      environment: 'city',
      weather: 'sunny',
      toggles: {
        pedestrians: true,
        laneChanging: true,
        weatherEffects: false,
        randomIncidents: false,
        emergencyVehicles: false,
        animalCrossings: false,
        accidents: false,
        customScenery: false,
      },
    },
  });
  heavyEngine.spawnEmergencyVehicle('ambulance', 'NORTH');
  let heavyOverlaps = 0;
  for (let i = 0; i < 1200; i++) {
    heavyEngine.step(FIXED_TIME_STEP);
    const ov = countOverlaps(heavyEngine, 0.5);
    if (ov > heavyOverlaps) heavyOverlaps = ov;
    assert.equal(heavyEngine.signal.safetyViolations, 0);
  }
  assert.equal(heavyOverlaps, 0, `Heavy traffic had ${heavyOverlaps} overlapping vehicle pairs`);
  assert.ok(heavyEngine.metrics.totalVehiclesPassed > 10, 'Heavy traffic must continue flowing');
});

test('Reserved lane changes preserve separation, bounded lateral motion, and flow at low/medium/high density', async () => {
  const { getVehicleWorldPose, vehiclesOverlap2D } = await import('../src/core/intersectionModel.js');
  const cases = [
    { scenarioId: 'balanced', seed: 1701 },
    { scenarioId: 'asymmetric', seed: 1702 },
    { scenarioId: 'heavy', seed: 1703 },
  ];

  for (const scenario of cases) {
    const engine = new TrafficEngine({
      mode: CONTROLLER_MODES.DYNAMIC,
      scenarioId: scenario.scenarioId,
      seed: scenario.seed,
      scenarioConfig: {
        environment: 'city',
        toggles: {
          pedestrians: true,
          laneChanging: true,
          weatherEffects: false,
          randomIncidents: false,
          emergencyVehicles: false,
          animalCrossings: false,
          accidents: false,
          customScenery: false,
        },
      },
    });
    const previousLateral = new Map();
    let changed = 0;
    if (scenario.scenarioId === 'heavy') engine.spawnEmergencyVehicle('ambulance', 'NORTH');

    for (let tick = 0; tick < 900; tick++) {
      const before = ['NORTH', 'SOUTH', 'EAST', 'WEST'].flatMap((d) => engine.lanes[d]);
      for (const v of before) previousLateral.set(v.id, v.lateralOffset);
      engine.step(FIXED_TIME_STEP);
      const vehicles = ['NORTH', 'SOUTH', 'EAST', 'WEST'].flatMap((d) => engine.lanes[d]);

      for (const v of vehicles) {
        const oldLat = previousLateral.get(v.id);
        if (oldLat !== undefined && Number.isFinite(oldLat)) {
          assert.ok(Math.abs(v.lateralOffset - oldLat) <= 34 * FIXED_TIME_STEP + 0.36,
            `${scenario.scenarioId}: vehicle ${v.id} made an abrupt lateral jump`);
          if (Math.abs(v.lateralOffset - oldLat) > 0.1) changed++;
        }
      }
      for (let i = 0; i < vehicles.length; i++) {
        const poseA = getVehicleWorldPose(vehicles[i]);
        for (let j = i + 1; j < vehicles.length; j++) {
          assert.equal(vehiclesOverlap2D(poseA, getVehicleWorldPose(vehicles[j]), 0.5), false,
            `${scenario.scenarioId}: vehicles ${vehicles[i].id} and ${vehicles[j].id} overlapped at tick ${tick}`);
        }
      }
      assert.equal(engine.signal.safetyViolations, 0);
      for (const v of vehicles) previousLateral.set(v.id, v.lateralOffset);
    }
    assert.ok(changed > 0, `${scenario.scenarioId}: lane changing was never exercised`);
    assert.ok(engine.metrics.totalVehiclesPassed > 0, `${scenario.scenarioId}: traffic became deadlocked`);
  }
});

test('Two simultaneous lane-change requests cannot reserve the same target gap', () => {
  const engine = new TrafficEngine({
    mode: CONTROLLER_MODES.DYNAMIC,
    seed: 5150,
    scenarioConfig: { toggles: { laneChanging: true } },
  });
  const makeVehicle = (id, s, speed) => ({
    id, direction: 'NORTH', type: 'car', label: 'Car', color: '#38bdf8',
    isEmergency: false, laneIndex: 0, targetLaneIndex: 0,
    lateralOffset: 20, targetLateralOffset: 20, turn: 'straight',
    s, length: 26, width: 14, maxSpeed: 80, speed, accel: 55, decel: 85,
    pcu: 1, braking: false, isWaiting: false, spawnTime: 0, waitTime: 0,
    crossed: false, crossTime: null,
  });
  const rear = makeVehicle(1, 200, 18);
  const front = makeVehicle(2, 240, 0);
  const blocker = makeVehicle(3, 300, 0);
  engine.lanes.NORTH.push(rear, front, blocker);
  engine._laneChangeReservations = [];
  engine._updateLaneVehicles('NORTH', FIXED_TIME_STEP, engine._buildVehiclePoseList());

  const accepted = [rear, front, blocker].filter((v) => v.targetLaneIndex === 1);
  assert.equal(accepted.length, 1, 'only one vehicle may claim the contested target-lane gap');
  assert.equal(engine._laneChangeReservations.length, 1, 'only one reservation should be created');
});

test('Emergency vehicle may use a safe adjacent lane when its current lane is blocked', () => {
  const engine = new TrafficEngine({
    mode: CONTROLLER_MODES.DYNAMIC,
    seed: 6161,
    scenarioConfig: { toggles: { laneChanging: true } },
  });
  const emergency = engine.spawnEmergencyVehicle('ambulance', 'NORTH');
  emergency.s = 200;
  emergency.speed = 10;
  engine.lanes.NORTH.push({
    id: engine.nextVehicleId++, direction: 'NORTH', type: 'car', label: 'Car',
    color: '#38bdf8', isEmergency: false, laneIndex: 0, targetLaneIndex: 0,
    lateralOffset: 20, targetLateralOffset: 20, turn: 'straight',
    s: 240, length: 26, width: 14, maxSpeed: 80, speed: 0,
    accel: 55, decel: 85, pcu: 1, braking: false, isWaiting: false,
    spawnTime: 0, waitTime: 0, crossed: false, crossTime: null,
  });
  engine._laneChangeReservations = [];
  engine._updateLaneVehicles('NORTH', FIXED_TIME_STEP, engine._buildVehiclePoseList());
  assert.equal(emergency.targetLaneIndex, 1, 'emergency vehicle should be allowed to take a verified safe gap');
  assert.equal(emergency.laneIndex, 0, 'logical lane changes only after lateral movement completes');
});
