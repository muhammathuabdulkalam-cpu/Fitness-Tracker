import { cert, getApps, initializeApp, type App, type ServiceAccount } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import express, { type Request, type Response } from 'express';

const DATABASE_ID = 'ai-studio-strideforge-695ddbfe-331f-4861-953c-8b4467b7efa5';
const PAIRING_COLLECTION = 'stepTrackerPairings';
const PROJECT_ID = 'fitness-tracker-a1244';

class StepTrackerError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

function getAdminApp(): App {
  const existing = getApps().find((app) => app.name === 'renderStepTracker');
  if (existing) return existing;

  let rawAccount = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!rawAccount) {
    try {
      const localJson = readFileSync(resolve(process.cwd(), '.env.local'), 'utf8').trim();
      const localAccount = JSON.parse(localJson) as { type?: unknown };
      if (localAccount.type === 'service_account') rawAccount = localJson;
    } catch {
      // Local credentials may instead be supplied through the environment variable.
    }
  }
  if (!rawAccount) {
    throw new StepTrackerError(503, 'Add FIREBASE_SERVICE_ACCOUNT_JSON to the server environment or place the service-account JSON in the local .env.local file.');
  }

  let serviceAccount: ServiceAccount;
  try {
    serviceAccount = JSON.parse(rawAccount) as ServiceAccount;
  } catch {
    throw new StepTrackerError(503, 'Firebase Admin credentials are not valid JSON.');
  }

  return initializeApp({
    credential: cert(serviceAccount),
    projectId: PROJECT_ID,
  }, 'renderStepTracker');
}

function getStore() {
  const app = getAdminApp();
  return { app, db: getFirestore(app, DATABASE_ID), auth: getAuth(app) };
}

function hashCode(code: string): string {
  return createHash('sha256').update(code).digest('hex');
}

function isValidDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function getBearerToken(req: Request): string {
  const authorization = req.get('authorization') ?? '';
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  if (!match) throw new StepTrackerError(401, 'Sign in to AfzyFit before continuing.');
  return match[1];
}

async function verifyUser(req: Request): Promise<DecodedIdToken> {
  try {
    const { auth } = getStore();
    return await auth.verifyIdToken(getBearerToken(req));
  } catch (error) {
    if (error instanceof StepTrackerError) throw error;
    throw new StepTrackerError(401, 'Your AfzyFit session expired. Please sign in again.');
  }
}

function sendError(res: Response, error: unknown): void {
  if (error instanceof StepTrackerError) {
    res.status(error.status).json({ error: error.message });
    return;
  }
  console.error('Render step tracker request failed:', error);
  res.status(500).json({ error: 'The step tracker could not complete this request.' });
}

function originIsAllowed(origin: string): boolean {
  const configuredOrigins = (process.env.STEP_TRACKER_ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  const allowedOrigins = new Set([
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://localhost:8081',
    'http://127.0.0.1:8081',
    'https://strideforge.onrender.com',
    ...configuredOrigins,
  ]);
  return allowedOrigins.has(origin);
}

export function createStepTrackerApiRouter() {
  const router = express.Router();
  router.use((req, res, next) => {
    const origin = req.get('origin');
    if (origin) {
      if (!originIsAllowed(origin)) {
        res.status(403).json({ error: 'This website is not allowed to use step tracking.' });
        return;
      }
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    }
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });

  router.post('/pairings', async (req, res) => {
    try {
      const decoded = await verifyUser(req);
      if (decoded.email_verified !== true) {
        throw new StepTrackerError(403, 'Verify your email before pairing a phone.');
      }
      const { db } = getStore();
      const code = randomBytes(8).toString('hex').toUpperCase();
      const expiresAt = Timestamp.fromMillis(Date.now() + 5 * 60 * 1000);
      await db.collection(PAIRING_COLLECTION).doc(hashCode(code)).set({
        uid: decoded.uid,
        createdAt: FieldValue.serverTimestamp(),
        expiresAt,
      });
      res.json({ code, expiresAtMs: expiresAt.toMillis() });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post('/pair', async (req, res) => {
    try {
      const rawCode = typeof req.body?.code === 'string' ? req.body.code : '';
      const code = rawCode.replace(/[^a-fA-F0-9]/g, '').toUpperCase();
      if (!/^[A-F0-9]{16}$/.test(code)) {
        throw new StepTrackerError(400, 'Enter the 16-character pairing code from AfzyFit.');
      }

      const { db, auth } = getStore();
      const pairingRef = db.collection(PAIRING_COLLECTION).doc(hashCode(code));
      const uid = await db.runTransaction(async (transaction) => {
        const pairing = await transaction.get(pairingRef);
        const data = pairing.data();
        if (!pairing.exists || !data || data.usedAt || !(data.expiresAt instanceof Timestamp) || data.expiresAt.toMillis() <= Date.now()) {
          throw new StepTrackerError(400, 'That pairing code expired or was already used. Create a new one on AfzyFit.');
        }
        transaction.update(pairingRef, { usedAt: FieldValue.serverTimestamp() });
        return String(data.uid);
      });

      res.json({ token: await auth.createCustomToken(uid) });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post('/setup', async (req, res) => {
    try {
      const decoded = await verifyUser(req);
      const date = req.body?.date;
      if (!isValidDate(date)) throw new StepTrackerError(400, 'The local date is not valid.');
      const { db } = getStore();
      const userRef = db.collection('users').doc(decoded.uid);
      const [user, steps] = await Promise.all([
        userRef.get(),
        userRef.collection('steps').doc(date).get(),
      ]);
      if (!user.exists) throw new StepTrackerError(404, 'Your AfzyFit profile is not ready yet.');
      const profile = user.data() ?? {};
      const dailySteps = steps.data() ?? {};
      res.json({
        dailyStepGoal: Math.max(500, Math.min(150000, Math.round(Number(profile.dailyStepGoal) || 10000))),
        initialSteps: Math.max(0, Math.min(300000, Math.round(Number(dailySteps.mobileSteps) || 0))),
        currentWeightKg: Math.max(30, Math.min(350, Number(profile.currentWeightKg) || 70)),
        heightCm: Math.max(80, Math.min(260, Number(profile.heightCm) || 170)),
        gender: profile.gender === 'female' || profile.gender === 'other' ? profile.gender : 'male',
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post('/sync', async (req, res) => {
    try {
      const decoded = await verifyUser(req);
      const date = req.body?.date;
      const mobileSteps = Number(req.body?.steps);
      const trackerActive = req.body?.trackerActive;
      if (!isValidDate(date) || !Number.isInteger(mobileSteps) || mobileSteps < 0 || mobileSteps > 300000 || typeof trackerActive !== 'boolean') {
        throw new StepTrackerError(400, 'The step total or date is not valid.');
      }

      const { db } = getStore();
      const userRef = db.collection('users').doc(decoded.uid);
      const stepsRef = userRef.collection('steps').doc(date);
      const saved = await db.runTransaction(async (transaction) => {
        const user = await transaction.get(userRef);
        if (!user.exists) throw new StepTrackerError(404, 'Your AfzyFit profile is not ready yet.');
        const steps = await transaction.get(stepsRef);
        const old = steps.data() ?? {};
        const sessions = Array.isArray(old.sessions) ? old.sessions : [];
        const manualSteps = sessions.reduce((sum: number, session: unknown) => {
          if (!session || typeof session !== 'object') return sum;
          const value = Number((session as { steps?: unknown }).steps);
          return sum + (Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0);
        }, 0);
        const next = {
          userId: decoded.uid,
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
      res.json(saved);
    } catch (error) {
      sendError(res, error);
    }
  });

  return router;
}
