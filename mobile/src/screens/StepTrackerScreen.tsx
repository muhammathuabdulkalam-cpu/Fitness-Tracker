import React, { useState, useEffect, useRef, useCallback } from 'react';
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
} from 'react-native';
import { Accelerometer } from 'expo-sensors';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Svg, { Circle, Path, Rect, Line, Text as SvgText } from 'react-native-svg';
import { useColorScheme } from 'react-native';

import {
  createStepDetectorState,
  processAccelSample,
  calculateStepMetrics,
  type StepDetectorState,
  type AccelSample,
  DEFAULT_PEDOMETER_CONFIG,
} from '../utils/pedometer';

const STORAGE_KEYS = {
  STEPS_BY_DATE: 'afzyfit_steps_by_date',
  USER_PROFILE: 'afzyfit_user_profile',
  TRACKING_STATE: 'afzyfit_tracking_state',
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
  source: 'mobile' | 'manual';
}

interface UserProfile {
  name: string;
  age: number;
  gender: 'male' | 'female';
  heightCm: number;
  currentWeightKg: number;
  goalWeightKg: number;
  dailyStepGoal: number;
  activityLevel: string;
}

const DEFAULT_PROFILE: UserProfile = {
  name: 'User',
  age: 25,
  gender: 'male',
  heightCm: 175,
  currentWeightKg: 70,
  goalWeightKg: 65,
  dailyStepGoal: 10000,
  activityLevel: 'moderate',
};

function getLocalDate(): string {
  const now = new Date();
  return now.toISOString().slice(0, 10);
}

function getLocalDateString(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function StepTrackerScreen() {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === 'dark';
  
  // Profile state
  const [profile, setProfile] = useState<UserProfile>(DEFAULT_PROFILE);
  
  // Steps data
  const [stepsByDate, setStepsByDate] = useState<Record<string, DailyStepsRecord>>({});
  const [selectedDate, setSelectedDate] = useState(getLocalDate());
  
  // Tracking state
  const [isTracking, setIsTracking] = useState(false);
  const [stepsDetected, setStepsDetected] = useState(0);
  const [cadence, setCadence] = useState(0);
  const [isWalking, setIsWalking] = useState(false);
  const [dynamicMagnitude, setDynamicMagnitude] = useState(0);
  
  // Session state
  const [sessionStartTime, setSessionStartTime] = useState<number | null>(null);
  const [sessionSteps, setSessionSteps] = useState(0);
  
  // Detector state
  const detectorStateRef = useRef<StepDetectorState>(createStepDetectorState());
  const subscriptionRef = useRef<any>(null);
  const lastStepTimeRef = useRef<number>(0);
  
  // UI state
  const [message, setMessage] = useState<string | null>(null);
  const [showManualEntry, setShowManualEntry] = useState(false);
  const [manualStepsInput, setManualStepsInput] = useState('');
  const [manualMinutesInput, setManualMinutesInput] = useState('20');

  // Load data on mount
  useEffect(() => {
    loadData();
    Accelerometer.setUpdateInterval(50); // 20Hz
  }, []);

  const loadData = async () => {
    try {
      const [stepsData, profileData] = await Promise.all([
        AsyncStorage.getItem(STORAGE_KEYS.STEPS_BY_DATE),
        AsyncStorage.getItem(STORAGE_KEYS.USER_PROFILE),
      ]);
      
      if (stepsData) {
        setStepsByDate(JSON.parse(stepsData));
      }
      if (profileData) {
        setProfile(JSON.parse(profileData));
      }
    } catch (e) {
      console.error('Failed to load data:', e);
    }
  };

  const saveStepsData = async (data: Record<string, DailyStepsRecord>) => {
    try {
      await AsyncStorage.setItem(STORAGE_KEYS.STEPS_BY_DATE, JSON.stringify(data));
    } catch (e) {
      console.error('Failed to save steps:', e);
    }
  };

  const saveProfile = async (p: UserProfile) => {
    try {
      await AsyncStorage.setItem(STORAGE_KEYS.USER_PROFILE, JSON.stringify(p));
      setProfile(p);
    } catch (e) {
      console.error('Failed to save profile:', e);
    }
  };

  // Step detection handler
  const handleAccelerometerData = useCallback(({ x, y, z }: { x: number; y: number; z: number }) => {
    const timestampMs = Date.now();
    const sample: AccelSample = { x, y, z, timestampMs, includesGravity: true };
    
    const result = processAccelSample(detectorStateRef.current, sample, DEFAULT_PEDOMETER_CONFIG);
    detectorStateRef.current = result.state;
    
    setDynamicMagnitude(result.dynamicMagnitude);
    setCadence(result.cadenceSpm);
    setIsWalking(result.isWalking);
    
    if (result.stepTriggered) {
      const now = Date.now();
      // Debounce: ignore steps too close together (< 300ms)
      if (now - lastStepTimeRef.current > 300) {
        lastStepTimeRef.current = now;
        const newSteps = detectorStateRef.current.stepsDetected;
        setStepsDetected(newSteps);
        setSessionSteps(prev => prev + (result.state.stepsDetected - stepsDetected));
        
        // Haptic feedback on step
        if (Platform.OS !== 'web') {
          Vibration.vibrate(10);
        }
      }
    }
  }, [stepsDetected]);

  // Start tracking
  const startTracking = async () => {
    if (isTracking) return;
    
    // Reset detector for new session
    detectorStateRef.current = createStepDetectorState();
    setStepsDetected(0);
    setSessionSteps(0);
    setSessionStartTime(Date.now());
    setIsTracking(true);
    setMessage('Tracking started. Put phone in pocket and walk.');
    
    subscriptionRef.current = Accelerometer.addListener(handleAccelerometerData);
    
    // Update daily record
    updateDailyRecord(true);
  };

  // Stop tracking
  const stopTracking = async () => {
    if (!isTracking) return;
    
    subscriptionRef.current?.remove();
    subscriptionRef.current = null;
    setIsTracking(false);
    
    // Save session if we have steps
    if (sessionSteps > 0 && sessionStartTime) {
      const durationSeconds = Math.round((Date.now() - sessionStartTime) / 1000);
      const metrics = calculateStepMetrics(sessionSteps, profile.currentWeightKg, profile.heightCm, profile.gender);
      
      const newSession: StepSession = {
        id: `mobile-${Date.now()}`,
        date: selectedDate,
        startedAt: new Date(sessionStartTime).toISOString(),
        durationSeconds,
        steps: sessionSteps,
        distanceKm: metrics.distanceKm,
        caloriesBurned: metrics.caloriesBurned,
        source: 'mobile',
      };
      
      await addSession(newSession);
      setMessage(`Session saved: ${sessionSteps} steps, ${metrics.distanceKm} km, ${metrics.caloriesBurned} kcal`);
    } else {
      setMessage('Tracking stopped. No steps recorded.');
    }
    
    setSessionSteps(0);
    setSessionStartTime(null);
    updateDailyRecord(false);
  };

  const updateDailyRecord = (active: boolean) => {
    setStepsByDate(prev => {
      const today = getLocalDate();
      const existing = prev[today] || { date: today, totalSteps: 0, mobileSteps: 0, sessions: [] };
      const updated = {
        ...existing,
        trackerActive: active,
        lastDeviceSyncAt: active ? new Date().toISOString() : existing.lastDeviceSyncAt,
      };
      return { ...prev, [today]: updated };
    });
  };

  const addSession = async (session: StepSession) => {
    setStepsByDate(prev => {
      const dayRecord = prev[session.date] || { date: session.date, totalSteps: 0, mobileSteps: 0, sessions: [] };
      const updated = {
        ...dayRecord,
        totalSteps: dayRecord.totalSteps + session.steps,
        mobileSteps: dayRecord.mobileSteps + (session.source === 'mobile' ? session.steps : 0),
        sessions: [...dayRecord.sessions, session],
        lastDeviceSyncAt: new Date().toISOString(),
      };
      const newData = { ...prev, [session.date]: updated };
      saveStepsData(newData);
      return newData;
    });
  };

  const deleteSession = async (date: string, sessionId: string) => {
    setStepsByDate(prev => {
      const dayRecord = prev[date];
      if (!dayRecord) return prev;
      
      const session = dayRecord.sessions.find(s => s.id === sessionId);
      if (!session) return prev;
      
      const updated = {
        ...dayRecord,
        totalSteps: Math.max(0, dayRecord.totalSteps - session.steps),
        mobileSteps: Math.max(0, dayRecord.mobileSteps - (session.source === 'mobile' ? session.steps : 0)),
        sessions: dayRecord.sessions.filter(s => s.id !== sessionId),
      };
      const newData = { ...prev, [date]: updated };
      saveStepsData(newData);
      return newData;
    });
  };

  const handleManualAdd = async () => {
    const steps = Math.round(Number(manualStepsInput));
    const minutes = Math.round(Number(manualMinutesInput));
    
    if (!Number.isFinite(steps) || steps < 1 || steps > 100000) {
      Alert.alert('Invalid', 'Enter steps between 1 and 100,000');
      return;
    }
    
    const metrics = calculateStepMetrics(steps, profile.currentWeightKg, profile.heightCm, profile.gender);
    const session: StepSession = {
      id: `manual-${Date.now()}`,
      date: selectedDate,
      startedAt: new Date().toISOString(),
      durationSeconds: Math.max(1, minutes) * 60,
      steps,
      distanceKm: metrics.distanceKm,
      caloriesBurned: metrics.caloriesBurned,
      source: 'manual',
    };
    
    await addSession(session);
    setManualStepsInput('');
    setShowManualEntry(false);
    setMessage(`Manual entry added: ${steps} steps`);
  };

  const dayRecord = stepsByDate[selectedDate] || { date: selectedDate, totalSteps: 0, mobileSteps: 0, sessions: [] };
  const totalSteps = dayRecord.totalSteps;
  const mobileSteps = dayRecord.mobileSteps;
  const manualSteps = Math.max(0, totalSteps - mobileSteps);
  const goalPercent = Math.min(100, Math.round((totalSteps / Math.max(1, profile.dailyStepGoal)) * 100));
  const metrics = calculateStepMetrics(totalSteps, profile.currentWeightKg, profile.heightCm, profile.gender);

  const today = getLocalDate();
  const isToday = selectedDate === today;
  const canManualEntry = !isToday || !dayRecord.trackerActive;

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Header */}
        <View style={styles.header}>
          <View>
            <Text style={styles.subtitle}>{profile.heightCm} cm stride · {profile.currentWeightKg} kg</Text>
            <Text style={styles.title}>Daily Steps</Text>
          </View>
        </View>

        {/* Progress Ring */}
        <View style={styles.progressSection}>
          <View style={styles.ringContainer}>
            <Svg width={180} height={180} style={styles.ringSvg}>
              <Circle
                cx={90}
                cy={90}
                r={78}
                fill="none"
                stroke="#27272A"
                strokeWidth={12}
              />
              <Circle
                cx={90}
                cy={90}
                r={78}
                fill="none"
                stroke="#EF4444"
                strokeWidth={12}
                strokeLinecap="round"
                strokeDasharray={2 * Math.PI * 78}
                strokeDashoffset={2 * Math.PI * 78 * (1 - goalPercent / 100)}
              />
              <SvgText x={90} y={80} textAnchor="middle" fontSize={8} fill="#71717A" fontWeight="600">
                Steps today
              </SvgText>
              <SvgText x={90} y={105} textAnchor="middle" fontSize={36} fill="#fff" fontWeight="bold" fontFamily="monospace">
                {totalSteps.toLocaleString()}
              </SvgText>
              <SvgText x={90} y={125} textAnchor="middle" fontSize={10} fill="#EF4444" fontWeight="600" fontFamily="monospace">
                {goalPercent}% of {profile.dailyStepGoal.toLocaleString()}
              </SvgText>
            </Svg>

            {/* Metrics Grid */}
            <View style={styles.metricsGrid}>
              <MetricCard label="Distance" value={`${metrics.distanceKm} km`} />
              <MetricCard label="Calories" value={`${metrics.caloriesBurned} kcal`} />
              <MetricCard label="Phone Steps" value={mobileSteps.toLocaleString()} />
              <MetricCard label="Manual Steps" value={manualSteps.toLocaleString()} />
            </View>
          </View>

          {/* Tracking Controls */}
          <View style={styles.trackingCard}>
            <View style={styles.trackingHeader}>
              <SvgIcon name="smartphone" size={20} color="#EF4444" />
              <Text style={styles.trackingTitle}>Phone step tracking</Text>
            </View>
            
            <Text style={[styles.trackingStatus, { color: isTracking ? '#4ADE80' : '#71717A' }]}>
              {isTracking 
                ? `Tracking active · ${sessionSteps} steps this session · ${cadence} spm`
                : 'Tracking is off. Tap to start.'}
            </Text>
            
            <Text style={styles.trackingHint}>
              Put phone in pocket. Steps counted via accelerometer.
            </Text>

            {!isTracking ? (
              <TouchableOpacity style={styles.primaryButton} onPress={startTracking} activeOpacity={0.8}>
                <Text style={styles.primaryButtonText}>Start Tracking</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity style={styles.stopButton} onPress={stopTracking} activeOpacity={0.8}>
                <Text style={styles.stopButtonText}>Stop & Save Session</Text>
              </TouchableOpacity>
            )}

            {message && (
              <Text style={styles.message}>{message}</Text>
            )}
          </View>

          {/* Manual Entry */}
          {canManualEntry && (
            <View style={styles.manualCard}>
              <Text style={styles.sectionTitle}>Manual step entry</Text>
              <Text style={styles.sectionHint}>Available while phone tracking is off or for past dates.</Text>
              
              <View style={styles.manualForm}>
                <ManualInput
                  label="Steps"
                  placeholder="Enter steps"
                  value={manualStepsInput}
                  onChangeText={setManualStepsInput}
                  keyboardType="numeric"
                  maxLength={6}
                />
                <ManualInput
                  label="Walking minutes"
                  placeholder="20"
                  value={manualMinutesInput}
                  onChangeText={setManualMinutesInput}
                  keyboardType="numeric"
                  maxLength={4}
                />
                <TouchableOpacity style={styles.primaryButton} onPress={handleManualAdd} activeOpacity={0.8}>
                  <Text style={styles.primaryButtonText}>Add steps</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* Sessions List */}
          <View style={styles.sessionsCard}>
            <View style={styles.sessionsHeader}>
              <Text style={styles.sectionTitle}>Sessions · {selectedDate}</Text>
              <Text style={styles.sectionHint}>
                {dayRecord.sessions.length} entries · {totalSteps.toLocaleString()} total steps
              </Text>
            </View>
            
            {dayRecord.sessions.length === 0 ? (
              <Text style={styles.emptyState}>
                {isTracking ? 'Walk to record a session...' : 'No sessions yet. Start tracking or add manually.'}
              </Text>
            ) : (
              <View style={styles.sessionsList}>
                {dayRecord.sessions.map((session) => (
                  <SessionRow
                    key={session.id}
                    session={session}
                    onDelete={() => deleteSession(selectedDate, session.id)}
                  />
                ))}
              </View>
            )}
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

// Components
function MetricCard({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.metricCard}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={styles.metricValue}>{value}</Text>
    </View>
  );
}

function ManualInput({ label, placeholder, value, onChangeText, keyboardType, maxLength }: {
  label: string;
  placeholder: string;
  value: string;
  onChangeText: (text: string) => void;
  keyboardType?: 'numeric' | 'default';
  maxLength?: number;
}) {
  return (
    <View style={styles.inputGroup}>
      <Text style={styles.inputLabel}>{label}</Text>
      <TextInput
        style={styles.textInput}
        placeholder={placeholder}
        value={value}
        onChangeText={onChangeText}
        keyboardType={keyboardType}
        maxLength={maxLength}
      />
    </View>
  );
}

function SessionRow({ session, onDelete }: { session: StepSession; onDelete: () => void }) {
  const durationMin = Math.max(1, Math.round(session.durationSeconds / 60));
  
  return (
    <TouchableOpacity style={styles.sessionRow} onPress={onDelete} activeOpacity={0.7}>
      <View style={styles.sessionInfo}>
        <Text style={styles.sessionSteps}>{session.steps.toLocaleString()} steps</Text>
        <Text style={styles.sessionDetails}>
          {session.distanceKm} km · {session.caloriesBurned} kcal · {durationMin} min
          {' · ' + (session.source === 'mobile' ? '📱 Phone' : '✏️ Manual')}
        </Text>
      </View>
      <SvgIcon name="trash" size={20} color="#71717A" />
    </TouchableOpacity>
  );
}

function SvgIcon({ name, size, color }: { name: string; size: number; color: string }) {
  const icons: Record<string, React.ReactElement> = {
    smartphone: (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        <Rect x="5" y="2" width="14" height="20" rx="2" ry="2" />
        <Line x1="12" y1="18" x2="12.01" y2="18" />
      </Svg>
    ),
    trash: (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        <Path d="M3 6h18" />
        <Path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
        <Path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
      </Svg>
    ),
  };
  return icons[name] || <Svg width={size} height={size} />;
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#121216',
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 100,
  },
  header: {
    marginBottom: 20,
  },
  subtitle: {
    fontSize: 11,
    color: '#71717A',
    fontWeight: '600',
    letterSpacing: 0.5,
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#fff',
    marginTop: 4,
  },
  progressSection: {
    gap: 20,
  },
  ringContainer: {
    alignItems: 'center',
  },
  ringSvg: {
    width: 180,
    height: 180,
  },
  ringProgress: {},
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 12,
    width: '100%',
    marginTop: 16,
  },
  metricCard: {
    width: '45%',
    minWidth: 140,
    padding: 16,
    backgroundColor: '#18181E',
    borderWidth: 1,
    borderColor: '#27272A',
    borderRadius: 16,
    alignItems: 'center',
  },
  metricLabel: {
    fontSize: 10,
    color: '#71717A',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  metricValue: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#fff',
    fontFamily: 'monospace',
    marginTop: 4,
  },
  trackingCard: {
    backgroundColor: '#18181E',
    borderWidth: 1,
    borderColor: '#27272A',
    borderRadius: 20,
    padding: 20,
    marginTop: 8,
  },
  trackingHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  trackingTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#fff',
  },
  trackingStatus: {
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 8,
  },
  trackingHint: {
    fontSize: 12,
    color: '#71717A',
    lineHeight: 18,
    marginBottom: 16,
  },
  primaryButton: {
    backgroundColor: '#EF4444',
    paddingVertical: 14,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 50,
  },
  primaryButtonText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: 'bold',
  },
  stopButton: {
    backgroundColor: '#27272A',
    borderWidth: 1,
    borderColor: '#EF4444',
    paddingVertical: 14,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 50,
  },
  stopButtonText: {
    color: '#EF4444',
    fontSize: 15,
    fontWeight: 'bold',
  },
  message: {
    marginTop: 12,
    padding: 12,
    backgroundColor: '#27272A',
    borderRadius: 12,
    fontSize: 13,
    color: '#E4E4E7',
    lineHeight: 18,
  },
  manualCard: {
    backgroundColor: '#18181E',
    borderWidth: 1,
    borderColor: '#27272A',
    borderRadius: 20,
    padding: 20,
    marginTop: 16,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#fff',
    marginBottom: 4,
  },
  sectionHint: {
    fontSize: 12,
    color: '#71717A',
    marginBottom: 16,
  },
  manualForm: {
    gap: 12,
  },
  inputGroup: {
    flex: 1,
  },
  inputLabel: {
    fontSize: 11,
    color: '#71717A',
    marginBottom: 6,
    fontWeight: '600',
  },
  textInput: {
    backgroundColor: '#0A0A0B',
    borderWidth: 1,
    borderColor: '#27272A',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    color: '#fff',
    fontFamily: 'monospace',
  },
  sessionsCard: {
    backgroundColor: '#18181E',
    borderWidth: 1,
    borderColor: '#27272A',
    borderRadius: 20,
    padding: 20,
    marginTop: 16,
  },
  sessionsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  sessionsList: {
    gap: 8,
  },
  sessionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#27272A',
  },
  sessionInfo: {
    flex: 1,
  },
  sessionSteps: {
    fontSize: 15,
    fontWeight: 'bold',
    color: '#fff',
    fontFamily: 'monospace',
  },
  sessionDetails: {
    fontSize: 11,
    color: '#71717A',
    marginTop: 2,
    fontFamily: 'monospace',
  },
  emptyState: {
    textAlign: 'center',
    color: '#71717A',
    paddingVertical: 24,
    fontSize: 13,
  },
});