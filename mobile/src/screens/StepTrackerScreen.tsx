import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  ScrollView,
  TouchableOpacity,
  Alert,
  Platform,
  TextInput,
  Modal,
  AppState,
  PermissionsAndroid,
  ActivityIndicator,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Svg, { Circle, Rect, Line, Text as SvgText } from 'react-native-svg';
import { onAuthStateChanged, signInWithCustomToken, type User } from 'firebase/auth';
import { collection, onSnapshot } from 'firebase/firestore';

import { auth, appConfig, db } from '../firebase';
import StepTrackerNative, { type NativeStepStatus } from '../StepTrackerNative';
import { calculateStepMetrics, type StepPace } from '../utils/pedometer';

const API_BASE = (
  Platform.OS === 'web' && __DEV__
    ? 'http://localhost:3000/api/step-tracker'
    : appConfig.stepTrackerApiUrl
).replace(/\/+$/, '');
const SYNC_URL = `${API_BASE}/sync`;

const STORAGE_KEYS = {
  STEPS_BY_DATE: 'afzyfit_steps_by_date',
  USER_PROFILE: 'afzyfit_user_profile',
};

interface DailyStepsRecord {
  date: string;
  totalSteps: number;
  mobileSteps: number;
  sessions: StepSession[];
  lastDeviceSyncAt?: string;
  trackerActive?: boolean;
}

interface StepSession {
  id: string;
  date: string;
  startedAt: string;
  durationSeconds: number;
  steps: number;
  distanceKm: number;
  caloriesBurned: number;
  pace?: StepPace;
  source: 'mobile' | 'manual';
}

interface UserProfile {
  name: string;
  gender: 'male' | 'female';
  heightCm: number;
  currentWeightKg: number;
  dailyStepGoal: number;
  dailyMoveGoalMin: number;
}

type StepTrackerSetup = {
  dailyStepGoal: number;
  initialSteps: number;
  totalSteps?: number;
  manualSteps?: number;
  currentWeightKg: number;
  heightCm: number;
  gender: 'male' | 'female' | 'other';
};

const DEFAULT_PROFILE: UserProfile = {
  name: 'Afzal',
  gender: 'male',
  heightCm: 178,
  currentWeightKg: 91,
  dailyStepGoal: 10000,
  dailyMoveGoalMin: 30,
};

const PACE_OPTIONS: Array<{ id: StepPace; label: string; spm: string }> = [
  { id: 'slow', label: 'Slow', spm: '~80 spm' },
  { id: 'normal', label: 'Normal', spm: '~105 spm' },
  { id: 'fast', label: 'Fast', spm: '~130 spm' },
];

function formatLocalDateISO(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getRecentDatesISO(days: number, anchorISO?: string): string[] {
  const anchor = anchorISO ? new Date(`${anchorISO}T12:00:00`) : new Date();
  const list: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const dt = new Date(anchor);
    dt.setDate(anchor.getDate() - i);
    list.push(formatLocalDateISO(dt));
  }
  return list;
}

function shiftDateISO(iso: string, deltaDays: number): string {
  const dt = new Date(`${iso}T12:00:00`);
  dt.setDate(dt.getDate() + deltaDays);
  return formatLocalDateISO(dt);
}

async function stepTrackerRequest<T>(path: string, body: unknown, idToken?: string): Promise<T> {
  const response = await fetch(`${API_BASE}/${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const result = (await response.json().catch(() => ({}))) as { error?: string } & T;
  if (!response.ok) throw new Error(result.error || `Step service request failed (${response.status}).`);
  return result;
}

async function requestStepPermissions(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  const permissions: string[] = [];
  if (Number(Platform.Version) >= 29) permissions.push(PermissionsAndroid.PERMISSIONS.ACTIVITY_RECOGNITION);
  if (Number(Platform.Version) >= 33 && PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS) {
    permissions.push(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
  }
  if (permissions.length === 0) return true;
  const result = await PermissionsAndroid.requestMultiple(permissions as never[]);
  return permissions.every((p) => result[p as keyof typeof result] === PermissionsAndroid.RESULTS.GRANTED);
}

export function StepTrackerScreen() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [pairCodeInput, setPairCodeInput] = useState('');
  const [pairingBusy, setPairingBusy] = useState(false);

  const [nativeStatus, setNativeStatus] = useState<NativeStepStatus | null>(null);
  const [trackingBusy, setTrackingBusy] = useState(false);

  const [profile, setProfile] = useState<UserProfile>(DEFAULT_PROFILE);
  const [stepsByDate, setStepsByDate] = useState<Record<string, DailyStepsRecord>>({});
  const [selectedDate, setSelectedDate] = useState(formatLocalDateISO());

  const [message, setMessage] = useState<string | null>(null);
  const [manualStepsInput, setManualStepsInput] = useState('');
  const [manualPace, setManualPace] = useState<StepPace>('normal');

  const [showProfileModal, setShowProfileModal] = useState(false);
  const [draftWeight, setDraftWeight] = useState(String(DEFAULT_PROFILE.currentWeightKg));
  const [draftHeight, setDraftHeight] = useState(String(DEFAULT_PROFILE.heightCm));
  const [draftGoal, setDraftGoal] = useState(String(DEFAULT_PROFILE.dailyStepGoal));
  const [draftGender, setDraftGender] = useState<'male' | 'female'>(DEFAULT_PROFILE.gender);

  const todayISO = formatLocalDateISO();
  const recentDates = useMemo(() => {
    const defaultWeek = getRecentDatesISO(7);
    if (defaultWeek.includes(selectedDate)) return defaultWeek;
    return getRecentDatesISO(7, selectedDate);
  }, [selectedDate]);

  const saveStepsLocal = useCallback(async (data: Record<string, DailyStepsRecord>) => {
    try {
      await AsyncStorage.setItem(STORAGE_KEYS.STEPS_BY_DATE, JSON.stringify(data));
    } catch {
      // ignore local cache write error
    }
  }, []);

  const saveProfileLocal = useCallback(async (next: UserProfile) => {
    setProfile(next);
    setDraftWeight(String(next.currentWeightKg));
    setDraftHeight(String(next.heightCm));
    setDraftGoal(String(next.dailyStepGoal));
    setDraftGender(next.gender);
    try {
      await AsyncStorage.setItem(STORAGE_KEYS.USER_PROFILE, JSON.stringify(next));
    } catch {
      // ignore local cache write error
    }
  }, []);

  // Load cached local data first
  useEffect(() => {
    const loadCache = async () => {
      try {
        const [stepsRaw, profileRaw] = await Promise.all([
          AsyncStorage.getItem(STORAGE_KEYS.STEPS_BY_DATE),
          AsyncStorage.getItem(STORAGE_KEYS.USER_PROFILE),
        ]);
        if (stepsRaw) setStepsByDate(JSON.parse(stepsRaw));
        if (profileRaw) {
          const parsed = { ...DEFAULT_PROFILE, ...JSON.parse(profileRaw) };
          await saveProfileLocal(parsed);
        }
      } catch {
        // ignore cache error
      }
    };
    void loadCache();
  }, [saveProfileLocal]);

  // Listen to Firebase Auth state (persisted once paired)
  useEffect(() => {
    return onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
  }, []);

  const refreshNativeStatus = useCallback(() => {
    try {
      setNativeStatus(StepTrackerNative.getStatus());
    } catch {
      // Web or unsupported environment
    }
  }, []);

  // Pull Web profile + 7-day steps from Firestore + /setup so Mobile & Web stay 100% synced
  const syncFromWeb = useCallback(
    async (activeUser: User) => {
      try {
        const token = await activeUser.getIdToken();
        const setup = await stepTrackerRequest<StepTrackerSetup>('setup', { date: todayISO }, token);

        const nextProfile: UserProfile = {
          ...profile,
          currentWeightKg: Math.max(30, Number(setup.currentWeightKg) || 70),
          heightCm: Math.max(80, Number(setup.heightCm) || 170),
          gender: setup.gender === 'female' ? 'female' : 'male',
          dailyStepGoal: Math.max(500, Number(setup.dailyStepGoal) || 10000),
        };
        await saveProfileLocal(nextProfile);

        setStepsByDate((prev) => {
          const merged = { ...prev };
          const curToday = merged[todayISO] || {
            date: todayISO,
            totalSteps: 0,
            mobileSteps: 0,
            sessions: [],
          };
          const mobileSteps = Math.max(curToday.mobileSteps, Number(setup.initialSteps) || 0);
          const totalSteps = Math.max(curToday.totalSteps, Number(setup.totalSteps) || mobileSteps);
          merged[todayISO] = { ...curToday, mobileSteps, totalSteps };
          void saveStepsLocal(merged);
          return merged;
        });

        return setup;
      } catch (err) {
        setMessage(err instanceof Error ? err.message : 'Could not sync with AfzyFit Web.');
        return null;
      }
    },
    [profile, saveProfileLocal, saveStepsLocal, todayISO]
  );

  // Real-time Firestore listener for ALL day-wise step records (Web <-> Mobile live sync)
  useEffect(() => {
    if (!user) return;
    const unsub = onSnapshot(
      collection(db, 'users', user.uid, 'steps'),
      (snap) => {
        setStepsByDate((prev) => {
          const next = { ...prev };
          snap.forEach((docSnap) => {
            const d = docSnap.id;
            const data = docSnap.data() as Partial<DailyStepsRecord>;
            next[d] = {
              date: d,
              totalSteps: Math.max(0, Number(data.totalSteps) || 0),
              mobileSteps: Math.max(0, Number(data.mobileSteps) || 0),
              sessions: Array.isArray(data.sessions) ? (data.sessions as StepSession[]) : [],
              trackerActive: Boolean(data.trackerActive),
            };
          });
          void saveStepsLocal(next);
          return next;
        });
      },
      () => {
        // Ignore transient offline listener errors; /setup fallback still works
      }
    );
    return () => unsub();
  }, [user, saveStepsLocal]);

  // Start persistent background step tracking (Android foreground notification bar)
  const startBackgroundTracking = useCallback(
    async (activeUser: User) => {
      setTrackingBusy(true);
      setMessage(null);
      try {
        if (Platform.OS === 'web') {
          setMessage('Synced with AfzyFit Web. Install the Android APK to run the persistent notification-bar pedometer.');
          return;
        }
        const granted = await requestStepPermissions();
        if (!granted) {
          throw new Error('Allow Physical Activity & Notifications so the step counter stays active in the notification bar.');
        }

        const setup = await syncFromWeb(activeUser);
        const startFromSteps = Math.max(0, Number(setup?.initialSteps) || 0);

        const nextStatus = await StepTrackerNative.startTracking(
          activeUser.uid,
          activeUser.refreshToken,
          appConfig.apiKey,
          SYNC_URL,
          todayISO,
          startFromSteps
        );
        setNativeStatus(nextStatus);
        if (!nextStatus.sensorAvailable) {
          throw new Error('This device does not expose a hardware step sensor.');
        }
        setMessage(`Notification-bar tracking ON — continuing from ${startFromSteps.toLocaleString()} steps.`);
      } catch (err) {
        setMessage(err instanceof Error ? err.message : 'Could not start background tracking.');
      } finally {
        setTrackingBusy(false);
      }
    },
    [syncFromWeb, todayISO]
  );

  const stopBackgroundTracking = useCallback(async () => {
    if (!user) return;
    setTrackingBusy(true);
    try {
      const currentMobileSteps = nativeStatus?.steps ?? stepsByDate[todayISO]?.mobileSteps ?? 0;
      await stepTrackerRequest(
        'sync',
        {
          date: nativeStatus?.date || todayISO,
          steps: currentMobileSteps,
          trackerActive: false,
        },
        await user.getIdToken()
      );
      await StepTrackerNative.stopTracking();
      refreshNativeStatus();
      setMessage('Background step tracking paused manually.');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Could not stop tracking.');
    } finally {
      setTrackingBusy(false);
    }
  }, [nativeStatus, refreshNativeStatus, stepsByDate, todayISO, user]);

  // Auto-resume / keep synced when paired & app returns to foreground
  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    const init = async () => {
      await syncFromWeb(user);
      if (Platform.OS !== 'web') {
        try {
          const st = StepTrackerNative.getStatus();
          if (!cancelled) setNativeStatus(st);
          // Pedometer / Step Go behavior: keep running unless user manually paused
          if (!st.configured || (!st.tracking && !st.pausedByUser)) {
            await startBackgroundTracking(user);
          }
        } catch {
          refreshNativeStatus();
        }
      }
    };

    void init();
    const poll = setInterval(() => {
      refreshNativeStatus();
    }, 10_000);

    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        refreshNativeStatus();
        void syncFromWeb(user);
      }
    });

    return () => {
      cancelled = true;
      clearInterval(poll);
      sub.remove();
    };
  }, [user, refreshNativeStatus, startBackgroundTracking, syncFromWeb]);

  const handlePairWithWeb = async () => {
    const normalized = pairCodeInput.replace(/[^a-fA-F0-9]/g, '').toUpperCase();
    if (normalized.length !== 16) {
      setMessage('Enter the 16-character pairing code from AfzyFit Web (Steps → Pair phone app).');
      return;
    }
    setPairingBusy(true);
    setMessage(null);
    try {
      const result = await stepTrackerRequest<{ token: string }>('pair', { code: normalized });
      await signInWithCustomToken(auth, result.token);
      setPairCodeInput('');
      setMessage('Paired with AfzyFit Web! Continuing from your existing steps.');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Pairing code expired or invalid.');
    } finally {
      setPairingBusy(false);
    }
  };

  const handleManualAdd = async () => {
    const steps = Math.round(Number(manualStepsInput));
    if (!Number.isFinite(steps) || steps < 1 || steps > 100000) {
      const msg = 'Enter a step count between 1 and 100,000.';
      if (Platform.OS === 'web') setMessage(msg);
      else Alert.alert('Invalid steps', msg);
      return;
    }

    const metrics = calculateStepMetrics(
      steps,
      profile.currentWeightKg,
      profile.heightCm,
      profile.gender,
      manualPace
    );
    const newSession: StepSession = {
      id: `manual-${Date.now()}`,
      date: selectedDate,
      startedAt: new Date().toISOString(),
      durationSeconds: metrics.durationSeconds,
      steps,
      distanceKm: metrics.distanceKm,
      caloriesBurned: metrics.caloriesBurned,
      pace: manualPace,
      source: 'manual',
    };

    // Optimistically update local state
    setStepsByDate((prev) => {
      const cur = prev[selectedDate] || { date: selectedDate, totalSteps: 0, mobileSteps: 0, sessions: [] };
      const next = {
        ...prev,
        [selectedDate]: {
          ...cur,
          totalSteps: cur.totalSteps + steps,
          sessions: [newSession, ...cur.sessions],
        },
      };
      void saveStepsLocal(next);
      return next;
    });
    setManualStepsInput('');

    // Sync manual session to Web/Firestore when paired
    if (user) {
      try {
        await stepTrackerRequest('manual-session', { session: newSession }, await user.getIdToken());
        setMessage(`Added ${steps.toLocaleString()} ${manualPace}-pace steps & synced to Web.`);
      } catch (err) {
        setMessage(err instanceof Error ? err.message : 'Saved locally, but Web sync failed.');
      }
    } else {
      setMessage(`Added ${steps.toLocaleString()} ${manualPace}-pace steps locally.`);
    }
  };

  const handleSaveProfileModal = async () => {
    const w = Math.max(30, Math.min(300, Number(draftWeight) || profile.currentWeightKg));
    const h = Math.max(100, Math.min(240, Number(draftHeight) || profile.heightCm));
    const g = Math.max(1000, Math.min(50000, Math.round(Number(draftGoal) || profile.dailyStepGoal)));
    await saveProfileLocal({
      ...profile,
      currentWeightKg: w,
      heightCm: h,
      dailyStepGoal: g,
      gender: draftGender,
    });
    setShowProfileModal(false);
    setMessage(`Updated body metrics: ${w} kg · ${h} cm · ${g.toLocaleString()} step goal.`);
  };

  const isToday = selectedDate === todayISO;
  const dayRecord = stepsByDate[selectedDate] || {
    date: selectedDate,
    totalSteps: 0,
    mobileSteps: 0,
    sessions: [],
  };

  // Combine native foreground steps (when today) with Web manual steps so it continues seamlessly
  const sessionStepsSum = dayRecord.sessions.reduce((sum, s) => sum + s.steps, 0);
  const activeMobileSteps =
    isToday && nativeStatus && nativeStatus.date === todayISO
      ? Math.max(dayRecord.mobileSteps, nativeStatus.steps)
      : dayRecord.mobileSteps;
  const totalSteps = Math.max(dayRecord.totalSteps, sessionStepsSum + activeMobileSteps);
  const unattributedSteps = Math.max(0, totalSteps - sessionStepsSum - activeMobileSteps);
  const goalPercent = Math.min(100, Math.round((totalSteps / Math.max(1, profile.dailyStepGoal)) * 100));

  const dayMetrics = useMemo(() => {
    const mobileMetrics = calculateStepMetrics(
      activeMobileSteps + unattributedSteps,
      profile.currentWeightKg,
      profile.heightCm,
      profile.gender,
      'normal'
    );
    return dayRecord.sessions.reduce(
      (acc, s) => {
        const m = calculateStepMetrics(
          s.steps,
          profile.currentWeightKg,
          profile.heightCm,
          profile.gender,
          s.pace ?? 'normal'
        );
        return {
          distanceKm: Math.round((acc.distanceKm + m.distanceKm) * 100) / 100,
          caloriesBurned: acc.caloriesBurned + m.caloriesBurned,
          moveMinutes: acc.moveMinutes + m.moveMinutes,
        };
      },
      {
        distanceKm: mobileMetrics.distanceKm,
        caloriesBurned: mobileMetrics.caloriesBurned,
        moveMinutes: mobileMetrics.moveMinutes,
      }
    );
  }, [activeMobileSteps, unattributedSteps, dayRecord.sessions, profile]);

  const moveGoalPercent = Math.min(
    100,
    Math.round((dayMetrics.moveMinutes / Math.max(1, profile.dailyMoveGoalMin)) * 100)
  );

  const weeklyStats = useMemo(() => {
    const bars = recentDates.map((d) => {
      const rec = stepsByDate[d];
      const steps =
        d === todayISO
          ? totalSteps
          : rec?.totalSteps ?? 0;
      return {
        date: d,
        shortLabel: new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short' }).slice(0, 1),
        dayNum: d.slice(8),
        steps,
      };
    });
    const weeklyTotal = bars.reduce((s, b) => s + b.steps, 0);
    const dailyAvg = Math.round(weeklyTotal / 7);
    const allCounts = Object.values(stepsByDate).map((r) => r.totalSteps);
    const personalBest = Math.max(totalSteps, ...(allCounts.length ? allCounts : [0]));

    let streak = 0;
    for (let i = bars.length - 1; i >= 0; i--) {
      if (bars[i].steps >= profile.dailyStepGoal) streak++;
      else if (i < bars.length - 1) break;
    }
    return { bars, weeklyTotal, dailyAvg, personalBest, streak };
  }, [recentDates, stepsByDate, todayISO, totalSteps, profile.dailyStepGoal]);

  const parsedManualSteps = Math.round(Number(manualStepsInput));
  const manualPreview =
    Number.isFinite(parsedManualSteps) && parsedManualSteps >= 1 && parsedManualSteps <= 100000
      ? calculateStepMetrics(
          parsedManualSteps,
          profile.currentWeightKg,
          profile.heightCm,
          profile.gender,
          manualPace
        )
      : null;

  const isTrackingOn = Boolean(nativeStatus?.tracking);
  const outerR = 84;
  const outerC = 2 * Math.PI * outerR;
  const innerR = 66;
  const innerC = 2 * Math.PI * innerR;
  const maxChartSteps = Math.max(profile.dailyStepGoal, ...weeklyStats.bars.map((b) => b.steps), 1000);

  if (!authReady) {
    return (
      <SafeAreaView style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator color="#EF4444" size="large" />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Top Bar */}
        <View style={styles.topBar}>
          <View>
            <Text style={styles.brandLabel}>AFZYFIT · STEP GO ENGINE</Text>
            <Text style={styles.title}>Steps &amp; Activity</Text>
          </View>
          <TouchableOpacity
            style={styles.profilePill}
            onPress={() => setShowProfileModal(true)}
            activeOpacity={0.8}
          >
            <Text style={styles.profilePillText}>
              {profile.currentWeightKg} kg · {profile.heightCm} cm
            </Text>
          </TouchableOpacity>
        </View>

        {/* Web Pairing & Sync Banner */}
        {!user ? (
          <View style={styles.pairCard}>
            <Text style={styles.cardTitle}>Pair with AfzyFit Web</Text>
            <Text style={styles.cardSub}>
              On AfzyFit Web, open Steps → Pair phone app and enter the 16-character code once. Your steps will continue from your existing Web count and stay in your notification bar.
            </Text>
            <View style={styles.manualRow}>
              <TextInput
                style={styles.input}
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={19}
                placeholder="ABCD EFGH 1234 5678"
                placeholderTextColor="#71717A"
                value={pairCodeInput}
                onChangeText={setPairCodeInput}
              />
              <TouchableOpacity
                style={styles.addBtn}
                disabled={pairingBusy}
                onPress={() => void handlePairWithWeb()}
                activeOpacity={0.85}
              >
                <Text style={styles.addBtnText}>{pairingBusy ? '...' : 'Pair'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <View style={styles.syncBanner}>
            <View style={{ flex: 1 }}>
              <Text style={styles.syncTitle}>Connected to AfzyFit Web</Text>
              <Text style={styles.syncSub}>
                {isTrackingOn
                  ? 'Notification-bar pedometer active · Auto-syncing'
                  : Platform.OS === 'web'
                  ? 'Synced with Web profile & Firestore'
                  : 'Tracking paused manually'}
              </Text>
            </View>
            <TouchableOpacity
              style={styles.syncRefreshBtn}
              onPress={() => void syncFromWeb(user)}
              activeOpacity={0.8}
            >
              <Text style={styles.syncRefreshText}>Sync</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* 7-Day Date Strip with Week Navigation (browse any day-wise record) */}
        <View style={styles.dateNavRow}>
          <TouchableOpacity
            style={styles.weekNavBtn}
            onPress={() => setSelectedDate((prev) => shiftDateISO(prev, -7))}
            activeOpacity={0.8}
          >
            <Text style={styles.weekNavText}>‹</Text>
          </TouchableOpacity>

          <View style={[styles.dateStrip, { flex: 1 }]}>
            {weeklyStats.bars.map((item) => {
              const active = item.date === selectedDate;
              const hitGoal = item.steps >= profile.dailyStepGoal;
              return (
                <TouchableOpacity
                  key={item.date}
                  style={[styles.dateChip, active && styles.dateChipActive]}
                  onPress={() => setSelectedDate(item.date)}
                  activeOpacity={0.8}
                >
                  <Text style={[styles.dateWeekday, active && styles.dateTextActive]}>{item.shortLabel}</Text>
                  <Text style={[styles.dateDayNum, active && styles.dateTextActive]}>{item.dayNum}</Text>
                  <View style={[styles.dateDot, hitGoal ? styles.dotGoal : item.steps > 0 ? styles.dotHasData : styles.dotEmpty]} />
                </TouchableOpacity>
              );
            })}
          </View>

          <TouchableOpacity
            style={styles.weekNavBtn}
            onPress={() => setSelectedDate((prev) => {
              const next = shiftDateISO(prev, 7);
              return next > todayISO ? todayISO : next;
            })}
            activeOpacity={0.8}
          >
            <Text style={styles.weekNavText}>›</Text>
          </TouchableOpacity>
        </View>
        {selectedDate !== todayISO && (
          <TouchableOpacity
            style={styles.jumpTodayBtn}
            onPress={() => setSelectedDate(todayISO)}
            activeOpacity={0.8}
          >
            <Text style={styles.jumpTodayText}>Jump to Today ({todayISO})</Text>
          </TouchableOpacity>
        )}

        {/* Google Fit Dual-Ring Hero Card */}
        <View style={styles.heroCard}>
          <View style={styles.heroHeaderRow}>
            <Text style={styles.heroDateText}>{isToday ? `Today · ${selectedDate}` : selectedDate}</Text>
            <View style={[styles.statusBadge, isTrackingOn ? styles.statusActive : styles.statusIdle]}>
              <View style={[styles.statusDot, { backgroundColor: isTrackingOn ? '#4ADE80' : '#A1A1AA' }]} />
              <Text style={styles.statusText}>
                {isTrackingOn ? 'Notification Bar ON' : 'Paused'}
              </Text>
            </View>
          </View>

          <View style={styles.ringWrapper}>
            <Svg width={200} height={200}>
              <Circle cx={100} cy={100} r={outerR} fill="none" stroke="#27272A" strokeWidth={12} />
              <Circle
                cx={100}
                cy={100}
                r={outerR}
                fill="none"
                stroke="#EF4444"
                strokeWidth={12}
                strokeLinecap="round"
                strokeDasharray={outerC}
                strokeDashoffset={outerC * (1 - goalPercent / 100)}
                transform="rotate(-90 100 100)"
              />
              <Circle cx={100} cy={100} r={innerR} fill="none" stroke="#1F2937" strokeWidth={9} />
              <Circle
                cx={100}
                cy={100}
                r={innerR}
                fill="none"
                stroke="#10B981"
                strokeWidth={9}
                strokeLinecap="round"
                strokeDasharray={innerC}
                strokeDashoffset={innerC * (1 - moveGoalPercent / 100)}
                transform="rotate(-90 100 100)"
              />
              <SvgText x={100} y={84} textAnchor="middle" fontSize={11} fill="#A1A1AA" fontWeight="600">
                STEPS
              </SvgText>
              <SvgText x={100} y={114} textAnchor="middle" fontSize={30} fill="#FFFFFF" fontWeight="bold">
                {totalSteps.toLocaleString()}
              </SvgText>
              <SvgText x={100} y={133} textAnchor="middle" fontSize={10} fill="#EF4444" fontWeight="600">
                {goalPercent}% of {profile.dailyStepGoal.toLocaleString()}
              </SvgText>
            </Svg>
          </View>

          <View style={styles.legendRow}>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: '#EF4444' }]} />
              <Text style={styles.legendText}>Phone: {activeMobileSteps.toLocaleString()}</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: '#10B981' }]} />
              <Text style={styles.legendText}>Move Min: {dayMetrics.moveMinutes}/{profile.dailyMoveGoalMin}m</Text>
            </View>
          </View>

          <View style={styles.metricsGrid}>
            <MetricTile label="Distance" value={`${dayMetrics.distanceKm} km`} accent="#F4F4F5" />
            <MetricTile label="Step Burn" value={`${dayMetrics.caloriesBurned} kcal`} accent="#FCA5A5" />
            <MetricTile label="Manual Steps" value={sessionStepsSum.toLocaleString()} accent="#6EE7B7" />
            <MetricTile
              label="Remaining"
              value={`${Math.max(0, profile.dailyStepGoal - totalSteps).toLocaleString()}`}
              accent="#FCD34D"
            />
          </View>
        </View>

        {/* Persistent Notification-Bar Background Tracking Switch */}
        {user && (
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Text style={styles.cardTitle}>Always-On Pedometer</Text>
              <Text style={styles.cardSub}>{isTrackingOn ? 'Running in notification bar' : 'Off'}</Text>
            </View>
            <Text style={styles.cardSub}>
              Once turned ON, your phone counts steps continuously in the notification bar (even when the screen is off) and continues from {activeMobileSteps.toLocaleString()} steps until you switch it OFF manually.
            </Text>

            {!isTrackingOn ? (
              <TouchableOpacity
                style={styles.primaryBtn}
                disabled={trackingBusy}
                onPress={() => void startBackgroundTracking(user)}
                activeOpacity={0.85}
              >
                <Text style={styles.primaryBtnText}>
                  {trackingBusy ? 'Starting…' : 'Turn ON Notification-Bar Tracking'}
                </Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                style={styles.stopBtn}
                disabled={trackingBusy}
                onPress={() => void stopBackgroundTracking()}
                activeOpacity={0.85}
              >
                <Text style={styles.stopBtnText}>
                  {trackingBusy ? 'Stopping…' : 'Turn OFF Tracking Manually'}
                </Text>
              </TouchableOpacity>
            )}

            {message && <Text style={styles.statusMessage}>{message}</Text>}
          </View>
        )}

        {/* Manual Step Entry (Steps + Pace ONLY, synced to Web) */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Quick Manual Step Entry</Text>
          <Text style={styles.cardSub}>
            Enter steps &amp; pace — calories &amp; distance calculate from {profile.currentWeightKg} kg · {profile.heightCm} cm and sync to Web.
          </Text>

          <View style={styles.manualRow}>
            <TextInput
              style={styles.input}
              placeholder="Enter steps (e.g. 5000)"
              placeholderTextColor="#71717A"
              value={manualStepsInput}
              onChangeText={setManualStepsInput}
              keyboardType="numeric"
              maxLength={6}
            />
            <TouchableOpacity style={styles.addBtn} onPress={() => void handleManualAdd()} activeOpacity={0.85}>
              <Text style={styles.addBtnText}>Add</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.paceRow}>
            {PACE_OPTIONS.map((opt) => {
              const active = manualPace === opt.id;
              return (
                <TouchableOpacity
                  key={opt.id}
                  style={[styles.paceChip, active && styles.paceChipActive]}
                  onPress={() => setManualPace(opt.id)}
                  activeOpacity={0.8}
                >
                  <Text style={[styles.paceLabel, active && styles.paceLabelActive]}>{opt.label}</Text>
                  <Text style={styles.paceSpm}>{opt.spm}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {manualPreview && (
            <View style={styles.previewBox}>
              <Text style={styles.previewText}>
                {manualPace.toUpperCase()} · {manualPreview.distanceKm} km · {manualPreview.caloriesBurned} kcal · ~{manualPreview.estimatedMinutes} min
              </Text>
            </View>
          )}
        </View>

        {/* Google Fit 7-Day Activity & Insights */}
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardTitle}>7-Day Step Trend</Text>
            <Text style={styles.cardSub}>Goal: {profile.dailyStepGoal.toLocaleString()}/day</Text>
          </View>

          <View style={styles.chartWrap}>
            <Svg width="100%" height={150} viewBox="0 0 320 150">
              {(() => {
                const goalY = 120 - Math.round((profile.dailyStepGoal / maxChartSteps) * 100);
                return (
                  <Line
                    x1={10}
                    y1={goalY}
                    x2={310}
                    y2={goalY}
                    stroke="#52525B"
                    strokeDasharray="4,4"
                    strokeWidth={1.2}
                  />
                );
              })()}
              {weeklyStats.bars.map((bar, idx) => {
                const barH = Math.max(4, Math.round((bar.steps / maxChartSteps) * 100));
                const x = 18 + idx * 42;
                const y = 120 - barH;
                const active = bar.date === selectedDate;
                const hit = bar.steps >= profile.dailyStepGoal;
                return (
                  <React.Fragment key={bar.date}>
                    <Rect
                      x={x}
                      y={y}
                      width={24}
                      height={barH}
                      rx={6}
                      fill={active ? '#EF4444' : hit ? '#10B981' : '#3F3F46'}
                    />
                    <SvgText x={x + 12} y={138} textAnchor="middle" fontSize={10} fill={active ? '#FFFFFF' : '#A1A1AA'}>
                      {bar.shortLabel}
                    </SvgText>
                  </React.Fragment>
                );
              })}
            </Svg>
          </View>

          <View style={styles.metricsGrid}>
            <MetricTile label="7-Day Total" value={weeklyStats.weeklyTotal.toLocaleString()} accent="#F4F4F5" />
            <MetricTile label="Daily Avg" value={weeklyStats.dailyAvg.toLocaleString()} accent="#F4F4F5" />
            <MetricTile label="Goal Streak" value={`${weeklyStats.streak}d`} accent="#6EE7B7" />
            <MetricTile label="Personal Best" value={weeklyStats.personalBest.toLocaleString()} accent="#FCD34D" />
          </View>
        </View>

        {/* Manual Sessions List */}
        {dayRecord.sessions.length > 0 && (
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Text style={styles.cardTitle}>Manual Sessions · {selectedDate}</Text>
              <Text style={styles.cardSub}>{dayRecord.sessions.length} entries</Text>
            </View>
            <View style={styles.sessionsList}>
              {dayRecord.sessions.map((s) => (
                <View key={s.id} style={styles.sessionRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.sessionSteps}>
                      {s.steps.toLocaleString()} steps{' '}
                      <Text style={styles.sessionBadge}>{s.pace ? s.pace.toUpperCase() : 'MANUAL'}</Text>
                    </Text>
                    <Text style={styles.sessionMeta}>
                      {s.distanceKm} km · {s.caloriesBurned} kcal · ~{Math.max(1, Math.round(s.durationSeconds / 60))} min
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          </View>
        )}
      </ScrollView>

      {/* Body Metrics Modal */}
      <Modal visible={showProfileModal} transparent animationType="fade" onRequestClose={() => setShowProfileModal(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Body Metrics &amp; Step Goal</Text>
            <Text style={styles.modalSub}>Auto-syncs with AfzyFit Web when paired.</Text>

            <Text style={styles.fieldLabel}>Weight (kg)</Text>
            <TextInput style={styles.modalInput} value={draftWeight} onChangeText={setDraftWeight} keyboardType="numeric" />

            <Text style={styles.fieldLabel}>Height (cm)</Text>
            <TextInput style={styles.modalInput} value={draftHeight} onChangeText={setDraftHeight} keyboardType="numeric" />

            <Text style={styles.fieldLabel}>Daily Step Goal</Text>
            <TextInput style={styles.modalInput} value={draftGoal} onChangeText={setDraftGoal} keyboardType="numeric" />

            <Text style={styles.fieldLabel}>Gender</Text>
            <View style={styles.genderRow}>
              {(['male', 'female'] as const).map((g) => (
                <TouchableOpacity
                  key={g}
                  style={[styles.genderBtn, draftGender === g && styles.genderBtnActive]}
                  onPress={() => setDraftGender(g)}
                >
                  <Text style={[styles.genderBtnText, draftGender === g && styles.paceLabelActive]}>
                    {g.toUpperCase()}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.cancelBtn} onPress={() => setShowProfileModal(false)}>
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.saveBtn} onPress={() => void handleSaveProfileModal()}>
                <Text style={styles.saveBtnText}>Save</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function MetricTile({ label, value, accent }: { label: string; value: string; accent: string }) {
  return (
    <View style={styles.metricTile}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={[styles.metricValue, { color: accent }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#09090B' },
  scrollContent: { padding: 16, paddingBottom: 36, gap: 14 },
  topBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  brandLabel: { fontSize: 10, fontWeight: '700', letterSpacing: 1, color: '#EF4444' },
  title: { fontSize: 22, fontWeight: '800', color: '#FFFFFF', marginTop: 2 },
  profilePill: {
    backgroundColor: '#18181E',
    borderWidth: 1,
    borderColor: '#27272A',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
  },
  profilePillText: { color: '#E4E4E7', fontSize: 12, fontWeight: '600' },

  pairCard: {
    backgroundColor: '#18181E',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#EF4444',
    padding: 16,
    gap: 10,
  },
  syncBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#052E16',
    borderColor: '#166534',
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 10,
  },
  syncTitle: { color: '#4ADE80', fontSize: 12, fontWeight: '700' },
  syncSub: { color: '#D1FAE5', fontSize: 11, marginTop: 2 },
  syncRefreshBtn: { backgroundColor: '#166534', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10 },
  syncRefreshText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },

  dateNavRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  weekNavBtn: {
    width: 28,
    height: 46,
    borderRadius: 12,
    backgroundColor: '#121216',
    borderWidth: 1,
    borderColor: '#27272A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekNavText: { color: '#E4E4E7', fontSize: 18, fontWeight: '700' },
  jumpTodayBtn: {
    alignSelf: 'center',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: '#450A0A',
    borderWidth: 1,
    borderColor: '#EF4444',
  },
  jumpTodayText: { color: '#FCA5A5', fontSize: 11, fontWeight: '700' },
  dateStrip: { flexDirection: 'row', justifyContent: 'space-between', gap: 4 },
  dateChip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: 14,
    backgroundColor: '#121216',
    borderWidth: 1,
    borderColor: '#1F1F26',
  },
  dateChipActive: { backgroundColor: '#DC2626', borderColor: '#EF4444' },
  dateWeekday: { fontSize: 10, color: '#A1A1AA', fontWeight: '600' },
  dateDayNum: { fontSize: 13, color: '#F4F4F5', fontWeight: '700', marginTop: 2 },
  dateTextActive: { color: '#FFFFFF' },
  dateDot: { width: 5, height: 5, borderRadius: 3, marginTop: 4 },
  dotGoal: { backgroundColor: '#10B981' },
  dotHasData: { backgroundColor: '#EF4444' },
  dotEmpty: { backgroundColor: 'transparent' },

  heroCard: {
    backgroundColor: '#121216',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#27272A',
    padding: 18,
  },
  heroHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  heroDateText: { color: '#A1A1AA', fontSize: 12, fontWeight: '600' },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  statusActive: { backgroundColor: '#052E16', borderColor: '#166534' },
  statusIdle: { backgroundColor: '#18181E', borderColor: '#27272A' },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  statusText: { color: '#E4E4E7', fontSize: 11, fontWeight: '600' },

  ringWrapper: { alignItems: 'center', justifyContent: 'center', marginVertical: 10 },
  legendRow: { flexDirection: 'row', justifyContent: 'center', gap: 18, marginBottom: 14 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendText: { color: '#D4D4D8', fontSize: 12, fontWeight: '600' },

  metricsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  metricTile: {
    width: '48.5%',
    backgroundColor: '#18181E',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#27272A',
    padding: 12,
  },
  metricLabel: { color: '#A1A1AA', fontSize: 11, fontWeight: '500' },
  metricValue: { fontSize: 17, fontWeight: '800', marginTop: 3 },

  card: {
    backgroundColor: '#121216',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#27272A',
    padding: 16,
    gap: 10,
  },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTitle: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  cardSub: { color: '#A1A1AA', fontSize: 12, lineHeight: 17 },

  primaryBtn: { backgroundColor: '#DC2626', borderRadius: 14, paddingVertical: 13, alignItems: 'center' },
  primaryBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  stopBtn: { backgroundColor: '#27272A', borderRadius: 14, paddingVertical: 13, alignItems: 'center', borderWidth: 1, borderColor: '#EF4444' },
  stopBtnText: { color: '#FCA5A5', fontSize: 14, fontWeight: '700' },
  statusMessage: { color: '#D4D4D8', fontSize: 12, backgroundColor: '#18181E', padding: 10, borderRadius: 10 },

  manualRow: { flexDirection: 'row', gap: 8 },
  input: {
    flex: 1,
    backgroundColor: '#09090B',
    borderWidth: 1,
    borderColor: '#27272A',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    color: '#FFFFFF',
    fontSize: 14,
  },
  addBtn: { backgroundColor: '#DC2626', borderRadius: 12, paddingHorizontal: 18, justifyContent: 'center' },
  addBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },

  paceRow: { flexDirection: 'row', gap: 8 },
  paceChip: {
    flex: 1,
    backgroundColor: '#09090B',
    borderWidth: 1,
    borderColor: '#27272A',
    borderRadius: 12,
    paddingVertical: 8,
    alignItems: 'center',
  },
  paceChipActive: { backgroundColor: '#450A0A', borderColor: '#EF4444' },
  paceLabel: { color: '#A1A1AA', fontSize: 12, fontWeight: '700' },
  paceLabelActive: { color: '#FFFFFF' },
  paceSpm: { color: '#71717A', fontSize: 10, marginTop: 2 },
  previewBox: { backgroundColor: '#052E16', borderWidth: 1, borderColor: '#166534', borderRadius: 10, padding: 9 },
  previewText: { color: '#6EE7B7', fontSize: 12, fontWeight: '600', textAlign: 'center' },

  chartWrap: { alignItems: 'center', justifyContent: 'center', paddingTop: 4 },
  sessionsList: { gap: 8 },
  sessionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#18181E',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#27272A',
  },
  sessionSteps: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  sessionBadge: { color: '#EF4444', fontSize: 10, fontWeight: '700' },
  sessionMeta: { color: '#A1A1AA', fontSize: 12, marginTop: 2 },

  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.75)', justifyContent: 'center', padding: 20 },
  modalCard: { backgroundColor: '#121216', borderRadius: 22, borderWidth: 1, borderColor: '#27272A', padding: 18, gap: 10 },
  modalTitle: { color: '#FFFFFF', fontSize: 17, fontWeight: '800' },
  modalSub: { color: '#A1A1AA', fontSize: 12 },
  fieldLabel: { color: '#D4D4D8', fontSize: 12, fontWeight: '600', marginTop: 4 },
  modalInput: {
    backgroundColor: '#09090B',
    borderWidth: 1,
    borderColor: '#27272A',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: '#FFFFFF',
    fontSize: 14,
  },
  genderRow: { flexDirection: 'row', gap: 8 },
  genderBtn: {
    flex: 1,
    backgroundColor: '#09090B',
    borderWidth: 1,
    borderColor: '#27272A',
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  genderBtnActive: { backgroundColor: '#450A0A', borderColor: '#EF4444' },
  genderBtnText: { color: '#A1A1AA', fontSize: 12, fontWeight: '700' },
  modalActions: { flexDirection: 'row', gap: 10, marginTop: 8 },
  cancelBtn: { flex: 1, backgroundColor: '#27272A', borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  cancelBtnText: { color: '#E4E4E7', fontWeight: '600' },
  saveBtn: { flex: 1, backgroundColor: '#DC2626', borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  saveBtnText: { color: '#FFFFFF', fontWeight: '700' },
});
