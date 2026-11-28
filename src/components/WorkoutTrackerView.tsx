import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  BookmarkPlus,
  Calendar,
  Check,
  Clock,
  Dumbbell,
  Edit3,
  Flame,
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
import { getExerciseImageUrl } from '../utils/exerciseMedia';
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

interface AIExerciseCandidate {
  id: string;
  name: string;
  muscleGroup: string;
  category: ExerciseCategory;
  met: number;
  defaultSets: number;
  defaultReps: number;
  defaultWeightKg: number;
  defaultDurationMin?: number;
  formTip?: string;
}

const WEEKDAYS: Array<{ key: WeekdayKey; short: string; label: string }> = [
  { key: 'mon', short: 'Mon', label: 'Monday' },
  { key: 'tue', short: 'Tue', label: 'Tuesday' },
  { key: 'wed', short: 'Wed', label: 'Wednesday' },
  { key: 'thu', short: 'Thu', label: 'Thursday' },
  { key: 'fri', short: 'Fri', label: 'Friday' },
  { key: 'sat', short: 'Sat', label: 'Saturday' },
  { key: 'sun', short: 'Sun', label: 'Sunday' },
];

const DEFAULT_WEEKLY_SPLIT: Record<WeekdayKey, string> = {
  mon: 'routine-push',
  tue: 'routine-pull',
  wed: 'routine-legs',
  thu: 'routine-push',
  fri: 'routine-pull',
  sat: 'routine-fullbody',
  sun: 'rest',
};

const MUSCLE_FILTERS = [
  'All',
  'Chest',
  'Back',
  'Shoulders',
  'Arms',
  'Legs',
  'Core',
  'Cardio & HIIT',
] as const;

const SPLIT_STORAGE_KEY = 'afzyfit_weekly_split_v1';

const AI_QUICK_SEARCHES = [
  'Cable Lateral Raise',
  'Incline Smith Machine Press',
  '45 min Push Hypertrophy',
  'Full Body HIIT Fat Burn',
  'Back & Biceps Dumbbell',
  'StairMaster & Core Finisher',
];

function getWeekdayKeyFromISO(iso: string): WeekdayKey {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y || 2026, (m || 1) - 1, d || 1);
  const dayIdx = dt.getDay(); // 0=Sun..6=Sat
  const map: WeekdayKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  return map[dayIdx] ?? 'mon';
}

function getMondayWeekDates(anchorISO: string): Array<{ key: WeekdayKey; short: string; iso: string; dayNum: number }> {
  const [y, m, d] = anchorISO.split('-').map(Number);
  const anchor = new Date(y || 2026, (m || 1) - 1, d || 1);
  const jsDay = anchor.getDay(); // 0=Sun..6=Sat
  const mondayOffset = jsDay === 0 ? -6 : 1 - jsDay;
  const monday = new Date(anchor);
  monday.setDate(anchor.getDate() + mondayOffset);

  return WEEKDAYS.map((wd, idx) => {
    const dt = new Date(monday);
    dt.setDate(monday.getDate() + idx);
    return {
      key: wd.key,
      short: wd.short,
      iso: formatDateISO(dt),
      dayNum: dt.getDate(),
    };
  });
}

function matchesMuscleFilter(ex: ExerciseTemplate, filter: (typeof MUSCLE_FILTERS)[number]): boolean {
  if (filter === 'All') return true;
  const s = `${ex.muscleGroup} ${ex.category}`.toLowerCase();
  if (filter === 'Arms') return s.includes('bicep') || s.includes('tricep') || s.includes('arm');
  if (filter === 'Legs') return s.includes('quad') || s.includes('hamstring') || s.includes('glute') || s.includes('calf') || s.includes('leg');
  if (filter === 'Cardio & HIIT') return ex.category === 'cardio' || ex.category === 'hiit';
  if (filter === 'Back') return s.includes('back') || s.includes('rear delt');
  return s.includes(filter.toLowerCase());
}

function sanitizeCategory(raw: unknown): ExerciseCategory {
  if (raw === 'cardio' || raw === 'core' || raw === 'hiit') return raw;
  return 'strength';
}

export const WorkoutTrackerView: React.FC<WorkoutTrackerViewProps> = ({
  selectedDate,
  profile,
  allExercises,
  routines,
  workoutsByDate,
  workoutForDate,
  onSaveWorkout,
  onSaveRoutine,
  onDeleteRoutine,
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

  // Weekly Split Schedule state (persisted locally + easily customizable)
  const [weeklySplit, setWeeklySplit] = useState<Record<WeekdayKey, string>>(() => {
    try {
      const saved = localStorage.getItem(SPLIT_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<Record<WeekdayKey, string>>;
        return { ...DEFAULT_WEEKLY_SPLIT, ...parsed };
      }
    } catch {
      // Ignore storage errors cleanly
    }
    return DEFAULT_WEEKLY_SPLIT;
  });

  useEffect(() => {
    try {
      localStorage.setItem(SPLIT_STORAGE_KEY, JSON.stringify(weeklySplit));
    } catch {
      // Ignore storage errors cleanly
    }
  }, [weeklySplit]);

  const [addMode, setAddMode] = useState<'choose' | 'manual' | 'ai'>('choose');
  const [muscleFilter, setMuscleFilter] = useState<(typeof MUSCLE_FILTERS)[number]>('All');
  const [exerciseSearch, setExerciseSearch] = useState('');

  // Manual Add Exercise form state
  const [manualName, setManualName] = useState('');
  const [manualMuscle, setManualMuscle] = useState('Chest');
  const [manualCategory, setManualCategory] = useState<ExerciseCategory>('strength');
  const [manualSetsStr, setManualSetsStr] = useState('3');
  const [manualRepsStr, setManualRepsStr] = useState('10');
  const [manualWeightStr, setManualWeightStr] = useState('25');
  const [manualDurationStr, setManualDurationStr] = useState('20');
  const [manualMetStr, setManualMetStr] = useState('5.5');
  const [manualSaveLibrary, setManualSaveLibrary] = useState(true);
  const [manualError, setManualError] = useState<string | null>(null);

  // AI Find & AI Workout Generator state
  const [aiQuery, setAiQuery] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiFoundExercises, setAiFoundExercises] = useState<AIExerciseCandidate[]>([]);
  const [aiGeneratedPlan, setAiGeneratedPlan] = useState<{
    routineName: string;
    focus: string;
    exercises: AIExerciseCandidate[];
  } | null>(null);
  const [aiSearchMeta, setAiSearchMeta] = useState<string | null>(null);

  // AI Burn Calorie Analyzer state
  const [burnAnalyzing, setBurnAnalyzing] = useState(false);
  const [burnError, setBurnError] = useState<string | null>(null);
  const [burnSummaryNote, setBurnSummaryNote] = useState<string | null>(null);
  const lastAnalyzedSigRef = useRef<string>('');

  // Routine Save / Native <dialog> Split Editor state
  const [newRoutineName, setNewRoutineName] = useState('');
  const [showSaveRoutineInput, setShowSaveRoutineInput] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const splitDialogRef = useRef<HTMLDialogElement | null>(null);
  const [splitEditorId, setSplitEditorId] = useState<string | null>(null);
  const [splitEditorName, setSplitEditorName] = useState('');
  const [splitEditorFocus, setSplitEditorFocus] = useState('');
  const [splitEditorExercises, setSplitEditorExercises] = useState<WorkoutRoutine['exercises']>([]);
  const [splitPickerSearch, setSplitPickerSearch] = useState('');

  // Rest timer
  const [restSecondsLeft, setRestSecondsLeft] = useState(0);
  useEffect(() => {
    if (restSecondsLeft <= 0) return;
    const t = window.setInterval(() => {
      setRestSecondsLeft((s) => (s <= 1 ? 0 : s - 1));
    }, 1000);
    return () => window.clearInterval(t);
  }, [restSecondsLeft]);

  const showToast = (msg: string) => {
    setStatusNotice(msg);
  };

  const updateWorkout = useCallback(
    (next: DailyWorkoutLog, targetDate = selectedDateRef.current) => {
      onSaveWorkout(targetDate, next);
    },
    [onSaveWorkout]
  );

  // Daily workout totals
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

  // Weekly 7-day counts & reps overview
  const weekDays = useMemo(() => getMondayWeekDates(selectedDate), [selectedDate]);
  const selectedWeekdayKey = useMemo(() => getWeekdayKeyFromISO(selectedDate), [selectedDate]);

  const weeklyStats = useMemo(() => {
    let sessions = 0;
    let totalSets = 0;
    let totalReps = 0;
    let totalVolumeKg = 0;
    let totalCalories = 0;

    const days = weekDays.map((wd) => {
      const log = workoutsByDate[wd.iso];
      const scheduledId = weeklySplit[wd.key] || 'rest';
      const scheduledRoutine = routines.find((r) => r.id === scheduledId);
      const dayTotals = log
        ? calculateWorkoutTotals(log.exercises, profile.currentWeightKg)
        : { completedSets: 0, totalSets: 0, totalReps: 0, totalVolumeKg: 0, estimatedMinutes: 0, caloriesBurned: 0 };
      const exerciseCount = log?.exercises.length ?? 0;

      if (dayTotals.completedSets > 0 || dayTotals.caloriesBurned > 0) {
        sessions += 1;
      }
      totalSets += dayTotals.completedSets;
      totalReps += dayTotals.totalReps;
      totalVolumeKg += dayTotals.totalVolumeKg;
      totalCalories += dayTotals.caloriesBurned;

      return {
        ...wd,
        scheduledId,
        scheduledLabel: scheduledRoutine ? scheduledRoutine.name.split('—')[0].trim() : 'Rest',
        exerciseCount,
        completedSets: dayTotals.completedSets,
        totalReps: dayTotals.totalReps,
        volumeKg: dayTotals.totalVolumeKg,
        caloriesBurned: dayTotals.caloriesBurned,
      };
    });

    return { days, sessions, totalSets, totalReps, totalVolumeKg, totalCalories };
  }, [weekDays, workoutsByDate, weeklySplit, routines, profile.currentWeightKg]);

  const scheduledTodayRoutine = useMemo(() => {
    const rid = weeklySplit[selectedWeekdayKey];
    return rid && rid !== 'rest' ? routines.find((r) => r.id === rid) ?? null : null;
  }, [weeklySplit, selectedWeekdayKey, routines]);

  const filteredLibrary = useMemo(() => {
    const q = exerciseSearch.trim().toLowerCase();
    return allExercises.filter((ex) => {
      if (!matchesMuscleFilter(ex, muscleFilter)) return false;
      if (!q) return true;
      return (
        ex.name.toLowerCase().includes(q) ||
        ex.muscleGroup.toLowerCase().includes(q) ||
        ex.category.toLowerCase().includes(q)
      );
    });
  }, [allExercises, muscleFilter, exerciseSearch]);

  // Trigger AI Calorie Burn Analysis for exercises with completed sets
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
          totalCaloriesBurned?: number;
          summaryNote?: string;
          provider?: string;
          model?: string;
        }>(res, 'AI Workout Burn Analyzer');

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
        if (data.summaryNote) {
          setBurnSummaryNote(data.summaryNote);
        }
      } catch (err) {
        setBurnError(err instanceof Error ? err.message : 'AI calorie burn analysis failed.');
      } finally {
        setBurnAnalyzing(false);
      }
    },
    [onSaveWorkout, profile]
  );

  // Auto-run AI calorie burn analysis whenever pending completed exercises appear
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
    }, 650);

    return () => window.clearTimeout(timer);
  }, [pendingCompletedExercises, runAIBurnAnalysis]);

  const handleLoadRoutine = (routine: WorkoutRoutine, markCompleted = true) => {
    const exercises: WorkoutExerciseLog[] = routine.exercises.map((ex, idx) => ({
      id: `wk-ex-${Date.now()}-${idx}`,
      exerciseId: ex.exerciseId,
      name: ex.name,
      muscleGroup: ex.muscleGroup,
      category: ex.category,
      met: ex.met,
      imageUrl: getExerciseImageUrl(ex),
      sets: Array.from({ length: Math.max(1, ex.targetSets) }, (_, sIdx) => ({
        id: `set-${Date.now()}-${idx}-${sIdx}`,
        reps: ex.targetReps,
        weightKg: ex.targetWeightKg,
        durationMin: ex.targetDurationMin,
        completed: markCompleted,
      })),
      aiBurnStatus: markCompleted ? 'pending' : undefined,
    }));

    updateWorkout({
      date: selectedDate,
      routineName: routine.name,
      exercises,
      notes: activeWorkout.notes,
    });
    showToast(
      markCompleted
        ? `Loaded "${routine.name}" into ${selectedDate} — AI analyzing burned calories...`
        : `Loaded "${routine.name}" as checklist for ${selectedDate}.`
    );
  };

  const handleAddExerciseToSession = (template: ExerciseTemplate, markCompleted = true) => {
    const newEx: WorkoutExerciseLog = {
      id: `wk-ex-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      exerciseId: template.id,
      name: template.name,
      muscleGroup: template.muscleGroup,
      category: template.category,
      met: template.met,
      imageUrl: getExerciseImageUrl(template),
      sets: Array.from({ length: Math.max(1, template.defaultSets) }, (_, i) => ({
        id: `set-${Date.now()}-${i}`,
        reps: template.defaultReps,
        weightKg: template.defaultWeightKg,
        durationMin: template.defaultDurationMin,
        completed: markCompleted,
      })),
      aiBurnStatus: markCompleted ? 'pending' : undefined,
    };
    updateWorkout({
      ...activeWorkout,
      exercises: [...activeWorkout.exercises, newEx],
    });
    showToast(`Added ${template.name} — AI analyzing burned calories...`);
  };

  const handleManualAddExercise = (e: React.FormEvent) => {
    e.preventDefault();
    setManualError(null);
    const trimmed = manualName.trim();
    if (!trimmed) {
      setManualError('Enter an exercise name.');
      return;
    }
    const isCardio = manualCategory === 'cardio' || manualCategory === 'hiit';
    const sets = Math.max(1, Math.min(20, Math.round(Number(manualSetsStr) || (isCardio ? 1 : 3))));
    const reps = Math.max(0, Math.min(500, Math.round(Number(manualRepsStr) || (isCardio ? 1 : 10))));
    const weight = Math.max(0, Math.min(1000, Number(manualWeightStr) || 0));
    const durationMin = Math.max(1, Math.min(300, Number(manualDurationStr) || 20));
    const met = Math.max(2, Math.min(20, Number(manualMetStr) || (isCardio ? 8.0 : 5.5)));

    const tmpl: ExerciseTemplate = {
      id: `custom-ex-${Date.now()}`,
      name: trimmed,
      muscleGroup: manualMuscle,
      category: manualCategory,
      met,
      defaultSets: sets,
      defaultReps: reps,
      defaultWeightKg: isCardio ? 0 : weight,
      defaultDurationMin: isCardio ? durationMin : undefined,
    };

    if (manualSaveLibrary) {
      onAddCustomExercise(tmpl);
    }
    handleAddExerciseToSession(tmpl, true);
    setManualName('');
  };

  const handleAISearchOrBuild = async (mode: 'find' | 'generate', overrideQuery?: string) => {
    const q = (overrideQuery ?? aiQuery).trim();
    if (!q) {
      setAiError('Type an exercise name or workout goal first (e.g. "Chest & Triceps 45 min").');
      return;
    }
    if (overrideQuery) setAiQuery(overrideQuery);
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await fetch('/api/ai/workout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode, query: q, profile }),
      });
      const data = await readApiResponse<{
        routineName?: string;
        focus?: string;
        exercises?: Array<Record<string, unknown>>;
        provider?: string;
        model?: string;
      }>(res, 'AI Workout Finder');

      const mapped: AIExerciseCandidate[] = (Array.isArray(data.exercises) ? data.exercises : []).map(
        (item, idx) => {
          const cat = sanitizeCategory(item.category);
          const isCardio = cat === 'cardio' || cat === 'hiit';
          return {
            id: `ai-ex-${Date.now()}-${idx}`,
            name: String(item.name || 'Custom Exercise').slice(0, 120),
            muscleGroup: String(item.muscleGroup || 'Full Body').slice(0, 60),
            category: cat,
            met: Math.max(2, Math.min(20, Number(item.met) || 5.5)),
            defaultSets: Math.max(1, Math.min(15, Math.round(Number(item.defaultSets) || (isCardio ? 1 : 3)))),
            defaultReps: Math.max(0, Math.min(200, Math.round(Number(item.defaultReps) || (isCardio ? 1 : 10)))),
            defaultWeightKg: isCardio ? 0 : Math.max(0, Number(item.defaultWeightKg) || 0),
            defaultDurationMin: isCardio ? Math.max(5, Number(item.defaultDurationMin) || 15) : undefined,
            formTip: typeof item.formTip === 'string' ? item.formTip : undefined,
          };
        }
      );

      if (mapped.length === 0) {
        setAiError('AI could not match exercises for that query. Try a clearer workout description.');
        return;
      }

      if (data.provider) {
        setAiSearchMeta(`${data.provider} · ${data.model || ''}`);
      }

      if (mode === 'find') {
        setAiFoundExercises(mapped);
        setAiGeneratedPlan(null);
      } else {
        setAiGeneratedPlan({
          routineName: data.routineName || 'AI Generated Workout',
          focus: data.focus || q,
          exercises: mapped,
        });
        setAiFoundExercises([]);
      }
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Failed to reach AI workout service.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleLoadAIGeneratedPlan = () => {
    if (!aiGeneratedPlan) return;
    const exercises: WorkoutExerciseLog[] = aiGeneratedPlan.exercises.map((ex, idx) => ({
      id: `wk-ex-${Date.now()}-${idx}`,
      exerciseId: ex.id,
      name: ex.name,
      muscleGroup: ex.muscleGroup,
      category: ex.category,
      met: ex.met,
      imageUrl: getExerciseImageUrl(ex),
      sets: Array.from({ length: ex.defaultSets }, (_, sIdx) => ({
        id: `set-${Date.now()}-${idx}-${sIdx}`,
        reps: ex.defaultReps,
        weightKg: ex.defaultWeightKg,
        durationMin: ex.defaultDurationMin,
        completed: true,
      })),
      aiBurnStatus: 'pending',
    }));

    updateWorkout({
      date: selectedDate,
      routineName: aiGeneratedPlan.routineName,
      exercises,
      notes: activeWorkout.notes,
    });
    showToast(`Added "${aiGeneratedPlan.routineName}" — AI analyzing burned calories...`);
  };

  const handleSaveAIGeneratedAsSplit = () => {
    if (!aiGeneratedPlan) return;
    const routine: WorkoutRoutine = {
      id: `routine-ai-${Date.now()}`,
      name: aiGeneratedPlan.routineName,
      focus: aiGeneratedPlan.focus,
      exercises: aiGeneratedPlan.exercises.map((ex) => ({
        exerciseId: ex.id,
        name: ex.name,
        muscleGroup: ex.muscleGroup,
        category: ex.category,
        met: ex.met,
        targetSets: ex.defaultSets,
        targetReps: ex.defaultReps,
        targetWeightKg: ex.defaultWeightKg,
        targetDurationMin: ex.defaultDurationMin,
      })),
    };
    onSaveRoutine(routine);
    showToast(`Saved AI workout "${routine.name}" to Your Workout Splits.`);
  };

  const handleSaveAsRoutine = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRoutineName.trim() || activeWorkout.exercises.length === 0) return;
    const routine: WorkoutRoutine = {
      id: `routine-${Date.now()}`,
      name: newRoutineName.trim(),
      focus: Array.from(new Set(activeWorkout.exercises.map((ex) => ex.muscleGroup)))
        .slice(0, 3)
        .join(', '),
      exercises: activeWorkout.exercises.map((ex) => {
        const firstSet = ex.sets[0];
        return {
          exerciseId: ex.exerciseId,
          name: ex.name,
          muscleGroup: ex.muscleGroup,
          category: ex.category,
          met: ex.met,
          targetSets: Math.max(1, ex.sets.length),
          targetReps: firstSet?.reps ?? 10,
          targetWeightKg: firstSet?.weightKg ?? 0,
          targetDurationMin: firstSet?.durationMin,
        };
      }),
    };
    onSaveRoutine(routine);
    updateWorkout({ ...activeWorkout, routineName: routine.name });
    setNewRoutineName('');
    setShowSaveRoutineInput(false);
    showToast(`Saved custom split "${routine.name}".`);
  };

  const openSplitEditor = (routine?: WorkoutRoutine) => {
    if (routine) {
      setSplitEditorId(routine.id);
      setSplitEditorName(routine.name);
      setSplitEditorFocus(routine.focus);
      setSplitEditorExercises(routine.exercises.map((ex) => ({ ...ex })));
    } else {
      setSplitEditorId(null);
      setSplitEditorName('');
      setSplitEditorFocus('Custom Hypertrophy');
      setSplitEditorExercises([]);
    }
    setSplitPickerSearch('');
    splitDialogRef.current?.showModal();
  };

  const closeSplitEditor = () => {
    splitDialogRef.current?.close();
  };

  const handleSaveSplitFromDialog = (e: React.FormEvent) => {
    e.preventDefault();
    if (!splitEditorName.trim() || splitEditorExercises.length === 0) return;
    const routine: WorkoutRoutine = {
      id: splitEditorId || `routine-${Date.now()}`,
      name: splitEditorName.trim(),
      focus: splitEditorFocus.trim() || 'Custom Split',
      exercises: splitEditorExercises,
    };
    onSaveRoutine(routine);
    closeSplitEditor();
    showToast(`Saved workout split "${routine.name}".`);
  };

  const applySplitPreset = (preset: 'ppl' | 'upper_lower' | 'fullbody') => {
    if (preset === 'ppl') {
      setWeeklySplit({
        mon: 'routine-push',
        tue: 'routine-pull',
        wed: 'routine-legs',
        thu: 'routine-push',
        fri: 'routine-pull',
        sat: 'routine-legs',
        sun: 'rest',
      });
      showToast('Applied 6-Day Push / Pull / Legs weekly split.');
    } else if (preset === 'upper_lower') {
      setWeeklySplit({
        mon: 'routine-upper',
        tue: 'routine-legs',
        wed: 'rest',
        thu: 'routine-upper',
        fri: 'routine-legs',
        sat: 'routine-fullbody',
        sun: 'rest',
      });
      showToast('Applied Upper / Lower 4-Day + Conditioning split.');
    } else {
      setWeeklySplit({
        mon: 'routine-fullbody',
        tue: 'rest',
        wed: 'routine-fullbody',
        thu: 'rest',
        fri: 'routine-fullbody',
        sat: 'rest',
        sun: 'rest',
      });
      showToast('Applied 3-Day Full Body Fat-Burn split.');
    }
  };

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
          completed: last?.completed ?? true,
        },
      ];
      const hasCompleted = nextSets.some((s) => s.completed);
      return {
        ...ex,
        sets: nextSets,
        aiBurnStatus: hasCompleted ? ('pending' as const) : undefined,
      };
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
    updateWorkout({
      ...activeWorkout,
      exercises: activeWorkout.exercises.filter((ex) => ex.id !== exId),
    });
  };

  const handleMarkAllDone = () => {
    const nextExercises = activeWorkout.exercises.map((ex) => ({
      ...ex,
      sets: ex.sets.map((s) => ({ ...s, completed: true })),
      aiBurnStatus: 'pending' as const,
    }));
    updateWorkout({ ...activeWorkout, exercises: nextExercises });
    showToast('Marked all sets done — AI analyzing workout calorie burn...');
  };

  const splitDialogCatalog = useMemo(() => {
    const q = splitPickerSearch.trim().toLowerCase();
    if (!q) return allExercises;
    return allExercises.filter(
      (ex) => ex.name.toLowerCase().includes(q) || ex.muscleGroup.toLowerCase().includes(q)
    );
  }, [allExercises, splitPickerSearch]);

  const completedExercisesCount = activeWorkout.exercises.filter((ex) =>
    ex.sets.some((s) => s.completed)
  ).length;

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Top Workout Summary Strip */}
      <section className="bg-[#121216] border border-white/[0.08] rounded-3xl p-4 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 pb-4 border-b border-white/[0.06]">
          <div className="min-w-0">
            <p className="text-xs text-zinc-400">
              {selectedDate} · {WEEKDAYS.find((w) => w.key === selectedWeekdayKey)?.label} · {profile.currentWeightKg} kg
            </p>
            <h2 className="text-lg sm:text-xl font-bold text-white mt-0.5 truncate">
              {activeWorkout.routineName}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Rest Timer */}
            <div className="flex items-center gap-1 bg-[#18181E] border border-white/[0.08] p-1 rounded-2xl">
              <Clock className="w-3.5 h-3.5 text-red-500 ml-2 mr-1" />
              {restSecondsLeft > 0 ? (
                <button
                  type="button"
                  onClick={() => setRestSecondsLeft(0)}
                  className="min-h-[34px] px-3 py-1 text-xs font-mono tabular-nums font-bold bg-red-600 text-white rounded-xl whitespace-nowrap shrink-0"
                >
                  {Math.floor(restSecondsLeft / 60)}:{String(restSecondsLeft % 60).padStart(2, '0')} Stop
                </button>
              ) : (
                [60, 90, 120].map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => setRestSecondsLeft(sec)}
                    className="min-h-[34px] px-2.5 py-1 text-xs font-mono tabular-nums font-medium text-zinc-300 hover:bg-zinc-800 hover:text-white rounded-xl transition-colors whitespace-nowrap shrink-0"
                  >
                    {sec}s
                  </button>
                ))
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowSaveRoutineInput((v) => !v)}
              disabled={activeWorkout.exercises.length === 0}
              className="min-h-[42px] px-3.5 py-2 text-xs font-semibold bg-[#18181E] border border-white/10 text-zinc-200 rounded-2xl hover:bg-zinc-800 disabled:opacity-40 whitespace-nowrap shrink-0 flex items-center gap-1.5"
            >
              <BookmarkPlus className="w-3.5 h-3.5 text-red-500" />
              Save Split
            </button>

            <motion.button
              whileTap={{ scale: 0.96 }}
              type="button"
              onClick={handleMarkAllDone}
              disabled={activeWorkout.exercises.length === 0}
              className="min-h-[42px] px-4 py-2 text-xs font-semibold bg-red-600 text-white rounded-2xl hover:bg-red-500 disabled:opacity-40 whitespace-nowrap shrink-0 flex items-center gap-1.5"
            >
              <Check className="w-3.5 h-3.5" />
              Complete All
            </motion.button>
          </div>
        </div>

        {showSaveRoutineInput && (
          <form onSubmit={handleSaveAsRoutine} className="flex flex-wrap items-center gap-2">
            <label htmlFor="save-routine-input" className="sr-only">
              New split routine name
            </label>
            <input
              id="save-routine-input"
              type="text"
              required
              placeholder="Name your split (e.g. Push Hypertrophy)"
              value={newRoutineName}
              onChange={(e) => setNewRoutineName(e.target.value)}
              className="flex-1 min-w-[200px] min-h-[44px] px-3.5 py-2 text-base sm:text-sm bg-[#18181E] text-white border border-white/10 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-600"
            />
            <button
              type="submit"
              className="min-h-[44px] px-4 py-2 text-xs font-semibold bg-zinc-100 text-zinc-950 rounded-2xl hover:bg-white whitespace-nowrap shrink-0"
            >
              Save Split
            </button>
          </form>
        )}

        {/* 4 Compact KPI Metrics */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3.5">
          <div className="bg-[#18181E] border border-red-500/25 rounded-2xl p-3.5">
            <p className="text-[11px] text-zinc-400">AI Verified Burn</p>
            <p
              className="text-2xl font-bold font-mono tabular-nums text-red-400 mt-0.5 flex items-baseline gap-1"
              data-testid="workout-calories-burned"
            >
              <span>{totals.caloriesBurned}</span>
              <span className="text-xs font-normal text-zinc-400">kcal</span>
            </p>
          </div>
          <div className="bg-[#18181E] border border-white/[0.06] rounded-2xl p-3.5">
            <p className="text-[11px] text-zinc-400">Sets &amp; Reps</p>
            <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-white mt-0.5" data-testid="workout-completed-sets">
              {totals.completedSets}/{totals.totalSets}{' '}
              <span className="text-xs font-normal text-zinc-400">({totals.totalReps}r)</span>
            </p>
          </div>
          <div className="bg-[#18181E] border border-white/[0.06] rounded-2xl p-3.5">
            <p className="text-[11px] text-zinc-400">Total Volume</p>
            <p className="text-2xl font-bold font-mono tabular-nums text-white mt-0.5" data-testid="workout-total-volume">
              {totals.totalVolumeKg.toLocaleString()} <span className="text-xs font-normal text-zinc-500">kg</span>
            </p>
          </div>
          <div className="bg-[#18181E] border border-white/[0.06] rounded-2xl p-3.5">
            <p className="text-[11px] text-zinc-400">Active Time</p>
            <p className="text-2xl font-bold font-mono tabular-nums text-white mt-0.5">
              {totals.estimatedMinutes} <span className="text-xs font-normal text-zinc-500">min</span>
            </p>
          </div>
        </div>

        {/* AI Burned Calories Pipeline Status Bar */}
        {completedExercisesCount > 0 && (
          <div
            role="status"
            aria-live="polite"
            className={`rounded-2xl p-3.5 border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 ${
              burnAnalyzing || pendingCompletedExercises.length > 0
                ? 'bg-amber-950/30 border-amber-500/40 text-amber-200'
                : burnError
                ? 'bg-red-950/40 border-red-500/40 text-red-200'
                : 'bg-emerald-950/30 border-emerald-500/35 text-emerald-200'
            }`}
          >
            <div className="flex items-start gap-2.5 min-w-0">
              {burnAnalyzing ? (
                <Loader2 className="w-4 h-4 animate-spin text-amber-400 shrink-0 mt-0.5" />
              ) : (
                <Sparkles className="w-4 h-4 text-current shrink-0 mt-0.5" />
              )}
              <div className="min-w-0 text-xs leading-relaxed">
                {burnAnalyzing ? (
                  <span>
                    <strong>AI Analyzing Calorie Burn...</strong> Verifying MET, load tonnage, and EPOC before updating your Overview Burned Calories.
                  </span>
                ) : burnError ? (
                  <span>
                    <strong>AI Burn Verification Pending:</strong> {burnError}
                  </span>
                ) : pendingCompletedExercises.length > 0 ? (
                  <span>
                    <strong>{pendingCompletedExercises.length} exercise(s)</strong> pending AI burn analysis before adding to Dashboard.
                  </span>
                ) : (
                  <span>
                    <strong>AI Burn Verified ({totals.caloriesBurned} kcal)</strong> — Synced to your Overview Dashboard &amp; AI Coach.
                    {burnSummaryNote ? ` ${burnSummaryNote}` : ''}
                  </span>
                )}
              </div>
            </div>
            <button
              type="button"
              disabled={burnAnalyzing}
              onClick={() => void runAIBurnAnalysis()}
              className="min-h-[38px] px-3.5 py-1.5 text-xs font-bold bg-[#09090B] hover:bg-zinc-900 border border-white/15 text-white rounded-xl disabled:opacity-50 whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${burnAnalyzing ? 'animate-spin' : ''}`} />
              {burnAnalyzing ? 'Analyzing...' : 'Analyze Burn with AI'}
            </button>
          </div>
        )}

        {statusNotice && (
          <p role="status" aria-live="polite" className="text-xs text-red-200 bg-red-950/50 border border-red-500/30 rounded-2xl px-3.5 py-2">
            {statusNotice}
          </p>
        )}
      </section>

      {/* Weekly Workout Split & Per-Day Counts / Reps Matrix */}
      <section className="bg-[#121216] border border-white/[0.08] rounded-3xl p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-red-500 shrink-0" />
            <div>
              <h3 className="text-sm sm:text-base font-bold text-white">Weekly Workout Split &amp; Daily Counts</h3>
              <p className="text-[11px] text-zinc-400">
                Week total: <strong className="text-white">{weeklyStats.sessions} days</strong> ·{' '}
                <strong className="text-white">{weeklyStats.totalSets} sets</strong> ·{' '}
                <strong className="text-white">{weeklyStats.totalReps} reps</strong> ·{' '}
                <strong className="text-red-400">{weeklyStats.totalCalories} kcal</strong> burned
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => applySplitPreset('ppl')}
              className="min-h-[32px] px-2.5 py-1 text-[11px] font-semibold bg-[#18181E] hover:border-red-500/50 border border-white/10 text-zinc-200 rounded-xl"
            >
              PPL 6-Day
            </button>
            <button
              type="button"
              onClick={() => applySplitPreset('upper_lower')}
              className="min-h-[32px] px-2.5 py-1 text-[11px] font-semibold bg-[#18181E] hover:border-red-500/50 border border-white/10 text-zinc-200 rounded-xl"
            >
              Upper / Lower
            </button>
            <button
              type="button"
              onClick={() => applySplitPreset('fullbody')}
              className="min-h-[32px] px-2.5 py-1 text-[11px] font-semibold bg-[#18181E] hover:border-red-500/50 border border-white/10 text-zinc-200 rounded-xl"
            >
              Full Body 3-Day
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
          {weeklyStats.days.map((d) => {
            const isSelectedDay = d.iso === selectedDate;
            return (
              <div
                key={d.key}
                className={`p-2.5 rounded-2xl border-2 space-y-2 transition-colors ${
                  isSelectedDay
                    ? 'bg-red-600/10 border-red-500'
                    : 'bg-[#18181E] border-transparent'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-bold text-white">
                    {d.short} <span className="font-mono text-zinc-400">{d.dayNum}</span>
                  </span>
                  {d.caloriesBurned > 0 && (
                    <span className="text-[10px] font-mono font-bold text-red-400">{d.caloriesBurned} kcal</span>
                  )}
                </div>

                <div>
                  <label htmlFor={`split-day-${d.key}`} className="sr-only">
                    Split for {d.short}
                  </label>
                  <select
                    id={`split-day-${d.key}`}
                    value={d.scheduledId}
                    onChange={(e) =>
                      setWeeklySplit((prev) => ({ ...prev, [d.key]: e.target.value }))
                    }
                    className="w-full min-h-[34px] px-1.5 py-1 text-[11px] bg-[#09090B] text-zinc-200 border border-white/10 rounded-lg truncate"
                  >
                    <option value="rest">Rest / Steps</option>
                    {routines.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name.split('—')[0].trim()}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="text-[10.5px] font-mono tabular-nums text-zinc-400 flex items-center justify-between">
                  <span>{d.exerciseCount} ex</span>
                  <span>
                    {d.completedSets}s · {d.totalReps}r
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {scheduledTodayRoutine && activeWorkout.exercises.length === 0 && (
          <div className="p-3 rounded-2xl bg-red-600/15 border border-red-500/35 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-zinc-100">
              Scheduled for {WEEKDAYS.find((w) => w.key === selectedWeekdayKey)?.label}:{' '}
              <strong>{scheduledTodayRoutine.name}</strong> ({scheduledTodayRoutine.exercises.length} exercises)
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleLoadRoutine(scheduledTodayRoutine, true)}
                className="min-h-[38px] px-3.5 py-1.5 text-xs font-bold bg-red-600 hover:bg-red-500 text-white rounded-xl"
              >
                Load &amp; Track Today
              </button>
              <button
                type="button"
                onClick={() => handleLoadRoutine(scheduledTodayRoutine, false)}
                className="min-h-[38px] px-3 py-1.5 text-xs font-semibold bg-[#18181E] border border-white/10 text-zinc-200 rounded-xl"
              >
                Load Checklist
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Main Split: Active Workout Session + Add / Library / Manual / AI Hub */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-start">
        {/* Left: Today's Active Exercises */}
        <section className="lg:col-span-7 space-y-4">
          {activeWorkout.exercises.length === 0 ? (
            <div className="bg-[#121216] border border-white/[0.08] rounded-3xl p-8 text-center space-y-2.5">
              <Dumbbell className="w-8 h-8 text-red-500 mx-auto" />
              <h3 className="text-base font-semibold text-white">No exercises logged on {selectedDate}</h3>
              <p className="text-xs text-zinc-400 max-w-sm mx-auto">
                Choose from your splits or visual exercise library, enter manually, or ask AI Find to search any workout in the world.
              </p>
            </div>
          ) : (
            activeWorkout.exercises.map((ex) => {
              const exStats = calculateExerciseCalories(ex, profile.currentWeightKg);
              const isCardio = ex.category === 'cardio' || ex.category === 'hiit';
              const hasCompleted = ex.sets.some((s) => s.completed);
              const imgSrc = ex.imageUrl || getExerciseImageUrl(ex);

              return (
                <article
                  key={ex.id}
                  className="bg-[#121216] border border-white/[0.08] rounded-3xl p-4 sm:p-5 space-y-3.5"
                >
                  <div className="flex items-start justify-between gap-3 pb-3 border-b border-white/[0.06]">
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={imgSrc}
                        alt={ex.name}
                        className="w-16 h-12 rounded-xl object-cover border border-white/10 shrink-0 bg-[#09090B]"
                      />
                      <div className="min-w-0">
                        <h3 className="text-sm sm:text-base font-bold text-white truncate">{ex.name}</h3>
                        <p className="text-xs text-zinc-400 font-mono tabular-nums mt-0.5 truncate">
                          {ex.muscleGroup} · {exStats.completedSets}/{ex.sets.length} sets · {exStats.totalReps} reps ·{' '}
                          {isCardio ? `${exStats.estimatedMinutes}m` : `${exStats.volumeKg.toLocaleString()} kg`}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleAddSet(ex.id)}
                        className="min-h-[38px] px-3 py-1.5 text-xs font-semibold bg-[#18181E] border border-white/10 text-zinc-200 rounded-xl hover:border-red-500/50 whitespace-nowrap"
                      >
                        + Set
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveExercise(ex.id)}
                        aria-label={`Remove ${ex.name}`}
                        className="min-w-[38px] min-h-[38px] flex items-center justify-center text-zinc-500 hover:text-red-400 rounded-xl"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Per-Exercise AI Burn Badge */}
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#18181E] border border-white/[0.06]">
                    {!hasCompleted ? (
                      <span className="text-[11px] text-zinc-400">
                        Mark at least 1 set Done so AI can verify calories burned.
                      </span>
                    ) : ex.aiBurnStatus === 'pending' ? (
                      <span className="text-[11px] text-amber-300 flex items-center gap-1.5">
                        <Loader2 className="w-3 h-3 animate-spin" />
                        Pending AI calorie burn analysis (0 kcal added yet)
                      </span>
                    ) : ex.aiBurnStatus === 'analyzed' ? (
                      <span className="text-[11px] text-emerald-300">
                        <strong className="font-mono text-white">{exStats.caloriesBurned} kcal</strong> AI Verified
                        {ex.aiAnalysisNote ? ` · ${ex.aiAnalysisNote}` : ''}
                      </span>
                    ) : (
                      <span className="text-[11px] text-red-400 font-mono font-semibold">
                        {exStats.caloriesBurned} kcal burned
                      </span>
                    )}
                    {ex.aiProviderLabel && ex.aiBurnStatus === 'analyzed' && (
                      <span className="text-[10px] font-mono text-zinc-500">{ex.aiProviderLabel}</span>
                    )}
                  </div>

                  {/* Set Rows */}
                  <div className="space-y-2">
                    <div className="grid grid-cols-12 gap-2 px-1 text-[11px] text-zinc-500 font-medium">
                      <span className="col-span-2">Set</span>
                      {isCardio ? (
                        <span className="col-span-6">Duration (min)</span>
                      ) : (
                        <>
                          <span className="col-span-4">Weight (kg)</span>
                          <span className="col-span-3">Reps</span>
                        </>
                      )}
                      <span className="col-span-3 text-right">Done</span>
                    </div>

                    {ex.sets.map((set, idx) => (
                      <div
                        key={set.id}
                        className={`grid grid-cols-12 gap-2 items-center p-2 rounded-2xl border transition-colors ${
                          set.completed
                            ? 'bg-red-600/10 border-red-500/30'
                            : 'bg-[#18181E] border-white/[0.06]'
                        }`}
                      >
                        <div className="col-span-2 flex items-center gap-1">
                          <span className="font-mono tabular-nums text-xs text-zinc-400">#{idx + 1}</span>
                          {ex.sets.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleDeleteSet(ex.id, set.id)}
                              aria-label={`Delete ${ex.name} set ${idx + 1}`}
                              className="p-1 text-zinc-600 hover:text-red-400"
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
                              value={set.durationMin ?? 15}
                              onChange={(e) =>
                                handleSetChange(ex.id, set.id, {
                                  durationMin: Math.max(0, Number(e.target.value) || 0),
                                })
                              }
                              className="w-full min-h-[40px] px-2.5 py-1.5 text-base sm:text-sm font-mono tabular-nums bg-[#09090B] text-white border border-white/10 rounded-xl"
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
                                className="w-full min-h-[40px] px-2.5 py-1.5 text-base sm:text-sm font-mono tabular-nums bg-[#09090B] text-white border border-white/10 rounded-xl"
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
                                className="w-full min-h-[40px] px-2.5 py-1.5 text-base sm:text-sm font-mono tabular-nums bg-[#09090B] text-white border border-white/10 rounded-xl"
                              />
                            </div>
                          </>
                        )}

                        <div className="col-span-3 flex justify-end">
                          <motion.button
                            whileTap={{ scale: 0.92 }}
                            type="button"
                            onClick={() =>
                              handleSetChange(ex.id, set.id, { completed: !set.completed })
                            }
                            aria-label={`Mark ${ex.name} set ${idx + 1} ${set.completed ? 'incomplete' : 'complete'}`}
                            className={`min-h-[40px] w-full px-2.5 py-1.5 text-xs font-semibold rounded-xl border transition-colors whitespace-nowrap ${
                              set.completed
                                ? 'bg-red-600 border-red-600 text-white'
                                : 'bg-[#09090B] border-white/10 text-zinc-300 hover:border-red-500/60'
                            }`}
                          >
                            {set.completed ? 'Done' : 'Check'}
                          </motion.button>
                        </div>
                      </div>
                    ))}
                  </div>
                </article>
              );
            })
          )}

          {/* Notes */}
          <div className="bg-[#121216] border border-white/[0.08] rounded-3xl p-5">
            <label htmlFor="workout-notes" className="block text-xs font-medium text-zinc-300 mb-1.5">
              Session Notes &amp; PRs ({selectedDate})
            </label>
            <textarea
              id="workout-notes"
              rows={2}
              placeholder="Track PR weights, tempo, or pump notes..."
              value={activeWorkout.notes}
              onChange={(e) => updateWorkout({ ...activeWorkout, notes: e.target.value })}
              className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-[#18181E] text-white placeholder:text-zinc-500 border border-white/10 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-600"
            />
          </div>
        </section>

        {/* Right: 3-Mode Workout Builder (Choose Splits & Visual Library | Manual Add | AI Find & Build) */}
        <aside className="lg:col-span-5 space-y-4">
          <section className="bg-[#121216] border border-white/[0.08] rounded-3xl p-4 sm:p-5 space-y-4">
            {/* Mode Switcher */}
            <div
              className="grid grid-cols-3 gap-1 p-1 bg-[#18181E] border border-white/[0.06] rounded-2xl"
              role="tablist"
              aria-label="Workout add mode"
            >
              <button
                type="button"
                role="tab"
                aria-selected={addMode === 'choose'}
                onClick={() => setAddMode('choose')}
                className={`min-h-[42px] px-2 py-2 text-[11px] sm:text-xs font-semibold rounded-xl flex items-center justify-center gap-1 transition-colors border-b-2 ${
                  addMode === 'choose'
                    ? 'bg-red-600/20 text-white border-red-500'
                    : 'text-zinc-400 hover:text-white border-transparent'
                }`}
              >
                <Dumbbell className="w-3.5 h-3.5 shrink-0" />
                Choose
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={addMode === 'manual'}
                onClick={() => setAddMode('manual')}
                className={`min-h-[42px] px-2 py-2 text-[11px] sm:text-xs font-semibold rounded-xl flex items-center justify-center gap-1 transition-colors border-b-2 ${
                  addMode === 'manual'
                    ? 'bg-red-600/20 text-white border-red-500'
                    : 'text-zinc-400 hover:text-white border-transparent'
                }`}
              >
                <PenLine className="w-3.5 h-3.5 shrink-0" />
                Manual
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={addMode === 'ai'}
                onClick={() => setAddMode('ai')}
                className={`min-h-[42px] px-2 py-2 text-[11px] sm:text-xs font-semibold rounded-xl flex items-center justify-center gap-1 transition-colors border-b-2 ${
                  addMode === 'ai'
                    ? 'bg-red-600/20 text-white border-red-500'
                    : 'text-zinc-400 hover:text-white border-transparent'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                AI Find
              </button>
            </div>

            {/* MODE 1: CHOOSE SPLITS & VISUAL EXERCISE LIBRARY */}
            {addMode === 'choose' && (
              <div className="space-y-4">
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-white">Your Workout Splits</h3>
                      <p className="text-[11px] text-zinc-400">Load a full routine into {selectedDate}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => openSplitEditor()}
                      className="min-h-[36px] px-3 py-1.5 text-xs font-semibold bg-red-600 hover:bg-red-500 text-white rounded-xl flex items-center gap-1 shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      New Split
                    </button>
                  </div>

                  <div className="divide-y divide-white/[0.06] border border-white/[0.06] rounded-2xl bg-[#18181E] overflow-hidden">
                    {routines.map((r) => (
                      <div key={r.id} className="px-3 py-2.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-white truncate">{r.name}</p>
                          <p className="text-[11px] text-zinc-400 truncate">
                            {r.exercises.length} exercises · {r.focus}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleLoadRoutine(r, true)}
                            className="min-h-[34px] px-2.5 py-1 text-[11px] font-bold bg-red-600 hover:bg-red-500 text-white rounded-lg whitespace-nowrap"
                          >
                            Load
                          </button>
                          <button
                            type="button"
                            onClick={() => openSplitEditor(r)}
                            aria-label={`Edit split ${r.name}`}
                            className="min-w-[32px] min-h-[34px] flex items-center justify-center text-zinc-400 hover:text-white rounded-lg"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          {routines.length > 1 && (
                            <button
                              type="button"
                              onClick={() => onDeleteRoutine(r.id)}
                              aria-label={`Delete routine ${r.name}`}
                              className="min-w-[32px] min-h-[34px] flex items-center justify-center text-zinc-500 hover:text-red-400 rounded-lg"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Search & Muscle Filters */}
                <div className="space-y-2.5 pt-2 border-t border-white/[0.06]">
                  <search>
                    <label htmlFor="exercise-library-search" className="block text-xs font-semibold text-zinc-300 mb-1.5">
                      Exercise Library ({filteredLibrary.length})
                    </label>
                    <div className="relative">
                      <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="exercise-library-search"
                        type="search"
                        placeholder="Search bench press, squats, rowing..."
                        value={exerciseSearch}
                        onChange={(e) => setExerciseSearch(e.target.value)}
                        className="w-full min-h-[44px] pl-9 pr-3 py-2 text-base sm:text-xs bg-[#18181E] text-white placeholder:text-zinc-500 border border-white/10 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-600"
                      />
                    </div>
                  </search>

                  <div className="flex flex-wrap gap-1.5">
                    {MUSCLE_FILTERS.map((mf) => (
                      <button
                        key={mf}
                        type="button"
                        onClick={() => setMuscleFilter(mf)}
                        className={`min-h-[30px] px-2.5 py-1 text-[11px] font-semibold rounded-xl border transition-colors ${
                          muscleFilter === mf
                            ? 'bg-red-600 text-white border-red-500'
                            : 'bg-[#18181E] text-zinc-300 border-white/10 hover:border-white/25'
                        }`}
                      >
                        {mf}
                      </button>
                    ))}
                  </div>

                  {/* Visual Exercise Grid with Artwork */}
                  <div className="max-h-[440px] overflow-y-auto grid grid-cols-2 gap-2.5 pr-0.5">
                    {filteredLibrary.map((ex) => {
                      const isCardio = ex.category === 'cardio' || ex.category === 'hiit';
                      return (
                        <article
                          key={ex.id}
                          className="bg-[#18181E] border border-white/[0.08] rounded-2xl overflow-hidden flex flex-col justify-between"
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
                                  ? `${ex.defaultDurationMin ?? 20} min · MET ${ex.met}`
                                  : `${ex.defaultSets}×${ex.defaultReps} · ${ex.defaultWeightKg}kg`}
                              </p>
                            </div>
                            <footer>
                              <button
                                type="button"
                                onClick={() => handleAddExerciseToSession(ex, true)}
                                className="w-full min-h-[36px] px-2.5 py-1.5 text-[11px] font-bold bg-red-600 hover:bg-red-500 text-white rounded-xl flex items-center justify-center gap-1 transition-colors"
                              >
                                <Plus className="w-3.5 h-3.5" />
                                Add Today
                              </button>
                            </footer>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* MODE 2: MANUAL ADD */}
            {addMode === 'manual' && (
              <form onSubmit={handleManualAddExercise} className="space-y-3" noValidate>
                <div>
                  <h3 className="text-sm font-bold text-white">Manual Exercise Entry</h3>
                  <p className="text-[11px] text-zinc-400 mt-0.5">
                    Add any exercise, sets, reps &amp; weight — AI calculates burned calories automatically
                  </p>
                </div>

                <div>
                  <label htmlFor="manual-ex-name" className="block text-[11px] font-medium text-zinc-300 mb-1">
                    Exercise Name *
                  </label>
                  <input
                    id="manual-ex-name"
                    type="text"
                    required
                    placeholder="e.g. Smith Machine Incline Press"
                    value={manualName}
                    onChange={(e) => {
                      setManualName(e.target.value);
                      setManualError(null);
                    }}
                    className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm bg-[#18181E] text-white border border-white/10 rounded-xl"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label htmlFor="manual-ex-muscle" className="block text-[11px] font-medium text-zinc-300 mb-1">
                      Muscle Group
                    </label>
                    <select
                      id="manual-ex-muscle"
                      value={manualMuscle}
                      onChange={(e) => setManualMuscle(e.target.value)}
                      className="w-full min-h-[44px] px-2.5 py-2 text-sm bg-[#18181E] text-white border border-white/10 rounded-xl"
                    >
                      <option value="Chest">Chest</option>
                      <option value="Back">Back</option>
                      <option value="Shoulders">Shoulders</option>
                      <option value="Biceps">Biceps</option>
                      <option value="Triceps">Triceps</option>
                      <option value="Quads & Glutes">Quads &amp; Glutes</option>
                      <option value="Hamstrings">Hamstrings</option>
                      <option value="Calves">Calves</option>
                      <option value="Core">Core</option>
                      <option value="Cardio">Cardio</option>
                      <option value="Full Body">Full Body</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="manual-ex-cat" className="block text-[11px] font-medium text-zinc-300 mb-1">
                      Category
                    </label>
                    <select
                      id="manual-ex-cat"
                      value={manualCategory}
                      onChange={(e) => setManualCategory(e.target.value as ExerciseCategory)}
                      className="w-full min-h-[44px] px-2.5 py-2 text-sm bg-[#18181E] text-white border border-white/10 rounded-xl"
                    >
                      <option value="strength">Strength</option>
                      <option value="cardio">Cardio</option>
                      <option value="core">Core</option>
                      <option value="hiit">HIIT</option>
                    </select>
                  </div>
                </div>

                {manualCategory === 'cardio' || manualCategory === 'hiit' ? (
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label htmlFor="manual-ex-dur" className="block text-[11px] font-medium text-zinc-300 mb-1">
                        Duration (min)
                      </label>
                      <input
                        id="manual-ex-dur"
                        type="number"
                        min="1"
                        step="1"
                        value={manualDurationStr}
                        onChange={(e) => setManualDurationStr(e.target.value)}
                        className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm font-mono bg-[#18181E] text-white border border-white/10 rounded-xl"
                      />
                    </div>
                    <div>
                      <label htmlFor="manual-ex-met-cardio" className="block text-[11px] font-medium text-zinc-300 mb-1">
                        Intensity MET
                      </label>
                      <input
                        id="manual-ex-met-cardio"
                        type="number"
                        min="2"
                        max="20"
                        step="0.5"
                        value={manualMetStr}
                        onChange={(e) => setManualMetStr(e.target.value)}
                        className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm font-mono bg-[#18181E] text-white border border-white/10 rounded-xl"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label htmlFor="manual-ex-sets" className="block text-[11px] font-medium text-zinc-300 mb-1">
                        Sets
                      </label>
                      <input
                        id="manual-ex-sets"
                        type="number"
                        min="1"
                        max="20"
                        value={manualSetsStr}
                        onChange={(e) => setManualSetsStr(e.target.value)}
                        className="w-full min-h-[44px] px-2.5 py-2 text-base sm:text-sm font-mono bg-[#18181E] text-white border border-white/10 rounded-xl"
                      />
                    </div>
                    <div>
                      <label htmlFor="manual-ex-reps" className="block text-[11px] font-medium text-zinc-300 mb-1">
                        Reps / Set
                      </label>
                      <input
                        id="manual-ex-reps"
                        type="number"
                        min="1"
                        max="500"
                        value={manualRepsStr}
                        onChange={(e) => setManualRepsStr(e.target.value)}
                        className="w-full min-h-[44px] px-2.5 py-2 text-base sm:text-sm font-mono bg-[#18181E] text-white border border-white/10 rounded-xl"
                      />
                    </div>
                    <div>
                      <label htmlFor="manual-ex-weight" className="block text-[11px] font-medium text-zinc-300 mb-1">
                        Weight (kg)
                      </label>
                      <input
                        id="manual-ex-weight"
                        type="number"
                        min="0"
                        step="2.5"
                        value={manualWeightStr}
                        onChange={(e) => setManualWeightStr(e.target.value)}
                        className="w-full min-h-[44px] px-2.5 py-2 text-base sm:text-sm font-mono bg-[#18181E] text-white border border-white/10 rounded-xl"
                      />
                    </div>
                  </div>
                )}

                <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={manualSaveLibrary}
                    onChange={(e) => setManualSaveLibrary(e.target.checked)}
                    className="w-4 h-4 accent-red-600 rounded"
                  />
                  <span>Also save to my custom exercise library</span>
                </label>

                {manualError && (
                  <p role="alert" className="text-xs text-red-400">
                    {manualError}
                  </p>
                )}

                <button
                  type="submit"
                  className="w-full min-h-[48px] px-4 py-2.5 text-sm font-bold bg-red-600 hover:bg-red-500 text-white rounded-2xl flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  Add &amp; Analyze Burn with AI
                </button>
              </form>
            )}

            {/* MODE 3: AI FIND & FULL DAY WORKOUT GENERATOR */}
            {addMode === 'ai' && (
              <div className="space-y-3.5">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-white">AI Exercise Finder &amp; Builder</h3>
                    {aiSearchMeta && (
                      <span className="text-[10px] font-mono text-zinc-400">{aiSearchMeta}</span>
                    )}
                  </div>
                  <p className="text-[11px] text-zinc-400 mt-0.5">
                    Search any exercise in the world or let AI build today&apos;s entire workout split
                  </p>
                </div>

                <search>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleAISearchOrBuild('find');
                    }}
                    className="space-y-2.5"
                  >
                    <label htmlFor="ai-workout-search" className="sr-only">
                      Search exercise or describe workout
                    </label>
                    <div className="relative">
                      <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="ai-workout-search"
                        type="search"
                        placeholder="e.g. Cable Pec Fly, Boxing 30 min, Push workout"
                        value={aiQuery}
                        onChange={(e) => {
                          setAiQuery(e.target.value);
                          setAiError(null);
                        }}
                        className="w-full min-h-[46px] pl-9 pr-3 py-2 text-base sm:text-xs bg-[#18181E] text-white placeholder:text-zinc-500 border border-white/10 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-600"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="submit"
                        disabled={aiLoading}
                        className="min-h-[44px] px-3 py-2 text-xs font-bold bg-red-600 hover:bg-red-500 text-white rounded-xl disabled:opacity-50 flex items-center justify-center gap-1.5"
                      >
                        {aiLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                        AI Find Exercise
                      </button>
                      <button
                        type="button"
                        disabled={aiLoading}
                        onClick={() => void handleAISearchOrBuild('generate')}
                        className="min-h-[44px] px-3 py-2 text-xs font-bold bg-[#18181E] hover:bg-zinc-800 border border-red-500/40 text-white rounded-xl disabled:opacity-50 flex items-center justify-center gap-1.5"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-red-400" />
                        AI Build Workout
                      </button>
                    </div>
                  </form>
                </search>

                {/* Quick AI Suggestions */}
                <div className="flex flex-wrap gap-1.5">
                  {AI_QUICK_SEARCHES.map((suggestion) => (
                    <button
                      key={suggestion}
                      type="button"
                      onClick={() =>
                        void handleAISearchOrBuild(
                          suggestion.includes('min') || suggestion.includes('Pull') ? 'generate' : 'find',
                          suggestion
                        )
                      }
                      className="px-2.5 py-1 text-[10.5px] font-medium rounded-xl bg-[#18181E] border border-white/10 text-zinc-300 hover:border-red-500/40 hover:text-white"
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>

                {aiError && (
                  <p role="alert" className="text-xs text-red-300 bg-red-950/40 border border-red-500/35 rounded-xl px-3 py-2">
                    {aiError}
                  </p>
                )}

                {/* AI Found Exercises Results */}
                {aiFoundExercises.length > 0 && (
                  <div className="space-y-2.5 pt-1">
                    <p className="text-[11px] font-semibold text-red-400 uppercase tracking-wider">
                      AI Search Matches ({aiFoundExercises.length})
                    </p>
                    <div className="space-y-2 max-h-96 overflow-y-auto pr-0.5">
                      {aiFoundExercises.map((ex) => {
                        const isCardio = ex.category === 'cardio' || ex.category === 'hiit';
                        return (
                          <article
                            key={ex.id}
                            className="p-2.5 rounded-2xl bg-[#18181E] border border-white/10 flex items-center gap-2.5"
                          >
                            <img
                              src={getExerciseImageUrl(ex)}
                              alt={ex.name}
                              className="w-16 h-12 rounded-xl object-cover shrink-0 bg-[#09090B]"
                            />
                            <div className="min-w-0 flex-1">
                              <h4 className="text-xs font-bold text-white truncate">{ex.name}</h4>
                              <p className="text-[10.5px] font-mono text-zinc-400 truncate">
                                {ex.muscleGroup} ·{' '}
                                {isCardio
                                  ? `${ex.defaultDurationMin ?? 20} min`
                                  : `${ex.defaultSets}×${ex.defaultReps} · ${ex.defaultWeightKg}kg`}{' '}
                                · MET {ex.met}
                              </p>
                              {ex.formTip && (
                                <p className="text-[10px] text-zinc-400 truncate mt-0.5">{ex.formTip}</p>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => handleAddExerciseToSession(ex, true)}
                              className="min-h-[38px] px-3 py-1.5 text-xs font-bold bg-red-600 hover:bg-red-500 text-white rounded-xl shrink-0"
                            >
                              + Add
                            </button>
                          </article>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* AI Built Full Workout Plan */}
                {aiGeneratedPlan && (
                  <div className="p-3.5 rounded-2xl bg-red-600/10 border border-red-500/35 space-y-3">
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-red-300 font-semibold">
                        AI Generated Session
                      </p>
                      <h4 className="text-sm font-bold text-white">{aiGeneratedPlan.routineName}</h4>
                      <p className="text-[11px] text-zinc-400">
                        {aiGeneratedPlan.exercises.length} exercises · {aiGeneratedPlan.focus}
                      </p>
                    </div>

                    <div className="space-y-1.5 max-h-60 overflow-y-auto">
                      {aiGeneratedPlan.exercises.map((ex) => (
                        <div
                          key={ex.id}
                          className="p-2 rounded-xl bg-[#09090B] border border-white/10 flex items-center gap-2.5"
                        >
                          <img
                            src={getExerciseImageUrl(ex)}
                            alt={ex.name}
                            className="w-12 h-9 rounded-lg object-cover shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold text-white truncate">{ex.name}</p>
                            <p className="text-[10px] font-mono text-zinc-400">
                              {ex.category === 'cardio' || ex.category === 'hiit'
                                ? `${ex.defaultDurationMin ?? 15} min`
                                : `${ex.defaultSets}×${ex.defaultReps} · ${ex.defaultWeightKg}kg`}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={handleLoadAIGeneratedPlan}
                        className="flex-1 min-h-[42px] px-3 py-2 text-xs font-bold bg-red-600 hover:bg-red-500 text-white rounded-xl"
                      >
                        Add to {selectedDate} &amp; Analyze Burn
                      </button>
                      <button
                        type="button"
                        onClick={handleSaveAIGeneratedAsSplit}
                        className="min-h-[42px] px-3 py-2 text-xs font-semibold bg-[#18181E] border border-white/15 text-zinc-200 rounded-xl"
                      >
                        Save Split
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="flex items-start gap-2 text-[11px] text-zinc-400 pt-2 border-t border-white/[0.06]">
              <Flame className="w-3.5 h-3.5 text-red-500 shrink-0 mt-0.5" />
              <span>
                Every added workout is analyzed by AI for calories burned before syncing to your Overview Dashboard.
              </span>
            </div>
          </section>
        </aside>
      </div>

      {/* Native <dialog> Create / Edit Custom Split Modal */}
      <dialog
        ref={splitDialogRef}
        {...({ closedby: 'any' } as Record<string, string>)}
        aria-labelledby="split-dialog-title"
        className="m-auto w-full max-w-2xl bg-[#121216] text-zinc-100 border border-white/10 rounded-3xl p-5 sm:p-6 shadow-2xl"
      >
        <form onSubmit={handleSaveSplitFromDialog} className="space-y-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/[0.08]">
            <h1 id="split-dialog-title" className="text-base sm:text-lg font-bold text-white">
              {splitEditorId ? 'Edit Workout Split' : 'Create Workout Split'}
            </h1>
            <button
              type="button"
              onClick={closeSplitEditor}
              aria-label="Close split editor"
              className="w-9 h-9 rounded-xl bg-[#18181E] border border-white/10 text-zinc-400 hover:text-white flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="split-editor-name" className="block text-xs text-zinc-400 mb-1">
                Split Name *
              </label>
              <input
                id="split-editor-name"
                type="text"
                required
                placeholder="e.g. Chest & Arms Hypertrophy"
                value={splitEditorName}
                onChange={(e) => setSplitEditorName(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm bg-[#18181E] text-white border border-white/10 rounded-xl"
              />
            </div>
            <div>
              <label htmlFor="split-editor-focus" className="block text-xs text-zinc-400 mb-1">
                Target Focus
              </label>
              <input
                id="split-editor-focus"
                type="text"
                placeholder="e.g. Upper Push"
                value={splitEditorFocus}
                onChange={(e) => setSplitEditorFocus(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm bg-[#18181E] text-white border border-white/10 rounded-xl"
              />
            </div>
          </div>

          {/* Selected Exercises in Split */}
          <div className="space-y-2">
            <p className="text-xs font-semibold text-zinc-300">
              Exercises in Split ({splitEditorExercises.length})
            </p>
            {splitEditorExercises.length === 0 ? (
              <p className="text-xs text-zinc-500 p-3 rounded-xl bg-[#18181E] border border-dashed border-white/10">
                Tap exercises below to include them in this split.
              </p>
            ) : (
              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {splitEditorExercises.map((ex, idx) => (
                  <div
                    key={`${ex.exerciseId}-${idx}`}
                    className="p-2.5 rounded-xl bg-[#18181E] border border-white/10 flex flex-wrap items-center gap-2"
                  >
                    <span className="text-xs font-semibold text-white flex-1 min-w-[130px] truncate">
                      {ex.name}
                    </span>
                    <div className="flex items-center gap-1.5 text-xs">
                      <label className="text-[10px] text-zinc-400">
                        Sets
                        <input
                          type="number"
                          min="1"
                          max="15"
                          value={ex.targetSets}
                          onChange={(e) =>
                            setSplitEditorExercises((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? { ...item, targetSets: Math.max(1, Number(e.target.value) || 1) }
                                  : item
                              )
                            )
                          }
                          className="ml-1 w-12 px-1.5 py-1 bg-[#09090B] text-white font-mono rounded-lg border border-white/10"
                        />
                      </label>
                      <label className="text-[10px] text-zinc-400">
                        Reps
                        <input
                          type="number"
                          min="1"
                          max="200"
                          value={ex.targetReps}
                          onChange={(e) =>
                            setSplitEditorExercises((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? { ...item, targetReps: Math.max(1, Number(e.target.value) || 1) }
                                  : item
                              )
                            )
                          }
                          className="ml-1 w-12 px-1.5 py-1 bg-[#09090B] text-white font-mono rounded-lg border border-white/10"
                        />
                      </label>
                      <label className="text-[10px] text-zinc-400">
                        kg
                        <input
                          type="number"
                          min="0"
                          step="2.5"
                          value={ex.targetWeightKg}
                          onChange={(e) =>
                            setSplitEditorExercises((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? { ...item, targetWeightKg: Math.max(0, Number(e.target.value) || 0) }
                                  : item
                              )
                            )
                          }
                          className="ml-1 w-14 px-1.5 py-1 bg-[#09090B] text-white font-mono rounded-lg border border-white/10"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          setSplitEditorExercises((prev) => prev.filter((_, i) => i !== idx))
                        }
                        aria-label={`Remove ${ex.name} from split`}
                        className="p-1 text-zinc-500 hover:text-red-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Add Exercises to Split Picker */}
          <div className="space-y-2 pt-2 border-t border-white/[0.08]">
            <label htmlFor="split-picker-search" className="block text-xs font-semibold text-zinc-300">
              Add Exercises to Split
            </label>
            <input
              id="split-picker-search"
              type="search"
              placeholder="Filter library..."
              value={splitPickerSearch}
              onChange={(e) => setSplitPickerSearch(e.target.value)}
              className="w-full min-h-[40px] px-3 py-1.5 text-sm bg-[#18181E] text-white border border-white/10 rounded-xl"
            />
            <div className="max-h-36 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {splitDialogCatalog.map((ex) => (
                <button
                  key={ex.id}
                  type="button"
                  onClick={() =>
                    setSplitEditorExercises((prev) => [
                      ...prev,
                      {
                        exerciseId: ex.id,
                        name: ex.name,
                        muscleGroup: ex.muscleGroup,
                        category: ex.category,
                        met: ex.met,
                        targetSets: ex.defaultSets,
                        targetReps: ex.defaultReps,
                        targetWeightKg: ex.defaultWeightKg,
                        targetDurationMin: ex.defaultDurationMin,
                      },
                    ])
                  }
                  className="px-2.5 py-2 text-left text-xs bg-[#18181E] hover:bg-red-600/20 border border-white/10 rounded-xl flex items-center justify-between gap-2"
                >
                  <span className="truncate text-white font-medium">{ex.name}</span>
                  <Plus className="w-3.5 h-3.5 text-red-400 shrink-0" />
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2 pt-2">
            <button
              type="button"
              onClick={closeSplitEditor}
              className="flex-1 min-h-[44px] px-4 py-2 text-sm font-semibold bg-[#18181E] border border-white/10 text-zinc-300 rounded-xl"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!splitEditorName.trim() || splitEditorExercises.length === 0}
              className="flex-1 min-h-[44px] px-4 py-2 text-sm font-bold bg-red-600 hover:bg-red-500 text-white rounded-xl disabled:opacity-40"
            >
              Save Split ({splitEditorExercises.length} ex)
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
};
