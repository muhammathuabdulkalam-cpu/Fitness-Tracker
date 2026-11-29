import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, Pause, Play, Plus, RotateCcw, Save, Trash2 } from 'lucide-react';
import type { DailyStepsRecord, StepSession, UserProfile } from '../types/fitness';
import { calculateStepMetrics, getRecentDates } from '../utils/fitnessMath';
import {
  createStepDetectorState,
  DEFAULT_PEDOMETER_CONFIG,
  processAccelSample,
  type StepDetectorState,
} from '../utils/pedometer';
import {
  closeStepTrackingNotification,
  showStepTrackingNotification,
} from '../utils/stepTrackingNotification';

interface StepCounterViewProps {
  selectedDate: string;
  profile: UserProfile;
  stepsByDate: Record<string, DailyStepsRecord>;
  onAddSession: (date: string, session: StepSession) => void;
  onDeleteSession: (date: string, sessionId: string) => void;
}

type SensorStatus = 'idle' | 'listening' | 'sensor_active' | 'no_sensor' | 'denied';
type TrackingNotificationStatus = 'off' | 'active' | 'needs_permission';

export const StepCounterView: React.FC<StepCounterViewProps> = ({
  selectedDate,
  profile,
  stepsByDate,
  onAddSession,
  onDeleteSession,
}) => {
  const [isTracking, setIsTracking] = useState(false);
  const [isSimulatingWalk, setIsSimulatingWalk] = useState(false);
  const [sensorStatus, setSensorStatus] = useState<SensorStatus>('idle');
  const [sessionSteps, setSessionSteps] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [cadenceSpm, setCadenceSpm] = useState(0);
  const [liveDynamicAccel, setLiveDynamicAccel] = useState(0);
  const [walkConfirmState, setWalkConfirmState] = useState<{
    isWalking: boolean;
    pendingSteps: number;
    shakeRejected: boolean;
  }>({ isWalking: false, pendingSteps: 0, shakeRejected: false });
  const [waveBars, setWaveBars] = useState<number[]>(() => Array(18).fill(0.15));
  const [sensitivity, setSensitivity] = useState<'sensitive' | 'balanced' | 'strict'>('balanced');
  const [manualStepsInput, setManualStepsInput] = useState('');
  const [manualMinutesInput, setManualMinutesInput] = useState('20');
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [notificationStatus, setNotificationStatus] = useState<TrackingNotificationStatus>('off');

  const detectorRef = useRef<StepDetectorState>(createStepDetectorState());
  const sensorPacketCountRef = useRef(0);
  const syncedStepsRef = useRef(0);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const sessionDateRef = useRef<string | null>(null);

  const pedometerConfig = useMemo(() => {
    if (sensitivity === 'sensitive') {
      return {
        ...DEFAULT_PEDOMETER_CONFIG,
        peakThreshold: 0.85,
        minStepIntervalMs: 300,
        requiredConsecutiveSteps: 3,
      };
    }
    if (sensitivity === 'strict') {
      return {
        ...DEFAULT_PEDOMETER_CONFIG,
        peakThreshold: 1.35,
        minStepIntervalMs: 340,
        requiredConsecutiveSteps: 5,
      };
    }
    return DEFAULT_PEDOMETER_CONFIG;
  }, [sensitivity]);

  const sessionDate = sessionDateRef.current ?? selectedDate;
  const dayRecord = stepsByDate[sessionDate] ?? { date: sessionDate, totalSteps: 0, sessions: [] };
  const unsavedSteps = Math.max(0, sessionSteps - syncedStepsRef.current);
  const combinedTodaySteps = dayRecord.totalSteps + unsavedSteps;
  const liveSessionMetrics = calculateStepMetrics(
    sessionSteps,
    profile.currentWeightKg,
    profile.heightCm,
    profile.gender
  );
  const dayTotalMetrics = calculateStepMetrics(
    combinedTodaySteps,
    profile.currentWeightKg,
    profile.heightCm,
    profile.gender
  );

  const pushWaveBar = (dynAccel: number) => {
    const normalized = Math.min(1, Math.max(0.12, Math.abs(dynAccel) / 3.5));
    setWaveBars((prev) => [...prev.slice(1), normalized]);
  };

  useEffect(() => {
    if (!isTracking) return;
    const timer = window.setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isTracking]);

  const applyAccelSample = useCallback(
    (sample: { x: number; y: number; z: number; includesGravity: boolean }) => {
      const out = processAccelSample(
        detectorRef.current,
        {
          ...sample,
          timestampMs: Date.now(),
        },
        pedometerConfig
      );
      detectorRef.current = out.state;
      setLiveDynamicAccel(out.dynamicMagnitude);
      pushWaveBar(out.dynamicMagnitude);
      setCadenceSpm(out.cadenceSpm);
      setWalkConfirmState({
        isWalking: out.isWalking,
        pendingSteps: out.pendingSteps,
        shakeRejected: out.shakeRejected,
      });
      if (out.stepTriggered) {
        setSessionSteps(out.state.stepsDetected);
      }
    },
    [pedometerConfig]
  );

  // Real DeviceMotionEvent accelerometer listener
  useEffect(() => {
    if (!isTracking) return;

    sensorPacketCountRef.current = 0;
    setSensorStatus((prev) => (prev === 'denied' ? 'denied' : 'listening'));

    const handleMotion = (event: DeviceMotionEvent) => {
      const accelWithG = event.accelerationIncludingGravity;
      const linearAccel = event.acceleration;
      const useGravity =
        accelWithG && (accelWithG.x !== null || accelWithG.y !== null || accelWithG.z !== null);

      const x = useGravity ? accelWithG?.x ?? 0 : linearAccel?.x ?? 0;
      const y = useGravity ? accelWithG?.y ?? 0 : linearAccel?.y ?? 0;
      const z = useGravity ? accelWithG?.z ?? 0 : linearAccel?.z ?? 0;

      if (x === 0 && y === 0 && z === 0) return;

      sensorPacketCountRef.current += 1;
      setSensorStatus('sensor_active');

      applyAccelSample({
        x,
        y,
        z,
        includesGravity: Boolean(useGravity),
      });
    };

    window.addEventListener('devicemotion', handleMotion);

    const detectTimeout = window.setTimeout(() => {
      if (sensorPacketCountRef.current === 0) {
        setSensorStatus('no_sensor');
      }
    }, 1800);

    return () => {
      window.removeEventListener('devicemotion', handleMotion);
      window.clearTimeout(detectTimeout);
    };
  }, [isTracking, applyAccelSample]);

  // Walking cadence test generator running through the exact same pedometer detector
  useEffect(() => {
    if (!isTracking || !isSimulatingWalk) return;
    let tick = 0;
    const interval = window.setInterval(() => {
      tick += 1;
      const tSec = (tick * 50) / 1000;
      const verticalWave = Math.sin(2 * Math.PI * 1.9 * tSec) * 3.1;
      applyAccelSample({
        x: 0.15,
        y: 9.81 + verticalWave,
        z: 0.1,
        includesGravity: true,
      });
    }, 50);

    return () => window.clearInterval(interval);
  }, [isTracking, isSimulatingWalk, applyAccelSample]);

  // Auto-sync live steps to Firebase every 25 new steps in real time
  useEffect(() => {
    const delta = sessionSteps - syncedStepsRef.current;
    if (!isTracking || delta < 25) return;
    const calc = calculateStepMetrics(
      delta,
      profile.currentWeightKg,
      profile.heightCm,
      profile.gender
    );
    syncedStepsRef.current = sessionSteps;
    onAddSession(sessionDate, {
      id: `live-${Date.now()}`,
      date: sessionDate,
      startedAt: new Date().toISOString(),
      durationSeconds: Math.max(10, Math.round(delta / 1.8)),
      steps: delta,
      distanceKm: calc.distanceKm,
      caloriesBurned: calc.caloriesBurned,
      source: isSimulatingWalk ? 'simulation' : 'sensor',
    });
  }, [
    sessionSteps,
    isTracking,
    isSimulatingWalk,
    sessionDate,
    profile.currentWeightKg,
    profile.heightCm,
    profile.gender,
    onAddSession,
  ]);

  useEffect(() => {
    return () => {
      wakeLockRef.current?.release().catch(() => {});
    };
  }, []);

  const handleStartToggle = async () => {
    setFeedbackMsg(null);
    if (isTracking) {
      setIsTracking(false);
      setIsSimulatingWalk(false);
      setNotificationStatus('off');
      void closeStepTrackingNotification();
      wakeLockRef.current?.release().catch(() => {});
      wakeLockRef.current = null;
      return;
    }

    let permissionBlocked = false;
    const dme =
      typeof DeviceMotionEvent !== 'undefined'
        ? (DeviceMotionEvent as unknown as {
            requestPermission?: () => Promise<'granted' | 'denied'>;
          })
        : undefined;
    if (dme && typeof dme.requestPermission === 'function') {
      try {
        const permission = await dme.requestPermission();
        if (permission !== 'granted') {
          permissionBlocked = true;
        }
      } catch {
        permissionBlocked = true;
      }
    }

    if (permissionBlocked) {
      setSensorStatus('denied');
      setFeedbackMsg(
        'Browser motion sensor access was blocked. Allow Motion access on mobile, or tap Test Walk Cadence to test live step detection.'
      );
    }

    if (sessionSteps === 0 && syncedStepsRef.current === 0) {
      sessionDateRef.current = selectedDate;
    }
    setIsTracking(true);
    setNotificationStatus('needs_permission');
    void showStepTrackingNotification().then((shown) => {
      setNotificationStatus(shown ? 'active' : 'needs_permission');
      if (!shown && !permissionBlocked && 'Notification' in window) {
        setFeedbackMsg('Step tracking is on. Allow notifications in browser settings to show its status in the mobile notification bar.');
      }
    });

    const nav = navigator as unknown as {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
    };
    if (nav.wakeLock) {
      nav.wakeLock
        .request('screen')
        .then((sentinel) => {
          wakeLockRef.current = sentinel;
        })
        .catch(() => {});
    }
  };

  const handleSaveSession = () => {
    const remaining = sessionSteps - syncedStepsRef.current;
    if (sessionSteps <= 0) {
      setFeedbackMsg('Record at least 1 step before saving the session.');
      return;
    }
    if (remaining > 0) {
      const calc = calculateStepMetrics(
        remaining,
        profile.currentWeightKg,
        profile.heightCm,
        profile.gender
      );
      const newSession: StepSession = {
        id: `step-${Date.now()}`,
        date: sessionDate,
        startedAt: new Date().toISOString(),
        durationSeconds: Math.max(elapsedSeconds, Math.round(remaining / 1.8)),
        steps: remaining,
        distanceKm: calc.distanceKm,
        caloriesBurned: calc.caloriesBurned,
        source: isSimulatingWalk ? 'simulation' : 'sensor',
      };
      onAddSession(sessionDate, newSession);
    }
    const savedTotal = sessionSteps;
    const savedKcal = liveSessionMetrics.caloriesBurned;
    detectorRef.current = createStepDetectorState();
    syncedStepsRef.current = 0;
    setSessionSteps(0);
    setElapsedSeconds(0);
    setCadenceSpm(0);
    setIsTracking(false);
    setIsSimulatingWalk(false);
    setNotificationStatus('off');
    void closeStepTrackingNotification();
    sessionDateRef.current = null;
    setFeedbackMsg(`Synced ${savedTotal.toLocaleString()} steps (${savedKcal} kcal) to Firebase for ${sessionDate}.`);
  };

  const handleResetSession = () => {
    detectorRef.current = createStepDetectorState();
    syncedStepsRef.current = 0;
    setSessionSteps(0);
    setElapsedSeconds(0);
    setCadenceSpm(0);
    setLiveDynamicAccel(0);
    setWalkConfirmState({ isWalking: false, pendingSteps: 0, shakeRejected: false });
    setWaveBars(Array(18).fill(0.15));
    setIsSimulatingWalk(false);
    if (!isTracking) {
      sessionDateRef.current = null;
      setNotificationStatus('off');
      void closeStepTrackingNotification();
    }
  };

  const handleQuickAddSteps = (stepsToAdd: number, mins?: number) => {
    if (!Number.isFinite(stepsToAdd) || stepsToAdd <= 0) return;
    const calc = calculateStepMetrics(
      stepsToAdd,
      profile.currentWeightKg,
      profile.heightCm,
      profile.gender
    );
    const session: StepSession = {
      id: `manual-${Date.now()}`,
      date: selectedDate,
      startedAt: new Date().toISOString(),
      durationSeconds: Math.round((mins && mins > 0 ? mins : stepsToAdd / 100) * 60),
      steps: Math.round(stepsToAdd),
      distanceKm: calc.distanceKm,
      caloriesBurned: calc.caloriesBurned,
      source: 'manual',
    };
    onAddSession(selectedDate, session);
    setManualStepsInput('');
    setFeedbackMsg(`Added ${session.steps.toLocaleString()} steps (${session.caloriesBurned} kcal) to ${selectedDate}.`);
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const val = Number(manualStepsInput);
    const mins = Number(manualMinutesInput);
    if (!val || val <= 0) {
      setFeedbackMsg('Enter a valid positive step count.');
      return;
    }
    handleQuickAddSteps(val, mins);
  };

  const formatTimer = (sec: number) => {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return h > 0
      ? `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
      : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const goalPct = Math.min(100, Math.round((combinedTodaySteps / Math.max(1, profile.dailyStepGoal)) * 100));
  const ringRadius = 88;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - goalPct / 100);

  const weeklyStepChart = useMemo(() => {
    const [y, m, d] = selectedDate.split('-').map(Number);
    const anchor = new Date(y || new Date().getFullYear(), (m || 1) - 1, d || 1);
    return getRecentDates(7, anchor).map((iso) => ({
      date: iso.slice(5),
      steps: (stepsByDate[iso]?.totalSteps ?? 0) + (iso === sessionDate ? unsavedSteps : 0),
    }));
  }, [selectedDate, sessionDate, stepsByDate, unsavedSteps]);

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Main Mobile-First Live Motion Pedometer */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
        <section className="lg:col-span-7 bg-[#121216] border border-white/[0.08] rounded-3xl p-5 sm:p-6 flex flex-col justify-between space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/[0.06]">
            <div>
              <h2 className="text-lg sm:text-xl font-bold text-white">Live Motion Step Counter</h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                {profile.heightCm} cm ({dayTotalMetrics.strideMeters} m stride) · {profile.currentWeightKg} kg
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-[#18181E] border border-white/[0.06] rounded-xl" role="group" aria-label="Step sensitivity">
              {(['sensitive', 'balanced', 'strict'] as const).map((level) => (
                <button
                  key={level}
                  type="button"
                  onClick={() => setSensitivity(level)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-lg capitalize transition-colors whitespace-nowrap shrink-0 ${
                    sensitivity === level
                      ? 'bg-red-600 text-white'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {level}
                </button>
              ))}
            </div>
          </div>

          {/* Centerpiece Animated Ring + Thumb-Zone Controls First */}
          <div className="flex flex-col items-center gap-4">
            <div className="relative w-44 h-44 sm:w-48 sm:h-48 flex items-center justify-center shrink-0">
              {isTracking && (
                <motion.div
                  aria-hidden="true"
                  className="absolute inset-2 rounded-full border border-red-500/50"
                  animate={{ scale: [1, 1.06, 1], opacity: [0.65, 0.15, 0.65] }}
                  transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
                />
              )}
              <svg className="w-44 h-44 sm:w-48 sm:h-48 -rotate-90" viewBox="0 0 200 200" aria-hidden="true">
                <circle cx="100" cy="100" r={ringRadius} fill="none" stroke="#27272A" strokeWidth="11" />
                <motion.circle
                  cx="100"
                  cy="100"
                  r={ringRadius}
                  fill="none"
                  stroke="#EF4444"
                  strokeWidth="11"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  animate={{ strokeDashoffset: ringOffset }}
                  transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-[11px] text-zinc-400">Day Total</span>
                <motion.span
                  key={combinedTodaySteps}
                  initial={{ scale: 0.96 }}
                  animate={{ scale: 1 }}
                  transition={{ duration: 0.15 }}
                  className="text-3xl font-bold font-mono tabular-nums text-white mt-0.5"
                  data-testid="step-counter-total"
                >
                  {combinedTodaySteps.toLocaleString()}
                </motion.span>
                <span className="text-xs font-mono tabular-nums text-red-400 mt-0.5">
                  {goalPct}% of {profile.dailyStepGoal.toLocaleString()}
                </span>
              </div>
            </div>

            {/* Primary Thumb-Zone Action Bar */}
            <div className="w-full flex flex-wrap items-center gap-2">
              <motion.button
                whileTap={{ scale: 0.96 }}
                type="button"
                onClick={handleStartToggle}
                className={`flex-1 min-w-[155px] min-h-[48px] px-5 py-3 text-sm font-semibold rounded-2xl transition-colors whitespace-nowrap flex items-center justify-center gap-2 ${
                  isTracking
                    ? 'bg-zinc-100 text-zinc-950 hover:bg-white'
                    : 'bg-red-600 text-white hover:bg-red-500'
                }`}
              >
                {isTracking ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                {isTracking ? 'Stop Counting' : 'Start Counting'}
              </motion.button>

              <motion.button
                whileTap={{ scale: 0.96 }}
                type="button"
                onClick={handleSaveSession}
                disabled={sessionSteps === 0}
                className="min-h-[48px] px-4 py-3 text-sm font-semibold bg-[#18181E] border border-white/10 text-white rounded-2xl hover:bg-zinc-800 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5"
              >
                <Save className="w-4 h-4 text-red-500" />
                Save
              </motion.button>

              <button
                type="button"
                onClick={handleResetSession}
                disabled={sessionSteps === 0 && elapsedSeconds === 0}
                aria-label="Reset current step session"
                className="min-h-[48px] min-w-[48px] px-3 py-3 text-zinc-300 border border-white/10 rounded-2xl hover:bg-zinc-800 disabled:opacity-40 transition-colors flex items-center justify-center"
              >
                <RotateCcw className="w-4 h-4" />
              </button>

              {isTracking && (
                <motion.button
                  whileTap={{ scale: 0.96 }}
                  type="button"
                  onClick={() => setIsSimulatingWalk((v) => !v)}
                  className={`w-full sm:w-auto min-h-[44px] px-4 py-2.5 text-xs font-semibold rounded-2xl border transition-colors whitespace-nowrap shrink-0 ${
                    isSimulatingWalk
                      ? 'bg-red-600/20 border-red-500/60 text-red-300'
                      : 'bg-[#18181E] border-white/10 text-zinc-200 hover:bg-zinc-800'
                  }`}
                >
                  {isSimulatingWalk ? 'Stop Walk Test' : 'Test Walk Cadence'}
                </motion.button>
              )}

              {isTracking && notificationStatus !== 'active' && typeof window !== 'undefined' && 'Notification' in window && (
                <button
                  type="button"
                  onClick={() => {
                    void showStepTrackingNotification().then((shown) => {
                      setNotificationStatus(shown ? 'active' : 'needs_permission');
                      if (!shown) {
                        setFeedbackMsg('Allow notifications for AfzyFit in your browser settings to show tracking in the notification bar.');
                      } else {
                        setFeedbackMsg('Step tracking is active in your notification bar.');
                      }
                    });
                  }}
                  className="w-full sm:w-auto min-h-[44px] px-4 py-2.5 text-xs font-semibold rounded-2xl border border-white/10 bg-[#18181E] text-zinc-200 hover:bg-zinc-800"
                >
                  Enable mobile status alert
                </button>
              )}
            </div>

            {/* 2x2 Compact Session Telemetry Grid + Live Motion Waveform */}
            <div className="w-full space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="bg-[#18181E] border border-white/[0.06] rounded-2xl p-3">
                  <p className="text-[11px] text-zinc-400">Live Session</p>
                  <p className="text-xl font-bold font-mono tabular-nums text-white" data-testid="live-session-steps">
                    {sessionSteps.toLocaleString()}
                  </p>
                </div>
                <div className="bg-[#18181E] border border-white/[0.06] rounded-2xl p-3">
                  <p className="text-[11px] text-zinc-400">Session Burn</p>
                  <p className="text-xl font-bold font-mono tabular-nums text-red-400">
                    {liveSessionMetrics.caloriesBurned} <span className="text-[11px] font-normal text-zinc-400">kcal</span>
                  </p>
                </div>
                <div className="bg-[#18181E] border border-white/[0.06] rounded-2xl p-3">
                  <p className="text-[11px] text-zinc-400">Time / Cadence</p>
                  <p className="text-xs sm:text-sm font-semibold font-mono tabular-nums text-zinc-100 mt-1 whitespace-nowrap">
                    {formatTimer(elapsedSeconds)} · {cadenceSpm} spm
                  </p>
                </div>
                <div className="bg-[#18181E] border border-white/[0.06] rounded-2xl p-3">
                  <p className="text-[11px] text-zinc-400">Today&apos;s Step Calories</p>
                  <p className="text-lg font-bold font-mono tabular-nums text-red-400 mt-0.5">
                    {dayTotalMetrics.caloriesBurned} <span className="text-[10px] font-normal text-zinc-400">kcal</span>
                  </p>
                  <p className="text-[10px] font-mono tabular-nums text-zinc-400 mt-0.5">
                    {dayTotalMetrics.distanceKm} km walked
                  </p>
                </div>
              </div>

              <div className="bg-[#18181E] border border-white/[0.06] rounded-2xl p-3 space-y-2">
                <div className="flex items-center justify-between text-[11px] text-zinc-400">
                  <span className="flex items-center gap-1.5">
                    <Activity className={`w-3.5 h-3.5 ${isTracking ? 'text-red-500' : 'text-zinc-500'}`} />
                    {!isTracking
                      ? 'Motion sensor standby — tap Start Counting'
                      : isSimulatingWalk
                      ? `Walk cadence test · Δa ${liveDynamicAccel.toFixed(2)} m/s²`
                      : sensorStatus === 'sensor_active'
                      ? walkConfirmState.shakeRejected
                        ? `Shake ignored · Δa ${liveDynamicAccel.toFixed(2)} m/s²`
                        : walkConfirmState.isWalking
                        ? `Walking verified · Δa ${liveDynamicAccel.toFixed(2)} m/s²`
                        : walkConfirmState.pendingSteps > 0
                        ? `Verifying walk (${walkConfirmState.pendingSteps}/${pedometerConfig.requiredConsecutiveSteps}) · Δa ${liveDynamicAccel.toFixed(2)} m/s²`
                        : `Live sensor · Δa ${liveDynamicAccel.toFixed(2)} m/s²`
                      : sensorStatus === 'no_sensor'
                      ? 'No motion sensor on desktop — tap Test Walk Cadence'
                      : sensorStatus === 'denied'
                      ? 'Motion permission denied'
                      : 'Listening for motion sensor...'}
                  </span>
                </div>
                <div className="h-7 flex items-end gap-1" aria-hidden="true">
                  {waveBars.map((val, i) => (
                    <div
                      key={i}
                      className={`flex-1 rounded-sm transition-transform duration-100 origin-bottom ${
                        isTracking ? 'bg-red-500' : 'bg-zinc-700'
                      }`}
                      style={{ height: '100%', transform: `scaleY(${isTracking ? val : 0.16})` }}
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>

          {feedbackMsg && (
            <p className="text-xs text-red-200 bg-red-950/50 border border-red-500/30 rounded-2xl px-4 py-2.5">
              {feedbackMsg}
            </p>
          )}
        </section>

        {/* Manual / Smartwatch Sync */}
        <section className="lg:col-span-5 bg-[#121216] border border-white/[0.08] rounded-3xl p-5 sm:p-6 flex flex-col justify-between space-y-5">
          <div>
            <h3 className="text-base font-semibold text-white">Sync or Add Steps</h3>
            <p className="text-xs text-zinc-400 mt-1">
              Log treadmill or watch steps. Burn = distance × {profile.currentWeightKg} kg × 0.72 kcal/kg/km.
            </p>

            <form onSubmit={handleManualSubmit} className="mt-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="manual-steps-input" className="block text-xs font-medium text-zinc-300 mb-1">
                    Steps
                  </label>
                  <input
                    id="manual-steps-input"
                    type="number"
                    min="1"
                    max="100000"
                    placeholder="2500"
                    value={manualStepsInput}
                    onChange={(e) => setManualStepsInput(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 py-2 text-sm font-mono tabular-nums bg-[#18181E] text-white border border-white/10 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-600"
                  />
                </div>
                <div>
                  <label htmlFor="manual-mins-input" className="block text-xs font-medium text-zinc-300 mb-1">
                    Minutes
                  </label>
                  <input
                    id="manual-mins-input"
                    type="number"
                    min="1"
                    max="600"
                    value={manualMinutesInput}
                    onChange={(e) => setManualMinutesInput(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 py-2 text-sm font-mono tabular-nums bg-[#18181E] text-white border border-white/10 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-600"
                  />
                </div>
              </div>
              <motion.button
                whileTap={{ scale: 0.97 }}
                type="submit"
                className="w-full min-h-[46px] py-2.5 px-4 text-sm font-semibold bg-zinc-100 text-zinc-950 rounded-2xl hover:bg-white transition-colors flex items-center justify-center gap-2"
              >
                <Plus className="w-4 h-4" />
                Add Steps to {selectedDate}
              </motion.button>
            </form>

            <div className="mt-4 pt-4 border-t border-white/[0.06]">
              <p className="text-xs font-medium text-zinc-400 mb-2">Quick Tap Add</p>
              <div className="grid grid-cols-3 gap-2">
                {[500, 1000, 2500].map((preset) => (
                  <motion.button
                    whileTap={{ scale: 0.95 }}
                    key={preset}
                    type="button"
                    onClick={() => handleQuickAddSteps(preset)}
                    className="min-h-[44px] py-2 px-3 text-xs font-mono tabular-nums font-semibold bg-[#18181E] border border-white/10 rounded-2xl text-zinc-100 hover:border-red-500/50 transition-colors"
                  >
                    +{preset.toLocaleString()}
                  </motion.button>
                ))}
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-white/[0.06] text-xs text-zinc-400">
            Mobile tip: Keep the tab open when walking; Wake Lock helps keep step counting active.
          </div>
        </section>
      </div>

      {/* 7-Day Step Chart & Logged Sessions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
        <section className="lg:col-span-6 bg-[#121216] border border-white/[0.08] rounded-3xl p-5 sm:p-6">
          <div className="mb-4">
            <h3 className="text-base font-semibold text-white">7-Day Step Consistency</h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              Goal line: {profile.dailyStepGoal.toLocaleString()} steps/day (ending {selectedDate})
            </p>
          </div>
          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={weeklyStepChart} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#27272A" vertical={false} />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#A1A1AA' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#A1A1AA' }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#18181E',
                    borderRadius: 14,
                    border: '1px solid rgba(255,255,255,0.1)',
                    color: '#F4F4F5',
                    fontSize: 12,
                  }}
                />
                <ReferenceLine y={profile.dailyStepGoal} stroke="#FAFAFA" strokeDasharray="4 4" />
                <Bar dataKey="steps" name="Steps" fill="#EF4444" radius={[6, 6, 0, 0]} maxBarSize={28} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="lg:col-span-6 bg-[#121216] border border-white/[0.08] rounded-3xl p-5 sm:p-6">
          <div className="mb-4">
            <h3 className="text-base font-semibold text-white">Saved Sessions ({selectedDate})</h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              {dayRecord.sessions.length} session{dayRecord.sessions.length === 1 ? '' : 's'} · {dayRecord.totalSteps.toLocaleString()} steps
            </p>
          </div>

          {dayRecord.sessions.length === 0 ? (
            <p className="py-8 text-center text-sm text-zinc-500">
              No saved step sessions yet. Tap Start Counting above or add steps manually.
            </p>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {dayRecord.sessions.map((s) => (
                <div key={s.id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold font-mono tabular-nums text-white">
                      {s.steps.toLocaleString()} steps
                    </p>
                    <p className="text-xs text-zinc-400 font-mono tabular-nums mt-0.5">
                      {s.distanceKm} km · {s.caloriesBurned} kcal · {Math.max(1, Math.round(s.durationSeconds / 60))} min ·{' '}
                      {s.source === 'sensor' ? 'Motion Sensor' : s.source === 'simulation' ? 'Walk Test' : 'Manual'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteSession(selectedDate, s.id)}
                    aria-label={`Delete ${s.steps} steps session`}
                    className="min-w-[44px] min-h-[44px] flex items-center justify-center text-zinc-500 hover:text-red-400 rounded-xl transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
