import type { ParsedCultMetrics } from './cultPdfParser.js';

export type ActivityLevel = 'sedentary' | 'lightly_active' | 'moderately_active' | 'very_active';
export type Gender = 'male' | 'female' | 'other';
export type FitnessGoal = 'weight_loss' | 'maintenance' | 'muscle_gain';

export interface BackendUserProfile {
  name?: string;
  age: number;
  gender: Gender;
  heightCm: number;
  currentWeightKg: number;
  goalWeightKg: number;
  fitnessGoal?: FitnessGoal;
  activityLevel: ActivityLevel;
  dailyStepGoal: number;
  weeklyPaceKg: number;
}

const ACTIVITY_MULTIPLIERS: Record<ActivityLevel, number> = {
  sedentary: 1.2,
  lightly_active: 1.375,
  moderately_active: 1.55,
  very_active: 1.725,
};

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

export function computeAuthoritativeRoadmap(
  profile: Partial<BackendUserProfile> | undefined,
  metrics: Partial<ParsedCultMetrics>
) {
  const weightKg =
    metrics.weightKg && metrics.weightKg >= 20
      ? metrics.weightKg
      : Number(profile?.currentWeightKg) || 70;
  const heightCm =
    metrics.heightCm && metrics.heightCm >= 80
      ? metrics.heightCm
      : Number(profile?.heightCm) || 170;
  const age =
    metrics.age && metrics.age >= 10
      ? metrics.age
      : Number(profile?.age) || 25;
  const gender: Gender =
    metrics.gender === 'female' || profile?.gender === 'female'
      ? 'female'
      : metrics.gender === 'other' || profile?.gender === 'other'
      ? 'other'
      : 'male';

  const goalWeightKg =
    Number(profile?.goalWeightKg) >= 20
      ? Number(profile?.goalWeightKg)
      : metrics.idealWeightKg && metrics.idealWeightKg >= 35
      ? round1(metrics.idealWeightKg)
      : weightKg;

  const activityLevel: ActivityLevel =
    profile?.activityLevel === 'sedentary' ||
    profile?.activityLevel === 'lightly_active' ||
    profile?.activityLevel === 'very_active'
      ? profile.activityLevel
      : 'moderately_active';

  const weightDiff = goalWeightKg - weightKg;
  const fitnessGoal: FitnessGoal =
    profile?.fitnessGoal === 'weight_loss' ||
    profile?.fitnessGoal === 'maintenance' ||
    profile?.fitnessGoal === 'muscle_gain'
      ? profile.fitnessGoal
      : weightDiff < -0.2
      ? 'weight_loss'
      : weightDiff > 0.2
      ? 'muscle_gain'
      : 'maintenance';

  let leanMassKg = metrics.leanBodyMassKg;
  if (
    (!leanMassKg || leanMassKg <= 15 || leanMassKg >= weightKg) &&
    metrics.bodyFatPercent &&
    metrics.bodyFatPercent > 3 &&
    metrics.bodyFatPercent < 70
  ) {
    leanMassKg = round1(weightKg * (1 - metrics.bodyFatPercent / 100));
  }

  const bmr =
    leanMassKg && leanMassKg > 15 && leanMassKg < weightKg
      ? Math.round(370 + 21.6 * leanMassKg)
      : Math.round(
          10 * weightKg +
            6.25 * heightCm -
            5 * age +
            (gender === 'male' ? 5 : gender === 'female' ? -161 : -78)
        );

  const tdee = Math.round(bmr * (ACTIVITY_MULTIPLIERS[activityLevel] ?? 1.55));

  const goalDirection =
    fitnessGoal === 'maintenance' ? 0 : fitnessGoal === 'weight_loss' ? -1 : 1;
  const rawPace = Number(profile?.weeklyPaceKg);
  const paceMag =
    Number.isFinite(rawPace) && Math.abs(rawPace) > 0
      ? Math.min(goalDirection > 0 ? 0.5 : 0.75, Math.abs(rawPace))
      : goalDirection === 0
      ? 0
      : 0.5;
  const weeklyPaceKg = goalDirection * paceMag;
  const requestedDelta = goalDirection === 0 ? 0 : Math.round((weeklyPaceKg * 7700) / 7);

  const minFloor = gender === 'female' ? 1200 : gender === 'other' ? 1325 : 1450;
  const targetFloor = goalDirection <= 0 ? Math.min(minFloor, tdee) : minFloor;
  const maxSafeDeficit = Math.min(1000, Math.round(tdee * 0.3));

  let targetCalories = tdee + requestedDelta;
  if (goalDirection < 0) {
    targetCalories = Math.max(Math.max(targetFloor, tdee - maxSafeDeficit), targetCalories);
  } else if (goalDirection > 0) {
    targetCalories = Math.min(tdee + 550, Math.max(targetFloor, targetCalories));
  } else {
    targetCalories = tdee;
  }
  targetCalories = Math.round(targetCalories);

  const proteinG =
    leanMassKg && leanMassKg > 15 && leanMassKg < weightKg
      ? Math.round(
          Math.max(
            60,
            Math.min(
              240,
              leanMassKg * (fitnessGoal === 'weight_loss' ? 2.2 : fitnessGoal === 'muscle_gain' ? 2.0 : 1.8)
            )
          )
        )
      : Math.round(
          Math.max(
            60,
            Math.min(
              240,
              Math.min(weightKg, Math.max(goalWeightKg, 45)) *
                (fitnessGoal === 'weight_loss' ? 1.85 : fitnessGoal === 'muscle_gain' ? 1.8 : 1.65)
            )
          )
        );

  const fatG = Math.max(35, Math.round((targetCalories * 0.25) / 9));
  const carbsG = Math.round(Math.max(200, targetCalories - proteinG * 4 - fatG * 9) / 4);

  const actualWeeklyDelta = Math.abs(((targetCalories - tdee) * 7) / 7700);
  const estimatedWeeks =
    Math.abs(weightDiff) < 0.2
      ? 0
      : actualWeeklyDelta > 0.05
      ? Math.ceil(Math.abs(weightDiff) / actualWeeklyDelta)
      : 0;

  return {
    bmr,
    tdee,
    goalRoadmap: {
      targetWeightKg: round1(goalWeightKg),
      weightDeltaKg: round1(weightDiff),
      estimatedWeeks,
      recommendedDailyCalories: targetCalories,
      recommendedProteinG: proteinG,
      recommendedCarbsG: carbsG,
      recommendedFatG: fatG,
      recommendedDailySteps:
        Number(profile?.dailyStepGoal) >= 3000 ? Math.round(Number(profile?.dailyStepGoal)) : 10000,
      weeklyPaceKg,
    },
  };
}

export function buildDeterministicCultInsights(
  metrics: ParsedCultMetrics,
  profile: Partial<BackendUserProfile> | undefined
) {
  const { bmr, tdee, goalRoadmap } = computeAuthoritativeRoadmap(profile, metrics);
  const assessments: Array<{ metric: string; value: string; status: string; advice: string }> = [];

  if (metrics.weightKg !== undefined) {
    assessments.push({
      metric: 'Weight',
      value: metrics.originalUnits.weightKg ?? `${metrics.weightKg} kg`,
      status: metrics.weightStatus || (metrics.idealWeightKg && metrics.weightKg > metrics.idealWeightKg + 5 ? 'High' : 'Standard'),
      advice:
        metrics.idealWeightKg !== undefined
          ? `Reference standard weight is ${metrics.idealWeightKg} kg; target ${goalRoadmap.recommendedDailyCalories.toLocaleString()} kcal/day.`
          : `Maintains your updated calorie target of ${goalRoadmap.recommendedDailyCalories.toLocaleString()} kcal/day.`,
    });
  }
  if (metrics.bmi !== undefined) {
    const bmiStatus =
      metrics.bmi < 18.5 ? 'Low' : metrics.bmi <= 25 ? 'Optimal' : metrics.bmi < 30 ? 'Attention' : 'High';
    assessments.push({
      metric: 'BMI',
      value: metrics.originalUnits.bmi ?? `${metrics.bmi} kg/m²`,
      status: bmiStatus,
      advice:
        metrics.muscleMassKg && metrics.bodyType?.toLowerCase().includes('muscular')
          ? 'BMI does not separate muscle from fat; pair with your body fat % and muscle mass.'
          : 'Standard range is 18.5–25.0 kg/m²; steady calorie control will bring this down gradually.',
    });
  }
  if (metrics.bodyFatPercent !== undefined) {
    assessments.push({
      metric: 'Fat Ratio',
      value: metrics.originalUnits.bodyFatPercent ?? `${metrics.bodyFatPercent}%`,
      status: metrics.bodyFatPercent <= 20 ? 'Optimal' : metrics.bodyFatPercent <= 26 ? 'Attention' : 'High',
      advice: `Aim for ${goalRoadmap.recommendedProteinG} g/day protein so fat loss comes from adipose tissue rather than muscle.`,
    });
  }
  if (metrics.muscleMassKg !== undefined) {
    assessments.push({
      metric: 'Muscle Mass',
      value: metrics.originalUnits.muscleMassKg ?? `${metrics.muscleMassKg} kg`,
      status: metrics.muscleMassStatus || 'Optimal',
      advice: 'Keep 3–4 weekly resistance sessions to preserve muscle mass during your cut.',
    });
  }
  if (metrics.skeletalMuscleKg !== undefined) {
    assessments.push({
      metric: 'Skeletal Muscle',
      value: metrics.originalUnits.skeletalMuscleKg ?? `${metrics.skeletalMuscleKg} kg`,
      status: metrics.skeletalMuscleStatus || 'Optimal',
      advice: 'Strong skeletal muscle supports resting energy expenditure and training performance.',
    });
  }
  if (metrics.visceralFat !== undefined) {
    assessments.push({
      metric: 'Visceral Fat',
      value: metrics.originalUnits.visceralFat ?? `${metrics.visceralFat}`,
      status: metrics.visceralFat <= 9 ? 'Optimal' : metrics.visceralFat <= 14 ? 'Attention' : 'High',
      advice: 'Consistent daily steps, fiber-rich whole foods, and steady fat loss help reduce visceral fat over time.',
    });
  }
  if (metrics.bodyWaterKg !== undefined || metrics.bodyWaterPercent !== undefined) {
    assessments.push({
      metric: 'Body Water',
      value: metrics.originalUnits.bodyWaterKg ?? `${metrics.bodyWaterPercent}%`,
      status: 'Standard',
      advice: 'Consistent hydration stabilizes bioelectrical impedance readings across future weigh-ins.',
    });
  }
  if (metrics.boneMassKg !== undefined) {
    assessments.push({
      metric: 'Bone Mass',
      value: metrics.originalUnits.boneMassKg ?? `${metrics.boneMassKg} kg`,
      status: metrics.boneMassStatus || 'Standard',
      advice: 'Strength training and adequate calcium/vitamin D intake help preserve bone mineral density.',
    });
  }
  if (metrics.bmrKcal !== undefined) {
    assessments.push({
      metric: 'Scale BMR / Calc TDEE',
      value: `${metrics.bmrKcal} / ${tdee} kcal`,
      status: 'Optimal',
      advice: `Calculated maintenance TDEE is ${tdee.toLocaleString()} kcal/day (BMR ${bmr.toLocaleString()} kcal).`,
    });
  }

  const summaryParts: string[] = [];
  if (metrics.weightKg !== undefined) {
    summaryParts.push(
      `Extracted ${metrics.detectedFields.length} metrics from your Cult Smart Scale report (${metrics.reportDate || 'dated'}): ${metrics.weightKg} kg${
        metrics.bodyFatPercent !== undefined ? `, ${metrics.bodyFatPercent}% body fat` : ''
      }${metrics.muscleMassKg !== undefined ? `, ${metrics.muscleMassKg} kg muscle mass` : ''}.`
    );
  }
  summaryParts.push(
    `Based on your profile and body composition, your calculated maintenance is ${tdee.toLocaleString()} kcal/day with a personalized target of ${goalRoadmap.recommendedDailyCalories.toLocaleString()} kcal/day and ${goalRoadmap.recommendedProteinG} g protein.`
  );

  return {
    summary: summaryParts.join(' '),
    goalRoadmap,
    metricAssessments: assessments,
    actionPlan: {
      nutritionTips: [
        `Target ${goalRoadmap.recommendedDailyCalories.toLocaleString()} kcal/day with ${goalRoadmap.recommendedProteinG} g protein to preserve lean mass.`,
        `Spread protein across Breakfast, Lunch, Evening Snacks, and Dinner (~${Math.round(
          goalRoadmap.recommendedProteinG / 4
        )} g per meal).`,
        'Prioritize fiber-rich vegetables, pulses, and hydration to support satiety and metabolic health.',
      ],
      workoutFocus: [
        'Keep 3–4 progressive strength sessions weekly to protect your skeletal muscle mass.',
        `Hit ${goalRoadmap.recommendedDailySteps.toLocaleString()} daily steps for steady non-exercise calorie expenditure.`,
        'Track sets and progressive overload rather than chasing exhaustion with crash deficits.',
      ],
      recoveryAndHabits: [
        'Weigh or scan under consistent conditions (morning, fasted, hydrated) for accurate trend tracking.',
        'Aim for 7–8 hours of sleep to support recovery, appetite regulation, and body recomposition.',
        'Compare multi-week Cult reports rather than reacting to single-day water fluctuations.',
      ],
    },
  };
}
