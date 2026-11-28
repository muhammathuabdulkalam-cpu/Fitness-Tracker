import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  BookmarkCheck,
  BookmarkPlus,
  CalendarDays,
  Check,
  Clock,
  Dumbbell,
  Edit3,
  Flame,
  Layers,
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

type MusclePlaybooks = Record<CanonicalMuscleKey, string[]>;

const PLAYBOOK_STORAGE_KEY = 'afzyfit_muscle_playbooks_v1';
const CYCLE_STORAGE_KEY = 'afzyfit_split_cycle_v1';

const DEFAULT_MUSCLE_PLAYBOOKS: MusclePlaybooks = {
  chest: ['barbell-bench', 'incline-db-press', 'cable-chest-fly', 'pushups'],
  back: ['deadlift', 'lat-pulldown', 'barbell-row', 'seated-cable-row'],
  shoulders: ['overhead-press', 'db-shoulder-press', 'lateral-raises', 'face-pulls'],
  arms: ['bicep-curls', 'hammer-curls', 'tricep-pushdown', 'skull-crushers'],
  legs: ['barbell-squat', 'leg-press', 'romanian-deadlift', 'calf-raises'],
  core: ['hanging-leg-raise', 'cable-crunch', 'plank-hold'],
  cardio: ['treadmill-incline', 'kettlebell-swings', 'hiit-circuit'],
};

const CYCLE_PRESETS: Array<{
  id: string;
  label: string;
  steps: string[]; // 'muscle:chest' | routineId
}> = [
  {
    id: 'muscle-5',
    label: 'Muscle Split (Chest → Back → Shoulders → Arms → Legs)',
    steps: ['muscle:chest', 'muscle:back', 'muscle:shoulders', 'muscle:arms', 'muscle:legs'],
  },
  {
    id: 'ppl',
    label: 'Push → Pull → Legs',
    steps: ['routine-push', 'routine-pull', 'routine-legs'],
  },
  {
    id: 'upper-lower',
    label: 'Upper → Lower → Conditioning',
    steps: ['routine-upper', 'routine-legs', 'routine-fullbody'],
  },
];

const AI_QUICK_SEARCHES = [
  'Cable Lateral Raise',
  'Incline Smith Machine Press',
  '45 min Chest & Triceps',
  'Full Body HIIT Fat Burn',
  'Back & Biceps Dumbbell',
  'StairMaster & Core Finisher',
];

function diffDaysISO(fromISO: string, toISO: string): number {
  const [y1, m1, d1] = fromISO.split('-').map(Number);
  const [y2, m2, d2] = toISO.split('-').map(Number);
  const a = new Date(y1 || 2026, (m1 || 1) - 1, d1 || 1).getTime();
  const b = new Date(y2 || 2026, (m2 || 1) - 1, d2 || 1).getTime();
  return Math.round((b - a) / 86400000);
}

function formatDaysAgo(days: number): string {
  if (days <= 0) return 'Today';
  if (days === 1) return '1d ago';
  return `${days}d ago`;
}

function sanitizeCategory(raw: unknown): ExerciseCategory {
  if (raw === 'cardio' || raw === 'core' || raw === 'hiit') return raw;
  return 'strength';
}

function buildSessionTitleFromExercises(exercises: WorkoutExerciseLog[], fallback = 'Custom Gym Session'): string {
  if (exercises.length === 0) return fallback;
  const labels = Array.from(
    new Set(exercises.map((ex) => getMuscleTheme(ex.muscleGroup, ex.category).shortLabel))
  );
  if (labels.length === 0) return fallback;
  if (labels.length <= 3) return `${labels.join(' + ')} Session`;
  return `${labels.slice(0, 2).join(' + ')} +${labels.length - 2} More`;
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

  // Per-muscle customizable exercise playbooks (independent of calendar weekdays)
  const [musclePlaybooks, setMusclePlaybooks] = useState<MusclePlaybooks>(() => {
    try {
      const saved = localStorage.getItem(PLAYBOOK_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<MusclePlaybooks>;
        return { ...DEFAULT_MUSCLE_PLAYBOOKS, ...parsed };
      }
    } catch {
      // Ignore storage failures safely
    }
    return DEFAULT_MUSCLE_PLAYBOOKS;
  });

  useEffect(() => {
    try {
      localStorage.setItem(PLAYBOOK_STORAGE_KEY, JSON.stringify(musclePlaybooks));
    } catch {
      // Ignore storage failures safely
    }
  }, [musclePlaybooks]);

  // Gap-proof Split Cycle (continues smoothly after any rest days)
  const [splitCycleSteps, setSplitCycleSteps] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(CYCLE_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as unknown;
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.filter((x): x is string => typeof x === 'string');
        }
      }
    } catch {
      // Ignore storage failures safely
    }
    return CYCLE_PRESETS[0].steps;
  });

  useEffect(() => {
    try {
      localStorage.setItem(CYCLE_STORAGE_KEY, JSON.stringify(splitCycleSteps));
    } catch {
      // Ignore storage failures safely
    }
  }, [splitCycleSteps]);

  // UI tabs & filters
  const [addMode, setAddMode] = useState<'choose' | 'manual' | 'ai'>('choose');
  const [selectedMuscleFilter, setSelectedMuscleFilter] = useState<CanonicalMuscleKey | 'all'>('chest');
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
  const [manualSaveToPlaybook, setManualSaveToPlaybook] = useState(true);
  const [manualError, setManualError] = useState<string | null>(null);

  // AI Find & Builder state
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

  // Routine Save & Native <dialog> Split Editor
  const [newRoutineName, setNewRoutineName] = useState('');
  const [showSaveRoutineInput, setShowSaveRoutineInput] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const splitDialogRef = useRef<HTMLDialogElement | null>(null);
  const [splitEditorId, setSplitEditorId] = useState<string | null>(null);
  const [splitEditorName, setSplitEditorName] = useState('');
  const [splitEditorFocus, setSplitEditorFocus] = useState('');
  const [splitEditorExercises, setSplitEditorExercises] = useState<WorkoutRoutine['exercises']>([]);
  const [splitPickerSearch, setSplitPickerSearch] = useState('');

  // Rest Timer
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

  // Per-muscle breakdown for selectedDate
  const todayMuscleBreakdown = useMemo(() => {
    const map = new Map<
      CanonicalMuscleKey,
      { exercises: number; sets: number; reps: number; volumeKg: number; caloriesBurned: number }
    >();
    for (const ex of activeWorkout.exercises) {
      const mKey = resolveMuscleKey(ex.muscleGroup, ex.category);
      const stats = calculateExerciseCalories(ex, profile.currentWeightKg);
      const prev = map.get(mKey) ?? {
        exercises: 0,
        sets: 0,
        reps: 0,
        volumeKg: 0,
        caloriesBurned: 0,
      };
      map.set(mKey, {
        exercises: prev.exercises + 1,
        sets: prev.sets + stats.completedSets,
        reps: prev.reps + stats.totalReps,
        volumeKg: prev.volumeKg + stats.volumeKg,
        caloriesBurned: prev.caloriesBurned + stats.caloriesBurned,
      });
    }
    return Array.from(map.entries()).map(([key, stats]) => ({
      key,
      theme: MUSCLE_THEMES[key],
      ...stats,
    }));
  }, [activeWorkout.exercises, profile.currentWeightKg]);

  // Scan actual logged workout history (handles rest days/gaps gracefully)
  const historyInsights = useMemo(() => {
    const entries = Object.values(workoutsByDate)
      .filter((w) => w.exercises.length > 0 && w.date <= selectedDate)
      .sort((a, b) => b.date.localeCompare(a.date));

    const previousSessions = entries.filter((w) => w.date < selectedDate);
    const lastSession = previousSessions[0] ?? null;
    const daysSinceLastSession = lastSession ? diffDaysISO(lastSession.date, selectedDate) : null;

    // Last trained date per canonical muscle (including today or prior)
    const lastTrainedByMuscle: Partial<Record<CanonicalMuscleKey, { date: string; daysAgo: number; sets: number; reps: number }>> = {};
    for (const w of entries) {
      for (const ex of w.exercises) {
        const mKey = resolveMuscleKey(ex.muscleGroup, ex.category);
        if (!lastTrainedByMuscle[mKey]) {
          const stats = calculateExerciseCalories(ex, profile.currentWeightKg);
          if (stats.completedSets > 0 || w.exercises.length > 0) {
            lastTrainedByMuscle[mKey] = {
              date: w.date,
              daysAgo: diffDaysISO(w.date, selectedDate),
              sets: stats.completedSets,
              reps: stats.totalReps,
            };
          }
        }
      }
    }

    // Determine "Up Next" step in split cycle from last session (ignores rest gaps!)
    let nextStepId = splitCycleSteps[0] || 'muscle:chest';
    if (lastSession && splitCycleSteps.length > 0) {
      const lastMuscles = new Set(
        lastSession.exercises.map((ex) => resolveMuscleKey(ex.muscleGroup, ex.category))
      );
      const matchedIdx = splitCycleSteps.findIndex((stepId) => {
        if (stepId.startsWith('muscle:')) {
          return lastMuscles.has(stepId.replace('muscle:', '') as CanonicalMuscleKey);
        }
        const rt = routines.find((r) => r.id === stepId);
        if (!rt) return false;
        return lastSession.routineName.toLowerCase().includes(rt.name.split('—')[0].trim().toLowerCase());
      });
      if (matchedIdx !== -1) {
        nextStepId = splitCycleSteps[(matchedIdx + 1) % splitCycleSteps.length];
      }
    }

    const recentSessionsSummary = entries.slice(0, 6).map((w, idx) => {
      const nextOlder = entries[idx + 1];
      const gapDays = nextOlder ? Math.max(0, diffDaysISO(nextOlder.date, w.date) - 1) : 0;
      const wTotals = calculateWorkoutTotals(w.exercises, profile.currentWeightKg);
      const muscles = Array.from(
        new Set(w.exercises.map((ex) => resolveMuscleKey(ex.muscleGroup, ex.category)))
      );
      return {
        date: w.date,
        routineName: w.routineName,
        exerciseCount: w.exercises.length,
        completedSets: wTotals.completedSets,
        totalReps: wTotals.totalReps,
        caloriesBurned: wTotals.caloriesBurned,
        muscles,
        gapDaysAfterPrev: gapDays,
      };
    });

    return {
      lastSession,
      daysSinceLastSession,
      lastTrainedByMuscle,
      nextStepId,
      recentSessionsSummary,
    };
  }, [workoutsByDate, selectedDate, splitCycleSteps, routines, profile.currentWeightKg]);

  const exerciseById = useMemo(
    () => new Map(allExercises.map((ex) => [ex.id, ex])),
    [allExercises]
  );

  // Exercises currently configured in each muscle's playbook
  const exercisesForMusclePlaybook = useCallback(
    (mKey: CanonicalMuscleKey): ExerciseTemplate[] => {
      const ids = musclePlaybooks[mKey] ?? [];
      return ids.map((id) => exerciseById.get(id)).filter((x): x is ExerciseTemplate => Boolean(x));
    },
    [musclePlaybooks, exerciseById]
  );

  const filteredLibrary = useMemo(() => {
    const q = exerciseSearch.trim().toLowerCase();
    return allExercises.filter((ex) => {
      if (selectedMuscleFilter !== 'all') {
        const mKey = resolveMuscleKey(ex.muscleGroup, ex.category);
        if (mKey !== selectedMuscleFilter) return false;
      }
      if (!q) return true;
      return (
        ex.name.toLowerCase().includes(q) ||
        ex.muscleGroup.toLowerCase().includes(q) ||
        ex.category.toLowerCase().includes(q)
      );
    });
  }, [allExercises, selectedMuscleFilter, exerciseSearch]);

  // Trigger AI Calorie Burn Analysis for completed sets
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
    }, 600);

    return () => window.clearTimeout(timer);
  }, [pendingCompletedExercises, runAIBurnAnalysis]);

  const makeLoggedExercise = (template: ExerciseTemplate, markCompleted = true): WorkoutExerciseLog => ({
    id: `wk-ex-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    exerciseId: template.id,
    name: template.name,
    muscleGroup: template.muscleGroup,
    category: template.category,
    met: template.met,
    imageUrl: getExerciseImageUrl(template),
    sets: Array.from({ length: Math.max(1, template.defaultSets) }, (_, i) => ({
      id: `set-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 4)}`,
      reps: template.defaultReps,
      weightKg: template.defaultWeightKg,
      durationMin: template.defaultDurationMin,
      completed: markCompleted,
    })),
    aiBurnStatus: markCompleted ? 'pending' : undefined,
  });

  // Appends exercises cleanly so switching muscles or combining splits never wipes prior exercises
  const appendExercisesToToday = (
    templates: ExerciseTemplate[],
    markCompleted = true,
    explicitTitle?: string
  ) => {
    if (templates.length === 0) return;
    const added = templates.map((t) => makeLoggedExercise(t, markCompleted));
    const merged = [...activeWorkout.exercises, ...added];
    const nextTitle =
      explicitTitle && activeWorkout.exercises.length === 0
        ? explicitTitle
        : buildSessionTitleFromExercises(merged, activeWorkout.routineName);
    updateWorkout({
      date: selectedDate,
      routineName: nextTitle,
      exercises: merged,
      notes: activeWorkout.notes,
    });
  };

  const handleLoadRoutine = (routine: WorkoutRoutine, replaceExisting = false, markCompleted = true) => {
    const newExercises: WorkoutExerciseLog[] = routine.exercises.map((ex, idx) => ({
      id: `wk-ex-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 4)}`,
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

    const finalExercises = replaceExisting ? newExercises : [...activeWorkout.exercises, ...newExercises];
    const finalName =
      replaceExisting || activeWorkout.exercises.length === 0
        ? routine.name
        : buildSessionTitleFromExercises(finalExercises, routine.name);

    updateWorkout({
      date: selectedDate,
      routineName: finalName,
      exercises: finalExercises,
      notes: activeWorkout.notes,
    });
    showToast(`Added "${routine.name}" — AI analyzing burned calories...`);
  };

  const handleAddMusclePlaybookToToday = (mKey: CanonicalMuscleKey) => {
    const list = exercisesForMusclePlaybook(mKey);
    const theme = MUSCLE_THEMES[mKey];
    if (list.length === 0) {
      setSelectedMuscleFilter(mKey);
      setAddMode('choose');
      showToast(`No saved exercises in ${theme.label} playbook yet — pick exercises below.`);
      return;
    }
    appendExercisesToToday(list, true, `${theme.label} Workout`);
    showToast(`Added ${list.length} ${theme.shortLabel} exercises — AI analyzing burned calories...`);
  };

  const handleToggleExerciseInMusclePlaybook = (mKey: CanonicalMuscleKey, exerciseId: string) => {
    setMusclePlaybooks((prev) => {
      const current = prev[mKey] ?? [];
      const exists = current.includes(exerciseId);
      const updated = exists ? current.filter((id) => id !== exerciseId) : [...current, exerciseId];
      return { ...prev, [mKey]: updated };
    });
  };

  const handleRunUpNextStep = () => {
    const stepId = historyInsights.nextStepId;
    if (stepId.startsWith('muscle:')) {
      const mKey = stepId.replace('muscle:', '') as CanonicalMuscleKey;
      handleAddMusclePlaybookToToday(mKey);
      return;
    }
    const rt = routines.find((r) => r.id === stepId);
    if (rt) {
      handleLoadRoutine(rt, activeWorkout.exercises.length === 0, true);
    }
  };

  const describeStepId = (stepId: string): { label: string; themeKey: CanonicalMuscleKey } => {
    if (stepId.startsWith('muscle:')) {
      const mKey = stepId.replace('muscle:', '') as CanonicalMuscleKey;
      return {
        label: `${MUSCLE_THEMES[mKey]?.label || mKey} Day`,
        themeKey: mKey,
      };
    }
    const rt = routines.find((r) => r.id === stepId);
    if (!rt) return { label: 'Custom Split', themeKey: 'chest' };
    const firstEx = rt.exercises[0];
    return {
      label: rt.name.split('—')[0].trim(),
      themeKey: firstEx ? resolveMuscleKey(firstEx.muscleGroup, firstEx.category) : 'chest',
    };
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

    if (manualSaveToPlaybook) {
      onAddCustomExercise(tmpl);
      const mKey = resolveMuscleKey(manualMuscle, manualCategory);
      setMusclePlaybooks((prev) => ({
        ...prev,
        [mKey]: [...(prev[mKey] ?? []), tmpl.id],
      }));
    }
    appendExercisesToToday([tmpl], true);
    setManualName('');
    showToast(`Added ${trimmed} — AI analyzing burned calories...`);
  };

  const handleAISearchOrBuild = async (mode: 'find' | 'generate', overrideQuery?: string) => {
    const q = (overrideQuery ?? aiQuery).trim();
    if (!q) {
      setAiError('Type an exercise or workout goal first (e.g. "Cable Lateral Raise" or "Chest & Triceps").');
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
        setAiError('AI could not find matching exercises. Try a different description.');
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
    showToast(`Saved AI split "${routine.name}" to Your Workout Splits.`);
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
      setSplitEditorFocus('Custom Split');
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
    const remaining = activeWorkout.exercises.filter((ex) => ex.id !== exId);
    updateWorkout({
      ...activeWorkout,
      routineName: buildSessionTitleFromExercises(remaining, 'Custom Gym Session'),
      exercises: remaining,
    });
  };

  const handleMarkAllDone = () => {
    const nextExercises = activeWorkout.exercises.map((ex) => ({
      ...ex,
      sets: ex.sets.map((s) => ({ ...s, completed: true })),
      aiBurnStatus: 'pending' as const,
    }));
    updateWorkout({ ...activeWorkout, exercises: nextExercises });
    showToast('Marked all sets done — AI analyzing burned calories...');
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

  const upNextInfo = describeStepId(historyInsights.nextStepId);
  const upNextTheme = MUSCLE_THEMES[upNextInfo.themeKey];

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* 1. Top Session KPI Header & AI Burn Gate */}
      <section className="bg-[#121216] border border-white/[0.08] rounded-3xl p-4 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 pb-4 border-b border-white/[0.06]">
          <div className="min-w-0">
            <p className="text-xs text-zinc-400">
              {selectedDate} · {profile.currentWeightKg} kg
              {historyInsights.daysSinceLastSession !== null
                ? historyInsights.daysSinceLastSession === 1
                  ? ' · Trained yesterday'
                  : ` · Last workout ${historyInsights.daysSinceLastSession} days ago`
                : ' · Flexible split tracking'}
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
              placeholder="Name your split (e.g. Chest & Shoulders)"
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

        {/* Today's Per-Muscle Color-Coded Progress Breakdown */}
        {todayMuscleBreakdown.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {todayMuscleBreakdown.map((m) => (
              <div
                key={m.key}
                className={`px-3 py-1.5 rounded-xl border text-xs font-mono tabular-nums flex items-center gap-2 ${m.theme.pillClass}`}
              >
                <span className={`w-2 h-2 rounded-full ${m.theme.dotClass}`} />
                <strong className="font-sans font-bold">{m.theme.shortLabel}</strong>
                <span>
                  {m.exercises}ex · {m.sets}s · {m.reps}r · {m.caloriesBurned} kcal
                </span>
              </div>
            ))}
          </div>
        )}

        {/* AI Burned Calories Verification Bar */}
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
                    <strong>AI Analyzing Burned Calories...</strong> Checking MET, volume, and recovery cost before updating your Dashboard.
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
                    <strong>AI Verified: {totals.caloriesBurned} kcal</strong> synced to Daily Burned Calories across Overview &amp; AI Coach.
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

      {/* 2. Gap-Proof Muscle Playbooks & Flexible Split Continuation */}
      <section className="bg-[#121216] border border-white/[0.08] rounded-3xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2.5">
          <div className="flex items-start gap-2.5">
            <Layers className="w-4 h-4 text-red-500 shrink-0 mt-1" />
            <div>
              <h3 className="text-sm sm:text-base font-bold text-white">
                Muscle Playbooks &amp; Gap-Proof Split
              </h3>
              <p className="text-xs text-zinc-400">
                Set workouts per muscle once — follow your split cycle seamlessly across any rest gaps, or add any muscle freely today
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {CYCLE_PRESETS.map((preset) => {
              const isActive = JSON.stringify(preset.steps) === JSON.stringify(splitCycleSteps);
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setSplitCycleSteps(preset.steps);
                    showToast(`Switched cycle to: ${preset.label}`);
                  }}
                  className={`min-h-[32px] px-2.5 py-1 text-[11px] font-semibold rounded-xl border transition-colors ${
                    isActive
                      ? 'bg-red-600 text-white border-red-500'
                      : 'bg-[#18181E] text-zinc-300 border-white/10 hover:border-white/25'
                  }`}
                >
                  {preset.label.split('(')[0].trim()}
                </button>
              );
            })}
          </div>
        </div>

        {/* Smart Continuation Banner (never penalized by rest days / gaps) */}
        <div className={`p-3.5 rounded-2xl border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 ${upNextTheme.cardBgClass}`}>
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`px-2 py-0.5 rounded-lg text-[10px] font-bold uppercase tracking-wider border ${upNextTheme.pillClass}`}>
                Up Next in Your Split
              </span>
              {historyInsights.lastSession && (
                <span className="text-[11px] text-zinc-300">
                  Last gym: <strong className="text-white">{historyInsights.lastSession.routineName}</strong> (
                  {formatDaysAgo(historyInsights.daysSinceLastSession ?? 0)})
                </span>
              )}
            </div>
            <p className="text-sm font-bold text-white flex items-center gap-1.5">
              <span>{upNextInfo.label}</span>
              <ArrowRight className="w-3.5 h-3.5 text-zinc-400" />
              <span className="text-xs font-normal text-zinc-300">
                Picks up cleanly after rest/gaps and syncs to Daily Burned Calories
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={handleRunUpNextStep}
            className="min-h-[42px] px-4 py-2 text-xs font-bold bg-red-600 hover:bg-red-500 text-white rounded-xl whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            Add {upNextInfo.label} to Today
          </button>
        </div>

        {/* Color-Coded Muscle Cards Grid (Just like Food Diary Meal Colors) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
          {MUSCLE_ORDER.map((mKey) => {
            const theme = MUSCLE_THEMES[mKey];
            const configured = exercisesForMusclePlaybook(mKey);
            const lastInfo = historyInsights.lastTrainedByMuscle[mKey];
            const isSelectedInPicker = selectedMuscleFilter === mKey;
            return (
              <article
                key={mKey}
                className={`bg-[#18181E] border border-white/[0.08] border-l-4 ${theme.borderLeftClass} rounded-2xl p-3 flex flex-col justify-between gap-2.5 transition-shadow ${
                  isSelectedInPicker ? 'ring-1 ring-white/25' : ''
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-bold text-white flex items-center gap-1.5">
                      <span className={`w-2 h-2 rounded-full ${theme.dotClass}`} />
                      {theme.shortLabel}
                    </span>
                    <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono border ${theme.pillClass}`}>
                      {configured.length} ex
                    </span>
                  </div>
                  <p className="text-[10.5px] font-mono text-zinc-400 mt-1">
                    {lastInfo ? `Last: ${formatDaysAgo(lastInfo.daysAgo)}` : 'Ready to train'}
                  </p>
                </div>

                <footer className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleAddMusclePlaybookToToday(mKey)}
                    className="flex-1 min-h-[34px] px-2 py-1 text-[11px] font-bold bg-[#09090B] hover:bg-red-600 text-white border border-white/10 hover:border-red-500 rounded-lg transition-colors whitespace-nowrap"
                  >
                    + Add
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedMuscleFilter(mKey);
                      setAddMode('choose');
                    }}
                    aria-label={`Set ${theme.shortLabel} workouts`}
                    title={`Customize ${theme.shortLabel} playbook`}
                    className="min-h-[34px] px-2 py-1 text-[10.5px] font-medium bg-[#09090B] hover:text-white text-zinc-400 border border-white/10 rounded-lg"
                  >
                    Set
                  </button>
                </footer>
              </article>
            );
          })}
        </div>

        {/* Recent Actual Training Sessions & Rest Gaps */}
        {historyInsights.recentSessionsSummary.length > 0 && (
          <div className="pt-2 border-t border-white/[0.06] space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-300">
              <CalendarDays className="w-3.5 h-3.5 text-red-400" />
              <span>Recent Sessions &amp; Rest Gaps</span>
            </div>
            <div className="flex items-stretch gap-2 overflow-x-auto no-scrollbar pb-0.5">
              {historyInsights.recentSessionsSummary.map((sess) => (
                <div
                  key={sess.date}
                  className={`min-w-[175px] shrink-0 p-2.5 rounded-2xl border ${
                    sess.date === selectedDate
                      ? 'bg-red-600/15 border-red-500/45'
                      : 'bg-[#18181E] border-white/[0.07]'
                  } space-y-1`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-mono font-bold text-white">{sess.date}</span>
                    {sess.gapDaysAfterPrev > 0 && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#09090B] text-zinc-400">
                        {sess.gapDaysAfterPrev}d rest before
                      </span>
                    )}
                  </div>
                  <p className="text-xs font-semibold text-zinc-200 truncate">{sess.routineName}</p>
                  <div className="flex items-center justify-between text-[10.5px] font-mono text-zinc-400">
                    <span>
                      {sess.completedSets}s · {sess.totalReps}r
                    </span>
                    <span className="text-red-400 font-bold">{sess.caloriesBurned} kcal</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* 3. Active Session Cards + Muscle / Manual / AI Builder */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-start">
        {/* Left: Today's Color-Coded Logged Exercises */}
        <section className="lg:col-span-7 space-y-4">
          {activeWorkout.exercises.length === 0 ? (
            <div className="bg-[#121216] border border-white/[0.08] rounded-3xl p-8 text-center space-y-2.5">
              <Dumbbell className="w-8 h-8 text-red-500 mx-auto" />
              <h3 className="text-base font-semibold text-white">No exercises logged on {selectedDate}</h3>
              <p className="text-xs text-zinc-400 max-w-md mx-auto">
                Tap any <strong>Muscle Playbook</strong> above (e.g. Chest, Back, Legs), follow <strong>Up Next in Your Split</strong>, log manually, or search any workout with <strong>AI Find</strong>.
              </p>
            </div>
          ) : (
            activeWorkout.exercises.map((ex) => {
              const exStats = calculateExerciseCalories(ex, profile.currentWeightKg);
              const isCardio = ex.category === 'cardio' || ex.category === 'hiit';
              const hasCompleted = ex.sets.some((s) => s.completed);
              const imgSrc = ex.imageUrl || getExerciseImageUrl(ex);
              const theme = getMuscleTheme(ex.muscleGroup, ex.category);

              return (
                <article
                  key={ex.id}
                  className={`bg-[#121216] border border-white/[0.08] border-l-4 ${theme.borderLeftClass} rounded-3xl p-4 sm:p-5 space-y-3.5`}
                >
                  <div className="flex items-start justify-between gap-3 pb-3 border-b border-white/[0.06]">
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={imgSrc}
                        alt={ex.name}
                        className="w-16 h-12 rounded-xl object-cover border border-white/10 shrink-0 bg-[#09090B]"
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h3 className="text-sm sm:text-base font-bold text-white truncate">{ex.name}</h3>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${theme.pillClass}`}>
                            {theme.shortLabel}
                          </span>
                        </div>
                        <p className="text-xs text-zinc-400 font-mono tabular-nums mt-0.5 truncate">
                          {exStats.completedSets}/{ex.sets.length} sets · {exStats.totalReps} reps ·{' '}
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

                  {/* Per-Exercise AI Burn Verification Strip */}
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#18181E] border border-white/[0.06]">
                    {!hasCompleted ? (
                      <span className="text-[11px] text-zinc-400">
                        Check a set Done so AI can verify calories burned.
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
                            ? `${theme.cardBgClass}`
                            : 'bg-[#18181E] border-white/[0.06]'
                        }`}
                      >
                        <div className="col-span-2 flex items-center gap-1">
                          <span className="font-mono tabular-nums text-xs text-zinc-300">#{idx + 1}</span>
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
              placeholder="Track PR weights, tempo, or how this muscle session felt..."
              value={activeWorkout.notes}
              onChange={(e) => updateWorkout({ ...activeWorkout, notes: e.target.value })}
              className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-[#18181E] text-white placeholder:text-zinc-500 border border-white/10 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-600"
            />
          </div>
        </section>

        {/* Right: 3-Mode Workout Hub (By Muscle & Splits | Manual | AI Find) */}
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
                By Muscle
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

            {/* MODE 1: BY MUSCLE PLAYBOOK CONFIGURATION & SPLITS */}
            {addMode === 'choose' && (
              <div className="space-y-4">
                {/* Color-Coded Muscle Filter Tabs */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap gap-1.5">
                    {MUSCLE_ORDER.map((mKey) => {
                      const theme = MUSCLE_THEMES[mKey];
                      const active = selectedMuscleFilter === mKey;
                      return (
                        <button
                          key={mKey}
                          type="button"
                          onClick={() => setSelectedMuscleFilter(mKey)}
                          className={`min-h-[34px] px-2.5 py-1 text-[11px] font-bold rounded-xl border flex items-center gap-1.5 transition-colors ${
                            active
                              ? theme.activeTabClass
                              : 'bg-[#18181E] text-zinc-300 border-white/10 hover:border-white/25'
                          }`}
                        >
                          <span className={`w-2 h-2 rounded-full ${theme.dotClass}`} />
                          {theme.shortLabel}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => setSelectedMuscleFilter('all')}
                      className={`min-h-[34px] px-2.5 py-1 text-[11px] font-bold rounded-xl border transition-colors ${
                        selectedMuscleFilter === 'all'
                          ? 'bg-zinc-100 text-zinc-950 border-white'
                          : 'bg-[#18181E] text-zinc-300 border-white/10 hover:border-white/25'
                      }`}
                    >
                      All
                    </button>
                  </div>

                  {/* Active Muscle Playbook Quick Launch Banner */}
                  {selectedMuscleFilter !== 'all' && (
                    <div
                      className={`p-3 rounded-2xl border flex items-center justify-between gap-2.5 ${MUSCLE_THEMES[selectedMuscleFilter].cardBgClass}`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-white">
                          {MUSCLE_THEMES[selectedMuscleFilter].label} Playbook
                        </p>
                        <p className="text-[11px] text-zinc-300">
                          {exercisesForMusclePlaybook(selectedMuscleFilter).length} exercises saved · Pin/unpin below
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleAddMusclePlaybookToToday(selectedMuscleFilter)}
                        className="min-h-[36px] px-3 py-1.5 text-xs font-bold bg-red-600 hover:bg-red-500 text-white rounded-xl shrink-0"
                      >
                        + Add {MUSCLE_THEMES[selectedMuscleFilter].shortLabel}
                      </button>
                    </div>
                  )}

                  <search>
                    <label htmlFor="exercise-library-search" className="sr-only">
                      Search exercises
                    </label>
                    <div className="relative">
                      <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="exercise-library-search"
                        type="search"
                        placeholder="Search exercises..."
                        value={exerciseSearch}
                        onChange={(e) => setExerciseSearch(e.target.value)}
                        className="w-full min-h-[42px] pl-9 pr-3 py-2 text-base sm:text-xs bg-[#18181E] text-white placeholder:text-zinc-500 border border-white/10 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-600"
                      />
                    </div>
                  </search>

                  {/* Visual Exercise Grid with Artwork + Save-to-Muscle Playbook Pin */}
                  <div className="max-h-[410px] overflow-y-auto grid grid-cols-2 gap-2.5 pr-0.5">
                    {filteredLibrary.map((ex) => {
                      const isCardio = ex.category === 'cardio' || ex.category === 'hiit';
                      const mKey = resolveMuscleKey(ex.muscleGroup, ex.category);
                      const theme = MUSCLE_THEMES[mKey];
                      const inPlaybook = (musclePlaybooks[mKey] ?? []).includes(ex.id);

                      return (
                        <article
                          key={ex.id}
                          className={`bg-[#18181E] border border-white/[0.08] border-t-2 rounded-2xl overflow-hidden flex flex-col justify-between`}
                          style={{ borderTopColor: theme.accentHex }}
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
                            <footer className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  appendExercisesToToday([ex], true);
                                  showToast(`Added ${ex.name} — AI analyzing burned calories...`);
                                }}
                                className="flex-1 min-h-[34px] px-2 py-1 text-[11px] font-bold bg-red-600 hover:bg-red-500 text-white rounded-xl flex items-center justify-center gap-1"
                              >
                                <Plus className="w-3 h-3" />
                                Add
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleExerciseInMusclePlaybook(mKey, ex.id)}
                                aria-label={
                                  inPlaybook
                                    ? `Remove ${ex.name} from ${theme.shortLabel} playbook`
                                    : `Save ${ex.name} to ${theme.shortLabel} playbook`
                                }
                                title={inPlaybook ? `Saved in ${theme.shortLabel} plan` : `Save to ${theme.shortLabel} plan`}
                                className={`min-w-[34px] min-h-[34px] flex items-center justify-center rounded-xl border transition-colors ${
                                  inPlaybook
                                    ? theme.pillClass
                                    : 'bg-[#09090B] border-white/10 text-zinc-500 hover:text-zinc-200'
                                }`}
                              >
                                {inPlaybook ? (
                                  <BookmarkCheck className="w-3.5 h-3.5" />
                                ) : (
                                  <BookmarkPlus className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </footer>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </div>

                {/* Combined Multi-Muscle Splits */}
                <div className="space-y-2.5 pt-3 border-t border-white/[0.06]">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-white">Full Workout Splits</h3>
                      <p className="text-[11px] text-zinc-400">Append or switch splits anytime</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => openSplitEditor()}
                      className="min-h-[34px] px-2.5 py-1 text-xs font-semibold bg-[#18181E] hover:bg-zinc-800 border border-white/10 text-white rounded-xl flex items-center gap-1 shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5 text-red-400" />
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
                            onClick={() => handleLoadRoutine(r, false, true)}
                            className="min-h-[34px] px-2.5 py-1 text-[11px] font-bold bg-red-600 hover:bg-red-500 text-white rounded-lg whitespace-nowrap"
                          >
                            + Add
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
              </div>
            )}

            {/* MODE 2: MANUAL ADD */}
            {addMode === 'manual' && (
              <form onSubmit={handleManualAddExercise} className="space-y-3" noValidate>
                <div>
                  <h3 className="text-sm font-bold text-white">Manual Muscle &amp; Workout Entry</h3>
                  <p className="text-[11px] text-zinc-400 mt-0.5">
                    Pick a muscle &amp; log your sets/reps manually — AI calculates burned calories for your Dashboard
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
                      <option value="Biceps">Biceps (Arms)</option>
                      <option value="Triceps">Triceps (Arms)</option>
                      <option value="Quads & Glutes">Legs (Quads &amp; Glutes)</option>
                      <option value="Hamstrings">Legs (Hamstrings)</option>
                      <option value="Calves">Calves</option>
                      <option value="Core">Core &amp; Abs</option>
                      <option value="Cardio">Cardio</option>
                      <option value="Full Body">Full Body / HIIT</option>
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
                    checked={manualSaveToPlaybook}
                    onChange={(e) => setManualSaveToPlaybook(e.target.checked)}
                    className="w-4 h-4 accent-red-600 rounded"
                  />
                  <span>Also save into this muscle&apos;s Playbook &amp; my library</span>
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

            {/* MODE 3: AI FIND & BUILD */}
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
                    Search any exercise in the world or let AI build a targeted muscle workout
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
                        placeholder="e.g. Cable Pec Fly, Boxing 30m, Chest & Tris"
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

                <div className="flex flex-wrap gap-1.5">
                  {AI_QUICK_SEARCHES.map((suggestion) => (
                    <button
                      key={suggestion}
                      type="button"
                      onClick={() =>
                        void handleAISearchOrBuild(
                          suggestion.includes('min') || suggestion.includes('Chest') || suggestion.includes('Back') || suggestion.includes('Burn')
                            ? 'generate'
                            : 'find',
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

                {aiFoundExercises.length > 0 && (
                  <div className="space-y-2.5 pt-1">
                    <p className="text-[11px] font-semibold text-red-400 uppercase tracking-wider">
                      AI Search Matches ({aiFoundExercises.length})
                    </p>
                    <div className="space-y-2 max-h-96 overflow-y-auto pr-0.5">
                      {aiFoundExercises.map((ex) => {
                        const isCardio = ex.category === 'cardio' || ex.category === 'hiit';
                        const mKey = resolveMuscleKey(ex.muscleGroup, ex.category);
                        const theme = MUSCLE_THEMES[mKey];
                        return (
                          <article
                            key={ex.id}
                            className={`p-2.5 rounded-2xl bg-[#18181E] border border-white/10 border-l-4 ${theme.borderLeftClass} flex items-center gap-2.5`}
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
                              onClick={() => {
                                appendExercisesToToday([ex], true);
                                showToast(`Added ${ex.name} — AI analyzing burned calories...`);
                              }}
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

                {aiGeneratedPlan && (
                  <div className="p-3.5 rounded-2xl bg-red-600/10 border border-red-500/35 space-y-3">
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-red-300 font-semibold">
                        AI Generated Workout
                      </p>
                      <h4 className="text-sm font-bold text-white">{aiGeneratedPlan.routineName}</h4>
                      <p className="text-[11px] text-zinc-400">
                        {aiGeneratedPlan.exercises.length} exercises · {aiGeneratedPlan.focus}
                      </p>
                    </div>

                    <div className="space-y-1.5 max-h-60 overflow-y-auto">
                      {aiGeneratedPlan.exercises.map((ex) => {
                        const theme = getMuscleTheme(ex.muscleGroup, ex.category);
                        return (
                          <div
                            key={ex.id}
                            className={`p-2 rounded-xl bg-[#09090B] border border-white/10 border-l-4 ${theme.borderLeftClass} flex items-center gap-2.5`}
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
                        );
                      })}
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          appendExercisesToToday(
                            aiGeneratedPlan.exercises,
                            true,
                            aiGeneratedPlan.routineName
                          );
                          showToast(
                            `Added "${aiGeneratedPlan.routineName}" — AI analyzing burned calories...`
                          );
                        }}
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
                Every exercise you log — via Split, Muscle Playbook, Manual, or AI — runs AI calorie burn verification before updating your Dashboard.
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
                placeholder="e.g. Chest & Triceps"
                value={splitEditorFocus}
                onChange={(e) => setSplitEditorFocus(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm bg-[#18181E] text-white border border-white/10 rounded-xl"
              />
            </div>
          </div>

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
