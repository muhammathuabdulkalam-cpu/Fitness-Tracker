import type {
  CultAnalysisResult,
  DailyStepsRecord,
  DailyWorkoutLog,
  FoodLogEntry,
  MealType,
  UserProfile,
  WeightEntry,
} from '../types/fitness';
import {
  calculateBMI,
  calculateStepMetrics,
  calculateWorkoutTotals,
  formatDateISO,
  getRecentDates,
  round1,
  round2,
  type BodyCompositionContext,
  type DailyTargetsResult,
} from './fitnessMath';

export type AlertSeverity = 'informational' | 'advisory' | 'warning' | 'critical';

export interface HealthAlert {
  id: string;
  severity: AlertSeverity;
  category: 'crash_diet' | 'protein' | 'macros' | 'weight_pace' | 'body_composition' | 'progress';
  title: string;
  issue: string;
  whyItMatters: string;
  triggeredBy: string;
  action: string;
}

export interface ProteinFoodSuggestion {
  name: string;
  serving: string;
  proteinG: number;
  calories: number;
  dietTag: 'Veg' | 'Egg' | 'Non-Veg';
}

export interface SmartProteinStatus {
  targetG: number;
  rangeMinG: number;
  rangeMaxG: number;
  consumedG: number;
  remainingG: number;
  percentMet: number;
  basis: string;
  consistentLowDays: number;
  status: 'met' | 'on_track' | 'falling_behind' | 'consistently_low';
  whyItMatters: string;
  suggestions: ProteinFoodSuggestion[];
}

export interface PersonalizedRecommendation {
  id: string;
  domain: 'weight_management' | 'body_composition' | 'nutrition' | 'workout';
  domainLabel: string;
  title: string;
  summary: string;
  triggeredBy: string;
  whyDisplayed: string;
  action: string;
}

export type DayPhase = 'morning' | 'afternoon' | 'evening' | 'end_of_day' | 'upcoming' | 'empty_past';

export interface GuidancePromptSection {
  id: 'nutrition' | 'protein' | 'weight_pace' | 'activity_body';
  heading: string;
  status: 'good' | 'attention' | 'warning' | 'critical';
  message: string;
}

export interface DailyGuidancePrompt {
  timeWindowLabel: string;
  headline: string;
  promptText: string;
  daysSinceLastWeighIn: number | null;
  sections: GuidancePromptSection[];
  focusChips: string[];
  nextStep: string;
}

export interface HealthMonitorReport {
  dayPhase: DayPhase;
  completedMeals: MealType[];
  remainingMeals: MealType[];
  dailyGuidancePrompt: DailyGuidancePrompt;
  alerts: HealthAlert[];
  proteinStatus: SmartProteinStatus;
  recommendations: PersonalizedRecommendation[];
}

const MEAL_ORDER: MealType[] = ['breakfast', 'lunch', 'evening_snack', 'dinner'];
const MEAL_NAMES: Record<MealType, string> = {
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  evening_snack: 'Evening Snacks',
  dinner: 'Dinner',
};

const PROTEIN_FOOD_POOL: ProteinFoodSuggestion[] = [
  { name: 'Grilled Chicken Breast', serving: '150 g cooked', proteinG: 46, calories: 248, dietTag: 'Non-Veg' },
  { name: 'Whey Protein Scoop (Water)', serving: '1 scoop (30 g)', proteinG: 24, calories: 120, dietTag: 'Veg' },
  { name: 'Low-Fat Paneer / Tofu', serving: '150 g', proteinG: 27, calories: 330, dietTag: 'Veg' },
  { name: 'Boiled Eggs + Egg Whites', serving: '2 whole + 3 whites', proteinG: 23, calories: 195, dietTag: 'Egg' },
  { name: 'Greek Yogurt / Hung Curd', serving: '200 g bowl', proteinG: 18, calories: 140, dietTag: 'Veg' },
  { name: 'Roasted Chana / Soya Chunks', serving: '50 g dry soya', proteinG: 26, calories: 172, dietTag: 'Veg' },
  { name: 'Grilled Fish / Rohu / Salmon', serving: '150 g fillet', proteinG: 32, calories: 230, dietTag: 'Non-Veg' },
];

export function evaluateDayPhase(
  selectedDate: string,
  dayLogs: FoodLogEntry[],
  now: Date
): {
  dayPhase: DayPhase;
  completedMeals: MealType[];
  remainingMeals: MealType[];
} {
  const todayISO = formatDateISO(now);
  const loggedSet = new Set<MealType>(dayLogs.map((l) => l.meal));
  const completedMeals = MEAL_ORDER.filter((m) => loggedSet.has(m));
  const remainingMeals = MEAL_ORDER.filter((m) => !loggedSet.has(m));

  if (selectedDate > todayISO) {
    return { dayPhase: 'upcoming', completedMeals, remainingMeals };
  }
  if (selectedDate < todayISO) {
    return {
      dayPhase: dayLogs.length === 0 ? 'empty_past' : 'end_of_day',
      completedMeals,
      remainingMeals,
    };
  }

  const hour = now.getHours();
  if (hour >= 21 || (loggedSet.has('dinner') && hour >= 19)) {
    return { dayPhase: 'end_of_day', completedMeals, remainingMeals };
  }
  if (hour >= 17) {
    return { dayPhase: 'evening', completedMeals, remainingMeals };
  }
  if (hour >= 12) {
    return { dayPhase: 'afternoon', completedMeals, remainingMeals };
  }
  return { dayPhase: 'morning', completedMeals, remainingMeals };
}

function summarizeDailyNutrition(foodLogs: FoodLogEntry[]) {
  const byDate = new Map<string, { calories: number; protein: number; carbs: number; fat: number; meals: Set<MealType> }>();
  for (const log of foodLogs) {
    if (!log.date) continue;
    const cur = byDate.get(log.date) ?? {
      calories: 0,
      protein: 0,
      carbs: 0,
      fat: 0,
      meals: new Set<MealType>(),
    };
    cur.calories += log.calories;
    cur.protein = round1(cur.protein + log.protein);
    cur.carbs = round1(cur.carbs + log.carbs);
    cur.fat = round1(cur.fat + log.fat);
    cur.meals.add(log.meal);
    byDate.set(log.date, cur);
  }
  return byDate;
}

function computeRecentWeightTrend(weightEntries: WeightEntry[]): {
  weeklyRateKg: number | null;
  spanDays: number;
  deltaKg: number;
  muscleDeltaKg: number | null;
  fatDeltaPct: number | null;
} {
  if (weightEntries.length < 2) {
    return { weeklyRateKg: null, spanDays: 0, deltaKg: 0, muscleDeltaKg: null, fatDeltaPct: null };
  }
  const sorted = [...weightEntries].sort((a, b) => a.date.localeCompare(b.date));
  const latest = sorted[sorted.length - 1];
  // Compare against an entry at least 5 days earlier (up to ~28 days back) for reliable weekly rate
  const latestMs = new Date(`${latest.date}T00:00:00`).getTime();
  let anchor = sorted[0];
  for (let i = sorted.length - 2; i >= 0; i--) {
    const candidateMs = new Date(`${sorted[i].date}T00:00:00`).getTime();
    const diffDays = (latestMs - candidateMs) / (1000 * 60 * 60 * 24);
    if (diffDays >= 5) {
      anchor = sorted[i];
      if (diffDays >= 7 && diffDays <= 28) break;
    }
  }
  const anchorMs = new Date(`${anchor.date}T00:00:00`).getTime();
  const spanDays = Math.round((latestMs - anchorMs) / (1000 * 60 * 60 * 24));
  const deltaKg = round1(latest.weightKg - anchor.weightKg);
  const weeklyRateKg = spanDays >= 4 ? round2((deltaKg / spanDays) * 7) : null;

  const muscleEntries = sorted.filter((w) => typeof w.muscleMassKg === 'number');
  const muscleDeltaKg =
    muscleEntries.length >= 2
      ? round1(
          (muscleEntries[muscleEntries.length - 1].muscleMassKg ?? 0) -
            (muscleEntries[0].muscleMassKg ?? 0)
        )
      : null;

  const fatEntries = sorted.filter((w) => typeof w.bodyFatPercent === 'number');
  const fatDeltaPct =
    fatEntries.length >= 2
      ? round1(
          (fatEntries[fatEntries.length - 1].bodyFatPercent ?? 0) -
            (fatEntries[0].bodyFatPercent ?? 0)
        )
      : null;

  return { weeklyRateKg, spanDays, deltaKg, muscleDeltaKg, fatDeltaPct };
}

export function buildHealthMonitorReport(params: {
  selectedDate: string;
  now?: Date;
  profile: UserProfile;
  targets: DailyTargetsResult;
  bodyComp?: BodyCompositionContext;
  foodLogs: FoodLogEntry[];
  weightEntries: WeightEntry[];
  stepsByDate: Record<string, DailyStepsRecord>;
  workoutsByDate: Record<string, DailyWorkoutLog>;
  latestCultAnalysis?: CultAnalysisResult | null;
}): HealthMonitorReport {
  const {
    selectedDate,
    now = new Date(),
    profile,
    targets,
    bodyComp,
    foodLogs,
    weightEntries,
    stepsByDate,
    workoutsByDate,
    latestCultAnalysis,
  } = params;

  const todayISO = formatDateISO(now);
  const dayLogs = foodLogs.filter((f) => f.date === selectedDate);
  const { dayPhase, completedMeals, remainingMeals } = evaluateDayPhase(selectedDate, dayLogs, now);

  const dayTotals = dayLogs.reduce(
    (acc, f) => ({
      calories: acc.calories + f.calories,
      protein: round1(acc.protein + f.protein),
      carbs: round1(acc.carbs + f.carbs),
      fat: round1(acc.fat + f.fat),
      fiber: round1(acc.fiber + f.fiber),
    }),
    { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 }
  );

  const byDate = summarizeDailyNutrition(foodLogs);
  // Only treat past days with >= 2 logged meals as complete days for multi-day under-eating patterns,
  // so busy days where the user skipped logging or only logged 1 quick snack don't cause false alarms.
  const pastLoggedDates = Array.from(byDate.keys())
    .filter((d) => d < todayISO && (byDate.get(d)?.meals.size ?? 0) >= 2)
    .sort((a, b) => b.localeCompare(a))
    .slice(0, 7);

  // Count multi-day low-calorie and low-protein patterns on COMPLETED past days
  const minSafeFloor = profile.gender === 'female' ? 1200 : profile.gender === 'other' ? 1325 : 1450;
  const severeCrashDays = pastLoggedDates.filter((d) => {
    const cal = byDate.get(d)?.calories ?? 0;
    return cal > 0 && (cal < 1050 || cal < Math.round(targets.bmr * 0.6));
  });
  const lowCalorieDays = pastLoggedDates.filter((d) => {
    const cal = byDate.get(d)?.calories ?? 0;
    return cal > 0 && cal < Math.min(minSafeFloor, Math.round(targets.targetCalories * 0.75));
  });
  const lowProteinDays = pastLoggedDates.filter((d) => {
    const p = byDate.get(d)?.protein ?? 0;
    const cal = byDate.get(d)?.calories ?? 0;
    return cal > 0 && p < Math.round(targets.proteinG * 0.7);
  });

  const sortedWeights = [...weightEntries].sort((a, b) => a.date.localeCompare(b.date));
  const latestWeightEntry = sortedWeights[sortedWeights.length - 1];
  const currentWeightKg = latestWeightEntry?.weightKg ?? profile.currentWeightKg;
  const bmiInfo = calculateBMI(currentWeightKg, profile.heightCm);
  const weightTrend = computeRecentWeightTrend(sortedWeights);

  const alerts: HealthAlert[] = [];

  // --- A. IMMEDIATE SEVERE RISK CHECKS (run regardless of time of day) ---
  if (bmiInfo.bmi > 0 && bmiInfo.bmi < 18.5 && targets.fitnessGoal === 'weight_loss') {
    alerts.push({
      id: 'underweight-cut-risk',
      severity: 'critical',
      category: 'weight_pace',
      title: 'Weight-loss target while BMI is underweight',
      issue: `Your current BMI is ${bmiInfo.bmi} (below 18.5), yet your goal is set to further weight loss.`,
      whyItMatters:
        'Calorie restriction at an underweight BMI increases risks of lean muscle loss, fatigue, and nutrient deficiencies.',
      triggeredBy: `BMI ${bmiInfo.bmi} (${currentWeightKg} kg at ${profile.heightCm} cm) & goal weight ${profile.goalWeightKg} kg`,
      action:
        'Update your goal weight or switch your goal to Maintenance / Lean Gain, and consult a healthcare professional if unintentional weight loss continues.',
    });
  }

  if (
    weightTrend.weeklyRateKg !== null &&
    targets.fitnessGoal === 'weight_loss' &&
    (weightTrend.weeklyRateKg < -Math.max(1.25, currentWeightKg * 0.015))
  ) {
    alerts.push({
      id: 'rapid-weight-loss',
      severity: 'critical',
      category: 'weight_pace',
      title: 'Rapid weight-loss pace detected',
      issue: `You are losing about ${Math.abs(weightTrend.weeklyRateKg).toFixed(2)} kg/week (${Math.abs(
        weightTrend.deltaKg
      )} kg over ${weightTrend.spanDays} days).`,
      whyItMatters:
        'Losing more than 1–1.5% of body weight per week substantially increases lean muscle loss, metabolic slowdown, and rebound fatigue.',
      triggeredBy: `Weight history rate: ${weightTrend.weeklyRateKg} kg/wk vs safe ceiling ~${round2(
        currentWeightKg * 0.01
      )}–1.0 kg/wk`,
      action:
        'Increase daily calories by 200–300 kcal and keep protein near your daily target to slow fat loss to a sustainable pace.',
    });
  }

  if (severeCrashDays.length >= 2) {
    alerts.push({
      id: 'multi-day-crash-diet',
      severity: 'critical',
      category: 'crash_diet',
      title: 'Repeated severely low-calorie days detected',
      issue: `${severeCrashDays.length} recent logged days fell below 1,050 kcal (far below your ${targets.bmr.toLocaleString()} kcal BMR).`,
      whyItMatters:
        'Sustained intake below basal metabolic needs impairs workout recovery, drops lean mass, and causes micronutrient shortfalls.',
      triggeredBy: `${severeCrashDays.length} recent days (${severeCrashDays.join(', ')}) under 1,050 kcal`,
      action: `Raise daily meals toward your ${targets.targetCalories.toLocaleString()} kcal target and avoid skipping full meals.`,
    });
  } else if (lowCalorieDays.length >= 2) {
    alerts.push({
      id: 'multi-day-low-calories',
      severity: 'warning',
      category: 'crash_diet',
      title: 'Consistently under-eating your calorie target',
      issue: `${lowCalorieDays.length} recent days ended well below your safe calorie threshold (${minSafeFloor} kcal).`,
      whyItMatters:
        'Repeatedly oversized deficits reduce training intensity and increase the share of weight lost from muscle rather than body fat.',
      triggeredBy: `Recent low-calorie days: ${lowCalorieDays.join(', ')}`,
      action: `Add a balanced snack or larger protein + complex carb portion to hit ~${targets.targetCalories.toLocaleString()} kcal/day.`,
    });
  }

  if (
    weightTrend.muscleDeltaKg !== null &&
    weightTrend.deltaKg <= -0.5 &&
    weightTrend.muscleDeltaKg <= -0.4 &&
    Math.abs(weightTrend.muscleDeltaKg) / Math.max(0.5, Math.abs(weightTrend.deltaKg)) > 0.45
  ) {
    alerts.push({
      id: 'muscle-loss-trend',
      severity: 'warning',
      category: 'body_composition',
      title: 'Weight drop includes noticeable muscle mass reduction',
      issue: `Scale records show ${weightTrend.deltaKg} kg weight change alongside ${weightTrend.muscleDeltaKg} kg muscle mass change.`,
      whyItMatters:
        'During fat loss, preserving skeletal muscle keeps resting metabolism higher and supports strength and long-term weight maintenance.',
      triggeredBy: `Body composition trend: Muscle ${weightTrend.muscleDeltaKg} kg vs Weight ${weightTrend.deltaKg} kg`,
      action: `Prioritize your ${targets.proteinG} g daily protein goal, include 3+ resistance training sessions weekly, and avoid deficits larger than 500–750 kcal/day.`,
    });
  }

  if (lowProteinDays.length >= 2) {
    alerts.push({
      id: 'consistent-low-protein',
      severity: 'warning',
      category: 'protein',
      title: 'Consistently low protein intake across recent days',
      issue: `${lowProteinDays.length} recent logged days fell below 70% of your ${targets.proteinG} g personal protein target.`,
      whyItMatters:
        'Inadequate protein makes it harder to retain lean muscle mass, reduces satiety, and slows recovery between workouts.',
      triggeredBy: `Protein < ${Math.round(targets.proteinG * 0.7)} g on ${lowProteinDays.join(', ')}`,
      action: 'Include a 25–40 g protein anchor in every meal (Breakfast, Lunch, Evening Snacks, Dinner).',
    });
  }

  // --- B. TIME-AWARE DAILY INTAKE EVALUATION (never punish an incomplete morning!) ---
  const remainingKcal = Math.max(0, targets.targetCalories - dayTotals.calories);
  const remainingPro = Math.max(0, round1(targets.proteinG - dayTotals.protein));
  const remainingMealLabels = remainingMeals.map((m) => MEAL_NAMES[m]).join(', ');
  const completedMealLabels = completedMeals.map((m) => MEAL_NAMES[m]).join(', ');

  if (dayPhase === 'morning') {
    alerts.push({
      id: 'morning-progress',
      severity: 'informational',
      category: 'progress',
      title: dayLogs.length === 0 ? 'Morning check-in — ready to log Breakfast' : 'Morning intake on track',
      issue:
        dayLogs.length === 0
          ? `No meals logged yet this morning. Your daily plan is ${targets.targetCalories.toLocaleString()} kcal and ${targets.proteinG} g protein.`
          : `Logged ${dayTotals.calories.toLocaleString()} kcal (${dayTotals.protein} g protein) in ${completedMealLabels || 'Breakfast'}.`,
      whyItMatters:
        'Early-day intake only reflects part of your day — lunch, evening snacks, and dinner are still ahead.',
      triggeredBy: `Morning window · ${remainingMeals.length} meal slot${remainingMeals.length === 1 ? '' : 's'} remaining (${remainingMealLabels || 'none'})`,
      action: `Keep ${remainingKcal.toLocaleString()} kcal and ${remainingPro} g protein distributed across ${remainingMealLabels || 'your remaining meals'}.`,
    });
  } else if (dayPhase === 'afternoon') {
    const pctOfTarget = dayTotals.calories / Math.max(1, targets.targetCalories);
    if (pctOfTarget < 0.25 && remainingMeals.length >= 2) {
      alerts.push({
        id: 'afternoon-check',
        severity: 'informational',
        category: 'progress',
        title: 'Afternoon nutrition check — main meals still ahead',
        issue: `You have logged ${dayTotals.calories.toLocaleString()} kcal so far with ${remainingMealLabels} remaining.`,
        whyItMatters:
          'Spacing calories and protein across afternoon and evening meals prevents late-night hunger and under-eating.',
        triggeredBy: `${Math.round(pctOfTarget * 100)}% of ${targets.targetCalories.toLocaleString()} kcal target logged before evening`,
        action: `Aim for a balanced ${remainingMeals.includes('lunch') ? 'Lunch' : 'Evening Snack & Dinner'} adding ~${Math.round(
          remainingKcal / Math.max(1, remainingMeals.length)
        )} kcal and ~${Math.round(remainingPro / Math.max(1, remainingMeals.length))} g protein per meal.`,
      });
    } else {
      alerts.push({
        id: 'afternoon-on-track',
        severity: 'informational',
        category: 'progress',
        title: 'Afternoon progress pacing well',
        issue: `${dayTotals.calories.toLocaleString()} / ${targets.targetCalories.toLocaleString()} kcal and ${dayTotals.protein} / ${targets.proteinG} g protein logged.`,
        whyItMatters: 'Steady intake supports afternoon energy and workout performance.',
        triggeredBy: `Completed: ${completedMealLabels || 'None'} · Remaining: ${remainingMealLabels || 'None'}`,
        action:
          remainingMeals.length > 0
            ? `Plan ${remainingKcal.toLocaleString()} kcal and ${remainingPro} g protein across ${remainingMealLabels}.`
            : 'Daily meals complete — review macro balance below.',
      });
    }
  } else if (dayPhase === 'evening') {
    const pctCal = dayTotals.calories / Math.max(1, targets.targetCalories);
    const pctPro = dayTotals.protein / Math.max(1, targets.proteinG);
    if (pctCal < 0.45 && targets.targetCalories > 0) {
      alerts.push({
        id: 'evening-behind',
        severity: 'advisory',
        category: 'crash_diet',
        title: 'Evening intake is trailing behind your daily target',
        issue: `It is evening and only ${dayTotals.calories.toLocaleString()} kcal (${Math.round(
          pctCal * 100
        )}% of ${targets.targetCalories.toLocaleString()} kcal) is logged.`,
        whyItMatters:
          'Leaving over half your calorie and protein budget for late night makes it difficult to meet nutritional needs comfortably.',
        triggeredBy: `Evening intake: ${dayTotals.calories} kcal vs ${targets.targetCalories} kcal target (${remainingMealLabels || 'Dinner'} left)`,
        action: `Build an Evening Snack + Dinner supplying ~${remainingKcal.toLocaleString()} kcal and ~${remainingPro} g protein.`,
      });
    } else if (pctPro < 0.45) {
      alerts.push({
        id: 'evening-protein-behind',
        severity: 'advisory',
        category: 'protein',
        title: 'Evening protein intake needs a boost',
        issue: `Only ${dayTotals.protein} g of your ${targets.proteinG} g personal protein goal is logged so far.`,
        whyItMatters: 'Meeting your personal protein target helps protect lean muscle mass and keeps you fuller overnight.',
        triggeredBy: `Evening protein: ${dayTotals.protein} g / ${targets.proteinG} g (${remainingPro} g left)`,
        action: `Prioritize a high-protein Dinner (~${Math.min(remainingPro, 50)} g protein from paneer, chicken, eggs, fish, or Greek yogurt).`,
      });
    } else {
      alerts.push({
        id: 'evening-on-track',
        severity: 'informational',
        category: 'progress',
        title: 'Evening intake is on pace',
        issue: `${dayTotals.calories.toLocaleString()} kcal and ${dayTotals.protein} g protein logged so far.`,
        whyItMatters: 'Consistent intake keeps your deficit controlled and recovery steady.',
        triggeredBy: `Remaining today: ${remainingKcal.toLocaleString()} kcal · ${remainingPro} g protein`,
        action:
          remainingMeals.length > 0
            ? `Finish strong with ${remainingMealLabels} covering ${remainingPro} g protein.`
            : 'All planned meals logged for today.',
      });
    }
  } else if (dayPhase === 'end_of_day' && dayLogs.length > 0) {
    const netAfterDayDeficit = targets.tdee - dayTotals.calories;
    if (dayTotals.calories < Math.min(1000, Math.round(targets.bmr * 0.6)) || netAfterDayDeficit > 1250) {
      alerts.push({
        id: 'eod-crash-critical',
        severity: 'critical',
        category: 'crash_diet',
        title: 'Crash-diet intake detected at end of day',
        issue: `Total logged intake for ${selectedDate} is only ${dayTotals.calories.toLocaleString()} kcal — a ${netAfterDayDeficit.toLocaleString()} kcal deficit below maintenance (${targets.tdee.toLocaleString()} kcal).`,
        whyItMatters:
          'Eating far below BMR accelerates lean muscle loss, triggers hormonal fatigue, and makes weight loss unsustainable.',
        triggeredBy: `End-of-day calories: ${dayTotals.calories} kcal vs BMR ${targets.bmr} kcal & target ${targets.targetCalories} kcal`,
        action: `Add a nutrient-dense meal/snack today if still awake, and aim closer to ${targets.targetCalories.toLocaleString()} kcal tomorrow.`,
      });
    } else if (
      dayTotals.calories < minSafeFloor ||
      dayTotals.calories < Math.round(targets.targetCalories * 0.72)
    ) {
      alerts.push({
        id: 'eod-low-cal-warning',
        severity: 'warning',
        category: 'crash_diet',
        title: 'End-of-day calories fell significantly below target',
        issue: `You finished ${selectedDate} at ${dayTotals.calories.toLocaleString()} kcal against a personalized target of ${targets.targetCalories.toLocaleString()} kcal.`,
        whyItMatters:
          'Consistent deficits below safe minimums increase muscle catabolism and reduce workout energy.',
        triggeredBy: `End-of-day total: ${dayTotals.calories} kcal (safe floor ${minSafeFloor} kcal)`,
        action: `Target an extra ${Math.max(200, targets.targetCalories - dayTotals.calories)} kcal tomorrow from whole-food protein and complex carbs.`,
      });
    }

    if (dayTotals.protein < Math.round(targets.proteinG * 0.65)) {
      alerts.push({
        id: 'eod-low-protein-warning',
        severity: 'warning',
        category: 'protein',
        title: 'End-of-day protein fell short of personal target',
        issue: `Total protein for ${selectedDate} was ${dayTotals.protein} g (${Math.round(
          (dayTotals.protein / Math.max(1, targets.proteinG)) * 100
        )}% of your ${targets.proteinG} g requirement).`,
        whyItMatters:
          'Adequate protein is essential for preserving muscle mass during fat loss and supporting tissue repair.',
        triggeredBy: `End-of-day protein: ${dayTotals.protein} g vs ${targets.proteinG} g target (${targets.proteinBasis})`,
        action: `Add ${remainingPro} g protein via high-protein staples tomorrow (e.g., 150 g paneer/chicken or whey + eggs).`,
      });
    } else if (dayTotals.protein < Math.round(targets.proteinG * 0.85)) {
      alerts.push({
        id: 'eod-protein-advisory',
        severity: 'advisory',
        category: 'protein',
        title: 'Protein slightly below target',
        issue: `Finished at ${dayTotals.protein} g protein (${remainingPro} g shy of ${targets.proteinG} g).`,
        whyItMatters: 'Hitting within 85–100% of your personal protein target maximizes lean mass retention.',
        triggeredBy: `${dayTotals.protein} g / ${targets.proteinG} g target`,
        action: 'Add 1 scoop whey, 100 g Greek yogurt, or 2 egg whites to close that small gap.',
      });
    }

    if (dayTotals.calories > targets.targetCalories + 450 && targets.fitnessGoal === 'weight_loss') {
      alerts.push({
        id: 'eod-surplus-advisory',
        severity: 'advisory',
        category: 'macros',
        title: 'Intake exceeded fat-loss calorie budget',
        issue: `Logged ${dayTotals.calories.toLocaleString()} kcal, which is ${
          dayTotals.calories - targets.targetCalories
        } kcal above your ${targets.targetCalories.toLocaleString()} kcal fat-loss target.`,
        whyItMatters: 'Frequent surpluses above maintenance (${targets.tdee} kcal) stall weekly weight-loss pace.',
        triggeredBy: `${dayTotals.calories} kcal eaten vs ${targets.targetCalories} kcal target`,
        action: 'Trim calorie-dense oils/snacks tomorrow while keeping protein high.',
      });
    }

    if (alerts.length === 0) {
      alerts.push({
        id: 'eod-balanced',
        severity: 'informational',
        category: 'progress',
        title: 'Balanced nutritional day',
        issue: `${dayTotals.calories.toLocaleString()} kcal and ${dayTotals.protein} g protein logged — aligned with your personal targets.`,
        whyItMatters: 'Consistent adherence drives predictable weekly progress without metabolic strain.',
        triggeredBy: `Calories ${dayTotals.calories}/${targets.targetCalories} kcal · Protein ${dayTotals.protein}/${targets.proteinG} g`,
        action: 'Maintain this steady intake and hydration pattern tomorrow.',
      });
    }
  } else if (dayPhase === 'empty_past') {
    alerts.push({
      id: 'past-empty',
      severity: 'informational',
      category: 'progress',
      title: `No meals logged for ${selectedDate}`,
      issue: 'This past date has no food entries recorded.',
      whyItMatters: 'Days without logs are excluded from crash-diet alerts so incomplete records do not cause false alarms.',
      triggeredBy: `0 food logs on ${selectedDate}`,
      action: 'Log meals for this date if you want it included in calorie and protein trend analytics.',
    });
  }

  // --- C. SMART PROTEIN STATUS & FOOD SUGGESTIONS (Requirement 8) ---
  const proteinPct = Math.min(100, Math.round((dayTotals.protein / Math.max(1, targets.proteinG)) * 100));
  const proteinStatusKind: SmartProteinStatus['status'] =
    dayTotals.protein >= targets.proteinG
      ? 'met'
      : lowProteinDays.length >= 2
      ? 'consistently_low'
      : (dayPhase === 'evening' || dayPhase === 'end_of_day') && dayTotals.protein < targets.proteinG * 0.75
      ? 'falling_behind'
      : 'on_track';

  const whyProteinMatters =
    targets.fitnessGoal === 'weight_loss'
      ? `At ${currentWeightKg} kg${
          bodyComp?.leanBodyMassKg ? ` (${bodyComp.leanBodyMassKg} kg lean mass)` : ''
        }, meeting ${targets.proteinG} g/day helps preserve muscle tissue while losing fat and keeps appetite controlled. Estimated wellness range: ${
          targets.proteinRangeMinG
        }–${targets.proteinRangeMaxG} g/day.`
      : targets.fitnessGoal === 'muscle_gain'
      ? `Meeting ${targets.proteinG} g/day (${targets.proteinRangeMinG}–${targets.proteinRangeMaxG} g range) supplies essential amino acids for muscle protein synthesis and recovery.`
      : `Targeting ${targets.proteinG} g/day (${targets.proteinRangeMinG}–${targets.proteinRangeMaxG} g range) supports lean tissue maintenance, satiety, and recovery.`;

  const suggestedFoods =
    remainingPro <= 5
      ? []
      : PROTEIN_FOOD_POOL.slice()
          .sort((a, b) => Math.abs(a.proteinG - Math.min(remainingPro, 45)) - Math.abs(b.proteinG - Math.min(remainingPro, 45)))
          .slice(0, 4);

  const proteinStatus: SmartProteinStatus = {
    targetG: targets.proteinG,
    rangeMinG: targets.proteinRangeMinG,
    rangeMaxG: targets.proteinRangeMaxG,
    consumedG: dayTotals.protein,
    remainingG: remainingPro,
    percentMet: proteinPct,
    basis: targets.proteinBasis,
    consistentLowDays: lowProteinDays.length,
    status: proteinStatusKind,
    whyItMatters: whyProteinMatters,
    suggestions: suggestedFoods,
  };

  // --- D. PERSONALIZED RECOMMENDATIONS ACROSS ALL 4 DOMAINS (Requirement 9) ---
  const recommendations: PersonalizedRecommendation[] = [];

  // 1. Weight Management
  const targetPace = profile.weeklyPaceKg;
  if (weightTrend.weeklyRateKg !== null) {
    const paceDiff = round2(weightTrend.weeklyRateKg - targetPace);
    const matchesGoal = Math.abs(paceDiff) <= 0.25;
    recommendations.push({
      id: 'rec-weight-pace',
      domain: 'weight_management',
      domainLabel: 'Weight Management',
      title: matchesGoal
        ? 'Weight trend matches your target pace'
        : weightTrend.weeklyRateKg < targetPace
        ? 'Weight is dropping faster than planned pace'
        : 'Weight-loss pace is slower than target',
      summary: `Actual trend is ${
        weightTrend.weeklyRateKg > 0 ? `+${weightTrend.weeklyRateKg}` : weightTrend.weeklyRateKg
      } kg/wk over ${weightTrend.spanDays} days vs your planned ${
        targetPace > 0 ? `+${targetPace}` : targetPace
      } kg/wk (${targets.dailyDeltaKcal} kcal/day delta).`,
      triggeredBy: `Latest weight ${currentWeightKg} kg · Maintenance ${targets.tdee.toLocaleString()} kcal (${targets.bmrMethod})`,
      whyDisplayed:
        'Compares your measured weight-history slope against your configured goal weight and weekly target pace.',
      action: matchesGoal
        ? `Keep targeting ${targets.targetCalories.toLocaleString()} kcal/day; maintenance updates automatically as your weight changes.`
        : weightTrend.weeklyRateKg < targetPace
        ? 'Consider adding 150–250 kcal/day so fat loss stays steady without sacrificing lean mass.'
        : 'Check calorie tracking accuracy (oils, snacks) and hit your daily step target consistently.',
    });
  } else {
    recommendations.push({
      id: 'rec-weight-baseline',
      domain: 'weight_management',
      domainLabel: 'Weight Management',
      title: `Personalized target set to ${targets.targetCalories.toLocaleString()} kcal/day`,
      summary: `Based on ${currentWeightKg} kg, ${profile.heightCm} cm, age ${profile.age}, and ${profile.activityLevel.replace(
        '_',
        ' '
      )} activity, your maintenance is ${targets.tdee.toLocaleString()} kcal (${targets.bmrMethod} BMR ${targets.bmr} kcal).`,
      triggeredBy: `Weight ${currentWeightKg} kg → Goal ${profile.goalWeightKg} kg (${
        targetPace > 0 ? `+${targetPace}` : targetPace
      } kg/wk)`,
      whyDisplayed: 'Calculated directly from your current profile and latest scale measurement.',
      action: 'Log 2+ weigh-ins across different days (or upload a second Cult report) to unlock weekly rate tracking.',
    });
  }

  // 2. Body Composition
  const bf = latestWeightEntry?.bodyFatPercent ?? latestCultAnalysis?.extractedMetrics?.bodyFatPercent;
  const muscle = latestWeightEntry?.muscleMassKg ?? latestCultAnalysis?.extractedMetrics?.muscleMassKg;
  const bodyType = latestWeightEntry?.bodyType ?? latestCultAnalysis?.extractedMetrics?.bodyType;
  if (weightTrend.fatDeltaPct !== null || weightTrend.muscleDeltaKg !== null) {
    recommendations.push({
      id: 'rec-body-comp-trend',
      domain: 'body_composition',
      domainLabel: 'Body Composition',
      title:
        (weightTrend.fatDeltaPct ?? 0) <= 0 && (weightTrend.muscleDeltaKg ?? 0) >= -0.2
          ? 'Fat trending down while muscle is well preserved'
          : 'Body composition shift needs resistance & protein focus',
      summary: `Tracked changes: ${
        weightTrend.fatDeltaPct !== null ? `Body fat ${weightTrend.fatDeltaPct > 0 ? '+' : ''}${weightTrend.fatDeltaPct}%` : 'Body fat pending'
      }${
        weightTrend.muscleDeltaKg !== null
          ? ` · Muscle mass ${weightTrend.muscleDeltaKg > 0 ? '+' : ''}${weightTrend.muscleDeltaKg} kg`
          : ''
      }.`,
      triggeredBy: `Scale history (${sortedWeights.length} records)${bodyType ? ` · ${bodyType}` : ''}`,
      whyDisplayed: 'Tracks body fat and muscle mass trajectories together rather than scale weight alone.',
      action:
        (weightTrend.muscleDeltaKg ?? 0) < -0.3
          ? `Keep protein at ${targets.proteinG} g/day and maintain progressive strength sets to protect muscle.`
          : 'Continue progressive resistance training and steady protein intake to favor fat loss over lean mass.',
    });
  } else if (bf !== undefined || muscle !== undefined) {
    recommendations.push({
      id: 'rec-body-comp-snapshot',
      domain: 'body_composition',
      domainLabel: 'Body Composition',
      title: `Current composition: ${bf !== undefined ? `${bf}% body fat` : ''}${
        bf !== undefined && muscle !== undefined ? ' · ' : ''
      }${muscle !== undefined ? `${muscle} kg muscle` : ''}`,
      summary: `Your ${targets.bmrMethod} BMR (${targets.bmr} kcal) and ${targets.proteinG} g protein target are calibrated to your lean mass${
        bodyType ? ` (${bodyType})` : ''
      }.`,
      triggeredBy: `Latest Cult/Scale reading: BMI ${bmiInfo.bmi}${bf !== undefined ? ` · Fat ${bf}%` : ''}${
        muscle !== undefined ? ` · Muscle ${muscle} kg` : ''
      }`,
      whyDisplayed: 'Smart-scale impedance values are best interpreted as multi-week trends rather than isolated medical diagnostics.',
      action: 'Upload your next Cult Smart Scale PDF in 1–2 weeks to track fat % vs muscle mass changes.',
    });
  } else {
    recommendations.push({
      id: 'rec-body-comp-add',
      domain: 'body_composition',
      domainLabel: 'Body Composition',
      title: 'Add body composition data for lean-mass calibration',
      summary: 'Currently using Mifflin-St Jeor BMR because no recent body fat % or lean body mass is logged.',
      triggeredBy: `Profile stats (${currentWeightKg} kg, ${profile.heightCm} cm, age ${profile.age})`,
      whyDisplayed: 'Adding body fat % or uploading a Cult Smart Scale PDF enables Katch-McArdle BMR and lean-mass protein targeting.',
      action: 'Upload a Cult.fit PDF or enter optional Body Fat % in Weight Management.',
    });
  }

  // 3. Nutrition
  const macroFocus =
    remainingPro > 25 && (dayPhase === 'evening' || dayPhase === 'end_of_day')
      ? `Protein is ${remainingPro} g short of ${targets.proteinG} g.`
      : dayTotals.fiber < targets.fiberG * 0.5 && dayLogs.length >= 2
      ? `Fiber is low (${dayTotals.fiber} g / ${targets.fiberG} g) — add vegetables, dal, oats, or fruit.`
      : `Calories ${dayTotals.calories.toLocaleString()}/${targets.targetCalories.toLocaleString()} kcal · P ${dayTotals.protein}/${targets.proteinG}g · C ${dayTotals.carbs}/${targets.carbsG}g · F ${dayTotals.fat}/${targets.fatG}g.`;
  recommendations.push({
    id: 'rec-nutrition',
    domain: 'nutrition',
    domainLabel: 'Nutrition',
    title:
      remainingPro > 0
        ? `${remainingPro} g protein remaining toward ${targets.proteinG} g goal`
        : 'Daily protein target reached',
    summary: macroFocus,
    triggeredBy: `Today's food diary (${dayLogs.length} entries on ${selectedDate}) & personal target (${targets.proteinBasis})`,
    whyDisplayed: 'Evaluates your logged meals against your personalized macro requirements.',
    action:
      remainingPro > 15
        ? `Pick a high-protein option from the suggestions (${suggestedFoods[0]?.name ?? 'Paneer / Chicken / Eggs / Whey'}) to close the gap.`
        : 'Keep carbohydrates and healthy fats balanced around your workouts.',
  });

  // 4. Workout & Activity
  const recent7 = getRecentDates(7);
  const activeStepDays = recent7.filter((d) => (stepsByDate[d]?.totalSteps ?? 0) >= profile.dailyStepGoal * 0.8);
  const workoutDays = recent7.filter((d) => (workoutsByDate[d]?.exercises?.length ?? 0) > 0);
  const todaySteps = stepsByDate[selectedDate]?.totalSteps ?? 0;
  const todayStepStats = calculateStepMetrics(todaySteps, currentWeightKg, profile.heightCm, profile.gender);
  const todayWorkoutTotals = calculateWorkoutTotals(workoutsByDate[selectedDate]?.exercises ?? [], currentWeightKg);

  recommendations.push({
    id: 'rec-workout',
    domain: 'workout',
    domainLabel: 'Workout & Activity',
    title:
      workoutDays.length >= 3 && activeStepDays.length >= 4
        ? 'Weekly training & step volume supports your goal'
        : 'Boost weekly steps or resistance sessions for better body recomposition',
    summary: `Last 7 days: ${workoutDays.length} gym session${workoutDays.length === 1 ? '' : 's'} & ${
      activeStepDays.length
    }/7 days ≥ 80% of ${profile.dailyStepGoal.toLocaleString()} step goal. Today: ${todaySteps.toLocaleString()} steps (${
      todayStepStats.caloriesBurned
    } kcal) + ${todayWorkoutTotals.completedSets} gym sets (${todayWorkoutTotals.caloriesBurned} kcal).`,
    triggeredBy: `Activity level "${profile.activityLevel.replace('_', ' ')}", 7-day workouts (${workoutDays.length}) & daily steps`,
    whyDisplayed:
      'Your TDEE already accounts for your selected activity level; consistent workouts and steps prevent plateaus without double-counting exercise calories.',
    action:
      workoutDays.length < 3
        ? 'Aim for at least 3 structured strength sessions/week alongside your daily step target to preserve muscle.'
        : 'Pair post-workout meals with 30–40 g protein and adequate sleep for recovery.',
  });

  // --- E. OVERALL DAILY GUIDANCE PROMPT (unified heading-wise prompt scoped to selectedDate) ---
  const stepGoal = Math.max(1, profile.dailyStepGoal);
  const stepsRemaining = Math.max(0, stepGoal - todaySteps);
  const stepPctDone = Math.min(100, Math.round((todaySteps / stepGoal) * 100));
  const hasWorkoutToday = todayWorkoutTotals.completedSets > 0;
  const workoutLabel = workoutsByDate[selectedDate]?.routineName || 'Gym workout';

  // Days since last weigh-in relative to selectedDate
  const selectedMs = new Date(`${selectedDate}T00:00:00`).getTime();
  const latestWeightOnOrBefore = [...sortedWeights].reverse().find((w) => w.date <= selectedDate) ?? latestWeightEntry;
  const daysSinceLastWeighIn = latestWeightOnOrBefore
    ? Math.max(
        0,
        Math.round((selectedMs - new Date(`${latestWeightOnOrBefore.date}T00:00:00`).getTime()) / (1000 * 60 * 60 * 24))
      )
    : null;

  const weighInChip =
    daysSinceLastWeighIn === null
      ? 'Weigh-in: None'
      : daysSinceLastWeighIn === 0
      ? 'Weigh-in: Today'
      : daysSinceLastWeighIn === 1
      ? 'Weigh-in: Yesterday'
      : `Weigh-in: ${daysSinceLastWeighIn}d ago`;

  const focusChips = [
    `Meals: ${completedMeals.length}/4 logged`,
    `Steps: ${todaySteps.toLocaleString()} / ${stepGoal.toLocaleString()}`,
    hasWorkoutToday
      ? `Gym: ${todayWorkoutTotals.completedSets} sets (${todayWorkoutTotals.caloriesBurned} kcal)`
      : 'Gym: Not logged',
    weighInChip,
  ];

  const buildActivityClause = () => {
    const parts: string[] = [];
    if (todaySteps === 0) {
      parts.push(`0 steps logged yet toward your ${stepGoal.toLocaleString()} goal`);
    } else if (stepsRemaining > 0) {
      parts.push(`${todaySteps.toLocaleString()} steps done (${stepPctDone}% of goal, ${stepsRemaining.toLocaleString()} left)`);
    } else {
      parts.push(`step goal hit (${todaySteps.toLocaleString()} steps)`);
    }

    if (hasWorkoutToday) {
      parts.push(`${workoutLabel} completed (${todayWorkoutTotals.completedSets} sets, ${todayWorkoutTotals.caloriesBurned} kcal burned)`);
    } else {
      parts.push('no gym session logged yet');
    }
    return parts.join(' and ');
  };

  // Build unified heading-wise sections combining alerts + recommendations + today's activities
  const crashAlert = alerts.find((a) => a.category === 'crash_diet');
  const proteinAlert = alerts.find((a) => a.category === 'protein');
  const paceAlert = alerts.find((a) => a.category === 'weight_pace');
  const bodyCompAlert = alerts.find((a) => a.category === 'body_composition');
  const weightRec = recommendations.find((r) => r.domain === 'weight_management');
  const bodyRec = recommendations.find((r) => r.domain === 'body_composition');

  // 1. Nutrition & Calories section
  let nutritionStatus: GuidancePromptSection['status'] = 'good';
  let nutritionMsg = '';
  if (dayPhase === 'empty_past') {
    nutritionMsg = `No meals logged on ${selectedDate} (busy/skipped day) — excluded from crash-diet warnings.`;
  } else if (dayPhase === 'upcoming') {
    nutritionMsg = `Planned target: ${targets.targetCalories.toLocaleString()} kcal (P ${targets.proteinG}g · C ${targets.carbsG}g · F ${targets.fatG}g).`;
  } else if (dayPhase === 'morning' && dayLogs.length === 0) {
    nutritionMsg = `Budgeted ${targets.targetCalories.toLocaleString()} kcal across Breakfast, Lunch, Evening Snacks & Dinner. Start with a balanced breakfast when ready.`;
  } else {
    nutritionMsg = `${dayTotals.calories.toLocaleString()} / ${targets.targetCalories.toLocaleString()} kcal logged (${completedMealLabels || 'no meals yet'}), leaving ${remainingKcal.toLocaleString()} kcal${remainingMealLabels ? ` for ${remainingMealLabels}` : ''}.`;
  }
  if (crashAlert && dayPhase !== 'empty_past' && dayPhase !== 'upcoming') {
    nutritionStatus = crashAlert.severity === 'critical' ? 'critical' : crashAlert.severity === 'warning' ? 'warning' : 'attention';
    nutritionMsg += ` ${crashAlert.title}: ${crashAlert.action}`;
  }

  // 2. Protein Focus section
  let proteinSectionStatus: GuidancePromptSection['status'] =
    remainingPro <= 0 ? 'good' : proteinAlert?.severity === 'warning' ? 'warning' : proteinAlert ? 'attention' : 'good';
  let proteinMsg =
    remainingPro <= 0
      ? `Target met (${dayTotals.protein} / ${targets.proteinG} g). Great muscle-preservation support.`
      : `${dayTotals.protein} / ${targets.proteinG} g logged (${remainingPro} g remaining${
          suggestedFoods[0] ? ` — try ${suggestedFoods[0].name} (${suggestedFoods[0].proteinG}g)` : ''
        }).`;
  if (proteinAlert && dayPhase !== 'empty_past' && dayPhase !== 'upcoming') {
    proteinMsg += ` ${proteinAlert.action}`;
  }

  // 3. Weight & Check-In section
  let weightStatus: GuidancePromptSection['status'] = 'good';
  let weighInNote = '';
  if (daysSinceLastWeighIn === null) {
    weightStatus = 'attention';
    weighInNote = 'No weigh-in logged yet — add your weight or upload a Cult Scale PDF to calibrate targets.';
  } else if (daysSinceLastWeighIn === 0) {
    weighInNote = `Weighed in today at ${latestWeightOnOrBefore?.weightKg} kg.`;
  } else if (daysSinceLastWeighIn === 1) {
    weighInNote = `Last weigh-in was yesterday (${latestWeightOnOrBefore?.weightKg} kg).`;
  } else {
    weightStatus = daysSinceLastWeighIn >= 3 ? 'attention' : 'good';
    weighInNote = `Last weight was ${daysSinceLastWeighIn} days ago (${latestWeightOnOrBefore?.weightKg} kg on ${latestWeightOnOrBefore?.date}) — log today's morning weight to keep your pace & targets accurate.`;
  }
  if (paceAlert) {
    weightStatus = paceAlert.severity === 'critical' ? 'critical' : 'warning';
    weighInNote += ` ${paceAlert.title}: ${paceAlert.action}`;
  } else if (weightRec) {
    weighInNote += ` ${weightRec.title}: ${weightRec.action}`;
  }

  // 4. Activity & Body Composition section
  let activityStatus: GuidancePromptSection['status'] = bodyCompAlert ? 'warning' : 'good';
  let activityMsg = `Today: ${buildActivityClause()}.`;
  if (!hasWorkoutToday && stepsRemaining > 0 && dayPhase !== 'empty_past') {
    activityMsg += ` Aim for ${Math.min(3500, stepsRemaining).toLocaleString()}–${stepsRemaining.toLocaleString()} steps or a strength session.`;
  }
  if (bodyCompAlert) {
    activityMsg += ` ${bodyCompAlert.title}: ${bodyCompAlert.action}`;
  } else if (bodyRec) {
    activityMsg += ` ${bodyRec.title} — ${bodyRec.action}`;
  }

  const unifiedSections: GuidancePromptSection[] = [
    { id: 'nutrition', heading: 'Nutrition & Calories', status: nutritionStatus, message: nutritionMsg },
    { id: 'protein', heading: 'Protein Focus', status: proteinSectionStatus, message: proteinMsg },
    { id: 'weight_pace', heading: 'Weight & Check-In', status: weightStatus, message: weighInNote },
    { id: 'activity_body', heading: 'Activity & Body Comp', status: activityStatus, message: activityMsg },
  ];

  let dailyGuidancePrompt: DailyGuidancePrompt;
  if (dayPhase === 'morning') {
    const mealIdea = remainingPro > 30 ? Math.min(40, Math.round(targets.proteinG / 4)) : remainingPro;
    dailyGuidancePrompt = {
      timeWindowLabel: 'Morning Plan',
      headline:
        dayLogs.length === 0
          ? `Fresh day ahead — ${targets.targetCalories.toLocaleString()} kcal & ${targets.proteinG} g protein budgeted`
          : `Morning off to a start — ${dayTotals.calories.toLocaleString()} kcal & ${dayTotals.protein} g protein logged`,
      promptText:
        dayLogs.length === 0
          ? `You haven't logged meals yet this morning, which is completely normal. You have ${remainingMealLabels || 'all 4 meals'} ahead, plus ${buildActivityClause()}.`
          : `Great start with ${completedMealLabels}! You still have ${remainingKcal.toLocaleString()} kcal and ${remainingPro} g protein across ${remainingMealLabels || 'the rest of the day'}, with ${buildActivityClause()}.`,
      daysSinceLastWeighIn,
      sections: unifiedSections,
      focusChips,
      nextStep:
        daysSinceLastWeighIn !== null && daysSinceLastWeighIn >= 2
          ? `Log today's weight (${daysSinceLastWeighIn} days since last weigh-in), grab a ~${mealIdea} g protein breakfast, and get moving.`
          : dayLogs.length === 0
          ? `Start with a ~${mealIdea} g protein breakfast and aim for an early walk or morning workout.`
          : stepsRemaining > 0 && !hasWorkoutToday
          ? `Keep momentum: aim for a midday walk (${Math.min(3000, stepsRemaining).toLocaleString()} steps) and plan ~${Math.round(remainingPro / Math.max(1, remainingMeals.length))} g protein for Lunch.`
          : `Keep ${remainingPro} g protein spread across ${remainingMealLabels || 'remaining meals'}.`,
    };
  } else if (dayPhase === 'afternoon') {
    dailyGuidancePrompt = {
      timeWindowLabel: 'Afternoon Check-In',
      headline:
        dayLogs.length === 0
          ? `Midday check-in — log Lunch or Breakfast when ready`
          : `${dayTotals.calories.toLocaleString()} / ${targets.targetCalories.toLocaleString()} kcal logged so far today`,
      promptText:
        dayLogs.length === 0
          ? `No meals logged yet for ${selectedDate}. Focus on getting a protein-rich Lunch (${Math.min(45, Math.round(targets.proteinG * 0.3))} g+ protein) so you don't have to cram calories tonight. Today's activity: ${buildActivityClause()}.`
          : `You've logged ${completedMealLabels} (${dayTotals.protein} g / ${targets.proteinG} g protein), leaving ${remainingKcal.toLocaleString()} kcal and ${remainingPro} g protein for ${remainingMealLabels || 'today'}. Activity: ${buildActivityClause()}.`,
      daysSinceLastWeighIn,
      sections: unifiedSections,
      focusChips,
      nextStep:
        daysSinceLastWeighIn !== null && daysSinceLastWeighIn >= 2
          ? `Target ~${Math.round(remainingPro / Math.max(1, remainingMeals.length))} g protein in your next meal, fit in a walk, and update your weight (${daysSinceLastWeighIn}d since last check-in).`
          : remainingPro > 25
          ? `Target ~${Math.round(remainingPro / Math.max(1, remainingMeals.length))} g protein in your next meal${stepsRemaining > 2000 ? ' and fit in a brisk walk' : ''}.`
          : `Steady pacing — stay hydrated and finish ${remainingMealLabels || 'your remaining targets'}.`,
    };
  } else if (dayPhase === 'evening') {
    dailyGuidancePrompt = {
      timeWindowLabel: 'Evening Wrap-Up',
      headline:
        remainingKcal > 0
          ? `${remainingKcal.toLocaleString()} kcal & ${remainingPro} g protein left for Evening / Dinner`
          : `Calorie target reached — focus on recovery & protein quality`,
      promptText: `Heading into the evening for ${selectedDate}: ${dayTotals.calories.toLocaleString()} kcal and ${dayTotals.protein} g protein logged across ${completedMealLabels || 'no meals yet'}, with ${buildActivityClause()}.`,
      daysSinceLastWeighIn,
      sections: unifiedSections,
      focusChips,
      nextStep:
        remainingPro > 20
          ? `Build Dinner around ${suggestedFoods[0]?.name ?? 'a lean protein source'} (+${Math.min(remainingPro, 45)} g protein)${stepsRemaining > 1500 ? ` and a ${Math.min(2000, stepsRemaining).toLocaleString()}-step post-dinner walk` : ''}.`
          : stepsRemaining > 1500
          ? `A short evening walk (${stepsRemaining.toLocaleString()} steps left) will close out your daily step goal.`
          : `Finish light if hungry and prioritize sleep for recovery.`,
    };
  } else if (dayPhase === 'empty_past') {
    dailyGuidancePrompt = {
      timeWindowLabel: 'Past Day Review',
      headline: `No meals logged on ${selectedDate} — excluded from warnings`,
      promptText: `You didn't log food on ${selectedDate} (busy day or skipped tracking). Your dashboard keeps today's guidance clean without penalizing missed past logs. On ${selectedDate}, activity was: ${buildActivityClause()}.`,
      daysSinceLastWeighIn,
      sections: unifiedSections,
      focusChips,
      nextStep: `No action needed unless you want to backfill ${selectedDate}'s meals for your 7-day chart.`,
    };
  } else if (dayPhase === 'upcoming') {
    dailyGuidancePrompt = {
      timeWindowLabel: 'Upcoming Day Plan',
      headline: `Planned budget: ${targets.targetCalories.toLocaleString()} kcal · ${targets.proteinG} g protein`,
      promptText: `For ${selectedDate}, your personalized plan is ${targets.targetCalories.toLocaleString()} kcal (${targets.proteinG} g protein, ${targets.carbsG} g carbs, ${targets.fatG} g fat) and ${stepGoal.toLocaleString()} steps.`,
      daysSinceLastWeighIn,
      sections: unifiedSections,
      focusChips,
      nextStep: `Plan protein anchors across Breakfast, Lunch, Evening Snacks, and Dinner.`,
    };
  } else {
    // end_of_day (today or past day with logs)
    const calDiff = dayTotals.calories - targets.targetCalories;
    dailyGuidancePrompt = {
      timeWindowLabel: selectedDate === todayISO ? 'End-of-Day Summary' : `Day Summary · ${selectedDate}`,
      headline:
        Math.abs(calDiff) <= 200 && remainingPro <= 15
          ? `Strong day — nutrition and activity aligned with your goal`
          : `Finished at ${dayTotals.calories.toLocaleString()} kcal & ${dayTotals.protein} g protein`,
      promptText: `For ${selectedDate}: ${dayTotals.calories.toLocaleString()} / ${targets.targetCalories.toLocaleString()} kcal and ${dayTotals.protein} / ${targets.proteinG} g protein across ${completedMealLabels || 'logged meals'}. Activity: ${buildActivityClause()}.`,
      daysSinceLastWeighIn,
      sections: unifiedSections,
      focusChips,
      nextStep:
        remainingPro > 20
          ? `Add a quick protein option tomorrow (+${remainingPro} g gap today) and keep ${stepGoal.toLocaleString()} steps consistent.`
          : `Great consistency — rest well and carry this rhythm into tomorrow.`,
    };
  }

  return {
    dayPhase,
    completedMeals,
    remainingMeals,
    dailyGuidancePrompt,
    alerts,
    proteinStatus,
    recommendations,
  };
}
