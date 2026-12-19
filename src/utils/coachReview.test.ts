import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildCoachReviewPayload, sanitizeAiCoachReview } from './coachReview';
import type { MealEntry, UserProfile } from '../types/app';

const SAMPLE_PROFILE: UserProfile = {
  name: 'Zeynep',
  sex: 'female',
  age: 29,
  heightCm: 165,
  weightKg: 64,
  goalWeightKg: 61,
  activityLevel: 1.55,
  goal: 'lose',
  isPregnant: false,
  isBreastfeeding: false,
  monthlyBudgetTry: 12000,
  waterTargetGlasses: 8,
  allergies: [],
  manualTargets: null,
  onboardingCompleted: true,
};

function makeMeal(overrides: Partial<MealEntry>): MealEntry {
  return {
    id: overrides.id ?? 'm-1',
    date: overrides.date ?? '2026-12-15',
    period: overrides.period ?? 'ogle',
    name: overrides.name ?? 'Test',
    amount: 1,
    unit: 'porsiyon',
    baseAmount: 1,
    baseCalories: 500,
    baseProtein: 30,
    baseCarbs: 50,
    baseFat: 20,
    baseCostTry: 50,
    calories: overrides.calories ?? 500,
    protein: overrides.protein ?? 30,
    carbs: overrides.carbs ?? 50,
    fat: overrides.fat ?? 20,
    source: overrides.source ?? 'ev',
    costTry: overrides.costTry ?? 50,
    createdAt: 1,
    ...overrides,
  };
}

describe('coachReview payload & sanitizer', () => {
  it('aggregates daily, weekly and monthly nutrition metrics accurately', () => {
    const meals: MealEntry[] = [
      makeMeal({ id: 'm1', date: '2026-12-15', calories: 2200, protein: 50, source: 'disarida' }),
      makeMeal({ id: 'm2', date: '2026-12-14', calories: 1600, protein: 110, source: 'ev' }),
      makeMeal({ id: 'm3', date: '2026-12-02', calories: 1700, protein: 95, source: 'atistirmalik' }),
    ];

    const daySnap = buildCoachReviewPayload({
      period: 'gun',
      todayKey: '2026-12-15',
      selectedDate: '2026-12-15',
      profile: SAMPLE_PROFILE,
      bmr: 1380,
      targets: { calories: 1750, protein: 110, carbs: 180, fat: 60 },
      meals,
      expenses: [{ id: 'e1', date: '2026-12-15', category: 'disarida', title: 'Öğle', amountTry: 350, createdAt: 1 }],
      waterByDate: { '2026-12-15': 4 },
      weights: [],
    });

    assert.equal(daySnap.totalDays, 1);
    assert.equal(daySnap.loggedDays, 1);
    assert.equal(daySnap.calorieOverDays, 1);
    assert.equal(daySnap.proteinShortDays, 1);
    assert.equal(daySnap.outsideMealsCount, 1);
    assert.equal(daySnap.avgWaterGlasses, 4);

    const monthSnap = buildCoachReviewPayload({
      period: 'ay',
      todayKey: '2026-12-15',
      selectedDate: '2026-12-15',
      profile: SAMPLE_PROFILE,
      bmr: 1380,
      targets: { calories: 1750, protein: 110, carbs: 180, fat: 60 },
      meals,
      expenses: [],
      waterByDate: {},
      weights: [
        { id: 'w1', date: '2026-12-01', weightKg: 64.8 },
        { id: 'w2', date: '2026-12-15', weightKg: 64.0 },
      ],
    });

    assert.equal(monthSnap.totalDays, 30);
    assert.equal(monthSnap.loggedDays, 3);
    assert.equal(monthSnap.snackMealsCount, 1);
    assert.equal(monthSnap.weightStartKg, 64.8);
    assert.equal(monthSnap.weightEndKg, 64.0);
  });

  it('sanitizes AI coach review response safely', () => {
    const clean = sanitizeAiCoachReview(
      {
        headline: 'Protein hedefin bu hafta geride kalmış.',
        summary: 'Kalori ortalaman dengeli ama dışarı öğünler sodyumu artırmış.',
        mistakes: [
          { title: 'Protein açığı', detail: 'Ortalama 68 g kaldı.', severity: 'yuksek' },
          { title: '', detail: 'ignored', severity: 'orta' },
        ],
        wins: ['Su hedefini 5 gün tutturdun'],
        actions: [
          {
            label: 'Öğle proteinini artır',
            detail: 'Öğleye 120 g tavuk veya yoğurt ekle.',
            chefPrompt: 'Yüksek proteinli pratik öğle öner',
          },
        ],
      },
      'hafta'
    );

    assert.equal(clean.period, 'hafta');
    assert.equal(clean.mistakes.length, 1);
    assert.equal(clean.mistakes[0].severity, 'yuksek');
    assert.equal(clean.wins.length, 1);
    assert.equal(clean.actions[0].chefPrompt, 'Yüksek proteinli pratik öğle öner');
  });
});
