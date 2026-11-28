import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowLeft,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Dumbbell,
  Flame,
  History,
  Loader2,
  PenLine,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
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
  formatDateISO,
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

interface ExerciseHistoryItem {
  date: string;
  muscleGroup: string;
  category: ExerciseCategory;
  sets: Array<{ reps: number; weightKg: number; durationMin?: number; completed: boolean }>;
  totalReps: number;
  maxWeightKg: number;
  volumeKg: number;
  caloriesBurned: number;
}

const WEEKLY_PLAN_STORAGE_KEY = 'afzyfit_fixed_weekly_plan_v2';
const ACTIVE_MODE_STORAGE_KEY = 'afzyfit_workout_mode_v1';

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

function getMondayWeekDates(anchorISO: string): Array<{ iso: string; short: string; dayNum: number }> {
  const [y, m, d] = anchorISO.split('-').map(Number);
  const anchor = new Date(y || 2026, (m || 1) - 1, d || 1);
  const jsDay = anchor.getDay();
  const mondayOffset = jsDay === 0 ? -6 : 1 - jsDay;
  const monday = new Date(anchor);
  monday.setDate(anchor.getDate() + mondayOffset);

  return WEEKDAYS.map((wd, idx) => {
    const dt = new Date(monday);
    dt.setDate(monday.getDate() + idx);
    return {
      iso: formatDateISO(dt),
      short: wd.short,
      dayNum: dt.getDate(),
    };
  });
}

function buildMonthCalendarCells(year: number, monthIndex0: number): Array<{ iso: string; day: number } | null> {
  const firstDay = new Date(year, monthIndex0, 1);
  const daysInMonth = new Date(year, monthIndex0 + 1, 0).getDate();
  const mondayStartOffset = (firstDay.getDay() + 6) % 7; // Mon=0..Sun=6
  const cells: Array<{ iso: string; day: number } | null> = [];
  for (let i = 0; i < mondayStartOffset; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({
      iso: formatDateISO(new Date(year, monthIndex0, d)),
      day: d,
    });
  }
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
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

function normalizeExerciseKey(name: string): string {
  return name.trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export const WorkoutTrackerView: React.FC<WorkoutTrackerViewProps> = ({
  selectedDate,
  profile,
  allExercises,
  workoutsByDate,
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

  // Top Toggle: Turn ON either Day Split OR Weekly Split (mutually exclusive panels!)
  const [splitTab, setSplitTab] = useState<'day' | 'weekly'>(() => {
    try {
      const saved = localStorage.getItem(ACTIVE_MODE_STORAGE_KEY);
      if (saved === 'weekly' || saved === 'day') return saved;
    } catch {
      // Ignore storage errors
    }
    return 'day';
  });

  useEffect(() => {
    try {
      localStorage.setItem(ACTIVE_MODE_STORAGE_KEY, splitTab);
    } catch {
      // Ignore storage errors
    }
  }, [splitTab]);

  // --- DAY SPLIT STEP-BY-STEP WIZARD ---
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [chosenMuscle, setChosenMuscle] = useState<CanonicalMuscleKey>('chest');
  const [workoutSourceTab, setWorkoutSourceTab] = useState<'pick' | 'manual' | 'ai'>('pick');
  const [pickerSearch, setPickerSearch] = useState('');

  // Step 2 manual or AI search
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

  // --- WEEKLY SPLIT PLANNER ---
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

  // --- UNIFIED RECORDS VIEWER (Day | Week | Month Calendar Chart) ---
  const [recordsTab, setRecordsTab] = useState<'day' | 'week' | 'month'>('day');
  const [inspectedRecordDate, setInspectedRecordDate] = useState<string>(selectedDate);
  const [calendarCursor, setCalendarCursor] = useState<{ year: number; month: number }>(() => {
    const [y, m] = selectedDate.split('-').map(Number);
    return { year: y || 2026, month: (m || 1) - 1 };
  });

  useEffect(() => {
    setInspectedRecordDate(selectedDate);
    const [y, m] = selectedDate.split('-').map(Number);
    if (y && m) {
      setCalendarCursor({ year: y, month: m - 1 });
    }
  }, [selectedDate]);

  // --- PREVIOUS RECORDS MODAL (for any exercise while entering OR in log) ---
  const historyDialogRef = useRef<HTMLDialogElement | null>(null);
  const [historyTarget, setHistoryTarget] = useState<{
    name: string;
    muscleGroup: string;
    category: ExerciseCategory;
    exerciseId?: string;
    allowCopyToDraft?: boolean;
  } | null>(null);

  // AI Burn Calorie Analyzer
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

  // Look up ALL previous logged records for any given exercise across workoutsByDate
  const getPreviousRecordsForExercise = useCallback(
    (name: string, exerciseId?: string): ExerciseHistoryItem[] => {
      const targetKey = normalizeExerciseKey(name);
      const rows: ExerciseHistoryItem[] = [];
      const sortedDates = Object.keys(workoutsByDate).sort((a, b) => b.localeCompare(a));

      for (const date of sortedDates) {
        const log = workoutsByDate[date];
        if (!log?.exercises) continue;
        for (const ex of log.exercises) {
          const sameId = Boolean(exerciseId && ex.exerciseId === exerciseId);
          const sameName = targetKey.length > 0 && normalizeExerciseKey(ex.name) === targetKey;
          if (!sameId && !sameName) continue;

          const stats = calculateExerciseCalories(ex, profile.currentWeightKg);
          const maxWeightKg = ex.sets.reduce((mx, s) => Math.max(mx, Number(s.weightKg) || 0), 0);
          rows.push({
            date,
            muscleGroup: ex.muscleGroup,
            category: ex.category,
            sets: ex.sets.map((s) => ({
              reps: s.reps,
              weightKg: s.weightKg,
              durationMin: s.durationMin,
              completed: s.completed,
            })),
            totalReps: stats.totalReps || ex.sets.reduce((acc, s) => acc + (s.reps || 0), 0),
            maxWeightKg,
            volumeKg: stats.volumeKg,
            caloriesBurned: stats.caloriesBurned,
          });
        }
      }
      return rows;
    },
    [workoutsByDate, profile.currentWeightKg]
  );

  const openExerciseHistory = (params: {
    name: string;
    muscleGroup: string;
    category: ExerciseCategory;
    exerciseId?: string;
    allowCopyToDraft?: boolean;
  }) => {
    setHistoryTarget(params);
    historyDialogRef.current?.showModal();
  };

  const closeExerciseHistory = () => {
    historyDialogRef.current?.close();
  };

  const modalHistoryRecords = useMemo(() => {
    if (!historyTarget) return [];
    return getPreviousRecordsForExercise(historyTarget.name, historyTarget.exerciseId);
  }, [historyTarget, getPreviousRecordsForExercise]);

  // Records mutations & pending check for inspectedRecordDate (works for today or any past date!)
  const inspectedWorkout: DailyWorkoutLog = useMemo(
    () =>
      workoutsByDate[inspectedRecordDate] ?? {
        date: inspectedRecordDate,
        routineName: 'Custom Gym Session',
        exercises: [],
        notes: '',
      },
    [workoutsByDate, inspectedRecordDate]
  );

  const workoutsByDateRef = useRef(workoutsByDate);
  workoutsByDateRef.current = workoutsByDate;

  const pendingCompletedForInspected = useMemo(() => {
    const map = new Map<string, WorkoutExerciseLog[]>();
    for (const dt of Array.from(new Set([selectedDate, inspectedRecordDate]))) {
      const log = workoutsByDate[dt];
      if (!log) continue;
      const pend = log.exercises.filter(
        (ex) => ex.aiBurnStatus === 'pending' && ex.sets.some((s) => s.completed)
      );
      if (pend.length > 0) map.set(dt, pend);
    }
    return map;
  }, [workoutsByDate, selectedDate, inspectedRecordDate]);

  // Automatic AI Burn Verification Pipeline (strictly runs before Dashboard Burned Calories updates)
  const runAIBurnAnalysis = useCallback(
    async (explicitDate?: string, explicitExercises?: WorkoutExerciseLog[]) => {
      const targetDate = explicitDate || inspectedRecordDate || selectedDateRef.current;
      const currentLog =
        workoutsByDateRef.current[targetDate] ??
        (targetDate === selectedDateRef.current ? activeWorkoutRef.current : undefined);
      const list = (explicitExercises ?? currentLog?.exercises ?? []).filter((ex) =>
        ex.sets.some((s) => s.completed)
      );
      if (!currentLog || list.length === 0) return;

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
            date: targetDate,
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

        const latest = workoutsByDateRef.current[targetDate];
        if (!latest) return;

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

        onSaveWorkout(targetDate, { ...latest, exercises: nextExercises });
      } catch (err) {
        setBurnError(err instanceof Error ? err.message : 'AI calorie burn analysis failed.');
      } finally {
        setBurnAnalyzing(false);
      }
    },
    [onSaveWorkout, profile, inspectedRecordDate]
  );

  useEffect(() => {
    if (pendingCompletedForInspected.size === 0) {
      lastAnalyzedSigRef.current = '';
      return;
    }
    const entries = Array.from(pendingCompletedForInspected.entries());
    const sig = entries
      .map(
        ([dt, list]) =>
          `${dt}[${list
            .map(
              (ex) =>
                `${ex.id}:${ex.sets
                  .filter((s) => s.completed)
                  .map((s) => `${s.reps}x${s.weightKg}x${s.durationMin ?? 0}`)
                  .join(',')}`
            )
            .join('|')}]`
      )
      .join(';');

    if (sig === lastAnalyzedSigRef.current) return;

    const timer = window.setTimeout(() => {
      lastAnalyzedSigRef.current = sig;
      const [firstDate, firstList] = entries[0];
      void runAIBurnAnalysis(firstDate, firstList);
    }, 550);

    return () => window.clearTimeout(timer);
  }, [pendingCompletedForInspected, runAIBurnAnalysis]);

  // Step 2: Exercises for chosen muscle
  const muscleExercises = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    return allExercises.filter((ex) => {
      const mKey = resolveMuscleKey(ex.muscleGroup, ex.category);
      if (mKey !== chosenMuscle) return false;
      if (!q) return true;
      return ex.name.toLowerCase().includes(q) || ex.muscleGroup.toLowerCase().includes(q);
    });
  }, [allExercises, chosenMuscle, pickerSearch]);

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

  const handlePickWorkoutForStep2 = (tmpl: ExerciseTemplate) => {
    setDraftExercise(tmpl);
    // Pre-fill with previous record if exists so user sees realistic defaults, else template defaults
    const prev = getPreviousRecordsForExercise(tmpl.name, tmpl.id)[0];
    setDraftSetsStr(String(prev ? Math.max(1, prev.sets.length) : tmpl.defaultSets));
    setDraftRepsStr(String(prev?.sets[0]?.reps || tmpl.defaultReps));
    setDraftWeightStr(String(prev ? prev.maxWeightKg : tmpl.defaultWeightKg));
    setDraftDurationStr(String(prev?.sets[0]?.durationMin || tmpl.defaultDurationMin || 20));
    setStep(3);
  };

  const handleManualProceedToStep3 = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = manualExName.trim();
    if (!trimmed) return;
    const isCardio = manualCategory === 'cardio' || manualCategory === 'hiit';
    const customTmpl: ExerciseTemplate = {
      id: `custom-ex-${Date.now()}`,
      name: trimmed,
      muscleGroup: MUSCLE_THEMES[chosenMuscle].shortLabel,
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
      const data = await readApiResponse<{ exercises?: Array<Record<string, unknown>> }>(
        res,
        'AI Workout Finder'
      );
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
        setAiError('No matching exercises found.');
        return;
      }
      setAiResults(mapped);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI search failed.');
    } finally {
      setAiLoading(false);
    }
  };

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

    setStatusNotice(`Logged ${draftExercise.name} — AI analyzing burned calories...`);
    setDraftExercise(null);
    setStep(1);
    setRecordsTab('day');
    setInspectedRecordDate(selectedDate);
  };

  // Weekly Split: Add weekday plan directly into selectedDate records
  const handleLoadFixedDayPlan = (dayKey: WeekdayKey) => {
    const plan = weeklyPlan[dayKey];
    const dayLabel = WEEKDAYS.find((w) => w.key === dayKey)?.label ?? dayKey;
    if (plan.isRest || plan.exercises.length === 0) {
      setStatusNotice(`${dayLabel} is a Rest Day.`);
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
    setRecordsTab('day');
    setInspectedRecordDate(selectedDate);
    setStatusNotice(`Logged ${dayLabel} Split into ${selectedDate} — AI analyzing burned calories...`);
  };

  const activeWeeklyDayPlan = weeklyPlan[editingWeekday];

  const handleToggleWeeklyMuscle = (mKey: CanonicalMuscleKey) => {
    setWeeklyPlan((prev) => {
      const day = prev[editingWeekday];
      const exists = day.muscles.includes(mKey);
      const nextMuscles = exists ? day.muscles.filter((m) => m !== mKey) : [...day.muscles, mKey];
      return {
        ...prev,
        [editingWeekday]: { ...day, isRest: false, muscles: nextMuscles },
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

  const handleSetChangeForDate = (
    targetDate: string,
    exId: string,
    setId: string,
    patch: Partial<{ reps: number; weightKg: number; durationMin: number; completed: boolean }>
  ) => {
    const base = workoutsByDate[targetDate];
    if (!base) return;
    const nextExercises = base.exercises.map((ex) => {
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
    updateWorkout({ ...base, exercises: nextExercises }, targetDate);
  };

  const handleAddSetForDate = (targetDate: string, exId: string) => {
    const base = workoutsByDate[targetDate];
    if (!base) return;
    const nextExercises = base.exercises.map((ex) => {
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
    updateWorkout({ ...base, exercises: nextExercises }, targetDate);
  };

  const handleDeleteSetForDate = (targetDate: string, exId: string, setId: string) => {
    const base = workoutsByDate[targetDate];
    if (!base) return;
    const nextExercises = base.exercises.map((ex) => {
      if (ex.id !== exId) return ex;
      const nextSets = ex.sets.filter((s) => s.id !== setId);
      const hasCompleted = nextSets.some((s) => s.completed);
      return {
        ...ex,
        sets: nextSets,
        aiBurnStatus: hasCompleted ? ('pending' as const) : undefined,
      };
    });
    updateWorkout({ ...base, exercises: nextExercises }, targetDate);
  };

  const handleRemoveExerciseForDate = (targetDate: string, exId: string) => {
    const base = workoutsByDate[targetDate];
    if (!base) return;
    const remaining = base.exercises.filter((ex) => ex.id !== exId);
    updateWorkout(
      {
        ...base,
        routineName: buildSessionTitle(remaining, 'Custom Gym Session'),
        exercises: remaining,
      },
      targetDate
    );
  };

  // --- WEEKLY & MONTHLY RECORDS AGGREGATIONS (for single unified viewer) ---
  const weeklyChartAndRows = useMemo(() => {
    const dates = getMondayWeekDates(inspectedRecordDate);
    let weekSets = 0;
    let weekReps = 0;
    let weekVolumeKg = 0;
    let weekCalories = 0;

    const rows = dates.map((d) => {
      const log = workoutsByDate[d.iso];
      const dt = log
        ? calculateWorkoutTotals(log.exercises, profile.currentWeightKg)
        : { completedSets: 0, totalSets: 0, totalReps: 0, totalVolumeKg: 0, estimatedMinutes: 0, caloriesBurned: 0 };
      const muscles = log
        ? Array.from(new Set(log.exercises.map((ex) => resolveMuscleKey(ex.muscleGroup, ex.category))))
        : [];
      weekSets += dt.completedSets;
      weekReps += dt.totalReps;
      weekVolumeKg += dt.totalVolumeKg;
      weekCalories += dt.caloriesBurned;
      return {
        ...d,
        exercisesCount: log?.exercises.length ?? 0,
        completedSets: dt.completedSets,
        totalReps: dt.totalReps,
        totalVolumeKg: dt.totalVolumeKg,
        caloriesBurned: dt.caloriesBurned,
        muscles,
      };
    });

    return { rows, weekSets, weekReps, weekVolumeKg, weekCalories };
  }, [inspectedRecordDate, workoutsByDate, profile.currentWeightKg]);

  const monthData = useMemo(() => {
    const cells = buildMonthCalendarCells(calendarCursor.year, calendarCursor.month);
    const monthPrefix = `${calendarCursor.year}-${String(calendarCursor.month + 1).padStart(2, '0')}-`;
    let totalSessions = 0;
    let totalSets = 0;
    let totalReps = 0;
    let totalVolumeKg = 0;
    let totalCalories = 0;

    const byDateStats = new Map<
      string,
      {
        exercises: number;
        sets: number;
        reps: number;
        volumeKg: number;
        caloriesBurned: number;
        muscles: CanonicalMuscleKey[];
      }
    >();

    for (const [iso, log] of Object.entries(workoutsByDate)) {
      if (!iso.startsWith(monthPrefix) || log.exercises.length === 0) continue;
      const dt = calculateWorkoutTotals(log.exercises, profile.currentWeightKg);
      const muscles = Array.from(
        new Set(log.exercises.map((ex) => resolveMuscleKey(ex.muscleGroup, ex.category)))
      );
      byDateStats.set(iso, {
        exercises: log.exercises.length,
        sets: dt.completedSets,
        reps: dt.totalReps,
        volumeKg: dt.totalVolumeKg,
        caloriesBurned: dt.caloriesBurned,
        muscles,
      });
      totalSessions += 1;
      totalSets += dt.completedSets;
      totalReps += dt.totalReps;
      totalVolumeKg += dt.totalVolumeKg;
      totalCalories += dt.caloriesBurned;
    }

    const chartData = Array.from(byDateStats.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([iso, st]) => ({
        day: iso.slice(8),
        reps: st.reps,
        volume: st.volumeKg,
        kcal: st.caloriesBurned,
      }));

    const monthLabel = new Date(calendarCursor.year, calendarCursor.month, 1).toLocaleDateString('en-US', {
      month: 'long',
      year: 'numeric',
    });

    return {
      cells,
      byDateStats,
      chartData,
      monthLabel,
      totalSessions,
      totalSets,
      totalReps,
      totalVolumeKg,
      totalCalories,
    };
  }, [calendarCursor, workoutsByDate, profile.currentWeightKg]);

  const completedExercisesCount = activeWorkout.exercises.filter((ex) =>
    ex.sets.some((s) => s.completed)
  ).length;
  const chosenTheme = MUSCLE_THEMES[chosenMuscle];
  const weeklyLibraryForMuscle = useMemo(
    () => allExercises.filter((ex) => resolveMuscleKey(ex.muscleGroup, ex.category) === weeklyPickerMuscle),
    [allExercises, weeklyPickerMuscle]
  );

  const inspectedTotals = useMemo(
    () => calculateWorkoutTotals(inspectedWorkout.exercises, profile.currentWeightKg),
    [inspectedWorkout.exercises, profile.currentWeightKg]
  );

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* 1. COMPACT TOP BAR: Mode Switcher + Compact KPIs + Rest Timer */}
      <section className="bg-[#121216] border border-white/[0.08] rounded-2xl p-3 sm:p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[10px] uppercase tracking-wider text-zinc-400">
              {selectedDate} · {profile.currentWeightKg}kg
            </p>
            <h2 className="text-sm sm:text-base font-bold text-white truncate">
              {activeWorkout.routineName}
            </h2>
          </div>

          <div className="flex items-center gap-1 bg-[#18181E] border border-white/[0.08] p-0.5 rounded-xl shrink-0">
            <Clock className="w-3 h-3 text-red-500 ml-1" />
            {restSecondsLeft > 0 ? (
              <button
                type="button"
                onClick={() => setRestSecondsLeft(0)}
                className="h-7 px-2 text-[11px] font-mono font-bold bg-red-600 text-white rounded-lg"
              >
                {Math.floor(restSecondsLeft / 60)}:{String(restSecondsLeft % 60).padStart(2, '0')}
              </button>
            ) : (
              [60, 90].map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => setRestSecondsLeft(sec)}
                  className="h-7 px-2 text-[11px] font-mono text-zinc-300 hover:text-white rounded-lg"
                >
                  {sec}s
                </button>
              ))
            )}
          </div>
        </div>

        {/* Compact 3 Metrics */}
        <div className="grid grid-cols-3 gap-2">
          <div className="bg-[#18181E] border border-red-500/25 rounded-xl px-2.5 py-2">
            <p className="text-[10px] text-zinc-400">Burn (AI)</p>
            <p className="text-sm sm:text-lg font-bold font-mono tabular-nums text-red-400" data-testid="workout-calories-burned">
              {totals.caloriesBurned} <span className="text-[10px] font-normal text-zinc-400">kcal</span>
            </p>
          </div>
          <div className="bg-[#18181E] border border-white/[0.06] rounded-xl px-2.5 py-2">
            <p className="text-[10px] text-zinc-400">Sets · Reps</p>
            <p className="text-sm sm:text-lg font-bold font-mono tabular-nums text-white" data-testid="workout-completed-sets">
              {totals.completedSets}s <span className="text-[11px] font-normal text-zinc-400">· {totals.totalReps}r</span>
            </p>
          </div>
          <div className="bg-[#18181E] border border-white/[0.06] rounded-xl px-2.5 py-2">
            <p className="text-[10px] text-zinc-400">Volume</p>
            <p className="text-sm sm:text-lg font-bold font-mono tabular-nums text-white" data-testid="workout-total-volume">
              {totals.totalVolumeKg.toLocaleString()} <span className="text-[10px] font-normal text-zinc-400">kg</span>
            </p>
          </div>
        </div>

        {/* Turn On Either Day Split OR Weekly Split */}
        <div
          className="grid grid-cols-2 gap-1 p-1 bg-[#18181E] border border-white/[0.08] rounded-xl"
          role="tablist"
          aria-label="Turn on Day Split or Weekly Split"
        >
          <button
            type="button"
            role="tab"
            aria-selected={splitTab === 'day'}
            onClick={() => setSplitTab('day')}
            className={`h-9 px-2 text-xs font-bold rounded-lg flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${
              splitTab === 'day' ? 'bg-red-600 text-white' : 'text-zinc-300 hover:text-white'
            }`}
          >
            <Dumbbell className="w-3.5 h-3.5 shrink-0" />
            Day Split
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={splitTab === 'weekly'}
            onClick={() => setSplitTab('weekly')}
            className={`h-9 px-2 text-xs font-bold rounded-lg flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${
              splitTab === 'weekly' ? 'bg-red-600 text-white' : 'text-zinc-300 hover:text-white'
            }`}
          >
            <Calendar className="w-3.5 h-3.5 shrink-0" />
            Weekly Split
          </button>
        </div>

        {/* Compact AI Burn Gate Indicator */}
        {completedExercisesCount > 0 && (
          <div
            role="status"
            aria-live="polite"
            className={`rounded-xl px-2.5 py-2 border flex items-center justify-between gap-2 text-[11px] ${
              burnAnalyzing || pendingCompletedExercises.length > 0
                ? 'bg-amber-950/30 border-amber-500/40 text-amber-200'
                : burnError
                ? 'bg-red-950/40 border-red-500/40 text-red-200'
                : 'bg-emerald-950/30 border-emerald-500/35 text-emerald-200'
            }`}
          >
            <span className="flex items-center gap-1.5 truncate">
              {burnAnalyzing ? (
                <Loader2 className="w-3 h-3 animate-spin text-amber-400 shrink-0" />
              ) : (
                <Flame className="w-3 h-3 shrink-0" />
              )}
              <span className="truncate">
                {burnAnalyzing
                  ? 'AI calculating burned kcal...'
                  : burnError
                  ? burnError
                  : pendingCompletedExercises.length > 0
                  ? `${pendingCompletedExercises.length} pending AI burn check`
                  : `AI Verified: ${totals.caloriesBurned} kcal -> Dashboard`}
              </span>
            </span>
            <button
              type="button"
              disabled={burnAnalyzing}
              onClick={() => void runAIBurnAnalysis()}
              className="h-7 px-2 text-[10px] font-bold bg-[#09090B] border border-white/15 text-white rounded-lg disabled:opacity-50 shrink-0 flex items-center gap-1"
            >
              <RefreshCw className={`w-2.5 h-2.5 ${burnAnalyzing ? 'animate-spin' : ''}`} />
              Re-Scan
            </button>
          </div>
        )}

        {statusNotice && (
          <p role="status" aria-live="polite" className="text-[11px] text-red-200 bg-red-950/50 border border-red-500/30 rounded-xl px-3 py-1.5">
            {statusNotice}
          </p>
        )}
      </section>

      {/* ================================================================= */}
      {/* MODE 1: DAY SPLIT ONLY (Zero Weekly UI, Clean Step 1 -> 2 -> 3)    */}
      {/* ================================================================= */}
      {splitTab === 'day' && (
        <section className="bg-[#121216] border border-white/[0.08] rounded-2xl p-3 sm:p-4 space-y-3">
          {/* Compact 1-Row Step Bar */}
          <div className="flex items-center justify-between gap-1.5 pb-2 border-b border-white/[0.06]">
            <div className="grid grid-cols-3 gap-1 flex-1">
              {[
                { num: 1 as const, label: '1. Muscle' },
                { num: 2 as const, label: '2. Workout' },
                { num: 3 as const, label: '3. Sets/Reps' },
              ].map((item) => {
                const isCurrent = step === item.num;
                const isReachable =
                  item.num < step ||
                  (item.num === 2 && Boolean(chosenMuscle)) ||
                  (item.num === 3 && Boolean(draftExercise));
                return (
                  <button
                    key={item.num}
                    type="button"
                    disabled={!isReachable && !isCurrent}
                    onClick={() => isReachable && setStep(item.num)}
                    className={`h-7 px-1.5 rounded-lg text-[10.5px] font-bold truncate transition-colors ${
                      isCurrent
                        ? 'bg-red-600 text-white'
                        : isReachable
                        ? 'bg-[#18181E] text-zinc-200 border border-white/10'
                        : 'bg-[#18181E]/50 text-zinc-500 cursor-not-allowed'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
            {step > 1 && (
              <button
                type="button"
                onClick={() => setStep(step === 3 ? 2 : 1)}
                className="h-7 px-2 text-[10.5px] font-semibold bg-[#18181E] border border-white/10 text-zinc-200 rounded-lg flex items-center gap-1 shrink-0"
              >
                <ArrowLeft className="w-3 h-3" />
                Back
              </button>
            )}
          </div>

          {/* STEP 1: COMPACT MUSCLE PICKER */}
          {step === 1 && (
            <div className="space-y-2">
              <p className="text-xs font-bold text-white">Select Muscle Group</p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 sm:gap-2">
                {MUSCLE_ORDER.map((mKey) => {
                  const theme = MUSCLE_THEMES[mKey];
                  const countInLib = allExercises.filter(
                    (ex) => resolveMuscleKey(ex.muscleGroup, ex.category) === mKey
                  ).length;
                  return (
                    <button
                      key={mKey}
                      type="button"
                      onClick={() => handleSelectMuscleForStep1(mKey)}
                      className={`px-2.5 py-2 rounded-xl border border-white/[0.08] border-l-4 ${theme.borderLeftClass} bg-[#18181E] hover:bg-white/[0.04] text-left flex items-center justify-between gap-1.5 transition-colors`}
                    >
                      <div className="min-w-0">
                        <span className="text-xs font-bold text-white flex items-center gap-1.5 truncate">
                          <span className={`w-2 h-2 rounded-full ${theme.dotClass} shrink-0`} />
                          {theme.shortLabel}
                        </span>
                        <span className="text-[10px] font-mono text-zinc-400 block">
                          {countInLib} ex
                        </span>
                      </div>
                      <ChevronRight className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* STEP 2: COMPACT WORKOUT PICKER / MANUAL / AI */}
          {step === 2 && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold border ${chosenTheme.pillClass}`}>
                    {chosenTheme.shortLabel}
                  </span>
                  <span className="text-xs font-bold text-white">Pick or Enter Workout</span>
                </div>

                <div className="flex items-center gap-1 p-0.5 bg-[#18181E] border border-white/10 rounded-lg">
                  {[
                    { id: 'pick' as const, label: 'Workouts', icon: Dumbbell },
                    { id: 'manual' as const, label: 'Manual', icon: PenLine },
                    { id: 'ai' as const, label: 'AI Find', icon: Sparkles },
                  ].map((tab) => {
                    const Icon = tab.icon;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setWorkoutSourceTab(tab.id)}
                        className={`h-7 px-2 text-[10.5px] font-semibold rounded-md flex items-center gap-1 ${
                          workoutSourceTab === tab.id ? 'bg-red-600 text-white' : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        <Icon className="w-3 h-3" />
                        {tab.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {workoutSourceTab === 'pick' && (
                <div className="space-y-2">
                  <search>
                    <label htmlFor="step2-search" className="sr-only">
                      Filter {chosenTheme.label} workouts
                    </label>
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="step2-search"
                        type="search"
                        placeholder={`Filter ${chosenTheme.shortLabel} workouts...`}
                        value={pickerSearch}
                        onChange={(e) => setPickerSearch(e.target.value)}
                        className="w-full h-9 pl-8 pr-2.5 text-base sm:text-xs bg-[#18181E] text-white placeholder:text-zinc-500 border border-white/10 rounded-xl"
                      />
                    </div>
                  </search>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 max-h-72 overflow-y-auto pr-0.5">
                    {muscleExercises.map((ex) => {
                      const isCardio = ex.category === 'cardio' || ex.category === 'hiit';
                      const lastRec = getPreviousRecordsForExercise(ex.name, ex.id)[0];
                      return (
                        <article
                          key={ex.id}
                          className="p-2 rounded-xl bg-[#18181E] border border-white/[0.08] flex items-center gap-2"
                        >
                          <img
                            src={getExerciseImageUrl(ex)}
                            alt={ex.name}
                            loading="lazy"
                            className="w-12 h-9 rounded-lg object-cover shrink-0 bg-[#09090B]"
                          />
                          <div className="min-w-0 flex-1">
                            <h4 className="text-[11.5px] font-bold text-white truncate">{ex.name}</h4>
                            <p className="text-[10px] font-mono text-zinc-400 truncate">
                              {lastRec
                                ? `Prev: ${lastRec.maxWeightKg}kg · ${lastRec.totalReps}r`
                                : isCardio
                                ? `${ex.defaultDurationMin ?? 20}m`
                                : `${ex.defaultSets}×${ex.defaultReps} · ${ex.defaultWeightKg}kg`}
                            </p>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            {lastRec && (
                              <button
                                type="button"
                                onClick={() =>
                                  openExerciseHistory({
                                    name: ex.name,
                                    muscleGroup: ex.muscleGroup,
                                    category: ex.category,
                                    exerciseId: ex.id,
                                  })
                                }
                                aria-label={`Previous records for ${ex.name}`}
                                title="View previous records"
                                className="h-7 w-7 flex items-center justify-center rounded-lg bg-[#09090B] border border-white/10 text-zinc-300 hover:text-white"
                              >
                                <History className="w-3 h-3" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handlePickWorkoutForStep2(ex)}
                              className="h-7 px-2.5 text-[11px] font-bold bg-red-600 hover:bg-red-500 text-white rounded-lg"
                            >
                              Pick
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </div>
              )}

              {workoutSourceTab === 'manual' && (
                <form onSubmit={handleManualProceedToStep3} className="p-3 bg-[#18181E] border border-white/10 rounded-xl space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div className="sm:col-span-2">
                      <label htmlFor="manual-step2-name" className="block text-[10.5px] text-zinc-400 mb-1">
                        Workout Name ({chosenTheme.shortLabel}) *
                      </label>
                      <input
                        id="manual-step2-name"
                        type="text"
                        required
                        placeholder={`e.g. Custom ${chosenTheme.shortLabel} Workout`}
                        value={manualExName}
                        onChange={(e) => setManualExName(e.target.value)}
                        className="w-full h-9 px-2.5 text-base sm:text-xs bg-[#09090B] text-white border border-white/10 rounded-lg"
                      />
                    </div>
                    <div>
                      <label htmlFor="manual-step2-cat" className="block text-[10.5px] text-zinc-400 mb-1">
                        Type
                      </label>
                      <select
                        id="manual-step2-cat"
                        value={manualCategory}
                        onChange={(e) => setManualCategory(e.target.value as ExerciseCategory)}
                        className="w-full h-9 px-2 text-xs bg-[#09090B] text-white border border-white/10 rounded-lg"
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
                    className="h-8 px-3.5 text-xs font-bold bg-red-600 hover:bg-red-500 text-white rounded-lg inline-flex items-center gap-1"
                  >
                    Next: Sets &amp; Reps <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </form>
              )}

              {workoutSourceTab === 'ai' && (
                <div className="p-3 bg-[#18181E] border border-white/10 rounded-xl space-y-2.5">
                  <search>
                    <form onSubmit={handleAISearchInStep2} className="flex gap-1.5">
                      <label htmlFor="ai-step2-query" className="sr-only">
                        Search any exercise with AI
                      </label>
                      <input
                        id="ai-step2-query"
                        type="search"
                        required
                        placeholder={`Search ${chosenTheme.shortLabel} workout with AI...`}
                        value={aiQuery}
                        onChange={(e) => setAiQuery(e.target.value)}
                        className="flex-1 h-9 px-2.5 text-base sm:text-xs bg-[#09090B] text-white border border-white/10 rounded-lg"
                      />
                      <button
                        type="submit"
                        disabled={aiLoading}
                        className="h-9 px-3 text-xs font-bold bg-red-600 hover:bg-red-500 text-white rounded-lg disabled:opacity-50 flex items-center gap-1 shrink-0"
                      >
                        {aiLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                        Find
                      </button>
                    </form>
                  </search>
                  {aiError && <p role="alert" className="text-[11px] text-red-300">{aiError}</p>}
                  {aiResults.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-52 overflow-y-auto">
                      {aiResults.map((ex) => (
                        <article
                          key={ex.id}
                          className="p-2 rounded-xl bg-[#09090B] border border-white/10 flex items-center gap-2"
                        >
                          <img
                            src={getExerciseImageUrl(ex)}
                            alt={ex.name}
                            className="w-11 h-8 rounded-lg object-cover shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <h4 className="text-[11px] font-bold text-white truncate">{ex.name}</h4>
                            <p className="text-[10px] font-mono text-zinc-400">
                              {ex.muscleGroup} · MET {ex.met}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handlePickWorkoutForStep2(ex)}
                            className="h-7 px-2.5 text-[11px] font-bold bg-red-600 hover:bg-red-500 text-white rounded-lg shrink-0"
                          >
                            Pick
                          </button>
                        </article>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* STEP 3: COMPACT SETS / REPS / WEIGHT + PREVIOUS RECORDS BUTTON */}
          {step === 3 && draftExercise && (
            <form onSubmit={handleConfirmAddStep3} className="space-y-3">
              <div className={`p-2.5 rounded-xl border border-l-4 ${chosenTheme.borderLeftClass} bg-[#18181E] border-white/10 flex items-center justify-between gap-2`}>
                <div className="flex items-center gap-2.5 min-w-0">
                  <img
                    src={getExerciseImageUrl(draftExercise)}
                    alt={draftExercise.name}
                    className="w-12 h-9 rounded-lg object-cover shrink-0 bg-[#09090B]"
                  />
                  <div className="min-w-0">
                    <span className={`inline-block px-1.5 py-0.5 rounded text-[9.5px] font-bold border ${chosenTheme.pillClass}`}>
                      {chosenTheme.shortLabel}
                    </span>
                    <h3 className="text-xs sm:text-sm font-bold text-white truncate">{draftExercise.name}</h3>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      openExerciseHistory({
                        name: draftExercise.name,
                        muscleGroup: draftExercise.muscleGroup,
                        category: draftExercise.category,
                        exerciseId: draftExercise.id,
                        allowCopyToDraft: true,
                      })
                    }
                    className="h-7 px-2 text-[10.5px] font-bold bg-[#09090B] border border-red-500/40 text-red-300 hover:text-white rounded-lg flex items-center gap-1"
                  >
                    <History className="w-3 h-3" />
                    Prev Records
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    className="h-7 px-2 text-[10.5px] font-semibold bg-[#09090B] border border-white/10 text-zinc-300 rounded-lg"
                  >
                    Change
                  </button>
                </div>
              </div>

              {draftExercise.category === 'cardio' || draftExercise.category === 'hiit' ? (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="step3-sets-cardio" className="block text-[10.5px] text-zinc-300 mb-1">
                      Rounds
                    </label>
                    <input
                      id="step3-sets-cardio"
                      type="number"
                      min="1"
                      max="10"
                      value={draftSetsStr}
                      onChange={(e) => setDraftSetsStr(e.target.value)}
                      className="w-full h-10 px-2.5 text-base sm:text-sm font-mono font-bold bg-[#18181E] text-white border border-white/10 rounded-xl"
                    />
                  </div>
                  <div>
                    <label htmlFor="step3-dur-cardio" className="block text-[10.5px] text-zinc-300 mb-1">
                      Minutes
                    </label>
                    <input
                      id="step3-dur-cardio"
                      type="number"
                      min="1"
                      max="240"
                      value={draftDurationStr}
                      onChange={(e) => setDraftDurationStr(e.target.value)}
                      className="w-full h-10 px-2.5 text-base sm:text-sm font-mono font-bold bg-[#18181E] text-white border border-white/10 rounded-xl"
                    />
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label htmlFor="step3-sets" className="block text-[10.5px] text-zinc-300 mb-1">
                      Sets
                    </label>
                    <input
                      id="step3-sets"
                      type="number"
                      min="1"
                      max="20"
                      value={draftSetsStr}
                      onChange={(e) => setDraftSetsStr(e.target.value)}
                      className="w-full h-10 px-2 text-base sm:text-sm font-mono font-bold text-center bg-[#18181E] text-white border border-white/10 rounded-xl"
                    />
                  </div>
                  <div>
                    <label htmlFor="step3-reps" className="block text-[10.5px] text-zinc-300 mb-1">
                      Reps / Set
                    </label>
                    <input
                      id="step3-reps"
                      type="number"
                      min="1"
                      max="500"
                      value={draftRepsStr}
                      onChange={(e) => setDraftRepsStr(e.target.value)}
                      className="w-full h-10 px-2 text-base sm:text-sm font-mono font-bold text-center bg-[#18181E] text-white border border-white/10 rounded-xl"
                    />
                  </div>
                  <div>
                    <label htmlFor="step3-weight" className="block text-[10.5px] text-zinc-300 mb-1">
                      Weight (kg)
                    </label>
                    <input
                      id="step3-weight"
                      type="number"
                      min="0"
                      step="2.5"
                      value={draftWeightStr}
                      onChange={(e) => setDraftWeightStr(e.target.value)}
                      className="w-full h-10 px-2 text-base sm:text-sm font-mono font-bold text-center bg-[#18181E] text-white border border-white/10 rounded-xl"
                    />
                  </div>
                </div>
              )}

              <button
                type="submit"
                className="w-full h-10 px-4 text-xs sm:text-sm font-bold bg-red-600 hover:bg-red-500 text-white rounded-xl flex items-center justify-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                Add to {selectedDate} &amp; Analyze AI Burn
              </button>
            </form>
          )}
        </section>
      )}

      {/* ================================================================= */}
      {/* MODE 2: WEEKLY SPLIT ONLY (Fixed Day Plan Setup & Log)            */}
      {/* ================================================================= */}
      {splitTab === 'weekly' && (
        <section className="bg-[#121216] border border-white/[0.08] rounded-2xl p-3 sm:p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs sm:text-sm font-bold text-white">Weekly Fixed Split</h3>
              <p className="text-[10.5px] text-zinc-400">
                Set fixed muscles &amp; workouts per weekday — tap Log to add into records
              </p>
            </div>
            {!activeWeeklyDayPlan.isRest && activeWeeklyDayPlan.exercises.length > 0 && (
              <button
                type="button"
                onClick={() => handleLoadFixedDayPlan(editingWeekday)}
                className="h-8 px-3 text-[11px] font-bold bg-red-600 hover:bg-red-500 text-white rounded-lg shrink-0"
              >
                + Log {WEEKDAYS.find((w) => w.key === editingWeekday)?.short} to {selectedDate}
              </button>
            )}
          </div>

          <div className="grid grid-cols-7 gap-1">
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
                  className={`h-11 px-1 rounded-xl border text-center flex flex-col items-center justify-center gap-0.5 ${
                    isSelected
                      ? 'bg-red-600/20 border-red-500 text-white'
                      : 'bg-[#18181E] border-white/[0.08] text-zinc-300'
                  }`}
                >
                  <span className="text-[10.5px] font-bold">{wd.short}</span>
                  {plan.isRest ? (
                    <span className="text-[9px] text-zinc-500">Rest</span>
                  ) : (
                    <span className="flex items-center gap-0.5 text-[9px] font-mono text-zinc-400">
                      {theme && <span className={`w-1.5 h-1.5 rounded-full ${theme.dotClass}`} />}
                      {plan.exercises.length}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="p-3 rounded-xl bg-[#18181E] border border-white/[0.08] space-y-3">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/[0.06]">
              <span className="text-xs font-bold text-white">
                {WEEKDAYS.find((w) => w.key === editingWeekday)?.label} Plan
              </span>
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
                className={`h-7 px-2.5 text-[10.5px] font-bold rounded-lg border ${
                  activeWeeklyDayPlan.isRest
                    ? 'bg-emerald-600/20 border-emerald-500/40 text-emerald-300'
                    : 'bg-[#09090B] border-white/15 text-zinc-300'
                }`}
              >
                {activeWeeklyDayPlan.isRest ? 'Rest Active' : 'Set Rest Day'}
              </button>
            </div>

            {activeWeeklyDayPlan.isRest ? (
              <p className="text-[11px] text-zinc-400 py-2 text-center">
                Rest &amp; Recovery day. Switch to Day Split anytime if you train.
              </p>
            ) : (
              <div className="space-y-2.5">
                <div className="flex flex-wrap gap-1">
                  {MUSCLE_ORDER.map((mKey) => {
                    const theme = MUSCLE_THEMES[mKey];
                    const active = activeWeeklyDayPlan.muscles.includes(mKey);
                    return (
                      <button
                        key={mKey}
                        type="button"
                        onClick={() => handleToggleWeeklyMuscle(mKey)}
                        className={`h-7 px-2 text-[10.5px] font-bold rounded-lg border flex items-center gap-1 ${
                          active ? theme.activeTabClass : 'bg-[#09090B] text-zinc-400 border-white/10'
                        }`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${theme.dotClass}`} />
                        {theme.shortLabel}
                      </button>
                    );
                  })}
                </div>

                {activeWeeklyDayPlan.exercises.length > 0 && (
                  <div className="space-y-1.5">
                    {activeWeeklyDayPlan.exercises.map((item) => {
                      const theme = getMuscleTheme(item.muscleGroup, item.category);
                      const isCardio = item.category === 'cardio' || item.category === 'hiit';
                      return (
                        <div
                          key={item.id}
                          className={`p-2 rounded-lg bg-[#09090B] border border-white/10 border-l-4 ${theme.borderLeftClass} flex flex-wrap items-center justify-between gap-2`}
                        >
                          <div className="min-w-0 flex-1">
                            <p className="text-[11px] font-bold text-white truncate">{item.name}</p>
                            <p className="text-[9.5px] text-zinc-400">{theme.shortLabel}</p>
                          </div>
                          <div className="flex items-center gap-1 text-[10px]">
                            {isCardio ? (
                              <input
                                type="number"
                                min="1"
                                aria-label={`${item.name} minutes`}
                                value={item.durationMin ?? 20}
                                onChange={(e) =>
                                  handleUpdateWeeklyExercise(item.id, {
                                    durationMin: Math.max(1, Number(e.target.value) || 1),
                                  })
                                }
                                className="w-12 h-7 px-1.5 bg-[#18181E] text-white font-mono rounded border border-white/10"
                              />
                            ) : (
                              <>
                                <input
                                  type="number"
                                  min="1"
                                  aria-label={`${item.name} sets`}
                                  value={item.sets}
                                  onChange={(e) =>
                                    handleUpdateWeeklyExercise(item.id, {
                                      sets: Math.max(1, Number(e.target.value) || 1),
                                    })
                                  }
                                  className="w-9 h-7 px-1 bg-[#18181E] text-white font-mono text-center rounded border border-white/10"
                                />
                                <span className="text-zinc-500">×</span>
                                <input
                                  type="number"
                                  min="1"
                                  aria-label={`${item.name} reps`}
                                  value={item.reps}
                                  onChange={(e) =>
                                    handleUpdateWeeklyExercise(item.id, {
                                      reps: Math.max(1, Number(e.target.value) || 1),
                                    })
                                  }
                                  className="w-10 h-7 px-1 bg-[#18181E] text-white font-mono text-center rounded border border-white/10"
                                />
                                <input
                                  type="number"
                                  min="0"
                                  step="2.5"
                                  aria-label={`${item.name} weight kg`}
                                  value={item.weightKg}
                                  onChange={(e) =>
                                    handleUpdateWeeklyExercise(item.id, {
                                      weightKg: Math.max(0, Number(e.target.value) || 0),
                                    })
                                  }
                                  className="w-12 h-7 px-1 bg-[#18181E] text-white font-mono text-center rounded border border-white/10"
                                />
                                <span className="text-zinc-500">kg</span>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => handleRemoveWeeklyExercise(item.id)}
                              aria-label={`Remove ${item.name}`}
                              className="p-1 text-zinc-500 hover:text-red-400"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Compact Add Exercise to Fixed Day */}
                <div className="pt-2 border-t border-white/[0.06] space-y-2">
                  <div className="flex flex-wrap gap-1">
                    {MUSCLE_ORDER.map((mKey) => {
                      const theme = MUSCLE_THEMES[mKey];
                      return (
                        <button
                          key={mKey}
                          type="button"
                          onClick={() => setWeeklyPickerMuscle(mKey)}
                          className={`h-6 px-2 text-[10px] font-bold rounded-md border ${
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
                  <div className="grid grid-cols-2 gap-1 max-h-28 overflow-y-auto">
                    {weeklyLibraryForMuscle.map((ex) => (
                      <button
                        key={ex.id}
                        type="button"
                        onClick={() => handleAddExerciseToWeeklyDay(ex)}
                        className="px-2 py-1.5 text-left text-[10.5px] bg-[#09090B] hover:bg-red-600/20 border border-white/10 rounded-lg flex items-center justify-between gap-1"
                      >
                        <span className="truncate text-white">{ex.name}</span>
                        <Plus className="w-3 h-3 text-red-400 shrink-0" />
                      </button>
                    ))}
                  </div>
                  <form onSubmit={handleAddManualToWeeklyDay} className="flex gap-1.5">
                    <label htmlFor="weekly-custom-ex" className="sr-only">
                      Add custom workout
                    </label>
                    <input
                      id="weekly-custom-ex"
                      type="text"
                      placeholder={`Custom ${MUSCLE_THEMES[weeklyPickerMuscle].shortLabel} exercise...`}
                      value={weeklyCustomName}
                      onChange={(e) => setWeeklyCustomName(e.target.value)}
                      className="flex-1 h-8 px-2.5 text-base sm:text-xs bg-[#09090B] text-white border border-white/10 rounded-lg"
                    />
                    <button
                      type="submit"
                      className="h-8 px-2.5 text-[10.5px] font-bold bg-zinc-100 text-zinc-950 rounded-lg shrink-0"
                    >
                      + Add
                    </button>
                  </form>
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* ================================================================= */}
      {/* SINGLE UNIFIED WORKOUT RECORDS VIEWER (COMMON TO BOTH MODES!)      */}
      {/* Supports Day View | Week Chart View | Month Calendar Chart View   */}
      {/* ================================================================= */}
      <section className="bg-[#121216] border border-white/[0.08] rounded-2xl p-3 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/[0.06]">
          <div>
            <h3 className="text-xs sm:text-sm font-bold text-white">Workout Records &amp; Calendar</h3>
            <p className="text-[10px] text-zinc-400">
              All logged workouts across Day &amp; Weekly Splits · {inspectedRecordDate}
            </p>
          </div>

          <div
            className="flex items-center gap-1 p-0.5 bg-[#18181E] border border-white/10 rounded-xl"
            role="tablist"
            aria-label="Records period view"
          >
            {[
              { id: 'day' as const, label: 'Day Log' },
              { id: 'week' as const, label: 'Week Chart' },
              { id: 'month' as const, label: 'Month Calendar' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={recordsTab === t.id}
                onClick={() => setRecordsTab(t.id)}
                className={`h-7 px-2.5 text-[10.5px] font-bold rounded-lg transition-colors whitespace-nowrap ${
                  recordsTab === t.id ? 'bg-red-600 text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* ---- VIEW A: DAY-WISE RECORDS FOR inspectedRecordDate ---- */}
        {recordsTab === 'day' && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-[11px] bg-[#18181E] px-2 py-1.5 rounded-xl border border-white/[0.06]">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  aria-label="Previous day record"
                  onClick={() => {
                    const [y, m, d] = inspectedRecordDate.split('-').map(Number);
                    const dt = new Date(y || 2026, (m || 1) - 1, d || 1);
                    dt.setDate(dt.getDate() - 1);
                    setInspectedRecordDate(formatDateISO(dt));
                  }}
                  className="h-6 w-6 flex items-center justify-center rounded-md bg-[#09090B] text-zinc-300 hover:text-white"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="font-mono font-bold text-white px-1">{inspectedRecordDate}</span>
                <button
                  type="button"
                  aria-label="Next day record"
                  onClick={() => {
                    const [y, m, d] = inspectedRecordDate.split('-').map(Number);
                    const dt = new Date(y || 2026, (m || 1) - 1, d || 1);
                    dt.setDate(dt.getDate() + 1);
                    setInspectedRecordDate(formatDateISO(dt));
                  }}
                  className="h-6 w-6 flex items-center justify-center rounded-md bg-[#09090B] text-zinc-300 hover:text-white"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
              <span className="font-mono text-zinc-300 truncate">
                {inspectedTotals.completedSets}s · {inspectedTotals.totalReps}r ·{' '}
                {inspectedTotals.totalVolumeKg.toLocaleString()}kg ·{' '}
                <strong className="text-red-400">{inspectedTotals.caloriesBurned}k</strong>
              </span>
            </div>

            {inspectedWorkout.exercises.length === 0 ? (
              <div className="p-5 rounded-xl bg-[#18181E]/60 border border-dashed border-white/10 text-center text-[11px] text-zinc-400">
                No workouts logged for {inspectedRecordDate}. Add from above or inspect past dates in Week Chart / Month Calendar.
              </div>
            ) : (
              <div className="space-y-2">
                {inspectedWorkout.exercises.map((ex) => {
                  const exStats = calculateExerciseCalories(ex, profile.currentWeightKg);
                  const isCardio = ex.category === 'cardio' || ex.category === 'hiit';
                  const theme = getMuscleTheme(ex.muscleGroup, ex.category);

                  return (
                    <article
                      key={ex.id}
                      className={`bg-[#18181E] border border-white/[0.08] border-l-4 ${theme.borderLeftClass} rounded-2xl p-3 space-y-2`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <img
                            src={ex.imageUrl || getExerciseImageUrl(ex)}
                            alt={ex.name}
                            className="w-11 h-9 rounded-lg object-cover border border-white/10 shrink-0 bg-[#09090B]"
                          />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1">
                              <h4 className="text-xs font-bold text-white truncate">{ex.name}</h4>
                              <span className={`px-1.5 py-0.5 rounded text-[9.5px] font-semibold border ${theme.pillClass}`}>
                                {theme.shortLabel}
                              </span>
                            </div>
                            <p className="text-[10.5px] font-mono text-zinc-400">
                              {exStats.completedSets}/{ex.sets.length}s · {exStats.totalReps}r ·{' '}
                              {isCardio ? `${exStats.estimatedMinutes}m` : `${exStats.volumeKg.toLocaleString()}kg`} ·{' '}
                              <strong className={ex.aiBurnStatus === 'analyzed' ? 'text-emerald-300' : 'text-amber-300'}>
                                {ex.aiBurnStatus === 'pending' ? 'Analyzing...' : `${exStats.caloriesBurned} kcal`}
                              </strong>
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              openExerciseHistory({
                                name: ex.name,
                                muscleGroup: ex.muscleGroup,
                                category: ex.category,
                                exerciseId: ex.exerciseId,
                              })
                            }
                            aria-label={`Previous records for ${ex.name}`}
                            title="Previous records"
                            className="h-7 px-2 text-[10px] font-bold bg-[#09090B] border border-white/10 text-zinc-200 hover:border-red-500/40 rounded-lg flex items-center gap-1"
                          >
                            <History className="w-3 h-3 text-red-400" />
                            Prev
                          </button>
                          <button
                            type="button"
                            onClick={() => handleAddSetForDate(inspectedRecordDate, ex.id)}
                            className="h-7 px-2 text-[10px] font-bold bg-[#09090B] border border-white/10 text-zinc-200 rounded-lg"
                          >
                            +Set
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveExerciseForDate(inspectedRecordDate, ex.id)}
                            aria-label={`Remove ${ex.name}`}
                            className="h-7 w-7 flex items-center justify-center text-zinc-500 hover:text-red-400 rounded-lg"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {ex.aiBurnStatus === 'analyzed' && ex.aiAnalysisNote && (
                        <p className="text-[10px] text-emerald-300/85">AI: {ex.aiAnalysisNote}</p>
                      )}

                      <div className="space-y-1">
                        {ex.sets.map((set, idx) => (
                          <div
                            key={set.id}
                            className={`grid grid-cols-12 gap-1.5 items-center px-2 py-1.5 rounded-xl border ${
                              set.completed ? theme.cardBgClass : 'bg-[#09090B] border-white/[0.06]'
                            }`}
                          >
                            <div className="col-span-2 flex items-center gap-0.5">
                              <span className="font-mono text-[10.5px] text-zinc-300">#{idx + 1}</span>
                              {ex.sets.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteSetForDate(inspectedRecordDate, ex.id, set.id)}
                                  aria-label={`Delete ${ex.name} set ${idx + 1}`}
                                  className="p-0.5 text-zinc-600 hover:text-red-400"
                                >
                                  <Trash2 className="w-2.5 h-2.5" />
                                </button>
                              )}
                            </div>

                            {isCardio ? (
                              <div className="col-span-7">
                                <input
                                  type="number"
                                  min="1"
                                  aria-label={`${ex.name} set ${idx + 1} minutes`}
                                  value={set.durationMin ?? 20}
                                  onChange={(e) =>
                                    handleSetChangeForDate(inspectedRecordDate, ex.id, set.id, {
                                      durationMin: Math.max(0, Number(e.target.value) || 0),
                                    })
                                  }
                                  className="w-full h-8 px-2 text-base sm:text-xs font-mono bg-[#09090B] text-white border border-white/10 rounded-lg"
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
                                      handleSetChangeForDate(inspectedRecordDate, ex.id, set.id, {
                                        weightKg: Math.max(0, Number(e.target.value) || 0),
                                      })
                                    }
                                    className="w-full h-8 px-1.5 text-base sm:text-xs font-mono bg-[#09090B] text-white border border-white/10 rounded-lg text-center"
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
                                      handleSetChangeForDate(inspectedRecordDate, ex.id, set.id, {
                                        reps: Math.max(0, Number(e.target.value) || 0),
                                      })
                                    }
                                    className="w-full h-8 px-1.5 text-base sm:text-xs font-mono bg-[#09090B] text-white border border-white/10 rounded-lg text-center"
                                  />
                                </div>
                              </>
                            )}

                            <div className="col-span-3 flex justify-end">
                              <button
                                type="button"
                                onClick={() =>
                                  handleSetChangeForDate(inspectedRecordDate, ex.id, set.id, {
                                    completed: !set.completed,
                                  })
                                }
                                className={`h-8 w-full px-1.5 text-[10.5px] font-bold rounded-lg border ${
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
                })}
              </div>
            )}
          </div>
        )}

        {/* ---- VIEW B: WEEK CHART + 7-DAY SUMMARY ROWS ---- */}
        {recordsTab === 'week' && (
          <div className="space-y-3">
            <div className="grid grid-cols-4 gap-1.5 text-center bg-[#18181E] border border-white/[0.06] rounded-xl p-2 text-[10.5px] font-mono">
              <div>
                <p className="text-[9.5px] text-zinc-400">Sets</p>
                <p className="font-bold text-white">{weeklyChartAndRows.weekSets}</p>
              </div>
              <div>
                <p className="text-[9.5px] text-zinc-400">Reps</p>
                <p className="font-bold text-white">{weeklyChartAndRows.weekReps}</p>
              </div>
              <div>
                <p className="text-[9.5px] text-zinc-400">Volume</p>
                <p className="font-bold text-white">{weeklyChartAndRows.weekVolumeKg.toLocaleString()}kg</p>
              </div>
              <div>
                <p className="text-[9.5px] text-zinc-400">Burn</p>
                <p className="font-bold text-red-400">{weeklyChartAndRows.weekCalories}kcal</p>
              </div>
            </div>

            <div className="h-44 w-full bg-[#18181E] border border-white/[0.06] rounded-xl p-2">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={weeklyChartAndRows.rows} margin={{ top: 6, right: 6, left: -24, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#27272A" vertical={false} />
                  <XAxis dataKey="short" tick={{ fontSize: 10, fill: '#A1A1AA' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 10, fill: '#A1A1AA' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#09090B',
                      borderRadius: 10,
                      border: '1px solid rgba(255,255,255,0.1)',
                      color: '#F4F4F5',
                      fontSize: 11,
                    }}
                  />
                  <Bar dataKey="caloriesBurned" name="Burn (kcal)" fill="#EF4444" radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={false} />
                  <Bar dataKey="totalReps" name="Reps" fill="#E4E4E7" radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="divide-y divide-white/[0.06] border border-white/[0.06] rounded-xl bg-[#18181E] overflow-hidden">
              {weeklyChartAndRows.rows.map((r) => (
                <button
                  key={r.iso}
                  type="button"
                  onClick={() => {
                    setInspectedRecordDate(r.iso);
                    setRecordsTab('day');
                  }}
                  className="w-full px-2.5 py-2 text-left flex items-center justify-between gap-2 hover:bg-white/[0.03] text-[10.5px]"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono font-bold text-white w-14 shrink-0">
                      {r.short} {r.dayNum}
                    </span>
                    <div className="flex items-center gap-1">
                      {r.muscles.length === 0 ? (
                        <span className="text-zinc-500">Rest</span>
                      ) : (
                        r.muscles.map((mk) => (
                          <span
                            key={mk}
                            className={`px-1.5 py-0.5 rounded text-[9px] font-bold border ${MUSCLE_THEMES[mk].pillClass}`}
                          >
                            {MUSCLE_THEMES[mk].shortLabel}
                          </span>
                        ))
                      )}
                    </div>
                  </div>
                  <span className="font-mono text-zinc-300 shrink-0">
                    {r.completedSets}s · {r.totalReps}r ·{' '}
                    <strong className="text-red-400">{r.caloriesBurned}k</strong>
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* ---- VIEW C: MONTHLY CALENDAR CHART UI ---- */}
        {recordsTab === 'month' && (
          <div className="space-y-3">
            {/* Month Navigator + Monthly Totals */}
            <div className="flex items-center justify-between gap-2 bg-[#18181E] border border-white/[0.06] rounded-xl px-2.5 py-2">
              <button
                type="button"
                aria-label="Previous month"
                onClick={() =>
                  setCalendarCursor((prev) =>
                    prev.month === 0
                      ? { year: prev.year - 1, month: 11 }
                      : { year: prev.year, month: prev.month - 1 }
                  )
                }
                className="h-7 w-7 flex items-center justify-center rounded-lg bg-[#09090B] text-zinc-300 hover:text-white"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="text-center">
                <p className="text-xs font-bold text-white">{monthData.monthLabel}</p>
                <p className="text-[10px] font-mono text-zinc-400">
                  {monthData.totalSessions} workouts · {monthData.totalSets}s · {monthData.totalReps}r ·{' '}
                  {monthData.totalVolumeKg.toLocaleString()}kg ·{' '}
                  <strong className="text-red-400">{monthData.totalCalories} kcal</strong>
                </p>
              </div>
              <button
                type="button"
                aria-label="Next month"
                onClick={() =>
                  setCalendarCursor((prev) =>
                    prev.month === 11
                      ? { year: prev.year + 1, month: 0 }
                      : { year: prev.year, month: prev.month + 1 }
                  )
                }
                className="h-7 w-7 flex items-center justify-center rounded-lg bg-[#09090B] text-zinc-300 hover:text-white"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {/* 7-Column Mobile Calendar Chart Grid */}
            <div className="bg-[#18181E] border border-white/[0.06] rounded-xl p-2 space-y-1.5">
              <div className="grid grid-cols-7 gap-1 text-center text-[9.5px] font-bold text-zinc-500">
                {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, idx) => (
                  <span key={idx}>{d}</span>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1">
                {monthData.cells.map((cell, idx) => {
                  if (!cell) {
                    return <div key={`empty-${idx}`} className="h-11 rounded-lg bg-transparent" />;
                  }
                  const st = monthData.byDateStats.get(cell.iso);
                  const isInspected = cell.iso === inspectedRecordDate;
                  return (
                    <button
                      key={cell.iso}
                      type="button"
                      onClick={() => setInspectedRecordDate(cell.iso)}
                      className={`h-11 p-1 rounded-lg border flex flex-col items-center justify-between transition-colors ${
                        isInspected
                          ? 'border-red-500 bg-red-600/20'
                          : st
                          ? 'border-white/15 bg-[#09090B] hover:border-red-500/50'
                          : 'border-white/[0.04] bg-[#09090B]/40 text-zinc-500'
                      }`}
                    >
                      <span className="text-[10px] font-mono font-bold text-zinc-200 leading-none">
                        {cell.day}
                      </span>
                      {st ? (
                        <div className="flex flex-col items-center gap-0.5 w-full">
                          <div className="flex items-center justify-center gap-0.5">
                            {st.muscles.slice(0, 3).map((mk) => (
                              <span
                                key={mk}
                                className={`w-1.5 h-1.5 rounded-full ${MUSCLE_THEMES[mk].dotClass}`}
                              />
                            ))}
                          </div>
                          <span className="text-[8.5px] font-mono text-red-400 leading-none truncate max-w-full">
                            {st.reps}r
                          </span>
                        </div>
                      ) : (
                        <span className="text-[8px] text-zinc-700 leading-none">·</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Selected Calendar Date Drilldown Card */}
            <div className="p-2.5 rounded-xl bg-[#18181E] border border-white/10 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-mono font-bold text-white">
                  {inspectedRecordDate} ({inspectedWorkout.exercises.length} workouts)
                </span>
                {inspectedWorkout.exercises.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setRecordsTab('day')}
                    className="h-6 px-2 text-[10px] font-bold bg-red-600 text-white rounded-md"
                  >
                    Open Full Day
                  </button>
                )}
              </div>

              {inspectedWorkout.exercises.length === 0 ? (
                <p className="text-[10.5px] text-zinc-400">No workout logged on {inspectedRecordDate}.</p>
              ) : (
                <div className="space-y-1">
                  {inspectedWorkout.exercises.map((ex) => {
                    const stats = calculateExerciseCalories(ex, profile.currentWeightKg);
                    const theme = getMuscleTheme(ex.muscleGroup, ex.category);
                    return (
                      <div
                        key={ex.id}
                        className="px-2 py-1.5 rounded-lg bg-[#09090B] border border-white/[0.06] flex items-center justify-between gap-2 text-[10.5px]"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className={`w-2 h-2 rounded-full ${theme.dotClass} shrink-0`} />
                          <span className="font-semibold text-white truncate">{ex.name}</span>
                        </div>
                        <span className="font-mono text-zinc-300 shrink-0">
                          {stats.completedSets}s·{stats.totalReps}r·{stats.volumeKg}kg·
                          <strong className="text-red-400">{stats.caloriesBurned}k</strong>
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Monthly Chart */}
            {monthData.chartData.length > 0 && (
              <div className="h-36 w-full bg-[#18181E] border border-white/[0.06] rounded-xl p-2">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={monthData.chartData} margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#27272A" vertical={false} />
                    <XAxis dataKey="day" tick={{ fontSize: 9.5, fill: '#A1A1AA' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 9.5, fill: '#A1A1AA' }} axisLine={false} tickLine={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#09090B',
                        borderRadius: 10,
                        border: '1px solid rgba(255,255,255,0.1)',
                        color: '#F4F4F5',
                        fontSize: 10.5,
                      }}
                    />
                    <Bar dataKey="reps" name="Reps" fill="#E4E4E7" radius={[3, 3, 0, 0]} maxBarSize={14} isAnimationActive={false} />
                    <Bar dataKey="kcal" name="Burn (kcal)" fill="#EF4444" radius={[3, 3, 0, 0]} maxBarSize={14} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        )}
      </section>

      {/* ================================================================= */}
      {/* PREVIOUS RECORDS DIALOG (Check history while entering OR viewing) */}
      {/* ================================================================= */}
      <dialog
        ref={historyDialogRef}
        {...({ closedby: 'any' } as Record<string, string>)}
        aria-labelledby="prev-records-title"
        className="m-auto w-full max-w-md bg-[#121216] text-zinc-100 border border-white/10 rounded-2xl p-4 space-y-3 shadow-2xl"
      >
        {historyTarget && (
          <>
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/[0.08]">
              <div className="flex items-center gap-2 min-w-0">
                <History className="w-4 h-4 text-red-400 shrink-0" />
                <div className="min-w-0">
                  <h1 id="prev-records-title" className="text-xs sm:text-sm font-bold text-white truncate">
                    {historyTarget.name}
                  </h1>
                  <p className="text-[10px] text-zinc-400">
                    Previous Records ({modalHistoryRecords.length} sessions)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeExerciseHistory}
                aria-label="Close previous records"
                className="h-7 w-7 rounded-lg bg-[#18181E] border border-white/10 text-zinc-400 hover:text-white flex items-center justify-center shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {modalHistoryRecords.length === 0 ? (
              <p className="text-xs text-zinc-400 py-4 text-center">
                No previous logs found for {historyTarget.name}. Log your first session today!
              </p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-0.5">
                {modalHistoryRecords.map((rec, idx) => (
                  <div
                    key={`${rec.date}-${idx}`}
                    className="p-2.5 rounded-xl bg-[#18181E] border border-white/[0.08] space-y-1.5 text-[11px]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-white">{rec.date}</span>
                      <span className="font-mono text-zinc-300">
                        Max {rec.maxWeightKg}kg · {rec.totalReps}r ·{' '}
                        <strong className="text-red-400">{rec.caloriesBurned} kcal</strong>
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {rec.sets.map((s, sIdx) => (
                        <span
                          key={sIdx}
                          className="px-1.5 py-0.5 rounded bg-[#09090B] border border-white/10 text-[10px] font-mono text-zinc-200"
                        >
                          #{sIdx + 1}:{' '}
                          {rec.category === 'cardio' || rec.category === 'hiit'
                            ? `${s.durationMin ?? 20}m`
                            : `${s.weightKg}kg×${s.reps}`}
                        </span>
                      ))}
                    </div>
                    {historyTarget.allowCopyToDraft && (
                      <button
                        type="button"
                        onClick={() => {
                          setDraftSetsStr(String(Math.max(1, rec.sets.length)));
                          setDraftRepsStr(String(rec.sets[0]?.reps || 10));
                          setDraftWeightStr(String(rec.maxWeightKg));
                          setDraftDurationStr(String(rec.sets[0]?.durationMin || 20));
                          closeExerciseHistory();
                        }}
                        className="h-7 px-2.5 text-[10.5px] font-bold bg-red-600 hover:bg-red-500 text-white rounded-lg"
                      >
                        Use {rec.sets.length}s × {rec.sets[0]?.reps || 10}r @ {rec.maxWeightKg}kg
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </dialog>
    </div>
  );
};
