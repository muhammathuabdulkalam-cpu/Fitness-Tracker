import { onRequest } from 'firebase-functions/v2/https';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import { initializeApp } from 'firebase-admin/app';
import { FieldValue, Timestamp, getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { createHash, randomBytes } from 'node:crypto';
import { createApiApp } from './api.js';

initializeApp();

const geminiApiKey = defineSecret('GEMINI_API_KEY');

export const api = onRequest(
  {
    region: 'asia-south1',
    secrets: [geminiApiKey],
    timeoutSeconds: 120,
    maxInstances: 5,
  },
  createApiApp()
);

const STEP_PAIRING_COLLECTION = 'stepTrackerPairings';
const STEP_TRACKER_REGION = 'asia-south1';
const STEP_TRACKER_DATABASE_ID = 'ai-studio-strideforge-695ddbfe-331f-4861-953c-8b4467b7efa5';
const stepTrackerDb = getFirestore(undefined, STEP_TRACKER_DATABASE_ID);

function hashPairCode(code: string): string {
  return createHash('sha256').update(code).digest('hex');
}

export const createStepTrackerPairing = onCall({ region: STEP_TRACKER_REGION, cors: true }, async (request) => {
  if (!request.auth || request.auth.token.email_verified !== true) {
    throw new HttpsError('unauthenticated', 'Sign in to AfzyFit before pairing your phone.');
  }

  const code = randomBytes(8).toString('hex').toUpperCase();
  const expiresAt = Timestamp.fromMillis(Date.now() + 5 * 60 * 1000);
  const pairingRef = stepTrackerDb.collection(STEP_PAIRING_COLLECTION).doc(hashPairCode(code));
  await pairingRef.set({
    uid: request.auth.uid,
    createdAt: FieldValue.serverTimestamp(),
    expiresAt,
  });

  return { code, expiresAtMs: expiresAt.toMillis() };
});

export const pairStepTracker = onCall({ region: STEP_TRACKER_REGION, cors: true }, async (request) => {
  const rawCode = typeof request.data?.code === 'string' ? request.data.code : '';
  const code = rawCode.replace(/[^a-fA-F0-9]/g, '').toUpperCase();
  if (!/^[A-F0-9]{16}$/.test(code)) {
    throw new HttpsError('invalid-argument', 'Enter the 16-character pairing code from AfzyFit.');
  }

  const pairingRef = stepTrackerDb.collection(STEP_PAIRING_COLLECTION).doc(hashPairCode(code));
  const uid = await stepTrackerDb.runTransaction(async (transaction) => {
    const pairing = await transaction.get(pairingRef);
    const data = pairing.data();
    if (!pairing.exists || !data || data.usedAt || !(data.expiresAt instanceof Timestamp) || data.expiresAt.toMillis() <= Date.now()) {
      throw new HttpsError('failed-precondition', 'That pairing code expired or was already used. Create a new one in AfzyFit.');
    }
    transaction.update(pairingRef, { usedAt: FieldValue.serverTimestamp() });
    return String(data.uid);
  });

  const token = await getAuth().createCustomToken(uid);
  return { token };
});

export const getStepTrackerSetup = onCall({ region: STEP_TRACKER_REGION, cors: true }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Pair the AfzyFit Step Tracker app first.');

  const date = typeof request.data?.date === 'string' ? request.data.date : '';
  const dateParts = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const parsedDate = dateParts ? new Date(`${date}T00:00:00.000Z`) : null;
  const validDate = Boolean(parsedDate && !Number.isNaN(parsedDate.getTime()) && parsedDate.toISOString().slice(0, 10) === date);
  if (!validDate) throw new HttpsError('invalid-argument', 'The local date is not valid.');

  const userRef = stepTrackerDb.collection('users').doc(uid);
  const stepsRef = userRef.collection('steps').doc(date);
  const [userSnap, stepsSnap] = await Promise.all([userRef.get(), stepsRef.get()]);
  if (!userSnap.exists) throw new HttpsError('failed-precondition', 'Your AfzyFit profile is not ready yet.');

  const profile = userSnap.data() ?? {};
  const steps = stepsSnap.data() ?? {};
  return {
    dailyStepGoal: Math.max(500, Math.min(150000, Math.round(Number(profile.dailyStepGoal) || 10000))),
    initialSteps: Math.max(0, Math.min(300000, Math.round(Number(steps.mobileSteps) || 0))),
  };
});

export const syncStepTracker = onCall({ region: STEP_TRACKER_REGION, cors: true }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) {
    throw new HttpsError('unauthenticated', 'Pair the AfzyFit Step Tracker app first.');
  }

  const date = typeof request.data?.date === 'string' ? request.data.date : '';
  const mobileSteps = Number(request.data?.steps);
  const trackerActive = request.data?.trackerActive;
  const dateParts = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const parsedDate = dateParts ? new Date(`${date}T00:00:00.000Z`) : null;
  const validDate = Boolean(parsedDate && !Number.isNaN(parsedDate.getTime()) && parsedDate.toISOString().slice(0, 10) === date);
  if (!validDate || !Number.isInteger(mobileSteps) || mobileSteps < 0 || mobileSteps > 300000 || typeof trackerActive !== 'boolean') {
    throw new HttpsError('invalid-argument', 'The step total or date is not valid.');
  }

  const userRef = stepTrackerDb.collection('users').doc(uid);
  const stepsRef = userRef.collection('steps').doc(date);
  const saved = await stepTrackerDb.runTransaction(async (transaction) => {
    const userSnap = await transaction.get(userRef);
    if (!userSnap.exists) throw new HttpsError('failed-precondition', 'Your AfzyFit profile is not ready yet.');
    const stepsSnap = await transaction.get(stepsRef);
    const old = stepsSnap.data() ?? {};
    const sessions = Array.isArray(old.sessions) ? old.sessions : [];
    const manualSteps = sessions.reduce((sum: number, session: unknown) => {
      if (!session || typeof session !== 'object') return sum;
      const steps = Number((session as { steps?: unknown }).steps);
      return sum + (Number.isFinite(steps) ? Math.max(0, Math.round(steps)) : 0);
    }, 0);
    const next = {
      userId: uid,
      date,
      totalSteps: Math.min(300000, manualSteps + mobileSteps),
      sessions,
      mobileSteps,
      trackerActive,
      lastDeviceSyncAt: FieldValue.serverTimestamp(),
      createdAt: old.createdAt ?? FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };
    transaction.set(stepsRef, next);
    return { totalSteps: next.totalSteps, mobileSteps };
  });

  return saved;
});
