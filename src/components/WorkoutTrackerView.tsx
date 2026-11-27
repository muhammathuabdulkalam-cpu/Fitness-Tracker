import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  BookmarkPlus,
  Check,
  Clock,
  Dumbbell,
  Flame,
  Plus,
  Search,
  Trash2,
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

interface WorkoutTrackerViewProps {
  selectedDate: string;
  profile: UserProfile;
  allExercises: ExerciseTemplate[];
  routines: WorkoutRoutine[];
  workoutForDate?: DailyWorkoutLog;
  onSaveWorkout: (date: string, workout: DailyWorkoutLog) => void;
  onSaveRoutine: (routine: WorkoutRoutine) => void;
  onDeleteRoutine: (routineId: string) => void;
  onAddCustomExercise: (exercise: ExerciseTemplate) => void;
}

export const WorkoutTrackerView: React.FC<WorkoutTrackerViewProps> = ({
  selectedDate,
  profile,
  allExercises,
  routines,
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

  const [exerciseSearch, setExerciseSearch] = useState('');
  const [showCustomExForm, setShowCustomExForm] = useState(false);
  const [customExName, setCustomExName] = useState('');
  const [customExMuscle, setCustomExMuscle] = useState('Chest');
  const [customExCategory, setCustomExCategory] = useState<ExerciseCategory>('strength');
  const [customExMet, setCustomExMet] = useState('5.5');

  const [newRoutineName, setNewRoutineName] = useState('');
  const [showSaveRoutineInput, setShowSaveRoutineInput] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const [restSecondsLeft, setRestSecondsLeft] = useState(0);
  useEffect(() => {
    if (restSecondsLeft <= 0) return;
    const t = window.setInterval(() => {
      setRestSecondsLeft((s) => (s <= 1 ? 0 : s - 1));
    }, 1000);
    return () => window.clearInterval(t);
  }, [restSecondsLeft]);

  const totals = useMemo(
    () => calculateWorkoutTotals(activeWorkout.exercises, profile.currentWeightKg),
    [activeWorkout.exercises, profile.currentWeightKg]
  );

  const filteredLibrary = useMemo(() => {
    const q = exerciseSearch.trim().toLowerCase();
    if (!q) return allExercises;
    return allExercises.filter(
      (ex) =>
        ex.name.toLowerCase().includes(q) ||
        ex.muscleGroup.toLowerCase().includes(q) ||
        ex.category.toLowerCase().includes(q)
    );
  }, [allExercises, exerciseSearch]);

  const updateWorkout = (next: DailyWorkoutLog) => {
    onSaveWorkout(selectedDate, next);
  };

  const handleLoadRoutine = (routine: WorkoutRoutine) => {
    const exercises: WorkoutExerciseLog[] = routine.exercises.map((ex, idx) => ({
      id: `wk-ex-${Date.now()}-${idx}`,
      exerciseId: ex.exerciseId,
      name: ex.name,
      muscleGroup: ex.muscleGroup,
      category: ex.category,
      met: ex.met,
      sets: Array.from({ length: ex.targetSets }, (_, sIdx) => ({
        id: `set-${Date.now()}-${idx}-${sIdx}`,
        reps: ex.targetReps,
        weightKg: ex.targetWeightKg,
        durationMin: ex.targetDurationMin,
        completed: false,
      })),
    }));

    updateWorkout({
      date: selectedDate,
      routineName: routine.name,
      exercises,
      notes: activeWorkout.notes,
    });
    setStatusNotice(`Loaded "${routine.name}" into ${selectedDate}.`);
  };

  const handleAddExerciseToSession = (template: ExerciseTemplate) => {
    const newEx: WorkoutExerciseLog = {
      id: `wk-ex-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      exerciseId: template.id,
      name: template.name,
      muscleGroup: template.muscleGroup,
      category: template.category,
      met: template.met,
      sets: Array.from({ length: template.defaultSets }, (_, i) => ({
        id: `set-${Date.now()}-${i}`,
        reps: template.defaultReps,
        weightKg: template.defaultWeightKg,
        durationMin: template.defaultDurationMin,
        completed: false,
      })),
    };
    updateWorkout({
      ...activeWorkout,
      exercises: [...activeWorkout.exercises, newEx],
    });
    setStatusNotice(`Added ${template.name} to today's workout.`);
  };

  const handleCreateCustomExercise = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customExName.trim()) return;
    const isCardio = customExCategory === 'cardio' || customExCategory === 'hiit';
    const tmpl: ExerciseTemplate = {
      id: `custom-ex-${Date.now()}`,
      name: customExName.trim(),
      muscleGroup: customExMuscle.trim() || 'Full Body',
      category: customExCategory,
      met: Math.max(2, Math.min(15, Number(customExMet) || 5.5)),
      defaultSets: isCardio ? 1 : 3,
      defaultReps: isCardio ? 1 : 12,
      defaultWeightKg: isCardio ? 0 : 20,
      defaultDurationMin: isCardio ? 20 : undefined,
    };
    onAddCustomExercise(tmpl);
    handleAddExerciseToSession(tmpl);
    setCustomExName('');
    setShowCustomExForm(false);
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
    setStatusNotice(`Saved custom routine "${routine.name}".`);
  };

  const handleSetChange = (
    exId: string,
    setId: string,
    patch: Partial<{ reps: number; weightKg: number; durationMin: number; completed: boolean }>
  ) => {
    const nextExercises = activeWorkout.exercises.map((ex) => {
      if (ex.id !== exId) return ex;
      return {
        ...ex,
        sets: ex.sets.map((s) => (s.id === setId ? { ...s, ...patch } : s)),
      };
    });
    updateWorkout({ ...activeWorkout, exercises: nextExercises });
  };

  const handleAddSet = (exId: string) => {
    const nextExercises = activeWorkout.exercises.map((ex) => {
      if (ex.id !== exId) return ex;
      const last = ex.sets[ex.sets.length - 1];
      return {
        ...ex,
        sets: [
          ...ex.sets,
          {
            id: `set-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            reps: last?.reps ?? 10,
            weightKg: last?.weightKg ?? 20,
            durationMin: last?.durationMin,
            completed: false,
          },
        ],
      };
    });
    updateWorkout({ ...activeWorkout, exercises: nextExercises });
  };

  const handleDeleteSet = (exId: string, setId: string) => {
    const nextExercises = activeWorkout.exercises.map((ex) => {
      if (ex.id !== exId) return ex;
      return {
        ...ex,
        sets: ex.sets.filter((s) => s.id !== setId),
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
    }));
    updateWorkout({ ...activeWorkout, exercises: nextExercises });
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Top Workout Summary Strip */}
      <section className="bg-[#121216] border border-white/[0.08] rounded-3xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 pb-4 border-b border-white/[0.06]">
          <div>
            <p className="text-xs text-zinc-400">
              {selectedDate} · {profile.currentWeightKg} kg MET + volume burn
            </p>
            <h2 className="text-lg sm:text-xl font-bold text-white mt-0.5">{activeWorkout.routineName}</h2>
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
              Complete All Sets
            </motion.button>
          </div>
        </div>

        {showSaveRoutineInput && (
          <form onSubmit={handleSaveAsRoutine} className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              required
              placeholder="Name your routine (e.g. Push Hypertrophy)"
              aria-label="New routine name"
              value={newRoutineName}
              onChange={(e) => setNewRoutineName(e.target.value)}
              className="flex-1 min-w-[200px] min-h-[42px] px-3.5 py-2 text-sm bg-[#18181E] text-white border border-white/10 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-600"
            />
            <button
              type="submit"
              className="min-h-[42px] px-4 py-2 text-xs font-semibold bg-zinc-100 text-zinc-950 rounded-2xl hover:bg-white whitespace-nowrap shrink-0"
            >
              Save
            </button>
          </form>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
          <div className="bg-[#18181E] border border-white/[0.06] rounded-2xl p-3.5">
            <p className="text-[11px] text-zinc-400">Workout Burn</p>
            <p
              className="text-2xl font-bold font-mono tabular-nums text-red-400 mt-0.5 flex items-baseline gap-1"
              data-testid="workout-calories-burned"
            >
              <span>{totals.caloriesBurned}</span>
              <span className="text-xs font-normal text-zinc-400">kcal</span>
            </p>
          </div>
          <div className="bg-[#18181E] border border-white/[0.06] rounded-2xl p-3.5">
            <p className="text-[11px] text-zinc-400">Sets Done</p>
            <p className="text-2xl font-bold font-mono tabular-nums text-white mt-0.5" data-testid="workout-completed-sets">
              {totals.completedSets} <span className="text-xs font-normal text-zinc-500">/ {totals.totalSets}</span>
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

        {statusNotice && (
          <p className="text-xs text-red-200 bg-red-950/50 border border-red-500/30 rounded-2xl px-3.5 py-2">
            {statusNotice}
          </p>
        )}
      </section>

      {/* Active Exercises + Splits & Library */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-start">
        <section className="lg:col-span-8 space-y-4">
          {activeWorkout.exercises.length === 0 ? (
            <div className="bg-[#121216] border border-white/[0.08] rounded-3xl p-8 text-center space-y-2.5">
              <Dumbbell className="w-8 h-8 text-red-500 mx-auto" />
              <h3 className="text-base font-semibold text-white">No exercises added yet</h3>
              <p className="text-xs text-zinc-400 max-w-sm mx-auto">
                Load one of your saved splits below or pick any exercise to start logging sets, reps, and weights.
              </p>
            </div>
          ) : (
            activeWorkout.exercises.map((ex) => {
              const exStats = calculateExerciseCalories(ex, profile.currentWeightKg);
              const isCardio = ex.category === 'cardio' || ex.category === 'hiit';
              return (
                <div key={ex.id} className="bg-[#121216] border border-white/[0.08] rounded-3xl p-4 sm:p-5 space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/[0.06]">
                    <div>
                      <h3 className="text-base font-bold text-white">{ex.name}</h3>
                      <p className="text-xs text-zinc-400 font-mono tabular-nums mt-0.5">
                        {ex.muscleGroup} · {exStats.completedSets}/{ex.sets.length} done ·{' '}
                        {isCardio ? `${exStats.estimatedMinutes}m` : `${exStats.volumeKg.toLocaleString()} kg`} ·{' '}
                        <strong className="text-red-400">{exStats.caloriesBurned} kcal</strong>
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleAddSet(ex.id)}
                        className="min-h-[38px] px-3 py-1.5 text-xs font-semibold bg-[#18181E] border border-white/10 text-zinc-200 rounded-xl hover:border-red-500/50 whitespace-nowrap shrink-0"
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

                  {/* Mobile-Optimized Set Rows */}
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
                              className="w-full min-h-[40px] px-2.5 py-1.5 text-sm font-mono tabular-nums bg-[#09090B] text-white border border-white/10 rounded-xl"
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
                                className="w-full min-h-[40px] px-2.5 py-1.5 text-sm font-mono tabular-nums bg-[#09090B] text-white border border-white/10 rounded-xl"
                              />
                            </div>
                            <div className="col-span-3">
                              <input
                                type="number"
                                min="1"
                                step="1"
                                aria-label={`${ex.name} set ${idx + 1} reps`}
                                value={set.reps}
                                onChange={(e) =>
                                  handleSetChange(ex.id, set.id, {
                                    reps: Math.max(0, Number(e.target.value) || 0),
                                  })
                                }
                                className="w-full min-h-[40px] px-2.5 py-1.5 text-sm font-mono tabular-nums bg-[#09090B] text-white border border-white/10 rounded-xl"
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
                </div>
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
              className="w-full px-3.5 py-2.5 text-sm bg-[#18181E] text-white placeholder:text-zinc-500 border border-white/10 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-600"
            />
          </div>
        </section>

        {/* Saved Splits & Exercise Library */}
        <aside className="lg:col-span-4 space-y-4">
          <section className="bg-[#121216] border border-white/[0.08] rounded-3xl p-5 space-y-3">
            <div>
              <h3 className="text-base font-bold text-white">Your Workout Splits</h3>
              <p className="text-xs text-zinc-400 mt-0.5">Load a routine into {selectedDate}</p>
            </div>
            <div className="divide-y divide-white/[0.06]">
              {routines.map((r) => (
                <div key={r.id} className="py-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-white truncate">{r.name}</p>
                    <p className="text-xs text-zinc-400 truncate">
                      {r.exercises.length} exercises · {r.focus}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleLoadRoutine(r)}
                      className="min-h-[38px] px-3.5 py-1.5 text-xs font-semibold bg-red-600 text-white rounded-xl hover:bg-red-500 whitespace-nowrap shrink-0"
                    >
                      Load
                    </button>
                    {routines.length > 1 && (
                      <button
                        type="button"
                        onClick={() => onDeleteRoutine(r.id)}
                        aria-label={`Delete routine ${r.name}`}
                        className="min-w-[38px] min-h-[38px] flex items-center justify-center text-zinc-500 hover:text-red-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="bg-[#121216] border border-white/[0.08] rounded-3xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">Add Exercise</h3>
              <button
                type="button"
                onClick={() => setShowCustomExForm((v) => !v)}
                className="text-xs font-semibold text-red-400 hover:text-red-300"
              >
                {showCustomExForm ? 'Close' : '+ Custom'}
              </button>
            </div>

            {showCustomExForm && (
              <form onSubmit={handleCreateCustomExercise} className="p-3.5 bg-[#18181E] border border-white/10 rounded-2xl space-y-2.5">
                <input
                  type="text"
                  required
                  placeholder="Exercise name (e.g. Bulgarian Split Squat)"
                  aria-label="Custom exercise name"
                  value={customExName}
                  onChange={(e) => setCustomExName(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-1.5 text-xs bg-[#09090B] text-white border border-white/10 rounded-xl"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    placeholder="Muscle group"
                    aria-label="Custom exercise muscle group"
                    value={customExMuscle}
                    onChange={(e) => setCustomExMuscle(e.target.value)}
                    className="min-h-[40px] px-2.5 py-1.5 text-xs bg-[#09090B] text-white border border-white/10 rounded-xl"
                  />
                  <select
                    aria-label="Custom exercise category"
                    value={customExCategory}
                    onChange={(e) => setCustomExCategory(e.target.value as ExerciseCategory)}
                    className="min-h-[40px] px-2.5 py-1.5 text-xs bg-[#09090B] text-white border border-white/10 rounded-xl"
                  >
                    <option value="strength">Strength</option>
                    <option value="cardio">Cardio</option>
                    <option value="core">Core</option>
                    <option value="hiit">HIIT</option>
                  </select>
                </div>
                <div className="flex items-center gap-2">
                  <label htmlFor="custom-met" className="text-xs text-zinc-400 whitespace-nowrap">
                    MET:
                  </label>
                  <input
                    id="custom-met"
                    type="number"
                    step="0.5"
                    min="2"
                    max="15"
                    value={customExMet}
                    onChange={(e) => setCustomExMet(e.target.value)}
                    className="w-20 min-h-[38px] px-2 py-1 text-xs font-mono bg-[#09090B] text-white border border-white/10 rounded-xl"
                  />
                  <button
                    type="submit"
                    className="ml-auto min-h-[38px] px-3.5 py-1.5 text-xs font-semibold bg-red-600 text-white rounded-xl hover:bg-red-500"
                  >
                    Add
                  </button>
                </div>
              </form>
            )}

            <div className="relative">
              <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                aria-label="Search exercises"
                placeholder="Search bench, squat, treadmill..."
                value={exerciseSearch}
                onChange={(e) => setExerciseSearch(e.target.value)}
                className="w-full min-h-[42px] pl-9 pr-3 py-2 text-xs bg-[#18181E] text-white placeholder:text-zinc-500 border border-white/10 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-600"
              />
            </div>

            <div className="max-h-64 overflow-y-auto divide-y divide-white/[0.06] border border-white/[0.08] rounded-2xl">
              {filteredLibrary.map((ex) => (
                <div key={ex.id} className="px-3.5 py-2.5 flex items-center justify-between gap-2 hover:bg-white/[0.03]">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-zinc-100 truncate">{ex.name}</p>
                    <p className="text-[11px] text-zinc-400">
                      {ex.muscleGroup} · MET {ex.met}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleAddExerciseToSession(ex)}
                    aria-label={`Add ${ex.name} to workout`}
                    className="min-w-[38px] min-h-[38px] flex items-center justify-center text-red-400 hover:bg-red-600/15 rounded-xl transition-colors shrink-0"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>

            <div className="flex items-start gap-2 text-[11px] text-zinc-400 pt-1">
              <Flame className="w-3.5 h-3.5 text-red-500 shrink-0 mt-0.5" />
              <span>Completed sets automatically update your daily Total Burned calories.</span>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
};
