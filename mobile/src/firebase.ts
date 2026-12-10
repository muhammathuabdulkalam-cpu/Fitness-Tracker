import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { initializeApp } from 'firebase/app';
import { Platform } from 'react-native';
import {
  getAuth,
  getReactNativePersistence,
  initializeAuth,
  type Auth,
} from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

type FirebaseConfig = {
  apiKey: string;
  authDomain: string;
  projectId: string;
  firestoreDatabaseId: string;
};

const extraConfig = Constants.expoConfig?.extra?.firebaseConfig as FirebaseConfig | undefined;
const firebaseConfig: FirebaseConfig = extraConfig ?? {
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY || '',
  authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN || 'fitness-tracker-a1244.firebaseapp.com',
  projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID || 'fitness-tracker-a1244',
  firestoreDatabaseId:
    process.env.EXPO_PUBLIC_FIREBASE_DATABASE_ID ||
    'ai-studio-strideforge-695ddbfe-331f-4861-953c-8b4467b7efa5',
};
const stepTrackerApiUrl = Constants.expoConfig?.extra?.stepTrackerApiUrl as string | undefined;
if (!firebaseConfig.apiKey) throw new Error('Firebase config is missing from the Expo app config.');

const app = initializeApp(firebaseConfig);
export const auth: Auth = Platform.OS === 'web'
  ? getAuth(app)
  : initializeAuth(app, { persistence: getReactNativePersistence(AsyncStorage) });
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const appConfig = {
  ...firebaseConfig,
  stepTrackerApiUrl: stepTrackerApiUrl || 'https://fitness-tracker-8uda.onrender.com/api/step-tracker',
};
