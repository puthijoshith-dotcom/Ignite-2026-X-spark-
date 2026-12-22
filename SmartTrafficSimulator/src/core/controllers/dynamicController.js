import { OPPOSING_PHASE, PHASE_DIRECTIONS } from '../constants.js';
import {
  advanceTransitionStage,
  beginYellowTransition,
  enforceSignalSafety,
  sanitizeTiming,
} from './signalController.js';

/**
 * Transparent rule-based Dynamic Traffic Optimization Controller.
 *
 * Weighted demand score per phase (normalized to [0, 1+]):
 *   Score = 0.35 * QueueNorm + 0.20 * DensityNorm + 0.30 * WaitNorm + 0.15 * ArrivalNorm
 *
 * Hard constraints enforced on every step:
 *   1. No conflicting green or yellow signals (via signalController safety guard).
 *   2. Minimum green duration strictly respected before switching.
 *   3. Maximum green duration strictly respected.
 *   4. Anti-starvation rule forces service if opposing phase waits >= starvationThreshold.
 *   5. Safe yellow and all-red clearance transitions on every phase switch.
 */
export const DYNAMIC_WEIGHTS = {
  queue: 0.35,
  density: 0.20,
  wait: 0.30,
  arrival: 0.15,
};

function computePhaseDemand(phase, directionStats) {
  const dirs = PHASE_DIRECTIONS[phase];
  const queue = dirs.reduce((sum, d) => sum + directionStats[d].queueLength, 0);
  const queuePcu = dirs.reduce((sum, d) => sum + directionStats[d].queuePcu, 0);
  const density = dirs.reduce((sum, d) => sum + directionStats[d].density, 0) / dirs.length;
  const waitingCount = dirs.reduce((sum, d) => sum + directionStats[d].waitingCount, 0);
  const weightedWaitSum = dirs.reduce(
    (sum, d) => sum + directionStats[d].avgWaitingTime * directionStats[d].waitingCount,
    0
  );
  const avgWait = waitingCount > 0 ? weightedWaitSum / waitingCount : 0;
  const maxWait = Math.max(...dirs.map((d) => directionStats[d].maxCurrentWait));
  const arrivalRate = dirs.reduce((sum, d) => sum + directionStats[d].arrivalRate, 0);
  const approachingCount = dirs.reduce((sum, d) => sum + directionStats[d].approachCount, 0);

  // Normalized component scores (0..1+)
  const queueNorm = Math.min(1.5, queue / 12);
  const densityNorm = Math.min(1.5, density / 0.65);
  const waitNorm = Math.min(1.5, avgWait / 25);
  const arrivalNorm = Math.min(1.5, arrivalRate / 0.8);

  const score =
    DYNAMIC_WEIGHTS.queue * queueNorm +
    DYNAMIC_WEIGHTS.density * densityNorm +
    DYNAMIC_WEIGHTS.wait * waitNorm +
    DYNAMIC_WEIGHTS.arrival * arrivalNorm;

  return {
    queue,
    waitingCount,
    queuePcu,
    density,
    avgWait,
    maxWait,
    arrivalRate,
    approachingCount,
    score: Number(score.toFixed(3)),
  };
}

/**
 * Computes optimal bounded green duration for a phase entering GREEN.
 * Blends queue-clearance physics (PCU * headway) with overall demand score.
 */
export function calculateDynamicGreenDuration(phaseDemand, opposingDemand, timing) {
  const { dynamicMinGreen, dynamicMaxGreen } = timing;
  const clearanceEstimate = 3.5 + phaseDemand.queuePcu * 2.1 + phaseDemand.arrivalRate * 4.5;
  const totalScore = phaseDemand.score + opposingDemand.score;
  const demandShare = totalScore > 0.05 ? phaseDemand.score / totalScore : 0.5;
  const span = dynamicMaxGreen - dynamicMinGreen;
  const scoreBased = dynamicMinGreen + span * Math.min(1, Math.max(0, (demandShare - 0.15) / 0.7));

  const raw = 0.55 * clearanceEstimate + 0.45 * scoreBased;
  return Math.round(Math.max(dynamicMinGreen, Math.min(dynamicMaxGreen, raw)));
}

export function stepDynamicController(signal, dt, directionStats, rawTiming) {
  const timing = sanitizeTiming(rawTiming);

  const nsDemand = computePhaseDemand('NS', directionStats);
  const ewDemand = computePhaseDemand('EW', directionStats);
  const demandByPhase = { NS: nsDemand, EW: ewDemand };
  const scores = { NS: nsDemand.score, EW: ewDemand.score };
  const breakdown = { NS: nsDemand, EW: ewDemand };

  // Advance YELLOW / ALL_RED transitions cleanly
  if (signal.stage !== 'GREEN') {
    const nextSignal = advanceTransitionStage(signal, dt, timing, (newPhase, timeSinceServed) => {
      const opp = OPPOSING_PHASE[newPhase];
      const targetGreen = calculateDynamicGreenDuration(demandByPhase[newPhase], demandByPhase[opp], timing);
      const label = newPhase === 'NS' ? 'North–South' : 'East–West';
      const reason =
        timeSinceServed[newPhase] >= timing.starvationThreshold * 0.9
          ? `Anti-starvation service: ${label} allocated ${targetGreen}s`
          : `${label} priority (score ${demandByPhase[newPhase].score.toFixed(2)} vs ${demandByPhase[opp].score.toFixed(2)}) — ${targetGreen}s`;
      return {
        targetGreenDuration: targetGreen,
        reason,
        scores,
        breakdown,
      };
    });
    return {
      ...nextSignal,
      lastScores: scores,
      lastBreakdown: breakdown,
    };
  }

  const active = signal.activePhase;
  const opposing = OPPOSING_PHASE[active];
  const activeDemand = demandByPhase[active];
  const oppDemand = demandByPhase[opposing];
  const elapsed = signal.elapsedInStage + dt;

  const timeSinceServed = {
    ...signal.timeSinceServed,
    [active]: 0,
    [opposing]: signal.timeSinceServed[opposing] + dt,
  };

  const activeLabel = active === 'NS' ? 'North–South' : 'East–West';
  const oppLabel = opposing === 'NS' ? 'North–South' : 'East–West';

  const updated = {
    ...signal,
    elapsedInStage: elapsed,
    timeSinceServed,
    lastScores: scores,
    lastBreakdown: breakdown,
  };

  // Rule 1: Respect minimum green time strictly
  if (elapsed < timing.dynamicMinGreen) {
    return enforceSignalSafety({
      ...updated,
      decisionReason: `Holding ${activeLabel} (min green ${elapsed.toFixed(1)}/${timing.dynamicMinGreen}s)`,
    });
  }

  // Rule 2: Respect maximum green time strictly
  if (elapsed >= timing.dynamicMaxGreen) {
    return beginYellowTransition(
      updated,
      `Max green reached (${timing.dynamicMaxGreen}s) — switching to ${oppLabel}`
    );
  }

  // Rule 3: Anti-starvation protection for opposing phase
  const oppStarved =
    timeSinceServed[opposing] >= timing.starvationThreshold ||
    oppDemand.maxWait >= timing.starvationThreshold;
  if (oppStarved && (oppDemand.waitingCount > 0 || oppDemand.approachingCount > 0)) {
    return beginYellowTransition(
      updated,
      `Anti-starvation limit (${timing.starvationThreshold}s) — yielding to ${oppLabel}`
    );
  }

  // Rule 4: Early gap-out when active direction is empty and opposing traffic is waiting
  if (activeDemand.approachingCount === 0 && (oppDemand.waitingCount > 0 || oppDemand.approachingCount > 0)) {
    return beginYellowTransition(
      updated,
      `${activeLabel} cleared early — yielding to waiting ${oppLabel} traffic`
    );
  }

  // Rule 5: Re-evaluate dynamically after target green duration
  if (elapsed >= updated.targetGreenDuration) {
    // Allow brief green extension if active demand still dominates and opposing isn't starving
    const strongActiveDominance =
      activeDemand.queue > 0 &&
      activeDemand.score > oppDemand.score * 1.25 &&
      timeSinceServed[opposing] < timing.starvationThreshold * 0.85;

    if (strongActiveDominance && updated.targetGreenDuration < timing.dynamicMaxGreen) {
      const extendedTarget = Math.min(timing.dynamicMaxGreen, updated.targetGreenDuration + 3);
      return enforceSignalSafety({
        ...updated,
        targetGreenDuration: extendedTarget,
        decisionReason: `Extending ${activeLabel} to ${extendedTarget}s (demand ${activeDemand.score.toFixed(2)} > ${oppDemand.score.toFixed(2)})`,
      });
    }

    if (oppDemand.waitingCount > 0 || oppDemand.approachingCount > 0 || activeDemand.approachingCount === 0) {
      return beginYellowTransition(
        updated,
        `${activeLabel} target met — switching to ${oppLabel} (${oppDemand.queue} queued)`
      );
    }
  }

  // Rule 6: Mid-phase preemption if opposing demand surges well above active light traffic
  if (
    activeDemand.queue === 0 &&
    oppDemand.queue >= 3 &&
    oppDemand.score > activeDemand.score * 1.6
  ) {
    return beginYellowTransition(
      updated,
      `Demand surge on ${oppLabel} (${oppDemand.queue} queued) — reallocating green`
    );
  }

  return enforceSignalSafety({
    ...updated,
    decisionReason: `Adaptive ${activeLabel} (${elapsed.toFixed(1)}/${updated.targetGreenDuration}s, score ${activeDemand.score.toFixed(2)} vs ${oppDemand.score.toFixed(2)})`,
  });
}
