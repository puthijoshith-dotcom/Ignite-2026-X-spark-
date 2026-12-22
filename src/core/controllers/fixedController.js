import {
  advanceTransitionStage,
  beginYellowTransition,
  enforceSignalSafety,
  sanitizeTiming,
} from './signalController.js';

/**
 * Conventional Fixed-Time Signal Controller (Baseline).
 * Cycles strictly: NS GREEN -> NS YELLOW -> ALL_RED -> EW GREEN -> EW YELLOW -> ALL_RED -> repeat.
 */
export function stepFixedController(signal, dt, rawTiming) {
  const timing = sanitizeTiming(rawTiming);

  if (signal.stage !== 'GREEN') {
    return advanceTransitionStage(signal, dt, timing, (newPhase) => ({
      targetGreenDuration: timing.fixedGreenDuration,
      reason: `Fixed cycle: ${newPhase === 'NS' ? 'North–South' : 'East–West'} for ${timing.fixedGreenDuration}s`,
    }));
  }

  const elapsed = signal.elapsedInStage + dt;
  const opposing = signal.activePhase === 'NS' ? 'EW' : 'NS';
  const timeSinceServed = {
    ...signal.timeSinceServed,
    [signal.activePhase]: 0,
    [opposing]: signal.timeSinceServed[opposing] + dt,
  };

  if (elapsed >= timing.fixedGreenDuration) {
    return beginYellowTransition(
      {
        ...signal,
        elapsedInStage: elapsed,
        targetGreenDuration: timing.fixedGreenDuration,
        timeSinceServed,
      },
      `Fixed green complete (${timing.fixedGreenDuration}s) — clearing ${signal.activePhase === 'NS' ? 'North–South' : 'East–West'}`
    );
  }

  return enforceSignalSafety({
    ...signal,
    elapsedInStage: elapsed,
    targetGreenDuration: timing.fixedGreenDuration,
    timeSinceServed,
    decisionReason: `Fixed cycle: ${signal.activePhase === 'NS' ? 'North–South' : 'East–West'} (${(
      timing.fixedGreenDuration - elapsed
    ).toFixed(1)}s left)`,
  });
}
