import { useCallback, useEffect, useRef, useState } from 'react';
import { Footprints } from 'lucide-react';
import type { StepSession, UserProfile } from '../types/fitness';
import { createBrowserPedometer } from '../utils/browserPedometer';
import { calculateStepMetrics, formatDateISO } from '../utils/fitnessMath';

type Walk = Pick<StepSession, 'id' | 'date' | 'startedAt' | 'steps' | 'durationSeconds'>;
type ActiveWalk = { walk: Walk; cleanup: () => void };

interface BrowserStepTrackerProps {
  accountId: string;
  visible: boolean;
  selectedDate: string;
  phoneTracking: boolean;
  profile: UserProfile;
  onSave: (date: string, session: StepSession) => Promise<void>;
}

function readWalk(key: string): Walk | null {
  try {
    const walk = JSON.parse(localStorage.getItem(key) ?? 'null') as Walk | null;
    if (walk && typeof walk.id === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(walk.date) &&
      Number.isFinite(Date.parse(walk.startedAt)) && Number.isInteger(walk.steps) && walk.steps > 0 &&
      Number.isFinite(walk.durationSeconds) && walk.durationSeconds >= 0) return walk;
  } catch {
    // Motion tracking is still available if local storage is disabled.
  }
  return null;
}

function rememberWalk(key: string, walk: Walk) {
  try {
    localStorage.setItem(key, JSON.stringify(walk));
  } catch {
    // The walk can still be saved while the page stays open.
  }
}

export function BrowserStepTracker({ accountId, visible, selectedDate, phoneTracking, profile, onSave }: BrowserStepTrackerProps) {
  const key = `afzyfit-browser-walk-${accountId}`;
  const [pending, setPending] = useState(() => readWalk(key));
  const [phase, setPhase] = useState<'idle' | 'starting' | 'tracking'>('idle');
  const [steps, setSteps] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const active = useRef<ActiveWalk | null>(null);
  const requesting = useRef<AbortController | null>(null);
  const savingWalk = useRef(false);
  const todaySelected = selectedDate === formatDateISO(new Date());
  const canTrack = visible && todaySelected && !phoneTracking;

  const saveWalk = useCallback(async (walk: Walk) => {
    if (savingWalk.current) return;
    savingWalk.current = true;
    setSaving(true);
    const { distanceKm, caloriesBurned } = calculateStepMetrics(
      walk.steps, profile.currentWeightKg, profile.heightCm, profile.gender, 'normal'
    );
    try {
      await onSave(walk.date, { ...walk, distanceKm, caloriesBurned, pace: 'normal', source: 'sensor' });
      try {
        if (readWalk(key)?.id === walk.id) localStorage.removeItem(key);
      } catch {
        // A retry with the same walk ID replaces the saved entry.
      }
      setPending(null);
      setMessage(`Saved ${walk.steps.toLocaleString()} browser steps.`);
    } catch {
      setMessage('Could not sync this walk. Tap Save walk to retry.');
    } finally {
      savingWalk.current = false;
      setSaving(false);
    }
  }, [key, onSave, profile.currentWeightKg, profile.gender, profile.heightCm]);

  const stop = useCallback(() => {
    requesting.current?.abort();
    requesting.current = null;
    const run = active.current;
    active.current = null;
    setPhase('idle');
    if (!run) return;
    run.cleanup();
    if (run.walk.steps === 0) {
      setMessage('No steps detected during this walk.');
      return;
    }
    setPending(run.walk);
    void saveWalk(run.walk);
  }, [saveWalk]);

  useEffect(() => {
    if (!canTrack && (active.current || requesting.current)) stop();
  }, [canTrack, stop]);

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState !== 'visible' && (active.current || requesting.current)) stop();
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', stop);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', stop);
    };
  }, [stop]);

  useEffect(() => () => {
    requesting.current?.abort();
    active.current?.cleanup();
  }, []);

  const start = async () => {
    if (!canTrack || active.current || requesting.current || pending || savingWalk.current) return;
    const savedWalk = readWalk(key);
    if (savedWalk) {
      setPending(savedWalk);
      return;
    }
    if (!window.isSecureContext || typeof DeviceMotionEvent !== 'function') {
      setMessage('Open AfzyFit over HTTPS on a phone with motion sensors to use this counter.');
      return;
    }

    const request = new AbortController();
    requesting.current = request;
    setPhase('starting');
    setMessage(null);
    setSteps(0);
    const motion = DeviceMotionEvent as typeof DeviceMotionEvent & { requestPermission?: () => Promise<string> };
    try {
      if (motion.requestPermission && await motion.requestPermission() !== 'granted') {
        throw new Error('Allow motion access in your browser to count steps.');
      }
      if (request.signal.aborted || document.visibilityState !== 'visible') return;

      const started = new Date();
      const date = formatDateISO(started);
      if (selectedDate !== date) {
        setPhase('idle');
        return;
      }
      const walk: Walk = {
        id: `browser-${crypto.randomUUID()}`,
        date,
        startedAt: started.toISOString(),
        steps: 0,
        durationSeconds: 0,
      };
      const detect = createBrowserPedometer();
      let receivedReading = false;
      const handleMotion = (event: DeviceMotionEvent) => {
        if (document.visibilityState !== 'visible') return;
        const result = detect(event);
        if (result === 'unavailable') return;
        if (!receivedReading) {
          receivedReading = true;
          window.clearTimeout(timeout);
          setPhase('tracking');
        }
        if (result !== 'step') return;
        const now = new Date();
        if (formatDateISO(now) !== walk.date) {
          stop();
          return;
        }
        walk.steps += 1;
        walk.durationSeconds = Math.max(1, Math.round((now.getTime() - started.getTime()) / 1000));
        rememberWalk(key, walk);
        setSteps(walk.steps);
        if (walk.steps >= 100_000) stop();
      };
      const timeout = window.setTimeout(() => {
        stop();
        setMessage('No motion readings received. Check your browser’s motion settings or use the phone app.');
      }, 5000);
      active.current = {
        walk,
        cleanup: () => {
          window.clearTimeout(timeout);
          window.removeEventListener('devicemotion', handleMotion);
        },
      };
      window.addEventListener('devicemotion', handleMotion);
    } catch (error) {
      if (!request.signal.aborted) {
        setPhase('idle');
        setMessage(error instanceof Error ? error.message : 'Motion access could not be started.');
      }
    } finally {
      if (requesting.current === request) requesting.current = null;
    }
  };

  return (
    <div className="mt-5 rounded-2xl border border-white/[0.07] bg-[#18181E] p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 font-semibold text-white"><Footprints className="h-4 w-4 text-red-400" /> Browser step counter</h3>
          <p className="mt-1 text-xs text-zinc-400">Keep Steps open on your phone while you walk.</p>
        </div>
        <span className="font-mono text-sm text-white tabular-nums" aria-label="Steps in this walk">{(pending?.steps ?? steps).toLocaleString()} steps</span>
      </div>
      <button
        type="button"
        className="mt-3 min-h-[44px] rounded-xl bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-500 disabled:opacity-50"
        disabled={saving || (!pending && phase === 'idle' && !canTrack)}
        onClick={pending ? () => void saveWalk(pending) : phase === 'idle' ? () => void start() : stop}
      >
        {saving ? 'Saving…' : pending ? 'Save walk' : phase === 'starting' ? 'Cancel' : phase === 'tracking' ? 'Stop and save' : 'Start walking'}
      </button>
      <p role="status" className="mt-2 text-xs text-zinc-400">
        {message ?? (pending ? 'You have an unsaved walk.' : phase === 'starting' ? 'Waiting for motion readings…' :
          phase === 'tracking' ? 'Counting steps…' : !todaySelected ? 'Select today to start tracking.' :
          phoneTracking ? 'Stop tracking in the phone app before starting a browser walk.' : '')}
      </p>
    </div>
  );
}
