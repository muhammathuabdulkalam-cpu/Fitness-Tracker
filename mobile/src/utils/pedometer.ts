/**
 * Google-Fit-Style Accelerometer Step Detector (Mobile/Expo Version)
 * Adapted from web version for use with expo-sensors Accelerometer
 */

export interface StepDetectorState {
  hasGravityInit: boolean;
  gravityX: number;
  gravityY: number;
  gravityZ: number;
  gravityEstimate: number;
  filteredDynamic: number;
  prevDynamic: number;
  filteredTotalDynamic: number;
  cycleMaxTotalDynamic: number;
  cycleMinVertical: number;
  armedForPeak: boolean;
  wasRising: boolean;
  lastSampleTimestampMs: number;
  lastPeakTimestampMs: number;
  lastCandidateTimestampMs: number;
  lastStepTimestampMs: number;
  isWalking: boolean;
  pendingSteps: number;
  pendingIntervals: number[];
  avgStrideIntervalMs: number;
  rapidShakeCount: number;
  lateralRejectCount: number;
  shakeLockoutUntilMs: number;
  stepsDetected: number;
  recentStepTimestamps: number[];
}

export interface StepDetectorConfig {
  peakThreshold: number;
  maxPeakThreshold: number;
  maxTotalAccel: number;
  minVerticalRatio: number;
  minStepIntervalMs: number;
  maxStepIntervalMs: number;
  walkingTimeoutMs: number;
  requiredConsecutiveSteps: number;
  valleyResetRatio: number;
  shakeLockoutMs: number;
}

export const DEFAULT_PEDOMETER_CONFIG: StepDetectorConfig = {
  peakThreshold: 1.05,
  maxPeakThreshold: 13.0,
  maxTotalAccel: 16.5,
  minVerticalRatio: 0.3,
  minStepIntervalMs: 320,
  maxStepIntervalMs: 1350,
  walkingTimeoutMs: 2000,
  requiredConsecutiveSteps: 4,
  valleyResetRatio: 0.3,
  shakeLockoutMs: 1000,
};

export function createStepDetectorState(): StepDetectorState {
  return {
    hasGravityInit: false,
    gravityX: 0,
    gravityY: 9.81,
    gravityZ: 0,
    gravityEstimate: 9.81,
    filteredDynamic: 0,
    prevDynamic: 0,
    filteredTotalDynamic: 0,
    cycleMaxTotalDynamic: 0,
    cycleMinVertical: 0,
    armedForPeak: true,
    wasRising: false,
    lastSampleTimestampMs: 0,
    lastPeakTimestampMs: 0,
    lastCandidateTimestampMs: 0,
    lastStepTimestampMs: 0,
    isWalking: false,
    pendingSteps: 0,
    pendingIntervals: [],
    avgStrideIntervalMs: 520,
    rapidShakeCount: 0,
    lateralRejectCount: 0,
    shakeLockoutUntilMs: 0,
    stepsDetected: 0,
    recentStepTimestamps: [],
  };
}

export interface AccelSample {
  x: number;
  y: number;
  z: number;
  timestampMs: number;
  includesGravity?: boolean;
}

export interface StepDetectionOutput {
  state: StepDetectorState;
  stepTriggered: boolean;
  dynamicMagnitude: number;
  cadenceSpm: number;
  isWalking: boolean;
  pendingSteps: number;
  shakeRejected: boolean;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < values.length; i += 1) {
    sum += values[i];
  }
  return sum / values.length;
}

function computeCadence(recentStepTimestamps: number[]): number {
  if (recentStepTimestamps.length < 2) return 0;
  const spanMs =
    recentStepTimestamps[recentStepTimestamps.length - 1] -
    recentStepTimestamps[0];
  if (spanMs <= 0) return 0;
  return Math.round(((recentStepTimestamps.length - 1) / spanMs) * 60000);
}

export function processAccelSample(
  state: StepDetectorState,
  sample: AccelSample,
  config: StepDetectorConfig = DEFAULT_PEDOMETER_CONFIG
): StepDetectionOutput {
  const dtMs =
    state.lastSampleTimestampMs > 0
      ? clamp(sample.timestampMs - state.lastSampleTimestampMs, 5, 250)
      : 50;

  // Sample-rate independent low-pass alphas:
  const gravityAlpha = Math.exp(-dtMs / 750);
  const signalAlpha = 1 - Math.exp(-dtMs / 40);

  const rawMagnitude = Math.sqrt(
    sample.x * sample.x + sample.y * sample.y + sample.z * sample.z
  );

  let hasGravityInit = state.hasGravityInit;
  let gravityX = state.gravityX;
  let gravityY = state.gravityY;
  let gravityZ = state.gravityZ;
  let gravityEstimate = state.gravityEstimate;

  let instantVertical = rawMagnitude;
  let instantTotalDynamic = rawMagnitude;

  if (sample.includesGravity !== false) {
    if (!hasGravityInit) {
      hasGravityInit = true;
      if (rawMagnitude > 0.1) {
        const scale = 9.81 / rawMagnitude;
        gravityX = sample.x * scale;
        gravityY = sample.y * scale;
        gravityZ = sample.z * scale;
      } else {
        gravityX = 0;
        gravityY = 9.81;
        gravityZ = 0;
      }
      gravityEstimate = 9.81;
    } else {
      gravityX = gravityAlpha * gravityX + (1 - gravityAlpha) * sample.x;
      gravityY = gravityAlpha * gravityY + (1 - gravityAlpha) * sample.y;
      gravityZ = gravityAlpha * gravityZ + (1 - gravityAlpha) * sample.z;
      gravityEstimate = Math.sqrt(
        gravityX * gravityX + gravityY * gravityY + gravityZ * gravityZ
      );
    }

    const dynX = sample.x - gravityX;
    const dynY = sample.y - gravityY;
    const dynZ = sample.z - gravityZ;
    instantTotalDynamic = Math.sqrt(dynX * dynX + dynY * dynY + dynZ * dynZ);

    const gNorm = Math.max(gravityEstimate, 0.001);
    instantVertical = (dynX * gravityX + dynY * gravityY + dynZ * gravityZ) / gNorm;
  }

  const filteredDynamic =
    signalAlpha * instantVertical + (1 - signalAlpha) * state.filteredDynamic;
  const filteredTotalDynamic =
    signalAlpha * instantTotalDynamic + (1 - signalAlpha) * state.filteredTotalDynamic;

  let cycleMaxTotalDynamic = Math.max(state.cycleMaxTotalDynamic, filteredTotalDynamic);
  let cycleMinVertical = Math.min(state.cycleMinVertical, filteredDynamic);

  let isWalking = state.isWalking;
  let pendingSteps = state.pendingSteps;
  let pendingIntervals = state.pendingIntervals;
  let avgStrideIntervalMs = state.avgStrideIntervalMs;
  let lastPeakTimestampMs = state.lastPeakTimestampMs;
  let lastCandidateTimestampMs = state.lastCandidateTimestampMs;
  let lastStepTimestampMs = state.lastStepTimestampMs;
  let rapidShakeCount = state.rapidShakeCount;
  let lateralRejectCount = state.lateralRejectCount;
  let shakeLockoutUntilMs = state.shakeLockoutUntilMs;
  let stepsDetected = state.stepsDetected;
  let armedForPeak = state.armedForPeak;
  let shakeRejected = false;
  let stepTriggered = false;

  const recentStepTimestamps = state.recentStepTimestamps.filter(
    (ts) => sample.timestampMs - ts <= 10000
  );

  // Expire walking state or pending walk confirmation if user paused
  if (isWalking && sample.timestampMs - lastStepTimestampMs > config.walkingTimeoutMs) {
    isWalking = false;
    pendingSteps = 0;
    pendingIntervals = [];
    rapidShakeCount = 0;
  } else if (
    !isWalking &&
    pendingSteps > 0 &&
    sample.timestampMs - lastCandidateTimestampMs > config.maxStepIntervalMs
  ) {
    pendingSteps = 0;
    pendingIntervals = [];
    rapidShakeCount = 0;
  }

  // Violent impulse -> shake lockout & reset confirmation
  if (instantTotalDynamic > config.maxTotalAccel || filteredDynamic > config.maxPeakThreshold) {
    shakeLockoutUntilMs = sample.timestampMs + config.shakeLockoutMs;
    isWalking = false;
    pendingSteps = 0;
    pendingIntervals = [];
    rapidShakeCount = 0;
    armedForPeak = false;
    shakeRejected = true;
  }

  // Re-arm peak detector once signal drops below valley reset threshold
  const valleyResetThreshold = config.peakThreshold * config.valleyResetRatio;
  if (filteredDynamic <= valleyResetThreshold) {
    armedForPeak = true;
  }

  const isRising = filteredDynamic > state.prevDynamic;
  const isLocalPeak = state.wasRising && !isRising;

  if (isLocalPeak && state.prevDynamic >= config.peakThreshold) {
    const peakVal = state.prevDynamic;
    const verticalRatio =
      sample.includesGravity !== false
        ? peakVal / Math.max(cycleMaxTotalDynamic, 0.001)
        : 1;
    const sinceLastPeakMs =
      lastPeakTimestampMs > 0 ? sample.timestampMs - lastPeakTimestampMs : 9999;

    const inLockout = sample.timestampMs < shakeLockoutUntilMs;
    const refTimestamp = isWalking ? lastStepTimestampMs : lastCandidateTimestampMs;
    const intervalMs = refTimestamp > 0 ? sample.timestampMs - refTimestamp : 0;

    if (!armedForPeak) {
      // Micro-ripple on plateau before signal returned to valley
    } else if (inLockout) {
      shakeRejected = true;
      armedForPeak = false;
    } else if (peakVal > config.maxPeakThreshold) {
      shakeRejected = true;
      shakeLockoutUntilMs = sample.timestampMs + config.shakeLockoutMs;
      isWalking = false;
      pendingSteps = 0;
      pendingIntervals = [];
      rapidShakeCount = 0;
      armedForPeak = false;
    } else if (verticalRatio < config.minVerticalRatio) {
      // Predominantly horizontal / sideways wrist motion
      lateralRejectCount += 1;
      shakeRejected = true;
      armedForPeak = false;
      if (lateralRejectCount >= 2) {
        isWalking = false;
        pendingSteps = 0;
        pendingIntervals = [];
      }
    } else if (sinceLastPeakMs < 260 && peakVal >= 2.0) {
      // Sustained rapid high-energy peaks (<260ms apart) indicate hand shaking, not walking
      rapidShakeCount += 1;
      armedForPeak = false;
      if (rapidShakeCount >= 2) {
        shakeRejected = true;
        shakeLockoutUntilMs = sample.timestampMs + config.shakeLockoutMs;
        isWalking = false;
        pendingSteps = 0;
        pendingIntervals = [];
      }
    } else if (refTimestamp > 0 && intervalMs < config.minStepIntervalMs) {
      // Inside refractory window (<320ms) for softer sub-peaks (e.g. heel-strike harmonics):
      // ignore without wiping walking state.
      armedForPeak = false;
    } else {
      // Valid step candidate! Reset rapid/lateral shake counters
      rapidShakeCount = 0;
      lateralRejectCount = 0;

      if (isWalking) {
        const ratioToStride = intervalMs / Math.max(avgStrideIntervalMs, 1);
        if (
          intervalMs <= config.maxStepIntervalMs &&
          ratioToStride >= 0.48 &&
          ratioToStride <= 2.05
        ) {
          stepTriggered = true;
          stepsDetected += 1;
          lastStepTimestampMs = sample.timestampMs;
          avgStrideIntervalMs = 0.7 * avgStrideIntervalMs + 0.3 * intervalMs;
          recentStepTimestamps.push(sample.timestampMs);
        } else {
          // Rhythm broke -> exit walking and treat this peak as fresh candidate #1
          isWalking = false;
          pendingSteps = 1;
          pendingIntervals = [];
          lastCandidateTimestampMs = sample.timestampMs;
        }
      } else {
        // Confirming walking rhythm (Google-Fit-style consecutive stride gate)
        if (pendingSteps === 0 || intervalMs > config.maxStepIntervalMs) {
          pendingSteps = 1;
          pendingIntervals = [];
          lastCandidateTimestampMs = sample.timestampMs;
        } else {
          const expectedInterval =
            pendingIntervals.length > 0 ? mean(pendingIntervals) : intervalMs;
          const rhythmRatio = intervalMs / Math.max(expectedInterval, 1);
          const rhythmConsistent = rhythmRatio >= 0.52 && rhythmRatio <= 1.9;

          if (!rhythmConsistent) {
            pendingSteps = 2;
            pendingIntervals = [intervalMs];
            lastCandidateTimestampMs = sample.timestampMs;
            shakeRejected = true;
          } else {
            pendingSteps += 1;
            pendingIntervals = [...pendingIntervals, intervalMs];
            lastCandidateTimestampMs = sample.timestampMs;

            if (pendingSteps >= config.requiredConsecutiveSteps) {
              isWalking = true;
              stepTriggered = true;
              stepsDetected += pendingSteps;
              avgStrideIntervalMs = mean(pendingIntervals);

              const stepSpacing = avgStrideIntervalMs || 500;
              for (let k = pendingSteps - 1; k >= 0; k -= 1) {
                const ts = Math.round(sample.timestampMs - k * stepSpacing);
                if (sample.timestampMs - ts <= 10000) {
                  recentStepTimestamps.push(ts);
                }
              }

              lastStepTimestampMs = sample.timestampMs;
              pendingSteps = 0;
              pendingIntervals = [];
            }
          }
        }
      }
      armedForPeak = false;
    }

    lastPeakTimestampMs = sample.timestampMs;
    cycleMaxTotalDynamic = filteredTotalDynamic;
    cycleMinVertical = filteredDynamic;
  }

  return {
    state: {
      hasGravityInit,
      gravityX,
      gravityY,
      gravityZ,
      gravityEstimate,
      filteredDynamic,
      prevDynamic: filteredDynamic,
      filteredTotalDynamic,
      cycleMaxTotalDynamic,
      cycleMinVertical,
      armedForPeak,
      wasRising: isRising,
      lastSampleTimestampMs: sample.timestampMs,
      lastPeakTimestampMs,
      lastCandidateTimestampMs,
      lastStepTimestampMs,
      isWalking,
      pendingSteps,
      pendingIntervals,
      avgStrideIntervalMs,
      rapidShakeCount,
      lateralRejectCount,
      shakeLockoutUntilMs,
      stepsDetected,
      recentStepTimestamps,
    },
    stepTriggered,
    dynamicMagnitude: Math.round(filteredDynamic * 100) / 100,
    cadenceSpm: computeCadence(recentStepTimestamps),
    isWalking,
    pendingSteps,
    shakeRejected,
  };
}

export type StepPace = 'slow' | 'normal' | 'fast';

const STEP_PACE_CONFIG: Record<
  StepPace,
  { strideFactor: number; kcalPerKgKm: number; stepsPerMin: number; moveFactor: number }
> = {
  slow: { strideFactor: 0.94, kcalPerKgKm: 0.58, stepsPerMin: 80, moveFactor: 0.75 },
  normal: { strideFactor: 1.0, kcalPerKgKm: 0.72, stepsPerMin: 105, moveFactor: 1.0 },
  fast: { strideFactor: 1.12, kcalPerKgKm: 0.88, stepsPerMin: 130, moveFactor: 1.25 },
};

/**
 * Calculate distance, calories, estimated duration, and Google-Fit-style Move Minutes
 * from steps, pace, and personal body metrics (weight, height, gender).
 */
export function calculateStepMetrics(
  steps: number,
  weightKg: number,
  heightCm: number,
  gender: 'male' | 'female',
  pace: StepPace = 'normal'
): {
  strideMeters: number;
  distanceKm: number;
  caloriesBurned: number;
  estimatedMinutes: number;
  durationSeconds: number;
  moveMinutes: number;
} {
  const safeSteps = Math.max(0, Math.floor(steps));
  const safeWeight = Math.max(30, weightKg);
  const cfg = STEP_PACE_CONFIG[pace] ?? STEP_PACE_CONFIG.normal;
  const baseStride = gender === 'male' ? (heightCm * 0.415) / 100 : (heightCm * 0.413) / 100;
  const strideMeters = Math.round(baseStride * cfg.strideFactor * 100) / 100;
  const distanceKm = Math.round(((safeSteps * strideMeters) / 1000) * 100) / 100;
  const caloriesBurned = Math.round(distanceKm * safeWeight * cfg.kcalPerKgKm);
  const estimatedMinutes = safeSteps > 0 ? Math.max(1, Math.round(safeSteps / cfg.stepsPerMin)) : 0;
  const durationSeconds = estimatedMinutes * 60;
  const moveMinutes = safeSteps > 0 ? Math.max(1, Math.round(estimatedMinutes * cfg.moveFactor)) : 0;

  return {
    strideMeters,
    distanceKm,
    caloriesBurned,
    estimatedMinutes,
    durationSeconds,
    moveMinutes,
  };
}