import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CONTROLLER_MODES,
  DEFAULT_SCENARIO_ID,
  DEFAULT_TIMING,
  FIXED_TIME_STEP,
  SIM_STATUS,
} from '../core/constants.js';
import { TrafficEngine } from '../core/trafficEngine.js';

/**
 * Manages the headless TrafficEngine lifecycle inside React.
 * Uses a fixed-timestep accumulator so physics remain independent of
 * browser refresh rate, prevents duplicate requestAnimationFrame loops,
 * and cleans up cleanly on unmount.
 */
export function useSimulation() {
  const engineRef = useRef(null);
  if (!engineRef.current) {
    engineRef.current = new TrafficEngine({
      mode: CONTROLLER_MODES.DYNAMIC,
      scenarioId: DEFAULT_SCENARIO_ID,
      timing: DEFAULT_TIMING,
    });
  }

  const [status, setStatus] = useState(SIM_STATUS.IDLE);
  const [speed, setSpeed] = useState(1);
  const [snapshot, setSnapshot] = useState(() => engineRef.current.getSnapshot());

  const statusRef = useRef(status);
  const speedRef = useRef(speed);
  const rafIdRef = useRef(null);
  const lastFrameTimeRef = useRef(null);
  const accumulatorRef = useRef(0);
  const lastUiSyncRef = useRef(0);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  useEffect(() => {
    speedRef.current = speed;
  }, [speed]);

  const stopLoop = useCallback(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    lastFrameTimeRef.current = null;
  }, []);

  const syncSnapshot = useCallback(() => {
    if (engineRef.current) {
      setSnapshot(engineRef.current.getSnapshot());
    }
  }, []);

  useEffect(() => {
    if (status !== SIM_STATUS.RUNNING) {
      stopLoop();
      return undefined;
    }

    let cancelled = false;
    lastFrameTimeRef.current = performance.now();
    lastUiSyncRef.current = lastFrameTimeRef.current;

    const tick = (now) => {
      if (cancelled || statusRef.current !== SIM_STATUS.RUNNING) return;

      const rawDt = Math.min(0.1, Math.max(0, (now - (lastFrameTimeRef.current ?? now)) / 1000));
      lastFrameTimeRef.current = now;

      accumulatorRef.current += rawDt * speedRef.current;

      // Guard against runaway catch-up on tab switch
      const maxStepsPerFrame = 12;
      let steps = 0;
      while (accumulatorRef.current >= FIXED_TIME_STEP && steps < maxStepsPerFrame) {
        engineRef.current.step(FIXED_TIME_STEP);
        accumulatorRef.current -= FIXED_TIME_STEP;
        steps += 1;
      }
      if (steps === maxStepsPerFrame) {
        accumulatorRef.current = 0;
      }

      // Throttle React state updates to ~15 Hz while canvas can read engineRef smoothly
      if (now - lastUiSyncRef.current >= 65) {
        lastUiSyncRef.current = now;
        syncSnapshot();
      }

      rafIdRef.current = requestAnimationFrame(tick);
    };

    rafIdRef.current = requestAnimationFrame(tick);

    return () => {
      cancelled = true;
      stopLoop();
    };
  }, [status, stopLoop, syncSnapshot]);

  const start = useCallback(() => {
    accumulatorRef.current = 0;
    setStatus(SIM_STATUS.RUNNING);
  }, []);

  const pause = useCallback(() => {
    setStatus(SIM_STATUS.PAUSED);
    syncSnapshot();
  }, [syncSnapshot]);

  const resume = useCallback(() => {
    accumulatorRef.current = 0;
    lastFrameTimeRef.current = performance.now();
    setStatus(SIM_STATUS.RUNNING);
  }, []);

  const reset = useCallback(() => {
    stopLoop();
    accumulatorRef.current = 0;
    engineRef.current.reset();
    setStatus(SIM_STATUS.IDLE);
    syncSnapshot();
  }, [stopLoop, syncSnapshot]);

  const setMode = useCallback(
    (mode) => {
      engineRef.current.setMode(mode);
      syncSnapshot();
    },
    [syncSnapshot]
  );

  const setScenario = useCallback(
    (scenarioId) => {
      engineRef.current.setScenario(scenarioId);
      syncSnapshot();
    },
    [syncSnapshot]
  );

  const setTiming = useCallback(
    (partialTiming) => {
      engineRef.current.setTiming(partialTiming);
      syncSnapshot();
    },
    [syncSnapshot]
  );

  const setArrivalRate = useCallback(
    (direction, rate) => {
      engineRef.current.setArrivalRates({ [direction]: rate });
      syncSnapshot();
    },
    [syncSnapshot]
  );

  const setScenarioConfig = useCallback(
    (partial) => {
      engineRef.current.setScenarioConfig(partial);
      syncSnapshot();
    },
    [syncSnapshot]
  );

  const triggerEvent = useCallback(
    (typeId = null, direction = null) => {
      const incident = engineRef.current.triggerEvent(typeId, direction);
      syncSnapshot();
      return incident;
    },
    [syncSnapshot]
  );

  const clearIncidents = useCallback(() => {
    engineRef.current.clearIncidents();
    syncSnapshot();
  }, [syncSnapshot]);

  const spawnEmergencyVehicle = useCallback(
    (typeId = 'ambulance', direction = null) => {
      const veh = engineRef.current.spawnEmergencyVehicle(typeId, direction);
      syncSnapshot();
      return veh;
    },
    [syncSnapshot]
  );

  const spawnPedestrian = useCallback(
    (direction = null) => {
      const ped = engineRef.current.spawnPedestrian(direction);
      syncSnapshot();
      return ped;
    },
    [syncSnapshot]
  );

  const dismissNotification = useCallback(
    (id) => {
      engineRef.current.dismissNotification(id);
      syncSnapshot();
    },
    [syncSnapshot]
  );

  return {
    engineRef,
    status,
    speed,
    setSpeed,
    snapshot,
    start,
    pause,
    resume,
    reset,
    setMode,
    setScenario,
    setTiming,
    setArrivalRate,
    setScenarioConfig,
    triggerEvent,
    clearIncidents,
    spawnEmergencyVehicle,
    spawnPedestrian,
    dismissNotification,
  };
}
