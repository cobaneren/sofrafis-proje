import type {
  AiCoachMistakeItem,
  AiCoachPeriod,
  AiCoachReviewResult,
  ExpenseEntry,
  MacroTargets,
  MealEntry,
  UserProfile,
  WeightEntry,
} from '../types/app.ts';
import { addDaysLocal, formatTurkishDateLabel } from './date.ts';
import { sumDailyMeals } from './calculations.ts';

export interface CoachReviewPayloadInput {
  period: AiCoachPeriod;
  todayKey: string;
  selectedDate: string;
  profile: UserProfile;
  bmr: number;
  targets: MacroTargets | null;
  meals: MealEntry[];
  expenses: ExpenseEntry[];
  waterByDate: Record<string, number>;
  weights: WeightEntry[];
}

export interface PeriodNutritionSnapshot {
  period: AiCoachPeriod;
  periodLabel: string;
  startDate: string;
  endDate: string;
  totalDays: number;
  loggedDays: number;
  avgCalories: number;
  targetCalories: number;
  avgProtein: number;
  targetProtein: number;
  avgCarbs: number;
  avgFat: number;
  avgFiber: number;
  avgSugar: number;
  avgSalt: number;
  avgWaterGlasses: number;
  waterTargetGlasses: number;
  calorieOverDays: number;
  calorieUnderDays: number;
  proteinShortDays: number;
  outsideMealsCount: number;
  homeMealsCount: number;
  snackMealsCount: number;
  totalSpendTry: number;
  weightStartKg: number | null;
  weightEndKg: number | null;
  daySummaries: Array<{
    date: string;
    calories: number;
    protein: number;
    carbs: number;
    fat: number;
    water: number;
    mealCount: number;
    outsideCount: number;
    mealNames: string[];
  }>;
}

export function buildCoachReviewPayload(
  input: CoachReviewPayloadInput
): PeriodNutritionSnapshot {
  const anchor = input.selectedDate || input.todayKey;
  const totalDays = input.period === 'gun' ? 1 : input.period === 'hafta' ? 7 : 30;
  const dateKeys = Array.from({ length: totalDays }, (_, idx) =>
    addDaysLocal(anchor, idx - (totalDays - 1))
  );

  const periodLabel =
    input.period === 'gun'
      ? formatTurkishDateLabel(anchor, input.todayKey)
      : input.period === 'hafta'
        ? 'Son 7 gün'
        : 'Son 30 gün';

  const targetCalories = input.targets?.calories ?? 1850;
  const targetProtein = input.targets?.protein ?? 100;
  const waterTarget = input.profile.waterTargetGlasses || 8;

  let loggedDays = 0;
  let sumCal = 0;
  let sumPro = 0;
  let sumCarb = 0;
  let sumFat = 0;
  let sumFiber = 0;
  let sumSugar = 0;
  let sumSalt = 0;
  let sumWater = 0;
  let waterLoggedDays = 0;
  let calorieOverDays = 0;
  let calorieUnderDays = 0;
  let proteinShortDays = 0;
  let outsideMealsCount = 0;
  let homeMealsCount = 0;
  let snackMealsCount = 0;

  const daySummaries: PeriodNutritionSnapshot['daySummaries'] = [];

  for (const dk of dateKeys) {
    const dayMeals = input.meals.filter((m) => m.date === dk);
    const totals = sumDailyMeals(input.meals, dk);
    const water = input.waterByDate[dk] ?? 0;

    if (water > 0) {
      waterLoggedDays += 1;
      sumWater += water;
    }

    if (dayMeals.length > 0) {
      loggedDays += 1;
      sumCal += totals.calories;
      sumPro += totals.protein;
      sumCarb += totals.carbs;
      sumFat += totals.fat;
      sumFiber += totals.fiber;
      sumSugar += totals.sugar;
      sumSalt += totals.salt;

      if (totals.calories > targetCalories * 1.1) {
        calorieOverDays += 1;
      } else if (totals.calories < Math.max(input.bmr * 0.85, targetCalories * 0.72)) {
        calorieUnderDays += 1;
      }

      if (totals.protein < targetProtein * 0.8) {
        proteinShortDays += 1;
      }
    }

    let dayOutside = 0;
    for (const m of dayMeals) {
      if (m.source === 'disarida' || m.source === 'kahve') {
        outsideMealsCount += 1;
        dayOutside += 1;
      } else if (m.source === 'atistirmalik') {
        snackMealsCount += 1;
      } else {
        homeMealsCount += 1;
      }
    }

    if (dayMeals.length > 0 || water > 0 || totalDays <= 7) {
      daySummaries.push({
        date: dk,
        calories: Math.round(totals.calories),
        protein: Math.round(totals.protein),
        carbs: Math.round(totals.carbs),
        fat: Math.round(totals.fat),
        water,
        mealCount: dayMeals.length,
        outsideCount: dayOutside,
        mealNames: dayMeals.slice(0, 6).map((m) => `${m.name} (${m.calories} kcal)`),
      });
    }
  }

  const dateSet = new Set(dateKeys);
  const totalSpendTry = Math.round(
    input.expenses
      .filter((e) => dateSet.has(e.date))
      .reduce((sum, e) => sum + e.amountTry, 0)
  );

  const periodWeights = [...input.weights]
    .filter((w) => dateSet.has(w.date))
    .sort((a, b) => a.date.localeCompare(b.date));

  const divisor = Math.max(1, loggedDays);

  return {
    period: input.period,
    periodLabel,
    startDate: dateKeys[0],
    endDate: dateKeys[dateKeys.length - 1],
    totalDays,
    loggedDays,
    avgCalories: loggedDays > 0 ? Math.round(sumCal / divisor) : 0,
    targetCalories,
    avgProtein: loggedDays > 0 ? Math.round(sumPro / divisor) : 0,
    targetProtein,
    avgCarbs: loggedDays > 0 ? Math.round(sumCarb / divisor) : 0,
    avgFat: loggedDays > 0 ? Math.round(sumFat / divisor) : 0,
    avgFiber: loggedDays > 0 ? Math.round((sumFiber / divisor) * 10) / 10 : 0,
    avgSugar: loggedDays > 0 ? Math.round((sumSugar / divisor) * 10) / 10 : 0,
    avgSalt: loggedDays > 0 ? Math.round((sumSalt / divisor) * 10) / 10 : 0,
    avgWaterGlasses:
      waterLoggedDays > 0 ? Math.round((sumWater / waterLoggedDays) * 10) / 10 : 0,
    waterTargetGlasses: waterTarget,
    calorieOverDays,
    calorieUnderDays,
    proteinShortDays,
    outsideMealsCount,
    homeMealsCount,
    snackMealsCount,
    totalSpendTry,
    weightStartKg: periodWeights[0]?.weightKg ?? null,
    weightEndKg:
      periodWeights.length > 0
        ? periodWeights[periodWeights.length - 1].weightKg
        : null,
    daySummaries: daySummaries.slice(-14),
  };
}

export function sanitizeAiCoachReview(
  raw: unknown,
  period: AiCoachPeriod
): AiCoachReviewResult {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const headline =
    typeof obj.headline === 'string' && obj.headline.trim()
      ? obj.headline.trim()
      : 'Dönem analizin hazır.';
  const summary =
    typeof obj.summary === 'string' && obj.summary.trim()
      ? obj.summary.trim()
      : 'Kayıtlarına göre günlük dengeyi ve hedeflerini birlikte değerlendirdik.';

  const rawMistakes = Array.isArray(obj.mistakes) ? obj.mistakes : [];
  const mistakes = rawMistakes
    .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
    .map((m) => {
      const sev: AiCoachMistakeItem['severity'] =
        m.severity === 'yuksek' || m.severity === 'orta' || m.severity === 'hafif'
          ? m.severity
          : 'orta';
      return {
        title: typeof m.title === 'string' ? m.title.trim() : '',
        detail: typeof m.detail === 'string' ? m.detail.trim() : '',
        severity: sev,
      };
    })
    .filter((m) => m.title.length > 0 && m.detail.length > 0)
    .slice(0, 4);

  const wins = (Array.isArray(obj.wins) ? obj.wins : [])
    .filter((w): w is string => typeof w === 'string' && w.trim().length > 0)
    .map((w) => w.trim())
    .slice(0, 3);

  const rawActions = Array.isArray(obj.actions) ? obj.actions : [];
  const actions = rawActions
    .filter((a): a is Record<string, unknown> => Boolean(a && typeof a === 'object'))
    .map((a) => ({
      label: typeof a.label === 'string' ? a.label.trim() : '',
      detail: typeof a.detail === 'string' ? a.detail.trim() : '',
      chefPrompt:
        typeof a.chefPrompt === 'string' && a.chefPrompt.trim()
          ? a.chefPrompt.trim()
          : undefined,
    }))
    .filter((a) => a.label.length > 0 && a.detail.length > 0)
    .slice(0, 3);

  return {
    period,
    headline,
    summary,
    mistakes,
    wins,
    actions,
    generatedAt: Date.now(),
  };
}
