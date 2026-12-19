import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateBmr,
  calculateMonthlyBudget,
  calculateNutritionTargets,
  computeCalorieRingMetrics,
  doesSourceDeductBudget,
  scaleNutritionByPortion,
  sumDailyMeals,
} from './calculations';
import {
  addDaysLocal,
  getRemainingDaysInMonth,
  toLocalDateKey,
  toLocalMonthKey,
} from './date';
import { formatTry, parseTurkishNumber } from './format';
import { createDefaultProfile } from './storage';
import type { ExpenseEntry, MealEntry } from '../types/app';

test('Mifflin-St Jeor BMR formula for male and female', () => {
  // Male: 10*80 + 6.25*180 - 5*30 + 5 = 800 + 1125 - 150 + 5 = 1780
  assert.equal(calculateBmr(80, 180, 30, 'male'), 1780);
  // Female: 10*60 + 6.25*165 - 5*28 - 161 = 600 + 1031.25 - 140 - 161 = 1330.25
  assert.equal(calculateBmr(60, 165, 28, 'female'), 1330.25);
});

test('Calorie and macro targets respect goal factors, protein/kg, 27% fat, and BMR floor', () => {
  const base = createDefaultProfile();
  // Sedentary (1.2) + lose (-15%): 1.2 * 0.85 = 1.02 > 1.0 so above BMR
  const loseMod = calculateNutritionTargets({
    ...base,
    sex: 'male',
    age: 30,
    heightCm: 180,
    weightKg: 80,
    activityLevel: 1.55,
    goal: 'lose',
  });
  assert.equal(loseMod.bmr, 1780);
  assert.equal(loseMod.tdee, 2759);
  assert.equal(loseMod.targets?.calories, Math.round(2759 * 0.85)); // 2345
  assert.equal(loseMod.targets?.protein, Math.round(80 * 1.8)); // 144
  assert.equal(loseMod.targets?.fat, Math.round((2345 * 0.27) / 9)); // 70
  assert.equal(loseMod.clampedToBmr, false);

  // Maintain uses 1.4 g/kg protein and TDEE
  const maintain = calculateNutritionTargets({
    ...base,
    sex: 'female',
    age: 29,
    heightCm: 165,
    weightKg: 64,
    activityLevel: 1.375,
    goal: 'maintain',
  });
  assert.equal(maintain.targets?.calories, maintain.tdee);
  assert.equal(maintain.targets?.protein, Math.round(64 * 1.4));

  // Gain uses TDEE + 10% and 1.8 g/kg protein
  const gain = calculateNutritionTargets({
    ...base,
    sex: 'male',
    age: 25,
    heightCm: 175,
    weightKg: 70,
    activityLevel: 1.725,
    goal: 'gain',
  });
  assert.equal(gain.targets?.calories, Math.round(gain.tdee * 1.1));
  assert.equal(gain.targets?.protein, Math.round(70 * 1.8));
});

test('BMR floor clamps calories when sedentary lose dips below BMR or edge case', () => {
  // Check exact BMR floor using a hypothetical check: even at activity 1.2, 1.2 * 0.85 = 1.02 >= 1.0
  // Verify BMR floor invariant always holds across all activity multipliers
  const base = createDefaultProfile();
  const multipliers = [1.2, 1.375, 1.55, 1.725, 1.9] as const;
  for (const activityLevel of multipliers) {
    const res = calculateNutritionTargets({
      ...base,
      age: 45,
      weightKg: 50,
      heightCm: 155,
      activityLevel,
      goal: 'lose',
    });
    assert.ok(res.targets !== null);
    assert.ok(res.targets.calories >= res.bmr);
  }
});

test('Safety guardrails block auto targets for under 18, pregnancy, and breastfeeding', () => {
  const base = createDefaultProfile();

  const teen = calculateNutritionTargets({ ...base, age: 17 });
  assert.equal(teen.autoTargetBlocked, true);
  assert.equal(teen.targets, null);

  const pregnant = calculateNutritionTargets({ ...base, age: 28, isPregnant: true });
  assert.equal(pregnant.autoTargetBlocked, true);
  assert.equal(pregnant.targets, null);

  const nursing = calculateNutritionTargets({ ...base, age: 28, isBreastfeeding: true });
  assert.equal(nursing.autoTargetBlocked, true);
  assert.equal(nursing.targets, null);
});

test('Budget only deducts paid expenses, rolls over cleanly on new month, and formats over-budget without minus', () => {
  assert.equal(doesSourceDeductBudget('ev'), false);
  assert.equal(doesSourceDeductBudget('disarida'), true);
  assert.equal(doesSourceDeductBudget('kahve'), true);
  assert.equal(doesSourceDeductBudget('atistirmalik'), true);

  const expenses: ExpenseEntry[] = [
    {
      id: 'e1',
      date: '2026-11-28', // previous month — must stay in history and not count in Dec
      category: 'market',
      title: 'Kasım market',
      amountTry: 5000,
      createdAt: 1,
    },
    {
      id: 'e2',
      date: '2026-12-05',
      category: 'market',
      title: 'Aralık market',
      amountTry: 6000,
      createdAt: 2,
    },
    {
      id: 'e3',
      date: '2026-12-14',
      category: 'disarida',
      title: 'Öğle',
      amountTry: 4320,
      createdAt: 3,
    },
  ];

  // Dec 14 in 31-day month => 31 - 14 + 1 = 18 remaining days
  assert.equal(getRemainingDaysInMonth('2026-12-14'), 18);

  // Under budget: 12000 - 10320 = 1680 remaining / 18 = 93 daily spendable
  const normal = calculateMonthlyBudget(12000, expenses, '2026-12-14');
  assert.equal(normal.spentTry, 10320);
  assert.equal(normal.remainingTry, 1680);
  assert.equal(normal.isOverBudget, false);
  assert.equal(normal.dailySpendableTry, Math.floor(1680 / 18));

  // Over budget by 320 ₺
  const over = calculateMonthlyBudget(10000, expenses, '2026-12-14');
  assert.equal(over.isOverBudget, true);
  assert.equal(over.overBudgetTry, 320);
  assert.equal(over.remainingTry, 0);
  assert.equal(over.overBudgetLabel, '320 ₺ aştın');
  assert.equal(over.overBudgetLabel?.includes('-'), false);

  // New month rollover (Jan 2027) starts fresh at 0 spent
  const jan = calculateMonthlyBudget(10000, expenses, '2027-01-01');
  assert.equal(jan.spentTry, 0);
  assert.equal(jan.remainingTry, 10000);
  assert.equal(jan.remainingDays, 31);
});

test('Home meal cost is info-only while paid meal cost is tracked separately', () => {
  const meals: MealEntry[] = [
    {
      id: 'm1',
      date: '2026-12-14',
      period: 'kahvalti',
      name: 'Menemen',
      amount: 1,
      unit: 'porsiyon',
      baseAmount: 1,
      baseCalories: 300,
      baseProtein: 16,
      baseCarbs: 12,
      baseFat: 20,
      baseCostTry: 40,
      calories: 300,
      protein: 16,
      carbs: 12,
      fat: 20,
      source: 'ev',
      costTry: 40,
      createdAt: 1,
    },
    {
      id: 'm2',
      date: '2026-12-14',
      period: 'ogle',
      name: 'Tavuk salata',
      amount: 1,
      unit: 'porsiyon',
      baseAmount: 1,
      baseCalories: 450,
      baseProtein: 40,
      baseCarbs: 20,
      baseFat: 22,
      baseCostTry: 220,
      calories: 450,
      protein: 40,
      carbs: 20,
      fat: 22,
      source: 'disarida',
      costTry: 220,
      createdAt: 2,
    },
  ];
  const totals = sumDailyMeals(meals, '2026-12-14');
  assert.equal(totals.calories, 750);
  assert.equal(totals.homeEstimatedCostTry, 40);
  assert.equal(totals.paidMealCostTry, 220);
});

test('Portion scaling recalculates calories, macros, micronutrients, and cost proportionally', () => {
  const scaled = scaleNutritionByPortion(
    {
      baseAmount: 100,
      baseCalories: 200,
      baseProtein: 20,
      baseCarbs: 10,
      baseFat: 8,
      baseFiber: 4.2,
      baseSugar: 6.4,
      baseSalt: 0.8,
      baseCostTry: 50,
    },
    150
  );
  assert.equal(scaled.calories, 300);
  assert.equal(scaled.protein, 30);
  assert.equal(scaled.carbs, 15);
  assert.equal(scaled.fat, 12);
  assert.equal(scaled.fiber, 6.3);
  assert.equal(scaled.sugar, 9.6);
  assert.equal(scaled.salt, 1.2);
  assert.equal(scaled.costTry, 75);
});

test('Daily meal summation aggregates fiber, sugar, and salt accurately with legacy fallback', () => {
  const meals: MealEntry[] = [
    {
      id: 'm-micro-1',
      date: '2026-12-14',
      period: 'kahvalti',
      name: 'Yulaf kasesi',
      amount: 1,
      unit: 'kase',
      baseAmount: 1,
      baseCalories: 350,
      baseProtein: 17,
      baseCarbs: 38,
      baseFat: 14,
      baseFiber: 6.5,
      baseSugar: 8.2,
      baseSalt: 0.3,
      baseCostTry: 34,
      calories: 350,
      protein: 17,
      carbs: 38,
      fat: 14,
      fiber: 6.5,
      sugar: 8.2,
      salt: 0.3,
      source: 'ev',
      costTry: 34,
      createdAt: 1,
    },
    {
      id: 'm-micro-2',
      date: '2026-12-14',
      period: 'ogle',
      name: 'Mercimek çorbası (eski kayıt)',
      amount: 1,
      unit: 'kase',
      baseAmount: 1,
      baseCalories: 185,
      baseProtein: 11,
      baseCarbs: 28,
      baseFat: 3,
      baseCostTry: 18,
      calories: 185,
      protein: 11,
      carbs: 28,
      fat: 3,
      source: 'ev',
      costTry: 18,
      createdAt: 2,
    },
  ];
  const totals = sumDailyMeals(meals, '2026-12-14');
  assert.equal(totals.fiber, 6.5);
  assert.equal(totals.sugar, 8.2);
  assert.equal(totals.salt, 0.3);
});

test('Open Food Facts barcode validation and nutrition mapping works accurately', async () => {
  const { isValidBarcode, mapOpenFoodFactsProduct, normalizeBarcode } = await import('./barcode');
  assert.equal(normalizeBarcode('869 0504-011507'), '8690504011507');
  assert.equal(isValidBarcode('8690504011507'), true);
  assert.equal(isValidBarcode('12345'), false);

  const mapped = mapOpenFoodFactsProduct('8690504011507', {
    product_name_tr: 'Süzme Yoğurt',
    brands: 'Sütaş, Türkiye',
    serving_quantity: 150,
    serving_size: '150 g',
    nutriments: {
      'energy-kcal_100g': 110,
      proteins_100g: 7,
      carbohydrates_100g: 4,
      fat_100g: 7,
      fiber_100g: 0,
      sugars_100g: 3.8,
      sodium_100g: 0.16, // 0.4g salt per 100g -> 0.6g per 150g
    },
  });
  assert.ok(mapped);
  assert.equal(mapped.name, 'Sütaş Süzme Yoğurt');
  assert.equal(mapped.amount, 150);
  assert.equal(mapped.calories, 165);
  assert.equal(mapped.protein, 11);
  assert.equal(mapped.sugar, 5.7);
  assert.equal(mapped.salt, 0.6);
});

test('Local date keys and Turkish number formatting/parsing work accurately', () => {
  const lateNight = new Date(2026, 11, 14, 23, 55, 0);
  assert.equal(toLocalDateKey(lateNight), '2026-12-14');
  assert.equal(toLocalMonthKey('2026-12-14'), '2026-12');
  assert.equal(addDaysLocal('2026-12-31', 1), '2027-01-01');
  assert.equal(addDaysLocal('2026-03-01', -1), '2026-02-28');

  assert.equal(parseTurkishNumber('72,5'), 72.5);
  assert.equal(parseTurkishNumber('1.250,50'), 1250.5);
  assert.equal(parseTurkishNumber('12.000'), 12000);
  assert.equal(formatTry(1250), '1.250 ₺');
});

test('Calorie ring metrics start empty at 0 kcal, fill up as meals are eaten, and turn red immediately on overshoot', () => {
  const fresh = computeCalorieRingMetrics(0, 2000);
  assert.equal(fresh.hasTarget, true);
  assert.equal(fresh.isOver, false);
  assert.equal(fresh.remaining, 2000);
  assert.equal(fresh.arcRatio, 0);
  assert.equal(fresh.remainingPercent, 100);

  const mid = computeCalorieRingMetrics(1200, 2000);
  assert.equal(mid.isOver, false);
  assert.equal(mid.remaining, 800);
  assert.equal(mid.consumedPercent, 60);
  assert.equal(mid.remainingPercent, 40);
  assert.ok(Math.abs(mid.arcRatio - 0.6) < 0.001);

  const exact = computeCalorieRingMetrics(2000, 2000);
  assert.equal(exact.isOver, false);
  assert.equal(exact.remaining, 0);
  assert.equal(exact.arcRatio, 1);
  assert.equal(exact.isSweetSpot, true);

  // Even 1 kcal over triggers red alert immediately (full alert ring, no sweet-spot delay)
  const slightlyOver = computeCalorieRingMetrics(2001, 2000);
  assert.equal(slightlyOver.isOver, true);
  assert.equal(slightlyOver.overAmount, 1);
  assert.equal(slightlyOver.remaining, 0);
  assert.equal(slightlyOver.arcRatio, 1);
  assert.equal(slightlyOver.isSweetSpot, false);
});

