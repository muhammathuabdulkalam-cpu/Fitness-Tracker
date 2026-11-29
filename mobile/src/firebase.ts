import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { initializeApp } from 'firebase/app';
import {
  getReactNativePersistence,
  initializeAuth,
  type Auth,
} from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import { getFunctions } from 'firebase/functions';

type FirebaseConfig = {
  apiKey: string;
  authDomain: string;
  projectId: string;
  firestoreDatabaseId: string;
};

const firebaseConfig = Constants.expoConfig?.extra?.firebaseConfig as FirebaseConfig | undefined;
if (!firebaseConfig) throw new Error('Firebase config is missing from the Expo app config.');

const app = initializeApp(firebaseConfig);
export const auth: Auth = initializeAuth(app, {
  persistence: getReactNativePersistence(AsyncStorage),
});
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const functions = getFunctions(app, 'asia-south1');
export const appConfig = firebaseConfig;
