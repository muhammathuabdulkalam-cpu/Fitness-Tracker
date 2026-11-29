import { requireNativeModule } from 'expo-modules-core';

export type NativeStepStatus = {
  tracking: boolean;
  pausedByUser: boolean;
  configured: boolean;
  date: string;
  steps: number;
  sensorAvailable: boolean;
};

type NativeStepTracker = {
  startTracking(
    uid: string,
    refreshToken: string,
    apiKey: string,
    syncUrl: string,
    date: string,
    initialSteps: number
  ): Promise<NativeStepStatus>;
  stopTracking(): Promise<boolean>;
  getStatus(): NativeStepStatus;
};

export default requireNativeModule<NativeStepTracker>('StepTracker');
