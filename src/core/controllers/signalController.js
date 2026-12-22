import { DEFAULT_TIMING, OPPOSING_PHASE, PHASES } from '../constants.js';
import { buildLightsForPhase, isSignalStateSafe } from '../intersectionModel.js';

/**
 * Shared signal controller safety guard and state initializer.
 * Enforces:
 * - Conflicting directions never receive green or yellow simultaneously.
 * - Valid yellow and all-red clearance transitions.
 * - Safe phase timing bounds.
 */
export function sanitizeTiming(timing = {}) {
  const yellowDuration = Math.max(1.5, Math.min(8, Number(timing.yellowDuration ?? DEFAULT_TIMING.yellowDuration)));
  const allRedDuration = Math.max(0.5, Math.min(4, Number(timing.allRedDuration ?? DEFAULT_TIMING.allRedDuration)));
  const fixedGreenDuration = Math.max(5, Math.min(90, Number(timing.fixedGreenDuration ?? DEFAULT_TIMING.fixedGreenDuration)));
  const dynamicMinGreen = Math.max(5, Math.min(30, Number(timing.dynamicMinGreen ?? DEFAULT_TIMING.dynamicMinGreen)));
  const dynamicMaxGreen = Math.max(
    dynamicMinGreen + 2,
    Math.min(90, Number(timing.dynamicMaxGreen ?? DEFAULT_TIMING.dynamicMaxGreen))
  );
  const starvationThreshold = Math.max(
    dynamicMinGreen + yellowDuration + allRedDuration + 2,
    Math.min(120, Number(timing.starvationThreshold ?? DEFAULT_TIMING.starvationThreshold))
  );

  return {
    fixedGreenDuration,
    yellowDuration,
    allRedDuration,
    dynamicMinGreen,
    dynamicMaxGreen,
    starvationThreshold,
  };
}

export function createInitialSignalState(mode, timing = {}) {
  const safeTiming = sanitizeTiming(timing);
  const targetGreen = mode === 'FIXED' ? safeTiming.fixedGreenDuration : safeTiming.dynamicMinGreen;
  return {
    activePhase: PHASES.NS,
    stage: 'GREEN', // 'GREEN' | 'YELLOW' | 'ALL_RED'
    nextPhase: PHASES.EW,
    elapsedInStage: 0,
    targetGreenDuration: targetGreen,
    cycleCount: 0,
    phaseSwitchCount: 0,
    timeSinceServed: {
      NS: 0,
      EW: 0,
    },
    lights: buildLightsForPhase(PHASES.NS, 'GREEN'),
    safetyViolations: 0,
    decisionReason: mode === 'FIXED' ? 'Fixed cycle started on North–South' : 'Initial North–South green phase',
    lastScores: { NS: 0, EW: 0 },
    lastBreakdown: {
      NS: { queue: 0, density: 0, avgWait: 0, arrivalRate: 0, score: 0 },
      EW: { queue: 0, density: 0, avgWait: 0, arrivalRate: 0, score: 0 },
    },
  };
}

/**
 * Transitions from GREEN to YELLOW safely (never directly GREEN -> opposing GREEN).
 */
export function beginYellowTransition(signal, reason) {
  if (signal.stage !== 'GREEN') return signal;
  const nextPhase = OPPOSING_PHASE[signal.activePhase];
  return enforceSignalSafety({
    ...signal,
    stage: 'YELLOW',
    nextPhase,
    elapsedInStage: 0,
    lights: buildLightsForPhase(signal.activePhase, 'YELLOW'),
    decisionReason: reason,
  });
}

/**
 * Advances YELLOW -> ALL_RED -> next GREEN deterministically.
 */
export function advanceTransitionStage(signal, dt, safeTiming, onEnterGreen) {
  const elapsed = signal.elapsedInStage + dt;
  const timeSinceServed = {
    NS: signal.activePhase === PHASES.NS && signal.stage === 'GREEN' ? 0 : signal.timeSinceServed.NS + dt,
    EW: signal.activePhase === PHASES.EW && signal.stage === 'GREEN' ? 0 : signal.timeSinceServed.EW + dt,
  };

  if (signal.stage === 'YELLOW') {
    if (elapsed >= safeTiming.yellowDuration) {
      if (safeTiming.allRedDuration > 0) {
        return enforceSignalSafety({
          ...signal,
          stage: 'ALL_RED',
          elapsedInStage: 0,
          timeSinceServed,
          lights: buildLightsForPhase(null, 'ALL_RED'),
          decisionReason: `All-red clearance before ${signal.nextPhase === 'NS' ? 'North–South' : 'East–West'}`,
        });
      }
      return finalizeGreenSwitch(signal, timeSinceServed, onEnterGreen);
    }
    return enforceSignalSafety({
      ...signal,
      elapsedInStage: elapsed,
      timeSinceServed,
      lights: buildLightsForPhase(signal.activePhase, 'YELLOW'),
    });
  }

  if (signal.stage === 'ALL_RED') {
    if (elapsed >= safeTiming.allRedDuration) {
      return finalizeGreenSwitch(signal, timeSinceServed, onEnterGreen);
    }
    return enforceSignalSafety({
      ...signal,
      elapsedInStage: elapsed,
      timeSinceServed,
      lights: buildLightsForPhase(null, 'ALL_RED'),
    });
  }

  return signal;
}

function finalizeGreenSwitch(signal, timeSinceServed, onEnterGreen) {
  const newPhase = signal.nextPhase || OPPOSING_PHASE[signal.activePhase];
  const decision = onEnterGreen ? onEnterGreen(newPhase, timeSinceServed) : {};
  const nextCycleCount = newPhase === PHASES.NS ? signal.cycleCount + 1 : signal.cycleCount;

  return enforceSignalSafety({
    ...signal,
    activePhase: newPhase,
    stage: 'GREEN',
    nextPhase: OPPOSING_PHASE[newPhase],
    elapsedInStage: 0,
    targetGreenDuration: decision.targetGreenDuration ?? signal.targetGreenDuration,
    cycleCount: nextCycleCount,
    phaseSwitchCount: signal.phaseSwitchCount + 1,
    timeSinceServed: {
      ...timeSinceServed,
      [newPhase]: 0,
    },
    lights: buildLightsForPhase(newPhase, 'GREEN'),
    decisionReason: decision.reason ?? `Serving ${newPhase === 'NS' ? 'North–South' : 'East–West'}`,
    lastScores: decision.scores ?? signal.lastScores,
    lastBreakdown: decision.breakdown ?? signal.lastBreakdown,
  });
}

/**
 * Safety assertion: if any conflicting lights are non-RED, immediately force ALL_RED.
 */
export function enforceSignalSafety(signal) {
  if (isSignalStateSafe(signal.lights)) {
    return signal;
  }
  return {
    ...signal,
    stage: 'ALL_RED',
    lights: buildLightsForPhase(null, 'ALL_RED'),
    safetyViolations: (signal.safetyViolations || 0) + 1,
    decisionReason: 'Safety interlock triggered: forced All-Red',
  };
}
