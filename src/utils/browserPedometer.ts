type MotionSample = Pick<DeviceMotionEvent, 'accelerationIncludingGravity' | 'acceleration' | 'timeStamp'>;

function magnitude(vector: DeviceMotionEventAcceleration | null): number | null {
  if (!vector) return null;
  const { x, y, z } = vector;
  if (x === null || y === null || z === null || !Number.isFinite(x + y + z)) return null;
  return Math.hypot(x, y, z);
}

export function createBrowserPedometer() {
  let baseline = 0;
  let lastReading: number | undefined;
  let lastStep = -Infinity;
  let previousIncludedGravity = false;
  let readyForPeak = true;

  return (sample: MotionSample): 'unavailable' | 'reading' | 'step' => {
    const withGravity = magnitude(sample.accelerationIncludingGravity);
    const reading = withGravity ?? magnitude(sample.acceleration);
    if (reading === null) return 'unavailable';

    const now = sample.timeStamp;
    const includesGravity = withGravity !== null;
    const elapsed = lastReading === undefined ? Infinity : now - lastReading;
    lastReading = now;
    if (elapsed > 1_000 || elapsed < 0 || previousIncludedGravity !== includesGravity) {
      baseline = reading;
      readyForPeak = false;
      previousIncludedGravity = includesGravity;
      return 'reading';
    }

    const movement = includesGravity ? reading - baseline : reading;
    baseline += (reading - baseline) * (1 - Math.exp(-elapsed / 800));
    if (movement <= 0.4) readyForPeak = true;
    if (!readyForPeak || movement < 1.25) return 'reading';
    readyForPeak = false;
    if (now - lastStep < 280) return 'reading';
    lastStep = now;
    return 'step';
  };
}
