const firebaseAppConfig = require('../firebase-applet-config.json');

module.exports = {
  name: 'AfzyFit Step Tracker',
  slug: 'afzyfit-step-tracker',
  version: '1.0.0',
  icon: './assets/afzyfit-icon.png',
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
      foregroundImage: './assets/afzyfit-icon.png',
      backgroundColor: '#121216',
    },
  },
  plugins: ['./plugins/withStepTracker'],
  web: {
    favicon: './assets/afzyfit-icon.png',
  },
  extra: {
    eas: {
      projectId: '58813f64-5fe1-412f-badf-6e9df874c2fa',
    },
    firebaseConfig: {
      apiKey: firebaseAppConfig.apiKey,
      authDomain: firebaseAppConfig.authDomain,
      projectId: firebaseAppConfig.projectId,
      firestoreDatabaseId: firebaseAppConfig.firestoreDatabaseId,
    },
    stepTrackerApiUrl: process.env.EXPO_PUBLIC_STEP_TRACKER_API_URL || 'https://strideforge.onrender.com/api/step-tracker',
  },
};