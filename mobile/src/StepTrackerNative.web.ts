import type { NativeStepStatus } from './StepTrackerNative';

const StepTrackerWeb = {
  startTracking: async (): Promise<NativeStepStatus> => {
    throw new Error('Step tracking needs the installed AfzyFit mobile app. This browser preview only shows the interface.');
  },
  stopTracking: async (): Promise<boolean> => true,
  getStatus: (): NativeStepStatus => ({
    tracking: false,
    pausedByUser: false,
    configured: false,
    date: new Date().toISOString().slice(0, 10),
    steps: 0,
    sensorAvailable: false,
  }),
};

export default StepTrackerWeb;
