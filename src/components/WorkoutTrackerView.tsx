import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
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
  onSaveWorkout: (date: string, workout: DailyWorkoutLog) => Promise<void> | void;
  onSaveRoutine: (routine: WorkoutRoutine) => void;
  onDeleteRoutine: (routineId: string) => void;
  onAddCustomExercise: (exercise: ExerciseTemplate) => Promise<void> | void;
}

interface DraftSetRow {
  reps: string;
  weightKg: string;
  durationMin: string;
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

interface FlatWorkoutRecord {
  id: string;
  date: string;
  dayShort: string;
  exerciseId: string;
  name: string;
  muscleGroup: string;
  category: ExerciseCategory;
  sets: Array<{ reps: number; weightKg: number; durationMin?: number; completed: boolean }>;
  totalReps: number;
  maxWeightKg: number;
  volumeKg: number;
  caloriesBurned: number;
  aiBurnStatus?: 'pending' | 'analyzed';
}

const WEEKLY_PLAN_STORAGE_KEY = 'afzyfit_fixed_weekly_plan_v2';
const ACTIVE_MODE_STORAGE_KEY = 'afzyfit_workout_mode_v1';
const DAY_MUSCLES_STORAGE_KEY = 'afzyfit_day_muscles_v1';
const EMPTY_DRAFT_SETS: DraftSetRow[] = [
  { reps: '', weightKg: '', durationMin: '' },
  { reps: '', weightKg: '', durationMin: '' },
  { reps: '', weightKg: '', durationMin: '' },
];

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

function getDayShortName(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y || 2026, (m || 1) - 1, d || 1);
  return dt.toLocaleDateString('en-US', { weekday: 'short' });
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
  const mondayStartOffset = (firstDay.getDay() + 6) % 7;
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

const CALENDAR_MUSCLE_CODE: Record<CanonicalMuscleKey, string> = {
  chest: 'Ch',
  back: 'Bk',
  shoulders: 'Sh',
  arms: 'Ar',
  legs: 'Lg',
  core: 'Cr',
  cardio: 'Cd',
};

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
  const workoutsByDateRef = useRef(workoutsByDate);
  workoutsByDateRef.current = workoutsByDate;

  // Top Switch: Day Split OR Weekly Split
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

  // --- DAY SPLIT STICKY MULTI-MUSCLE SELECTION ---
  const [dayMusclesByDate, setDayMusclesByDate] = useState<Record<string, CanonicalMuscleKey[]>>(() => {
    try {
      const saved = localStorage.getItem(DAY_MUSCLES_STORAGE_KEY);
      if (saved) return JSON.parse(saved) as Record<string, CanonicalMuscleKey[]>;
    } catch {
      // Ignore storage errors
    }
    return {};
  });

  useEffect(() => {
    try {
      localStorage.setItem(DAY_MUSCLES_STORAGE_KEY, JSON.stringify(dayMusclesByDate));
    } catch {
      // Ignore storage errors
    }
  }, [dayMusclesByDate]);

  const selectedDayMuscles = useMemo<CanonicalMuscleKey[]>(() => {
    const saved = dayMusclesByDate[selectedDate];
    if (saved) return saved;
    if (activeWorkout.exercises.length > 0) {
      return Array.from(
        new Set(activeWorkout.exercises.map((ex) => resolveMuscleKey(ex.muscleGroup, ex.category)))
      );
    }
    return [];
  }, [dayMusclesByDate, selectedDate, activeWorkout.exercises]);

  const toggleDayMuscle = (mKey: CanonicalMuscleKey) => {
    setDayMusclesByDate((prev) => {
      const current = prev[selectedDate] ?? selectedDayMuscles;
      const exists = current.includes(mKey);
      const next = exists ? current.filter((m) => m !== mKey) : [...current, mKey];
      return { ...prev, [selectedDate]: next };
    });
  };

  // --- PER-SET INLINE ENTRY BUILDER ---
  const [workoutSourceTab, setWorkoutSourceTab] = useState<'pick' | 'manual' | 'ai'>('pick');
  const [pickerSearch, setPickerSearch] = useState('');
  const [inlineDraftId, setInlineDraftId] = useState<string | null>(null);
  const [draftSets, setDraftSets] = useState<DraftSetRow[]>([
    { reps: '10', weightKg: '25', durationMin: '20' },
    { reps: '10', weightKg: '25', durationMin: '20' },
    { reps: '10', weightKg: '25', durationMin: '20' },
  ]);

  // Manual entry inside Day Split (with per-set inputs too!)
  const [manualExName, setManualExName] = useState('');
  const [manualMuscleKey, setManualMuscleKey] = useState<CanonicalMuscleKey>('chest');
  const [manualCategory, setManualCategory] = useState<ExerciseCategory>('strength');

  useEffect(() => {
    if (selectedDayMuscles.length > 0 && !selectedDayMuscles.includes(manualMuscleKey)) {
      const first = selectedDayMuscles[0];
      setManualMuscleKey(first);
      setManualCategory(first === 'core' ? 'core' : first === 'cardio' ? 'cardio' : 'strength');
    }
  }, [selectedDayMuscles, manualMuscleKey]);

  // AI Find inside Day Split
  const [aiQuery, setAiQuery] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiResults, setAiResults] = useState<ExerciseTemplate[]>([]);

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

  // --- UNIFIED RECORDS VIEWER (Table | Day Cards | Week Chart | Month Calendar) ---
  const [recordsTab, setRecordsTab] = useState<'table' | 'day' | 'week' | 'month'>('day');
  const [tableDateFilter, setTableDateFilter] = useState<'all' | 'selected'>('all');
  const [recordsMuscleFilter, setRecordsMuscleFilter] = useState<CanonicalMuscleKey | 'all'>('all');
  const [weekSelectedDayISO, setWeekSelectedDayISO] = useState<string | null>(null);
  const [inspectedRecordDate, setInspectedRecordDate] = useState<string>(selectedDate);
  const [expandedExerciseIds, setExpandedExerciseIds] = useState<Record<string, boolean>>({});
  const [showTopDayWorkouts, setShowTopDayWorkouts] = useState<boolean>(true);
  const [confirmClearDay, setConfirmClearDay] = useState(false);
  const [calendarCursor, setCalendarCursor] = useState<{ year: number; month: number }>(() => {
    const [y, m] = selectedDate.split('-').map(Number);
    return { year: y || 2026, month: (m || 1) - 1 };
  });

  useEffect(() => {
    setInspectedRecordDate(selectedDate);
    setRecordsTab('day');
    setRecordsMuscleFilter('all');
    setWeekSelectedDayISO(null);
    setConfirmClearDay(false);
    setInlineDraftId(null);
    setStatusNotice(null);
    setSuccessToast(null);
    const [y, m] = selectedDate.split('-').map(Number);
    if (y && m) {
      setCalendarCursor({ year: y, month: m - 1 });
    }
  }, [selectedDate]);

  const toggleExpandExercise = (exId: string) => {
    setExpandedExerciseIds((prev) => ({ ...prev, [exId]: !prev[exId] }));
  };

  // --- PREVIOUS RECORDS DIALOG ---
  const historyDialogRef = useRef<HTMLDialogElement | null>(null);
  const [historyScope, setHistoryScope] = useState<'exercise' | 'muscle'>('exercise');
  const [historyMuscleFilter, setHistoryMuscleFilter] = useState<CanonicalMuscleKey>('chest');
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
  const [successToast, setSuccessToast] = useState<string | null>(null);
  const successToastTimerRef = useRef<number | null>(null);
  const [restSecondsLeft, setRestSecondsLeft] = useState(0);

  const showSuccessToast = (message: string) => {
    setSuccessToast(message);
    if (successToastTimerRef.current !== null) {
      window.clearTimeout(successToastTimerRef.current);
    }
    successToastTimerRef.current = window.setTimeout(() => {
      setSuccessToast(null);
      successToastTimerRef.current = null;
    }, 3500);
  };

  useEffect(
    () => () => {
      if (successToastTimerRef.current !== null) {
        window.clearTimeout(successToastTimerRef.current);
      }
    },
    []
  );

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

  // Build flattened records sorted newest date first across ALL dates
  const allFlatRecords = useMemo<FlatWorkoutRecord[]>(() => {
    const out: FlatWorkoutRecord[] = [];
    const sortedDates = Object.keys(workoutsByDate).sort((a, b) => b.localeCompare(a));
    for (const date of sortedDates) {
      const log = workoutsByDate[date];
      if (!log?.exercises?.length) continue;
      const dayShort = getDayShortName(date);
      for (const ex of log.exercises) {
        const stats = calculateExerciseCalories(ex, profile.currentWeightKg);
        const maxWeightKg = ex.sets.reduce((mx, s) => Math.max(mx, Number(s.weightKg) || 0), 0);
        out.push({
          id: ex.id,
          date,
          dayShort,
          exerciseId: ex.exerciseId,
          name: ex.name,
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
          aiBurnStatus: ex.aiBurnStatus,
        });
      }
    }
    return out;
  }, [workoutsByDate, profile.currentWeightKg]);

  const muscleCountsAll = useMemo(() => {
    const counts = new Map<CanonicalMuscleKey, number>();
    for (const r of allFlatRecords) {
      const mk = resolveMuscleKey(r.muscleGroup, r.category);
      counts.set(mk, (counts.get(mk) ?? 0) + 1);
    }
    return counts;
  }, [allFlatRecords]);

  const displayedTableRecords = useMemo(() => {
    return allFlatRecords.filter((r) => {
      if (tableDateFilter === 'selected' && r.date !== inspectedRecordDate) return false;
      if (recordsMuscleFilter !== 'all' && resolveMuscleKey(r.muscleGroup, r.category) !== recordsMuscleFilter) {
        return false;
      }
      return true;
    });
  }, [allFlatRecords, tableDateFilter, inspectedRecordDate, recordsMuscleFilter]);

  const tableChartData = useMemo(() => {
    const byDate = new Map<string, { label: string; reps: number; kcal: number }>();
    for (const r of displayedTableRecords) {
      const existing = byDate.get(r.date) ?? { label: r.date.slice(5), reps: 0, kcal: 0 };
      existing.reps += r.totalReps;
      existing.kcal += r.caloriesBurned;
      byDate.set(r.date, existing);
    }
    return Array.from(byDate.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-10)
      .map(([, v]) => v);
  }, [displayedTableRecords]);

  // Previous records for a specific workout
  const getPreviousRecordsForExercise = useCallback(
    (name: string, exerciseId?: string): FlatWorkoutRecord[] => {
      const targetKey = normalizeExerciseKey(name);
      return allFlatRecords.filter(
        (r) =>
          (exerciseId && r.exerciseId === exerciseId) ||
          (targetKey.length > 0 && normalizeExerciseKey(r.name) === targetKey)
      );
    },
    [allFlatRecords]
  );

  const openExerciseHistory = (params: {
    name: string;
    muscleGroup: string;
    category: ExerciseCategory;
    exerciseId?: string;
    allowCopyToDraft?: boolean;
  }) => {
    setHistoryTarget(params);
    setHistoryScope('exercise');
    setHistoryMuscleFilter(resolveMuscleKey(params.muscleGroup, params.category));
    historyDialogRef.current?.showModal();
  };

  const closeExerciseHistory = () => {
    historyDialogRef.current?.close();
  };

  const modalHistoryRecords = useMemo(() => {
    if (!historyTarget) return [];
    if (historyScope === 'muscle') {
      return allFlatRecords.filter(
        (r) => resolveMuscleKey(r.muscleGroup, r.category) === historyMuscleFilter
      );
    }
    return getPreviousRecordsForExercise(historyTarget.name, historyTarget.exerciseId);
  }, [historyTarget, historyScope, historyMuscleFilter, allFlatRecords, getPreviousRecordsForExercise]);

  const modalHistoryChartData = useMemo(() => {
    const byDate = new Map<string, { date: string; maxWeightKg: number; reps: number; kcal: number }>();
    for (const r of modalHistoryRecords) {
      const cur = byDate.get(r.date) ?? {
        date: r.date.slice(5),
        maxWeightKg: 0,
        reps: 0,
        kcal: 0,
      };
      cur.maxWeightKg = Math.max(cur.maxWeightKg, r.maxWeightKg);
      cur.reps += r.totalReps;
      cur.kcal += r.caloriesBurned;
      byDate.set(r.date, cur);
    }
    return Array.from(byDate.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, v]) => v);
  }, [modalHistoryRecords]);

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

  // Automatic AI Burn Verification Pipeline (runs strictly before Dashboard Burned Calories updates)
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

  const exercisesForSelectedMuscles = useMemo(() => {
    if (selectedDayMuscles.length === 0) return [];
    const q = pickerSearch.trim().toLowerCase();
    return allExercises.filter((ex) => {
      const mKey = resolveMuscleKey(ex.muscleGroup, ex.category);
      if (!selectedDayMuscles.includes(mKey)) return false;
      if (!q) return true;
      return ex.name.toLowerCase().includes(q) || ex.muscleGroup.toLowerCase().includes(q);
    });
  }, [allExercises, selectedDayMuscles, pickerSearch]);

  const loggedKeysToday = useMemo(() => {
    const set = new Set<string>();
    for (const ex of activeWorkout.exercises) {
      set.add(normalizeExerciseKey(ex.name));
      if (ex.exerciseId) set.add(ex.exerciseId);
    }
    return set;
  }, [activeWorkout.exercises]);

  const openInlineEntry = (tmpl: ExerciseTemplate) => {
    if (inlineDraftId === tmpl.id) {
      setInlineDraftId(null);
      return;
    }
    const prev = getPreviousRecordsForExercise(tmpl.name, tmpl.id)[0];
    setInlineDraftId(tmpl.id);
    if (prev && prev.sets.length > 0) {
      setDraftSets(
        prev.sets.map((s) => ({
          reps: String(s.reps || tmpl.defaultReps || 10),
          weightKg: String(s.weightKg ?? tmpl.defaultWeightKg ?? 0),
          durationMin: String(s.durationMin ?? tmpl.defaultDurationMin ?? 20),
        }))
      );
    } else {
      setDraftSets(
        Array.from({ length: Math.max(1, tmpl.defaultSets) }, () => ({
          reps: String(tmpl.defaultReps || 10),
          weightKg: String(tmpl.defaultWeightKg ?? 0),
          durationMin: String(tmpl.defaultDurationMin ?? 20),
        }))
      );
    }
  };

  const handleUpdateDraftSet = (idx: number, patch: Partial<DraftSetRow>) => {
    setDraftSets((prev) => prev.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
  };

  const handleAddDraftSetRow = () => {
    setDraftSets((prev) => {
      const last = prev[prev.length - 1] ?? { reps: '10', weightKg: '25', durationMin: '20' };
      return [...prev.slice(0, 14), { ...last }];
    });
  };

  const handleRemoveDraftSetRow = (idx: number) => {
    setDraftSets((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== idx)));
  };

  const logTemplateWithDraftSets = async (tmpl: ExerciseTemplate): Promise<boolean> => {
    const isCardio = tmpl.category === 'cardio' || tmpl.category === 'hiit';
    const newLog: WorkoutExerciseLog = {
      id: `wk-ex-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      exerciseId: tmpl.id,
      name: tmpl.name,
      muscleGroup: tmpl.muscleGroup,
      category: tmpl.category,
      met: tmpl.met,
      imageUrl: getExerciseImageUrl(tmpl),
      sets: draftSets.map((ds, idx) => ({
        id: `set-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 4)}`,
        reps: isCardio ? 1 : Math.max(1, Math.min(500, Math.round(Number(ds.reps) || 10))),
        weightKg: isCardio ? 0 : Math.max(0, Math.min(1000, Number(ds.weightKg) || 0)),
        durationMin: isCardio ? Math.max(1, Math.min(300, Number(ds.durationMin) || 20)) : undefined,
        completed: true,
      })),
      aiBurnStatus: 'pending',
    };

    const nextExercises = [...activeWorkout.exercises, newLog];
    try {
      await onSaveWorkout(selectedDate, {
        date: selectedDate,
        routineName: buildSessionTitle(nextExercises, activeWorkout.routineName),
        exercises: nextExercises,
        notes: activeWorkout.notes,
      });
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : 'Could not save the workout.');
      return false;
    }

    setStatusNotice(null);
    showSuccessToast(`Added ${tmpl.name} to your workout`);
    setInlineDraftId(null);
    setDraftSets(EMPTY_DRAFT_SETS.map((row) => ({ ...row })));
    setPickerSearch('');
    setAiQuery('');
    setAiResults([]);
    setInspectedRecordDate(selectedDate);
    return true;
  };

  const handleManualAddAndLog = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = manualExName.trim();
    if (!trimmed) return;
    const isCardio = manualCategory === 'cardio' || manualCategory === 'hiit';
    const first = draftSets[0] ?? { reps: '10', weightKg: '25', durationMin: '20' };

    const customTmpl: ExerciseTemplate = {
      id: `custom-ex-${Date.now()}`,
      name: trimmed,
      muscleGroup: MUSCLE_THEMES[manualMuscleKey].shortLabel,
      category: manualCategory,
      met: isCardio ? 8.0 : 5.5,
      defaultSets: draftSets.length,
      defaultReps: isCardio ? 1 : Math.max(1, Number(first.reps) || 10),
      defaultWeightKg: isCardio ? 0 : Math.max(0, Number(first.weightKg) || 0),
      defaultDurationMin: isCardio ? Math.max(1, Number(first.durationMin) || 20) : undefined,
    };
    try {
      await onAddCustomExercise(customTmpl);
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : 'Could not save the custom exercise.');
      return;
    }
    if (!selectedDayMuscles.includes(manualMuscleKey)) {
      setDayMusclesByDate((prev) => ({
        ...prev,
        [selectedDate]: [...selectedDayMuscles, manualMuscleKey],
      }));
    }
    const saved = await logTemplateWithDraftSets(customTmpl);
    if (saved) setManualExName('');
  };

  const handleAISearchInDaySplit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = aiQuery.trim();
    if (!q) return;
    setAiLoading(true);
    setAiError(null);
    const muscleContext =
      selectedDayMuscles.length > 0
        ? selectedDayMuscles.map((m) => MUSCLE_THEMES[m].shortLabel).join(', ')
        : 'Gym';
    try {
      const res = await fetch('/api/ai/workout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'find',
          query: `${muscleContext} - ${q}`,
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
            muscleGroup: String(
              item.muscleGroup || MUSCLE_THEMES[selectedDayMuscles[0] ?? 'chest'].shortLabel
            ).slice(0, 60),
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

  // Weekly Split: Log fixed weekday plan into selectedDate
  const handleLoadFixedDayPlan = async (dayKey: WeekdayKey) => {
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
    try {
      await onSaveWorkout(selectedDate, {
        date: selectedDate,
        routineName: buildSessionTitle(nextExercises, `${dayLabel} Split`),
        exercises: nextExercises,
        notes: activeWorkout.notes,
      });
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : 'Could not save the workout.');
      return;
    }
    setInspectedRecordDate(selectedDate);
    setStatusNotice(null);
    showSuccessToast(`Added ${dayLabel} Split to your workout`);
    setDraftSets(EMPTY_DRAFT_SETS.map((row) => ({ ...row })));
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

  // Record mutations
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

  const handleClearDayRecords = (targetDate: string) => {
    const base = workoutsByDate[targetDate];
    if (!base) return;
    updateWorkout(
      {
        date: targetDate,
        routineName: 'Custom Gym Session',
        exercises: [],
        notes: '',
      },
      targetDate
    );
    setConfirmClearDay(false);
    setStatusNotice(`Cleared all workout records for ${targetDate}.`);
  };

  // --- WEEKLY & MONTHLY RECORDS (supports interactive muscle filtering) ---
  const weeklyChartAndRows = useMemo(() => {
    const dates = getMondayWeekDates(inspectedRecordDate);
    const isoSet = new Set(dates.map((d) => d.iso));
    const musclesPresent = new Set<CanonicalMuscleKey>();
    let weekSets = 0;
    let weekReps = 0;
    let weekVolumeKg = 0;
    let weekCalories = 0;

    const rows = dates.map((d) => {
      const log = workoutsByDate[d.iso];
      const allEx = log?.exercises ?? [];
      for (const ex of allEx) {
        musclesPresent.add(resolveMuscleKey(ex.muscleGroup, ex.category));
      }
      const filteredEx =
        recordsMuscleFilter === 'all'
          ? allEx
          : allEx.filter((ex) => resolveMuscleKey(ex.muscleGroup, ex.category) === recordsMuscleFilter);
      const dt =
        filteredEx.length > 0
          ? calculateWorkoutTotals(filteredEx, profile.currentWeightKg)
          : { completedSets: 0, totalSets: 0, totalReps: 0, totalVolumeKg: 0, estimatedMinutes: 0, caloriesBurned: 0 };
      const allDayMuscles = Array.from(
        new Set(allEx.map((ex) => resolveMuscleKey(ex.muscleGroup, ex.category)))
      );
      weekSets += dt.completedSets;
      weekReps += dt.totalReps;
      weekVolumeKg += dt.totalVolumeKg;
      weekCalories += dt.caloriesBurned;
      return {
        ...d,
        exercisesCount: filteredEx.length,
        completedSets: dt.completedSets,
        totalReps: dt.totalReps,
        totalVolumeKg: dt.totalVolumeKg,
        caloriesBurned: dt.caloriesBurned,
        muscles: allDayMuscles,
      };
    });

    const weekTableRecords = allFlatRecords.filter((r) => {
      if (!isoSet.has(r.date)) return false;
      if (weekSelectedDayISO && r.date !== weekSelectedDayISO) return false;
      if (recordsMuscleFilter !== 'all' && resolveMuscleKey(r.muscleGroup, r.category) !== recordsMuscleFilter) {
        return false;
      }
      return true;
    });

    return {
      rows,
      weekSets,
      weekReps,
      weekVolumeKg,
      weekCalories,
      musclesPresent: MUSCLE_ORDER.filter((m) => musclesPresent.has(m)),
      weekTableRecords,
    };
  }, [inspectedRecordDate, workoutsByDate, profile.currentWeightKg, recordsMuscleFilter, allFlatRecords, weekSelectedDayISO]);

  const monthData = useMemo(() => {
    const cells = buildMonthCalendarCells(calendarCursor.year, calendarCursor.month);
    const monthPrefix = `${calendarCursor.year}-${String(calendarCursor.month + 1).padStart(2, '0')}-`;
    const musclesPresent = new Set<CanonicalMuscleKey>();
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
      for (const ex of log.exercises) {
        musclesPresent.add(resolveMuscleKey(ex.muscleGroup, ex.category));
      }
      const filteredEx =
        recordsMuscleFilter === 'all'
          ? log.exercises
          : log.exercises.filter((ex) => resolveMuscleKey(ex.muscleGroup, ex.category) === recordsMuscleFilter);
      if (filteredEx.length === 0) continue;

      const dt = calculateWorkoutTotals(filteredEx, profile.currentWeightKg);
      const muscles = Array.from(
        new Set(filteredEx.map((ex) => resolveMuscleKey(ex.muscleGroup, ex.category)))
      );
      byDateStats.set(iso, {
        exercises: filteredEx.length,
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

    const selectedDateRecords = allFlatRecords.filter((r) => {
      if (r.date !== inspectedRecordDate) return false;
      if (recordsMuscleFilter !== 'all' && resolveMuscleKey(r.muscleGroup, r.category) !== recordsMuscleFilter) {
        return false;
      }
      return true;
    });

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
      musclesPresent: MUSCLE_ORDER.filter((m) => musclesPresent.has(m)),
      selectedDateRecords,
    };
  }, [calendarCursor, workoutsByDate, profile.currentWeightKg, recordsMuscleFilter, allFlatRecords, inspectedRecordDate]);

  const completedExercisesCount = activeWorkout.exercises.filter((ex) =>
    ex.sets.some((s) => s.completed)
  ).length;
  const weeklyLibraryForMuscle = useMemo(
    () => allExercises.filter((ex) => resolveMuscleKey(ex.muscleGroup, ex.category) === weeklyPickerMuscle),
    [allExercises, weeklyPickerMuscle]
  );
  const inspectedTotals = useMemo(
    () => calculateWorkoutTotals(inspectedWorkout.exercises, profile.currentWeightKg),
    [inspectedWorkout.exercises, profile.currentWeightKg]
  );

  const dayMusclesPresent = useMemo(
    () =>
      MUSCLE_ORDER.filter((mk) =>
        inspectedWorkout.exercises.some((ex) => resolveMuscleKey(ex.muscleGroup, ex.category) === mk)
      ),
    [inspectedWorkout.exercises]
  );

  const dayFilteredExercises = useMemo(() => {
    if (recordsMuscleFilter === 'all') return inspectedWorkout.exercises;
    return inspectedWorkout.exercises.filter(
      (ex) => resolveMuscleKey(ex.muscleGroup, ex.category) === recordsMuscleFilter
    );
  }, [inspectedWorkout.exercises, recordsMuscleFilter]);

  const dayFilteredRecords = useMemo(() => {
    return allFlatRecords.filter((r) => {
      if (r.date !== inspectedRecordDate) return false;
      if (recordsMuscleFilter !== 'all' && resolveMuscleKey(r.muscleGroup, r.category) !== recordsMuscleFilter) {
        return false;
      }
      return true;
    });
  }, [allFlatRecords, inspectedRecordDate, recordsMuscleFilter]);

  const dayChartData = useMemo(() => {
    return dayFilteredExercises.map((ex) => {
      const stats = calculateExerciseCalories(ex, profile.currentWeightKg);
      return {
        label: ex.name.length > 11 ? `${ex.name.slice(0, 10)}…` : ex.name,
        reps: stats.totalReps,
        kcal: stats.caloriesBurned,
      };
    });
  }, [dayFilteredExercises, profile.currentWeightKg]);

  const renderRecordsMuscleFilterBar = (
    musclesList: CanonicalMuscleKey[],
    activeFilter: CanonicalMuscleKey | 'all',
    onSelect: (next: CanonicalMuscleKey | 'all') => void,
    counts?: Map<CanonicalMuscleKey, number>
  ) => (
    <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
      <button
        type="button"
        onClick={() => onSelect('all')}
        className={`h-6 px-2 text-[9.5px] font-bold rounded-full border shrink-0 transition-colors ${
          activeFilter === 'all'
            ? 'bg-red-600 text-white border-red-500'
            : 'bg-[#18181E] text-zinc-400 border-white/10 hover:text-white'
        }`}
      >
        All Muscles
      </button>
      {musclesList.map((mk) => {
        const theme = MUSCLE_THEMES[mk];
        const isActive = activeFilter === mk;
        const cnt = counts?.get(mk);
        return (
          <button
            key={mk}
            type="button"
            onClick={() => onSelect(isActive ? 'all' : mk)}
            className={`h-6 px-2 text-[9.5px] font-bold rounded-full border shrink-0 flex items-center gap-1 transition-colors ${
              isActive
                ? `${theme.pillClass} ring-1 ring-white/40`
                : 'bg-[#18181E] text-zinc-300 border-white/10 hover:text-white'
            }`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${theme.dotClass}`} />
            <span>{theme.shortLabel}</span>
            {cnt !== undefined && cnt > 0 && <span className="opacity-70">({cnt})</span>}
          </button>
        );
      })}
    </div>
  );

  const renderRecordsTable = (
    rows: FlatWorkoutRecord[],
    opts: {
      headingId: string;
      captionText: string;
      emptyText: string;
      allowCopyToDraft?: boolean;
      maxHeightClass?: string;
      groupBy?: 'none' | 'day' | 'muscle';
      groupPrefix?: string;
      onMuscleBadgeClick?: (mk: CanonicalMuscleKey) => void;
    }
  ) => {
    if (rows.length === 0) {
      return (
        <div className="p-3 rounded-xl bg-[#18181E]/60 border border-dashed border-white/10 text-center text-[11px] text-zinc-400">
          {opts.emptyText}
        </div>
      );
    }

    const maxSetCols = Math.max(3, ...rows.map((r) => r.sets.length));

    // Hierarchical merged-cell table structure:
    // Day (rowSpan) -> Muscle inside Day (rowSpan) -> Workout rows -> Sets (colSpan=2: kg | reps)
    const dayMap = new Map<string, FlatWorkoutRecord[]>();
    for (const r of rows) {
      const list = dayMap.get(r.date);
      if (list) list.push(r);
      else dayMap.set(r.date, [r]);
    }

    const dayBlocks = Array.from(dayMap.entries()).map(([date, dayItems]) => {
      const muscleMap = new Map<CanonicalMuscleKey, FlatWorkoutRecord[]>();
      for (const item of dayItems) {
        const mk = resolveMuscleKey(item.muscleGroup, item.category);
        const mList = muscleMap.get(mk);
        if (mList) mList.push(item);
        else muscleMap.set(mk, [item]);
      }

      const muscleBlocks = Array.from(muscleMap.entries()).map(([mk, mItems]) => ({
        mk,
        items: mItems,
        totalReps: mItems.reduce((sum, x) => sum + x.totalReps, 0),
        totalBurn: mItems.reduce((sum, x) => sum + x.caloriesBurned, 0),
      }));

      return {
        date,
        dayShort: dayItems[0]?.dayShort ?? getDayShortName(date),
        rowSpan: dayItems.length,
        totalReps: dayItems.reduce((sum, x) => sum + x.totalReps, 0),
        totalBurn: dayItems.reduce((sum, x) => sum + x.caloriesBurned, 0),
        muscleBlocks,
      };
    });

    return (
      <div
        tabIndex={0}
        role="region"
        aria-labelledby={opts.headingId}
        className={`overflow-auto max-w-full ${opts.maxHeightClass ?? 'max-h-[360px]'} rounded-xl border border-white/20 bg-[#131317]`}
      >
        <table className="w-full text-left border-separate border-spacing-0 text-[10.5px]">
          <caption className="sr-only">{opts.captionText}</caption>
          <thead className="sticky top-0 z-20 bg-[#09090B] text-white">
            <tr>
              <th
                rowSpan={2}
                scope="col"
                className="sticky left-0 z-30 bg-[#09090B] px-2.5 py-2 font-bold whitespace-nowrap border-r border-b border-white/20 align-middle"
              >
                Date / Day
              </th>
              <th
                rowSpan={2}
                scope="col"
                className="bg-[#09090B] px-2 py-2 font-bold whitespace-nowrap border-r border-b border-white/20 align-middle"
              >
                Muscle
              </th>
              <th
                rowSpan={2}
                scope="col"
                className="bg-[#09090B] px-2.5 py-2 font-bold whitespace-nowrap border-r border-b border-white/20 align-middle"
              >
                Workout
              </th>
              {Array.from({ length: maxSetCols }, (_, idx) => (
                <th
                  key={idx}
                  colSpan={2}
                  scope="colgroup"
                  className="bg-[#09090B] px-2 py-1 font-bold whitespace-nowrap border-r border-b border-white/15 text-center"
                >
                  Set {idx + 1}
                </th>
              ))}
              <th
                rowSpan={2}
                scope="col"
                className="bg-[#09090B] px-2 py-2 font-bold whitespace-nowrap border-r border-b border-white/20 text-right align-middle"
              >
                Reps
              </th>
              <th
                rowSpan={2}
                scope="col"
                className="bg-[#09090B] px-2 py-2 font-bold whitespace-nowrap border-r border-b border-white/20 text-right align-middle"
              >
                Burn
              </th>
              <th
                rowSpan={2}
                scope="col"
                className="bg-[#09090B] px-2 py-2 font-bold whitespace-nowrap border-b border-white/20 text-center align-middle"
              >
                Act
              </th>
            </tr>
            <tr>
              {Array.from({ length: maxSetCols }, (_, idx) => (
                <React.Fragment key={idx}>
                  <th
                    scope="col"
                    className="bg-[#0E0E13] px-1.5 py-1 text-[9px] font-semibold text-zinc-400 whitespace-nowrap border-r border-b border-white/20 text-center"
                  >
                    kg/m
                  </th>
                  <th
                    scope="col"
                    className="bg-[#0E0E13] px-1.5 py-1 text-[9px] font-semibold text-zinc-400 whitespace-nowrap border-r border-b border-white/20 text-center"
                  >
                    reps
                  </th>
                </React.Fragment>
              ))}
            </tr>
          </thead>
          <tbody>
            {dayBlocks.map((dayBlock, dIdx) => {
              const isLastDayBlock = dIdx === dayBlocks.length - 1;
              const dayBottomBorder = isLastDayBlock ? 'border-b border-white/10' : 'border-b-2 border-red-500/40';
              let workoutOrdinal = 0;

              return dayBlock.muscleBlocks.map((mBlock, mIdx) => {
                const isLastMuscleInDay = mIdx === dayBlock.muscleBlocks.length - 1;
                const muscleBottomBorder = isLastMuscleInDay ? dayBottomBorder : 'border-b border-white/20';
                const theme = MUSCLE_THEMES[mBlock.mk];

                return mBlock.items.map((row, wIdx) => {
                  const isFirstOfDay = mIdx === 0 && wIdx === 0;
                  const isFirstOfMuscle = wIdx === 0;
                  const isLastOfMuscle = wIdx === mBlock.items.length - 1;
                  const rowBottomBorder = isLastOfMuscle ? muscleBottomBorder : 'border-b border-white/10';
                  const rowBg = workoutOrdinal % 2 === 0 ? 'bg-[#18181E]' : 'bg-[#131317]';
                  const isCardio = row.category === 'cardio' || row.category === 'hiit';
                  workoutOrdinal += 1;

                  return (
                    <tr key={`${row.date}-${row.id}`} className={`${rowBg} hover:bg-white/[0.04]`}>
                      {isFirstOfDay && (
                        <th
                          scope="row"
                          rowSpan={dayBlock.rowSpan}
                          className={`sticky left-0 z-10 bg-[#14141A] px-2 py-2 font-mono align-middle whitespace-nowrap border-r border-white/20 ${dayBottomBorder}`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setInspectedRecordDate(dayBlock.date);
                              setRecordsTab('day');
                            }}
                            className="flex flex-col items-start text-left hover:text-red-300"
                          >
                            <span className="font-bold text-white text-[10.5px] leading-tight">
                              {dayBlock.date}
                            </span>
                            <span className="text-[9px] text-zinc-400 leading-tight mt-0.5">
                              {dayBlock.dayShort} · <strong className="text-red-400">{dayBlock.totalBurn}k</strong>
                            </span>
                          </button>
                        </th>
                      )}

                      {isFirstOfMuscle && (
                        <td
                          rowSpan={mBlock.items.length}
                          className={`bg-[#16161D] px-2 py-2 align-middle whitespace-nowrap border-r border-white/20 ${muscleBottomBorder}`}
                        >
                          <div className="flex flex-col items-start gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                opts.onMuscleBadgeClick
                                  ? opts.onMuscleBadgeClick(mBlock.mk)
                                  : setRecordsMuscleFilter((prev) => (prev === mBlock.mk ? 'all' : mBlock.mk))
                              }
                              className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold border ${theme.pillClass} hover:opacity-90`}
                              title={`Filter ${theme.label} records`}
                            >
                              {theme.shortLabel}
                            </button>
                            <span className="text-[8.5px] font-mono text-zinc-400">
                              {mBlock.items.length}w · {mBlock.totalReps}r
                            </span>
                          </div>
                        </td>
                      )}

                      <td className={`px-2.5 py-2 font-semibold text-white whitespace-nowrap border-r border-white/15 ${rowBottomBorder}`}>
                        <button
                          type="button"
                          onClick={() =>
                            openExerciseHistory({
                              name: row.name,
                              muscleGroup: row.muscleGroup,
                              category: row.category,
                              exerciseId: row.exerciseId,
                            })
                          }
                          className="hover:text-red-300 text-left"
                        >
                          {row.name}
                        </button>
                      </td>

                      {Array.from({ length: maxSetCols }, (_, sIdx) => {
                        const s = row.sets[sIdx];
                        if (s && isCardio) {
                          return (
                            <td
                              key={sIdx}
                              colSpan={2}
                              className={`px-1.5 py-2 font-mono text-zinc-200 whitespace-nowrap text-center border-r border-white/15 ${rowBottomBorder}`}
                            >
                              {s.durationMin ?? 20}m
                            </td>
                          );
                        }
                        return (
                          <React.Fragment key={sIdx}>
                            <td className={`px-1.5 py-2 font-mono text-white whitespace-nowrap text-center border-r border-white/10 ${rowBottomBorder}`}>
                              {s ? `${s.weightKg}kg` : '—'}
                            </td>
                            <td className={`px-1.5 py-2 font-mono text-red-300 whitespace-nowrap text-center border-r border-white/15 ${rowBottomBorder}`}>
                              {s ? s.reps : '—'}
                            </td>
                          </React.Fragment>
                        );
                      })}

                      <td className={`px-2 py-2 font-mono font-bold text-zinc-100 whitespace-nowrap text-right border-r border-white/15 ${rowBottomBorder}`}>
                        {row.totalReps}
                      </td>
                      <td className={`px-2 py-2 font-mono font-bold text-red-400 whitespace-nowrap text-right border-r border-white/15 ${rowBottomBorder}`}>
                        {row.aiBurnStatus === 'pending' ? '...' : `${row.caloriesBurned}k`}
                      </td>
                      <td className={`px-2 py-2 whitespace-nowrap text-center ${rowBottomBorder}`}>
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setInspectedRecordDate(row.date);
                              setRecordsMuscleFilter('all');
                              setRecordsTab('day');
                              setExpandedExerciseIds((prev) => ({ ...prev, [row.id]: true }));
                            }}
                            aria-label={`Edit ${row.name} on ${row.date}`}
                            title="Edit workout"
                            className="p-1 text-zinc-400 hover:text-red-300"
                          >
                            <PenLine className="w-3 h-3" />
                          </button>
                          {opts.allowCopyToDraft && (
                            <button
                              type="button"
                              onClick={() => {
                                setDraftSets(
                                  row.sets.map((s) => ({
                                    reps: String(s.reps || 10),
                                    weightKg: String(s.weightKg ?? 0),
                                    durationMin: String(s.durationMin ?? 20),
                                  }))
                                );
                                closeExerciseHistory();
                              }}
                              className="h-6 px-2 text-[9.5px] font-bold bg-red-600 hover:bg-red-500 text-white rounded"
                            >
                              Use
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleRemoveExerciseForDate(row.date, row.id)}
                            aria-label={`Delete ${row.name} on ${row.date}`}
                            className="p-1 text-zinc-500 hover:text-red-400"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                });
              });
            })}
          </tbody>
        </table>
      </div>
    );
  };

  // Reusable Per-Set Rows Editor (Enter different weight/reps FOR EACH SET!)
  const renderPerSetBuilder = (
    name: string,
    category: ExerciseCategory,
    onSave?: () => void,
    saveLabel = 'Save Sets',
    prevLookup?: { id?: string; muscleGroup: string }
  ) => {
    const isCardio = category === 'cardio' || category === 'hiit';
    return (
      <div className="pt-2 mt-2 border-t border-white/[0.08] space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <span className="text-[10px] font-semibold text-zinc-400">
              Sets ({draftSets.length})
            </span>
            <button
              type="button"
              onClick={handleAddDraftSetRow}
              className="h-6 px-2 text-[10px] font-bold bg-[#09090B] border border-white/15 text-white hover:border-red-500/50 rounded-md"
            >
              + Set
            </button>
          </div>
          {prevLookup && (
            <button
              type="button"
              onClick={() =>
                openExerciseHistory({
                  name,
                  muscleGroup: prevLookup.muscleGroup,
                  category,
                  exerciseId: prevLookup.id,
                  allowCopyToDraft: true,
                })
              }
              className="h-6 px-2 text-[10px] font-bold bg-[#09090B] border border-red-500/40 text-red-300 rounded-md flex items-center gap-1"
            >
              <History className="w-2.5 h-2.5" />
              Prev Records
            </button>
          )}
        </div>

        <div className="space-y-1">
          <div className="grid grid-cols-12 gap-1.5 px-1 text-[9.5px] font-semibold text-zinc-500">
            <span className="col-span-2">Set</span>
            {isCardio ? (
              <span className="col-span-8">Minutes</span>
            ) : (
              <>
                <span className="col-span-5 text-center">Weight (kg)</span>
                <span className="col-span-3 text-center">Reps</span>
              </>
            )}
            <span className="col-span-2 text-right" />
          </div>

          {draftSets.map((ds, idx) => (
            <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
              <span className="col-span-2 font-mono text-[10.5px] font-bold text-zinc-300 pl-1">
                #{idx + 1}
              </span>
              {isCardio ? (
                <div className="col-span-8">
                  <input
                    type="number"
                    min="1"
                    max="300"
                    aria-label={`${name} set ${idx + 1} minutes`}
                    value={ds.durationMin}
                    onChange={(e) => handleUpdateDraftSet(idx, { durationMin: e.target.value })}
                    className="w-full h-8 px-2 text-base sm:text-xs font-mono font-bold text-center bg-[#09090B] text-white border border-white/15 rounded-lg"
                  />
                </div>
              ) : (
                <>
                  <div className="col-span-5">
                    <input
                      type="number"
                      min="0"
                      step="2.5"
                      aria-label={`${name} set ${idx + 1} weight kg`}
                      value={ds.weightKg}
                      onChange={(e) => handleUpdateDraftSet(idx, { weightKg: e.target.value })}
                      className="w-full h-8 px-1.5 text-base sm:text-xs font-mono font-bold text-center bg-[#09090B] text-white border border-white/15 rounded-lg"
                    />
                  </div>
                  <div className="col-span-3">
                    <input
                      type="number"
                      min="1"
                      max="500"
                      aria-label={`${name} set ${idx + 1} reps`}
                      value={ds.reps}
                      onChange={(e) => handleUpdateDraftSet(idx, { reps: e.target.value })}
                      className="w-full h-8 px-1.5 text-base sm:text-xs font-mono font-bold text-center bg-[#09090B] text-white border border-white/15 rounded-lg"
                    />
                  </div>
                </>
              )}
              <div className="col-span-2 flex justify-end">
                {draftSets.length > 1 && (
                  <button
                    type="button"
                    onClick={() => handleRemoveDraftSetRow(idx)}
                    aria-label={`Remove set ${idx + 1}`}
                    className="h-7 w-7 flex items-center justify-center text-zinc-500 hover:text-red-400"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        {onSave && (
          <button
            type="button"
            onClick={onSave}
            className="w-full h-8 px-3 text-[11px] font-bold bg-red-600 hover:bg-red-500 text-white rounded-lg flex items-center justify-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" />
            {saveLabel}
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* 1. COMPACT TOP BAR: Mode Switcher + Compact KPIs + Rest Timer */}
      <section className="bg-[#121216] border border-white/[0.08] rounded-2xl p-3 sm:p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[10px] uppercase tracking-wider text-zinc-400">
              {selectedDate} ({getDayShortName(selectedDate)}) · {profile.currentWeightKg}kg
            </p>
            <h2 className="text-sm sm:text-base font-bold text-white truncate">
              {activeWorkout.exercises.length > 0
                ? `${buildSessionTitle(activeWorkout.exercises, activeWorkout.routineName)} · ${activeWorkout.exercises.length} Workout${activeWorkout.exercises.length === 1 ? '' : 's'}`
                : `Rest / Unlogged (${selectedDate})`}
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

        <div className="grid grid-cols-3 gap-2">
          <div className="bg-[#18181E] border border-red-500/25 rounded-xl px-2.5 py-1.5">
            <p className="text-[10px] leading-tight text-zinc-400">Gym Calories Burned</p>
            <p className="text-sm sm:text-lg font-bold font-mono tabular-nums text-red-400" data-testid="workout-calories-burned">
              {totals.caloriesBurned} <span className="text-[10px] font-normal text-zinc-400">kcal</span>
            </p>
          </div>
          <div className="bg-[#18181E] border border-white/[0.06] rounded-xl px-2.5 py-1.5">
            <p className="text-[10px] text-zinc-400">Sets · Reps</p>
            <p className="text-sm sm:text-lg font-bold font-mono tabular-nums text-white" data-testid="workout-completed-sets">
              {totals.completedSets}s <span className="text-[11px] font-normal text-zinc-400">· {totals.totalReps}r</span>
            </p>
          </div>
          <div className="bg-[#18181E] border border-white/[0.06] rounded-xl px-2.5 py-1.5">
            <p className="text-[10px] text-zinc-400">Volume</p>
            <p className="text-sm sm:text-lg font-bold font-mono tabular-nums text-white" data-testid="workout-total-volume">
              {totals.totalVolumeKg.toLocaleString()} <span className="text-[10px] font-normal text-zinc-400">kg</span>
            </p>
          </div>
        </div>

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
            className={`h-8 px-2 text-xs font-bold rounded-lg flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${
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
            className={`h-8 px-2 text-xs font-bold rounded-lg flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${
              splitTab === 'weekly' ? 'bg-red-600 text-white' : 'text-zinc-300 hover:text-white'
            }`}
          >
            <Calendar className="w-3.5 h-3.5 shrink-0" />
            Weekly Split
          </button>
        </div>

        {completedExercisesCount > 0 && (
          <div
            role="status"
            aria-live="polite"
            className={`rounded-xl px-2.5 py-1.5 border flex items-center justify-between gap-2 text-[11px] ${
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
              className="h-6 px-2 text-[10px] font-bold bg-[#09090B] border border-white/15 text-white rounded-md disabled:opacity-50 shrink-0 flex items-center gap-1"
            >
              <RefreshCw className={`w-2.5 h-2.5 ${burnAnalyzing ? 'animate-spin' : ''}`} />
              Re-Scan
            </button>
          </div>
        )}

        {statusNotice && (
          <p role="status" aria-live="polite" className="text-[11px] text-red-200 bg-red-950/50 border border-red-500/30 rounded-xl px-2.5 py-1.5">
            {statusNotice}
          </p>
        )}

        {successToast && typeof document !== 'undefined' && createPortal(
          <div role="status" aria-live="polite" className="fixed bottom-24 sm:bottom-6 right-4 z-[60] max-w-[calc(100vw-2rem)] text-xs text-emerald-300 bg-emerald-950/90 backdrop-blur border border-emerald-500/40 rounded-2xl px-3.5 py-2.5 flex items-center gap-2 shadow-lg shadow-emerald-950/40">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successToast}</span>
          </div>,
          document.body
        )}

        {/* Compact per-day logged workouts summary (updates immediately when changing date) */}
        <div className="bg-[#18181E] border border-white/[0.06] rounded-xl px-2.5 py-2 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[10.5px] font-bold text-white">
              Added on {selectedDate} ({activeWorkout.exercises.length})
            </p>
            {activeWorkout.exercises.length > 0 && (
              <button
                type="button"
                onClick={() => setShowTopDayWorkouts((prev) => !prev)}
                className="h-5 px-2 text-[9.5px] font-semibold bg-[#09090B] border border-white/10 text-zinc-300 hover:text-white rounded-md flex items-center gap-1"
              >
                <span>{showTopDayWorkouts ? 'Hide' : 'Show'}</span>
                {showTopDayWorkouts ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
              </button>
            )}
          </div>

          {activeWorkout.exercises.length === 0 ? (
            <p className="text-[10px] text-zinc-400">
              No workouts logged on {selectedDate}. Pick a muscle below or switch dates to view another day.
            </p>
          ) : (
            showTopDayWorkouts && (
              <div className="space-y-1 max-h-40 overflow-y-auto pr-0.5">
                {activeWorkout.exercises.map((ex) => {
                  const exStats = calculateExerciseCalories(ex, profile.currentWeightKg);
                  const theme = getMuscleTheme(ex.muscleGroup, ex.category);
                  const isCardio = ex.category === 'cardio' || ex.category === 'hiit';
                  const maxW = ex.sets.reduce((mx, s) => Math.max(mx, s.weightKg || 0), 0);
                  return (
                    <div
                      key={ex.id}
                      className={`flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-[#09090B] border border-white/[0.06] border-l-2 ${theme.borderLeftClass}`}
                    >
                      <div className="min-w-0 flex items-center gap-1.5">
                        <span className={`px-1.5 py-0.2 rounded text-[8.5px] font-bold border ${theme.pillClass} shrink-0`}>
                          {theme.shortLabel}
                        </span>
                        <span className="text-[11px] font-semibold text-white truncate">
                          {ex.name}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0 font-mono text-[10px] text-zinc-300">
                        <span>
                          {ex.sets.length}s · {exStats.totalReps}r{isCardio ? '' : ` · ${maxW}kg`}
                        </span>
                        <strong className="text-red-400">
                          {ex.aiBurnStatus === 'pending' ? '...' : `${exStats.caloriesBurned}k`}
                        </strong>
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
                          className="p-0.5 text-zinc-400 hover:text-white"
                        >
                          <History className="w-3 h-3 text-red-400" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveExerciseForDate(selectedDate, ex.id)}
                          aria-label={`Remove ${ex.name}`}
                          className="p-0.5 text-zinc-500 hover:text-red-400"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          )}
        </div>
      </section>

      {/* ================================================================= */}
      {/* MODE 1: DAY SPLIT (Sticky Multi-Muscle + Per-Set Value Entry)     */}
      {/* ================================================================= */}
      {splitTab === 'day' && (
        <section className="bg-[#121216] border border-white/[0.08] rounded-2xl p-3 sm:p-4 space-y-3">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-bold text-white">
                Muscles for {selectedDate}{' '}
                <span className="font-normal text-zinc-400">(select 1 or more — stays active)</span>
              </p>
              {selectedDayMuscles.length > 0 && (
                <button
                  type="button"
                  onClick={() => setDayMusclesByDate((prev) => ({ ...prev, [selectedDate]: [] }))}
                  className="text-[10px] text-zinc-400 hover:text-white"
                >
                  Change
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {MUSCLE_ORDER.map((mKey) => {
                const theme = MUSCLE_THEMES[mKey];
                const isSelected = selectedDayMuscles.includes(mKey);
                return (
                  <button
                    key={mKey}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => toggleDayMuscle(mKey)}
                    className={`h-8 px-2.5 text-[11px] font-bold rounded-xl border flex items-center gap-1.5 transition-colors ${
                      isSelected
                        ? theme.activeTabClass
                        : 'bg-[#18181E] text-zinc-300 border-white/10 hover:border-white/25'
                    }`}
                  >
                    <span className={`w-2 h-2 rounded-full ${theme.dotClass}`} />
                    {theme.shortLabel}
                    {isSelected && <Check className="w-3 h-3 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          {selectedDayMuscles.length === 0 ? (
            <div className="p-4 rounded-xl bg-[#18181E]/70 border border-dashed border-white/10 text-center text-[11px] text-zinc-400">
              Tap one or more muscles above (for example <strong className="text-white">Chest</strong> +{' '}
              <strong className="text-white">Arms</strong>) to select workouts and enter values per set.
            </div>
          ) : (
            <div className="space-y-2.5 pt-2 border-t border-white/[0.06]">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-bold text-white truncate">
                  Workouts:{' '}
                  {selectedDayMuscles.map((mk) => MUSCLE_THEMES[mk].shortLabel).join(' + ')}
                </p>

                <div className="flex items-center gap-1 p-0.5 bg-[#18181E] border border-white/10 rounded-lg shrink-0">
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
                    <label htmlFor="day-workout-search" className="sr-only">
                      Filter workouts for selected muscles
                    </label>
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="day-workout-search"
                        type="search"
                        placeholder="Filter workouts..."
                        value={pickerSearch}
                        onChange={(e) => setPickerSearch(e.target.value)}
                        className="w-full h-8 pl-8 pr-2.5 text-base sm:text-xs bg-[#18181E] text-white placeholder:text-zinc-500 border border-white/10 rounded-xl"
                      />
                    </div>
                  </search>

                  <div className="space-y-1.5 max-h-96 overflow-y-auto pr-0.5">
                    {exercisesForSelectedMuscles.map((ex) => {
                      const theme = getMuscleTheme(ex.muscleGroup, ex.category);
                      const lastRec = getPreviousRecordsForExercise(ex.name, ex.id)[0];
                      const isOpen = inlineDraftId === ex.id;
                      const alreadyLogged =
                        loggedKeysToday.has(ex.id) || loggedKeysToday.has(normalizeExerciseKey(ex.name));

                      return (
                        <article
                          key={ex.id}
                          className={`p-2 rounded-xl bg-[#18181E] border border-white/[0.08] border-l-4 ${theme.borderLeftClass}`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0 flex-1">
                              <img
                                src={getExerciseImageUrl(ex)}
                                alt={ex.name}
                                loading="lazy"
                                className="w-10 h-8 rounded-lg object-cover shrink-0 bg-[#09090B]"
                              />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <h4 className="text-[11.5px] font-bold text-white truncate">{ex.name}</h4>
                                  {alreadyLogged && (
                                    <span className="px-1 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[9px] font-bold shrink-0">
                                      Added
                                    </span>
                                  )}
                                </div>
                                <p className="text-[10px] font-mono text-zinc-400 truncate">
                                  {theme.shortLabel} ·{' '}
                                  {lastRec
                                    ? `Prev: ${lastRec.maxWeightKg}kg · ${lastRec.totalReps}r`
                                    : ex.category === 'cardio' || ex.category === 'hiit'
                                    ? `${ex.defaultDurationMin ?? 20}m`
                                    : `${ex.defaultSets}×${ex.defaultReps} · ${ex.defaultWeightKg}kg`}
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
                                    exerciseId: ex.id,
                                    allowCopyToDraft: isOpen,
                                  })
                                }
                                aria-label={`Previous records for ${ex.name}`}
                                title="Previous records"
                                className="h-7 px-2 text-[10px] font-semibold bg-[#09090B] border border-white/10 text-zinc-300 hover:text-white rounded-lg flex items-center gap-1"
                              >
                                <History className="w-3 h-3 text-red-400" />
                                Prev
                              </button>
                              <button
                                type="button"
                                onClick={() => openInlineEntry(ex)}
                                className={`h-7 px-2.5 text-[11px] font-bold rounded-lg ${
                                  isOpen
                                    ? 'bg-zinc-700 text-white'
                                    : 'bg-red-600 hover:bg-red-500 text-white'
                                }`}
                              >
                                {isOpen ? 'Close' : '+ Enter'}
                              </button>
                            </div>
                          </div>

                          {isOpen &&
                            renderPerSetBuilder(
                              ex.name,
                              ex.category,
                              () => logTemplateWithDraftSets(ex),
                              `Save ${draftSets.length} Set${draftSets.length === 1 ? '' : 's'} to ${selectedDate}`,
                              { id: ex.id, muscleGroup: ex.muscleGroup }
                            )}
                        </article>
                      );
                    })}
                  </div>
                </div>
              )}

              {workoutSourceTab === 'manual' && (
                <form onSubmit={handleManualAddAndLog} className="p-2.5 bg-[#18181E] border border-white/10 rounded-xl space-y-2">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                    <input
                      type="text"
                      required
                      aria-label="Manual workout name"
                      placeholder="Workout name (e.g. Smith Press)"
                      value={manualExName}
                      onChange={(e) => setManualExName(e.target.value)}
                      className="sm:col-span-2 h-8 px-2.5 text-base sm:text-xs bg-[#09090B] text-white border border-white/10 rounded-lg"
                    />
                    <div className="grid grid-cols-2 gap-1.5">
                      <select
                        aria-label="Manual muscle"
                        value={manualMuscleKey}
                        onChange={(e) => setManualMuscleKey(e.target.value as CanonicalMuscleKey)}
                        className="h-8 px-1.5 text-[11px] bg-[#09090B] text-white border border-white/10 rounded-lg"
                      >
                        {MUSCLE_ORDER.map((mk) => (
                          <option key={mk} value={mk}>
                            {MUSCLE_THEMES[mk].shortLabel}
                          </option>
                        ))}
                      </select>
                      <select
                        aria-label="Manual category"
                        value={manualCategory}
                        onChange={(e) => setManualCategory(e.target.value as ExerciseCategory)}
                        className="h-8 px-1.5 text-[11px] bg-[#09090B] text-white border border-white/10 rounded-lg"
                      >
                        <option value="strength">Strength</option>
                        <option value="cardio">Cardio</option>
                        <option value="core">Core</option>
                        <option value="hiit">HIIT</option>
                      </select>
                    </div>
                  </div>

                  {renderPerSetBuilder(manualExName || 'Manual Workout', manualCategory)}

                  <button
                    type="submit"
                    className="w-full h-8 px-3 text-[11px] font-bold bg-red-600 hover:bg-red-500 text-white rounded-lg"
                  >
                    + Log Manual Workout ({draftSets.length} sets)
                  </button>
                </form>
              )}

              {workoutSourceTab === 'ai' && (
                <div className="p-2.5 bg-[#18181E] border border-white/10 rounded-xl space-y-2">
                  <search>
                    <form onSubmit={handleAISearchInDaySplit} className="flex gap-1.5">
                      <label htmlFor="ai-day-query" className="sr-only">
                        Search any exercise with AI
                      </label>
                      <input
                        id="ai-day-query"
                        type="search"
                        required
                        placeholder="Search any workout with AI..."
                        value={aiQuery}
                        onChange={(e) => setAiQuery(e.target.value)}
                        className="flex-1 h-8 px-2.5 text-base sm:text-xs bg-[#09090B] text-white border border-white/10 rounded-lg"
                      />
                      <button
                        type="submit"
                        disabled={aiLoading}
                        className="h-8 px-3 text-[11px] font-bold bg-red-600 hover:bg-red-500 text-white rounded-lg disabled:opacity-50 flex items-center gap-1 shrink-0"
                      >
                        {aiLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                        Find
                      </button>
                    </form>
                  </search>
                  {aiError && <p role="alert" className="text-[11px] text-red-300">{aiError}</p>}
                  {aiResults.length > 0 && (
                    <div className="space-y-1.5 max-h-64 overflow-y-auto">
                      {aiResults.map((ex) => {
                        const isOpen = inlineDraftId === ex.id;
                        return (
                          <article key={ex.id} className="p-2 rounded-xl bg-[#09090B] border border-white/10">
                            <div className="flex items-center gap-2">
                              <img
                                src={getExerciseImageUrl(ex)}
                                alt={ex.name}
                                className="w-10 h-8 rounded-lg object-cover shrink-0"
                              />
                              <div className="min-w-0 flex-1">
                                <h4 className="text-[11px] font-bold text-white truncate">{ex.name}</h4>
                                <p className="text-[9.5px] font-mono text-zinc-400">
                                  {ex.muscleGroup} · MET {ex.met}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => openInlineEntry(ex)}
                                className="h-7 px-2.5 text-[11px] font-bold bg-red-600 hover:bg-red-500 text-white rounded-lg shrink-0"
                              >
                                {isOpen ? 'Close' : '+ Enter'}
                              </button>
                            </div>
                            {isOpen &&
                              renderPerSetBuilder(
                                ex.name,
                                ex.category,
                                () => logTemplateWithDraftSets(ex),
                                `Save ${draftSets.length} Set${draftSets.length === 1 ? '' : 's'} to ${selectedDate}`,
                                { id: ex.id, muscleGroup: ex.muscleGroup }
                              )}
                          </article>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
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
              <p className="text-[10px] text-zinc-400">
                Choose a day &amp; its fixed workouts — log into records anytime
              </p>
            </div>
            {!activeWeeklyDayPlan.isRest && activeWeeklyDayPlan.exercises.length > 0 && (
              <button
                type="button"
                onClick={() => handleLoadFixedDayPlan(editingWeekday)}
                className="h-7 px-2.5 text-[10.5px] font-bold bg-red-600 hover:bg-red-500 text-white rounded-lg shrink-0"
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
                  className={`h-10 px-1 rounded-xl border text-center flex flex-col items-center justify-center gap-0.5 ${
                    isSelected
                      ? 'bg-red-600/20 border-red-500 text-white'
                      : 'bg-[#18181E] border-white/[0.08] text-zinc-300'
                  }`}
                >
                  <span className="text-[10px] font-bold">{wd.short}</span>
                  {plan.isRest ? (
                    <span className="text-[8.5px] text-zinc-500">Rest</span>
                  ) : (
                    <span className="flex items-center gap-0.5 text-[8.5px] font-mono text-zinc-400">
                      {theme && <span className={`w-1.5 h-1.5 rounded-full ${theme.dotClass}`} />}
                      {plan.exercises.length}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="p-2.5 rounded-xl bg-[#18181E] border border-white/[0.08] space-y-2.5">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/[0.06]">
              <span className="text-xs font-bold text-white">
                {WEEKDAYS.find((w) => w.key === editingWeekday)?.label}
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
                className={`h-6 px-2 text-[10px] font-bold rounded-md border ${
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
                Rest &amp; Recovery day. Switch to Day Split anytime to log ad-hoc workouts.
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
                        className={`h-6 px-2 text-[10px] font-bold rounded-md border flex items-center gap-1 ${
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
      {/* Records Table (Striped Date/Day/Sets/Reps/Weight) + Day Cards +   */}
      {/* Week Chart + Month Calendar                                       */}
      {/* ================================================================= */}
      <section className="bg-[#121216] border border-white/[0.08] rounded-2xl p-3 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/[0.06]">
          <div>
            <h3 id="records-table-heading" className="text-xs sm:text-sm font-bold text-white">
              Workout Records
            </h3>
            <p className="text-[10px] text-zinc-400">
              All logged workouts across Day &amp; Weekly Splits
            </p>
          </div>

          <div
            className="flex flex-wrap items-center gap-1 p-0.5 bg-[#18181E] border border-white/10 rounded-xl"
            role="tablist"
            aria-label="Records view mode"
          >
            {[
              { id: 'table' as const, label: 'Table' },
              { id: 'day' as const, label: 'Day Cards' },
              { id: 'week' as const, label: 'Week Chart' },
              { id: 'month' as const, label: 'Calendar' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={recordsTab === t.id}
                onClick={() => setRecordsTab(t.id)}
                className={`h-7 px-2 text-[10px] font-bold rounded-lg transition-colors whitespace-nowrap ${
                  recordsTab === t.id ? 'bg-red-600 text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* ---- VIEW 1: STRIPED DATA TABLE + MUSCLE FILTER + MINI CHART ---- */}
        {recordsTab === 'table' && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setTableDateFilter('all')}
                  className={`h-6 px-2 text-[10px] font-bold rounded-md border ${
                    tableDateFilter === 'all'
                      ? 'bg-red-600 text-white border-red-500'
                      : 'bg-[#18181E] text-zinc-400 border-white/10'
                  }`}
                >
                  All Dates ({allFlatRecords.length})
                </button>
                <button
                  type="button"
                  onClick={() => setTableDateFilter('selected')}
                  className={`h-6 px-2 text-[10px] font-bold rounded-md border ${
                    tableDateFilter === 'selected'
                      ? 'bg-red-600 text-white border-red-500'
                      : 'bg-[#18181E] text-zinc-400 border-white/10'
                  }`}
                >
                  {inspectedRecordDate}
                </button>
              </div>
              <span className="text-[10px] font-mono text-zinc-400">
                {displayedTableRecords.length} rows · Scroll → for sets
              </span>
            </div>

            {renderRecordsMuscleFilterBar(
              MUSCLE_ORDER,
              recordsMuscleFilter,
              setRecordsMuscleFilter,
              muscleCountsAll
            )}

            {tableChartData.length > 0 && (
              <div className="h-28 w-full bg-[#18181E] border border-white/[0.06] rounded-xl p-2">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={tableChartData} margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#27272A" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 9.5, fill: '#A1A1AA' }} axisLine={false} tickLine={false} />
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

            {renderRecordsTable(displayedTableRecords, {
              headingId: 'records-table-heading',
              captionText: 'Date-wise workout records table with day sub-divisions, muscle, workout, sets, reps, and calories burned',
              emptyText: 'No matching workout records yet. Clear filter or add sets above.',
              groupBy: 'day',
              groupPrefix: 'tbl',
            })}
          </div>
        )}

        {/* ---- VIEW 2: COLLAPSIBLE DAY CARDS (Edit Sets Inline + Dropdown) ---- */}
        {recordsTab === 'day' && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] bg-[#18181E] px-2 py-1.5 rounded-xl border border-white/[0.06]">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  aria-label="Previous day record"
                  onClick={() => {
                    const [y, m, d] = inspectedRecordDate.split('-').map(Number);
                    const dt = new Date(y || 2026, (m || 1) - 1, d || 1);
                    dt.setDate(dt.getDate() - 1);
                    setInspectedRecordDate(formatDateISO(dt));
                    setConfirmClearDay(false);
                  }}
                  className="h-6 w-6 flex items-center justify-center rounded-md bg-[#09090B] text-zinc-300 hover:text-white"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="font-mono font-bold text-white px-1">
                  {inspectedRecordDate} ({getDayShortName(inspectedRecordDate)})
                </span>
                <button
                  type="button"
                  aria-label="Next day record"
                  onClick={() => {
                    const [y, m, d] = inspectedRecordDate.split('-').map(Number);
                    const dt = new Date(y || 2026, (m || 1) - 1, d || 1);
                    dt.setDate(dt.getDate() + 1);
                    setInspectedRecordDate(formatDateISO(dt));
                    setConfirmClearDay(false);
                  }}
                  className="h-6 w-6 flex items-center justify-center rounded-md bg-[#09090B] text-zinc-300 hover:text-white"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex items-center gap-2">
                <span className="font-mono text-[10.5px] text-zinc-300">
                  {inspectedTotals.completedSets}s · {inspectedTotals.totalReps}r ·{' '}
                  <strong className="text-red-400">{inspectedTotals.caloriesBurned}k</strong>
                </span>
                {inspectedWorkout.exercises.length > 0 && (
                  confirmClearDay ? (
                    <button
                      type="button"
                      onClick={() => handleClearDayRecords(inspectedRecordDate)}
                      className="h-6 px-2 text-[10px] font-bold bg-red-600 text-white rounded-md"
                    >
                      Confirm Delete
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClearDay(true)}
                      aria-label={`Clear all records for ${inspectedRecordDate}`}
                      className="h-6 px-2 text-[10px] font-semibold bg-[#09090B] border border-white/10 text-zinc-400 hover:text-red-400 rounded-md"
                    >
                      Clear Day
                    </button>
                  )
                )}
              </div>
            </div>

            {dayMusclesPresent.length > 0 && (
              <div className="space-y-1">
                <p className="text-[10px] font-semibold text-zinc-400">
                  Muscles in {inspectedRecordDate} (tap to filter chart &amp; table):
                </p>
                {renderRecordsMuscleFilterBar(dayMusclesPresent, recordsMuscleFilter, setRecordsMuscleFilter)}
              </div>
            )}

            {dayChartData.length > 0 && (
              <div className="relative h-32 w-full bg-[#18181E] border border-white/[0.06] rounded-xl p-2">
                <span className="absolute right-2 top-1 z-10 text-[8px] text-zinc-500">Tap a bar to edit</span>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={dayChartData} margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#27272A" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 9.5, fill: '#A1A1AA' }} axisLine={false} tickLine={false} />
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
                    <Bar
                      dataKey="reps"
                      name="Reps"
                      fill="#E4E4E7"
                      radius={[3, 3, 0, 0]}
                      maxBarSize={16}
                      isAnimationActive={false}
                      onClick={(_entry, index) => {
                        const exercise = dayFilteredExercises[index];
                        if (exercise) setExpandedExerciseIds((prev) => ({ ...prev, [exercise.id]: true }));
                      }}
                    />
                    <Bar
                      dataKey="kcal"
                      name="Burn (kcal)"
                      fill="#EF4444"
                      radius={[3, 3, 0, 0]}
                      maxBarSize={16}
                      isAnimationActive={false}
                      onClick={(_entry, index) => {
                        const exercise = dayFilteredExercises[index];
                        if (exercise) setExpandedExerciseIds((prev) => ({ ...prev, [exercise.id]: true }));
                      }}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}

            {renderRecordsTable(dayFilteredRecords, {
              headingId: 'records-table-heading',
              captionText: `Day muscle sub-divisions and workouts table for ${inspectedRecordDate}`,
              emptyText: `No workout records for ${inspectedRecordDate}${recordsMuscleFilter !== 'all' ? ` (${MUSCLE_THEMES[recordsMuscleFilter].label})` : ''}.`,
              maxHeightClass: 'max-h-60',
              groupBy: 'muscle',
              groupPrefix: 'day',
            })}

            {dayFilteredExercises.length === 0 ? null : (
              <div className="space-y-1.5">
                <p className="text-[10px] font-semibold text-zinc-400">
                  Edit Sets ({dayFilteredExercises.length} workouts):
                </p>
                {dayFilteredExercises.map((ex) => {
                  const exStats = calculateExerciseCalories(ex, profile.currentWeightKg);
                  const isCardio = ex.category === 'cardio' || ex.category === 'hiit';
                  const theme = getMuscleTheme(ex.muscleGroup, ex.category);
                  const isExpanded = Boolean(expandedExerciseIds[ex.id]);
                  const maxW = ex.sets.reduce((mx, s) => Math.max(mx, s.weightKg || 0), 0);

                  return (
                    <article
                      key={ex.id}
                      className={`bg-[#18181E] border border-white/[0.08] border-l-4 ${theme.borderLeftClass} rounded-xl px-2.5 py-2`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className={`w-2 h-2 rounded-full ${theme.dotClass} shrink-0`} />
                            <h4 className="text-xs font-bold text-white truncate">{ex.name}</h4>
                            <span className={`px-1.5 py-0.2 rounded text-[9px] font-semibold border ${theme.pillClass} shrink-0`}>
                              {theme.shortLabel}
                            </span>
                          </div>
                          <p className="text-[10.5px] font-mono text-zinc-400 mt-0.5 pl-3.5 truncate">
                            {exStats.completedSets}/{ex.sets.length}s · {exStats.totalReps}r
                            {isCardio ? ` · ${exStats.estimatedMinutes}m` : ` · ${maxW}kg max (${exStats.volumeKg.toLocaleString()}kg)`} ·{' '}
                            <strong className={ex.aiBurnStatus === 'analyzed' ? 'text-emerald-300' : 'text-amber-300'}>
                              {ex.aiBurnStatus === 'pending' ? 'Analyzing...' : `${exStats.caloriesBurned} kcal`}
                            </strong>
                          </p>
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
                            className="h-7 w-7 flex items-center justify-center rounded-lg bg-[#09090B] border border-white/10 text-zinc-300 hover:text-white"
                          >
                            <History className="w-3.5 h-3.5 text-red-400" />
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleExpandExercise(ex.id)}
                            aria-expanded={isExpanded}
                            aria-controls={`ex-details-${ex.id}`}
                            aria-label={isExpanded ? `Collapse ${ex.name} sets` : `Expand ${ex.name} sets`}
                            className="h-7 w-7 flex items-center justify-center rounded-lg bg-[#09090B] border border-white/10 text-zinc-200 hover:border-red-500/40"
                          >
                            {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveExerciseForDate(inspectedRecordDate, ex.id)}
                            aria-label={`Delete ${ex.name}`}
                            className="h-7 w-7 flex items-center justify-center text-zinc-500 hover:text-red-400 rounded-lg"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {isExpanded && (
                        <div
                          id={`ex-details-${ex.id}`}
                          className="mt-2.5 pt-2.5 border-t border-white/[0.08] space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <img
                                src={ex.imageUrl || getExerciseImageUrl(ex)}
                                alt={ex.name}
                                className="w-12 h-9 rounded-lg object-cover border border-white/10 shrink-0 bg-[#09090B]"
                              />
                              <p className="text-[10.5px] text-zinc-300 truncate">
                                {ex.aiBurnStatus === 'analyzed' && ex.aiAnalysisNote
                                  ? `AI: ${ex.aiAnalysisNote}`
                                  : `MET ${ex.met} · Edit sets/reps below`}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleAddSetForDate(inspectedRecordDate, ex.id)}
                              className="h-7 px-2 text-[10px] font-bold bg-[#09090B] border border-white/10 text-zinc-200 rounded-lg shrink-0"
                            >
                              + Set
                            </button>
                          </div>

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
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ---- VIEW 3: WEEK CHART + MUSCLE FILTER + WEEK/DAY TABLE ---- */}
        {recordsTab === 'week' && (
          <div className="space-y-2.5">
            {renderRecordsMuscleFilterBar(
              weeklyChartAndRows.musclesPresent.length > 0 ? weeklyChartAndRows.musclesPresent : MUSCLE_ORDER,
              recordsMuscleFilter,
              setRecordsMuscleFilter
            )}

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

            <div className="h-40 w-full bg-[#18181E] border border-white/[0.06] rounded-xl p-2">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={weeklyChartAndRows.rows} margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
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
                  <Bar dataKey="caloriesBurned" name="Burn (kcal)" fill="#EF4444" radius={[4, 4, 0, 0]} maxBarSize={16} isAnimationActive={false} />
                  <Bar dataKey="totalReps" name="Reps" fill="#E4E4E7" radius={[4, 4, 0, 0]} maxBarSize={16} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="divide-y divide-white/[0.06] border border-white/[0.06] rounded-xl bg-[#18181E] overflow-hidden">
              {weeklyChartAndRows.rows.map((r) => {
                const isSelectedDay = weekSelectedDayISO === r.iso;
                return (
                  <div
                    key={r.iso}
                    className={`w-full px-2.5 py-2 flex items-center justify-between gap-2 text-[10.5px] transition-colors ${
                      isSelectedDay ? 'bg-red-600/15' : 'hover:bg-white/[0.03]'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-wrap">
                      <button
                        type="button"
                        onClick={() => setWeekSelectedDayISO((prev) => (prev === r.iso ? null : r.iso))}
                        className={`font-mono font-bold w-14 shrink-0 text-left ${
                          isSelectedDay ? 'text-red-300 underline' : 'text-white hover:text-red-300'
                        }`}
                      >
                        {r.short} {r.dayNum}
                      </button>
                      <div className="flex items-center gap-1 flex-wrap">
                        {r.muscles.length === 0 ? (
                          <span className="text-zinc-500">Rest</span>
                        ) : (
                          r.muscles.map((mk) => (
                            <button
                              key={mk}
                              type="button"
                              onClick={() =>
                                setRecordsMuscleFilter((prev) => (prev === mk ? 'all' : mk))
                              }
                              className={`px-1.5 py-0.5 rounded text-[9px] font-bold border transition-colors ${
                                recordsMuscleFilter === mk
                                  ? `${MUSCLE_THEMES[mk].pillClass} ring-1 ring-white/40`
                                  : MUSCLE_THEMES[mk].pillClass
                              }`}
                            >
                              {MUSCLE_THEMES[mk].shortLabel}
                            </button>
                          ))
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setWeekSelectedDayISO((prev) => (prev === r.iso ? null : r.iso))}
                      className="font-mono text-zinc-300 shrink-0 hover:text-white"
                    >
                      {r.completedSets}s · {r.totalReps}r ·{' '}
                      <strong className="text-red-400">{r.caloriesBurned}k</strong>
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[10.5px] font-bold text-white">
                  {weekSelectedDayISO ? `${weekSelectedDayISO} Workouts` : 'Week Workouts Table'}
                  {recordsMuscleFilter !== 'all' ? ` · ${MUSCLE_THEMES[recordsMuscleFilter].label}` : ''}
                </p>
                {weekSelectedDayISO && (
                  <button
                    type="button"
                    onClick={() => setWeekSelectedDayISO(null)}
                    className="h-5 px-2 text-[9.5px] font-bold bg-[#18181E] border border-white/10 text-zinc-300 hover:text-white rounded"
                  >
                    Show Full Week
                  </button>
                )}
              </div>
              {renderRecordsTable(weeklyChartAndRows.weekTableRecords, {
                headingId: 'records-table-heading',
                captionText: 'Weekly workouts table grouped by day sub-divisions',
                emptyText: 'No workouts logged for this selection in the week.',
                maxHeightClass: 'max-h-64',
                groupBy: 'day',
                groupPrefix: 'wk',
              })}
            </div>
          </div>
        )}

        {/* ---- VIEW 4: MONTH CALENDAR + MUSCLE FILTER + SELECTED DAY TABLE ---- */}
        {recordsTab === 'month' && (
          <div className="space-y-2.5">
            {renderRecordsMuscleFilterBar(
              monthData.musclesPresent.length > 0 ? monthData.musclesPresent : MUSCLE_ORDER,
              recordsMuscleFilter,
              setRecordsMuscleFilter
            )}

            <div className="flex items-center justify-between gap-2 bg-[#18181E] border border-white/[0.06] rounded-xl px-2.5 py-1.5">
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
                <p className="text-[9.5px] font-mono text-zinc-400">
                  {monthData.totalSessions}d · {monthData.totalSets}s · {monthData.totalReps}r ·{' '}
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

            <div className="bg-[#18181E] border border-white/[0.06] rounded-xl p-2 space-y-1">
              <div className="grid grid-cols-7 gap-1 text-center text-[9.5px] font-bold text-zinc-500">
                {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, idx) => (
                  <span key={idx}>{d}</span>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1">
                {monthData.cells.map((cell, idx) => {
                  if (!cell) {
                    return <div key={`empty-${idx}`} className="min-h-[50px] rounded-lg bg-transparent" />;
                  }
                  const st = monthData.byDateStats.get(cell.iso);
                  const isInspected = cell.iso === inspectedRecordDate;
                  return (
                    <button
                      key={cell.iso}
                      type="button"
                      onClick={() => setInspectedRecordDate(cell.iso)}
                      title={
                        st
                          ? `${cell.iso}: ${st.muscles.map((mk) => MUSCLE_THEMES[mk].shortLabel).join(' + ')} (${st.reps} reps)`
                          : cell.iso
                      }
                      className={`min-h-[50px] p-1 rounded-lg border flex flex-col items-center justify-between transition-colors overflow-hidden ${
                        isInspected
                          ? 'border-red-500 bg-red-600/20'
                          : st
                          ? 'border-white/15 bg-[#09090B] hover:border-red-500/50'
                          : 'border-white/[0.04] bg-[#09090B]/40 text-zinc-500'
                      }`}
                    >
                      <span className="text-[9.5px] font-mono font-bold text-zinc-200 leading-none">
                        {cell.day}
                      </span>
                      {st ? (
                        <div className="flex flex-col items-center gap-0.5 w-full">
                          <div className="flex items-center justify-center flex-wrap gap-0.5 leading-none max-w-full">
                            {st.muscles.slice(0, 2).map((mk, mIdx) => (
                              <span
                                key={mk}
                                style={{ color: MUSCLE_THEMES[mk].accentHex }}
                                className="text-[8.5px] font-extrabold tracking-tight"
                              >
                                {st.muscles.length === 1
                                  ? MUSCLE_THEMES[mk].shortLabel.slice(0, 4)
                                  : CALENDAR_MUSCLE_CODE[mk]}
                                {mIdx === 0 && st.muscles.length > 1 ? '+' : ''}
                              </span>
                            ))}
                            {st.muscles.length > 2 && (
                              <span className="text-[8px] font-bold text-zinc-300">
                                +{st.muscles.length - 2}
                              </span>
                            )}
                          </div>
                          <span className="text-[8px] font-mono text-zinc-300 leading-none truncate max-w-full">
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
              <div className="pt-1 flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-[8.5px] text-zinc-400">
                {MUSCLE_ORDER.map((mk) => (
                  <span key={mk} className="inline-flex items-center gap-0.5">
                    <span className="font-bold" style={{ color: MUSCLE_THEMES[mk].accentHex }}>
                      {CALENDAR_MUSCLE_CODE[mk]}
                    </span>
                    <span>{MUSCLE_THEMES[mk].shortLabel}</span>
                  </span>
                ))}
              </div>
            </div>

            {monthData.chartData.length > 0 && (
              <div className="h-32 w-full bg-[#18181E] border border-white/[0.06] rounded-xl p-2">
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

            <div className="space-y-1.5">
              <p className="text-[10.5px] font-bold text-white">
                {inspectedRecordDate} Workouts
              </p>
              {renderRecordsTable(monthData.selectedDateRecords, {
                headingId: 'records-table-heading',
                captionText: `Workouts logged on ${inspectedRecordDate} grouped by muscle`,
                emptyText: `No workouts logged on ${inspectedRecordDate}.`,
                maxHeightClass: 'max-h-56',
                groupBy: 'muscle',
                groupPrefix: 'mo',
              })}
            </div>
          </div>
        )}
      </section>

      {/* ================================================================= */}
      {/* PREVIOUS RECORDS DIALOG (Striped Data Table UI from Screenshot 3) */}
      {/* ================================================================= */}
      <dialog
        ref={historyDialogRef}
        {...({ closedby: 'any' } as Record<string, string>)}
        aria-labelledby="prev-records-title"
        className="m-auto w-[96vw] max-w-xl bg-[#121216] text-zinc-100 border border-white/10 rounded-2xl p-3.5 sm:p-4 space-y-3 shadow-2xl"
      >
        {historyTarget && (
          <>
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/[0.08]">
              <div className="flex items-center gap-2 min-w-0">
                <History className="w-4 h-4 text-red-400 shrink-0" />
                <div className="min-w-0">
                  <h1 id="prev-records-title" className="text-xs sm:text-sm font-bold text-white truncate">
                    {historyScope === 'muscle'
                      ? `${MUSCLE_THEMES[historyMuscleFilter].label} Records`
                      : historyTarget.name}
                  </h1>
                  <p className="text-[10px] text-zinc-400">
                    {historyScope === 'muscle' ? 'All workouts in muscle group' : 'This workout history'} ({modalHistoryRecords.length})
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

            <div className="space-y-1.5">
              <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                <button
                  type="button"
                  onClick={() => setHistoryScope('exercise')}
                  className={`h-6 px-2.5 text-[10px] font-bold rounded-full border shrink-0 transition-colors ${
                    historyScope === 'exercise'
                      ? 'bg-red-600 text-white border-red-500'
                      : 'bg-[#18181E] text-zinc-400 border-white/10 hover:text-white'
                  }`}
                >
                  This Workout
                </button>
                {MUSCLE_ORDER.map((mk) => {
                  const theme = MUSCLE_THEMES[mk];
                  const isActive = historyScope === 'muscle' && historyMuscleFilter === mk;
                  const cnt = muscleCountsAll.get(mk) ?? 0;
                  return (
                    <button
                      key={mk}
                      type="button"
                      onClick={() => {
                        setHistoryScope('muscle');
                        setHistoryMuscleFilter(mk);
                      }}
                      className={`h-6 px-2 text-[9.5px] font-bold rounded-full border shrink-0 flex items-center gap-1 transition-colors ${
                        isActive
                          ? `${theme.pillClass} ring-1 ring-white/40`
                          : 'bg-[#18181E] text-zinc-300 border-white/10 hover:text-white'
                      }`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${theme.dotClass}`} />
                      <span>{theme.shortLabel}</span>
                      {cnt > 0 && <span className="opacity-70">({cnt})</span>}
                    </button>
                  );
                })}
              </div>

              {modalHistoryChartData.length > 0 && (
                <div className="h-32 w-full bg-[#18181E] border border-white/[0.06] rounded-xl p-2">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={modalHistoryChartData} margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#27272A" vertical={false} />
                      <XAxis dataKey="date" tick={{ fontSize: 9.5, fill: '#A1A1AA' }} axisLine={false} tickLine={false} />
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
                      <Bar dataKey="maxWeightKg" name="Max kg" fill="#E4E4E7" radius={[3, 3, 0, 0]} maxBarSize={14} isAnimationActive={false} />
                      <Bar dataKey="reps" name="Reps" fill="#EF4444" radius={[3, 3, 0, 0]} maxBarSize={14} isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            {renderRecordsTable(modalHistoryRecords, {
              headingId: 'prev-records-title',
              captionText: 'Previous workout logs table filtered by workout or muscle group',
              emptyText:
                historyScope === 'muscle'
                  ? `No previous logs found for ${MUSCLE_THEMES[historyMuscleFilter].label}.`
                  : `No previous logs found for ${historyTarget.name}.`,
              allowCopyToDraft: Boolean(historyTarget.allowCopyToDraft && historyScope === 'exercise'),
              maxHeightClass: 'max-h-60',
              groupBy: historyScope === 'muscle' ? 'day' : 'none',
              groupPrefix: 'modal',
              onMuscleBadgeClick: (mk) => {
                setHistoryScope('muscle');
                setHistoryMuscleFilter(mk);
              },
            })}
          </>
        )}
      </dialog>
    </div>
  );
};
