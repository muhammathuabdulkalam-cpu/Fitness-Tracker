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

const firebaseConfig = Constants.expoConfig?.extra?.firebaseConfig as FirebaseConfig | undefined;
const stepTrackerApiUrl = Constants.expoConfig?.extra?.stepTrackerApiUrl as string | undefined;
if (!firebaseConfig) throw new Error('Firebase config is missing from the Expo app config.');

const app = initializeApp(firebaseConfig);
export const auth: Auth = Platform.OS === 'web'
  ? getAuth(app)
  : initializeAuth(app, { persistence: getReactNativePersistence(AsyncStorage) });
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const appConfig = {
  ...firebaseConfig,
  stepTrackerApiUrl: stepTrackerApiUrl || 'https://strideforge.onrender.com/api/step-tracker',
};
