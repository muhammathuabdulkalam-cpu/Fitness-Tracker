import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  Calendar,
  ChevronRight,
  Clock,
  Dumbbell,
  Flame,
  Loader2,
  PenLine,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  DailyWorkoutLog,
  ExerciseCategory,
  ExerciseTemplate,
  UserProfile,
  WeekdayKey,
  WorkoutExerciseLog,
  WorkoutRoutine,
} from '../types/fitness';
import {
  calculateExerciseCalories,
  calculateWorkoutTotals,
} from '../utils/fitnessMath';
import {
  getExerciseImageUrl,
  getMuscleTheme,
  MUSCLE_ORDER,
  MUSCLE_THEMES,
  resolveMuscleKey,
  type CanonicalMuscleKey,
} from '../utils/exerciseMedia';
import { readApiResponse } from '../utils/apiResponse';

interface WorkoutTrackerViewProps {
  selectedDate: string;
  profile: UserProfile;
  allExercises: ExerciseTemplate[];
  routines: WorkoutRoutine[];
  workoutsByDate: Record<string, DailyWorkoutLog>;
  workoutForDate?: DailyWorkoutLog;
  onSaveWorkout: (date: string, workout: DailyWorkoutLog) => void;
  onSaveRoutine: (routine: WorkoutRoutine) => void;
  onDeleteRoutine: (routineId: string) => void;
  onAddCustomExercise: (exercise: ExerciseTemplate) => void;
}

interface WeeklyDayExercise {
  id: string;
  exerciseId: string;
  name: string;
  muscleGroup: string;
  category: ExerciseCategory;
  met: number;
  sets: number;
  reps: number;
  weightKg: number;
  durationMin?: number;
}

interface WeeklyDayPlan {
  isRest: boolean;
  muscles: CanonicalMuscleKey[];
  exercises: WeeklyDayExercise[];
}

type FixedWeeklyPlan = Record<WeekdayKey, WeeklyDayPlan>;

const WEEKLY_PLAN_STORAGE_KEY = 'afzyfit_fixed_weekly_plan_v2';

const WEEKDAYS: Array<{ key: WeekdayKey; short: string; label: string }> = [
  { key: 'mon', short: 'Mon', label: 'Monday' },
  { key: 'tue', short: 'Tue', label: 'Tuesday' },
  { key: 'wed', short: 'Wed', label: 'Wednesday' },
  { key: 'thu', short: 'Thu', label: 'Thursday' },
  { key: 'fri', short: 'Fri', label: 'Friday' },
  { key: 'sat', short: 'Sat', label: 'Saturday' },
  { key: 'sun', short: 'Sun', label: 'Sunday' },
];

const DEFAULT_FIXED_WEEKLY_PLAN: FixedWeeklyPlan = {
  mon: {
    isRest: false,
    muscles: ['chest', 'arms'],
    exercises: [
      { id: 'w-mon-1', exerciseId: 'barbell-bench', name: 'Barbell Bench Press', muscleGroup: 'Chest', category: 'strength', met: 6.0, sets: 4, reps: 10, weightKg: 60 },
      { id: 'w-mon-2', exerciseId: 'incline-db-press', name: 'Incline Dumbbell Press', muscleGroup: 'Chest', category: 'strength', met: 5.5, sets: 3, reps: 12, weightKg: 22 },
      { id: 'w-mon-3', exerciseId: 'tricep-pushdown', name: 'Cable Tricep Pushdown', muscleGroup: 'Triceps', category: 'strength', met: 4.5, sets: 3, reps: 12, weightKg: 25 },
    ],
  },
  tue: {
    isRest: false,
    muscles: ['back', 'arms'],
    exercises: [
      { id: 'w-tue-1', exerciseId: 'lat-pulldown', name: 'Wide-Grip Lat Pulldown', muscleGroup: 'Back', category: 'strength', met: 5.5, sets: 4, reps: 12, weightKg: 50 },
      { id: 'w-tue-2', exerciseId: 'barbell-row', name: 'Bent-Over Barbell Row', muscleGroup: 'Back', category: 'strength', met: 6.0, sets: 3, reps: 10, weightKg: 55 },
      { id: 'w-tue-3', exerciseId: 'bicep-curls', name: 'Dumbbell Bicep Curls', muscleGroup: 'Biceps', category: 'strength', met: 4.5, sets: 3, reps: 12, weightKg: 14 },
    ],
  },
  wed: {
    isRest: false,
    muscles: ['legs'],
    exercises: [
      { id: 'w-wed-1', exerciseId: 'barbell-squat', name: 'Barbell Back Squat', muscleGroup: 'Quads & Glutes', category: 'strength', met: 6.8, sets: 4, reps: 8, weightKg: 80 },
      { id: 'w-wed-2', exerciseId: 'leg-press', name: '45° Leg Press', muscleGroup: 'Quads & Glutes', category: 'strength', met: 6.0, sets: 3, reps: 12, weightKg: 120 },
      { id: 'w-wed-3', exerciseId: 'calf-raises', name: 'Standing Calf Raises', muscleGroup: 'Calves', category: 'strength', met: 4.2, sets: 4, reps: 15, weightKg: 40 },
    ],
  },
  thu: {
    isRest: false,
    muscles: ['shoulders', 'core'],
    exercises: [
      { id: 'w-thu-1', exerciseId: 'overhead-press', name: 'Barbell Overhead Press', muscleGroup: 'Shoulders', category: 'strength', met: 6.0, sets: 4, reps: 10, weightKg: 40 },
      { id: 'w-thu-2', exerciseId: 'lateral-raises', name: 'Dumbbell Lateral Raises', muscleGroup: 'Shoulders', category: 'strength', met: 4.5, sets: 3, reps: 15, weightKg: 10 },
      { id: 'w-thu-3', exerciseId: 'hanging-leg-raise', name: 'Hanging Leg Raises', muscleGroup: 'Core', category: 'core', met: 5.0, sets: 3, reps: 12, weightKg: 0 },
    ],
  },
  fri: {
    isRest: false,
    muscles: ['chest', 'back'],
    exercises: [
      { id: 'w-fri-1', exerciseId: 'cable-chest-fly', name: 'Cable Chest Fly', muscleGroup: 'Chest', category: 'strength', met: 4.5, sets: 3, reps: 15, weightKg: 15 },
      { id: 'w-fri-2', exerciseId: 'seated-cable-row', name: 'Seated Cable Row', muscleGroup: 'Back', category: 'strength', met: 5.2, sets: 3, reps: 12, weightKg: 45 },
    ],
  },
  sat: {
    isRest: false,
    muscles: ['cardio', 'core'],
    exercises: [
      { id: 'w-sat-1', exerciseId: 'treadmill-incline', name: 'Incline Treadmill Walk (12% / 5 km/h)', muscleGroup: 'Cardio', category: 'cardio', met: 7.5, sets: 1, reps: 1, weightKg: 0, durationMin: 20 },
      { id: 'w-sat-2', exerciseId: 'plank-hold', name: 'Forearm Plank', muscleGroup: 'Core', category: 'core', met: 4.0, sets: 3, reps: 1, weightKg: 0 },
    ],
  },
  sun: {
    isRest: true,
    muscles: [],
    exercises: [],
  },
};

function getWeekdayKeyFromISO(iso: string): WeekdayKey {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y || 2026, (m || 1) - 1, d || 1);
  const map: WeekdayKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  return map[dt.getDay()] ?? 'mon';
}

function sanitizeCategory(raw: unknown): ExerciseCategory {
  if (raw === 'cardio' || raw === 'core' || raw === 'hiit') return raw;
  return 'strength';
}

function buildSessionTitle(exercises: WorkoutExerciseLog[], fallback = 'Custom Gym Session'): string {
  if (exercises.length === 0) return fallback;
  const labels = Array.from(
    new Set(exercises.map((ex) => getMuscleTheme(ex.muscleGroup, ex.category).shortLabel))
  );
  if (labels.length <= 3) return labels.join(' + ');
  return `${labels.slice(0, 2).join(' + ')} +${labels.length - 2}`;
}

export const WorkoutTrackerView: React.FC<WorkoutTrackerViewProps> = ({
  selectedDate,
  profile,
  allExercises,
  workoutForDate,
  onSaveWorkout,
  onAddCustomExercise,
}) => {
  const activeWorkout: DailyWorkoutLog = workoutForDate ?? {
    date: selectedDate,
    routineName: 'Custom Gym Session',
    exercises: [],
    notes: '',
  };

  const activeWorkoutRef = useRef(activeWorkout);
  activeWorkoutRef.current = activeWorkout;
  const selectedDateRef = useRef(selectedDate);
  selectedDateRef.current = selectedDate;

  // Top-level Split Mode: Customized Step-by-Step Day Split vs Fixed Weekly Split
  const [splitTab, setSplitTab] = useState<'day' | 'weekly'>('day');

  // --- DAY SPLIT: Clean 3-Step Flow ---
  // Step 1: Select Muscle -> Step 2: Choose/Manual/AI Workout -> Step 3: Enter Sets/Reps/Weight -> Log
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [chosenMuscle, setChosenMuscle] = useState<CanonicalMuscleKey>('chest');
  const [workoutSourceTab, setWorkoutSourceTab] = useState<'pick' | 'manual' | 'ai'>('pick');
  const [pickerSearch, setPickerSearch] = useState('');

  // Step 2 manual name or AI search
  const [manualExName, setManualExName] = useState('');
  const [manualCategory, setManualCategory] = useState<ExerciseCategory>('strength');
  const [aiQuery, setAiQuery] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiResults, setAiResults] = useState<ExerciseTemplate[]>([]);

  // Step 3 selected exercise & sets/reps/weight entry
  const [draftExercise, setDraftExercise] = useState<ExerciseTemplate | null>(null);
  const [draftSetsStr, setDraftSetsStr] = useState('3');
  const [draftRepsStr, setDraftRepsStr] = useState('10');
  const [draftWeightStr, setDraftWeightStr] = useState('25');
  const [draftDurationStr, setDraftDurationStr] = useState('20');

  // --- WEEKLY SPLIT: Fixed Day-by-Day Planner ---
  const [weeklyPlan, setWeeklyPlan] = useState<FixedWeeklyPlan>(() => {
    try {
      const saved = localStorage.getItem(WEEKLY_PLAN_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<FixedWeeklyPlan>;
        return { ...DEFAULT_FIXED_WEEKLY_PLAN, ...parsed };
      }
    } catch {
      // Ignore storage errors safely
    }
    return DEFAULT_FIXED_WEEKLY_PLAN;
  });

  useEffect(() => {
    try {
      localStorage.setItem(WEEKLY_PLAN_STORAGE_KEY, JSON.stringify(weeklyPlan));
    } catch {
      // Ignore storage errors safely
    }
  }, [weeklyPlan]);

  const currentWeekdayKey = useMemo(() => getWeekdayKeyFromISO(selectedDate), [selectedDate]);
  const [editingWeekday, setEditingWeekday] = useState<WeekdayKey>(currentWeekdayKey);
  const [weeklyPickerMuscle, setWeeklyPickerMuscle] = useState<CanonicalMuscleKey>('chest');
  const [weeklyCustomName, setWeeklyCustomName] = useState('');

  // AI Burn Calorie Analyzer state
  const [burnAnalyzing, setBurnAnalyzing] = useState(false);
  const [burnError, setBurnError] = useState<string | null>(null);
  const lastAnalyzedSigRef = useRef<string>('');
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [restSecondsLeft, setRestSecondsLeft] = useState(0);

  useEffect(() => {
    if (restSecondsLeft <= 0) return;
    const t = window.setInterval(() => {
      setRestSecondsLeft((s) => (s <= 1 ? 0 : s - 1));
    }, 1000);
    return () => window.clearInterval(t);
  }, [restSecondsLeft]);

  const updateWorkout = useCallback(
    (next: DailyWorkoutLog, targetDate = selectedDateRef.current) => {
      onSaveWorkout(targetDate, next);
    },
    [onSaveWorkout]
  );

  const totals = useMemo(
    () => calculateWorkoutTotals(activeWorkout.exercises, profile.currentWeightKg),
    [activeWorkout.exercises, profile.currentWeightKg]
  );

  const pendingCompletedExercises = useMemo(
    () =>
      activeWorkout.exercises.filter(
        (ex) => ex.aiBurnStatus === 'pending' && ex.sets.some((s) => s.completed)
      ),
    [activeWorkout.exercises]
  );

  // Automatic AI Burn Verification Pipeline (required before Dashboard Burned Calories updates)
  const runAIBurnAnalysis = useCallback(
    async (targetExercises?: WorkoutExerciseLog[]) => {
      const current = activeWorkoutRef.current;
      const list = (targetExercises ?? current.exercises).filter((ex) =>
        ex.sets.some((s) => s.completed)
      );
      if (list.length === 0) return;

      const payloadExercises = list.map((ex) => {
        const completed = ex.sets.filter((s) => s.completed);
        return {
          id: ex.id,
          name: ex.name,
          muscleGroup: ex.muscleGroup,
          category: ex.category,
          met: ex.met,
          completedSets: completed.length,
          totalReps: completed.reduce((acc, s) => acc + Math.max(0, s.reps), 0),
          volumeKg: Math.round(
            completed.reduce((acc, s) => acc + Math.max(0, s.reps) * Math.max(0, s.weightKg), 0)
          ),
          durationMin: completed.reduce((acc, s) => acc + Math.max(0, s.durationMin ?? 0), 0),
        };
      });

      setBurnAnalyzing(true);
      setBurnError(null);
      try {
        const res = await fetch('/api/ai/analyze-workout-burn', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            date: current.date,
            profile,
            exercises: payloadExercises,
          }),
        });
        const data = await readApiResponse<{
          items?: Array<{ id: string; caloriesBurned: number; met?: number; reasoning?: string }>;
          provider?: string;
          model?: string;
        }>(res, 'AI Burn Analyzer');

        const resultMap = new Map(
          (Array.isArray(data.items) ? data.items : []).map((item) => [item.id, item])
        );
        const providerTag = data.provider ? `${data.provider} · ${data.model || ''}`.trim() : 'AI';

        const latest = activeWorkoutRef.current;
        if (latest.date !== current.date) return;

        const nextExercises = latest.exercises.map((ex) => {
          const match = resultMap.get(ex.id);
          if (!match) return ex;
          return {
            ...ex,
            met: match.met && match.met > 0 ? match.met : ex.met,
            aiBurnStatus: 'analyzed' as const,
            aiCaloriesBurned: Math.max(0, Math.round(match.caloriesBurned)),
            aiAnalysisNote: match.reasoning || undefined,
            aiProviderLabel: providerTag,
          };
        });

        onSaveWorkout(latest.date, { ...latest, exercises: nextExercises });
      } catch (err) {
        setBurnError(err instanceof Error ? err.message : 'AI calorie burn analysis failed.');
      } finally {
        setBurnAnalyzing(false);
      }
    },
    [onSaveWorkout, profile]
  );

  useEffect(() => {
    if (pendingCompletedExercises.length === 0) {
      lastAnalyzedSigRef.current = '';
      return;
    }
    const sig = pendingCompletedExercises
      .map(
        (ex) =>
          `${ex.id}:${ex.sets
            .filter((s) => s.completed)
            .map((s) => `${s.reps}x${s.weightKg}x${s.durationMin ?? 0}`)
            .join(',')}`
      )
      .join('|');

    if (sig === lastAnalyzedSigRef.current) return;

    const timer = window.setTimeout(() => {
      lastAnalyzedSigRef.current = sig;
      void runAIBurnAnalysis(pendingCompletedExercises);
    }, 550);

    return () => window.clearTimeout(timer);
  }, [pendingCompletedExercises, runAIBurnAnalysis]);

  // Step 2: Exercises filtered for the muscle chosen in Step 1
  const muscleExercises = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    return allExercises.filter((ex) => {
      const mKey = resolveMuscleKey(ex.muscleGroup, ex.category);
      if (mKey !== chosenMuscle) return false;
      if (!q) return true;
      return ex.name.toLowerCase().includes(q) || ex.muscleGroup.toLowerCase().includes(q);
    });
  }, [allExercises, chosenMuscle, pickerSearch]);

  // Step 1 -> Step 2 handler
  const handleSelectMuscleForStep1 = (mKey: CanonicalMuscleKey) => {
    setChosenMuscle(mKey);
    const defaultCat: ExerciseCategory =
      mKey === 'core' ? 'core' : mKey === 'cardio' ? 'cardio' : 'strength';
    setManualCategory(defaultCat);
    setPickerSearch('');
    setAiResults([]);
    setAiError(null);
    setStep(2);
  };

  // Step 2 -> Step 3 handler
  const handlePickWorkoutForStep2 = (tmpl: ExerciseTemplate) => {
    setDraftExercise(tmpl);
    setDraftSetsStr(String(tmpl.defaultSets));
    setDraftRepsStr(String(tmpl.defaultReps));
    setDraftWeightStr(String(tmpl.defaultWeightKg));
    setDraftDurationStr(String(tmpl.defaultDurationMin ?? 20));
    setStep(3);
  };

  const handleManualProceedToStep3 = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = manualExName.trim();
    if (!trimmed) return;
    const isCardio = manualCategory === 'cardio' || manualCategory === 'hiit';
    const muscleLabel = MUSCLE_THEMES[chosenMuscle].shortLabel;
    const customTmpl: ExerciseTemplate = {
      id: `custom-ex-${Date.now()}`,
      name: trimmed,
      muscleGroup: muscleLabel,
      category: manualCategory,
      met: isCardio ? 8.0 : 5.5,
      defaultSets: isCardio ? 1 : 3,
      defaultReps: isCardio ? 1 : 10,
      defaultWeightKg: isCardio ? 0 : 25,
      defaultDurationMin: isCardio ? 20 : undefined,
    };
    onAddCustomExercise(customTmpl);
    setManualExName('');
    handlePickWorkoutForStep2(customTmpl);
  };

  const handleAISearchInStep2 = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = aiQuery.trim();
    if (!q) return;
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await fetch('/api/ai/workout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'find',
          query: `${MUSCLE_THEMES[chosenMuscle].label} - ${q}`,
          profile,
        }),
      });
      const data = await readApiResponse<{
        exercises?: Array<Record<string, unknown>>;
      }>(res, 'AI Workout Finder');

      const mapped: ExerciseTemplate[] = (Array.isArray(data.exercises) ? data.exercises : []).map(
        (item, idx) => {
          const cat = sanitizeCategory(item.category);
          const isCardio = cat === 'cardio' || cat === 'hiit';
          return {
            id: `ai-ex-${Date.now()}-${idx}`,
            name: String(item.name || q).slice(0, 120),
            muscleGroup: String(item.muscleGroup || MUSCLE_THEMES[chosenMuscle].shortLabel).slice(0, 60),
            category: cat,
            met: Math.max(2, Math.min(20, Number(item.met) || 5.5)),
            defaultSets: Math.max(1, Math.min(15, Math.round(Number(item.defaultSets) || (isCardio ? 1 : 3)))),
            defaultReps: Math.max(0, Math.min(200, Math.round(Number(item.defaultReps) || (isCardio ? 1 : 10)))),
            defaultWeightKg: isCardio ? 0 : Math.max(0, Number(item.defaultWeightKg) || 0),
            defaultDurationMin: isCardio ? Math.max(5, Number(item.defaultDurationMin) || 20) : undefined,
          };
        }
      );

      if (mapped.length === 0) {
        setAiError('No matching exercises found. Try a different term.');
        return;
      }
      setAiResults(mapped);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI search failed.');
    } finally {
      setAiLoading(false);
    }
  };

  // Step 3 -> Log Exercise to Today's Session & Trigger AI Burn Analysis
  const handleConfirmAddStep3 = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftExercise) return;
    const isCardio = draftExercise.category === 'cardio' || draftExercise.category === 'hiit';
    const setsCount = Math.max(1, Math.min(20, Math.round(Number(draftSetsStr) || (isCardio ? 1 : 3))));
    const repsCount = Math.max(1, Math.min(500, Math.round(Number(draftRepsStr) || 10)));
    const weightVal = Math.max(0, Math.min(1000, Number(draftWeightStr) || 0));
    const durVal = Math.max(1, Math.min(300, Number(draftDurationStr) || 20));

    const newLog: WorkoutExerciseLog = {
      id: `wk-ex-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      exerciseId: draftExercise.id,
      name: draftExercise.name,
      muscleGroup: draftExercise.muscleGroup,
      category: draftExercise.category,
      met: draftExercise.met,
      imageUrl: getExerciseImageUrl(draftExercise),
      sets: Array.from({ length: setsCount }, (_, idx) => ({
        id: `set-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 4)}`,
        reps: isCardio ? 1 : repsCount,
        weightKg: isCardio ? 0 : weightVal,
        durationMin: isCardio ? durVal : undefined,
        completed: true,
      })),
      aiBurnStatus: 'pending',
    };

    const nextExercises = [...activeWorkout.exercises, newLog];
    updateWorkout({
      date: selectedDate,
      routineName: buildSessionTitle(nextExercises, activeWorkout.routineName),
      exercises: nextExercises,
      notes: activeWorkout.notes,
    });

    setStatusNotice(`Added ${draftExercise.name} — AI analyzing burned calories...`);
    setDraftExercise(null);
    setStep(1); // Return cleanly to Step 1 so user can pick next muscle effortlessly
  };

  // Weekly Split: Load Fixed Day Plan seamlessly into Day Split session
  const handleLoadFixedDayPlan = (dayKey: WeekdayKey) => {
    const plan = weeklyPlan[dayKey];
    const dayLabel = WEEKDAYS.find((w) => w.key === dayKey)?.label ?? dayKey;
    if (plan.isRest || plan.exercises.length === 0) {
      setStatusNotice(`${dayLabel} is set as Rest / Recovery — switch to Day Split to log freely anytime.`);
      return;
    }

    const mapped: WorkoutExerciseLog[] = plan.exercises.map((ex, idx) => ({
      id: `wk-ex-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 4)}`,
      exerciseId: ex.exerciseId,
      name: ex.name,
      muscleGroup: ex.muscleGroup,
      category: ex.category,
      met: ex.met,
      imageUrl: getExerciseImageUrl(ex),
      sets: Array.from({ length: Math.max(1, ex.sets) }, (_, sIdx) => ({
        id: `set-${Date.now()}-${idx}-${sIdx}`,
        reps: ex.reps,
        weightKg: ex.weightKg,
        durationMin: ex.durationMin,
        completed: true,
      })),
      aiBurnStatus: 'pending',
    }));

    const nextExercises = [...activeWorkout.exercises, ...mapped];
    updateWorkout({
      date: selectedDate,
      routineName: buildSessionTitle(nextExercises, `${dayLabel} Split`),
      exercises: nextExercises,
      notes: activeWorkout.notes,
    });
    setSplitTab('day');
    setStatusNotice(`Loaded ${dayLabel}'s Weekly Split into ${selectedDate} — AI analyzing burned calories...`);
  };

  // Weekly Split Editor helpers
  const activeWeeklyDayPlan = weeklyPlan[editingWeekday];

  const handleToggleWeeklyMuscle = (mKey: CanonicalMuscleKey) => {
    setWeeklyPlan((prev) => {
      const day = prev[editingWeekday];
      const exists = day.muscles.includes(mKey);
      const nextMuscles = exists ? day.muscles.filter((m) => m !== mKey) : [...day.muscles, mKey];
      return {
        ...prev,
        [editingWeekday]: {
          ...day,
          isRest: false,
          muscles: nextMuscles,
        },
      };
    });
  };

  const handleAddExerciseToWeeklyDay = (ex: ExerciseTemplate) => {
    const mKey = resolveMuscleKey(ex.muscleGroup, ex.category);
    setWeeklyPlan((prev) => {
      const day = prev[editingWeekday];
      const nextMuscles = day.muscles.includes(mKey) ? day.muscles : [...day.muscles, mKey];
      return {
        ...prev,
        [editingWeekday]: {
          isRest: false,
          muscles: nextMuscles,
          exercises: [
            ...day.exercises,
            {
              id: `wk-plan-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              exerciseId: ex.id,
              name: ex.name,
              muscleGroup: ex.muscleGroup,
              category: ex.category,
              met: ex.met,
              sets: ex.defaultSets,
              reps: ex.defaultReps,
              weightKg: ex.defaultWeightKg,
              durationMin: ex.defaultDurationMin,
            },
          ],
        },
      };
    });
  };

  const handleAddManualToWeeklyDay = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = weeklyCustomName.trim();
    if (!trimmed) return;
    const isCardio = weeklyPickerMuscle === 'cardio';
    const cat: ExerciseCategory = weeklyPickerMuscle === 'core' ? 'core' : isCardio ? 'cardio' : 'strength';
    const tmpl: ExerciseTemplate = {
      id: `custom-ex-${Date.now()}`,
      name: trimmed,
      muscleGroup: MUSCLE_THEMES[weeklyPickerMuscle].shortLabel,
      category: cat,
      met: isCardio ? 8.0 : 5.5,
      defaultSets: isCardio ? 1 : 3,
      defaultReps: isCardio ? 1 : 10,
      defaultWeightKg: isCardio ? 0 : 25,
      defaultDurationMin: isCardio ? 20 : undefined,
    };
    onAddCustomExercise(tmpl);
    handleAddExerciseToWeeklyDay(tmpl);
    setWeeklyCustomName('');
  };

  const handleUpdateWeeklyExercise = (
    exItemId: string,
    patch: Partial<{ sets: number; reps: number; weightKg: number; durationMin: number }>
  ) => {
    setWeeklyPlan((prev) => {
      const day = prev[editingWeekday];
      return {
        ...prev,
        [editingWeekday]: {
          ...day,
          exercises: day.exercises.map((item) =>
            item.id === exItemId ? { ...item, ...patch } : item
          ),
        },
      };
    });
  };

  const handleRemoveWeeklyExercise = (exItemId: string) => {
    setWeeklyPlan((prev) => {
      const day = prev[editingWeekday];
      return {
        ...prev,
        [editingWeekday]: {
          ...day,
          exercises: day.exercises.filter((item) => item.id !== exItemId),
        },
      };
    });
  };

  // Logged session set mutations
  const handleSetChange = (
    exId: string,
    setId: string,
    patch: Partial<{ reps: number; weightKg: number; durationMin: number; completed: boolean }>
  ) => {
    const nextExercises = activeWorkout.exercises.map((ex) => {
      if (ex.id !== exId) return ex;
      const updatedSets = ex.sets.map((s) => (s.id === setId ? { ...s, ...patch } : s));
      const hasCompleted = updatedSets.some((s) => s.completed);
      return {
        ...ex,
        sets: updatedSets,
        aiBurnStatus: hasCompleted ? ('pending' as const) : undefined,
        aiCaloriesBurned: hasCompleted ? ex.aiCaloriesBurned : undefined,
      };
    });
    updateWorkout({ ...activeWorkout, exercises: nextExercises });
  };

  const handleAddSet = (exId: string) => {
    const nextExercises = activeWorkout.exercises.map((ex) => {
      if (ex.id !== exId) return ex;
      const last = ex.sets[ex.sets.length - 1];
      const nextSets = [
        ...ex.sets,
        {
          id: `set-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          reps: last?.reps ?? 10,
          weightKg: last?.weightKg ?? 20,
          durationMin: last?.durationMin,
          completed: true,
        },
      ];
      return { ...ex, sets: nextSets, aiBurnStatus: 'pending' as const };
    });
    updateWorkout({ ...activeWorkout, exercises: nextExercises });
  };

  const handleDeleteSet = (exId: string, setId: string) => {
    const nextExercises = activeWorkout.exercises.map((ex) => {
      if (ex.id !== exId) return ex;
      const nextSets = ex.sets.filter((s) => s.id !== setId);
      const hasCompleted = nextSets.some((s) => s.completed);
      return {
        ...ex,
        sets: nextSets,
        aiBurnStatus: hasCompleted ? ('pending' as const) : undefined,
      };
    });
    updateWorkout({ ...activeWorkout, exercises: nextExercises });
  };

  const handleRemoveExercise = (exId: string) => {
    const remaining = activeWorkout.exercises.filter((ex) => ex.id !== exId);
    updateWorkout({
      ...activeWorkout,
      routineName: buildSessionTitle(remaining, 'Custom Gym Session'),
      exercises: remaining,
    });
  };

  const completedExercisesCount = activeWorkout.exercises.filter((ex) =>
    ex.sets.some((s) => s.completed)
  ).length;

  const chosenTheme = MUSCLE_THEMES[chosenMuscle];
  const todayWeeklyPlan = weeklyPlan[currentWeekdayKey];
  const weeklyLibraryForMuscle = useMemo(
    () => allExercises.filter((ex) => resolveMuscleKey(ex.muscleGroup, ex.category) === weeklyPickerMuscle),
    [allExercises, weeklyPickerMuscle]
  );

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Compact Header: Daily Stats + Mode Toggle + AI Burn Status */}
      <section className="bg-[#121216] border border-white/[0.08] rounded-3xl p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-wider text-zinc-400">
              {selectedDate} · {WEEKDAYS.find((w) => w.key === currentWeekdayKey)?.label} · {profile.currentWeightKg} kg
            </p>
            <h2 className="text-lg sm:text-xl font-bold text-white truncate">
              {activeWorkout.routineName}
            </h2>
          </div>

          <div className="flex items-center gap-1.5 bg-[#18181E] border border-white/[0.08] p-1 rounded-2xl">
            <Clock className="w-3.5 h-3.5 text-red-500 ml-1.5 mr-0.5" />
            {restSecondsLeft > 0 ? (
              <button
                type="button"
                onClick={() => setRestSecondsLeft(0)}
                className="min-h-[32px] px-2.5 py-1 text-xs font-mono font-bold bg-red-600 text-white rounded-xl"
              >
                {Math.floor(restSecondsLeft / 60)}:{String(restSecondsLeft % 60).padStart(2, '0')}
              </button>
            ) : (
              [60, 90].map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => setRestSecondsLeft(sec)}
                  className="min-h-[32px] px-2 py-1 text-xs font-mono text-zinc-300 hover:text-white hover:bg-zinc-800 rounded-xl"
                >
                  {sec}s
                </button>
              ))
            )}
          </div>
        </div>

        {/* 3 Clean Summary KPIs */}
        <div className="grid grid-cols-3 gap-2.5">
          <div className="bg-[#18181E] border border-red-500/25 rounded-2xl p-3">
            <p className="text-[10.5px] text-zinc-400">Burned (AI)</p>
            <p className="text-lg sm:text-2xl font-bold font-mono tabular-nums text-red-400 mt-0.5" data-testid="workout-calories-burned">
              {totals.caloriesBurned} <span className="text-[11px] font-normal text-zinc-400">kcal</span>
            </p>
          </div>
          <div className="bg-[#18181E] border border-white/[0.06] rounded-2xl p-3">
            <p className="text-[10.5px] text-zinc-400">Sets &amp; Reps</p>
            <p className="text-lg sm:text-2xl font-bold font-mono tabular-nums text-white mt-0.5" data-testid="workout-completed-sets">
              {totals.completedSets}s <span className="text-xs font-normal text-zinc-400">· {totals.totalReps}r</span>
            </p>
          </div>
          <div className="bg-[#18181E] border border-white/[0.06] rounded-2xl p-3">
            <p className="text-[10.5px] text-zinc-400">Volume</p>
            <p className="text-lg sm:text-2xl font-bold font-mono tabular-nums text-white mt-0.5" data-testid="workout-total-volume">
              {totals.totalVolumeKg.toLocaleString()} <span className="text-[11px] font-normal text-zinc-400">kg</span>
            </p>
          </div>
        </div>

        {/* 2 Primary Workout Modes: Day Split (Step-by-Step) vs Weekly Split (Fixed Plan) */}
        <div
          className="grid grid-cols-2 gap-1.5 p-1 bg-[#18181E] border border-white/[0.08] rounded-2xl"
          role="tablist"
          aria-label="Workout tracking mode"
        >
          <button
            type="button"
            role="tab"
            aria-selected={splitTab === 'day'}
            onClick={() => setSplitTab('day')}
            className={`min-h-[44px] px-3 py-2 text-xs sm:text-sm font-bold rounded-xl flex items-center justify-center gap-2 transition-colors ${
              splitTab === 'day'
                ? 'bg-red-600 text-white'
                : 'text-zinc-300 hover:text-white'
            }`}
          >
            <Dumbbell className="w-4 h-4 shrink-0" />
            Day Split (Custom)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={splitTab === 'weekly'}
            onClick={() => setSplitTab('weekly')}
            className={`min-h-[44px] px-3 py-2 text-xs sm:text-sm font-bold rounded-xl flex items-center justify-center gap-2 transition-colors ${
              splitTab === 'weekly'
                ? 'bg-red-600 text-white'
                : 'text-zinc-300 hover:text-white'
            }`}
          >
            <Calendar className="w-4 h-4 shrink-0" />
            Weekly Split (Fixed)
          </button>
        </div>

        {/* Compact AI Burn Gate Indicator */}
        {completedExercisesCount > 0 && (
          <div
            role="status"
            aria-live="polite"
            className={`rounded-2xl px-3.5 py-2.5 border flex flex-wrap items-center justify-between gap-2 text-xs ${
              burnAnalyzing || pendingCompletedExercises.length > 0
                ? 'bg-amber-950/30 border-amber-500/40 text-amber-200'
                : burnError
                ? 'bg-red-950/40 border-red-500/40 text-red-200'
                : 'bg-emerald-950/30 border-emerald-500/35 text-emerald-200'
            }`}
          >
            <span className="flex items-center gap-1.5">
              {burnAnalyzing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400 shrink-0" />
              ) : (
                <Flame className="w-3.5 h-3.5 shrink-0" />
              )}
              {burnAnalyzing
                ? 'AI analyzing burned calories...'
                : burnError
                ? burnError
                : pendingCompletedExercises.length > 0
                ? `${pendingCompletedExercises.length} exercise(s) waiting for AI calorie verification`
                : `AI Verified ${totals.caloriesBurned} kcal added to Daily Burned Calories`}
            </span>
            <button
              type="button"
              disabled={burnAnalyzing}
              onClick={() => void runAIBurnAnalysis()}
              className="min-h-[32px] px-2.5 py-1 text-[11px] font-bold bg-[#09090B] border border-white/15 text-white rounded-xl disabled:opacity-50 flex items-center gap-1"
            >
              <RefreshCw className={`w-3 h-3 ${burnAnalyzing ? 'animate-spin' : ''}`} />
              Re-Analyze AI
            </button>
          </div>
        )}

        {statusNotice && (
          <p role="status" aria-live="polite" className="text-xs text-red-200 bg-red-950/50 border border-red-500/30 rounded-2xl px-3.5 py-2">
            {statusNotice}
          </p>
        )}
      </section>

      {/* ===================================================== */}
      {/* TAB 1: DAY SPLIT — CLEAN 1 -> 2 -> 3 STEP-BY-STEP UI */}
      {/* ===================================================== */}
      {splitTab === 'day' && (
        <div className="space-y-4 sm:space-y-5">
          {/* Quick Shortcut to Load Today's Fixed Weekly Split if Not Rest */}
          {!todayWeeklyPlan.isRest && todayWeeklyPlan.exercises.length > 0 && activeWorkout.exercises.length === 0 && (
            <div className="bg-[#121216] border border-white/[0.08] rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-2.5">
              <div className="text-xs text-zinc-300">
                Your fixed <strong className="text-white">{WEEKDAYS.find((w) => w.key === currentWeekdayKey)?.label}</strong>{' '}
                plan has{' '}
                <strong className="text-white">{todayWeeklyPlan.exercises.length} workouts</strong> (
                {todayWeeklyPlan.muscles.map((m) => MUSCLE_THEMES[m].shortLabel).join(' + ') || 'Split'}).
              </div>
              <button
                type="button"
                onClick={() => handleLoadFixedDayPlan(currentWeekdayKey)}
                className="min-h-[38px] px-3.5 py-1.5 text-xs font-bold bg-red-600 hover:bg-red-500 text-white rounded-xl whitespace-nowrap"
              >
                + Load Weekly Plan
              </button>
            </div>
          )}

          {/* Step-by-Step Card */}
          <section className="bg-[#121216] border border-white/[0.08] rounded-3xl p-4 sm:p-6 space-y-4">
            {/* Step Progress Pills */}
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/[0.06]">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                {[
                  { num: 1 as const, label: '1. Select Muscle' },
                  { num: 2 as const, label: '2. Choose Workout' },
                  { num: 3 as const, label: '3. Sets, Reps & Weight' },
                ].map((item, idx) => {
                  const isCurrent = step === item.num;
                  const isReachable = item.num < step || (item.num === 2 && chosenMuscle) || (item.num === 3 && draftExercise);
                  return (
                    <React.Fragment key={item.num}>
                      <button
                        type="button"
                        disabled={!isReachable && !isCurrent}
                        onClick={() => isReachable && setStep(item.num)}
                        className={`min-h-[34px] px-3 py-1 rounded-full text-xs font-bold transition-colors ${
                          isCurrent
                            ? 'bg-red-600 text-white'
                            : isReachable
                            ? 'bg-[#18181E] text-zinc-200 hover:bg-zinc-800 border border-white/10'
                            : 'bg-[#18181E]/50 text-zinc-500 cursor-not-allowed'
                        }`}
                      >
                        {item.label}
                      </button>
                      {idx < 2 && <ChevronRight className="w-3.5 h-3.5 text-zinc-600 hidden sm:inline" />}
                    </React.Fragment>
                  );
                })}
              </div>

              {step > 1 && (
                <button
                  type="button"
                  onClick={() => setStep(step === 3 ? 2 : 1)}
                  className="min-h-[34px] px-2.5 py-1 text-xs font-semibold text-zinc-300 hover:text-white flex items-center gap-1 shrink-0"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back
                </button>
              )}
            </div>

            {/* STEP 1: SELECT MUSCLE FIRST (Distinct Color-Coded Cards like Food Section) */}
            {step === 1 && (
              <div className="space-y-3">
                <div>
                  <h3 className="text-base font-bold text-white">Step 1: Pick Muscle Group for Today</h3>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Tap any muscle group to pick or manually enter your workouts
                  </p>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {MUSCLE_ORDER.map((mKey) => {
                    const theme = MUSCLE_THEMES[mKey];
                    const countInLibrary = allExercises.filter(
                      (ex) => resolveMuscleKey(ex.muscleGroup, ex.category) === mKey
                    ).length;
                    return (
                      <motion.button
                        whileTap={{ scale: 0.97 }}
                        key={mKey}
                        type="button"
                        onClick={() => handleSelectMuscleForStep1(mKey)}
                        className={`min-h-[74px] p-3.5 rounded-2xl border border-white/[0.08] border-l-4 ${theme.borderLeftClass} bg-[#18181E] hover:bg-white/[0.04] text-left flex flex-col justify-between transition-colors`}
                      >
                        <div className="flex items-center justify-between gap-2 w-full">
                          <span className="text-sm font-bold text-white flex items-center gap-2">
                            <span className={`w-2.5 h-2.5 rounded-full ${theme.dotClass}`} />
                            {theme.shortLabel}
                          </span>
                          <ChevronRight className="w-4 h-4 text-zinc-500 shrink-0" />
                        </div>
                        <span className="text-[11px] font-mono text-zinc-400">
                          {countInLibrary} workouts
                        </span>
                      </motion.button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* STEP 2: CHOOSE WORKOUT (Library | Manual | AI Find) */}
            {step === 2 && (
              <div className="space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className={`px-2.5 py-1 rounded-xl text-xs font-bold border ${chosenTheme.pillClass}`}>
                      {chosenTheme.label}
                    </span>
                    <h3 className="text-sm sm:text-base font-bold text-white">
                      Step 2: Choose or Enter Workout
                    </h3>
                  </div>

                  {/* Quick Sub-Mode: Library | Manual | AI Find */}
                  <div className="flex items-center gap-1 p-1 bg-[#18181E] border border-white/10 rounded-xl">
                    {[
                      { id: 'pick' as const, label: 'Workouts', icon: Dumbbell },
                      { id: 'manual' as const, label: 'Manual Name', icon: PenLine },
                      { id: 'ai' as const, label: 'AI Find', icon: Sparkles },
                    ].map((tab) => {
                      const Icon = tab.icon;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setWorkoutSourceTab(tab.id)}
                          className={`min-h-[34px] px-2.5 py-1 text-xs font-semibold rounded-lg flex items-center gap-1 transition-colors ${
                            workoutSourceTab === tab.id
                              ? 'bg-red-600 text-white'
                              : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" />
                          {tab.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 2A. Visual Workout Cards for Chosen Muscle */}
                {workoutSourceTab === 'pick' && (
                  <div className="space-y-3">
                    <search>
                      <label htmlFor="step2-search" className="sr-only">
                        Filter {chosenTheme.label} workouts
                      </label>
                      <div className="relative">
                        <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="step2-search"
                          type="search"
                          placeholder={`Filter ${chosenTheme.shortLabel} workouts...`}
                          value={pickerSearch}
                          onChange={(e) => setPickerSearch(e.target.value)}
                          className="w-full min-h-[42px] pl-9 pr-3 py-2 text-base sm:text-xs bg-[#18181E] text-white placeholder:text-zinc-500 border border-white/10 rounded-2xl"
                        />
                      </div>
                    </search>

                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 max-h-96 overflow-y-auto pr-0.5">
                      {muscleExercises.map((ex) => {
                        const isCardio = ex.category === 'cardio' || ex.category === 'hiit';
                        return (
                          <article
                            key={ex.id}
                            className="bg-[#18181E] border border-white/[0.08] border-t-2 rounded-2xl overflow-hidden flex flex-col justify-between"
                            style={{ borderTopColor: chosenTheme.accentHex }}
                          >
                            <img
                              src={getExerciseImageUrl(ex)}
                              alt={ex.name}
                              loading="lazy"
                              className="w-full aspect-[4/3] object-cover bg-[#09090B]"
                            />
                            <div className="p-2.5 flex-1 flex flex-col justify-between gap-2">
                              <div>
                                <h4 className="text-xs font-bold text-white leading-snug line-clamp-2">
                                  {ex.name}
                                </h4>
                                <p className="text-[10.5px] font-mono text-zinc-400 mt-0.5">
                                  {isCardio
                                    ? `${ex.defaultDurationMin ?? 20} min`
                                    : `${ex.defaultSets}×${ex.defaultReps} · ${ex.defaultWeightKg}kg`}
                                </p>
                              </div>
                              <footer>
                                <button
                                  type="button"
                                  onClick={() => handlePickWorkoutForStep2(ex)}
                                  className="w-full min-h-[36px] px-2.5 py-1.5 text-xs font-bold bg-red-600 hover:bg-red-500 text-white rounded-xl transition-colors"
                                >
                                  Select
                                </button>
                              </footer>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* 2B. Enter Custom Workout Name Manually */}
                {workoutSourceTab === 'manual' && (
                  <form onSubmit={handleManualProceedToStep3} className="p-4 bg-[#18181E] border border-white/10 rounded-2xl space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div className="sm:col-span-2">
                        <label htmlFor="manual-step2-name" className="block text-xs text-zinc-400 mb-1">
                          Workout Name ({chosenTheme.shortLabel}) *
                        </label>
                        <input
                          id="manual-step2-name"
                          type="text"
                          required
                          placeholder={`e.g. Custom ${chosenTheme.shortLabel} Exercise`}
                          value={manualExName}
                          onChange={(e) => setManualExName(e.target.value)}
                          className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm bg-[#09090B] text-white border border-white/10 rounded-xl"
                        />
                      </div>
                      <div>
                        <label htmlFor="manual-step2-cat" className="block text-xs text-zinc-400 mb-1">
                          Type
                        </label>
                        <select
                          id="manual-step2-cat"
                          value={manualCategory}
                          onChange={(e) => setManualCategory(e.target.value as ExerciseCategory)}
                          className="w-full min-h-[44px] px-2.5 py-2 text-sm bg-[#09090B] text-white border border-white/10 rounded-xl"
                        >
                          <option value="strength">Strength</option>
                          <option value="cardio">Cardio</option>
                          <option value="core">Core</option>
                          <option value="hiit">HIIT</option>
                        </select>
                      </div>
                    </div>

                    <button
                      type="submit"
                      className="min-h-[44px] px-5 py-2 text-xs sm:text-sm font-bold bg-red-600 hover:bg-red-500 text-white rounded-xl flex items-center gap-1.5"
                    >
                      Next: Enter Reps &amp; Weight <ChevronRight className="w-4 h-4" />
                    </button>
                  </form>
                )}

                {/* 2C. AI Search Any Exercise */}
                {workoutSourceTab === 'ai' && (
                  <div className="p-4 bg-[#18181E] border border-white/10 rounded-2xl space-y-3">
                    <search>
                      <form onSubmit={handleAISearchInStep2} className="flex flex-wrap gap-2">
                        <label htmlFor="ai-step2-query" className="sr-only">
                          Search any exercise with AI
                        </label>
                        <input
                          id="ai-step2-query"
                          type="search"
                          required
                          placeholder={`Search any ${chosenTheme.shortLabel} workout (e.g. Cable Pec Deck, Zottman Curl)`}
                          value={aiQuery}
                          onChange={(e) => setAiQuery(e.target.value)}
                          className="flex-1 min-w-[200px] min-h-[44px] px-3 py-2 text-base sm:text-sm bg-[#09090B] text-white border border-white/10 rounded-xl"
                        />
                        <button
                          type="submit"
                          disabled={aiLoading}
                          className="min-h-[44px] px-4 py-2 text-xs font-bold bg-red-600 hover:bg-red-500 text-white rounded-xl disabled:opacity-50 flex items-center gap-1.5"
                        >
                          {aiLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                          AI Find
                        </button>
                      </form>
                    </search>

                    {aiError && <p role="alert" className="text-xs text-red-300">{aiError}</p>}

                    {aiResults.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-72 overflow-y-auto">
                        {aiResults.map((ex) => (
                          <article
                            key={ex.id}
                            className="p-2.5 rounded-2xl bg-[#09090B] border border-white/10 flex items-center gap-2.5"
                          >
                            <img
                              src={getExerciseImageUrl(ex)}
                              alt={ex.name}
                              className="w-14 h-11 rounded-xl object-cover shrink-0"
                            />
                            <div className="min-w-0 flex-1">
                              <h4 className="text-xs font-bold text-white truncate">{ex.name}</h4>
                              <p className="text-[10.5px] font-mono text-zinc-400">
                                {ex.muscleGroup} · MET {ex.met}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => handlePickWorkoutForStep2(ex)}
                              className="min-h-[36px] px-3 py-1 text-xs font-bold bg-red-600 hover:bg-red-500 text-white rounded-xl shrink-0"
                            >
                              Select
                            </button>
                          </article>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* STEP 3: ENTER SETS, REPS & WEIGHT -> ADD TO TODAY */}
            {step === 3 && draftExercise && (
              <form onSubmit={handleConfirmAddStep3} className="space-y-4">
                <div className={`p-3.5 rounded-2xl border border-l-4 ${chosenTheme.borderLeftClass} bg-[#18181E] border-white/10 flex items-center justify-between gap-3`}>
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={getExerciseImageUrl(draftExercise)}
                      alt={draftExercise.name}
                      className="w-16 h-12 rounded-xl object-cover shrink-0 bg-[#09090B]"
                    />
                    <div className="min-w-0">
                      <span className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-bold border ${chosenTheme.pillClass}`}>
                        {chosenTheme.shortLabel}
                      </span>
                      <h3 className="text-sm sm:text-base font-bold text-white truncate mt-0.5">
                        {draftExercise.name}
                      </h3>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    className="min-h-[34px] px-3 py-1 text-xs font-semibold bg-[#09090B] border border-white/10 text-zinc-300 hover:text-white rounded-xl shrink-0"
                  >
                    Change
                  </button>
                </div>

                {draftExercise.category === 'cardio' || draftExercise.category === 'hiit' ? (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="step3-sets-cardio" className="block text-xs font-medium text-zinc-300 mb-1">
                        Sessions / Rounds
                      </label>
                      <input
                        id="step3-sets-cardio"
                        type="number"
                        min="1"
                        max="10"
                        value={draftSetsStr}
                        onChange={(e) => setDraftSetsStr(e.target.value)}
                        className="w-full min-h-[48px] px-3 py-2 text-base font-mono font-bold bg-[#18181E] text-white border border-white/10 rounded-2xl"
                      />
                    </div>
                    <div>
                      <label htmlFor="step3-dur-cardio" className="block text-xs font-medium text-zinc-300 mb-1">
                        Minutes per Round
                      </label>
                      <input
                        id="step3-dur-cardio"
                        type="number"
                        min="1"
                        max="240"
                        value={draftDurationStr}
                        onChange={(e) => setDraftDurationStr(e.target.value)}
                        className="w-full min-h-[48px] px-3 py-2 text-base font-mono font-bold bg-[#18181E] text-white border border-white/10 rounded-2xl"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
                    <div>
                      <label htmlFor="step3-sets" className="block text-xs font-medium text-zinc-300 mb-1">
                        Sets
                      </label>
                      <input
                        id="step3-sets"
                        type="number"
                        min="1"
                        max="20"
                        value={draftSetsStr}
                        onChange={(e) => setDraftSetsStr(e.target.value)}
                        className="w-full min-h-[48px] px-3 py-2 text-base font-mono font-bold text-center bg-[#18181E] text-white border border-white/10 rounded-2xl"
                      />
                    </div>
                    <div>
                      <label htmlFor="step3-reps" className="block text-xs font-medium text-zinc-300 mb-1">
                        Reps / Set
                      </label>
                      <input
                        id="step3-reps"
                        type="number"
                        min="1"
                        max="500"
                        value={draftRepsStr}
                        onChange={(e) => setDraftRepsStr(e.target.value)}
                        className="w-full min-h-[48px] px-3 py-2 text-base font-mono font-bold text-center bg-[#18181E] text-white border border-white/10 rounded-2xl"
                      />
                    </div>
                    <div>
                      <label htmlFor="step3-weight" className="block text-xs font-medium text-zinc-300 mb-1">
                        Weight (kg)
                      </label>
                      <input
                        id="step3-weight"
                        type="number"
                        min="0"
                        step="2.5"
                        value={draftWeightStr}
                        onChange={(e) => setDraftWeightStr(e.target.value)}
                        className="w-full min-h-[48px] px-3 py-2 text-base font-mono font-bold text-center bg-[#18181E] text-white border border-white/10 rounded-2xl"
                      />
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  className="w-full min-h-[50px] px-5 py-3 text-sm font-bold bg-red-600 hover:bg-red-500 text-white rounded-2xl flex items-center justify-center gap-2 transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  Add Workout to {selectedDate} &amp; Analyze Burn
                </button>
              </form>
            )}
          </section>

          {/* Today's Logged Workouts List (Color-Coded Cards like Food Diary) */}
          <section className="space-y-3">
            <div className="flex items-center justify-between px-1">
              <h3 className="text-sm sm:text-base font-bold text-white">
                Today&apos;s Logged Workouts ({activeWorkout.exercises.length})
              </h3>
              {activeWorkout.exercises.length > 0 && (
                <span className="text-xs font-mono text-zinc-400">
                  {totals.completedSets} sets · {totals.caloriesBurned} kcal
                </span>
              )}
            </div>

            {activeWorkout.exercises.length === 0 ? (
              <div className="bg-[#121216] border border-white/[0.08] rounded-3xl p-6 text-center text-xs text-zinc-400">
                Use Step 1 above (or Weekly Split tab) to log your first workout for {selectedDate}.
              </div>
            ) : (
              activeWorkout.exercises.map((ex) => {
                const exStats = calculateExerciseCalories(ex, profile.currentWeightKg);
                const isCardio = ex.category === 'cardio' || ex.category === 'hiit';
                const hasCompleted = ex.sets.some((s) => s.completed);
                const theme = getMuscleTheme(ex.muscleGroup, ex.category);

                return (
                  <article
                    key={ex.id}
                    className={`bg-[#121216] border border-white/[0.08] border-l-4 ${theme.borderLeftClass} rounded-3xl p-4 sm:p-5 space-y-3`}
                  >
                    <div className="flex items-start justify-between gap-3 pb-3 border-b border-white/[0.06]">
                      <div className="flex items-center gap-3 min-w-0">
                        <img
                          src={ex.imageUrl || getExerciseImageUrl(ex)}
                          alt={ex.name}
                          className="w-14 h-11 rounded-xl object-cover border border-white/10 shrink-0 bg-[#09090B]"
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <h4 className="text-sm font-bold text-white truncate">{ex.name}</h4>
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${theme.pillClass}`}>
                              {theme.shortLabel}
                            </span>
                          </div>
                          <p className="text-xs text-zinc-400 font-mono tabular-nums mt-0.5">
                            {exStats.completedSets}/{ex.sets.length} sets · {exStats.totalReps} reps ·{' '}
                            {isCardio ? `${exStats.estimatedMinutes}m` : `${exStats.volumeKg.toLocaleString()} kg`} ·{' '}
                            <strong className={ex.aiBurnStatus === 'analyzed' ? 'text-emerald-300' : 'text-amber-300'}>
                              {ex.aiBurnStatus === 'pending' ? 'Analyzing...' : `${exStats.caloriesBurned} kcal`}
                            </strong>
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleAddSet(ex.id)}
                          className="min-h-[34px] px-2.5 py-1 text-xs font-semibold bg-[#18181E] border border-white/10 text-zinc-200 rounded-xl hover:border-red-500/50"
                        >
                          + Set
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveExercise(ex.id)}
                          aria-label={`Remove ${ex.name}`}
                          className="min-w-[34px] min-h-[34px] flex items-center justify-center text-zinc-500 hover:text-red-400 rounded-xl"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {ex.aiBurnStatus === 'pending' && hasCompleted && (
                      <p className="text-[11px] text-amber-300 flex items-center gap-1.5 px-1">
                        <Loader2 className="w-3 h-3 animate-spin" />
                        AI calculating calories burned before adding to Dashboard...
                      </p>
                    )}
                    {ex.aiBurnStatus === 'analyzed' && ex.aiAnalysisNote && (
                      <p className="text-[11px] text-emerald-300/90 px-1">
                        AI Verified: {ex.aiAnalysisNote}
                      </p>
                    )}

                    <div className="space-y-1.5">
                      {ex.sets.map((set, idx) => (
                        <div
                          key={set.id}
                          className={`grid grid-cols-12 gap-2 items-center p-2 rounded-2xl border ${
                            set.completed ? theme.cardBgClass : 'bg-[#18181E] border-white/[0.06]'
                          }`}
                        >
                          <div className="col-span-2 flex items-center gap-1">
                            <span className="font-mono text-xs text-zinc-300">#{idx + 1}</span>
                            {ex.sets.length > 1 && (
                              <button
                                type="button"
                                onClick={() => handleDeleteSet(ex.id, set.id)}
                                aria-label={`Delete ${ex.name} set ${idx + 1}`}
                                className="p-0.5 text-zinc-600 hover:text-red-400"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>

                          {isCardio ? (
                            <div className="col-span-6">
                              <input
                                type="number"
                                min="1"
                                step="1"
                                aria-label={`${ex.name} set ${idx + 1} duration minutes`}
                                value={set.durationMin ?? 20}
                                onChange={(e) =>
                                  handleSetChange(ex.id, set.id, {
                                    durationMin: Math.max(0, Number(e.target.value) || 0),
                                  })
                                }
                                className="w-full min-h-[38px] px-2.5 py-1 text-base sm:text-xs font-mono bg-[#09090B] text-white border border-white/10 rounded-xl"
                              />
                            </div>
                          ) : (
                            <>
                              <div className="col-span-4">
                                <input
                                  type="number"
                                  min="0"
                                  step="2.5"
                                  aria-label={`${ex.name} set ${idx + 1} weight kg`}
                                  value={set.weightKg}
                                  onChange={(e) =>
                                    handleSetChange(ex.id, set.id, {
                                      weightKg: Math.max(0, Number(e.target.value) || 0),
                                    })
                                  }
                                  className="w-full min-h-[38px] px-2 py-1 text-base sm:text-xs font-mono bg-[#09090B] text-white border border-white/10 rounded-xl"
                                />
                              </div>
                              <div className="col-span-3">
                                <input
                                  type="number"
                                  min="0"
                                  step="1"
                                  aria-label={`${ex.name} set ${idx + 1} reps`}
                                  value={set.reps}
                                  onChange={(e) =>
                                    handleSetChange(ex.id, set.id, {
                                      reps: Math.max(0, Number(e.target.value) || 0),
                                    })
                                  }
                                  className="w-full min-h-[38px] px-2 py-1 text-base sm:text-xs font-mono bg-[#09090B] text-white border border-white/10 rounded-xl"
                                />
                              </div>
                            </>
                          )}

                          <div className="col-span-3 flex justify-end">
                            <button
                              type="button"
                              onClick={() => handleSetChange(ex.id, set.id, { completed: !set.completed })}
                              className={`min-h-[38px] w-full px-2 py-1 text-xs font-semibold rounded-xl border ${
                                set.completed
                                  ? 'bg-red-600 border-red-600 text-white'
                                  : 'bg-[#09090B] border-white/10 text-zinc-300'
                              }`}
                            >
                              {set.completed ? 'Done' : 'Check'}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </article>
                );
              })
            )}

            {/* Notes */}
            <div className="bg-[#121216] border border-white/[0.08] rounded-3xl p-4">
              <label htmlFor="workout-notes" className="block text-xs font-medium text-zinc-400 mb-1.5">
                Notes ({selectedDate})
              </label>
              <textarea
                id="workout-notes"
                rows={2}
                placeholder="Track PR weights or notes..."
                value={activeWorkout.notes}
                onChange={(e) => updateWorkout({ ...activeWorkout, notes: e.target.value })}
                className="w-full px-3 py-2 text-base sm:text-sm bg-[#18181E] text-white placeholder:text-zinc-500 border border-white/10 rounded-2xl"
              />
            </div>
          </section>
        </div>
      )}

      {/* ===================================================== */}
      {/* TAB 2: WEEKLY SPLIT — FIXED PLAN BY DAY + WORKOUTS    */}
      {/* ===================================================== */}
      {splitTab === 'weekly' && (
        <section className="bg-[#121216] border border-white/[0.08] rounded-3xl p-4 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-white">Weekly Fixed Split</h3>
              <p className="text-xs text-zinc-400 mt-0.5">
                Choose a day, pick its target muscles &amp; fixed workouts — load any day cleanly whenever you train
              </p>
            </div>
            {!activeWeeklyDayPlan.isRest && activeWeeklyDayPlan.exercises.length > 0 && (
              <button
                type="button"
                onClick={() => handleLoadFixedDayPlan(editingWeekday)}
                className="min-h-[40px] px-4 py-2 text-xs font-bold bg-red-600 hover:bg-red-500 text-white rounded-xl"
              >
                Load {WEEKDAYS.find((w) => w.key === editingWeekday)?.short} Plan into {selectedDate}
              </button>
            )}
          </div>

          {/* 7 Weekday Selector Pills */}
          <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
            {WEEKDAYS.map((wd) => {
              const plan = weeklyPlan[wd.key];
              const isSelected = editingWeekday === wd.key;
              const primaryMuscle = plan.muscles[0];
              const theme = primaryMuscle ? MUSCLE_THEMES[primaryMuscle] : null;
              return (
                <button
                  key={wd.key}
                  type="button"
                  onClick={() => setEditingWeekday(wd.key)}
                  className={`min-h-[60px] p-1.5 sm:p-2 rounded-2xl border text-center flex flex-col items-center justify-center gap-1 transition-colors ${
                    isSelected
                      ? 'bg-red-600/20 border-red-500 text-white'
                      : 'bg-[#18181E] border-white/[0.08] text-zinc-300 hover:border-white/25'
                  }`}
                >
                  <span className="text-[11px] sm:text-xs font-bold">{wd.short}</span>
                  {plan.isRest ? (
                    <span className="text-[9.5px] text-zinc-500">Rest</span>
                  ) : (
                    <span className="flex items-center gap-1 text-[9.5px] font-mono text-zinc-400">
                      {theme && <span className={`w-1.5 h-1.5 rounded-full ${theme.dotClass}`} />}
                      {plan.exercises.length}ex
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Selected Weekday Configurator */}
          <div className="p-4 rounded-2xl bg-[#18181E] border border-white/[0.08] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/[0.06]">
              <h4 className="text-sm sm:text-base font-bold text-white">
                {WEEKDAYS.find((w) => w.key === editingWeekday)?.label} Schedule
              </h4>
              <button
                type="button"
                onClick={() =>
                  setWeeklyPlan((prev) => ({
                    ...prev,
                    [editingWeekday]: {
                      ...prev[editingWeekday],
                      isRest: !prev[editingWeekday].isRest,
                    },
                  }))
                }
                className={`min-h-[36px] px-3 py-1 text-xs font-bold rounded-xl border ${
                  activeWeeklyDayPlan.isRest
                    ? 'bg-emerald-600/20 border-emerald-500/40 text-emerald-300'
                    : 'bg-[#09090B] border-white/15 text-zinc-300 hover:text-white'
                }`}
              >
                {activeWeeklyDayPlan.isRest ? 'Rest Day Active (Tap to Enable Training)' : 'Mark as Rest Day'}
              </button>
            </div>

            {activeWeeklyDayPlan.isRest ? (
              <p className="text-xs text-zinc-400 py-4 text-center">
                {WEEKDAYS.find((w) => w.key === editingWeekday)?.label} is a Rest &amp; Recovery day. You can still log any custom workout in the Day Split tab anytime.
              </p>
            ) : (
              <div className="space-y-4">
                {/* Target Muscles Multi-Select */}
                <div className="space-y-1.5">
                  <span className="block text-xs font-semibold text-zinc-300">
                    Muscles Trained on {WEEKDAYS.find((w) => w.key === editingWeekday)?.short}
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {MUSCLE_ORDER.map((mKey) => {
                      const theme = MUSCLE_THEMES[mKey];
                      const active = activeWeeklyDayPlan.muscles.includes(mKey);
                      return (
                        <button
                          key={mKey}
                          type="button"
                          onClick={() => handleToggleWeeklyMuscle(mKey)}
                          className={`min-h-[34px] px-2.5 py-1 text-xs font-bold rounded-xl border flex items-center gap-1.5 ${
                            active
                              ? theme.activeTabClass
                              : 'bg-[#09090B] text-zinc-400 border-white/10 hover:text-white'
                          }`}
                        >
                          <span className={`w-2 h-2 rounded-full ${theme.dotClass}`} />
                          {theme.shortLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Fixed Workouts List for Selected Day */}
                <div className="space-y-2">
                  <span className="block text-xs font-semibold text-zinc-300">
                    Fixed Workouts ({activeWeeklyDayPlan.exercises.length})
                  </span>
                  {activeWeeklyDayPlan.exercises.length === 0 ? (
                    <p className="text-xs text-zinc-500 py-2">No workouts added for this weekday yet. Pick below.</p>
                  ) : (
                    <div className="space-y-2">
                      {activeWeeklyDayPlan.exercises.map((item) => {
                        const theme = getMuscleTheme(item.muscleGroup, item.category);
                        const isCardio = item.category === 'cardio' || item.category === 'hiit';
                        return (
                          <div
                            key={item.id}
                            className={`p-2.5 rounded-xl bg-[#09090B] border border-white/10 border-l-4 ${theme.borderLeftClass} flex flex-wrap items-center justify-between gap-2`}
                          >
                            <div className="flex items-center gap-2 min-w-0 flex-1">
                              <img
                                src={getExerciseImageUrl(item)}
                                alt={item.name}
                                className="w-11 h-9 rounded-lg object-cover shrink-0"
                              />
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-white truncate">{item.name}</p>
                                <p className="text-[10px] text-zinc-400">{theme.shortLabel}</p>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 text-xs">
                              {isCardio ? (
                                <label className="text-[10px] text-zinc-400 flex items-center gap-1">
                                  Min
                                  <input
                                    type="number"
                                    min="1"
                                    value={item.durationMin ?? 20}
                                    onChange={(e) =>
                                      handleUpdateWeeklyExercise(item.id, {
                                        durationMin: Math.max(1, Number(e.target.value) || 1),
                                      })
                                    }
                                    className="w-14 px-2 py-1 bg-[#18181E] text-white font-mono rounded-lg border border-white/10"
                                  />
                                </label>
                              ) : (
                                <>
                                  <label className="text-[10px] text-zinc-400 flex items-center gap-1">
                                    Sets
                                    <input
                                      type="number"
                                      min="1"
                                      value={item.sets}
                                      onChange={(e) =>
                                        handleUpdateWeeklyExercise(item.id, {
                                          sets: Math.max(1, Number(e.target.value) || 1),
                                        })
                                      }
                                      className="w-11 px-1.5 py-1 bg-[#18181E] text-white font-mono rounded-lg border border-white/10"
                                    />
                                  </label>
                                  <label className="text-[10px] text-zinc-400 flex items-center gap-1">
                                    Reps
                                    <input
                                      type="number"
                                      min="1"
                                      value={item.reps}
                                      onChange={(e) =>
                                        handleUpdateWeeklyExercise(item.id, {
                                          reps: Math.max(1, Number(e.target.value) || 1),
                                        })
                                      }
                                      className="w-11 px-1.5 py-1 bg-[#18181E] text-white font-mono rounded-lg border border-white/10"
                                    />
                                  </label>
                                  <label className="text-[10px] text-zinc-400 flex items-center gap-1">
                                    kg
                                    <input
                                      type="number"
                                      min="0"
                                      step="2.5"
                                      value={item.weightKg}
                                      onChange={(e) =>
                                        handleUpdateWeeklyExercise(item.id, {
                                          weightKg: Math.max(0, Number(e.target.value) || 0),
                                        })
                                      }
                                      className="w-14 px-1.5 py-1 bg-[#18181E] text-white font-mono rounded-lg border border-white/10"
                                    />
                                  </label>
                                </>
                              )}
                              <button
                                type="button"
                                onClick={() => handleRemoveWeeklyExercise(item.id)}
                                aria-label={`Remove ${item.name}`}
                                className="p-1.5 text-zinc-500 hover:text-red-400"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Add Workouts into This Fixed Day */}
                <div className="pt-3 border-t border-white/[0.06] space-y-2.5">
                  <span className="block text-xs font-semibold text-zinc-300">
                    Add Workouts to {WEEKDAYS.find((w) => w.key === editingWeekday)?.short}
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {MUSCLE_ORDER.map((mKey) => {
                      const theme = MUSCLE_THEMES[mKey];
                      return (
                        <button
                          key={mKey}
                          type="button"
                          onClick={() => setWeeklyPickerMuscle(mKey)}
                          className={`min-h-[30px] px-2.5 py-1 text-[11px] font-bold rounded-xl border ${
                            weeklyPickerMuscle === mKey
                              ? theme.activeTabClass
                              : 'bg-[#09090B] text-zinc-400 border-white/10'
                          }`}
                        >
                          {theme.shortLabel}
                        </button>
                      );
                    })}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-40 overflow-y-auto">
                    {weeklyLibraryForMuscle.map((ex) => (
                      <button
                        key={ex.id}
                        type="button"
                        onClick={() => handleAddExerciseToWeeklyDay(ex)}
                        className="px-3 py-2 text-left text-xs bg-[#09090B] hover:bg-red-600/20 border border-white/10 rounded-xl flex items-center justify-between gap-2"
                      >
                        <span className="truncate text-white font-medium">{ex.name}</span>
                        <Plus className="w-3.5 h-3.5 text-red-400 shrink-0" />
                      </button>
                    ))}
                  </div>

                  <form onSubmit={handleAddManualToWeeklyDay} className="flex flex-wrap gap-2">
                    <label htmlFor="weekly-custom-ex" className="sr-only">
                      Add custom workout to weekly plan
                    </label>
                    <input
                      id="weekly-custom-ex"
                      type="text"
                      placeholder={`Or type custom ${MUSCLE_THEMES[weeklyPickerMuscle].shortLabel} workout...`}
                      value={weeklyCustomName}
                      onChange={(e) => setWeeklyCustomName(e.target.value)}
                      className="flex-1 min-w-[180px] min-h-[38px] px-3 py-1.5 text-xs bg-[#09090B] text-white border border-white/10 rounded-xl"
                    />
                    <button
                      type="submit"
                      className="min-h-[38px] px-3.5 py-1.5 text-xs font-bold bg-zinc-100 hover:bg-white text-zinc-950 rounded-xl"
                    >
                      + Add to {WEEKDAYS.find((w) => w.key === editingWeekday)?.short}
                    </button>
                  </form>
                </div>
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
};
