import { onAuthStateChanged, signInWithCustomToken, type User } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Image,
  PermissionsAndroid,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { auth, appConfig, db } from './src/firebase';
import StepTrackerNative, { type NativeStepStatus } from './src/StepTrackerNative';

const API_BASE = (
  Platform.OS === 'web' && __DEV__
    ? 'http://localhost:3000/api/step-tracker'
    : appConfig.stepTrackerApiUrl
).replace(/\/+$/, '');
const SYNC_URL = `${API_BASE}/sync`;

async function stepTrackerRequest<T>(path: string, body: unknown, idToken?: string): Promise<T> {
  const response = await fetch(`${API_BASE}/${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const result = await response.json().catch(() => ({})) as { error?: string } & T;
  if (!response.ok) throw new Error(result.error || `Step service request failed (${response.status}).`);
  return result;
}

function localDate(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

type StepTrackerSetup = {
  dailyStepGoal: number;
  initialSteps: number;
  currentWeightKg: number;
  heightCm: number;
  gender: 'male' | 'female' | 'other';
};

function walkingEstimate(steps: number, weightKg: number, heightCm: number, gender: StepTrackerSetup['gender']) {
  const strideMeters = Math.round(heightCm * (gender === 'female' ? 0.413 : 0.415)) / 100;
  const distanceKm = Math.round((Math.max(0, steps) * strideMeters / 1000) * 100) / 100;
  const calories = Math.round(distanceKm * Math.max(30, weightKg) * 0.72);
  return { strideMeters, distanceKm, calories };
}

async function loadProfileMetrics(
  uid: string,
  setup?: Partial<StepTrackerSetup>
): Promise<{ weightKg: number; heightCm: number; gender: StepTrackerSetup['gender'] }> {
  let profile: Record<string, unknown> = {};
  try {
    const snapshot = await getDoc(doc(db, 'users', uid));
    if (snapshot.exists()) profile = snapshot.data();
  } catch {
    // Keep using the values supplied by the step service if profile reads are unavailable.
  }
  const weightKg = Math.max(30, Number(profile.currentWeightKg ?? setup?.currentWeightKg) || 70);
  const heightCm = Math.max(80, Number(profile.heightCm ?? setup?.heightCm) || 170);
  const profileGender = profile.gender ?? setup?.gender;
  const gender: StepTrackerSetup['gender'] = profileGender === 'female' || profileGender === 'other' ? profileGender : 'male';
  return { weightKg, heightCm, gender };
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
  return permissions.every((permission) => result[permission as keyof typeof result] === PermissionsAndroid.RESULTS.GRANTED);
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [pairCode, setPairCode] = useState('');
  const [status, setStatus] = useState<NativeStepStatus | null>(null);
  const [goal, setGoal] = useState(10000);
  const [weightKg, setWeightKg] = useState(70);
  const [heightCm, setHeightCm] = useState(170);
  const [gender, setGender] = useState<StepTrackerSetup['gender']>('male');
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshStatus = useCallback(() => {
    try {
      setStatus(StepTrackerNative.getStatus());
    } catch (nativeError) {
      setError(nativeError instanceof Error ? nativeError.message : 'Step tracker is not available on this phone.');
    }
  }, []);

  const refreshGoal = useCallback(async () => {
    if (!user) return;
    const result = await stepTrackerRequest<StepTrackerSetup>(
      'setup',
      { date: localDate() },
      await user.getIdToken()
    );
    setGoal(Math.max(500, Number(result.dailyStepGoal) || 10000));
    const profileMetrics = await loadProfileMetrics(user.uid, result);
    setWeightKg(profileMetrics.weightKg);
    setHeightCm(profileMetrics.heightCm);
    setGender(profileMetrics.gender);
  }, [user]);

  const startTracking = useCallback(async (nextUser: User) => {
    setWorking(true);
    setError(null);
    try {
      const permissionGranted = await requestStepPermissions();
      if (!permissionGranted) throw new Error('Allow physical activity and notifications so the phone can count steps in the background.');

      const date = localDate();
      const setup = await stepTrackerRequest<StepTrackerSetup>(
        'setup',
        { date },
        await nextUser.getIdToken()
      );
      setGoal(Math.max(500, Number(setup.dailyStepGoal) || 10000));
      const profileMetrics = await loadProfileMetrics(nextUser.uid, setup);
      setWeightKg(profileMetrics.weightKg);
      setHeightCm(profileMetrics.heightCm);
      setGender(profileMetrics.gender);
      const nextStatus = await StepTrackerNative.startTracking(
        nextUser.uid,
        nextUser.refreshToken,
        appConfig.apiKey,
        SYNC_URL,
        date,
        Math.max(0, Number(setup.initialSteps) || 0)
      );
      setStatus(nextStatus);
      if (!nextStatus.sensorAvailable) throw new Error('This phone does not expose step data to AfzyFit.');
      if (!nextStatus.tracking) throw new Error('Phone step tracking could not start. Check permissions and reopen the app.');
    } catch (startError) {
      setError(startError instanceof Error ? startError.message : 'Could not start step tracking.');
    } finally {
      setWorking(false);
    }
  }, []);

  useEffect(() => onAuthStateChanged(auth, (nextUser) => {
    setUser(nextUser);
    setLoading(false);
  }), []);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const setup = async () => {
      try {
        const nativeStatus = StepTrackerNative.getStatus();
        if (!cancelled) setStatus(nativeStatus);
        if (!nativeStatus.configured || (!nativeStatus.tracking && !nativeStatus.pausedByUser)) {
          await startTracking(user);
        } else {
          await refreshGoal();
        }
      } catch (setupError) {
        if (!cancelled) setError(setupError instanceof Error ? setupError.message : 'Could not connect to AfzyFit.');
      }
    };
    void setup();
    const timer = setInterval(refreshStatus, 30_000);
    const appStateSubscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        try {
          const nativeStatus = StepTrackerNative.getStatus();
          if (nativeStatus.configured && !nativeStatus.tracking && !nativeStatus.pausedByUser) {
            void startTracking(user);
          } else {
            refreshStatus();
            void refreshGoal().catch((refreshError) => {
              if (!cancelled) setError(refreshError instanceof Error ? refreshError.message : 'Could not refresh the step goal.');
            });
          }
        } catch {
          refreshStatus();
        }
      }
    });
    return () => {
      cancelled = true;
      clearInterval(timer);
      appStateSubscription.remove();
    };
  }, [user, startTracking, refreshStatus, refreshGoal]);

  const pairPhone = async () => {
    const normalized = pairCode.replace(/[^a-fA-F0-9]/g, '').toUpperCase();
    if (normalized.length !== 16) {
      setError('Enter the full one-time code shown on the AfzyFit Steps page.');
      return;
    }
    setWorking(true);
    setError(null);
    try {
      const result = await stepTrackerRequest<{ token: string }>('pair', { code: normalized });
      await signInWithCustomToken(auth, result.token);
    } catch (pairError) {
      setError(pairError instanceof Error ? pairError.message : 'That code expired. Create a new one on the AfzyFit Steps page.');
    } finally {
      setWorking(false);
    }
  };

  const stopTracking = async () => {
    if (!user || !status) return;
    setWorking(true);
    try {
      await stepTrackerRequest('sync', {
        date: status.date,
        steps: status.steps,
        trackerActive: false,
      }, await user.getIdToken());
      await StepTrackerNative.stopTracking();
      refreshStatus();
    } catch (stopError) {
      setError(stopError instanceof Error ? stopError.message : 'Could not pause tracking.');
    } finally {
      setWorking(false);
    }
  };

  if (loading) {
    return <Screen><ActivityIndicator color="#ef4444" size="large" /></Screen>;
  }

  if (!user) {
    return (
      <Screen>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Brand />
          <Text style={styles.title}>Connect AfzyFit</Text>
          <Text style={styles.subtitle}>On the website, open Steps → Pair phone app and enter the code once. This phone stays connected for future step syncs.</Text>
          <TextInput
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={19}
            placeholder="ABCD EFGH 1234 5678"
            placeholderTextColor="#71717a"
            value={pairCode}
            onChangeText={setPairCode}
            style={styles.codeInput}
          />
          <PrimaryButton disabled={working} onPress={() => void pairPhone()} title={working ? 'Connecting…' : 'Connect phone'} />
          <Text style={styles.hint}>The code is only for first-time setup and expires in five minutes. Your step history stays with your AfzyFit account.</Text>
          {error ? <Text style={styles.error}>{error}</Text> : null}
        </ScrollView>
      </Screen>
    );
  }

  const stepCount = status?.steps ?? 0;
  const progress = Math.min(1, stepCount / Math.max(1, goal));
  const estimate = walkingEstimate(stepCount, weightKg, heightCm, gender);

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.content}>
        <Brand />
        <Text style={styles.title}>Daily steps</Text>
        <Text style={styles.subtitle}>Your phone tracks steps in the background and syncs them to AfzyFit.</Text>
        <View style={styles.countCard}>
          <Text style={styles.countLabel}>TODAY</Text>
          <Text style={styles.count}>{stepCount.toLocaleString()}</Text>
          <View style={styles.progressTrack}><View style={[styles.progressFill, { width: `${progress * 100}%` }]} /></View>
          <Text style={styles.goal}>{stepCount.toLocaleString()} of {goal.toLocaleString()} steps</Text>
        </View>
        <View style={styles.metricsGrid}>
          <MetricCard title="Calories burned" value={estimate.calories.toLocaleString()} unit="kcal" detail="Estimated from your weight" accent />
          <MetricCard title="Distance walked" value={estimate.distanceKm.toFixed(2)} unit="km" detail={`${estimate.strideMeters.toFixed(2)} m stride estimate`} />
          <MetricCard title="Your weight" value={weightKg.toFixed(1)} unit="kg" detail="Synced from your AfzyFit profile" />
          <MetricCard title="Daily goal" value={`${Math.round(progress * 100)}%`} detail={`${Math.max(0, goal - stepCount).toLocaleString()} steps to go`} />
        </View>
        <Text style={styles.estimateNote}>Calorie burn is an estimate using your profile weight, height and walking distance.</Text>
        <View style={styles.statusCard}>
          <View style={[styles.statusDot, status?.tracking ? styles.dotOn : styles.dotOff]} />
          <View style={styles.statusCopy}>
            <Text style={styles.statusTitle}>{status?.tracking ? 'Background tracking on' : 'Tracking paused'}</Text>
            <Text style={styles.statusText}>{status?.tracking ? 'You can close this app. The phone keeps counting.' : 'Resume tracking when you are ready.'}</Text>
          </View>
        </View>
        <PrimaryButton
          disabled={working}
          onPress={() => status?.tracking ? void stopTracking() : void startTracking(user)}
          title={working ? 'Please wait…' : status?.tracking ? 'Pause tracking' : 'Resume tracking'}
          secondary={Boolean(status?.tracking)}
        />
        <Text style={styles.hint}>A quiet, ongoing phone notification is needed while tracking runs. No GPS or trip route is collected.</Text>
        {error ? <Text style={styles.error}>{error}</Text> : null}
      </ScrollView>
    </Screen>
  );
}

function Screen({ children }: React.PropsWithChildren) {
  return <SafeAreaView style={styles.screen}><StatusBar barStyle="light-content" />{children}</SafeAreaView>;
}

function Brand() {
  return <View style={styles.brand}><Image source={require('./assets/afzyfit-icon.png')} style={styles.brandMark} /><Text style={styles.brandName}>Afzy<Text style={styles.brandAccent}>Fit</Text></Text></View>;
}

function MetricCard({ title, value, unit, detail, accent = false }: { title: string; value: string; unit?: string; detail: string; accent?: boolean }) {
  return (
    <View style={styles.metricCard}>
      <Text style={styles.metricTitle}>{title}</Text>
      <View style={styles.metricValueRow}>
        <Text style={[styles.metricValue, accent && styles.metricAccent]}>{value}</Text>
        {unit ? <Text style={styles.metricUnit}>{unit}</Text> : null}
      </View>
      <Text style={styles.metricDetail}>{detail}</Text>
    </View>
  );
}

function PrimaryButton({ title, onPress, disabled = false, secondary = false }: { title: string; onPress: () => void; disabled?: boolean; secondary?: boolean }) {
  return <Pressable disabled={disabled} onPress={onPress} style={[styles.button, secondary && styles.secondaryButton, disabled && styles.buttonDisabled]}><Text style={[styles.buttonText, secondary && styles.secondaryButtonText]}>{title}</Text></Pressable>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#09090b' },
  content: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 24, paddingVertical: 36, gap: 16 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
  brandMark: { width: 42, height: 42, borderRadius: 14, backgroundColor: '#121216' },
  brandName: { color: '#fff', fontSize: 22, fontWeight: '800' },
  brandAccent: { color: '#ef4444' },
  title: { color: '#fff', fontSize: 28, fontWeight: '800', letterSpacing: -0.5 },
  subtitle: { color: '#a1a1aa', fontSize: 15, lineHeight: 22 },
  codeInput: { minHeight: 58, borderRadius: 16, borderWidth: 1, borderColor: '#323238', backgroundColor: '#18181e', paddingHorizontal: 16, color: '#fff', fontSize: 18, fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace', letterSpacing: 2 },
  button: { minHeight: 52, borderRadius: 16, backgroundColor: '#dc2626', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18 },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  secondaryButton: { backgroundColor: '#18181e', borderWidth: 1, borderColor: '#323238' },
  secondaryButtonText: { color: '#d4d4d8' },
  buttonDisabled: { opacity: 0.55 },
  hint: { color: '#71717a', fontSize: 12, lineHeight: 18, textAlign: 'center', marginTop: 4 },
  error: { color: '#fca5a5', fontSize: 13, lineHeight: 19, textAlign: 'center', marginTop: 4 },
  countCard: { marginTop: 8, borderRadius: 28, borderWidth: 1, borderColor: '#27272a', backgroundColor: '#121216', alignItems: 'center', padding: 28, gap: 10 },
  countLabel: { color: '#a1a1aa', fontSize: 11, fontWeight: '700', letterSpacing: 1.5 },
  count: { color: '#fff', fontSize: 52, fontWeight: '800', fontVariant: ['tabular-nums'] },
  progressTrack: { width: '100%', height: 9, borderRadius: 8, backgroundColor: '#27272a', overflow: 'hidden', marginTop: 8 },
  progressFill: { height: '100%', backgroundColor: '#ef4444', borderRadius: 8 },
  goal: { color: '#a1a1aa', fontSize: 13, fontVariant: ['tabular-nums'] },
  metricsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  metricCard: { width: '48%', flexGrow: 1, minHeight: 108, justifyContent: 'center', borderRadius: 18, borderWidth: 1, borderColor: '#27272a', backgroundColor: '#18181e', padding: 14, gap: 5 },
  metricTitle: { color: '#a1a1aa', fontSize: 12, fontWeight: '600' },
  metricValueRow: { flexDirection: 'row', alignItems: 'baseline', gap: 5 },
  metricValue: { color: '#fff', fontSize: 23, fontWeight: '800', fontVariant: ['tabular-nums'] },
  metricAccent: { color: '#ff5b63' },
  metricUnit: { color: '#a1a1aa', fontSize: 12, fontWeight: '600' },
  metricDetail: { color: '#71717a', fontSize: 10, lineHeight: 14 },
  estimateNote: { color: '#71717a', fontSize: 11, lineHeight: 16, textAlign: 'center', marginTop: -6 },
  statusCard: { flexDirection: 'row', gap: 12, alignItems: 'center', borderRadius: 18, borderWidth: 1, borderColor: '#27272a', backgroundColor: '#121216', padding: 16 },
  statusDot: { width: 10, height: 10, borderRadius: 5 },
  dotOn: { backgroundColor: '#10b981' },
  dotOff: { backgroundColor: '#71717a' },
  statusCopy: { flex: 1, gap: 3 },
  statusTitle: { color: '#fff', fontSize: 14, fontWeight: '700' },
  statusText: { color: '#a1a1aa', fontSize: 12, lineHeight: 17 },
});
