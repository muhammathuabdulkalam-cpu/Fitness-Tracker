import type {
  ActivityLevel,
  CultAnalysisResult,
  FitnessGoal,
  FoodCatalogItem,
  FoodUnit,
  Gender,
  NutritionPer100g,
  StepPace,
  UserProfile,
  WeightEntry,
  WorkoutExerciseLog,
} from '../types/fitness';

export const UNIVERSAL_UNIT_GRAMS: Record<'g' | 'kg' | 'oz' | 'lb' | 'ml', number> = {
  g: 1,
  kg: 1000,
  oz: 28.3495,
  lb: 453.592,
  ml: 1,
};

export const UNIT_LABELS: Record<FoodUnit, string> = {
  g: 'Gram (g)',
  kg: 'Kilogram (kg)',
  oz: 'Ounce (oz)',
  lb: 'Pound (lb)',
  ml: 'Milliliter (ml)',
  piece: 'Piece / Serving',
  bowl: 'Bowl / Katori',
  cup: 'Cup',
  plate: 'Plate',
  tbsp: 'Tablespoon (tbsp)',
  tsp: 'Teaspoon (tsp)',
  slice: 'Slice',
  scoop: 'Scoop',
  glass: 'Glass',
};

const ACTIVITY_MULTIPLIERS: Record<ActivityLevel, number> = {
  sedentary: 1.2,
  lightly_active: 1.375,
  moderately_active: 1.55,
  very_active: 1.725,
};

export function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

export function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

/**
 * BMI = weight(kg) / height(m)^2
 */
export function calculateBMI(weightKg: number, heightCm: number): {
  bmi: number;
  category: 'Underweight' | 'Normal' | 'Overweight' | 'Obese';
} {
  if (weightKg <= 0 || heightCm <= 0) {
    return { bmi: 0, category: 'Normal' };
  }
  const hMeters = heightCm / 100;
  const bmi = round1(weightKg / (hMeters * hMeters));
  let category: 'Underweight' | 'Normal' | 'Overweight' | 'Obese' = 'Normal';
  if (bmi < 18.5) category = 'Underweight';
  else if (bmi < 25) category = 'Normal';
  else if (bmi < 30) category = 'Overweight';
  else category = 'Obese';
  return { bmi, category };
}

export interface BodyCompositionContext {
  bodyFatPercent?: number;
  leanBodyMassKg?: number;
  muscleMassKg?: number;
  skeletalMuscleKg?: number;
  bmrKcal?: number;
}

export interface DailyTargetsResult {
  bmr: number;
  bmrMethod: 'Katch-McArdle (Body Composition)' | 'Mifflin-St Jeor';
  tdee: number;
  maintenanceCalories: number;
  targetCalories: number;
  dailyDeltaKcal: number;
  requestedDailyDeltaKcal: number;
  safetyCapped: boolean;
  safetyNote: string | null;
  expectedWeeklyChangeKg: number;
  fitnessGoal: FitnessGoal;
  proteinG: number;
  proteinRangeMinG: number;
  proteinRangeMaxG: number;
  proteinBasis: string;
  carbsG: number;
  fatG: number;
  fiberG: number;
  estimatedWeeksToGoal: number | null;
}

/**
 * Extracts the best verified body composition context from latest weight entry / Cult report.
 * Only applies body composition that matches the current weight snapshot (or latest scale entry).
 */
export function extractBodyComposition(
  latestWeight?: WeightEntry | null,
  latestCult?: CultAnalysisResult | null,
  currentWeightKg?: number
): BodyCompositionContext | undefined {
  const ext = latestCult?.extractedMetrics;
  const refWeight = latestWeight?.weightKg ?? currentWeightKg;
  const cultMatchesCurrent =
    !ext?.weightKg || !refWeight || Math.abs(ext.weightKg - refWeight) <= 2.5;

  const cultWeightMatchesExactly =
    !ext?.weightKg || !refWeight || Math.abs(ext.weightKg - refWeight) < 0.15;

  const bodyFatPercent =
    latestWeight?.bodyFatPercent ?? (cultMatchesCurrent ? ext?.bodyFatPercent : undefined);
  let leanBodyMassKg =
    latestWeight?.leanBodyMassKg ?? (cultWeightMatchesExactly ? ext?.leanBodyMassKg : undefined);

  // When weight changes since the last Cult scan, scale LBM from bodyFatPercent or Cult LBM ratio
  // so daily weight changes always update BMR, TDEE, and Daily Calorie Target.
  if (
    !leanBodyMassKg &&
    bodyFatPercent !== undefined &&
    bodyFatPercent > 3 &&
    bodyFatPercent < 70 &&
    refWeight &&
    refWeight > 20
  ) {
    leanBodyMassKg = round1(refWeight * (1 - bodyFatPercent / 100));
  } else if (
    !leanBodyMassKg &&
    cultMatchesCurrent &&
    ext?.leanBodyMassKg &&
    ext?.weightKg &&
    refWeight &&
    refWeight > 20
  ) {
    leanBodyMassKg = round1(ext.leanBodyMassKg * (refWeight / ext.weightKg));
  }

  const muscleMassKg =
    latestWeight?.muscleMassKg ?? (cultMatchesCurrent ? ext?.muscleMassKg : undefined);
  const skeletalMuscleKg =
    latestWeight?.skeletalMuscleKg ?? (cultMatchesCurrent ? ext?.skeletalMuscleKg : undefined);
  const bmrKcal = latestWeight?.bmrKcal ?? (cultMatchesCurrent ? ext?.bmrKcal : undefined);

  if (
    bodyFatPercent === undefined &&
    leanBodyMassKg === undefined &&
    muscleMassKg === undefined &&
    skeletalMuscleKg === undefined &&
    bmrKcal === undefined
  ) {
    return undefined;
  }

  return {
    bodyFatPercent,
    leanBodyMassKg,
    muscleMassKg,
    skeletalMuscleKg,
    bmrKcal,
  };
}

export function resolveFitnessGoal(profile: UserProfile): FitnessGoal {
  if (
    profile.fitnessGoal === 'weight_loss' ||
    profile.fitnessGoal === 'maintenance' ||
    profile.fitnessGoal === 'muscle_gain'
  ) {
    return profile.fitnessGoal;
  }
  const weightDiff = profile.goalWeightKg - profile.currentWeightKg;
  if (weightDiff < -0.2 || profile.weeklyPaceKg < -0.05) return 'weight_loss';
  if (weightDiff > 0.2 || profile.weeklyPaceKg > 0.05) return 'muscle_gain';
  return 'maintenance';
}

/**
 * Mifflin-St Jeor Basal Metabolic Rate (kcal/day)
 */
export function calculateBMR(
  weightKg: number,
  heightCm: number,
  age: number,
  gender: Gender
): number {
  if (weightKg <= 0 || heightCm <= 0 || age <= 0) return 0;
  const base = 10 * weightKg + 6.25 * heightCm - 5 * age;
  if (gender === 'male') return Math.round(base + 5);
  if (gender === 'female') return Math.round(base - 161);
  return Math.round(base - 78);
}

/**
 * Body-composition-aware BMR: uses Katch-McArdle (370 + 21.6 * LBM) when Lean Body Mass
 * or Body Fat % is available, otherwise falls back to Mifflin-St Jeor.
 */
export function calculateBMRWithDetails(
  weightKg: number,
  heightCm: number,
  age: number,
  gender: Gender,
  bodyComp?: BodyCompositionContext
): {
  bmr: number;
  method: 'Katch-McArdle (Body Composition)' | 'Mifflin-St Jeor';
  leanMassKg?: number;
} {
  let leanMassKg = bodyComp?.leanBodyMassKg;
  if (
    (leanMassKg === undefined || leanMassKg <= 10 || leanMassKg >= weightKg) &&
    bodyComp?.bodyFatPercent !== undefined &&
    bodyComp.bodyFatPercent > 3 &&
    bodyComp.bodyFatPercent < 70 &&
    weightKg > 20
  ) {
    leanMassKg = round1(weightKg * (1 - bodyComp.bodyFatPercent / 100));
  }

  if (leanMassKg !== undefined && leanMassKg > 15 && leanMassKg < weightKg) {
    return {
      bmr: Math.round(370 + 21.6 * leanMassKg),
      method: 'Katch-McArdle (Body Composition)',
      leanMassKg: round1(leanMassKg),
    };
  }

  return {
    bmr: calculateBMR(weightKg, heightCm, age, gender),
    method: 'Mifflin-St Jeor',
  };
}

/**
 * Total Daily Energy Expenditure (activity factor already includes habitual workouts & steps).
 */
export function calculateTDEE(profile: UserProfile, bodyComp?: BodyCompositionContext): number {
  const { bmr } = calculateBMRWithDetails(
    profile.currentWeightKg,
    profile.heightCm,
    profile.age,
    profile.gender,
    bodyComp
  );
  return Math.round(bmr * (ACTIVITY_MULTIPLIERS[profile.activityLevel] ?? 1.375));
}

/** Keep the pace direction and magnitude aligned with the goal and available pace choices. */
export function normalizeWeeklyPaceForGoal(
  goalWeightKg: number,
  currentWeightKg: number,
  weeklyPaceKg: number,
  explicitGoal?: FitnessGoal
): number {
  const pace = Number.isFinite(weeklyPaceKg) ? weeklyPaceKg : 0;
  if (explicitGoal === 'maintenance') return 0;

  const weightDiff = goalWeightKg - currentWeightKg;
  let goalDirection = Math.abs(weightDiff) < 0.2 ? 0 : Math.sign(weightDiff);
  if (explicitGoal === 'weight_loss') goalDirection = -1;
  if (explicitGoal === 'muscle_gain') goalDirection = 1;

  const direction = goalDirection || Math.sign(pace);
  const supportedPaces = direction > 0 ? [0, 0.25, 0.5] : [0, 0.25, 0.5, 0.75];
  const paceMagnitude = Math.abs(pace);
  const closestPace = supportedPaces.reduce((closest, p) =>
    Math.abs(p - paceMagnitude) < Math.abs(closest - paceMagnitude) ? p : closest
  );
  return direction * closestPace;
}

/**
 * Personalized Daily Nutrition Targets based on Personal Profile, Body Composition, Goal & Weekly Pace.
 * 1 kg of body mass change ≈ 7700 kcal; applies safe calorie floor AND safe max deficit caps.
 */
export function calculateDailyTargets(
  profile: UserProfile,
  bodyComp?: BodyCompositionContext
): DailyTargetsResult {
  const bmrDetails = calculateBMRWithDetails(
    profile.currentWeightKg,
    profile.heightCm,
    profile.age,
    profile.gender,
    bodyComp
  );
  const bmr = bmrDetails.bmr;
  const tdee = Math.round(bmr * (ACTIVITY_MULTIPLIERS[profile.activityLevel] ?? 1.375));

  const fitnessGoal = resolveFitnessGoal(profile);
  const weightDiff = profile.goalWeightKg - profile.currentWeightKg;
  const goalDirection =
    fitnessGoal === 'maintenance'
      ? 0
      : fitnessGoal === 'weight_loss'
      ? -1
      : fitnessGoal === 'muscle_gain'
      ? 1
      : Math.abs(weightDiff) < 0.2
      ? 0
      : Math.sign(weightDiff);

  const normalizedPace = normalizeWeeklyPaceForGoal(
    profile.goalWeightKg,
    profile.currentWeightKg,
    profile.weeklyPaceKg,
    profile.fitnessGoal
  );
  const paceKgPerWeek = Math.abs(normalizedPace);

  const requestedDailyDeltaKcal =
    goalDirection === 0 ? 0 : Math.round((goalDirection * paceKgPerWeek * 7700) / 7);

  // Enforce safe calorie floor AND maximum safe deficit/surplus caps
  const minFloor = profile.gender === 'female' ? 1200 : profile.gender === 'other' ? 1325 : 1450;
  const targetFloor = goalDirection <= 0 ? Math.min(minFloor, tdee) : minFloor;
  const maxSafeDeficit = Math.min(1000, Math.round(tdee * 0.3));
  const maxSafeSurplus = 550;

  let rawTarget = tdee + requestedDailyDeltaKcal;
  let safetyCapped = false;
  let safetyNote: string | null = null;

  if (goalDirection < 0) {
    const minFromDeficitCap = tdee - maxSafeDeficit;
    const effectiveMin = Math.max(targetFloor, minFromDeficitCap);
    if (rawTarget < effectiveMin) {
      rawTarget = effectiveMin;
      safetyCapped = true;
      safetyNote =
        effectiveMin === targetFloor
          ? `Calorie target floored at ${targetFloor.toLocaleString()} kcal/day to prevent under-eating and preserve metabolic health.`
          : `Daily deficit safely capped at ${maxSafeDeficit} kcal/day (~30% below maintenance) to protect lean muscle mass.`;
    }
  } else if (goalDirection > 0 && requestedDailyDeltaKcal > maxSafeSurplus) {
    rawTarget = tdee + maxSafeSurplus;
    safetyCapped = true;
    safetyNote = `Surplus capped at +${maxSafeSurplus} kcal/day for lean muscle gain without excess fat storage.`;
  } else if (goalDirection === 0) {
    rawTarget = tdee;
  }

  const targetCalories = Math.max(targetFloor, Math.round(rawTarget));
  const dailyDeltaKcal = targetCalories - tdee;
  const expectedWeeklyChangeKg = round2((dailyDeltaKcal * 7) / 7700);

  // Personalized Protein Requirement (uses Lean Body Mass when available, otherwise reference body weight)
  let proteinG: number;
  let proteinRangeMinG: number;
  let proteinRangeMaxG: number;
  let proteinBasis: string;

  if (bmrDetails.leanMassKg !== undefined) {
    const lbm = bmrDetails.leanMassKg;
    const mult =
      fitnessGoal === 'weight_loss' ? 2.2 : fitnessGoal === 'muscle_gain' ? 2.0 : 1.8;
    const minMult = mult - 0.2;
    const maxMult = mult + 0.2;
    proteinG = Math.round(Math.max(60, Math.min(240, lbm * mult)));
    proteinRangeMinG = Math.round(Math.max(55, Math.min(220, lbm * minMult)));
    proteinRangeMaxG = Math.round(Math.max(65, Math.min(250, lbm * maxMult)));
    proteinBasis = `${lbm} kg lean body mass × ${mult} g/kg (${
      fitnessGoal === 'weight_loss'
        ? 'muscle preservation in deficit'
        : fitnessGoal === 'muscle_gain'
        ? 'hypertrophy support'
        : 'lean mass maintenance'
    })`;
  } else {
    const refWeight = Math.min(profile.currentWeightKg, Math.max(profile.goalWeightKg, 45));
    const mult =
      fitnessGoal === 'weight_loss' ? 1.85 : fitnessGoal === 'muscle_gain' ? 1.8 : 1.65;
    const minMult = mult - 0.2;
    const maxMult = mult + 0.2;
    proteinG = Math.round(Math.max(60, Math.min(240, refWeight * mult)));
    proteinRangeMinG = Math.round(Math.max(55, Math.min(220, refWeight * minMult)));
    proteinRangeMaxG = Math.round(Math.max(65, Math.min(250, refWeight * maxMult)));
    proteinBasis = `${round1(refWeight)} kg reference weight × ${mult} g/kg (${
      fitnessGoal === 'weight_loss'
        ? 'fat-loss muscle retention'
        : fitnessGoal === 'muscle_gain'
        ? 'muscle gain'
        : 'maintenance'
    })`;
  }

  // Fat: 25% of target calories (minimum ~35g for essential fatty acids/hormones)
  const fatG = Math.max(35, Math.round((targetCalories * 0.25) / 9));

  // Carbs: remaining calories
  const remainingKcal = Math.max(200, targetCalories - proteinG * 4 - fatG * 9);
  const carbsG = Math.round(remainingKcal / 4);

  // Fiber: evidence-based 14g per 1000 kcal (clamped 22-45g)
  const fiberG = Math.round(Math.max(22, Math.min(45, (targetCalories / 1000) * 14)));

  const effectivePace = Math.abs(expectedWeeklyChangeKg);
  const estimatedWeeksToGoal =
    Math.abs(weightDiff) < 0.2
      ? 0
      : effectivePace > 0.05
      ? Math.ceil(Math.abs(weightDiff) / effectivePace)
      : null;

  return {
    bmr,
    bmrMethod: bmrDetails.method,
    tdee,
    maintenanceCalories: tdee,
    targetCalories,
    dailyDeltaKcal,
    requestedDailyDeltaKcal,
    safetyCapped,
    safetyNote,
    expectedWeeklyChangeKg,
    fitnessGoal,
    proteinG,
    proteinRangeMinG,
    proteinRangeMaxG,
    proteinBasis,
    carbsG,
    fatG,
    fiberG,
    estimatedWeeksToGoal,
  };
}

/**
 * Stride length in meters calibrated from height and gender
 */
export function calculateStrideLengthMeters(heightCm: number, gender: Gender): number {
  if (heightCm <= 0) return 0.72;
  const factor = gender === 'female' ? 0.413 : 0.415;
  return round2((heightCm * factor) / 100);
}

const STEP_PACE_CONFIG: Record<
  StepPace,
  { strideFactor: number; kcalPerKgKm: number; stepsPerMin: number }
> = {
  slow: { strideFactor: 0.94, kcalPerKgKm: 0.58, stepsPerMin: 80 },
  normal: { strideFactor: 1.0, kcalPerKgKm: 0.72, stepsPerMin: 105 },
  fast: { strideFactor: 1.12, kcalPerKgKm: 0.88, stepsPerMin: 130 },
};

/**
 * Exact step distance (km), calories burned, and estimated active duration from steps + pace + body metrics.
 * Walking energy cost scales with body weight, stride (height + gender), and pace.
 */
export function calculateStepMetrics(
  steps: number,
  weightKg: number,
  heightCm: number,
  gender: Gender,
  pace: StepPace = 'normal'
): {
  strideMeters: number;
  distanceKm: number;
  caloriesBurned: number;
  estimatedMinutes: number;
  durationSeconds: number;
} {
  const safeSteps = Math.max(0, Math.floor(steps));
  const safeWeight = Math.max(30, weightKg);
  const cfg = STEP_PACE_CONFIG[pace] ?? STEP_PACE_CONFIG.normal;
  const strideMeters = round2(calculateStrideLengthMeters(heightCm, gender) * cfg.strideFactor);
  const distanceKm = round2((safeSteps * strideMeters) / 1000);
  const caloriesBurned = Math.round(distanceKm * safeWeight * cfg.kcalPerKgKm);
  const estimatedMinutes = safeSteps > 0 ? Math.max(1, Math.round(safeSteps / cfg.stepsPerMin)) : 0;
  const durationSeconds = estimatedMinutes * 60;
  return { strideMeters, distanceKm, caloriesBurned, estimatedMinutes, durationSeconds };
}

/**
 * Get the gram weight for 1 unit of a specific food item
 */
export function getUnitGramWeight(
  unit: FoodUnit,
  unitWeights: Partial<Record<FoodUnit, number>>
): number {
  if (unit in UNIVERSAL_UNIT_GRAMS) {
    return UNIVERSAL_UNIT_GRAMS[unit as keyof typeof UNIVERSAL_UNIT_GRAMS];
  }
  const custom = unitWeights[unit];
  if (typeof custom === 'number' && custom > 0) {
    return custom;
  }
  // Sensible household fallbacks if unit wasn't explicitly defined
  const fallbackMap: Record<string, number> = {
    piece: 60,
    bowl: 150,
    cup: 200,
    plate: 280,
    tbsp: 15,
    tsp: 5,
    slice: 30,
    scoop: 30,
    glass: 250,
  };
  return fallbackMap[unit] ?? 100;
}

/**
 * Available units for any food item: always includes natural item units + universal g, kg, oz, lb, ml
 */
export function getAvailableUnitsForFood(food: Pick<FoodCatalogItem, 'unitWeights' | 'defaultUnit'>): FoodUnit[] {
  const naturalUnits = Object.entries(food.unitWeights || {})
    .filter(([, grams]) => typeof grams === 'number' && grams > 0)
    .map(([unit]) => unit as FoodUnit);

  const universalUnits: FoodUnit[] = ['g', 'kg', 'oz', 'lb', 'ml'];
  const ordered: FoodUnit[] = [];

  if (food.defaultUnit && !ordered.includes(food.defaultUnit)) {
    ordered.push(food.defaultUnit);
  }
  for (const u of naturalUnits) {
    if (!ordered.includes(u)) ordered.push(u);
  }
  for (const u of universalUnits) {
    if (!ordered.includes(u)) ordered.push(u);
  }
  return ordered;
}

/**
 * Real-time multi-unit nutrition calculation.
 * E.g. switching from 100 g to 1 kg scales every nutrient by exactly 10x.
 */
export function calculateFoodNutrition(
  per100g: NutritionPer100g,
  unitWeights: Partial<Record<FoodUnit, number>>,
  unit: FoodUnit,
  quantity: number
): {
  gramsEquivalent: number;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
} {
  const safeQty = Number.isFinite(quantity) && quantity > 0 ? quantity : 0;
  const gramsPerUnit = getUnitGramWeight(unit, unitWeights);
  const gramsEquivalent = round1(safeQty * gramsPerUnit);
  const factor = gramsEquivalent / 100;

  return {
    gramsEquivalent,
    calories: Math.round(per100g.calories * factor),
    protein: round1(per100g.protein * factor),
    carbs: round1(per100g.carbs * factor),
    fat: round1(per100g.fat * factor),
    fiber: round1(per100g.fiber * factor),
  };
}

/**
 * Exact Gym Workout Calorie Burn & Volume Calculation
 * Uses standard Compendium of Physical Activities MET formula:
 *   kcal/min = (MET * 3.5 * bodyWeightKg) / 200
 * For strength sets: each completed set accounts for active time-under-tension (~4s/rep) +
 * brief metabolic elevation / recovery (~1.1 min total per working set) plus mechanical work tonnage bonus.
 * For cardio/HIIT sets: uses logged durationMin directly with the exercise MET.
 */
export function calculateExerciseCalories(
  exercise: WorkoutExerciseLog,
  bodyWeightKg: number
): {
  completedSets: number;
  totalReps: number;
  volumeKg: number;
  estimatedMinutes: number;
  caloriesBurned: number;
} {
  const safeBodyWeight = Math.max(35, bodyWeightKg);
  const completed = exercise.sets.filter((s) => s.completed);
  const completedSets = completed.length;
  if (completedSets === 0) {
    return {
      completedSets: 0,
      totalReps: 0,
      volumeKg: 0,
      estimatedMinutes: 0,
      caloriesBurned: 0,
    };
  }

  if (exercise.aiBurnStatus === 'pending') {
    return {
      completedSets,
      totalReps: completed.reduce((sum, s) => sum + Math.max(0, s.reps), 0),
      volumeKg: Math.round(
        completed.reduce((sum, s) => sum + Math.max(0, s.reps) * Math.max(0, s.weightKg), 0)
      ),
      estimatedMinutes: 0,
      caloriesBurned: 0,
    };
  }

  let totalReps = 0;
  let volumeKg = 0;
  let estimatedMinutes = 0;

  if (exercise.category === 'cardio' || exercise.category === 'hiit') {
    for (const set of completed) {
      const mins = set.durationMin && set.durationMin > 0 ? set.durationMin : Math.max(1, set.reps * 0.5);
      estimatedMinutes += mins;
      totalReps += set.reps || 0;
    }
    if (
      exercise.aiBurnStatus === 'analyzed' &&
      typeof exercise.aiCaloriesBurned === 'number' &&
      Number.isFinite(exercise.aiCaloriesBurned)
    ) {
      return {
        completedSets,
        totalReps,
        volumeKg: 0,
        estimatedMinutes: round1(estimatedMinutes),
        caloriesBurned: Math.max(0, Math.round(exercise.aiCaloriesBurned)),
      };
    }
    const kcalPerMin = (exercise.met * 3.5 * safeBodyWeight) / 200;
    return {
      completedSets,
      totalReps,
      volumeKg: 0,
      estimatedMinutes: round1(estimatedMinutes),
      caloriesBurned: Math.round(kcalPerMin * estimatedMinutes),
    };
  }

  // Strength & Core
  for (const set of completed) {
    const reps = Math.max(0, set.reps);
    const weight = Math.max(0, set.weightKg);
    totalReps += reps;
    volumeKg += reps * weight;
    // Active set duration (~4 sec/rep) + elevated EPOC/rest window (1.15 min/set)
    const setMinutes = (reps * 4) / 60 + 1.15;
    estimatedMinutes += setMinutes;
  }

  if (
    exercise.aiBurnStatus === 'analyzed' &&
    typeof exercise.aiCaloriesBurned === 'number' &&
    Number.isFinite(exercise.aiCaloriesBurned)
  ) {
    return {
      completedSets,
      totalReps,
      volumeKg: Math.round(volumeKg),
      estimatedMinutes: round1(estimatedMinutes),
      caloriesBurned: Math.max(0, Math.round(exercise.aiCaloriesBurned)),
    };
  }

  const kcalPerMin = (exercise.met * 3.5 * safeBodyWeight) / 200;
  // Mechanical work adjustment: lifting heavier loads increases metabolic cost slightly
  const tonnageBonusKcal = volumeKg * 0.0045;
  const caloriesBurned = Math.round(kcalPerMin * estimatedMinutes + tonnageBonusKcal);

  return {
    completedSets,
    totalReps,
    volumeKg: Math.round(volumeKg),
    estimatedMinutes: round1(estimatedMinutes),
    caloriesBurned,
  };
}

export function calculateWorkoutTotals(
  exercises: WorkoutExerciseLog[],
  bodyWeightKg: number
): {
  completedSets: number;
  totalSets: number;
  totalReps: number;
  totalVolumeKg: number;
  estimatedMinutes: number;
  caloriesBurned: number;
} {
  let completedSets = 0;
  let totalSets = 0;
  let totalReps = 0;
  let totalVolumeKg = 0;
  let estimatedMinutes = 0;
  let caloriesBurned = 0;

  for (const ex of exercises) {
    totalSets += ex.sets.length;
    const stats = calculateExerciseCalories(ex, bodyWeightKg);
    completedSets += stats.completedSets;
    totalReps += stats.totalReps;
    totalVolumeKg += stats.volumeKg;
    estimatedMinutes += stats.estimatedMinutes;
    caloriesBurned += stats.caloriesBurned;
  }

  return {
    completedSets,
    totalSets,
    totalReps,
    totalVolumeKg,
    estimatedMinutes: round1(estimatedMinutes),
    caloriesBurned,
  };
}

export function formatDateISO(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getRecentDates(days = 7, anchorDate = new Date()): string[] {
  const result: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const dt = new Date(anchorDate);
    dt.setDate(anchorDate.getDate() - i);
    result.push(formatDateISO(dt));
  }
  return result;
}

const PORTION_SIZE_FOOD_PATTERN =
  /\b(dosa|poori|puri|chapati|chapathi|roti|phulka|pulka|paratha|parotta|naan|kulcha|bhakri|thepla|bhatura|bhatoora|idli|vada|uttapam|uthappam|appam|pesarattu|adai|pancake|crepe|tortilla|pita|samosa|kachori|burger|pizza|sandwich)\b/i;

/**
 * Small / Medium / Large portion scaling applies only to discrete foods whose piece/plate size
 * naturally varies (e.g. Dosa, Poori, Chapati, Phulka, Roti, Paratha, Idli, Vada), and only
 * when logged by discrete unit ('piece', 'plate', 'slice') or unspecified in manual dish entry.
 */
export function supportsPortionSize(foodName: string, unit?: FoodUnit): boolean {
  if (!PORTION_SIZE_FOOD_PATTERN.test(foodName || '')) {
    return false;
  }
  if (!unit) return true;
  return unit === 'piece' || unit === 'plate' || unit === 'slice';
}
