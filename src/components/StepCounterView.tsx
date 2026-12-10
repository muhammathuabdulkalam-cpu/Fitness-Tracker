import React, { useMemo, useState } from 'react';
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
import { Activity, Check, Copy, Download, Link2, Plus, Smartphone, Trash2 } from 'lucide-react';
import type { DailyStepsRecord, StepPace, StepSession, UserProfile } from '../types/fitness';
import { calculateStepMetrics, formatDateISO, getRecentDates } from '../utils/fitnessMath';
import { BrowserStepTracker } from './BrowserStepTracker';

const PACE_OPTIONS: Array<{ id: StepPace; label: string; sub: string }> = [
  { id: 'slow', label: 'Slow', sub: '~80 spm' },
  { id: 'normal', label: 'Normal', sub: '~105 spm' },
  { id: 'fast', label: 'Fast', sub: '~130 spm' },
];

interface StepCounterViewProps {
  accountId: string;
  selectedDate: string;
  profile: UserProfile;
  stepsByDate: Record<string, DailyStepsRecord>;
  onAddSession: (date: string, session: StepSession) => Promise<void>;
  onDeleteSession: (date: string, sessionId: string) => Promise<void>;
  onCreatePairCode: () => Promise<{ code: string; expiresAtMs: number }>;
  isVisible?: boolean;
}

const STEP_TRACKER_DOWNLOAD_URL =
  import.meta.env.VITE_STEP_TRACKER_DOWNLOAD_URL ||
  'https://github.com/muhammathuabdulkalam-cpu/Fitness-Tracker/releases/latest/download/afzyfit-step-tracker.apk';
const TRACKER_FRESH_MS = 2 * 60 * 60 * 1000;

export const StepCounterView: React.FC<StepCounterViewProps> = ({
  accountId,
  selectedDate,
  profile,
  stepsByDate,
  onAddSession,
  onDeleteSession,
  onCreatePairCode,
  isVisible = true,
}) => {
  const [manualStepsInput, setManualStepsInput] = useState('');
  const [manualPace, setManualPace] = useState<StepPace>('normal');
  const [pairCode, setPairCode] = useState<{ code: string; expiresAtMs: number } | null>(null);
  const [pairCodeCopied, setPairCodeCopied] = useState(false);
  const [pairing, setPairing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [savingManual, setSavingManual] = useState(false);

  const dayRecord = stepsByDate[selectedDate] ?? { date: selectedDate, totalSteps: 0, sessions: [] };
  const today = formatDateISO(new Date());
  const lastSyncMs = dayRecord.lastDeviceSyncAt ? Date.parse(dayRecord.lastDeviceSyncAt) : 0;
  const trackerIsFresh = selectedDate === today && dayRecord.trackerActive === true &&
    Number.isFinite(lastSyncMs) && Date.now() - lastSyncMs < TRACKER_FRESH_MS;
  const canAddManually = selectedDate !== today || !trackerIsFresh;
  const totalSteps = Math.max(0, dayRecord.totalSteps);
  const goalPercent = Math.min(100, Math.round((totalSteps / Math.max(1, profile.dailyStepGoal)) * 100));
  const sessionStepsSum = dayRecord.sessions.reduce((sum, s) => sum + s.steps, 0);
  const nonSessionSteps = Math.max(0, totalSteps - sessionStepsSum);
  const baseMetrics = calculateStepMetrics(nonSessionSteps, profile.currentWeightKg, profile.heightCm, profile.gender, 'normal');
  const sessionMetricsTotals = dayRecord.sessions.reduce(
    (acc, s) => {
      const m = calculateStepMetrics(s.steps, profile.currentWeightKg, profile.heightCm, profile.gender, s.pace ?? 'normal');
      return {
        distanceKm: Number((acc.distanceKm + m.distanceKm).toFixed(2)),
        caloriesBurned: acc.caloriesBurned + m.caloriesBurned,
      };
    },
    { distanceKm: 0, caloriesBurned: 0 }
  );
  const metrics = {
    distanceKm: Number((baseMetrics.distanceKm + sessionMetricsTotals.distanceKm).toFixed(2)),
    caloriesBurned: baseMetrics.caloriesBurned + sessionMetricsTotals.caloriesBurned,
  };
  const radius = 78;
  const circumference = 2 * Math.PI * radius;
  const ringOffset = circumference * (1 - goalPercent / 100);

  const weeklyStepChart = useMemo(() => {
    const [year, month, day] = selectedDate.split('-').map(Number);
    const anchor = new Date(year || new Date().getFullYear(), (month || 1) - 1, day || 1);
    return getRecentDates(7, anchor).map((date) => ({
      date: date.slice(5),
      steps: stepsByDate[date]?.totalSteps ?? 0,
    }));
  }, [selectedDate, stepsByDate]);

  const handlePair = async () => {
    setPairing(true);
    setPairCodeCopied(false);
    setMessage(null);
    try {
      setPairCode(await onCreatePairCode());
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not create a pairing code.');
    } finally {
      setPairing(false);
    }
  };

  const handleCopyPairCode = async () => {
    if (!pairCode) return;
    try {
      await navigator.clipboard.writeText(pairCode.code);
      setPairCodeCopied(true);
      window.setTimeout(() => setPairCodeCopied(false), 1800);
    } catch {
      setMessage('Could not copy the code. Please select and copy it manually.');
    }
  };

  const parsedManualSteps = Math.round(Number(manualStepsInput));
  const manualPreviewMetrics =
    Number.isFinite(parsedManualSteps) && parsedManualSteps >= 1 && parsedManualSteps <= 100000
      ? calculateStepMetrics(parsedManualSteps, profile.currentWeightKg, profile.heightCm, profile.gender, manualPace)
      : null;

  const handleManualAdd = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const steps = Math.round(Number(manualStepsInput));
    if (!Number.isFinite(steps) || steps < 1 || steps > 100000) {
      setMessage('Enter a step count between 1 and 100,000.');
      return;
    }
    setSavingManual(true);
    setMessage(null);
    const stepMetrics = calculateStepMetrics(steps, profile.currentWeightKg, profile.heightCm, profile.gender, manualPace);
    try {
      await onAddSession(selectedDate, {
        id: `manual-${Date.now()}`,
        date: selectedDate,
        startedAt: new Date().toISOString(),
        durationSeconds: stepMetrics.durationSeconds,
        steps,
        distanceKm: stepMetrics.distanceKm,
        caloriesBurned: stepMetrics.caloriesBurned,
        pace: manualPace,
        source: 'manual',
      });
      setManualStepsInput('');
      setMessage(`Saved ${steps.toLocaleString()} ${manualPace}-pace steps (${stepMetrics.caloriesBurned} kcal).`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not save the step count.');
    } finally {
      setSavingManual(false);
    }
  };

  const expiresIn = pairCode ? Math.max(0, Math.ceil((pairCode.expiresAtMs - Date.now()) / 1000)) : 0;
  const formattedCode = pairCode?.code.match(/.{1,4}/g)?.join(' ') ?? '';
  const syncAgeMinutes = lastSyncMs ? Math.max(0, Math.round((Date.now() - lastSyncMs) / 60000)) : null;

  return (
    <div className="space-y-4 sm:space-y-5">
      <section className="bg-[#121216] border border-white/[0.08] rounded-3xl p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs text-zinc-400">{profile.heightCm} cm stride estimate · {profile.currentWeightKg} kg</p>
            <h2 className="text-xl sm:text-2xl font-bold text-white mt-0.5">Daily Steps</h2>
          </div>
          <a
            href={STEP_TRACKER_DOWNLOAD_URL}
            className="min-h-[42px] px-4 py-2 text-sm font-semibold bg-red-600 text-white rounded-2xl hover:bg-red-500 transition-colors flex items-center gap-2"
          >
            <Download className="w-4 h-4" /> Install Android app (APK)
          </a>
        </div>

        <div className="mt-5 grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-5 items-center">
          <div className="flex flex-col sm:flex-row items-center gap-5">
            <div className="relative w-48 h-48 shrink-0 flex items-center justify-center">
              <svg className="w-48 h-48 -rotate-90" viewBox="0 0 180 180" aria-hidden="true">
                <circle cx="90" cy="90" r={radius} fill="none" stroke="#27272A" strokeWidth="12" />
                <motion.circle
                  cx="90" cy="90" r={radius} fill="none" stroke="#EF4444" strokeWidth="12"
                  strokeLinecap="round" strokeDasharray={circumference} animate={{ strokeDashoffset: ringOffset }}
                  transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-xs text-zinc-400">{selectedDate === today ? 'Steps today' : 'Steps'}</span>
                <span className="text-3xl font-bold font-mono tabular-nums text-white" data-testid="step-counter-total">
                  {totalSteps.toLocaleString()}
                </span>
                <span className="text-xs font-mono tabular-nums text-red-400">{goalPercent}% of {profile.dailyStepGoal.toLocaleString()}</span>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 w-full">
              <Metric label="Distance" value={`${metrics.distanceKm} km`} />
              <Metric label="Step Calories" value={`${metrics.caloriesBurned} kcal`} />
              <Metric label="Phone Steps" value={(dayRecord.mobileSteps ?? 0).toLocaleString()} />
              <Metric label="Browser & manual" value={Math.max(0, totalSteps - (dayRecord.mobileSteps ?? 0)).toLocaleString()} />
            </div>
          </div>

          <div className="rounded-2xl bg-[#18181E] border border-white/[0.07] p-4 sm:p-5">
            <div className="flex items-center gap-2 text-white font-semibold">
              <Smartphone className="w-4 h-4 text-red-400" /> Phone step tracking
            </div>
            <p className={`mt-2 text-sm ${trackerIsFresh ? 'text-emerald-400' : 'text-zinc-300'}`}>
              {trackerIsFresh
                ? `Tracking is on · synced ${syncAgeMinutes === 0 ? 'just now' : `${syncAgeMinutes} min ago`}`
                : 'Tracking is off or has not synced recently.'}
            </p>
            <p className="mt-2 text-xs leading-relaxed text-zinc-400">
              Pair the companion app and tap Start in the app to count steps when the website is closed.
            </p>
            {!trackerIsFresh && (
              <button
                type="button"
                disabled={pairing}
                onClick={() => void handlePair()}
                className="mt-4 min-h-[42px] px-4 py-2 text-sm font-semibold bg-zinc-100 text-zinc-950 rounded-2xl hover:bg-white disabled:opacity-50 flex items-center gap-2"
              >
                <Link2 className="w-4 h-4" /> {pairing ? 'Creating code…' : 'Pair phone app'}
              </button>
            )}
            {pairCode && expiresIn > 0 && (
              <div className="mt-3 rounded-xl border border-red-500/30 bg-red-950/20 px-3 py-2.5">
                <p className="text-[10px] uppercase tracking-wide text-zinc-400">Enter this one-time code in the app · expires in {Math.floor(expiresIn / 60)}:{String(expiresIn % 60).padStart(2, '0')}</p>
                <div className="mt-1 flex items-center justify-between gap-2">
                  <p className="font-mono text-lg font-bold tracking-[0.16em] text-white" data-testid="step-tracker-pair-code">{formattedCode}</p>
                  <button
                    type="button"
                    onClick={() => void handleCopyPairCode()}
                    aria-label={pairCodeCopied ? 'Pairing code copied' : 'Copy pairing code'}
                    title={pairCodeCopied ? 'Copied' : 'Copy code'}
                    className="min-h-9 min-w-9 px-2 rounded-lg bg-[#18181E] border border-white/10 text-zinc-300 hover:text-white hover:border-red-500/50 flex items-center justify-center gap-1.5 shrink-0"
                  >
                    {pairCodeCopied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                    <span className="text-[10px]">{pairCodeCopied ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              </div>
            )}
            {trackerIsFresh && (
              <p className="mt-3 text-xs text-zinc-400 flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-emerald-400" /> Steps sync automatically from your phone.
              </p>
            )}
          </div>
        </div>

        {message && <p role="status" className="mt-4 text-sm text-zinc-200 bg-[#18181E] border border-white/10 rounded-xl px-3 py-2">{message}</p>}

        <BrowserStepTracker
          key={accountId}
          accountId={accountId}
          visible={isVisible}
          selectedDate={selectedDate}
          phoneTracking={trackerIsFresh}
          profile={profile}
          onSave={onAddSession}
        />

        {canAddManually && (
          <div className="mt-5 rounded-2xl border border-white/[0.07] bg-[#18181E] p-4 sm:p-5">
            <h3 className="font-semibold text-white">Manual step entry</h3>
            <p className="mt-1 text-xs text-zinc-400">
              Enter your step count and pace — distance, calories, and duration are calculated automatically from your {profile.currentWeightKg} kg / {profile.heightCm} cm profile.
            </p>
            <form onSubmit={(event) => void handleManualAdd(event)} className="mt-3 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2.5">
                <div>
                  <label className="sr-only" htmlFor="manual-steps-input">Steps</label>
                  <input
                    id="manual-steps-input" type="number" min="1" max="100000" inputMode="numeric"
                    placeholder="Enter steps (e.g. 5000)" value={manualStepsInput} onChange={(event) => setManualStepsInput(event.target.value)}
                    className="w-full min-h-[44px] px-3.5 py-2 text-sm font-mono tabular-nums bg-[#0A0A0B] text-white border border-white/10 rounded-xl focus:outline-none focus:ring-2 focus:ring-red-600"
                  />
                </div>
                <button type="submit" disabled={savingManual} className="min-h-[44px] px-5 py-2 text-sm font-semibold bg-red-600 text-white rounded-xl hover:bg-red-500 disabled:opacity-50 flex items-center justify-center gap-2 whitespace-nowrap">
                  <Plus className="w-4 h-4" /> {savingManual ? 'Saving…' : 'Add steps'}
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2" role="group" aria-label="Walking pace">
                {PACE_OPTIONS.map((opt) => {
                  const active = manualPace === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setManualPace(opt.id)}
                      aria-pressed={active}
                      className={`min-h-[42px] px-2.5 py-1.5 rounded-xl border text-center transition-colors ${
                        active
                          ? 'bg-red-600/20 border-red-500/60 text-white'
                          : 'bg-[#0A0A0B] border-white/10 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <span className="block text-xs font-semibold">{opt.label} Pace</span>
                      <span className="block text-[10px] font-mono text-zinc-400">{opt.sub}</span>
                    </button>
                  );
                })}
              </div>

              {manualPreviewMetrics && (
                <p className="text-xs font-mono text-emerald-300 bg-[#0A0A0B] border border-emerald-500/25 rounded-xl px-3 py-2">
                  {manualPace.charAt(0).toUpperCase() + manualPace.slice(1)} pace ({profile.currentWeightKg} kg · {profile.heightCm} cm):{' '}
                  <strong className="text-white">{manualPreviewMetrics.distanceKm} km</strong> ·{' '}
                  <strong className="text-white">{manualPreviewMetrics.caloriesBurned} kcal</strong> ·{' '}
                  ~{manualPreviewMetrics.estimatedMinutes} min
                </p>
              )}
            </form>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
        <section className="lg:col-span-6 bg-[#121216] border border-white/[0.08] rounded-3xl p-5 sm:p-6">
          <h3 className="text-base font-semibold text-white">7-Day Step Consistency</h3>
          <p className="text-xs text-zinc-400 mt-0.5">Goal: {profile.dailyStepGoal.toLocaleString()} steps/day</p>
          <div className="h-52 w-full min-w-0 mt-4">
            {isVisible && (
              <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={208}>
                <BarChart data={weeklyStepChart} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#27272A" vertical={false} />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#A1A1AA' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: '#A1A1AA' }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ backgroundColor: '#18181E', borderRadius: 14, border: '1px solid rgba(255,255,255,0.1)', color: '#F4F4F5', fontSize: 12 }} />
                  <ReferenceLine y={profile.dailyStepGoal} stroke="#FAFAFA" strokeDasharray="4 4" />
                  <Bar dataKey="steps" name="Steps" fill="#EF4444" radius={[6, 6, 0, 0]} maxBarSize={28} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>

        <section className="lg:col-span-6 bg-[#121216] border border-white/[0.08] rounded-3xl p-5 sm:p-6">
          <h3 className="text-base font-semibold text-white">Step entries · {selectedDate}</h3>
          <p className="text-xs text-zinc-400 mt-0.5">{dayRecord.sessions.length} entries · {totalSteps.toLocaleString()} total steps</p>
          {dayRecord.sessions.length === 0 ? (
            <p className="py-8 text-center text-sm text-zinc-500">No browser or manual walks saved.</p>
          ) : (
            <div className="mt-2 divide-y divide-white/[0.06]">
              {dayRecord.sessions.map((session) => (
                <div key={session.id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold font-mono tabular-nums text-white">{session.steps.toLocaleString()} steps</p>
                    <p className="text-xs text-zinc-400 font-mono tabular-nums mt-0.5">
                      {session.source === 'sensor' ? 'Browser · ' : ''}
                      {session.pace ? `${session.pace.charAt(0).toUpperCase() + session.pace.slice(1)} · ` : ''}
                      {session.distanceKm} km · {session.caloriesBurned} kcal · ~{Math.max(1, Math.round(session.durationSeconds / 60))} min
                    </p>
                  </div>
                  <button type="button" onClick={() => void onDeleteSession(selectedDate, session.id)} aria-label={`Delete ${session.steps} steps entry`} className="min-w-[44px] min-h-[44px] flex items-center justify-center text-zinc-500 hover:text-red-400 rounded-xl transition-colors">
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

const Metric: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="min-w-0 rounded-2xl bg-[#18181E] border border-white/[0.06] p-3">
    <p className="text-[11px] text-zinc-400 truncate">{label}</p>
    <p className="mt-0.5 text-lg font-bold font-mono tabular-nums text-white truncate">{value}</p>
  </div>
);
