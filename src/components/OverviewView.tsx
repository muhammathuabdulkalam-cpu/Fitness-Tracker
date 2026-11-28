import React, { useState } from 'react';
import { motion } from 'motion/react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, Dumbbell, Flame, Footprints, Scale, Sparkles, Utensils } from 'lucide-react';
import type {
  AppTab,
  DailyCoachSummary,
  DailyStepsRecord,
  DailyWorkoutLog,
  FoodLogEntry,
  UserProfile,
  WeightEntry,
} from '../types/fitness';
import {
  calculateBMI,
  calculateDailyTargets,
  calculateStepMetrics,
  calculateWorkoutTotals,
  getRecentDates,
  round1,
} from '../utils/fitnessMath';
import { readApiResponse } from '../utils/apiResponse';

interface OverviewViewProps {
  selectedDate: string;
  profile: UserProfile;
  stepsByDate: Record<string, DailyStepsRecord>;
  foodLogs: FoodLogEntry[];
  workoutsByDate: Record<string, DailyWorkoutLog>;
  weightEntries: WeightEntry[];
  dailySummary?: DailyCoachSummary;
  onSaveDailySummary: (date: string, summary: DailyCoachSummary) => void;
  onNavigate: (tab: AppTab) => void;
}

const CARD_SPRING = { duration: 0.32, ease: [0.16, 1, 0.3, 1] as const };

export const OverviewView: React.FC<OverviewViewProps> = ({
  selectedDate,
  profile,
  stepsByDate,
  foodLogs,
  workoutsByDate,
  weightEntries,
  dailySummary,
  onSaveDailySummary,
  onNavigate,
}) => {
  const [loadingReview, setLoadingReview] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);

  const targets = calculateDailyTargets(profile);
  const bmiInfo = calculateBMI(profile.currentWeightKg, profile.heightCm);

  const dayStepsRecord = stepsByDate[selectedDate];
  const stepsToday = dayStepsRecord?.totalSteps ?? 0;
  const stepMetrics = calculateStepMetrics(
    stepsToday,
    profile.currentWeightKg,
    profile.heightCm,
    profile.gender
  );

  const dayFood = foodLogs.filter((f) => f.date === selectedDate);
  const caloriesEaten = dayFood.reduce((s, f) => s + f.calories, 0);
  const proteinG = round1(dayFood.reduce((s, f) => s + f.protein, 0));
  const carbsG = round1(dayFood.reduce((s, f) => s + f.carbs, 0));
  const fatG = round1(dayFood.reduce((s, f) => s + f.fat, 0));
  const fiberG = round1(dayFood.reduce((s, f) => s + f.fiber, 0));

  const dayWorkout = workoutsByDate[selectedDate];
  const workoutTotals = calculateWorkoutTotals(
    dayWorkout?.exercises ?? [],
    profile.currentWeightKg
  );
  const hasPendingGymAI = Boolean(
    dayWorkout?.exercises.some(
      (ex) => ex.aiBurnStatus === 'pending' && ex.sets.some((s) => s.completed)
    )
  );

  const combinedBurnedKcal = stepMetrics.caloriesBurned + workoutTotals.caloriesBurned;
  const remainingIntakeKcal = targets.targetCalories - caloriesEaten;

  const latestWeight =
    weightEntries.length > 0
      ? weightEntries[weightEntries.length - 1]
      : { weightKg: profile.currentWeightKg, date: selectedDate };
  const weightToGoal = round1(latestWeight.weightKg - profile.goalWeightKg);

  const recentDates = getRecentDates(7);
  const weeklyChartData = recentDates.map((d) => {
    const label = d.slice(5);
    const st = stepsByDate[d]?.totalSteps ?? 0;
    const stKcal = calculateStepMetrics(st, profile.currentWeightKg, profile.heightCm, profile.gender).caloriesBurned;
    const wkKcal = calculateWorkoutTotals(workoutsByDate[d]?.exercises ?? [], profile.currentWeightKg).caloriesBurned;
    const eaten = foodLogs.filter((f) => f.date === d).reduce((sum, f) => sum + f.calories, 0);
    return {
      date: label,
      eaten,
      activeBurn: stKcal + wkKcal,
    };
  });

  const weightChartData = weightEntries.slice(-14).map((w) => ({
    date: w.date.slice(5),
    weight: w.weightKg,
  }));

  const handleGenerateDailyReview = async () => {
    setLoadingReview(true);
    setReviewError(null);
    try {
      const res = await fetch('/api/ai/daily-summary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date: selectedDate,
          profile,
          dailyStats: {
            targetIntakeKcal: targets.targetCalories,
            steps: stepsToday,
            stepDistanceKm: stepMetrics.distanceKm,
            stepCalories: stepMetrics.caloriesBurned,
            workoutName: dayWorkout?.routineName || 'None',
            completedSets: workoutTotals.completedSets,
            totalVolumeKg: workoutTotals.totalVolumeKg,
            workoutCalories: workoutTotals.caloriesBurned,
            caloriesEaten,
            proteinG,
            targetProteinG: targets.proteinG,
            carbsG,
            fatG,
            fiberG,
            totalCaloriesBurned: combinedBurnedKcal,
            netBalanceKcal: caloriesEaten - combinedBurnedKcal,
          },
        }),
      });
      const data = await readApiResponse<{
        headline?: string;
        verdict?: string;
        highlights?: unknown[];
        tomorrowPlan?: unknown[];
      }>(res, 'Daily review');
      onSaveDailySummary(selectedDate, {
        date: selectedDate,
        headline: typeof data.headline === 'string' ? data.headline : 'Daily Fitness Summary',
        verdict: typeof data.verdict === 'string' ? data.verdict : '',
        highlights: Array.isArray(data.highlights)
          ? data.highlights.filter((item): item is string => typeof item === 'string')
          : [],
        tomorrowPlan: Array.isArray(data.tomorrowPlan)
          ? data.tomorrowPlan.filter((item): item is string => typeof item === 'string')
          : [],
      });
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Failed to reach AI service.');
    } finally {
      setLoadingReview(false);
    }
  };

  const stepPct = Math.min(100, Math.round((stepsToday / Math.max(1, profile.dailyStepGoal)) * 100));
  const intakePct = Math.min(100, Math.round((caloriesEaten / Math.max(1, targets.targetCalories)) * 100));

  // Dual Concentric Athletic Rings (Steps outer crimson, Calories inner bright white/red)
  const outerR = 58;
  const outerCirc = 2 * Math.PI * outerR;
  const innerR = 44;
  const innerCirc = 2 * Math.PI * innerR;

  const macros = [
    { label: 'Protein', current: proteinG, target: targets.proteinG, barColor: 'bg-red-500' },
    { label: 'Carbs', current: carbsG, target: targets.carbsG, barColor: 'bg-zinc-200' },
    { label: 'Fat', current: fatG, target: targets.fatG, barColor: 'bg-amber-500' },
    { label: 'Fiber', current: fiberG, target: targets.fiberG, barColor: 'bg-emerald-500' },
  ];

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Mobile-First Hero Athletic Summary Card with Concentric Animated Rings */}
      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={CARD_SPRING}
        className="bg-[#121216] border border-white/[0.08] rounded-3xl p-5 sm:p-6"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs text-zinc-400 tracking-[0.01em]">
              {profile.name} · BMI {bmiInfo.bmi} ({bmiInfo.category})
            </p>
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-white mt-0.5">
              Daily Burn &amp; Balance
            </h2>
          </div>
          <motion.button
            whileTap={{ scale: 0.96 }}
            type="button"
            onClick={() => onNavigate('steps')}
            className="min-h-[40px] px-4 py-2 text-xs sm:text-sm font-semibold bg-red-600 text-white rounded-2xl hover:bg-red-500 transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5"
          >
            <Footprints className="w-4 h-4" />
            Track Steps
          </motion.button>
        </div>

        {/* Hero Visual Anchor: Animated Concentric Rings + Core Numbers */}
        <div className="mt-5 flex flex-col sm:flex-row items-center gap-6">
          <div className="relative w-36 h-36 flex items-center justify-center shrink-0">
            <svg className="w-36 h-36 -rotate-90" viewBox="0 0 140 140" aria-hidden="true">
              {/* Outer Track (Steps) */}
              <circle cx="70" cy="70" r={outerR} fill="none" stroke="#27272A" strokeWidth="9" />
              <motion.circle
                cx="70"
                cy="70"
                r={outerR}
                fill="none"
                stroke="#EF4444"
                strokeWidth="9"
                strokeLinecap="round"
                strokeDasharray={outerCirc}
                initial={{ strokeDashoffset: outerCirc }}
                animate={{ strokeDashoffset: outerCirc * (1 - stepPct / 100) }}
                transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
              />
              {/* Inner Track (Calories Intake) */}
              <circle cx="70" cy="70" r={innerR} fill="none" stroke="#1F1F24" strokeWidth="7" />
              <motion.circle
                cx="70"
                cy="70"
                r={innerR}
                fill="none"
                stroke="#FAFAFA"
                strokeWidth="7"
                strokeLinecap="round"
                strokeDasharray={innerCirc}
                initial={{ strokeDashoffset: innerCirc }}
                animate={{ strokeDashoffset: innerCirc * (1 - intakePct / 100) }}
                transition={{ duration: 0.8, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="text-[10px] text-zinc-400">Steps + Gym</span>
              <span
                className="text-lg font-bold font-mono tabular-nums text-white leading-tight"
                data-testid="overview-ring-burned"
              >
                {combinedBurnedKcal.toLocaleString()}
              </span>
              <span className="text-[10px] font-mono text-red-400">kcal burned</span>
            </div>
          </div>

          {/* 2x2 Compact Mobile KPI Grid */}
          <div className="grid grid-cols-2 gap-3 w-full">
            <div className="bg-[#18181E] border border-white/[0.06] rounded-2xl p-3">
              <p className="text-[11px] text-zinc-400">Steps Today</p>
              <p
                className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-white mt-0.5"
                data-testid="overview-steps"
              >
                {stepsToday.toLocaleString()}
              </p>
              <p className="text-[10.5px] font-mono tabular-nums text-red-400 mt-0.5 truncate">
                {stepMetrics.distanceKm} km · {stepMetrics.caloriesBurned} kcal
              </p>
            </div>

            <div className="bg-[#18181E] border border-white/[0.06] rounded-2xl p-3">
              <p className="text-[11px] text-zinc-400">Burned (Steps+Gym)</p>
              <p
                className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-white mt-0.5"
                data-testid="overview-calories-burned"
              >
                {combinedBurnedKcal.toLocaleString()}
              </p>
              <p className="text-[10.5px] font-mono tabular-nums text-red-400 mt-0.5 truncate">
                Steps {stepMetrics.caloriesBurned} + Gym {workoutTotals.caloriesBurned}
                {hasPendingGymAI ? ' (AI pending)' : ''}
              </p>
            </div>

            <div className="bg-[#18181E] border border-white/[0.06] rounded-2xl p-3">
              <p className="text-[11px] text-zinc-400">Calories Eaten</p>
              <p
                className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-white mt-0.5"
                data-testid="overview-calories-eaten"
              >
                {caloriesEaten.toLocaleString()}
              </p>
              <p className="text-[10.5px] font-mono tabular-nums text-zinc-400 mt-0.5 truncate">
                {remainingIntakeKcal >= 0
                  ? `${remainingIntakeKcal} left / ${targets.targetCalories}`
                  : `${Math.abs(remainingIntakeKcal)} over goal`}
              </p>
            </div>

            <div className="bg-[#18181E] border border-white/[0.06] rounded-2xl p-3">
              <p className="text-[11px] text-zinc-400">Body Weight</p>
              <p
                className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-white mt-0.5"
                data-testid="overview-weight"
              >
                {latestWeight.weightKg.toFixed(1)} <span className="text-xs font-normal text-zinc-400">kg</span>
              </p>
              <p className="text-[10.5px] font-mono tabular-nums text-zinc-400 mt-0.5 truncate">
                {weightToGoal > 0
                  ? `${weightToGoal.toFixed(1)} kg to ${profile.goalWeightKg} kg`
                  : weightToGoal < 0
                  ? `+${Math.abs(weightToGoal).toFixed(1)} kg to goal`
                  : 'At goal weight'}
              </p>
            </div>
          </div>
        </div>

        {/* Thumb-Friendly Quick Jump Row */}
        <div className="mt-5 pt-4 border-t border-white/[0.06] grid grid-cols-3 gap-2.5">
          <motion.button
            whileTap={{ scale: 0.96 }}
            type="button"
            onClick={() => onNavigate('food')}
            className="min-h-[44px] px-3 py-2.5 bg-[#18181E] hover:bg-zinc-800 border border-white/[0.08] rounded-2xl text-xs font-semibold text-white flex items-center justify-center gap-1.5 whitespace-nowrap"
          >
            <Utensils className="w-3.5 h-3.5 text-red-500" />
            Log Meal
          </motion.button>
          <motion.button
            whileTap={{ scale: 0.96 }}
            type="button"
            onClick={() => onNavigate('workout')}
            className="min-h-[44px] px-3 py-2.5 bg-[#18181E] hover:bg-zinc-800 border border-white/[0.08] rounded-2xl text-xs font-semibold text-white flex items-center justify-center gap-1.5 whitespace-nowrap"
          >
            <Dumbbell className="w-3.5 h-3.5 text-red-500" />
            Gym Sets
          </motion.button>
          <motion.button
            whileTap={{ scale: 0.96 }}
            type="button"
            onClick={() => onNavigate('weight')}
            className="min-h-[44px] px-3 py-2.5 bg-[#18181E] hover:bg-zinc-800 border border-white/[0.08] rounded-2xl text-xs font-semibold text-white flex items-center justify-center gap-1.5 whitespace-nowrap"
          >
            <Scale className="w-3.5 h-3.5 text-red-500" />
            Cult Scale
          </motion.button>
        </div>
      </motion.section>

      {/* Macros & 7-Day Energy Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ ...CARD_SPRING, delay: 0.05 }}
          className="lg:col-span-5 bg-[#121216] border border-white/[0.08] rounded-3xl p-5 sm:p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold text-white">Daily Macros</h3>
              <p className="text-xs text-zinc-400 mt-0.5">
                Target {targets.targetCalories.toLocaleString()} kcal · Goal {profile.goalWeightKg} kg
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('food')}
              className="min-h-[40px] px-2 text-xs font-medium text-red-400 hover:text-red-300 flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              Food Log <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-3.5">
            {macros.map((m, idx) => {
              const pct = Math.min(100, Math.round((m.current / Math.max(1, m.target)) * 100));
              return (
                <div key={m.label} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs sm:text-sm">
                    <span className="font-medium text-zinc-200">{m.label}</span>
                    <span className="font-mono tabular-nums text-xs text-zinc-400">
                      <strong className="text-white">{m.current}g</strong> / {m.target}g ({pct}%)
                    </span>
                  </div>
                  <div className="w-full h-2 bg-zinc-800 rounded-full overflow-hidden">
                    <motion.div
                      initial={{ scaleX: 0 }}
                      animate={{ scaleX: pct / 100 }}
                      transition={{ duration: 0.55, delay: idx * 0.06, ease: [0.16, 1, 0.3, 1] }}
                      style={{ transformOrigin: 'left' }}
                      className={`h-full w-full rounded-full ${m.barColor}`}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </motion.section>

        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ ...CARD_SPRING, delay: 0.1 }}
          className="lg:col-span-7 bg-[#121216] border border-white/[0.08] rounded-3xl p-5 sm:p-6"
        >
          <div className="mb-4">
            <h3 className="text-base font-semibold text-white">7-Day Intake vs. Active Burn</h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              White: Calories Eaten · Red: Steps + Gym Burn · Dashed: Intake Goal
            </p>
          </div>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={weeklyChartData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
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
                <ReferenceLine y={targets.targetCalories} stroke="#EF4444" strokeDasharray="4 4" />
                <Bar dataKey="eaten" name="Calories Eaten (kcal)" fill="#E4E4E7" radius={[6, 6, 0, 0]} maxBarSize={22} isAnimationActive={false} />
                <Bar dataKey="activeBurn" name="Active Burn (kcal)" fill="#EF4444" radius={[6, 6, 0, 0]} maxBarSize={22} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </motion.section>
      </div>

      {/* Weight Trend & End-of-Day AI Coach */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
        <section className="lg:col-span-6 bg-[#121216] border border-white/[0.08] rounded-3xl p-5 sm:p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-semibold text-white">Weight Trend vs. Goal</h3>
              <p className="text-xs text-zinc-400 mt-0.5">
                {latestWeight.weightKg.toFixed(1)} kg → {profile.goalWeightKg.toFixed(1)} kg · Est.{' '}
                {targets.estimatedWeeksToGoal === null
                  ? 'no pace set'
                  : `${targets.estimatedWeeksToGoal} wks`}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('weight')}
              className="min-h-[40px] px-2 text-xs font-medium text-red-400 hover:text-red-300 flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              Monitor <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          {weightChartData.length === 0 ? (
            <div className="h-48 flex flex-col items-center justify-center text-center bg-[#18181E]/70 border border-dashed border-white/10 rounded-2xl p-4 space-y-2">
              <p className="text-sm font-semibold text-white">No weigh-ins logged yet</p>
              <p className="text-xs text-zinc-400 max-w-xs">
                Log your real morning weight or upload a Cult Smart Scale report to start your trend line.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('weight')}
                className="min-h-[38px] px-4 py-1.5 text-xs font-semibold bg-red-600 text-white rounded-xl hover:bg-red-500"
              >
                Log First Weight
              </button>
            </div>
          ) : (
            <div className="h-48 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={weightChartData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#27272A" vertical={false} />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#A1A1AA' }} axisLine={false} tickLine={false} />
                  <YAxis
                    domain={['dataMin - 1.5', 'dataMax + 1.5']}
                    tick={{ fontSize: 11, fill: '#A1A1AA' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#18181E',
                      borderRadius: 14,
                      border: '1px solid rgba(255,255,255,0.1)',
                      color: '#F4F4F5',
                      fontSize: 12,
                    }}
                  />
                  <ReferenceLine
                    y={profile.goalWeightKg}
                    stroke="#10B981"
                    strokeDasharray="4 4"
                    label={{ value: `Goal ${profile.goalWeightKg}kg`, position: 'insideTopRight', fontSize: 11, fill: '#34D399' }}
                  />
                  <Line
                    type="monotone"
                    dataKey="weight"
                    name="Weight (kg)"
                    stroke="#EF4444"
                    strokeWidth={2.5}
                    dot={{ r: 3.5, fill: '#EF4444', stroke: '#09090B', strokeWidth: 1.5 }}
                    activeDot={{ r: 5, fill: '#F87171' }}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="lg:col-span-6 bg-[#121216] border border-white/[0.08] rounded-3xl p-5 sm:p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-3 pb-4 border-b border-white/[0.06]">
              <div>
                <h3 className="text-base font-semibold text-white">End-of-Day AI Coach</h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Reviews steps, gym sets, macros &amp; exact calorie deficit
                </p>
              </div>
              <motion.button
                whileTap={{ scale: 0.96 }}
                type="button"
                onClick={handleGenerateDailyReview}
                disabled={loadingReview}
                className="min-h-[40px] px-4 py-2 text-xs font-semibold bg-red-600 text-white rounded-2xl hover:bg-red-500 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {loadingReview ? 'Analyzing...' : dailySummary ? 'Refresh' : 'Analyze Day'}
              </motion.button>
            </div>

            {reviewError && (
              <p className="mt-4 text-xs text-red-300 bg-red-950/50 border border-red-500/30 rounded-2xl px-3.5 py-2.5">
                {reviewError}
              </p>
            )}

            {dailySummary ? (
              <div className="mt-4 space-y-3">
                <p className="text-sm font-semibold text-white">{dailySummary.headline}</p>
                <p className="text-sm text-zinc-300 leading-relaxed">{dailySummary.verdict}</p>
                {dailySummary.highlights.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-red-400">Today&apos;s Highlights</p>
                    <ul className="space-y-1 text-xs text-zinc-300 list-disc pl-4">
                      {dailySummary.highlights.map((h, i) => (
                        <li key={i}>{h}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {dailySummary.tomorrowPlan.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-zinc-200">Tomorrow&apos;s Plan</p>
                    <ul className="space-y-1 text-xs text-zinc-300 list-disc pl-4">
                      {dailySummary.tomorrowPlan.map((t, i) => (
                        <li key={i}>{t}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ) : (
              <div className="mt-4 flex items-start gap-3 text-sm text-zinc-300">
                <Flame className="w-4 h-4 text-red-500 mt-0.5 shrink-0" />
                <p className="leading-relaxed">
                  Tap <strong className="text-white">Analyze Day</strong> once you finish your meals and gym session to review your{' '}
                  <span className="font-mono tabular-nums text-white">{combinedBurnedKcal.toLocaleString()} kcal</span> combined Steps + Gym burn and{' '}
                  <span className="font-mono tabular-nums text-white">{stepsToday.toLocaleString()}</span> steps.
                </p>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
