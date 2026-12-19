import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { MealEntry, UserProfile, WeightEntry } from '../types/app';
import { calculateMonthlyBudget, calculateNutritionTargets } from './calculations';
import {
  buildWeeklyOneSentenceSummary,
  calculateFastingProgress,
  calculateStreakAndBadges,
  calculateWeeklyTargetSuggestion,
  formatDurationClock,
} from './progress';

function makeProfile(overrides: Partial<UserProfile> = {}): UserProfile {
  return {
    name: 'Test',
    sex: 'female',
    age: 29,
    heightCm: 165,
    weightKg: 64,
    goalWeightKg: 60,
    activityLevel: 1.55,
    goal: 'lose',
    isPregnant: false,
    isBreastfeeding: false,
    monthlyBudgetTry: 12000,
    waterTargetGlasses: 8,
    manualTargets: null,
    onboardingCompleted: true,
    ...overrides,
  };
}

function makeMeal(date: string, calories: number, fiber = 8): MealEntry {
  return {
    id: `m-${date}-${calories}`,
    date,
    period: 'ogle',
    name: 'Örnek öğün',
    amount: 1,
    unit: 'porsiyon',
    baseAmount: 1,
    baseCalories: calories,
    baseProtein: 25,
    baseCarbs: 30,
    baseFat: 10,
    baseFiber: fiber,
    baseSugar: 4,
    baseSalt: 1,
    baseCostTry: 50,
    calories,
    protein: 25,
    carbs: 30,
    fat: 10,
    fiber,
    sugar: 4,
    salt: 1,
    source: 'ev',
    costTry: 50,
    createdAt: Date.now(),
  };
}

describe('Step B progress, weekly summary, target suggestion & fasting logic', () => {
  it('computes consecutive logging streak and earned badges', () => {
    const today = '2026-05-12';
    const meals = [
      makeMeal('2026-05-12', 1200, 22),
      makeMeal('2026-05-11', 1500, 18),
      makeMeal('2026-05-10', 1400, 14),
    ];
    const budget = calculateMonthlyBudget(
      10000,
      [
        {
          id: 'e1',
          date: '2026-05-10',
          category: 'market',
          title: 'Market',
          amountTry: 1500,
          createdAt: 1,
        },
      ],
      today
    );

    const summary = calculateStreakAndBadges({
      meals,
      waterByDate: { '2026-05-12': 8 },
      waterTarget: 8,
      budget,
      fastingCompletedCount: 1,
      todayKey: today,
    });

    assert.equal(summary.streakDays, 3);
    assert.equal(summary.activeDaysLast7, 3);
    const earnedIds = summary.badges.filter((b) => b.earned).map((b) => b.id);
    assert.ok(earnedIds.includes('streak_3'));
    assert.ok(earnedIds.includes('water_goal'));
    assert.ok(earnedIds.includes('budget_smart'));
    assert.ok(earnedIds.includes('fiber_balanced'));
    assert.ok(earnedIds.includes('first_fast'));
  });

  it('produces a concise single-sentence weekly summary', () => {
    const today = '2026-05-12';
    const sentence = buildWeeklyOneSentenceSummary({
      meals: [makeMeal('2026-05-12', 1700), makeMeal('2026-05-11', 1800)],
      expenses: [],
      weights: [
        { id: 'w1', date: '2026-05-06', weightKg: 65.0 },
        { id: 'w2', date: '2026-05-12', weightKg: 64.5 },
      ],
      targets: { calories: 1800, protein: 110, carbs: 180, fat: 54 },
      todayKey: today,
    });

    assert.ok(sentence.includes('Son 7 günde 2 gün kayıt tuttun'));
    assert.ok(sentence.includes('1.750 kcal') || sentence.includes('1750 kcal'));
    // Must be a single sentence ending with a period
    assert.equal(sentence.endsWith('.'), true);
  });

  it('proposes a gentle cut on lose-goal plateau and never drops below BMR', () => {
    const today = '2026-05-12';
    // Sedentary small profile so current target is close to BMR
    const profile = makeProfile({
      weightKg: 52,
      heightCm: 158,
      age: 35,
      activityLevel: 1.2,
      goal: 'lose',
    });
    const calc = calculateNutritionTargets(profile);
    assert.ok(calc.targets !== null);
    // Start slightly above BMR (+60 kcal) so -120 kcal cut MUST clamp to BMR!
    const slightlyAboveBmr = {
      ...calc.targets,
      calories: calc.bmr + 60,
    };

    const weights: WeightEntry[] = [
      { id: 'w1', date: '2026-05-05', weightKg: 52.0 },
      { id: 'w2', date: '2026-05-12', weightKg: 52.1 },
    ];

    const suggestion = calculateWeeklyTargetSuggestion({
      profile,
      weights,
      currentCalc: calc,
      activeTargets: slightlyAboveBmr,
      approvedOverride: null,
      dismissedWeekKey: null,
      todayKey: today,
    });

    assert.ok(suggestion !== null);
    assert.equal(suggestion.clampedToBmr, true);
    assert.equal(suggestion.suggestedCalories, calc.bmr);
    assert.ok(suggestion.suggestedCalories >= calc.bmr);
  });

  it('blocks weekly target suggestions under safety guardrails (<18, pregnant, breastfeeding)', () => {
    const today = '2026-05-12';
    const weights: WeightEntry[] = [
      { id: 'w1', date: '2026-05-05', weightKg: 60.0 },
      { id: 'w2', date: '2026-05-12', weightKg: 60.2 },
    ];

    for (const restricted of [
      makeProfile({ age: 16 }),
      makeProfile({ isPregnant: true }),
      makeProfile({ isBreastfeeding: true }),
    ]) {
      const calc = calculateNutritionTargets(restricted);
      const suggestion = calculateWeeklyTargetSuggestion({
        profile: restricted,
        weights,
        currentCalc: calc,
        activeTargets: { calories: 1800, protein: 90, carbs: 200, fat: 55 },
        approvedOverride: null,
        dismissedWeekKey: null,
        todayKey: today,
      });
      assert.equal(suggestion, null);
    }
  });

  it('computes intermittent fasting elapsed, remaining, phase, and clock formatting', () => {
    const start = 1_700_000_000_000;
    const thirteenHoursLater = start + 13 * 3600 * 1000;
    const progress = calculateFastingProgress(
      {
        enabled: true,
        planHours: 16,
        isActive: true,
        startedAt: start,
        completedCount: 0,
      },
      thirteenHoursLater
    );

    assert.equal(progress.elapsedSec, 13 * 3600);
    assert.equal(progress.remainingSec, 3 * 3600);
    assert.equal(progress.percent, 81);
    assert.equal(progress.isComplete, false);
    assert.equal(progress.phaseLabel, 'Yağ yakımı bölgesi');
    assert.equal(formatDurationClock(progress.remainingSec), '03:00:00');
  });
});
