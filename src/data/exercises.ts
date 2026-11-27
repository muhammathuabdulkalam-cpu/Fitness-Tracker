import type { ExerciseTemplate, WorkoutRoutine } from '../types/fitness';

export const EXERCISE_LIBRARY: ExerciseTemplate[] = [
  // Chest & Push
  { id: 'barbell-bench', name: 'Barbell Bench Press', muscleGroup: 'Chest', category: 'strength', met: 6.0, defaultSets: 4, defaultReps: 10, defaultWeightKg: 60 },
  { id: 'incline-db-press', name: 'Incline Dumbbell Press', muscleGroup: 'Chest', category: 'strength', met: 5.5, defaultSets: 3, defaultReps: 12, defaultWeightKg: 22 },
  { id: 'cable-chest-fly', name: 'Cable Chest Fly', muscleGroup: 'Chest', category: 'strength', met: 4.5, defaultSets: 3, defaultReps: 15, defaultWeightKg: 15 },
  { id: 'overhead-press', name: 'Barbell Overhead Press', muscleGroup: 'Shoulders', category: 'strength', met: 6.0, defaultSets: 3, defaultReps: 10, defaultWeightKg: 40 },
  { id: 'lateral-raises', name: 'Dumbbell Lateral Raises', muscleGroup: 'Shoulders', category: 'strength', met: 4.5, defaultSets: 3, defaultReps: 15, defaultWeightKg: 10 },
  { id: 'tricep-pushdown', name: 'Cable Tricep Pushdown', muscleGroup: 'Triceps', category: 'strength', met: 4.5, defaultSets: 3, defaultReps: 12, defaultWeightKg: 25 },
  { id: 'pushups', name: 'Push-Ups', muscleGroup: 'Chest', category: 'strength', met: 5.0, defaultSets: 3, defaultReps: 18, defaultWeightKg: 0 },

  // Back & Pull
  { id: 'deadlift', name: 'Conventional Deadlift', muscleGroup: 'Back / Posterior', category: 'strength', met: 6.8, defaultSets: 4, defaultReps: 6, defaultWeightKg: 100 },
  { id: 'lat-pulldown', name: 'Wide-Grip Lat Pulldown', muscleGroup: 'Back', category: 'strength', met: 5.5, defaultSets: 4, defaultReps: 12, defaultWeightKg: 50 },
  { id: 'barbell-row', name: 'Bent-Over Barbell Row', muscleGroup: 'Back', category: 'strength', met: 6.0, defaultSets: 3, defaultReps: 10, defaultWeightKg: 55 },
  { id: 'seated-cable-row', name: 'Seated Cable Row', muscleGroup: 'Back', category: 'strength', met: 5.2, defaultSets: 3, defaultReps: 12, defaultWeightKg: 45 },
  { id: 'pullups', name: 'Pull-Ups', muscleGroup: 'Back', category: 'strength', met: 6.5, defaultSets: 3, defaultReps: 8, defaultWeightKg: 0 },
  { id: 'bicep-curls', name: 'Dumbbell Bicep Curls', muscleGroup: 'Biceps', category: 'strength', met: 4.5, defaultSets: 3, defaultReps: 12, defaultWeightKg: 14 },
  { id: 'face-pulls', name: 'Cable Face Pulls', muscleGroup: 'Rear Delts', category: 'strength', met: 4.2, defaultSets: 3, defaultReps: 15, defaultWeightKg: 18 },

  // Legs
  { id: 'barbell-squat', name: 'Barbell Back Squat', muscleGroup: 'Quads & Glutes', category: 'strength', met: 6.8, defaultSets: 4, defaultReps: 8, defaultWeightKg: 80 },
  { id: 'leg-press', name: '45° Leg Press', muscleGroup: 'Quads & Glutes', category: 'strength', met: 6.0, defaultSets: 4, defaultReps: 12, defaultWeightKg: 120 },
  { id: 'romanian-deadlift', name: 'Romanian Deadlift (RDL)', muscleGroup: 'Hamstrings', category: 'strength', met: 6.0, defaultSets: 3, defaultReps: 10, defaultWeightKg: 60 },
  { id: 'walking-lunges', name: 'Dumbbell Walking Lunges', muscleGroup: 'Legs', category: 'strength', met: 5.8, defaultSets: 3, defaultReps: 12, defaultWeightKg: 16 },
  { id: 'leg-curl', name: 'Lying Leg Curl', muscleGroup: 'Hamstrings', category: 'strength', met: 4.5, defaultSets: 3, defaultReps: 12, defaultWeightKg: 35 },
  { id: 'calf-raises', name: 'Standing Calf Raises', muscleGroup: 'Calves', category: 'strength', met: 4.2, defaultSets: 4, defaultReps: 15, defaultWeightKg: 40 },

  // Core
  { id: 'hanging-leg-raise', name: 'Hanging Leg Raises', muscleGroup: 'Core', category: 'core', met: 5.0, defaultSets: 3, defaultReps: 12, defaultWeightKg: 0 },
  { id: 'cable-crunch', name: 'Cable Crunch', muscleGroup: 'Core', category: 'core', met: 4.5, defaultSets: 3, defaultReps: 15, defaultWeightKg: 30 },
  { id: 'plank-hold', name: 'Forearm Plank', muscleGroup: 'Core', category: 'core', met: 4.0, defaultSets: 3, defaultReps: 1, defaultWeightKg: 0 },

  // Cardio & HIIT
  { id: 'treadmill-incline', name: 'Incline Treadmill Walk (12% / 5 km/h)', muscleGroup: 'Cardio', category: 'cardio', met: 7.5, defaultSets: 1, defaultReps: 1, defaultWeightKg: 0, defaultDurationMin: 20 },
  { id: 'treadmill-run', name: 'Treadmill Run (9 km/h)', muscleGroup: 'Cardio', category: 'cardio', met: 9.8, defaultSets: 1, defaultReps: 1, defaultWeightKg: 0, defaultDurationMin: 20 },
  { id: 'stationary-bike', name: 'Stationary Cycling (Moderate)', muscleGroup: 'Cardio', category: 'cardio', met: 7.0, defaultSets: 1, defaultReps: 1, defaultWeightKg: 0, defaultDurationMin: 25 },
  { id: 'elliptical', name: 'Elliptical Trainer', muscleGroup: 'Cardio', category: 'cardio', met: 6.5, defaultSets: 1, defaultReps: 1, defaultWeightKg: 0, defaultDurationMin: 20 },
  { id: 'hiit-circuit', name: 'HIIT Conditioning Circuit', muscleGroup: 'Full Body', category: 'hiit', met: 10.5, defaultSets: 1, defaultReps: 1, defaultWeightKg: 0, defaultDurationMin: 15 },
];

export const DEFAULT_ROUTINES: WorkoutRoutine[] = [
  {
    id: 'routine-push',
    name: 'Push Day — Chest, Shoulders & Triceps',
    focus: 'Upper Body Push',
    exercises: [
      { exerciseId: 'barbell-bench', name: 'Barbell Bench Press', muscleGroup: 'Chest', category: 'strength', met: 6.0, targetSets: 4, targetReps: 10, targetWeightKg: 60 },
      { exerciseId: 'incline-db-press', name: 'Incline Dumbbell Press', muscleGroup: 'Chest', category: 'strength', met: 5.5, targetSets: 3, targetReps: 12, targetWeightKg: 22 },
      { exerciseId: 'overhead-press', name: 'Barbell Overhead Press', muscleGroup: 'Shoulders', category: 'strength', met: 6.0, targetSets: 3, targetReps: 10, targetWeightKg: 40 },
      { exerciseId: 'lateral-raises', name: 'Dumbbell Lateral Raises', muscleGroup: 'Shoulders', category: 'strength', met: 4.5, targetSets: 3, targetReps: 15, targetWeightKg: 10 },
      { exerciseId: 'tricep-pushdown', name: 'Cable Tricep Pushdown', muscleGroup: 'Triceps', category: 'strength', met: 4.5, targetSets: 3, targetReps: 12, targetWeightKg: 25 },
      { exerciseId: 'treadmill-incline', name: 'Incline Treadmill Walk (12% / 5 km/h)', muscleGroup: 'Cardio', category: 'cardio', met: 7.5, targetSets: 1, targetReps: 1, targetWeightKg: 0, targetDurationMin: 15 },
    ],
  },
  {
    id: 'routine-pull',
    name: 'Pull Day — Back & Biceps',
    focus: 'Upper Body Pull',
    exercises: [
      { exerciseId: 'deadlift', name: 'Conventional Deadlift', muscleGroup: 'Back / Posterior', category: 'strength', met: 6.8, targetSets: 3, targetReps: 6, targetWeightKg: 95 },
      { exerciseId: 'lat-pulldown', name: 'Wide-Grip Lat Pulldown', muscleGroup: 'Back', category: 'strength', met: 5.5, targetSets: 4, targetReps: 12, targetWeightKg: 50 },
      { exerciseId: 'barbell-row', name: 'Bent-Over Barbell Row', muscleGroup: 'Back', category: 'strength', met: 6.0, targetSets: 3, targetReps: 10, targetWeightKg: 55 },
      { exerciseId: 'face-pulls', name: 'Cable Face Pulls', muscleGroup: 'Rear Delts', category: 'strength', met: 4.2, targetSets: 3, targetReps: 15, targetWeightKg: 18 },
      { exerciseId: 'bicep-curls', name: 'Dumbbell Bicep Curls', muscleGroup: 'Biceps', category: 'strength', met: 4.5, targetSets: 3, targetReps: 12, targetWeightKg: 14 },
    ],
  },
  {
    id: 'routine-legs',
    name: 'Leg Day — Quads, Hamstrings & Core',
    focus: 'Lower Body & Core',
    exercises: [
      { exerciseId: 'barbell-squat', name: 'Barbell Back Squat', muscleGroup: 'Quads & Glutes', category: 'strength', met: 6.8, targetSets: 4, targetReps: 8, targetWeightKg: 80 },
      { exerciseId: 'leg-press', name: '45° Leg Press', muscleGroup: 'Quads & Glutes', category: 'strength', met: 6.0, targetSets: 3, targetReps: 12, targetWeightKg: 120 },
      { exerciseId: 'romanian-deadlift', name: 'Romanian Deadlift (RDL)', muscleGroup: 'Hamstrings', category: 'strength', met: 6.0, targetSets: 3, targetReps: 10, targetWeightKg: 60 },
      { exerciseId: 'calf-raises', name: 'Standing Calf Raises', muscleGroup: 'Calves', category: 'strength', met: 4.2, targetSets: 4, targetReps: 15, targetWeightKg: 40 },
      { exerciseId: 'hanging-leg-raise', name: 'Hanging Leg Raises', muscleGroup: 'Core', category: 'core', met: 5.0, targetSets: 3, targetReps: 12, targetWeightKg: 0 },
    ],
  },
];
