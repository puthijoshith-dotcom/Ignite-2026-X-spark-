import { ApiError } from './errorHandler.js';

export const VALID_MODES = ['FIXED', 'DYNAMIC', 'ML_ASSISTED'];
export const VALID_STATUSES = ['RUNNING', 'PAUSED', 'COMPLETED'];

export function parsePositiveId(raw, label = 'id') {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    throw new ApiError(400, `Invalid ${label}: must be a positive integer`);
  }
  return id;
}

export function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

export function validateTiming(timing, errors, prefix = 'timing') {
  if (!timing || typeof timing !== 'object') {
    errors.push(`${prefix} must be an object`);
    return;
  }
  const fields = [
    ['fixedGreenDuration', 1, 120],
    ['yellowDuration', 1, 15],
    ['allRedDuration', 0, 10],
    ['dynamicMinGreen', 2, 60],
    ['dynamicMaxGreen', 5, 180],
    ['starvationThreshold', 5, 300],
  ];
  for (const [key, min, max] of fields) {
    const val = Number(timing[key]);
    if (!Number.isFinite(val) || val < min || val > max) {
      errors.push(`${prefix}.${key} must be a number between ${min} and ${max}`);
    }
  }
  if (
    Number.isFinite(Number(timing.dynamicMinGreen)) &&
    Number.isFinite(Number(timing.dynamicMaxGreen)) &&
    Number(timing.dynamicMinGreen) > Number(timing.dynamicMaxGreen)
  ) {
    errors.push(`${prefix}.dynamicMinGreen cannot exceed dynamicMaxGreen`);
  }
}

export function validateArrivalRates(rates, errors, prefix = 'arrivalRates') {
  if (!rates || typeof rates !== 'object') {
    errors.push(`${prefix} must be an object`);
    return;
  }
  for (const dir of ['NORTH', 'SOUTH', 'EAST', 'WEST']) {
    const val = Number(rates[dir]);
    if (!Number.isFinite(val) || val < 0 || val > 5) {
      errors.push(`${prefix}.${dir} must be a number between 0 and 5`);
    }
  }
}

export function normalizeTiming(timing) {
  return {
    fixedGreenDuration: Number(timing.fixedGreenDuration),
    yellowDuration: Number(timing.yellowDuration),
    allRedDuration: Number(timing.allRedDuration),
    dynamicMinGreen: Number(timing.dynamicMinGreen),
    dynamicMaxGreen: Number(timing.dynamicMaxGreen),
    starvationThreshold: Number(timing.starvationThreshold),
  };
}

export function normalizeArrivalRates(rates) {
  return {
    NORTH: Number(rates.NORTH),
    SOUTH: Number(rates.SOUTH),
    EAST: Number(rates.EAST),
    WEST: Number(rates.WEST),
  };
}

export function safeJsonParse(raw, fallback = null) {
  if (raw === null || raw === undefined || raw === '') return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}
