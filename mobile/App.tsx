import { onAuthStateChanged, signInWithCustomToken, type User } from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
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
import { auth, appConfig, functions } from './src/firebase';
import StepTrackerNative, { type NativeStepStatus } from './src/StepTrackerNative';

const SYNC_URL = `https://asia-south1-${appConfig.projectId}.cloudfunctions.net/syncStepTracker`;
function localDate(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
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
    const getSetup = httpsCallable<{ date: string }, { dailyStepGoal: number; initialSteps: number }>(functions, 'getStepTrackerSetup');
    const result = await getSetup({ date: localDate() });
    setGoal(Math.max(500, Number(result.data.dailyStepGoal) || 10000));
  }, [user]);

  const startTracking = useCallback(async (nextUser: User) => {
    setWorking(true);
    setError(null);
    try {
      const permissionGranted = await requestStepPermissions();
      if (!permissionGranted) throw new Error('Allow physical activity and notifications so the phone can count steps in the background.');

      const date = localDate();
      const getSetup = httpsCallable<{ date: string }, { dailyStepGoal: number; initialSteps: number }>(functions, 'getStepTrackerSetup');
      const setup = await getSetup({ date });
      setGoal(Math.max(500, Number(setup.data.dailyStepGoal) || 10000));
      const nextStatus = await StepTrackerNative.startTracking(
        nextUser.uid,
        nextUser.refreshToken,
        appConfig.apiKey,
        SYNC_URL,
        date,
        Math.max(0, Number(setup.data.initialSteps) || 0)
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
      const pairTracker = httpsCallable<{ code: string }, { token: string }>(functions, 'pairStepTracker');
      const result = await pairTracker({ code: normalized });
      await signInWithCustomToken(auth, result.data.token);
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
      const sync = httpsCallable(functions, 'syncStepTracker');
      await sync({ date: status.date, steps: status.steps, trackerActive: false });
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
          <Text style={styles.subtitle}>On the website, open Steps → Pair phone app, then enter the one-time code here.</Text>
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
          <Text style={styles.hint}>This code is single-use and expires in five minutes.</Text>
          {error ? <Text style={styles.error}>{error}</Text> : null}
        </ScrollView>
      </Screen>
    );
  }

  const stepCount = status?.steps ?? 0;
  const progress = Math.min(1, stepCount / Math.max(1, goal));

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.content}>
        <Brand />
        <Text style={styles.title}>Daily steps</Text>
        <Text style={styles.subtitle}>Phone sensor tracking syncs your daily count to AfzyFit automatically.</Text>
        <View style={styles.countCard}>
          <Text style={styles.countLabel}>TODAY</Text>
          <Text style={styles.count}>{stepCount.toLocaleString()}</Text>
          <View style={styles.progressTrack}><View style={[styles.progressFill, { width: `${progress * 100}%` }]} /></View>
          <Text style={styles.goal}>{stepCount.toLocaleString()} of {goal.toLocaleString()} steps</Text>
        </View>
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
  return <View style={styles.brand}><View style={styles.brandMark}><Text style={styles.brandA}>A</Text></View><Text style={styles.brandName}>Afzy<Text style={styles.brandAccent}>Fit</Text></Text></View>;
}

function PrimaryButton({ title, onPress, disabled = false, secondary = false }: { title: string; onPress: () => void; disabled?: boolean; secondary?: boolean }) {
  return <Pressable disabled={disabled} onPress={onPress} style={[styles.button, secondary && styles.secondaryButton, disabled && styles.buttonDisabled]}><Text style={[styles.buttonText, secondary && styles.secondaryButtonText]}>{title}</Text></Pressable>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#09090b' },
  content: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 24, paddingVertical: 36, gap: 16 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
  brandMark: { width: 42, height: 42, borderRadius: 14, borderColor: '#ef4444', borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', backgroundColor: '#18181e' },
  brandA: { color: '#fff', fontSize: 22, fontWeight: '900' },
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
  statusCard: { flexDirection: 'row', gap: 12, alignItems: 'center', borderRadius: 18, borderWidth: 1, borderColor: '#27272a', backgroundColor: '#121216', padding: 16 },
  statusDot: { width: 10, height: 10, borderRadius: 5 },
  dotOn: { backgroundColor: '#10b981' },
  dotOff: { backgroundColor: '#71717a' },
  statusCopy: { flex: 1, gap: 3 },
  statusTitle: { color: '#fff', fontSize: 14, fontWeight: '700' },
  statusText: { color: '#a1a1aa', fontSize: 12, lineHeight: 17 },
});
