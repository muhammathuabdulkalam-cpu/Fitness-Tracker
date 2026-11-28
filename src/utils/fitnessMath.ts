import type {
  ActivityLevel,
  FoodCatalogItem,
  FoodUnit,
  Gender,
  NutritionPer100g,
  UserProfile,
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
 * Total Daily Energy Expenditure (baseline before explicit tracked workouts/extra steps)
 */
export function calculateTDEE(profile: UserProfile): number {
  const bmr = calculateBMR(
    profile.currentWeightKg,
    profile.heightCm,
    profile.age,
    profile.gender
  );
  return Math.round(bmr * (ACTIVITY_MULTIPLIERS[profile.activityLevel] ?? 1.375));
}

/** Keep the pace direction and magnitude aligned with the goal and available pace choices. */
export function normalizeWeeklyPaceForGoal(
  goalWeightKg: number,
  currentWeightKg: number,
  weeklyPaceKg: number
): number {
  const pace = Number.isFinite(weeklyPaceKg) ? weeklyPaceKg : 0;
  const weightDiff = goalWeightKg - currentWeightKg;
  const goalDirection = Math.abs(weightDiff) < 0.2 ? 0 : Math.sign(weightDiff);
  const direction = goalDirection || Math.sign(pace);
  const supportedPaces = direction > 0 ? [0, 0.25, 0.5] : [0, 0.25, 0.5, 0.75];
  const paceMagnitude = Math.abs(pace);
  const closestPace = supportedPaces.reduce((closest, pace) =>
    Math.abs(pace - paceMagnitude) < Math.abs(closest - paceMagnitude) ? pace : closest
  );
  return direction * closestPace;
}

/**
 * Personalized Daily Nutrition Targets based on Goal Weight and Weekly Pace
 * 1 kg of body mass change ≈ 7700 kcal; goal direction selects deficit or surplus.
 */
export function calculateDailyTargets(profile: UserProfile): {
  bmr: number;
  tdee: number;
  targetCalories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  fiberG: number;
  estimatedWeeksToGoal: number | null;
} {
  const bmr = calculateBMR(
    profile.currentWeightKg,
    profile.heightCm,
    profile.age,
    profile.gender
  );
  const tdee = calculateTDEE(profile);

  const weightDiff = profile.goalWeightKg - profile.currentWeightKg;
  const goalDirection = Math.abs(weightDiff) < 0.2 ? 0 : Math.sign(weightDiff);
  const paceKgPerWeek = Math.abs(
    normalizeWeeklyPaceForGoal(
      profile.goalWeightKg,
      profile.currentWeightKg,
      profile.weeklyPaceKg
    )
  );
  const dailyDelta =
    goalDirection === 0 ? 0 : Math.round((goalDirection * paceKgPerWeek * 7700) / 7);

  // Enforce a safe calorie floor while keeping cuts at or below maintenance.
  const minFloor = profile.gender === 'female' ? 1200 : 1450;
  // When maintenance is already below the usual floor, never turn a cut into a surplus.
  const targetFloor = goalDirection <= 0 ? Math.min(minFloor, tdee) : minFloor;
  const targetCalories = Math.max(targetFloor, Math.round(tdee + dailyDelta));

  // Protein: 1.8g/kg goal weight during cut, 1.6g/kg during maintenance/gain (clamped sensibly)
  const refWeight = Math.min(profile.currentWeightKg, Math.max(profile.goalWeightKg, 45));
  const proteinMultiplier = weightDiff < -0.5 ? 1.85 : 1.65;
  const proteinG = Math.round(Math.max(60, Math.min(240, refWeight * proteinMultiplier)));

  // Fat: 25% of target calories
  const fatG = Math.round((targetCalories * 0.25) / 9);

  // Carbs: remaining calories
  const remainingKcal = Math.max(200, targetCalories - proteinG * 4 - fatG * 9);
  const carbsG = Math.round(remainingKcal / 4);
  const fiberG = profile.gender === 'female' ? 28 : 34;

  const estimatedWeeksToGoal =
    Math.abs(weightDiff) < 0.2
      ? 0
      : paceKgPerWeek > 0
        ? Math.ceil(Math.abs(weightDiff) / paceKgPerWeek)
        : null;

  return {
    bmr,
    tdee,
    targetCalories,
    proteinG,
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

/**
 * Exact step distance (km) and calories burned from steps
 * Walking energy cost ≈ 0.72 kcal / kg / km (net walking expenditure)
 */
export function calculateStepMetrics(
  steps: number,
  weightKg: number,
  heightCm: number,
  gender: Gender
): {
  strideMeters: number;
  distanceKm: number;
  caloriesBurned: number;
} {
  const safeSteps = Math.max(0, Math.floor(steps));
  const safeWeight = Math.max(30, weightKg);
  const strideMeters = calculateStrideLengthMeters(heightCm, gender);
  const distanceKm = round2((safeSteps * strideMeters) / 1000);
  const caloriesBurned = Math.round(distanceKm * safeWeight * 0.72);
  return { strideMeters, distanceKm, caloriesBurned };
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
