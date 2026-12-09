import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateBMI,
  calculateBMR,
  calculateDailyTargets,
  calculateExerciseCalories,
  calculateFoodNutrition,
  calculateStepMetrics,
  calculateStrideLengthMeters,
  calculateTDEE,
  calculateWorkoutTotals,
  supportsPortionSize,
} from './fitnessMath';
import type { UserProfile, WorkoutExerciseLog } from '../types/fitness';

const sampleProfile: UserProfile = {
  name: 'Aarav',
  age: 28,
  gender: 'male',
  heightCm: 175,
  currentWeightKg: 80,
  goalWeightKg: 72,
  activityLevel: 'moderately_active',
  dailyStepGoal: 10000,
  weeklyPaceKg: -0.5,
};

test('calculateBMI computes accurate BMI and category', () => {
  const res = calculateBMI(80, 175);
  assert.equal(res.bmi, 26.1);
  assert.equal(res.category, 'Overweight');

  const normal = calculateBMI(68, 175);
  assert.equal(normal.bmi, 22.2);
  assert.equal(normal.category, 'Normal');
});

test('calculateBMR and calculateTDEE match Mifflin-St Jeor', () => {
  // Male: 10*80 + 6.25*175 - 5*28 + 5 = 800 + 1093.75 - 140 + 5 = 1758.75 -> 1759
  assert.equal(calculateBMR(80, 175, 28, 'male'), 1759);
  // Female: 10*60 + 6.25*165 - 5*26 - 161 = 600 + 1031.25 - 130 - 161 = 1340.25 -> 1340
  assert.equal(calculateBMR(60, 165, 26, 'female'), 1340);
  // TDEE moderately active (1.55): round(1759 * 1.55) = 2726
  assert.equal(calculateTDEE(sampleProfile), 2726);
});

test('calculateDailyTargets enforces deficit and safe macro distribution', () => {
  const targets = calculateDailyTargets(sampleProfile);
  // -0.5 kg/wk = -550 kcal/day -> 2726 - 550 = 2176 kcal
  assert.equal(targets.targetCalories, 2176);
  assert.equal(targets.estimatedWeeksToGoal, 16);
  assert.ok(targets.proteinG >= 120 && targets.proteinG <= 150);
  assert.ok(targets.carbsG > 0 && targets.fatG > 0);
});

test('calculateStepMetrics scales accurately with height and weight', () => {
  const stride = calculateStrideLengthMeters(175, 'male');
  assert.equal(stride, 0.73);
  const metrics = calculateStepMetrics(10000, 80, 175, 'male');
  assert.equal(metrics.distanceKm, 7.3);
  // 7.3 km * 80 kg * 0.72 = 420.48 -> 420 kcal
  assert.equal(metrics.caloriesBurned, 420);

  // Slow vs Normal vs Fast pace scaling with body weight & auto-derived duration
  const slow = calculateStepMetrics(5000, 90, 178, 'male', 'slow');
  const normal = calculateStepMetrics(5000, 90, 178, 'male', 'normal');
  const fast = calculateStepMetrics(5000, 90, 178, 'male', 'fast');
  assert.ok(slow.distanceKm < normal.distanceKm && normal.distanceKm < fast.distanceKm);
  assert.ok(slow.caloriesBurned < normal.caloriesBurned && normal.caloriesBurned < fast.caloriesBurned);
  assert.ok(slow.estimatedMinutes > normal.estimatedMinutes && normal.estimatedMinutes > fast.estimatedMinutes);

  // Higher body weight burns proportionally more calories for the same steps & pace
  const lighter = calculateStepMetrics(5000, 65, 178, 'male', 'fast');
  assert.ok(fast.caloriesBurned > lighter.caloriesBurned);
});

test('calculateFoodNutrition scales linearly across g, kg, bowl, piece, oz, lb', () => {
  const ricePer100g = { calories: 130, protein: 2.7, carbs: 28.2, fat: 0.3, fiber: 0.4 };
  const unitWeights = { bowl: 150, cup: 158 };

  const hundredGrams = calculateFoodNutrition(ricePer100g, unitWeights, 'g', 100);
  assert.equal(hundredGrams.gramsEquivalent, 100);
  assert.equal(hundredGrams.calories, 130);
  assert.equal(hundredGrams.protein, 2.7);
  assert.equal(hundredGrams.carbs, 28.2);

  // Switching unit to kg (1 kg = 1000g) must multiply by exactly 10x
  const oneKg = calculateFoodNutrition(ricePer100g, unitWeights, 'kg', 1);
  assert.equal(oneKg.gramsEquivalent, 1000);
  assert.equal(oneKg.calories, 1300);
  assert.equal(oneKg.protein, 27);
  assert.equal(oneKg.carbs, 282);

  // Half kg = 500g
  const halfKg = calculateFoodNutrition(ricePer100g, unitWeights, 'kg', 0.5);
  assert.equal(halfKg.gramsEquivalent, 500);
  assert.equal(halfKg.calories, 650);

  // 2 bowls (2 * 150g = 300g = 3x per 100g)
  const twoBowls = calculateFoodNutrition(ricePer100g, unitWeights, 'bowl', 2);
  assert.equal(twoBowls.gramsEquivalent, 300);
  assert.equal(twoBowls.calories, 390);
  assert.equal(twoBowls.protein, 8.1);
});

test('calculateExerciseCalories and calculateWorkoutTotals compute exact volume and burn', () => {
  const benchPress: WorkoutExerciseLog = {
    id: 'ex-1',
    exerciseId: 'barbell-bench',
    name: 'Barbell Bench Press',
    muscleGroup: 'Chest',
    category: 'strength',
    met: 6.0,
    sets: [
      { id: 's1', reps: 10, weightKg: 60, completed: true },
      { id: 's2', reps: 10, weightKg: 60, completed: true },
      { id: 's3', reps: 8, weightKg: 65, completed: true },
      { id: 's4', reps: 8, weightKg: 65, completed: false }, // incomplete ignored
    ],
  };

  const treadmill: WorkoutExerciseLog = {
    id: 'ex-2',
    exerciseId: 'treadmill-run',
    name: 'Treadmill Run',
    muscleGroup: 'Cardio',
    category: 'cardio',
    met: 9.8,
    sets: [{ id: 'c1', reps: 1, weightKg: 0, durationMin: 20, completed: true }],
  };

  const benchStats = calculateExerciseCalories(benchPress, 80);
  assert.equal(benchStats.completedSets, 3);
  assert.equal(benchStats.totalReps, 28);
  assert.equal(benchStats.volumeKg, 1720); // 600 + 600 + 520
  assert.ok(benchStats.caloriesBurned > 35 && benchStats.caloriesBurned < 90);

  const cardioStats = calculateExerciseCalories(treadmill, 80);
  // (9.8 * 3.5 * 80 / 200) * 20 = 13.72 * 20 = 274.4 -> 274
  assert.equal(cardioStats.caloriesBurned, 274);

  const totals = calculateWorkoutTotals([benchPress, treadmill], 80);
  assert.equal(totals.completedSets, 4);
  assert.equal(totals.totalSets, 5);
  assert.equal(totals.totalVolumeKg, 1720);
  assert.equal(totals.caloriesBurned, benchStats.caloriesBurned + cardioStats.caloriesBurned);
});

test('supportsPortionSize restricts Small/Medium/Large to matching discrete foods', () => {
  assert.equal(supportsPortionSize('Plain Dosa', 'piece'), true);
  assert.equal(supportsPortionSize('Poori / Puri (Fried Whole Wheat)', 'piece'), true);
  assert.equal(supportsPortionSize('Whole Wheat Roti / Chapati', 'piece'), true);
  assert.equal(supportsPortionSize('Homemade Phulka', undefined), true);
  assert.equal(supportsPortionSize('Plain Dosa', 'g'), false);
  assert.equal(supportsPortionSize('Black Coffee (No Sugar)', 'cup'), false);
  assert.equal(supportsPortionSize('Rolled Oats (Dry)', 'bowl'), false);
  assert.equal(supportsPortionSize('Boiled Whole Egg', 'piece'), false);
  assert.equal(supportsPortionSize('Whey Protein Isolate / Blend', 'scoop'), false);
});

test('calculateExerciseCalories withholds pending AI burn and honors AI analyzed burn', () => {
  const pendingEx: WorkoutExerciseLog = {
    id: 'ex-p',
    exerciseId: 'barbell-bench',
    name: 'Barbell Bench Press',
    muscleGroup: 'Chest',
    category: 'strength',
    met: 6.0,
    aiBurnStatus: 'pending',
    sets: [{ id: 's1', reps: 10, weightKg: 60, completed: true }],
  };
  const pendingStats = calculateExerciseCalories(pendingEx, 80);
  assert.equal(pendingStats.caloriesBurned, 0);

  const analyzedEx: WorkoutExerciseLog = {
    ...pendingEx,
    aiBurnStatus: 'analyzed',
    aiCaloriesBurned: 92,
  };
  const analyzedStats = calculateExerciseCalories(analyzedEx, 80);
  assert.equal(analyzedStats.caloriesBurned, 92);
});
