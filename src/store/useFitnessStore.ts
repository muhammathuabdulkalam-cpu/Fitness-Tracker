import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { DEFAULT_ROUTINES, EXERCISE_LIBRARY } from '../data/exercises';
import { FOOD_DATABASE } from '../data/foods';
import {
  auth,
  db,
  deleteStoredImageIfAny,
  googleProvider,
  handleFirestoreError,
  OperationType,
  uploadUserImage,
} from '../firebase';
import type {
  CultAnalysisResult,
  DailyCoachSummary,
  DailyStepsRecord,
  DailyWorkoutLog,
  ExerciseTemplate,
  FoodCatalogItem,
  FoodLogEntry,
  StepSession,
  TransformationPhoto,
  UserProfile,
  WeightEntry,
  WorkoutRoutine,
} from '../types/fitness';
import { normalizeWeeklyPaceForGoal } from '../utils/fitnessMath';

export interface FitnessStoreState {
  profile: UserProfile;
  stepsByDate: Record<string, DailyStepsRecord>;
  foodLogs: FoodLogEntry[];
  customFoods: FoodCatalogItem[];
  customExercises: ExerciseTemplate[];
  routines: WorkoutRoutine[];
  workoutsByDate: Record<string, DailyWorkoutLog>;
  weightEntries: WeightEntry[];
  cultAnalyses: CultAnalysisResult[];
  dailySummaries: Record<string, DailyCoachSummary>;
  transformationPhotos: TransformationPhoto[];
}

function buildEmptyProfile(user?: User | null): UserProfile {
  return {
    name: (user?.displayName || 'Athlete').trim().slice(0, 100) || 'Athlete',
    email: (user?.email || '').slice(0, 160),
    photoUrl: (user?.photoURL || '').slice(0, 350000),
    age: 25,
    gender: 'male',
    heightCm: 170,
    currentWeightKg: 70,
    goalWeightKg: 65,
    activityLevel: 'moderately_active',
    dailyStepGoal: 10000,
    weeklyPaceKg: -0.5,
  };
}

function buildEmptyState(user?: User | null): FitnessStoreState {
  return {
    profile: buildEmptyProfile(user),
    stepsByDate: {},
    foodLogs: [],
    customFoods: [],
    customExercises: [],
    routines: DEFAULT_ROUTINES,
    workoutsByDate: {},
    weightEntries: [],
    cultAnalyses: [],
    dailySummaries: {},
    transformationPhotos: [],
  };
}

/** Recursively removes undefined properties so Firestore never rejects payloads */
function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto === Object.prototype || proto === null) {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        if (v !== undefined) {
          out[k] = stripUndefined(v);
        }
      }
      return out as T;
    }
  }
  return value;
}

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  return cleaned.length > 0 ? cleaned : `id-${Date.now()}`;
}

function clampNum(val: number, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function sanitizeProfilePayload(profile: UserProfile): UserProfile {
  const currentWeightKg = clampNum(profile.currentWeightKg, 20, 350, 70);
  const goalWeightKg = clampNum(profile.goalWeightKg, 20, 350, 65);
  const fitnessGoal =
    profile.fitnessGoal === 'weight_loss' ||
    profile.fitnessGoal === 'maintenance' ||
    profile.fitnessGoal === 'muscle_gain'
      ? profile.fitnessGoal
      : undefined;
  const next: UserProfile = {
    name: (profile.name || 'Athlete').trim().slice(0, 100) || 'Athlete',
    age: clampNum(profile.age, 10, 120, 25),
    gender:
      profile.gender === 'female' || profile.gender === 'other' ? profile.gender : 'male',
    heightCm: clampNum(profile.heightCm, 80, 260, 170),
    currentWeightKg,
    goalWeightKg,
    ...(fitnessGoal ? { fitnessGoal } : {}),
    activityLevel:
      profile.activityLevel === 'sedentary' ||
      profile.activityLevel === 'lightly_active' ||
      profile.activityLevel === 'very_active'
        ? profile.activityLevel
        : 'moderately_active',
    dailyStepGoal: Math.round(clampNum(profile.dailyStepGoal, 500, 150000, 10000)),
    weeklyPaceKg: normalizeWeeklyPaceForGoal(
      goalWeightKg,
      currentWeightKg,
      clampNum(profile.weeklyPaceKg, -2, 2, -0.5),
      fitnessGoal
    ),
  };
  if (profile.email !== undefined) {
    next.email = profile.email.slice(0, 160);
  }
  if (profile.photoUrl !== undefined) {
    next.photoUrl = profile.photoUrl.slice(0, 350000);
  }
  return next;
}

function isQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /quota|resource-exhausted|free daily read/i.test(msg);
}

export function useFitnessStore() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [dataReady, setDataReady] = useState(false);
  const [firestoreLoaded, setFirestoreLoaded] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [runtimeError, setRuntimeError] = useState<Error | null>(null);

  const [profile, setProfile] = useState<UserProfile>(() => buildEmptyProfile(null));
  const [stepsByDate, setStepsByDate] = useState<Record<string, DailyStepsRecord>>({});
  const [foodLogs, setFoodLogs] = useState<FoodLogEntry[]>([]);
  const [customFoods, setCustomFoods] = useState<FoodCatalogItem[]>([]);
  const [customExercises, setCustomExercises] = useState<ExerciseTemplate[]>([]);
  const [userRoutines, setUserRoutines] = useState<WorkoutRoutine[]>([]);
  const [workoutsByDate, setWorkoutsByDate] = useState<Record<string, DailyWorkoutLog>>({});
  const [weightEntries, setWeightEntries] = useState<WeightEntry[]>([]);
  const [cultAnalyses, setCultAnalyses] = useState<CultAnalysisResult[]>([]);
  const [dailySummaries, setDailySummaries] = useState<Record<string, DailyCoachSummary>>({});
  const [transformationPhotos, setTransformationPhotos] = useState<TransformationPhoto[]>([]);

  // Surface Firestore snapshot/write errors to ErrorBoundary cleanly
  if (runtimeError) {
    throw runtimeError;
  }

  const workoutsRef = useRef(workoutsByDate);
  workoutsRef.current = workoutsByDate;
  const summariesRef = useRef(dailySummaries);
  summariesRef.current = dailySummaries;
  const routinesRef = useRef(userRoutines);
  routinesRef.current = userRoutines;
  const customFoodsRef = useRef(customFoods);
  customFoodsRef.current = customFoods;
  const weightEntriesRef = useRef(weightEntries);
  weightEntriesRef.current = weightEntries;

  // 1. Track Firebase Auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        const empty = buildEmptyState(null);
        setProfile(empty.profile);
        setStepsByDate({});
        setFoodLogs([]);
        setCustomFoods([]);
        setCustomExercises([]);
        setUserRoutines([]);
        setWorkoutsByDate({});
        setWeightEntries([]);
        setCultAnalyses([]);
        setDailySummaries({});
        setTransformationPhotos([]);
        setDataReady(false);
      }
    });
    return () => unsub();
  }, []);

  // 2. Ensure parent /users/{uid} doc exists, then attach real-time onSnapshot listeners
  useEffect(() => {
    if (!authReady || !user) return;

    let cancelled = false;
    const unsubscribers: Array<() => void> = [];
    const uid = user.uid;
    const cacheKey = `afzyfit_cache_${uid}`;

    // Hydrate immediately from localStorage cache so the app stays usable even if Firestore quota is exceeded
    let hasLocalCache = false;
    try {
      const cachedRaw = window.localStorage.getItem(cacheKey);
      if (cachedRaw) {
        const cached = JSON.parse(cachedRaw) as Partial<ReturnType<typeof buildEmptyState>>;
        const looksEmptyDefault =
          (!cached.weightEntries || cached.weightEntries.length === 0) &&
          (!cached.foodLogs || cached.foodLogs.length === 0);
        if (!looksEmptyDefault) {
          if (cached.profile) setProfile(sanitizeProfilePayload(cached.profile));
          if (cached.stepsByDate) setStepsByDate(cached.stepsByDate);
          if (Array.isArray(cached.foodLogs)) setFoodLogs(cached.foodLogs);
          if (Array.isArray(cached.customFoods)) setCustomFoods(cached.customFoods);
          if (Array.isArray(cached.customExercises)) setCustomExercises(cached.customExercises);
          if (Array.isArray(cached.routines)) setUserRoutines(cached.routines);
          if (cached.workoutsByDate) setWorkoutsByDate(cached.workoutsByDate);
          if (Array.isArray(cached.weightEntries)) setWeightEntries(cached.weightEntries);
          if (Array.isArray(cached.cultAnalyses)) setCultAnalyses(cached.cultAnalyses);
          if (cached.dailySummaries) setDailySummaries(cached.dailySummaries);
          if (Array.isArray(cached.transformationPhotos)) setTransformationPhotos(cached.transformationPhotos);
          hasLocalCache = true;
          setDataReady(true);
        } else {
          window.localStorage.removeItem(cacheKey);
        }
      }
    } catch {
      // Ignore invalid local cache
    }

    const bootstrapAndListen = async () => {
      const userDocPath = `users/${uid}`;
      const userRef = doc(db, 'users', uid);

      try {
        const snap = await getDoc(userRef);
        if (cancelled) return;
        if (!snap.exists()) {
          const initial = sanitizeProfilePayload(buildEmptyProfile(user));
          await setDoc(
            userRef,
            stripUndefined({
              uid,
              ...initial,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            })
          );
        }
        setFirestoreLoaded(true);
      } catch (err) {
        if (!cancelled) {
          if (isQuotaError(err) && hasLocalCache) {
            console.warn('Firestore daily free quota exceeded — using local cached workspace.');
            setDataReady(true);
            return;
          }
          try {
            handleFirestoreError(err, OperationType.WRITE, userDocPath);
          } catch (wrapped) {
            setRuntimeError(wrapped as Error);
          }
        }
        return;
      }

      if (cancelled) return;

      const onSnapErr = (op: OperationType, path: string) => (err: unknown) => {
        if (isQuotaError(err) && hasLocalCache) {
          console.warn(`Firestore quota reached on ${path} — continuing with cached data.`);
          setDataReady(true);
          return;
        }
        try {
          handleFirestoreError(err, op, path);
        } catch (wrapped) {
          setRuntimeError(wrapped as Error);
        }
      };

      // Profile real-time listener
      unsubscribers.push(
        onSnapshot(
          userRef,
          (snap) => {
            if (snap.exists()) {
              const data = snap.data();
              setProfile(
                sanitizeProfilePayload({
                  name: String(data.name ?? user.displayName ?? 'Athlete'),
                  email: typeof data.email === 'string' ? data.email : user.email ?? '',
                  photoUrl: typeof data.photoUrl === 'string' ? data.photoUrl : user.photoURL ?? '',
                  age: Number(data.age ?? 25),
                  gender: data.gender ?? 'male',
                  heightCm: Number(data.heightCm ?? 170),
                  currentWeightKg: Number(data.currentWeightKg ?? 70),
                  goalWeightKg: Number(data.goalWeightKg ?? 65),
                  fitnessGoal:
                    data.fitnessGoal === 'weight_loss' ||
                    data.fitnessGoal === 'maintenance' ||
                    data.fitnessGoal === 'muscle_gain'
                      ? data.fitnessGoal
                      : undefined,
                  activityLevel: data.activityLevel ?? 'moderately_active',
                  dailyStepGoal: Number(data.dailyStepGoal ?? 10000),
                  weeklyPaceKg: Number(data.weeklyPaceKg ?? -0.5),
                })
              );
            }
            setDataReady(true);
          },
          onSnapErr(OperationType.GET, userDocPath)
        )
      );

      // Helper for secure Pillar-8 list queries (always filters by userId == uid)
      const watchSubcol = (
        subcol: string,
        onData: (docs: Array<Record<string, unknown>>) => void
      ) => {
        const path = `users/${uid}/${subcol}`;
        const q = query(collection(db, 'users', uid, subcol), where('userId', '==', uid));
        unsubscribers.push(
          onSnapshot(
            q,
            (snapshot) => {
              onData(snapshot.docs.map((d) => ({ ...d.data(), _docId: d.id })));
            },
            onSnapErr(OperationType.LIST, path)
          )
        );
      };

      watchSubcol('steps', (docs) => {
        const next: Record<string, DailyStepsRecord> = {};
        for (const d of docs) {
          const date = String(d.date ?? d._docId);
          next[date] = {
            date,
            totalSteps: Number(d.totalSteps ?? 0),
            sessions: Array.isArray(d.sessions) ? (d.sessions as StepSession[]) : [],
            mobileSteps: Number(d.mobileSteps ?? 0),
            trackerActive: d.trackerActive === true,
            lastDeviceSyncAt:
              typeof d.lastDeviceSyncAt === 'string'
                ? d.lastDeviceSyncAt
                : d.lastDeviceSyncAt &&
                    typeof (d.lastDeviceSyncAt as { toDate?: () => Date }).toDate === 'function'
                  ? (d.lastDeviceSyncAt as { toDate: () => Date }).toDate().toISOString()
                  : undefined,
          };
        }
        setStepsByDate(next);
      });

      watchSubcol('foodLogs', (docs) => {
        const items: FoodLogEntry[] = docs.map((d) => {
          const rawMeal = String(d.meal ?? 'lunch');
          const meal: FoodLogEntry['meal'] =
            rawMeal === 'breakfast' ||
            rawMeal === 'lunch' ||
            rawMeal === 'evening_snack' ||
            rawMeal === 'dinner'
              ? rawMeal
              : rawMeal === 'morning_snack'
              ? 'breakfast'
              : 'lunch';
          return {
            id: String(d.id ?? d._docId),
            date: String(d.date ?? ''),
            meal,
          foodId: String(d.foodId ?? ''),
          foodName: String(d.foodName ?? ''),
          category: String(d.category ?? 'General'),
          unit: d.unit as FoodLogEntry['unit'],
          quantity: Number(d.quantity ?? 1),
          gramsEquivalent: Number(d.gramsEquivalent ?? 0),
          calories: Number(d.calories ?? 0),
          protein: Number(d.protein ?? 0),
          carbs: Number(d.carbs ?? 0),
          fat: Number(d.fat ?? 0),
          fiber: Number(d.fiber ?? 0),
          per100g: d.per100g as FoodLogEntry['per100g'],
          unitWeights: (d.unitWeights ?? {}) as FoodLogEntry['unitWeights'],
          timestamp: String(d.timestamp ?? ''),
        };
        });
        items.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
        setFoodLogs(items);
      });

      watchSubcol('customFoods', (docs) => {
        const items: FoodCatalogItem[] = docs.map((d) => ({
          id: String(d.id ?? d._docId),
          name: String(d.name ?? ''),
          category: String(d.category ?? 'Custom'),
          per100g: d.per100g as FoodCatalogItem['per100g'],
          unitWeights: (d.unitWeights ?? {}) as FoodCatalogItem['unitWeights'],
          defaultUnit: d.defaultUnit as FoodCatalogItem['defaultUnit'],
          defaultQuantity: Number(d.defaultQuantity ?? 1),
          servingNote: typeof d.servingNote === 'string' ? d.servingNote : undefined,
          source: d.source as FoodCatalogItem['source'],
        }));
        setCustomFoods(items);
      });

      watchSubcol('workouts', (docs) => {
        const next: Record<string, DailyWorkoutLog> = {};
        for (const d of docs) {
          const date = String(d.date ?? d._docId);
          next[date] = {
            date,
            routineName: String(d.routineName ?? 'Custom Workout'),
            exercises: Array.isArray(d.exercises) ? (d.exercises as DailyWorkoutLog['exercises']) : [],
            notes: String(d.notes ?? ''),
          };
        }
        setWorkoutsByDate(next);
      });

      watchSubcol('routines', (docs) => {
        const items: WorkoutRoutine[] = docs.map((d) => ({
          id: String(d.id ?? d._docId),
          name: String(d.name ?? ''),
          focus: String(d.focus ?? ''),
          exercises: Array.isArray(d.exercises) ? (d.exercises as WorkoutRoutine['exercises']) : [],
        }));
        setUserRoutines(items);
      });

      watchSubcol('customExercises', (docs) => {
        const items: ExerciseTemplate[] = docs.map((d) => ({
          id: String(d.id ?? d._docId),
          name: String(d.name ?? ''),
          muscleGroup: String(d.muscleGroup ?? ''),
          category: d.category as ExerciseTemplate['category'],
          met: Number(d.met ?? 5),
          defaultSets: Number(d.defaultSets ?? 3),
          defaultReps: Number(d.defaultReps ?? 10),
          defaultWeightKg: Number(d.defaultWeightKg ?? 0),
          defaultDurationMin:
            typeof d.defaultDurationMin === 'number' ? d.defaultDurationMin : undefined,
        }));
        setCustomExercises(items);
      });

      watchSubcol('weights', (docs) => {
        const items: WeightEntry[] = docs.map((d) => ({
          id: String(d.id ?? d._docId),
          date: String(d.date ?? ''),
          weightKg: Number(d.weightKg ?? 0),
          bmi: typeof d.bmi === 'number' ? d.bmi : undefined,
          healthScore: typeof d.healthScore === 'number' ? d.healthScore : undefined,
          bodyType: typeof d.bodyType === 'string' ? d.bodyType : undefined,
          healthEvaluation: typeof d.healthEvaluation === 'string' ? d.healthEvaluation : undefined,
          bodyFatPercent: typeof d.bodyFatPercent === 'number' ? d.bodyFatPercent : undefined,
          fatMassKg: typeof d.fatMassKg === 'number' ? d.fatMassKg : undefined,
          muscleMassKg: typeof d.muscleMassKg === 'number' ? d.muscleMassKg : undefined,
          skeletalMuscleKg: typeof d.skeletalMuscleKg === 'number' ? d.skeletalMuscleKg : undefined,
          leanBodyMassKg: typeof d.leanBodyMassKg === 'number' ? d.leanBodyMassKg : undefined,
          boneMassKg: typeof d.boneMassKg === 'number' ? d.boneMassKg : undefined,
          visceralFat: typeof d.visceralFat === 'number' ? d.visceralFat : undefined,
          subcutaneousFatKg: typeof d.subcutaneousFatKg === 'number' ? d.subcutaneousFatKg : undefined,
          bodyWaterKg: typeof d.bodyWaterKg === 'number' ? d.bodyWaterKg : undefined,
          bodyWaterPercent: typeof d.bodyWaterPercent === 'number' ? d.bodyWaterPercent : undefined,
          proteinKg: typeof d.proteinKg === 'number' ? d.proteinKg : undefined,
          proteinPercent: typeof d.proteinPercent === 'number' ? d.proteinPercent : undefined,
          othersKg: typeof d.othersKg === 'number' ? d.othersKg : undefined,
          bmrKcal: typeof d.bmrKcal === 'number' ? d.bmrKcal : undefined,
          metabolicAge: typeof d.metabolicAge === 'number' ? d.metabolicAge : undefined,
          idealWeightKg: typeof d.idealWeightKg === 'number' ? d.idealWeightKg : undefined,
          weightControlKg: typeof d.weightControlKg === 'number' ? d.weightControlKg : undefined,
          fatControlKg: typeof d.fatControlKg === 'number' ? d.fatControlKg : undefined,
          muscleControlKg: typeof d.muscleControlKg === 'number' ? d.muscleControlKg : undefined,
          reportTimestamp: typeof d.reportTimestamp === 'string' ? d.reportTimestamp : undefined,
          reportFingerprint: typeof d.reportFingerprint === 'string' ? d.reportFingerprint : undefined,
          manualOverride: typeof d.manualOverride === 'boolean' ? d.manualOverride : undefined,
          source: d.source === 'cult_scale' ? 'cult_scale' : 'manual',
          notes: typeof d.notes === 'string' ? d.notes : undefined,
        }));
        items.sort((a, b) => a.date.localeCompare(b.date));
        setWeightEntries(items);
      });

      watchSubcol('cultAnalyses', (docs) => {
        const items: CultAnalysisResult[] = docs.map((d) => ({
          id: String(d.id ?? d._docId),
          analyzedAt: String(d.analyzedAt ?? ''),
          fileName: typeof d.fileName === 'string' ? d.fileName : undefined,
          reportFingerprint: typeof d.reportFingerprint === 'string' ? d.reportFingerprint : undefined,
          verified: typeof d.verified === 'boolean' ? d.verified : undefined,
          extractedMetrics: (d.extractedMetrics ?? {}) as CultAnalysisResult['extractedMetrics'],
          summary: String(d.summary ?? ''),
          goalRoadmap: d.goalRoadmap as CultAnalysisResult['goalRoadmap'],
          metricAssessments: Array.isArray(d.metricAssessments)
            ? (d.metricAssessments as CultAnalysisResult['metricAssessments'])
            : [],
          actionPlan: d.actionPlan as CultAnalysisResult['actionPlan'],
        }));
        items.sort((a, b) => b.analyzedAt.localeCompare(a.analyzedAt));
        setCultAnalyses(items);
      });

      watchSubcol('dailySummaries', (docs) => {
        const next: Record<string, DailyCoachSummary> = {};
        for (const d of docs) {
          const date = String(d.date ?? d._docId);
          next[date] = {
            date,
            headline: String(d.headline ?? ''),
            verdict: String(d.verdict ?? ''),
            highlights: Array.isArray(d.highlights) ? (d.highlights as string[]) : [],
            tomorrowPlan: Array.isArray(d.tomorrowPlan) ? (d.tomorrowPlan as string[]) : [],
          };
        }
        setDailySummaries(next);
      });

      watchSubcol('transformations', (docs) => {
        const items: TransformationPhoto[] = docs.map((d) => ({
          id: String(d.id ?? d._docId),
          date: String(d.date ?? ''),
          photoUrl: String(d.photoUrl ?? ''),
          storagePath: typeof d.storagePath === 'string' ? d.storagePath : undefined,
          weightKg: typeof d.weightKg === 'number' ? d.weightKg : undefined,
          note: typeof d.note === 'string' ? d.note : undefined,
        }));
        items.sort((a, b) => a.date.localeCompare(b.date));
        setTransformationPhotos(items);
      });
    };

    void bootstrapAndListen();

    return () => {
      cancelled = true;
      unsubscribers.forEach((fn) => fn());
    };
  }, [authReady, user]);

  // --- Auth actions ---
  const signInWithGoogle = useCallback(async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Sign-In failed.';
      if (!msg.includes('popup-closed-by-user')) {
        setAuthError(msg);
      }
    } finally {
      setSigningIn(false);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    await signOut(auth);
  }, []);

  // --- Firestore Write Mutations ---
  const updateProfile = useCallback(
    async (patch: Partial<UserProfile>) => {
      if (!user) return;
      const uid = user.uid;
      const path = `users/${uid}`;
      const merged = sanitizeProfilePayload({ ...profile, ...patch });
      try {
        await updateDoc(
          doc(db, 'users', uid),
          stripUndefined({
            ...merged,
            updatedAt: serverTimestamp(),
          })
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    [user, profile]
  );

  const uploadProfilePhoto = useCallback(
    async (file: File) => {
      if (!user) return null;
      const storagePath = `users/${user.uid}/profile/avatar-${Date.now()}.jpg`;
      const result = await uploadUserImage(file, storagePath, 'avatar');
      await updateProfile({ photoUrl: result.photoUrl });
      return result;
    },
    [user, updateProfile]
  );

  const addStepsSession = useCallback(
    async (date: string, session: StepSession) => {
      if (!user) return;
      const uid = user.uid;
      const safeSession: StepSession = { ...session };
      const path = `users/${uid}/steps/${date}`;
      const refDoc = doc(db, 'users', uid, 'steps', date);
      let operation = OperationType.UPDATE;
      try {
        await runTransaction(db, async (transaction) => {
          const snapshot = await transaction.get(refDoc);
          const data = snapshot.data();
          const existingSessions = Array.isArray(data?.sessions) ? (data.sessions as StepSession[]) : [];
          const updatedSessions = [safeSession, ...existingSessions.filter((item) => item.id !== safeSession.id)].slice(0, 100);
          const mobileSteps = Math.max(0, Math.round(Number(data?.mobileSteps ?? 0)));
          const sessionSteps = updatedSessions.reduce(
            (acc, item) => acc + Math.max(0, Math.round(Number(item.steps) || 0)),
            0
          );
          const totalSteps = Math.min(300000, mobileSteps + sessionSteps);
          if (snapshot.exists()) {
            transaction.update(refDoc, {
              totalSteps,
              sessions: stripUndefined(updatedSessions),
              updatedAt: serverTimestamp(),
            });
          } else {
            operation = OperationType.CREATE;
            transaction.set(refDoc, {
              userId: uid,
              date,
              totalSteps,
              sessions: stripUndefined(updatedSessions),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        });
      } catch (err) {
        handleFirestoreError(err, operation, path);
      }
    },
    [user]
  );

  const deleteStepsSession = useCallback(
    async (date: string, sessionId: string) => {
      if (!user) return;
      const uid = user.uid;
      const path = `users/${uid}/steps/${date}`;
      const refDoc = doc(db, 'users', uid, 'steps', date);
      try {
        await runTransaction(db, async (transaction) => {
          const snapshot = await transaction.get(refDoc);
          if (!snapshot.exists()) return;
          const data = snapshot.data();
          const existingSessions = Array.isArray(data.sessions) ? (data.sessions as StepSession[]) : [];
          const updatedSessions = existingSessions.filter((item) => item.id !== sessionId);
          const mobileSteps = Math.max(0, Math.round(Number(data.mobileSteps ?? 0)));
          const sessionSteps = updatedSessions.reduce(
            (acc, item) => acc + Math.max(0, Math.round(Number(item.steps) || 0)),
            0
          );
          transaction.update(refDoc, {
            totalSteps: Math.min(300000, mobileSteps + sessionSteps),
            sessions: stripUndefined(updatedSessions),
            updatedAt: serverTimestamp(),
          });
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    [user]
  );

  const createStepTrackerPairing = useCallback(async () => {
    if (!user) throw new Error('Sign in before pairing the step tracker app.');
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 20000);
    try {
      const response = await fetch('/api/step-tracker/pairings', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${await user.getIdToken()}`,
          'Content-Type': 'application/json',
        },
        body: '{}',
        signal: controller.signal,
      });
      const result = await response.json().catch(() => ({})) as { code?: string; expiresAtMs?: number; error?: string };
      if (!response.ok || !result.code || !result.expiresAtMs) {
        throw new Error(result.error || 'Could not create a phone pairing code. Please try again.');
      }
      return { code: result.code, expiresAtMs: result.expiresAtMs };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw new Error('Pairing request timed out (server waking up or Firestore quota limit). Please try again after 1:30 PM IST.');
      }
      throw err;
    } finally {
      window.clearTimeout(timer);
    }
  }, [user]);

  const addFoodLog = useCallback(
    async (entry: FoodLogEntry) => {
      if (!user) return;
      const uid = user.uid;
      const id = sanitizeId(entry.id);
      const path = `users/${uid}/foodLogs/${id}`;
      try {
        await setDoc(
          doc(db, 'users', uid, 'foodLogs', id),
          stripUndefined({
            ...entry,
            id,
            userId: uid,
            foodName: entry.foodName.slice(0, 140),
            category: entry.category.slice(0, 60),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }
    },
    [user]
  );

  const updateFoodLog = useCallback(
    async (id: string, updated: FoodLogEntry) => {
      if (!user) return;
      const uid = user.uid;
      const cleanId = sanitizeId(id);
      const path = `users/${uid}/foodLogs/${cleanId}`;
      try {
        await updateDoc(
          doc(db, 'users', uid, 'foodLogs', cleanId),
          stripUndefined({
            meal: updated.meal,
            unit: updated.unit,
            quantity: updated.quantity,
            gramsEquivalent: updated.gramsEquivalent,
            calories: updated.calories,
            protein: updated.protein,
            carbs: updated.carbs,
            fat: updated.fat,
            fiber: updated.fiber,
            timestamp: updated.timestamp,
            updatedAt: serverTimestamp(),
          })
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    [user]
  );

  const deleteFoodLog = useCallback(
    async (id: string) => {
      if (!user) return;
      const uid = user.uid;
      const cleanId = sanitizeId(id);
      const path = `users/${uid}/foodLogs/${cleanId}`;
      try {
        await deleteDoc(doc(db, 'users', uid, 'foodLogs', cleanId));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, path);
      }
    },
    [user]
  );

  const addCustomFood = useCallback(
    async (food: FoodCatalogItem) => {
      if (!user) return;
      const uid = user.uid;
      const id = sanitizeId(food.id);
      const exists = customFoodsRef.current.some((f) => f.id === id);
      const path = `users/${uid}/customFoods/${id}`;
      const refDoc = doc(db, 'users', uid, 'customFoods', id);
      try {
        if (exists) {
          await updateDoc(
            refDoc,
            stripUndefined({
              name: food.name.slice(0, 140),
              category: food.category.slice(0, 60),
              per100g: food.per100g,
              unitWeights: food.unitWeights,
              defaultUnit: food.defaultUnit,
              defaultQuantity: food.defaultQuantity,
              servingNote: food.servingNote?.slice(0, 200),
              source: food.source,
              updatedAt: serverTimestamp(),
            })
          );
        } else {
          await setDoc(
            refDoc,
            stripUndefined({
              userId: uid,
              id,
              name: food.name.slice(0, 140),
              category: food.category.slice(0, 60),
              per100g: food.per100g,
              unitWeights: food.unitWeights,
              defaultUnit: food.defaultUnit,
              defaultQuantity: food.defaultQuantity,
              servingNote: food.servingNote?.slice(0, 200),
              source: food.source,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            })
          );
        }
      } catch (err) {
        handleFirestoreError(err, exists ? OperationType.UPDATE : OperationType.CREATE, path);
      }
    },
    [user]
  );

  const saveWorkoutForDate = useCallback(
    async (date: string, workout: DailyWorkoutLog) => {
      if (!user) return;
      const uid = user.uid;
      const exists = Boolean(workoutsRef.current[date]);
      const path = `users/${uid}/workouts/${date}`;
      const refDoc = doc(db, 'users', uid, 'workouts', date);
      const trimmedExercises = workout.exercises.slice(0, 40);
      const safeNotes = (workout.notes || '').slice(0, 1000);
      const safeRoutineName = (workout.routineName || 'Custom Workout').slice(0, 120);
      try {
        if (exists) {
          await updateDoc(
            refDoc,
            stripUndefined({
              routineName: safeRoutineName,
              exercises: trimmedExercises,
              notes: safeNotes,
              updatedAt: serverTimestamp(),
            })
          );
        } else {
          await setDoc(
            refDoc,
            stripUndefined({
              userId: uid,
              date,
              routineName: safeRoutineName,
              exercises: trimmedExercises,
              notes: safeNotes,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            })
          );
        }
      } catch (err) {
        handleFirestoreError(err, exists ? OperationType.UPDATE : OperationType.CREATE, path);
      }
    },
    [user]
  );

  const saveRoutine = useCallback(
    async (routine: WorkoutRoutine) => {
      if (!user) return;
      const uid = user.uid;
      const id = sanitizeId(routine.id);
      const exists = routinesRef.current.some((r) => r.id === id);
      const path = `users/${uid}/routines/${id}`;
      const refDoc = doc(db, 'users', uid, 'routines', id);
      try {
        if (exists) {
          await updateDoc(
            refDoc,
            stripUndefined({
              name: routine.name.slice(0, 120),
              focus: routine.focus.slice(0, 120),
              exercises: routine.exercises.slice(0, 40),
              updatedAt: serverTimestamp(),
            })
          );
        } else {
          await setDoc(
            refDoc,
            stripUndefined({
              userId: uid,
              id,
              name: routine.name.slice(0, 120),
              focus: routine.focus.slice(0, 120),
              exercises: routine.exercises.slice(0, 40),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            })
          );
        }
      } catch (err) {
        handleFirestoreError(err, exists ? OperationType.UPDATE : OperationType.CREATE, path);
      }
    },
    [user]
  );

  const deleteRoutine = useCallback(
    async (routineId: string) => {
      if (!user) return;
      const uid = user.uid;
      const id = sanitizeId(routineId);
      const path = `users/${uid}/routines/${id}`;
      try {
        await deleteDoc(doc(db, 'users', uid, 'routines', id));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, path);
      }
    },
    [user]
  );

  const addCustomExercise = useCallback(
    async (exercise: ExerciseTemplate) => {
      if (!user) return;
      const uid = user.uid;
      const id = sanitizeId(exercise.id);
      const path = `users/${uid}/customExercises/${id}`;
      try {
        await setDoc(
          doc(db, 'users', uid, 'customExercises', id),
          stripUndefined({
            ...exercise,
            id,
            userId: uid,
            name: exercise.name.slice(0, 120),
            muscleGroup: exercise.muscleGroup.slice(0, 60),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }
    },
    [user]
  );

  const addWeightEntry = useCallback(
    async (entry: WeightEntry, options?: { allowOverwriteManual?: boolean }) => {
      if (!user) return;
      const uid = user.uid;
      // Use date as stable ID so logging again on the same day cleanly updates that date's weigh-in
      const id = sanitizeId(`weight-${entry.date}`);
      const existingEntry = weightEntriesRef.current.find((w) => w.id === id);
      const exists = Boolean(existingEntry);

      // Guard: never overwrite manually corrected values with unverified extracted data
      if (
        existingEntry?.manualOverride &&
        entry.source === 'cult_scale' &&
        !entry.manualOverride &&
        !options?.allowOverwriteManual
      ) {
        throw new Error(
          `Measurement for ${entry.date} was manually corrected. Edit it manually or confirm overwrite to replace it.`
        );
      }

      const path = `users/${uid}/weights/${id}`;
      const refDoc = doc(db, 'users', uid, 'weights', id);
      const safeNotes = entry.notes?.slice(0, 400);
      const metricFields = {
        date: entry.date,
        weightKg: clampNum(entry.weightKg, 20, 350, 70),
        bmi: entry.bmi !== undefined ? clampNum(entry.bmi, 8, 80, 22) : undefined,
        healthScore: entry.healthScore !== undefined ? clampNum(entry.healthScore, 0, 100, 80) : undefined,
        bodyType: entry.bodyType ? entry.bodyType.slice(0, 60) : undefined,
        healthEvaluation: entry.healthEvaluation ? entry.healthEvaluation.slice(0, 60) : undefined,
        bodyFatPercent: entry.bodyFatPercent !== undefined ? clampNum(entry.bodyFatPercent, 1, 75, 20) : undefined,
        fatMassKg: entry.fatMassKg !== undefined ? clampNum(entry.fatMassKg, 0, 200, 15) : undefined,
        muscleMassKg: entry.muscleMassKg !== undefined ? clampNum(entry.muscleMassKg, 5, 200, 50) : undefined,
        skeletalMuscleKg: entry.skeletalMuscleKg !== undefined ? clampNum(entry.skeletalMuscleKg, 5, 150, 30) : undefined,
        leanBodyMassKg: entry.leanBodyMassKg !== undefined ? clampNum(entry.leanBodyMassKg, 10, 250, 55) : undefined,
        boneMassKg: entry.boneMassKg !== undefined ? clampNum(entry.boneMassKg, 0.5, 15, 3) : undefined,
        visceralFat: entry.visceralFat !== undefined ? clampNum(entry.visceralFat, 1, 60, 8) : undefined,
        subcutaneousFatKg: entry.subcutaneousFatKg !== undefined ? clampNum(entry.subcutaneousFatKg, 0, 150, 12) : undefined,
        bodyWaterKg: entry.bodyWaterKg !== undefined ? clampNum(entry.bodyWaterKg, 5, 150, 40) : undefined,
        bodyWaterPercent: entry.bodyWaterPercent !== undefined ? clampNum(entry.bodyWaterPercent, 15, 85, 55) : undefined,
        proteinKg: entry.proteinKg !== undefined ? clampNum(entry.proteinKg, 1, 80, 12) : undefined,
        proteinPercent: entry.proteinPercent !== undefined ? clampNum(entry.proteinPercent, 2, 50, 16) : undefined,
        othersKg: entry.othersKg !== undefined ? clampNum(entry.othersKg, 0, 50, 10) : undefined,
        bmrKcal: entry.bmrKcal !== undefined ? clampNum(entry.bmrKcal, 500, 6000, 1700) : undefined,
        metabolicAge: entry.metabolicAge !== undefined ? clampNum(entry.metabolicAge, 10, 110, 28) : undefined,
        idealWeightKg: entry.idealWeightKg !== undefined ? clampNum(entry.idealWeightKg, 20, 250, 68) : undefined,
        weightControlKg: entry.weightControlKg !== undefined ? clampNum(entry.weightControlKg, -200, 200, 0) : undefined,
        fatControlKg: entry.fatControlKg !== undefined ? clampNum(entry.fatControlKg, -200, 200, 0) : undefined,
        muscleControlKg: entry.muscleControlKg !== undefined ? clampNum(entry.muscleControlKg, -100, 100, 0) : undefined,
        reportTimestamp: entry.reportTimestamp ? entry.reportTimestamp.slice(0, 40) : undefined,
        reportFingerprint: entry.reportFingerprint ? entry.reportFingerprint.slice(0, 128) : undefined,
        manualOverride: entry.manualOverride !== undefined ? Boolean(entry.manualOverride) : undefined,
        source: entry.source,
        notes: safeNotes,
      };
      try {
        if (exists) {
          await updateDoc(
            refDoc,
            stripUndefined({
              ...metricFields,
              updatedAt: serverTimestamp(),
            })
          );
        } else {
          await setDoc(
            refDoc,
            stripUndefined({
              userId: uid,
              id,
              ...metricFields,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            })
          );
        }
        // Keep profile current weight synchronized with latest weigh-in
        const latestDate = weightEntriesRef.current[weightEntriesRef.current.length - 1]?.date ?? '';
        if (!latestDate || entry.date >= latestDate) {
          await updateProfile({ currentWeightKg: clampNum(entry.weightKg, 20, 350, 70) });
        }
      } catch (err) {
        handleFirestoreError(err, exists ? OperationType.UPDATE : OperationType.CREATE, path);
      }
    },
    [user, updateProfile]
  );

  const deleteWeightEntry = useCallback(
    async (id: string) => {
      if (!user) return;
      const uid = user.uid;
      const cleanId = sanitizeId(id);
      const path = `users/${uid}/weights/${cleanId}`;
      try {
        await deleteDoc(doc(db, 'users', uid, 'weights', cleanId));
        const remaining = weightEntriesRef.current
          .filter((w) => w.id !== cleanId)
          .sort((a, b) => a.date.localeCompare(b.date));
        const deleted = weightEntriesRef.current.find((w) => w.id === cleanId);
        const latestRemaining = remaining[remaining.length - 1];
        if (deleted && latestRemaining && deleted.date >= latestRemaining.date) {
          await updateProfile({ currentWeightKg: latestRemaining.weightKg });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, path);
      }
    },
    [user, updateProfile]
  );

  const addCultAnalysis = useCallback(
    async (analysis: CultAnalysisResult) => {
      if (!user) return;
      const uid = user.uid;
      const id = sanitizeId(analysis.id);
      const path = `users/${uid}/cultAnalyses/${id}`;
      try {
        await setDoc(
          doc(db, 'users', uid, 'cultAnalyses', id),
          stripUndefined({
            ...analysis,
            id,
            userId: uid,
            fileName: analysis.fileName?.slice(0, 180),
            reportFingerprint: analysis.reportFingerprint?.slice(0, 128),
            verified: analysis.verified !== undefined ? Boolean(analysis.verified) : undefined,
            summary: analysis.summary.slice(0, 2000),
            metricAssessments: analysis.metricAssessments.slice(0, 30),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }
    },
    [user]
  );

  const saveDailySummary = useCallback(
    async (date: string, summary: DailyCoachSummary) => {
      if (!user) return;
      const uid = user.uid;
      const exists = Boolean(summariesRef.current[date]);
      const path = `users/${uid}/dailySummaries/${date}`;
      const refDoc = doc(db, 'users', uid, 'dailySummaries', date);
      try {
        if (exists) {
          await updateDoc(refDoc, {
            headline: summary.headline.slice(0, 200),
            verdict: summary.verdict.slice(0, 1500),
            highlights: summary.highlights.slice(0, 12),
            tomorrowPlan: summary.tomorrowPlan.slice(0, 12),
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(refDoc, {
            userId: uid,
            date,
            headline: summary.headline.slice(0, 200),
            verdict: summary.verdict.slice(0, 1500),
            highlights: summary.highlights.slice(0, 12),
            tomorrowPlan: summary.tomorrowPlan.slice(0, 12),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        handleFirestoreError(err, exists ? OperationType.UPDATE : OperationType.CREATE, path);
      }
    },
    [user]
  );

  const addTransformationPhoto = useCallback(
    async (params: { date: string; file: File; weightKg?: number; note?: string }) => {
      if (!user) return null;
      const uid = user.uid;
      const id = sanitizeId(`trans-${params.date}-${Date.now()}`);
      const storagePath = `users/${uid}/transformations/${id}.jpg`;
      const uploaded = await uploadUserImage(params.file, storagePath, 'transformation');
      const path = `users/${uid}/transformations/${id}`;
      try {
        await setDoc(
          doc(db, 'users', uid, 'transformations', id),
          stripUndefined({
            userId: uid,
            id,
            date: params.date,
            photoUrl: uploaded.photoUrl,
            storagePath: uploaded.storagePath,
            weightKg:
              params.weightKg !== undefined
                ? clampNum(params.weightKg, 20, 350, 70)
                : undefined,
            note: params.note?.trim().slice(0, 300) || undefined,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
        return uploaded;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }
    },
    [user]
  );

  const deleteTransformationPhoto = useCallback(
    async (photo: TransformationPhoto) => {
      if (!user) return;
      const uid = user.uid;
      const id = sanitizeId(photo.id);
      const path = `users/${uid}/transformations/${id}`;
      try {
        await deleteDoc(doc(db, 'users', uid, 'transformations', id));
        await deleteStoredImageIfAny(photo.storagePath);
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, path);
      }
    },
    [user]
  );

  const resetAllData = useCallback(async () => {
    if (!user) return;
    const uid = user.uid;
    const subcollections = [
      'steps',
      'foodLogs',
      'customFoods',
      'workouts',
      'routines',
      'customExercises',
      'weights',
      'cultAnalyses',
      'dailySummaries',
      'transformations',
    ];
    for (const subcol of subcollections) {
      const path = `users/${uid}/${subcol}`;
      try {
        const snap = await getDocs(
          query(collection(db, 'users', uid, subcol), where('userId', '==', uid))
        );
        if (!snap.empty) {
          const batch = writeBatch(db);
          snap.docs.forEach((d) => batch.delete(d.ref));
          await batch.commit();
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, path);
      }
    }
  }, [user]);

  const routines = useMemo(() => {
    const userIds = new Set(userRoutines.map((r) => r.id));
    return [...userRoutines, ...DEFAULT_ROUTINES.filter((r) => !userIds.has(r.id))];
  }, [userRoutines]);

  const state: FitnessStoreState = useMemo(
    () => ({
      profile,
      stepsByDate,
      foodLogs,
      customFoods,
      customExercises,
      routines,
      workoutsByDate,
      weightEntries,
      cultAnalyses,
      dailySummaries,
      transformationPhotos,
    }),
    [
      profile,
      stepsByDate,
      foodLogs,
      customFoods,
      customExercises,
      routines,
      workoutsByDate,
      weightEntries,
      cultAnalyses,
      dailySummaries,
      transformationPhotos,
    ]
  );

  const allFoods = useMemo(() => [...customFoods, ...FOOD_DATABASE], [customFoods]);
  const allExercises = useMemo(
    () => [...customExercises, ...EXERCISE_LIBRARY],
    [customExercises]
  );

  // Persist local cache only after real Firestore data has loaded
  useEffect(() => {
    if (!user || !dataReady || !firestoreLoaded) return;
    try {
      window.localStorage.setItem(`afzyfit_cache_${user.uid}`, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors
    }
  }, [user, dataReady, firestoreLoaded, state]);

  return {
    user,
    authReady,
    dataReady,
    signingIn,
    authError,
    signInWithGoogle,
    signOutUser,
    createStepTrackerPairing,
    state,
    allFoods,
    allExercises,
    updateProfile,
    uploadProfilePhoto,
    addStepsSession,
    deleteStepsSession,
    addFoodLog,
    updateFoodLog,
    deleteFoodLog,
    addCustomFood,
    saveWorkoutForDate,
    saveRoutine,
    deleteRoutine,
    addCustomExercise,
    addWeightEntry,
    deleteWeightEntry,
    addCultAnalysis,
    saveDailySummary,
    addTransformationPhoto,
    deleteTransformationPhoto,
    resetAllData,
  };
}
