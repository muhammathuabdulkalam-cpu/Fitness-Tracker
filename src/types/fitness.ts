export type Gender = 'male' | 'female' | 'other';

export type ActivityLevel =
  | 'sedentary'
  | 'lightly_active'
  | 'moderately_active'
  | 'very_active';

export type FitnessGoal = 'weight_loss' | 'maintenance' | 'muscle_gain';

export interface UserProfile {
  name: string;
  email?: string;
  photoUrl?: string;
  age: number;
  gender: Gender;
  heightCm: number;
  currentWeightKg: number;
  goalWeightKg: number;
  fitnessGoal?: FitnessGoal;
  activityLevel: ActivityLevel;
  dailyStepGoal: number;
  weeklyPaceKg: number; // e.g., -0.5 for fat loss, 0 maintain, +0.25 lean bulk
}

export interface TransformationPhoto {
  id: string;
  date: string; // YYYY-MM-DD
  photoUrl: string;
  storagePath?: string;
  weightKg?: number;
  note?: string;
}

export type FoodUnit =
  | 'g'
  | 'kg'
  | 'oz'
  | 'lb'
  | 'ml'
  | 'piece'
  | 'bowl'
  | 'cup'
  | 'plate'
  | 'tbsp'
  | 'tsp'
  | 'slice'
  | 'scoop'
  | 'glass';

export type MealType =
  | 'breakfast'
  | 'lunch'
  | 'evening_snack'
  | 'dinner';

export interface NutritionPer100g {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
}

export interface GroundingSource {
  title: string;
  uri: string;
}

export interface FoodCatalogItem {
  id: string;
  name: string;
  category: string;
  per100g: NutritionPer100g;
  /** Gram weight for 1 unit of each natural household measure */
  unitWeights: Partial<Record<FoodUnit, number>>;
  defaultUnit: FoodUnit;
  defaultQuantity: number;
  servingNote?: string;
  source?: 'database' | 'ai' | 'custom';
  groundingSources?: GroundingSource[];
}

export interface FoodLogEntry {
  id: string;
  date: string; // YYYY-MM-DD
  meal: MealType;
  foodId: string;
  foodName: string;
  category: string;
  unit: FoodUnit;
  quantity: number;
  gramsEquivalent: number;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  per100g: NutritionPer100g;
  unitWeights: Partial<Record<FoodUnit, number>>;
  timestamp: string;
}

export type ExerciseCategory = 'strength' | 'cardio' | 'core' | 'hiit';

export interface ExerciseTemplate {
  id: string;
  name: string;
  muscleGroup: string;
  category: ExerciseCategory;
  met: number;
  defaultSets: number;
  defaultReps: number;
  defaultWeightKg: number;
  defaultDurationMin?: number;
}

export interface WorkoutSet {
  id: string;
  reps: number;
  weightKg: number;
  durationMin?: number;
  completed: boolean;
}

export interface WorkoutExerciseLog {
  id: string;
  exerciseId: string;
  name: string;
  muscleGroup: string;
  category: ExerciseCategory;
  met: number;
  imageUrl?: string;
  sets: WorkoutSet[];
  aiBurnStatus?: 'pending' | 'analyzed';
  aiCaloriesBurned?: number;
  aiAnalysisNote?: string;
  aiProviderLabel?: string;
}

export type WeekdayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

export interface WorkoutRoutine {
  id: string;
  name: string;
  focus: string;
  exercises: Array<{
    exerciseId: string;
    name: string;
    muscleGroup: string;
    category: ExerciseCategory;
    met: number;
    targetSets: number;
    targetReps: number;
    targetWeightKg: number;
    targetDurationMin?: number;
  }>;
}

export interface DailyWorkoutLog {
  date: string; // YYYY-MM-DD
  routineName: string;
  exercises: WorkoutExerciseLog[];
  notes: string;
}

export type StepPace = 'slow' | 'normal' | 'fast';

export interface StepSession {
  id: string;
  date: string;
  startedAt: string;
  durationSeconds: number;
  steps: number;
  distanceKm: number;
  caloriesBurned: number;
  pace?: StepPace;
  source: 'sensor' | 'manual' | 'simulation';
}

export interface DailyStepsRecord {
  date: string;
  totalSteps: number;
  sessions: StepSession[];
  mobileSteps?: number;
  trackerActive?: boolean;
  lastDeviceSyncAt?: string;
}

export interface CultExtractedMetrics {
  reportName?: string;
  weightKg?: number;
  weightStatus?: string;
  bmi?: number;
  healthScore?: number;
  bodyType?: string;
  healthEvaluation?: string;
  bodyFatPercent?: number;
  fatMassKg?: number;
  muscleMassKg?: number;
  muscleMassStatus?: string;
  skeletalMuscleKg?: number;
  skeletalMusclePercent?: number;
  skeletalMuscleStatus?: string;
  leanBodyMassKg?: number;
  visceralFat?: number;
  subcutaneousFatKg?: number;
  subcutaneousFatPercent?: number;
  bodyWaterKg?: number;
  bodyWaterPercent?: number;
  boneMassKg?: number;
  boneMassStatus?: string;
  proteinKg?: number;
  proteinPercent?: number;
  othersKg?: number;
  bmrKcal?: number;
  metabolicAge?: number;
  idealWeightKg?: number;
  weightControlKg?: number;
  fatControlKg?: number;
  muscleControlKg?: number;
  reportDate?: string;
  reportTimestamp?: string;
  reportFingerprint?: string;
  heightCm?: number;
  age?: number;
  gender?: string;
  detectedFields?: string[];
  originalUnits?: Record<string, string>;
  validationWarnings?: string[];
}

export interface CultAnalysisResult {
  id: string;
  analyzedAt: string;
  fileName?: string;
  reportFingerprint?: string;
  verified?: boolean;
  extractedMetrics: CultExtractedMetrics;
  summary: string;
  goalRoadmap: {
    targetWeightKg: number;
    weightDeltaKg: number;
    estimatedWeeks: number;
    recommendedDailyCalories: number;
    recommendedProteinG: number;
    recommendedCarbsG: number;
    recommendedFatG: number;
    recommendedDailySteps: number;
    weeklyPaceKg: number;
  };
  metricAssessments: Array<{
    metric: string;
    value: string;
    status: 'Optimal' | 'Attention' | 'High' | 'Low' | string;
    advice: string;
  }>;
  actionPlan: {
    nutritionTips: string[];
    workoutFocus: string[];
    recoveryAndHabits: string[];
  };
}

export interface WeightEntry {
  id: string;
  date: string; // YYYY-MM-DD
  weightKg: number;
  bmi?: number;
  healthScore?: number;
  bodyType?: string;
  healthEvaluation?: string;
  bodyFatPercent?: number;
  fatMassKg?: number;
  muscleMassKg?: number;
  skeletalMuscleKg?: number;
  leanBodyMassKg?: number;
  boneMassKg?: number;
  visceralFat?: number;
  subcutaneousFatKg?: number;
  bodyWaterKg?: number;
  bodyWaterPercent?: number;
  proteinKg?: number;
  proteinPercent?: number;
  othersKg?: number;
  bmrKcal?: number;
  metabolicAge?: number;
  idealWeightKg?: number;
  weightControlKg?: number;
  fatControlKg?: number;
  muscleControlKg?: number;
  reportTimestamp?: string;
  reportFingerprint?: string;
  manualOverride?: boolean;
  source: 'manual' | 'cult_scale';
  notes?: string;
}

export interface DailyCoachSummary {
  date: string;
  headline: string;
  verdict: string;
  highlights: string[];
  tomorrowPlan: string[];
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  sources?: GroundingSource[];
  timestamp: string;
}

export type AppTab =
  | 'overview'
  | 'steps'
  | 'food'
  | 'workout'
  | 'weight'
  | 'profile';
