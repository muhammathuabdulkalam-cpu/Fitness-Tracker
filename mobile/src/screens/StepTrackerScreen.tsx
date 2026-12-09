import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  ScrollView,
  TouchableOpacity,
  Alert,
  Platform,
  Vibration,
  TextInput,
  Modal,
} from 'react-native';
import { Accelerometer } from 'expo-sensors';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Svg, { Circle, Rect, Line, Text as SvgText } from 'react-native-svg';

import {
  createStepDetectorState,
  processAccelSample,
  calculateStepMetrics,
  type StepDetectorState,
  type AccelSample,
  type StepPace,
  DEFAULT_PEDOMETER_CONFIG,
} from '../utils/pedometer';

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

function classifyCadencePace(spm: number): StepPace {
  if (spm >= 120) return 'fast';
  if (spm > 0 && spm < 92) return 'slow';
  return 'normal';
}

export function StepTrackerScreen() {
  const [profile, setProfile] = useState<UserProfile>(DEFAULT_PROFILE);
  const [stepsByDate, setStepsByDate] = useState<Record<string, DailyStepsRecord>>({});
  const [selectedDate, setSelectedDate] = useState(formatLocalDateISO());

  // Live accelerometer state
  const [isTracking, setIsTracking] = useState(false);
  const [cadence, setCadence] = useState(0);
  const [isWalking, setIsWalking] = useState(false);
  const [dynamicMagnitude, setDynamicMagnitude] = useState(0);
  const [sessionStartTime, setSessionStartTime] = useState<number | null>(null);
  const [sessionSteps, setSessionSteps] = useState(0);

  const detectorStateRef = useRef<StepDetectorState>(createStepDetectorState());
  const prevDetectorStepsRef = useRef<number>(0);
  const subscriptionRef = useRef<{ remove: () => void } | null>(null);
  const lastStepTimeRef = useRef<number>(0);

  // Manual entry (Steps + Pace only)
  const [message, setMessage] = useState<string | null>(null);
  const [manualStepsInput, setManualStepsInput] = useState('');
  const [manualPace, setManualPace] = useState<StepPace>('normal');

  // Body profile calibration modal
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [draftWeight, setDraftWeight] = useState(String(DEFAULT_PROFILE.currentWeightKg));
  const [draftHeight, setDraftHeight] = useState(String(DEFAULT_PROFILE.heightCm));
  const [draftGoal, setDraftGoal] = useState(String(DEFAULT_PROFILE.dailyStepGoal));
  const [draftGender, setDraftGender] = useState<'male' | 'female'>(DEFAULT_PROFILE.gender);

  useEffect(() => {
    void loadData();
    if (Platform.OS !== 'web') {
      Accelerometer.setUpdateInterval(50);
    }
    return () => {
      subscriptionRef.current?.remove();
      subscriptionRef.current = null;
    };
  }, []);

  const loadData = async () => {
    try {
      const [stepsData, profileData] = await Promise.all([
        AsyncStorage.getItem(STORAGE_KEYS.STEPS_BY_DATE),
        AsyncStorage.getItem(STORAGE_KEYS.USER_PROFILE),
      ]);
      if (stepsData) setStepsByDate(JSON.parse(stepsData));
      if (profileData) {
        const parsed = { ...DEFAULT_PROFILE, ...JSON.parse(profileData) };
        setProfile(parsed);
        setDraftWeight(String(parsed.currentWeightKg));
        setDraftHeight(String(parsed.heightCm));
        setDraftGoal(String(parsed.dailyStepGoal));
        setDraftGender(parsed.gender);
      }
    } catch (e) {
      console.error('Failed to load step data:', e);
    }
  };

  const saveStepsData = async (data: Record<string, DailyStepsRecord>) => {
    try {
      await AsyncStorage.setItem(STORAGE_KEYS.STEPS_BY_DATE, JSON.stringify(data));
    } catch (e) {
      console.error('Failed to save steps:', e);
    }
  };

  const saveProfile = async (next: UserProfile) => {
    try {
      await AsyncStorage.setItem(STORAGE_KEYS.USER_PROFILE, JSON.stringify(next));
      setProfile(next);
    } catch (e) {
      console.error('Failed to save profile:', e);
    }
  };

  const handleAccelerometerData = useCallback(
    ({ x, y, z }: { x: number; y: number; z: number }) => {
      const timestampMs = Date.now();
      const sample: AccelSample = { x, y, z, timestampMs, includesGravity: true };
      const result = processAccelSample(detectorStateRef.current, sample, DEFAULT_PEDOMETER_CONFIG);
      detectorStateRef.current = result.state;

      setDynamicMagnitude(result.dynamicMagnitude);
      setCadence(result.cadenceSpm);
      setIsWalking(result.isWalking);

      if (result.stepTriggered) {
        const now = Date.now();
        if (now - lastStepTimeRef.current > 280) {
          lastStepTimeRef.current = now;
          const delta = Math.max(1, result.state.stepsDetected - prevDetectorStepsRef.current);
          prevDetectorStepsRef.current = result.state.stepsDetected;
          setSessionSteps((prev) => prev + delta);
          if (Platform.OS !== 'web') {
            Vibration.vibrate(10);
          }
        }
      }
    },
    []
  );

  const updateDailyRecord = (active: boolean) => {
    const today = formatLocalDateISO();
    setStepsByDate((prev) => {
      const existing = prev[today] || { date: today, totalSteps: 0, mobileSteps: 0, sessions: [] };
      const next = {
        ...prev,
        [today]: {
          ...existing,
          trackerActive: active,
          lastDeviceSyncAt: active ? new Date().toISOString() : existing.lastDeviceSyncAt,
        },
      };
      void saveStepsData(next);
      return next;
    });
  };

  const addSession = async (session: StepSession) => {
    setStepsByDate((prev) => {
      const dayRecord = prev[session.date] || {
        date: session.date,
        totalSteps: 0,
        mobileSteps: 0,
        sessions: [],
      };
      const next = {
        ...prev,
        [session.date]: {
          ...dayRecord,
          totalSteps: dayRecord.totalSteps + session.steps,
          mobileSteps: dayRecord.mobileSteps + (session.source === 'mobile' ? session.steps : 0),
          sessions: [session, ...dayRecord.sessions],
          lastDeviceSyncAt: new Date().toISOString(),
        },
      };
      void saveStepsData(next);
      return next;
    });
  };

  const deleteSession = async (date: string, sessionId: string) => {
    setStepsByDate((prev) => {
      const dayRecord = prev[date];
      if (!dayRecord) return prev;
      const target = dayRecord.sessions.find((s) => s.id === sessionId);
      if (!target) return prev;
      const next = {
        ...prev,
        [date]: {
          ...dayRecord,
          totalSteps: Math.max(0, dayRecord.totalSteps - target.steps),
          mobileSteps: Math.max(0, dayRecord.mobileSteps - (target.source === 'mobile' ? target.steps : 0)),
          sessions: dayRecord.sessions.filter((s) => s.id !== sessionId),
        },
      };
      void saveStepsData(next);
      return next;
    });
  };

  const startTracking = async () => {
    if (isTracking) return;
    if (Platform.OS === 'web') {
      setMessage('Live accelerometer sensor works on Android/iOS devices. Use Manual Entry below on web.');
      return;
    }
    detectorStateRef.current = createStepDetectorState();
    prevDetectorStepsRef.current = 0;
    setSessionSteps(0);
    setSessionStartTime(Date.now());
    setIsTracking(true);
    setMessage('Tracking active — keep phone in pocket and walk.');
    subscriptionRef.current = Accelerometer.addListener(handleAccelerometerData);
    updateDailyRecord(true);
  };

  const stopTracking = async () => {
    if (!isTracking) return;
    subscriptionRef.current?.remove();
    subscriptionRef.current = null;
    setIsTracking(false);

    if (sessionSteps > 0 && sessionStartTime) {
      const durationSeconds = Math.max(1, Math.round((Date.now() - sessionStartTime) / 1000));
      const detectedPace = classifyCadencePace(cadence);
      const metrics = calculateStepMetrics(
        sessionSteps,
        profile.currentWeightKg,
        profile.heightCm,
        profile.gender,
        detectedPace
      );
      const today = formatLocalDateISO();
      await addSession({
        id: `mobile-${Date.now()}`,
        date: today,
        startedAt: new Date(sessionStartTime).toISOString(),
        durationSeconds,
        steps: sessionSteps,
        distanceKm: metrics.distanceKm,
        caloriesBurned: metrics.caloriesBurned,
        pace: detectedPace,
        source: 'mobile',
      });
      setSelectedDate(today);
      setMessage(`Saved ${sessionSteps.toLocaleString()} steps (${metrics.distanceKm} km · ${metrics.caloriesBurned} kcal).`);
    } else {
      setMessage('Tracking stopped. No steps recorded.');
    }

    setSessionSteps(0);
    setSessionStartTime(null);
    updateDailyRecord(false);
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
    await addSession({
      id: `manual-${Date.now()}`,
      date: selectedDate,
      startedAt: new Date().toISOString(),
      durationSeconds: metrics.durationSeconds,
      steps,
      distanceKm: metrics.distanceKm,
      caloriesBurned: metrics.caloriesBurned,
      pace: manualPace,
      source: 'manual',
    });
    setManualStepsInput('');
    setMessage(`Added ${steps.toLocaleString()} ${manualPace}-pace steps (${metrics.caloriesBurned} kcal).`);
  };

  const handleSaveProfileModal = async () => {
    const w = Math.max(30, Math.min(300, Number(draftWeight) || profile.currentWeightKg));
    const h = Math.max(100, Math.min(240, Number(draftHeight) || profile.heightCm));
    const g = Math.max(1000, Math.min(50000, Math.round(Number(draftGoal) || profile.dailyStepGoal)));
    await saveProfile({
      ...profile,
      currentWeightKg: w,
      heightCm: h,
      dailyStepGoal: g,
      gender: draftGender,
    });
    setShowProfileModal(false);
    setMessage(`Updated body metrics: ${w} kg · ${h} cm · ${g.toLocaleString()} step goal.`);
  };

  const todayISO = formatLocalDateISO();
  const isToday = selectedDate === todayISO;
  const dayRecord = stepsByDate[selectedDate] || {
    date: selectedDate,
    totalSteps: 0,
    mobileSteps: 0,
    sessions: [],
  };
  const liveExtraSteps = isToday && isTracking ? sessionSteps : 0;
  const totalSteps = dayRecord.totalSteps + liveExtraSteps;
  const goalPercent = Math.min(100, Math.round((totalSteps / Math.max(1, profile.dailyStepGoal)) * 100));

  // Aggregate metrics using each session's pace + user's body weight/height
  const dayMetrics = useMemo(() => {
    const sessionStepsSum = dayRecord.sessions.reduce((s, x) => s + x.steps, 0);
    const nonSessionSteps = Math.max(0, dayRecord.totalSteps - sessionStepsSum) + liveExtraSteps;
    const base = calculateStepMetrics(
      nonSessionSteps,
      profile.currentWeightKg,
      profile.heightCm,
      profile.gender,
      isTracking ? classifyCadencePace(cadence) : 'normal'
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
        distanceKm: base.distanceKm,
        caloriesBurned: base.caloriesBurned,
        moveMinutes: base.moveMinutes,
      }
    );
  }, [dayRecord, liveExtraSteps, profile, isTracking, cadence]);

  const moveGoalPercent = Math.min(
    100,
    Math.round((dayMetrics.moveMinutes / Math.max(1, profile.dailyMoveGoalMin)) * 100)
  );

  // Weekly Google-Fit stats & 7-day chart
  const recentDates = useMemo(() => getRecentDatesISO(7), []);
  const weeklyStats = useMemo(() => {
    const bars = recentDates.map((d) => ({
      date: d,
      shortLabel: new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short' }).slice(0, 1),
      dayNum: d.slice(8),
      steps: (stepsByDate[d]?.totalSteps ?? 0) + (d === todayISO && isTracking ? sessionSteps : 0),
    }));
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
  }, [recentDates, stepsByDate, todayISO, isTracking, sessionSteps, totalSteps, profile.dailyStepGoal]);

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

  const outerR = 84;
  const outerC = 2 * Math.PI * outerR;
  const innerR = 66;
  const innerC = 2 * Math.PI * innerR;
  const maxChartSteps = Math.max(profile.dailyStepGoal, ...weeklyStats.bars.map((b) => b.steps), 1000);

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Top Bar */}
        <View style={styles.topBar}>
          <View>
            <Text style={styles.brandLabel}>AFZYFIT · GOOGLE FIT ENGINE</Text>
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

        {/* 7-Day Date Strip */}
        <View style={styles.dateStrip}>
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

        {/* Google Fit Dual-Ring Hero Card */}
        <View style={styles.heroCard}>
          <View style={styles.heroHeaderRow}>
            <Text style={styles.heroDateText}>{isToday ? `Today · ${selectedDate}` : selectedDate}</Text>
            <View style={[styles.statusBadge, isTracking ? styles.statusActive : styles.statusIdle]}>
              <View style={[styles.statusDot, { backgroundColor: isTracking ? '#4ADE80' : '#A1A1AA' }]} />
              <Text style={styles.statusText}>
                {isTracking ? `Live · ${cadence} spm` : 'Sensor Ready'}
              </Text>
            </View>
          </View>

          <View style={styles.ringWrapper}>
            <Svg width={200} height={200}>
              {/* Outer Ring: Steps */}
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
              {/* Inner Ring: Move Minutes */}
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

          {/* Ring Legend + Google Fit 4-Metric Grid */}
          <View style={styles.legendRow}>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: '#EF4444' }]} />
              <Text style={styles.legendText}>Steps ({totalSteps.toLocaleString()})</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: '#10B981' }]} />
              <Text style={styles.legendText}>Move Min ({dayMetrics.moveMinutes}/{profile.dailyMoveGoalMin}m)</Text>
            </View>
          </View>

          <View style={styles.metricsGrid}>
            <MetricTile label="Distance" value={`${dayMetrics.distanceKm} km`} accent="#F4F4F5" />
            <MetricTile label="Step Burn" value={`${dayMetrics.caloriesBurned} kcal`} accent="#FCA5A5" />
            <MetricTile label="Move Min" value={`${dayMetrics.moveMinutes} min`} accent="#6EE7B7" />
            <MetricTile
              label="Remaining"
              value={`${Math.max(0, profile.dailyStepGoal - totalSteps).toLocaleString()}`}
              accent="#FCD34D"
            />
          </View>
        </View>

        {/* Live Pocket Sensor Card */}
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardTitle}>Live Step Sensor</Text>
            <Text style={styles.cardSub}>
              {isTracking ? (isWalking ? 'Walking detected' : 'Waiting for stride...') : '20Hz Accelerometer'}
            </Text>
          </View>

          {isTracking && (
            <View style={styles.liveStatsBox}>
              <View style={styles.liveStat}>
                <Text style={styles.liveStatLabel}>Session Steps</Text>
                <Text style={styles.liveStatVal}>{sessionSteps.toLocaleString()}</Text>
              </View>
              <View style={styles.liveStat}>
                <Text style={styles.liveStatLabel}>Cadence</Text>
                <Text style={styles.liveStatVal}>{cadence} spm</Text>
              </View>
              <View style={styles.liveStat}>
                <Text style={styles.liveStatLabel}>Pace</Text>
                <Text style={styles.liveStatVal}>{classifyCadencePace(cadence).toUpperCase()}</Text>
              </View>
            </View>
          )}

          {isTracking && (
            <View style={styles.motionBarBg}>
              <View
                style={[
                  styles.motionBarFill,
                  { width: `${Math.min(100, Math.round((dynamicMagnitude / 6) * 100))}%` },
                ]}
              />
            </View>
          )}

          {!isTracking ? (
            <TouchableOpacity style={styles.primaryBtn} onPress={startTracking} activeOpacity={0.85}>
              <Text style={styles.primaryBtnText}>Start Pocket Tracking</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity style={styles.stopBtn} onPress={stopTracking} activeOpacity={0.85}>
              <Text style={styles.stopBtnText}>Stop &amp; Save Session</Text>
            </TouchableOpacity>
          )}

          {message && <Text style={styles.statusMessage}>{message}</Text>}
        </View>

        {/* Manual Entry (Steps + Pace ONLY — no Minutes input) */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Quick Manual Step Entry</Text>
          <Text style={styles.cardSub}>
            Enter steps &amp; pace — distance, calories &amp; time auto-calculate for {profile.currentWeightKg} kg · {profile.heightCm} cm.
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
            <TouchableOpacity style={styles.addBtn} onPress={handleManualAdd} activeOpacity={0.85}>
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
              {/* Goal dashed line */}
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

        {/* Sessions History */}
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardTitle}>Sessions · {selectedDate}</Text>
            <Text style={styles.cardSub}>{dayRecord.sessions.length} entries</Text>
          </View>

          {dayRecord.sessions.length === 0 ? (
            <Text style={styles.emptyText}>No sessions recorded for {selectedDate} yet.</Text>
          ) : (
            <View style={styles.sessionsList}>
              {dayRecord.sessions.map((s) => (
                <View key={s.id} style={styles.sessionRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.sessionSteps}>
                      {s.steps.toLocaleString()} steps{' '}
                      <Text style={styles.sessionBadge}>
                        {s.source === 'mobile' ? 'SENSOR' : 'MANUAL'}
                        {s.pace ? ` · ${s.pace.toUpperCase()}` : ''}
                      </Text>
                    </Text>
                    <Text style={styles.sessionMeta}>
                      {s.distanceKm} km · {s.caloriesBurned} kcal · ~{Math.max(1, Math.round(s.durationSeconds / 60))} min
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={styles.deleteBtn}
                    onPress={() => void deleteSession(selectedDate, s.id)}
                    activeOpacity={0.7}
                  >
                    <Text style={styles.deleteBtnText}>Delete</Text>
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          )}
        </View>
      </ScrollView>

      {/* Body Metrics Calibration Modal */}
      <Modal visible={showProfileModal} transparent animationType="fade" onRequestClose={() => setShowProfileModal(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Body Metrics &amp; Step Goal</Text>
            <Text style={styles.modalSub}>Calibrates stride length, distance, and calorie burn.</Text>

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

  dateStrip: { flexDirection: 'row', justifyContent: 'space-between', gap: 6 },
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

  liveStatsBox: { flexDirection: 'row', justifyContent: 'space-between', backgroundColor: '#18181E', borderRadius: 14, padding: 12 },
  liveStat: { alignItems: 'center', flex: 1 },
  liveStatLabel: { color: '#A1A1AA', fontSize: 10 },
  liveStatVal: { color: '#FFFFFF', fontSize: 15, fontWeight: '800', marginTop: 2 },
  motionBarBg: { height: 6, borderRadius: 3, backgroundColor: '#27272A', overflow: 'hidden' },
  motionBarFill: { height: '100%', backgroundColor: '#10B981' },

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
  emptyText: { color: '#71717A', fontSize: 13, textAlign: 'center', paddingVertical: 14 },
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
  deleteBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, backgroundColor: '#27272A' },
  deleteBtnText: { color: '#FCA5A5', fontSize: 11, fontWeight: '600' },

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
