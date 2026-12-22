import { OPPOSING_PHASE, PHASE_DIRECTIONS } from '../constants.js';
import {
  advanceTransitionStage,
  beginYellowTransition,
  enforceSignalSafety,
  sanitizeTiming,
} from './signalController.js';

/**
 * ML-Assisted Adaptive Signal Controller.
 *
 * Combines live intersection telemetry (queue, density, wait, arrival rate)
 * with forward-looking demand & queue predictions from the Ridge Regression model
 * (or a deterministic local trend estimate when running offline/headless).
 *
 * Hard safety & fairness constraints enforced on every step:
 *   1. No conflicting green or yellow signals (via enforceSignalSafety).
 *   2. Minimum green duration strictly respected.
 *   3. Maximum green duration strictly respected.
 *   4. Anti-starvation rule forces switch after starvationThreshold seconds.
 *   5. Safe yellow and all-red clearance transitions on every phase switch.
 */
function computeForecastAugmentedDemand(phase, directionStats, mlForecast) {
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

  // Predicted queue & demand (use backend ML forecast when available, else local lookahead)
  let predictedQueue = 0;
  let predictedDemandPerMin = 0;
  let forecastSource = 'ml_backend';

  const hasBackendDirs =
    mlForecast &&
    mlForecast.directions &&
    dirs.every((d) => mlForecast.directions[d] !== undefined);

  if (hasBackendDirs) {
    predictedQueue = dirs.reduce(
      (sum, d) => sum + Number(mlForecast.directions[d].predictedQueueLength ?? 0),
      0
    );
    predictedDemandPerMin = dirs.reduce(
      (sum, d) => sum + Number(mlForecast.directions[d].predictedDemandPerMin ?? 0),
      0
    );
  } else {
    forecastSource = 'local_trend';
    // 15s forward arrival trend projection using live arrival rate & density
    predictedDemandPerMin = arrivalRate * 60;
    predictedQueue = queue + arrivalRate * 6.5;
  }

  const queueNorm = Math.min(1.5, queue / 12);
  const densityNorm = Math.min(1.5, density / 0.65);
  const waitNorm = Math.min(1.5, avgWait / 25);
  const arrivalNorm = Math.min(1.5, arrivalRate / 0.8);
  const liveScore = 0.35 * queueNorm + 0.2 * densityNorm + 0.3 * waitNorm + 0.15 * arrivalNorm;

  const predQueueNorm = Math.min(1.5, predictedQueue / 14);
  const predDemandNorm = Math.min(1.5, predictedDemandPerMin / 48);
  const predictedScore = 0.6 * predQueueNorm + 0.4 * predDemandNorm;

  // Blend 60% live reality + 40% ML forward prediction
  const score = Number((0.6 * liveScore + 0.4 * predictedScore).toFixed(3));

  return {
    queue,
    waitingCount,
    queuePcu,
    density,
    avgWait,
    maxWait,
    arrivalRate,
    approachingCount,
    predictedQueue: Number(predictedQueue.toFixed(1)),
    predictedDemandPerMin: Number(predictedDemandPerMin.toFixed(1)),
    forecastSource,
    score,
  };
}

export function calculateMlGreenDuration(phaseDemand, opposingDemand, timing, phase, mlForecast) {
  const { dynamicMinGreen, dynamicMaxGreen } = timing;
  const clearanceEstimate =
    3.5 + phaseDemand.queuePcu * 1.9 + (phaseDemand.predictedQueue * 0.9) + phaseDemand.arrivalRate * 4.0;
  const totalScore = phaseDemand.score + opposingDemand.score;
  const demandShare = totalScore > 0.05 ? phaseDemand.score / totalScore : 0.5;
  const span = dynamicMaxGreen - dynamicMinGreen;
  const scoreBased = dynamicMinGreen + span * Math.min(1, Math.max(0, (demandShare - 0.15) / 0.7));

  let blended = 0.5 * clearanceEstimate + 0.5 * scoreBased;

  const backendRec = mlForecast?.recommendedGreen?.[phase];
  if (Number.isFinite(Number(backendRec))) {
    blended = 0.55 * blended + 0.45 * Number(backendRec);
  }

  return Math.round(Math.max(dynamicMinGreen, Math.min(dynamicMaxGreen, blended)));
}

export function stepMlAssistedController(signal, dt, directionStats, rawTiming, mlForecast = null) {
  const timing = sanitizeTiming(rawTiming);

  const nsDemand = computeForecastAugmentedDemand('NS', directionStats, mlForecast);
  const ewDemand = computeForecastAugmentedDemand('EW', directionStats, mlForecast);
  const demandByPhase = { NS: nsDemand, EW: ewDemand };
  const scores = { NS: nsDemand.score, EW: ewDemand.score };
  const breakdown = { NS: nsDemand, EW: ewDemand };

  if (signal.stage !== 'GREEN') {
    const nextSignal = advanceTransitionStage(signal, dt, timing, (newPhase, timeSinceServed) => {
      const opp = OPPOSING_PHASE[newPhase];
      const targetGreen = calculateMlGreenDuration(
        demandByPhase[newPhase],
        demandByPhase[opp],
        timing,
        newPhase,
        mlForecast
      );
      const label = newPhase === 'NS' ? 'North–South' : 'East–West';
      const srcTag = demandByPhase[newPhase].forecastSource === 'ml_backend' ? 'ML' : 'ML-trend';
      const reason =
        timeSinceServed[newPhase] >= timing.starvationThreshold * 0.9
          ? `Anti-starvation service: ${label} allocated ${targetGreen}s`
          : `${srcTag} allocated ${targetGreen}s to ${label} (pred queue ${demandByPhase[newPhase].predictedQueue})`;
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
  const srcTag = activeDemand.forecastSource === 'ml_backend' ? 'ML' : 'ML-trend';

  const updated = {
    ...signal,
    elapsedInStage: elapsed,
    timeSinceServed,
    lastScores: scores,
    lastBreakdown: breakdown,
  };

  // Hard constraint 1: minimum green time
  if (elapsed < timing.dynamicMinGreen) {
    return enforceSignalSafety({
      ...updated,
      decisionReason: `${srcTag} holding ${activeLabel} (min green ${elapsed.toFixed(1)}/${timing.dynamicMinGreen}s)`,
    });
  }

  // Hard constraint 2: maximum green time
  if (elapsed >= timing.dynamicMaxGreen) {
    return beginYellowTransition(
      updated,
      `Max green reached (${timing.dynamicMaxGreen}s) — switching to ${oppLabel}`
    );
  }

  // Hard constraint 3: anti-starvation protection
  const oppStarved =
    timeSinceServed[opposing] >= timing.starvationThreshold ||
    oppDemand.maxWait >= timing.starvationThreshold;
  if (oppStarved && (oppDemand.waitingCount > 0 || oppDemand.approachingCount > 0)) {
    return beginYellowTransition(
      updated,
      `Anti-starvation limit (${timing.starvationThreshold}s) — yielding to ${oppLabel}`
    );
  }

  // Early gap-out when active direction is clear and opposing traffic is waiting
  if (
    activeDemand.approachingCount === 0 &&
    (oppDemand.waitingCount > 0 || oppDemand.approachingCount > 0)
  ) {
    return beginYellowTransition(
      updated,
      `${activeLabel} cleared early — yielding to waiting ${oppLabel} traffic`
    );
  }

  // Re-evaluate once ML-recommended target green is reached
  if (elapsed >= updated.targetGreenDuration) {
    const predictedDominance =
      activeDemand.queue > 0 &&
      activeDemand.score > oppDemand.score * 1.18 &&
      timeSinceServed[opposing] < timing.starvationThreshold * 0.85;

    if (predictedDominance && updated.targetGreenDuration < timing.dynamicMaxGreen) {
      const extendedTarget = Math.min(timing.dynamicMaxGreen, updated.targetGreenDuration + 3);
      return enforceSignalSafety({
        ...updated,
        targetGreenDuration: extendedTarget,
        decisionReason: `${srcTag} extending ${activeLabel} to ${extendedTarget}s (pred queue ${activeDemand.predictedQueue} vs ${oppDemand.predictedQueue})`,
      });
    }

    if (
      oppDemand.waitingCount > 0 ||
      oppDemand.approachingCount > 0 ||
      activeDemand.approachingCount === 0
    ) {
      return beginYellowTransition(
        updated,
        `${srcTag} target met on ${activeLabel} — switching to ${oppLabel}`
      );
    }
  }

  // Proactive switch when opposing queue is surging and active lane is clear
  if (
    activeDemand.queue === 0 &&
    (oppDemand.queue >= 2 || oppDemand.predictedQueue >= 4) &&
    oppDemand.score > activeDemand.score * 1.35
  ) {
    return beginYellowTransition(
      updated,
      `${srcTag} detected incoming ${oppLabel} surge — reallocating green`
    );
  }

  return enforceSignalSafety({
    ...updated,
    decisionReason: `${srcTag} ${activeLabel} (${elapsed.toFixed(1)}/${updated.targetGreenDuration}s, pred Q ${activeDemand.predictedQueue} vs ${oppDemand.predictedQueue})`,
  });
}
