import type {
  ExpenseEntry,
  MacroTargets,
  MealEntry,
  MealSource,
  Sex,
  UserProfile,
} from '../types/app.ts';
import { getRemainingDaysInMonth, toLocalMonthKey } from './date.ts';
import { formatInt, formatTry } from './format.ts';

export interface TargetCalculationResult {
  bmr: number;
  tdee: number;
  targets: MacroTargets | null;
  clampedToBmr: boolean;
  autoTargetBlocked: boolean;
  blockReason: string | null;
}

/**
 * Mifflin-St Jeor BMR:
 * 10 * kg + 6.25 * cm - 5 * age + (male ? +5 : -161)
 */
export function calculateBmr(weightKg: number, heightCm: number, age: number, sex: Sex): number {
  const base = 10 * weightKg + 6.25 * heightCm - 5 * age;
  return base + (sex === 'male' ? 5 : -161);
}

/**
 * Computes nutrition targets with BMR floor and medical safety guardrails.
 */
export function calculateNutritionTargets(profile: UserProfile): TargetCalculationResult {
  const bmrRaw = calculateBmr(profile.weightKg, profile.heightCm, profile.age, profile.sex);
  const bmr = Math.max(0, Math.round(bmrRaw));
  const tdee = Math.max(0, Math.round(bmrRaw * profile.activityLevel));

  // Safety guardrails: under 18, pregnancy, or breastfeeding
  if (profile.age < 18) {
    return {
      bmr,
      tdee,
      targets: profile.manualTargets ?? null,
      clampedToBmr: false,
      autoTargetBlocked: true,
      blockReason:
        '18 yaş altında otomatik kalori hedefi oluşturulmaz. Büyüme dönemine uygun hedef için bir diyetisyen veya hekime danış.',
    };
  }

  if (profile.isPregnant || profile.isBreastfeeding) {
    const phaseLabel =
      profile.isPregnant && profile.isBreastfeeding
        ? 'hamilelik ve emzirme döneminde'
        : profile.isPregnant
          ? 'hamilelik döneminde'
          : 'emzirme döneminde';
    return {
      bmr,
      tdee,
      targets: profile.manualTargets ?? null,
      clampedToBmr: false,
      autoTargetBlocked: true,
      blockReason: `Otomatik hedef hesaplama ${phaseLabel} kapalıdır. Kişisel ihtiyacın için hekimin veya diyetisyeninle belirlediğin hedefleri elle girebilirsin.`,
    };
  }

  const goalFactor =
    profile.goal === 'lose' ? 0.85 : profile.goal === 'gain' ? 1.1 : 1.0;

  const rawGoalCalories = Math.round(tdee * goalFactor);
  const clampedToBmr = rawGoalCalories < bmr;
  const calories = Math.max(rawGoalCalories, bmr);

  const proteinPerKg = profile.goal === 'maintain' ? 1.4 : 1.8;
  const protein = Math.round(profile.weightKg * proteinPerKg);

  // Fat: 27% of calories (9 kcal/g)
  const fat = Math.round((calories * 0.27) / 9);

  // Carbs: remaining calories (4 kcal/g)
  const remainingKcal = calories - protein * 4 - fat * 9;
  const carbs = Math.max(0, Math.round(remainingKcal / 4));

  return {
    bmr,
    tdee,
    targets: { calories, protein, carbs, fat },
    clampedToBmr,
    autoTargetBlocked: false,
    blockReason: null,
  };
}

export const DAILY_MICRO_GUIDELINES = {
  fiberTargetG: 25,
  sugarLimitG: 50,
  saltLimitG: 5,
} as const;

export interface DailyNutritionTotals {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  sugar: number;
  salt: number;
  homeEstimatedCostTry: number;
  paidMealCostTry: number;
}

export function sumDailyMeals(meals: MealEntry[], dateKey: string): DailyNutritionTotals {
  let calories = 0;
  let protein = 0;
  let carbs = 0;
  let fat = 0;
  let fiber = 0;
  let sugar = 0;
  let salt = 0;
  let homeEstimatedCostTry = 0;
  let paidMealCostTry = 0;

  for (const meal of meals) {
    if (meal.date !== dateKey) continue;
    calories += meal.calories;
    protein += meal.protein;
    carbs += meal.carbs;
    fat += meal.fat;
    fiber += meal.fiber ?? 0;
    sugar += meal.sugar ?? 0;
    salt += meal.salt ?? 0;
    if (meal.source === 'ev') {
      homeEstimatedCostTry += meal.costTry;
    } else {
      paidMealCostTry += meal.costTry;
    }
  }

  return {
    calories: Math.round(calories),
    protein: Math.round(protein),
    carbs: Math.round(carbs),
    fat: Math.round(fat),
    fiber: Math.round(fiber * 10) / 10,
    sugar: Math.round(sugar * 10) / 10,
    salt: Math.round(salt * 10) / 10,
    homeEstimatedCostTry: Math.round(homeEstimatedCostTry),
    paidMealCostTry: Math.round(paidMealCostTry),
  };
}

export function doesSourceDeductBudget(source: MealSource): boolean {
  return source !== 'ev';
}

export interface CalorieRingMetrics {
  hasTarget: boolean;
  isOver: boolean;
  remaining: number;
  overAmount: number;
  consumedPercent: number;
  remainingPercent: number;
  /**
   * Progress ring fill ratio (0..1):
   * - Starts empty (0) at 0 kcal consumed
   * - Fills smoothly toward 1 as calories are eaten toward the daily target
   * - Stays full (1) in red alert state when consumed > target
   */
  arcRatio: number;
  isSweetSpot: boolean;
}

export function computeCalorieRingMetrics(
  consumedCalories: number,
  targetCalories: number | null
): CalorieRingMetrics {
  const hasTarget = targetCalories !== null && targetCalories > 0;
  if (!hasTarget) {
    return {
      hasTarget: false,
      isOver: false,
      remaining: 0,
      overAmount: 0,
      consumedPercent: 0,
      remainingPercent: 0,
      arcRatio: 0,
      isSweetSpot: false,
    };
  }

  const safeConsumed = Math.max(0, consumedCalories);
  const diff = targetCalories - safeConsumed;
  const isOver = safeConsumed > targetCalories;
  const remaining = isOver ? 0 : diff;
  const overAmount = isOver ? Math.abs(diff) : 0;
  const consumedRatio = Math.max(0, Math.min(1, safeConsumed / targetCalories));
  const consumedPercent = Math.round((safeConsumed / targetCalories) * 100);
  const remainingRatio = Math.max(0, Math.min(1, diff / targetCalories));
  const remainingPercent = isOver ? 0 : Math.round(remainingRatio * 100);
  const arcRatio = isOver ? 1 : consumedRatio;
  const isSweetSpot = !isOver && consumedPercent >= 90 && consumedPercent <= 100;

  return {
    hasTarget: true,
    isOver,
    remaining,
    overAmount,
    consumedPercent,
    remainingPercent,
    arcRatio,
    isSweetSpot,
  };
}

export interface MonthlyBudgetSummary {
  monthKey: string;
  monthlyBudgetTry: number;
  spentTry: number;
  remainingTry: number;
  isOverBudget: boolean;
  overBudgetTry: number;
  overBudgetLabel: string | null;
  remainingDays: number;
  dailySpendableTry: number;
  spentPercent: number;
  monthExpenses: ExpenseEntry[];
}

/**
 * Calculates monthly budget strictly for the active local YYYY-MM month.
 * New months automatically start at 0 spent while older expenses stay in history.
 */
export function calculateMonthlyBudget(
  monthlyBudgetTry: number,
  expenses: ExpenseEntry[],
  activeDateKey: string
): MonthlyBudgetSummary {
  const monthKey = toLocalMonthKey(activeDateKey);
  const monthExpenses = expenses.filter((e) => toLocalMonthKey(e.date) === monthKey);
  const spentTry = Math.round(monthExpenses.reduce((acc, item) => acc + item.amountTry, 0));
  const remainingDays = getRemainingDaysInMonth(activeDateKey);
  const diff = Math.round(monthlyBudgetTry - spentTry);
  const isOverBudget = diff < 0;
  const overBudgetTry = isOverBudget ? Math.abs(diff) : 0;
  const remainingTry = isOverBudget ? 0 : diff;
  const dailySpendableTry = isOverBudget ? 0 : Math.floor(remainingTry / remainingDays);
  const spentPercent =
    monthlyBudgetTry > 0 ? Math.min(100, Math.round((spentTry / monthlyBudgetTry) * 100)) : 0;

  return {
    monthKey,
    monthlyBudgetTry,
    spentTry,
    remainingTry,
    isOverBudget,
    overBudgetTry,
    overBudgetLabel: isOverBudget ? `${formatTry(overBudgetTry)} aştın` : null,
    remainingDays,
    dailySpendableTry,
    spentPercent,
    monthExpenses,
  };
}

export interface ScalableNutrition {
  baseAmount: number;
  baseCalories: number;
  baseProtein: number;
  baseCarbs: number;
  baseFat: number;
  baseFiber?: number;
  baseSugar?: number;
  baseSalt?: number;
  baseCostTry: number;
}

export interface ScaledNutritionResult {
  amount: number;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  sugar: number;
  salt: number;
  costTry: number;
}

/**
 * Recalculates calories, macros, micronutrients, and cost proportionally when portion amount changes,
 * without requiring an AI call.
 */
export function scaleNutritionByPortion(
  base: ScalableNutrition,
  newAmount: number
): ScaledNutritionResult {
  const safeBase = base.baseAmount > 0 ? base.baseAmount : 1;
  const safeNew = Math.max(0, newAmount);
  const ratio = safeNew / safeBase;

  return {
    amount: Math.round(safeNew * 100) / 100,
    calories: Math.round(base.baseCalories * ratio),
    protein: Math.round(base.baseProtein * ratio),
    carbs: Math.round(base.baseCarbs * ratio),
    fat: Math.round(base.baseFat * ratio),
    fiber: Math.round((base.baseFiber ?? 0) * ratio * 10) / 10,
    sugar: Math.round((base.baseSugar ?? 0) * ratio * 10) / 10,
    salt: Math.round((base.baseSalt ?? 0) * ratio * 10) / 10,
    costTry: Math.round(base.baseCostTry * ratio),
  };
}

/**
 * Builds a deterministic signature of today's nutrition, budget, and water state.
 * The coach sentence only regenerates when this signature changes.
 */
export function buildCoachSignature(
  dateKey: string,
  daily: DailyNutritionTotals,
  targets: MacroTargets | null,
  budget: MonthlyBudgetSummary,
  waterGlasses: number
): string {
  return [
    dateKey,
    daily.calories,
    daily.protein,
    daily.carbs,
    daily.fat,
    targets?.calories ?? 'none',
    targets?.protein ?? 'none',
    budget.spentTry,
    budget.monthlyBudgetTry,
    waterGlasses,
  ].join('|');
}

export function generateCoachSentence(
  daily: DailyNutritionTotals,
  targets: MacroTargets | null,
  budget: MonthlyBudgetSummary,
  waterGlasses: number,
  waterTarget: number
): string {
  if (!targets) {
    return 'Otomatik hedef kapalı; uzmanının önerdiği değerleri profilinden girerek günlük takibini netleştirebilirsin.';
  }

  const remainingCal = targets.calories - daily.calories;
  const remainingProtein = targets.protein - daily.protein;

  if (daily.calories === 0) {
    return `Bugün için henüz öğün eklemedin. İlk öğününü kaydedip günlük ${formatTry(budget.dailySpendableTry)} bütçeni dengede tutabilirsin.`;
  }

  if (budget.isOverBudget && budget.overBudgetLabel) {
    return `Bu ay bütçeyi ${budget.overBudgetLabel}. Bugünkü kalan ${remainingCal > 0 ? `${formatInt(remainingCal)} kcal` : 'öğünlerini'} kilerdeki malzemelerle evde pişirerek masrafı sıfırda tutabilirsin.`;
  }

  if (remainingCal < -150) {
    return `Bugün kalori hedefini ${formatInt(Math.abs(remainingCal))} kcal geçtin; akşamı hafif bir sebze veya yoğurtla kapatıp yarın dengeli devam edebilirsin.`;
  }

  if (remainingProtein >= 30 && remainingCal >= 250) {
    return `Kalorin dengeli gidiyor, protein hedefine ${formatInt(remainingProtein)} g kaldı. Akşam ev yapımı yumurta, mercimek veya ızgara tavuk ekleyebilirsin.`;
  }

  if (waterGlasses < Math.ceil(waterTarget / 2)) {
    return `Beslenme ve bütçe dengen iyi; su hedefine ulaşmak için birkaç bardak daha su içmeyi unutma.`;
  }

  return `Bugün hem kalori (${formatInt(daily.calories)} / ${formatInt(targets.calories)} kcal) hem mutfak bütçen gayet dengeli gidiyor; bu ritmi koru.`;
}
