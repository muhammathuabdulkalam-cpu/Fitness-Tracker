import type { ExpoConfig } from 'expo/config';
import firebaseConfig from '../firebase-applet-config.json';

const config: ExpoConfig = {
  name: 'AfzyFit Step Tracker',
  slug: 'afzyfit-step-tracker',
  version: '1.0.0',
  orientation: 'portrait',
  scheme: 'afzyfit-steps',
  ios: {
    bundleIdentifier: 'com.afzyfit.steptracker',
    supportsTablet: false,
    infoPlist: {
      NSHealthShareUsageDescription: 'AfzyFit reads your daily step count to sync it with your dashboard.',
      UIBackgroundModes: ['healthkit'],
    },
  },
  android: {
    package: 'com.afzyfit.steptracker',
    permissions: [
      'android.permission.ACTIVITY_RECOGNITION',
      'android.permission.FOREGROUND_SERVICE',
      'android.permission.FOREGROUND_SERVICE_HEALTH',
      'android.permission.POST_NOTIFICATIONS',
      'android.permission.RECEIVE_BOOT_COMPLETED',
      'android.permission.WAKE_LOCK',
      'android.permission.INTERNET',
    ],
    adaptiveIcon: {
      backgroundColor: '#121216',
    },
  },
  plugins: ['./plugins/withStepTracker'],
  extra: {
    firebaseConfig,
    firebaseFunctionsRegion: 'asia-south1',
  },
};

export default config;
