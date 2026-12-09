import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateBMRWithDetails,
  calculateDailyTargets,
  extractBodyComposition,
} from './fitnessMath';
import { buildHealthMonitorReport } from './healthMonitor';
import type { FoodLogEntry, UserProfile, WeightEntry } from '../types/fitness';

const afzalProfile: UserProfile = {
  name: 'Afzal',
  age: 24,
  gender: 'male',
  heightCm: 178,
  currentWeightKg: 91,
  goalWeightKg: 75,
  fitnessGoal: 'weight_loss',
  activityLevel: 'moderately_active',
  dailyStepGoal: 10000,
  weeklyPaceKg: -0.5,
};

const afzalCultWeight: WeightEntry = {
  id: 'weight-2026-11-29',
  date: '2026-11-29',
  weightKg: 91,
  bmi: 28.7,
  bodyFatPercent: 25.5,
  muscleMassKg: 61,
  skeletalMuscleKg: 35.2,
  leanBodyMassKg: 67.8,
  visceralFat: 11,
  bmrKcal: 1890,
  source: 'cult_scale',
};

test('BMR switches between Katch-McArdle (with body comp) and Mifflin-St Jeor (without)', () => {
  const withComp = calculateBMRWithDetails(91, 178, 24, 'male', { leanBodyMassKg: 67.8 });
  assert.equal(withComp.method, 'Katch-McArdle (Body Composition)');
  // 370 + 21.6 * 67.8 = 1834.48 -> 1834
  assert.equal(withComp.bmr, 1834);

  const withoutComp = calculateBMRWithDetails(91, 178, 24, 'male');
  assert.equal(withoutComp.method, 'Mifflin-St Jeor');
  // 10*91 + 6.25*178 - 5*24 + 5 = 910 + 1112.5 - 120 + 5 = 1908
  assert.equal(withoutComp.bmr, 1908);
});

test('Dynamic weight, weekly pace, and goal changes recalculate BMR, TDEE, target calories, and protein', () => {
  const comp91 = extractBodyComposition(afzalCultWeight, null, 91);
  const targets91 = calculateDailyTargets(afzalProfile, comp91);

  // When weight drops to 82 kg without LBM override (using BF 22%), BMR and TDEE must drop
  const targets82 = calculateDailyTargets(
    { ...afzalProfile, currentWeightKg: 82 },
    { bodyFatPercent: 22 }
  );
  assert.ok(targets82.bmr < targets91.bmr);
  assert.ok(targets82.tdee < targets91.tdee);
  assert.ok(targets82.targetCalories < targets91.targetCalories);

  // Weekly pace change updates deficit accurately
  const mildCut = calculateDailyTargets({ ...afzalProfile, weeklyPaceKg: -0.25 }, comp91);
  const fastCut = calculateDailyTargets({ ...afzalProfile, weeklyPaceKg: -0.75 }, comp91);
  assert.ok(fastCut.targetCalories < mildCut.targetCalories);
  assert.equal(mildCut.dailyDeltaKcal, -275);
  assert.equal(fastCut.dailyDeltaKcal, -825);

  // Safety deficit cap prevents extreme deficit on smaller TDEE
  const smallProfile: UserProfile = {
    ...afzalProfile,
    gender: 'female',
    heightCm: 158,
    currentWeightKg: 58,
    goalWeightKg: 52,
    activityLevel: 'sedentary',
    weeklyPaceKg: -0.75,
  };
  const capped = calculateDailyTargets(smallProfile);
  assert.equal(capped.safetyCapped, true);
  assert.ok(capped.targetCalories >= 1200);

  // Maintenance & muscle gain goals
  const maintain = calculateDailyTargets({ ...afzalProfile, fitnessGoal: 'maintenance', weeklyPaceKg: 0 }, comp91);
  assert.equal(maintain.targetCalories, maintain.tdee);
  assert.equal(maintain.dailyDeltaKcal, 0);

  const bulk = calculateDailyTargets(
    { ...afzalProfile, fitnessGoal: 'muscle_gain', goalWeightKg: 95, weeklyPaceKg: 0.25 },
    comp91
  );
  assert.ok(bulk.targetCalories > bulk.tdee);
});

test('Morning single egg entry does NOT trigger a premature crash-diet warning', () => {
  const comp = extractBodyComposition(afzalCultWeight, null, 91);
  const targets = calculateDailyTargets(afzalProfile, comp);

  const eggBreakfast: FoodLogEntry = {
    id: 'egg-1',
    date: '2026-11-29',
    meal: 'breakfast',
    foodId: 'boiled-egg',
    foodName: 'Boiled Whole Egg',
    category: 'Protein',
    unit: 'piece',
    quantity: 1,
    gramsEquivalent: 50,
    calories: 78,
    protein: 6.3,
    carbs: 0.6,
    fat: 5.3,
    fiber: 0,
    per100g: { calories: 155, protein: 12.6, carbs: 1.1, fat: 10.6, fiber: 0 },
    unitWeights: { piece: 50 },
    timestamp: '2026-11-29T09:00:00.000Z',
  };

  const report = buildHealthMonitorReport({
    selectedDate: '2026-11-29',
    now: new Date('2026-11-29T09:30:00'),
    profile: afzalProfile,
    targets,
    bodyComp: comp,
    foodLogs: [eggBreakfast],
    weightEntries: [afzalCultWeight],
    stepsByDate: {},
    workoutsByDate: {},
  });

  assert.equal(report.dayPhase, 'morning');
  assert.ok(!report.alerts.some((a) => a.severity === 'critical' || a.severity === 'warning'));
  assert.equal(report.alerts[0].severity, 'informational');
  assert.deepEqual(report.remainingMeals, ['lunch', 'evening_snack', 'dinner']);
  assert.equal(report.proteinStatus.targetG, 149);
  assert.equal(report.proteinStatus.remainingG, 142.7);
  assert.ok(report.proteinStatus.suggestions.length > 0);
});

test('Genuinely inadequate end-of-day calorie and protein intake triggers crash-diet & protein warnings', () => {
  const comp = extractBodyComposition(afzalCultWeight, null, 91);
  const targets = calculateDailyTargets(afzalProfile, comp);

  const tinyDinner: FoodLogEntry = {
    id: 'tiny-1',
    date: '2026-11-29',
    meal: 'dinner',
    foodId: 'soup-1',
    foodName: 'Clear Veg Soup',
    category: 'Snack',
    unit: 'bowl',
    quantity: 2,
    gramsEquivalent: 400,
    calories: 650,
    protein: 22,
    carbs: 110,
    fat: 12,
    fiber: 8,
    per100g: { calories: 162.5, protein: 5.5, carbs: 27.5, fat: 3, fiber: 2 },
    unitWeights: { bowl: 200 },
    timestamp: '2026-11-29T21:15:00.000Z',
  };

  const report = buildHealthMonitorReport({
    selectedDate: '2026-11-29',
    now: new Date('2026-11-29T21:30:00'),
    profile: afzalProfile,
    targets,
    bodyComp: comp,
    foodLogs: [tinyDinner],
    weightEntries: [afzalCultWeight],
    stepsByDate: {},
    workoutsByDate: {},
  });

  assert.equal(report.dayPhase, 'end_of_day');
  assert.ok(report.alerts.some((a) => a.severity === 'critical' && a.category === 'crash_diet'));
  assert.ok(report.alerts.some((a) => a.severity === 'warning' && a.category === 'protein'));
});

test('Rapid weight loss triggers immediate critical warning even in the morning', () => {
  const comp = extractBodyComposition(afzalCultWeight, null, 91);
  const targets = calculateDailyTargets(afzalProfile, comp);

  const rapidEntries: WeightEntry[] = [
    { id: 'w1', date: '2026-11-22', weightKg: 93.5, muscleMassKg: 62.0, source: 'cult_scale' },
    { id: 'w2', date: '2026-11-29', weightKg: 91.0, muscleMassKg: 60.5, source: 'cult_scale' },
  ];

  const report = buildHealthMonitorReport({
    selectedDate: '2026-11-29',
    now: new Date('2026-11-29T09:00:00'),
    profile: afzalProfile,
    targets,
    bodyComp: comp,
    foodLogs: [],
    weightEntries: rapidEntries,
    stepsByDate: {},
    workoutsByDate: {},
  });

  assert.ok(report.alerts.some((a) => a.id === 'rapid-weight-loss' && a.severity === 'critical'));
  assert.ok(report.alerts.some((a) => a.id === 'muscle-loss-trend' && a.severity === 'warning'));
});

test('Incomplete/busy past days do not trigger false warnings today, and dailyGuidancePrompt adapts to selected day activities', () => {
  const comp = extractBodyComposition(afzalCultWeight, null, 91);
  const targets = calculateDailyTargets(afzalProfile, comp);

  // Two past days where user was busy and only logged 1 quick snack (< 2 meals)
  const busyPastLogs: FoodLogEntry[] = [
    {
      id: 'busy-1',
      date: '2026-11-27',
      meal: 'breakfast',
      foodId: 'boiled-egg',
      foodName: 'Boiled Whole Egg',
      category: 'Protein',
      unit: 'piece',
      quantity: 1,
      gramsEquivalent: 50,
      calories: 78,
      protein: 6.3,
      carbs: 0.6,
      fat: 5.3,
      fiber: 0,
      per100g: { calories: 155, protein: 12.6, carbs: 1.1, fat: 10.6, fiber: 0 },
      unitWeights: { piece: 50 },
      timestamp: '2026-11-27T09:00:00.000Z',
    },
    {
      id: 'busy-2',
      date: '2026-11-28',
      meal: 'evening_snack',
      foodId: 'boiled-egg',
      foodName: 'Boiled Whole Egg',
      category: 'Protein',
      unit: 'piece',
      quantity: 2,
      gramsEquivalent: 100,
      calories: 155,
      protein: 12.6,
      carbs: 1.1,
      fat: 10.6,
      fiber: 0,
      per100g: { calories: 155, protein: 12.6, carbs: 1.1, fat: 10.6, fiber: 0 },
      unitWeights: { piece: 50 },
      timestamp: '2026-11-28T18:00:00.000Z',
    },
  ];

  // Morning of 2026-11-29 with 0 food logged yet, 4,200 steps done, and last weigh-in 2 days earlier (2026-11-27)
  const twoDaysAgoWeight: WeightEntry = {
    ...afzalCultWeight,
    id: 'weight-2026-11-27',
    date: '2026-11-27',
  };
  const morningReport = buildHealthMonitorReport({
    selectedDate: '2026-11-29',
    now: new Date('2026-11-29T08:30:00'),
    profile: afzalProfile,
    targets,
    bodyComp: comp,
    foodLogs: busyPastLogs,
    weightEntries: [twoDaysAgoWeight],
    stepsByDate: { '2026-11-29': { date: '2026-11-29', totalSteps: 4200, sessions: [] } },
    workoutsByDate: {},
  });

  assert.ok(!morningReport.alerts.some((a) => a.id === 'multi-day-crash-diet' || a.id === 'multi-day-low-calories'));
  assert.equal(morningReport.dailyGuidancePrompt.timeWindowLabel, 'Morning Plan');
  assert.equal(morningReport.dailyGuidancePrompt.daysSinceLastWeighIn, 2);
  assert.equal(morningReport.dailyGuidancePrompt.sections.length, 4);
  const weightSection = morningReport.dailyGuidancePrompt.sections.find((s) => s.id === 'weight_pace');
  assert.ok(weightSection?.message.includes('2 days ago'));
  assert.ok(morningReport.dailyGuidancePrompt.promptText.includes('4,200 steps'));

  // Viewing empty past day (2026-11-26) shows Past Day Review without false crash warnings
  const emptyPastReport = buildHealthMonitorReport({
    selectedDate: '2026-11-26',
    now: new Date('2026-11-29T08:30:00'),
    profile: afzalProfile,
    targets,
    bodyComp: comp,
    foodLogs: busyPastLogs,
    weightEntries: [afzalCultWeight],
    stepsByDate: { '2026-11-26': { date: '2026-11-26', totalSteps: 8500, sessions: [] } },
    workoutsByDate: {},
  });

  assert.equal(emptyPastReport.dayPhase, 'empty_past');
  assert.equal(emptyPastReport.dailyGuidancePrompt.timeWindowLabel, 'Past Day Review');
  assert.ok(emptyPastReport.dailyGuidancePrompt.promptText.includes('8,500 steps'));
});

test('Daily manual weight change after a Cult scan updates BMR, maintenance calories, and calorie target', () => {
  const cultAt91 = {
    id: 'cult-1',
    analyzedAt: '2026-11-29T10:00:00Z',
    summary: 'Cult report',
    extractedMetrics: {
      weightKg: 91.3,
      bodyFatPercent: 25.6,
      leanBodyMassKg: 67.9,
    },
    goalRoadmap: {
      targetWeightKg: 75,
      weightDeltaKg: -16.3,
      estimatedWeeks: 33,
      recommendedDailyCalories: 2297,
      recommendedProteinG: 149,
      recommendedCarbsG: 230,
      recommendedFatG: 70,
      recommendedDailySteps: 10000,
      weeklyPaceKg: -0.5,
    },
    metricAssessments: [],
    actionPlan: { nutritionTips: [], workoutFocus: [], recoveryAndHabits: [] },
  };

  const day1Entry: WeightEntry = {
    id: 'w-91',
    date: '2026-11-29',
    weightKg: 91.3,
    bodyFatPercent: 25.6,
    leanBodyMassKg: 67.9,
    source: 'cult_scale',
  };
  const comp91 = extractBodyComposition(day1Entry, cultAt91, 91.3);
  const targets91 = calculateDailyTargets({ ...afzalProfile, currentWeightKg: 91.3 }, comp91);

  // Next week user logs manual daily weight 90.0 kg (within 2.5 kg of Cult scan, no new LBM)
  const day7Entry: WeightEntry = {
    id: 'w-90',
    date: '2026-12-06',
    weightKg: 90.0,
    source: 'manual',
  };
  const comp90 = extractBodyComposition(day7Entry, cultAt91, 90.0);
  const targets90 = calculateDailyTargets({ ...afzalProfile, currentWeightKg: 90.0 }, comp90);

  assert.ok(targets90.bmr < targets91.bmr);
  assert.ok(targets90.maintenanceCalories < targets91.maintenanceCalories);
  assert.ok(targets90.targetCalories < targets91.targetCalories);
});

