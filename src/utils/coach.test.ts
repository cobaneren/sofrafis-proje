import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createDemoState } from '../data/demoData';
import { calculateMonthlyBudget, calculateNutritionTargets, sumDailyMeals } from './calculations';
import { calculateStreakAndBadges } from './progress';
import {
  COACH_TOPIC_COOLDOWN_MS,
  MAX_DAILY_COACH_ALERTS,
  buildEveningGapClosers,
  calculateHealthyWeightFloorKg,
  calculateWeeklyCoachReport,
  generateDailyCoachInsights,
  generateMacroMealSuggestions,
  getScreenCoachInsight,
} from './coach';

describe('Coach Mode engine, frequency gates & safety guardrails', () => {
  const today = '2026-12-15';

  function buildBaseInput(overrides: Partial<Parameters<typeof generateDailyCoachInsights>[0]> = {}) {
    const state = createDemoState(today, 'dark');
    const calc = calculateNutritionTargets(state.profile);
    const dailyTotals = sumDailyMeals(state.meals, today);
    const budget = calculateMonthlyBudget(state.profile.monthlyBudgetTry, state.expenses, today);
    const streak = calculateStreakAndBadges({
      meals: state.meals,
      waterByDate: state.waterByDate,
      waterTarget: state.profile.waterTargetGlasses,
      budget,
      fastingCompletedCount: 0,
      todayKey: today,
    });

    return {
      profile: state.profile,
      bmr: calc.bmr,
      targets: calc.targets,
      dailyTotals,
      dayMeals: state.meals.filter((m) => m.date === today),
      allMeals: state.meals,
      expenses: state.expenses,
      budget,
      waterGlasses: 2,
      waterTarget: 8,
      waterByDate: state.waterByDate,
      weights: state.weights,
      streakSummary: streak,
      selectedDate: today,
      todayKey: today,
      currentHour: 19,
      nowMs: 1_700_000_000_000,
      ...overrides,
    };
  }

  it('caps daily alerts at 2, keeps every shortSummary <= 50 chars, and prioritizes safety first', () => {
    assert.equal(MAX_DAILY_COACH_ALERTS, 2);

    const base = buildBaseInput();
    base.profile.heightCm = 170;
    base.profile.goalWeightKg = 45; // BMI floor ~53.5 kg

    const insights = generateDailyCoachInsights(base);
    assert.ok(insights.length > 0 && insights.length <= 2);
    assert.equal(insights[0].id, 'safety-bmi-floor');
    assert.equal(insights[0].type, 'safety');

    for (const item of insights) {
      assert.ok(
        item.shortSummary.length <= 50,
        `shortSummary too long (${item.shortSummary.length}): ${item.shortSummary}`
      );
    }

    // Dismissing an alert suppresses it for that day
    const afterDismiss = generateDailyCoachInsights({
      ...base,
      dismissedIds: ['safety-bmi-floor'],
    });
    assert.ok(!afterDismiss.some((i) => i.id === 'safety-bmi-floor'));
  });

  it('enforces time gates: no water before 12:00, no protein/calories before 18:00', () => {
    const base = buildBaseInput({
      waterGlasses: 1,
      dailyTotals: {
        calories: 2600,
        protein: 35,
        carbs: 280,
        fat: 90,
        fiber: 4,
        sugar: 45,
        salt: 6.2,
        homeEstimatedCostTry: 80,
        paidMealCostTry: 120,
      },
    });

    // At 10:00 -> neither water nor calorie/protein/sugar/salt should fire
    const morning = generateDailyCoachInsights({ ...base, currentHour: 10 });
    assert.ok(!morning.some((i) => i.id === 'deficit-water'));
    assert.ok(!morning.some((i) => i.id === 'excess-calories'));
    assert.ok(!morning.some((i) => i.id === 'deficit-protein'));

    // At 14:00 -> water CAN fire, calorie/protein still gated until 18:00
    const afternoon = generateDailyCoachInsights({ ...base, currentHour: 14 });
    assert.ok(afternoon.some((i) => i.id === 'deficit-water'));
    assert.ok(!afternoon.some((i) => i.id === 'excess-calories'));
    assert.ok(!afternoon.some((i) => i.id === 'deficit-protein'));

    // At 19:00 -> calorie & protein alerts can fire
    const evening = generateDailyCoachInsights({ ...base, currentHour: 19 });
    assert.ok(evening.some((i) => i.id === 'excess-calories' || i.id === 'deficit-protein'));
  });

  it('enforces 24h topic cooldown, 2/day shown cap, and coachMode off/important', () => {
    const now = 1_700_000_000_000;
    const base = buildBaseInput({
      waterGlasses: 2,
      currentHour: 14,
      nowMs: now,
    });

    const first = generateDailyCoachInsights(base);
    assert.equal(first[0]?.id, 'deficit-water');
    assert.equal(first[0]?.shortSummary, 'Su geride, 2/8 bardak');

    // Within 24h cooldown -> suppressed
    const cooledDown = generateDailyCoachInsights({
      ...base,
      coachTopicCooldownUntil: { 'deficit-water': now + COACH_TOPIC_COOLDOWN_MS },
    });
    assert.ok(!cooledDown.some((i) => i.id === 'deficit-water'));

    // After 24h cooldown expires -> eligible again
    const after24h = generateDailyCoachInsights({
      ...base,
      nowMs: now + COACH_TOPIC_COOLDOWN_MS + 1000,
      coachTopicCooldownUntil: { 'deficit-water': now + COACH_TOPIC_COOLDOWN_MS },
    });
    assert.ok(after24h.some((i) => i.id === 'deficit-water'));

    // Daily shown cap: if 2 other topics were already shown today, a 3rd topic does not surface
    const capped = generateDailyCoachInsights({
      ...base,
      coachDailyShownIds: ['topic-a', 'topic-b'],
    });
    assert.equal(capped.length, 0);

    // coachMode: 'off' returns empty list and null on detail screens
    const offList = generateDailyCoachInsights({ ...base, coachMode: 'off' });
    assert.equal(offList.length, 0);
    assert.equal(getScreenCoachInsight('water', { ...base, coachMode: 'off' }), null);

    // coachMode: 'important' hides positive/habit messages
    const importantOnly = generateDailyCoachInsights({
      ...base,
      waterGlasses: 8,
      coachMode: 'important',
    });
    assert.ok(!importantOnly.some((i) => i.type === 'positive' || i.type === 'habit'));
  });

  it('warns when weekly weight loss exceeds 1 kg/week and computes BMI floor accurately', () => {
    assert.equal(calculateHealthyWeightFloorKg(170), 53.5);

    const base = buildBaseInput({
      waterGlasses: 8,
      currentHour: 15,
      weights: [
        { id: 'w1', date: '2026-12-01', weightKg: 70 },
        { id: 'w2', date: '2026-12-08', weightKg: 68.4 },
        { id: 'w3', date: '2026-12-15', weightKg: 66.8 },
      ],
    });

    const insights = generateDailyCoachInsights(base);
    assert.ok(insights.some((i) => i.id === 'safety-rapid-loss'));
  });

  it('returns null on detail pages when there is no issue, and returns quiet note when an issue exists', () => {
    const base = buildBaseInput({ waterGlasses: 3, currentHour: 16 });
    const waterNote = getScreenCoachInsight('water', base);
    assert.ok(waterNote !== null);
    assert.ok(waterNote.whatHappened.includes('3/8'));

    // When water goal is met -> null (nothing shown!)
    const waterOk = getScreenCoachInsight('water', { ...base, waterGlasses: 8 });
    assert.equal(waterOk, null);

    // Budget within limit -> null
    const budgetOk = getScreenCoachInsight('budget', base);
    assert.equal(budgetOk, null);
  });

  it('generates 3 allergen-safe macro suggestions and weekly coach score report', () => {
    const suggestions = generateMacroMealSuggestions({
      remainingCalories: 650,
      remainingProtein: 45,
      remainingCarbs: 80,
      remainingFat: 18,
      allergies: ['süt', 'yumurta'],
    });

    assert.equal(suggestions.length, 3);
    for (const s of suggestions) {
      assert.ok(!s.allergens.includes('süt'));
      assert.ok(!s.allergens.includes('yumurta'));
      assert.ok(s.highlightMacroLabel.length > 0);
    }

    const state = createDemoState(today, 'dark');
    const calc = calculateNutritionTargets(state.profile);
    const budget = calculateMonthlyBudget(state.profile.monthlyBudgetTry, state.expenses, today);
    const report = calculateWeeklyCoachReport({
      allMeals: state.meals,
      expenses: state.expenses,
      waterByDate: state.waterByDate,
      waterTarget: state.profile.waterTargetGlasses,
      targets: calc.targets,
      budget,
      weights: state.weights,
      goalWeightKg: state.profile.goalWeightKg,
      todayKey: today,
    });

    assert.ok(report.overallScore >= 0 && report.overallScore <= 100);
    assert.equal(report.breakdown.length, 5);
  });
});

describe('buildEveningGapClosers (0 ms local evening macro & budget closer)', () => {
  const samplePantry = [
    {
      id: 'p1',
      name: 'Tavuk göğsü',
      qtyLabel: '500 g',
      category: 'et_tavuk' as const,
      priceTry: 135,
      addedDate: '2026-12-15',
    },
    {
      id: 'p2',
      name: 'Süzme yoğurt',
      qtyLabel: '400 g',
      category: 'sut_kahvalti' as const,
      priceTry: 65,
      addedDate: '2026-12-15',
    },
  ];

  it('respects trigger thresholds for hour, daily progress ratio, remaining calories, and remaining protein', () => {
    // Before 17:00 AND < 65% consumed -> should NOT trigger
    const earlyMorning = buildEveningGapClosers({
      remainingCalories: 900,
      remainingProtein: 60,
      dailySpendableTry: 200,
      pantryItems: samplePantry,
      currentHour: 11,
      consumedCalories: 600,
      targetCalories: 1800,
    });
    assert.equal(earlyMorning.length, 0);

    // Before 17:00 BUT >= 65% consumed -> SHOULD trigger
    const highProgressAfternoon = buildEveningGapClosers({
      remainingCalories: 500,
      remainingProtein: 35,
      dailySpendableTry: 200,
      pantryItems: samplePantry,
      currentHour: 14,
      consumedCalories: 1300,
      targetCalories: 1800,
    });
    assert.ok(highProgressAfternoon.length >= 2 && highProgressAfternoon.length <= 3);

    // At 17:00+ even with < 65% consumed -> SHOULD trigger
    const evening = buildEveningGapClosers({
      remainingCalories: 500,
      remainingProtein: 35,
      dailySpendableTry: 200,
      pantryItems: samplePantry,
      currentHour: 18,
      consumedCalories: 900,
      targetCalories: 1800,
    });
    assert.ok(evening.length >= 2 && evening.length <= 3);

    // Remaining calories < 150 -> should NOT trigger
    const lowCal = buildEveningGapClosers({
      remainingCalories: 120,
      remainingProtein: 30,
      dailySpendableTry: 200,
      pantryItems: samplePantry,
      currentHour: 19,
      consumedCalories: 1680,
      targetCalories: 1800,
    });
    assert.equal(lowCal.length, 0);

    // Remaining protein < 18 -> should NOT trigger
    const lowProtein = buildEveningGapClosers({
      remainingCalories: 450,
      remainingProtein: 14,
      dailySpendableTry: 200,
      pantryItems: samplePantry,
      currentHour: 19,
      consumedCalories: 1350,
      targetCalories: 1800,
    });
    assert.equal(lowProtein.length, 0);
  });

  it('strictly excludes all user allergens without falling back to allergenic items', () => {
    const results = buildEveningGapClosers({
      remainingCalories: 500,
      remainingProtein: 40,
      dailySpendableTry: 200,
      pantryItems: samplePantry,
      allergies: ['süt', 'yumurta', 'balık', 'gluten'],
      currentHour: 19,
      consumedCalories: 1300,
      targetCalories: 1800,
    });

    assert.ok(results.length >= 2);
    for (const s of results) {
      assert.ok(!s.allergens.includes('süt'));
      assert.ok(!s.allergens.includes('laktoz'));
      assert.ok(!s.allergens.includes('yumurta'));
      assert.ok(!s.allergens.includes('balık'));
      assert.ok(!s.allergens.includes('gluten'));
    }
  });

  it('prioritizes pantry matches with 0 ₺ extra cost and respects budget and calorie caps', () => {
    const withPantry = buildEveningGapClosers({
      remainingCalories: 450,
      remainingProtein: 42,
      dailySpendableTry: 120,
      pantryItems: samplePantry,
      currentHour: 19,
      consumedCalories: 1350,
      targetCalories: 1800,
    });

    assert.ok(withPantry.length >= 2);
    assert.equal(withPantry[0].inPantryMatch, true);
    assert.equal(withPantry[0].extraCostTry, 0);
    assert.ok(withPantry[0].reasonLabel?.includes('0 ₺'));

    // Tight budget (0 ₺ daily spendable): only 0 ₺ pantry matches should pass
    const zeroBudgetWithPantry = buildEveningGapClosers({
      remainingCalories: 450,
      remainingProtein: 42,
      dailySpendableTry: 0,
      pantryItems: samplePantry,
      currentHour: 19,
      consumedCalories: 1350,
      targetCalories: 1800,
    });
    assert.ok(zeroBudgetWithPantry.length >= 1);
    for (const item of zeroBudgetWithPantry) {
      assert.equal(item.extraCostTry, 0);
      assert.ok(item.calories <= 450 + 60);
    }

    // Tight budget (32 ₺) with empty pantry: no suggestion exceeds 32 ₺ or calorie + 60
    const tightBudgetNoPantry = buildEveningGapClosers({
      remainingCalories: 300,
      remainingProtein: 25,
      dailySpendableTry: 32,
      pantryItems: [],
      currentHour: 19,
      consumedCalories: 1500,
      targetCalories: 1800,
    });
    assert.ok(tightBudgetNoPantry.length >= 1);
    for (const item of tightBudgetNoPantry) {
      assert.ok((item.extraCostTry ?? item.estimatedCostTry) <= 32);
      assert.ok(item.calories <= 300 + 60);
    }
  });
});
