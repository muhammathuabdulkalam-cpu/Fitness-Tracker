import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createStepDetectorState,
  DEFAULT_PEDOMETER_CONFIG,
  processAccelSample,
} from './pedometer';

test('pedometer detects rhythmic walking peaks accurately at 20 Hz and 60 Hz', () => {
  for (const dtMs of [50, 16.67]) {
    let state = createStepDetectorState();
    const totalSamples = Math.round(5000 / dtMs);
    for (let i = 0; i <= totalSamples; i++) {
      const tMs = Math.round(i * dtMs);
      const tSec = tMs / 1000;
      const wave = Math.sin(2 * Math.PI * 2.0 * tSec) * 3.2;
      const out = processAccelSample(
        state,
        { x: 0.2, y: 9.81 + wave, z: 0.1, timestampMs: tMs, includesGravity: true },
        DEFAULT_PEDOMETER_CONFIG
      );
      state = out.state;
    }

    assert.ok(
      state.stepsDetected >= 9 && state.stepsDetected <= 11,
      `Expected ~10 steps at dt=${dtMs}ms, got ${state.stepsDetected}`
    );
  }
});

test('pedometer counts gentle hand-held walking (~1.3 m/s²) while looking at phone', () => {
  let state = createStepDetectorState();
  // Phone held tilted at 45° while walking indoors at ~108 spm (1.8 Hz) with gentle 1.35 m/s² bounce
  const cos45 = Math.cos(Math.PI / 4);
  const sin45 = Math.sin(Math.PI / 4);
  for (let i = 0; i <= 250; i++) {
    const tMs = i * 20; // 50 Hz
    const tSec = tMs / 1000;
    const wave = Math.sin(2 * Math.PI * 1.8 * tSec) * 1.35;
    const forwardSway = Math.sin(2 * Math.PI * 0.9 * tSec) * 0.5;
    const out = processAccelSample(
      state,
      {
        x: forwardSway,
        y: (9.81 + wave) * cos45,
        z: (9.81 + wave) * sin45,
        timestampMs: tMs,
        includesGravity: true,
      },
      DEFAULT_PEDOMETER_CONFIG
    );
    state = out.state;
  }

  assert.ok(
    state.stepsDetected >= 8 && state.stepsDetected <= 10,
    `Expected ~9 gentle hand-held walking steps, got ${state.stepsDetected}`
  );
});

test('pedometer tolerates heel-strike double-bump harmonics during real walking', () => {
  let state = createStepDetectorState();
  // Walking at 1.9 Hz with a 2nd harmonic bump ~190ms after each footstrike
  for (let i = 0; i <= 250; i++) {
    const tMs = i * 20;
    const tSec = tMs / 1000;
    const stride = Math.sin(2 * Math.PI * 1.9 * tSec) * 2.4;
    const harmonic = Math.sin(2 * Math.PI * 5.2 * tSec) * 0.9;
    const out = processAccelSample(
      state,
      { x: 0.2, y: 9.81 + stride + harmonic, z: 0.15, timestampMs: tMs, includesGravity: true },
      DEFAULT_PEDOMETER_CONFIG
    );
    state = out.state;
  }

  assert.ok(
    state.stepsDetected >= 8 && state.stepsDetected <= 11,
    `Expected ~9-10 walking steps with harmonics, got ${state.stepsDetected}`
  );
});

test('pedometer works when phone is tilted in a pocket during walking', () => {
  let state = createStepDetectorState();
  const cos35 = Math.cos((35 * Math.PI) / 180);
  const sin35 = Math.sin((35 * Math.PI) / 180);
  for (let i = 0; i <= 120; i++) {
    const tMs = i * 50;
    const tSec = tMs / 1000;
    const wave = Math.sin(2 * Math.PI * 1.85 * tSec) * 3.0;
    const out = processAccelSample(
      state,
      {
        x: 0.3,
        y: (9.81 + wave) * cos35,
        z: (9.81 + wave) * sin35,
        timestampMs: tMs,
        includesGravity: true,
      },
      DEFAULT_PEDOMETER_CONFIG
    );
    state = out.state;
  }

  assert.ok(
    state.stepsDetected >= 9 && state.stepsDetected <= 12,
    `Expected ~11 pocket-walking steps, got ${state.stepsDetected}`
  );
});

test('pedometer rejects sub-threshold pocket jitter and enforces refractory window', () => {
  let state = createStepDetectorState();
  for (let i = 0; i < 40; i++) {
    const tMs = i * 50;
    const jitter = Math.sin(i * 1.3) * 0.4;
    const out = processAccelSample(
      state,
      { x: 0, y: 9.81 + jitter, z: 0, timestampMs: tMs, includesGravity: true },
      DEFAULT_PEDOMETER_CONFIG
    );
    state = out.state;
  }
  assert.equal(state.stepsDetected, 0);

  let s2 = createStepDetectorState();
  const impulses = [0, 4.0, 0, 4.0, 0];
  impulses.forEach((amp, idx) => {
    const out = processAccelSample(
      s2,
      { x: 0, y: 9.81 + amp, z: 0, timestampMs: 1000 + idx * 50, includesGravity: true },
      DEFAULT_PEDOMETER_CONFIG
    );
    s2 = out.state;
  });
  assert.ok(s2.stepsDetected <= 1, `Refractory window failed, detected ${s2.stepsDetected}`);
});

test('pedometer rejects short phone shakes (1-3 shakes) and picking up phone', () => {
  let state = createStepDetectorState();
  for (let i = 0; i < 120; i++) {
    const tMs = i * 50;
    const tSec = tMs / 1000;
    const wave = tSec < 1.5 ? Math.sin(2 * Math.PI * 2.0 * tSec) * 3.5 : 0;
    const out = processAccelSample(
      state,
      { x: 0, y: 9.81 + wave, z: 0, timestampMs: tMs, includesGravity: true },
      DEFAULT_PEDOMETER_CONFIG
    );
    state = out.state;
  }
  assert.equal(state.stepsDetected, 0, `Short shakes should not count, got ${state.stepsDetected}`);
});

test('pedometer rejects rapid high-frequency hand shaking (4.5 Hz)', () => {
  let state = createStepDetectorState();
  for (let i = 0; i < 200; i++) {
    const tMs = i * 20;
    const tSec = tMs / 1000;
    const shake = Math.sin(2 * Math.PI * 4.5 * tSec) * 5.0;
    const out = processAccelSample(
      state,
      { x: 0.4, y: 9.81 + shake, z: 0.3, timestampMs: tMs, includesGravity: true },
      DEFAULT_PEDOMETER_CONFIG
    );
    state = out.state;
  }
  assert.equal(state.stepsDetected, 0, `Rapid shaking should count 0 steps, got ${state.stepsDetected}`);
});

test('pedometer rejects violent phone shaking (>16 m/s²)', () => {
  let state = createStepDetectorState();
  for (let i = 0; i < 150; i++) {
    const tMs = i * 25;
    const tSec = tMs / 1000;
    const violentShake = Math.sin(2 * Math.PI * 2.1 * tSec) * 16.5;
    const out = processAccelSample(
      state,
      { x: violentShake * 0.5, y: 9.81 + violentShake, z: 0, timestampMs: tMs, includesGravity: true },
      DEFAULT_PEDOMETER_CONFIG
    );
    state = out.state;
  }
  assert.equal(state.stepsDetected, 0, `Violent shake should count 0 steps, got ${state.stepsDetected}`);
});

test('pedometer rejects sideways horizontal wrist shakes', () => {
  let state = createStepDetectorState();
  for (let i = 0; i < 200; i++) {
    const tMs = i * 25;
    const tSec = tMs / 1000;
    const lateralShake = Math.sin(2 * Math.PI * 2.0 * tSec) * 5.5;
    const out = processAccelSample(
      state,
      { x: lateralShake, y: 9.81, z: lateralShake * 0.3, timestampMs: tMs, includesGravity: true },
      DEFAULT_PEDOMETER_CONFIG
    );
    state = out.state;
  }
  assert.equal(state.stepsDetected, 0, `Sideways wrist shake should count 0 steps, got ${state.stepsDetected}`);
});
