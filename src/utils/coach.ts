import type {
  CoachMode,
  ExpenseEntry,
  MacroTargets,
  MealEntry,
  PantryItem,
  UserProfile,
  WeightEntry,
} from '../types/app.ts';
import type {
  DailyNutritionTotals,
  MonthlyBudgetSummary,
} from './calculations.ts';
import type { StreakAndBadgesSummary } from './progress.ts';
import { addDaysLocal } from './date.ts';
import { formatDecimal, formatInt, formatTry } from './format.ts';

export type CoachAlertType =
  | 'safety'
  | 'deficit'
  | 'excess'
  | 'timing'
  | 'habit'
  | 'positive';

export type CoachTargetPage =
  | 'macros'
  | 'water'
  | 'meals'
  | 'progress'
  | 'budget'
  | 'calories';

export type CoachActionKind =
  | 'add_water'
  | 'open_macros'
  | 'open_chef_dinner'
  | 'open_composer'
  | 'open_budget'
  | 'open_streak'
  | 'open_profile'
  | 'open_meals'
  | 'open_water';

export interface CoachInsight {
  id: string;
  type: CoachAlertType;
  priority: number;
  screen: CoachTargetPage;
  /** Compact 1–2 line summary for Overview Coach Strip */
  shortSummary: string;
  /** 1) Ne oldu (rakamla) */
  whatHappened: string;
  /** 2) Neden önemli (tek cümle) */
  whyItMatters: string;
  /** 3) Şimdi ne yapabilirsin (tek eylem) */
  nextStep: string;
  /** Data source proof shown on "Neden?" tap */
  dataProof: string;
  actionLabel: string;
  actionKind: CoachActionKind;
}

export interface CoachInput {
  profile: UserProfile;
  bmr: number;
  targets: MacroTargets | null;
  dailyTotals: DailyNutritionTotals;
  dayMeals: MealEntry[];
  allMeals: MealEntry[];
  expenses: ExpenseEntry[];
  budget: MonthlyBudgetSummary;
  waterGlasses: number;
  waterTarget: number;
  waterByDate: Record<string, number>;
  weights: WeightEntry[];
  streakSummary: StreakAndBadgesSummary;
  selectedDate: string;
  todayKey: string;
  dismissedIds?: string[];
  coachMode?: CoachMode;
  coachTopicCooldownUntil?: Record<string, number>;
  coachDailyShownIds?: string[];
  currentHour?: number;
  nowMs?: number;
}

export interface MacroMealSuggestion {
  id: string;
  name: string;
  portionLabel: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  sugar: number;
  salt: number;
  estimatedCostTry: number;
  highlightMacroLabel: string;
  inPantryMatch: boolean;
  allergens: string[];
  extraCostTry?: number;
  matchedPantryNames?: string[];
  reasonLabel?: string;
}

export interface EveningGapCloserInput {
  remainingCalories: number;
  remainingProtein: number;
  dailySpendableTry: number;
  pantryItems: PantryItem[];
  allergies?: string[];
  currentHour: number;
  consumedCalories: number;
  targetCalories: number;
}

export interface WeeklyCoachBreakdownItem {
  id: 'calories' | 'protein' | 'water' | 'consistency' | 'budget';
  label: string;
  score: number; // 0–100
  detail: string;
}

export interface WeeklyCoachItem {
  title: string;
  nextWeekGoal: string;
}

export interface WeeklyWeightTrend {
  currentKg: number | null;
  movingAvgKg: number | null;
  weeklyDeltaKg: number | null;
  isTooFast: boolean;
  estimatedWeeksToGoal: number | null;
}

export interface WeeklyCoachReport {
  overallScore: number;
  breakdown: WeeklyCoachBreakdownItem[];
  topWins: WeeklyCoachItem[];
  topImprovements: WeeklyCoachItem[];
  weightTrend: WeeklyWeightTrend;
  loggedDays: number;
  avgCalories: number;
  weeklySpendTry: number;
}

export const HEALTHY_BMI_MIN = 18.5;
export const HEALTHY_BMI_MAX = 24.9;
export const MAX_DAILY_COACH_ALERTS = 2;
export const COACH_TOPIC_COOLDOWN_MS = 24 * 60 * 60 * 1000;

export function calculateHealthyWeightFloorKg(heightCm: number): number {
  const m = Math.max(1.2, heightCm / 100);
  return Math.round(HEALTHY_BMI_MIN * m * m * 10) / 10;
}

export function calculateWeeklyWeightTrend(
  weights: WeightEntry[],
  goalWeightKg?: number
): WeeklyWeightTrend {
  if (weights.length === 0) {
    return {
      currentKg: null,
      movingAvgKg: null,
      weeklyDeltaKg: null,
      isTooFast: false,
      estimatedWeeksToGoal: null,
    };
  }

  const sorted = [...weights].sort((a, b) => a.date.localeCompare(b.date));
  const latest = sorted[sorted.length - 1];
  const recentWindow = sorted.slice(-4);
  const movingAvg =
    Math.round(
      (recentWindow.reduce((s, w) => s + w.weightKg, 0) / recentWindow.length) * 10
    ) / 10;

  let weeklyDeltaKg: number | null = null;
  if (sorted.length >= 2) {
    const first = sorted[0];
    const msDiff =
      new Date(`${latest.date}T12:00:00`).getTime() -
      new Date(`${first.date}T12:00:00`).getTime();
    const days = Math.max(1, msDiff / 86_400_000);
    if (days >= 3) {
      const weeks = days / 7;
      weeklyDeltaKg = Math.round(((latest.weightKg - first.weightKg) / weeks) * 100) / 100;
    }
  }

  const isTooFast = weeklyDeltaKg !== null && weeklyDeltaKg < -1.0;

  let estimatedWeeksToGoal: number | null = null;
  if (
    goalWeightKg &&
    weeklyDeltaKg !== null &&
    Math.abs(weeklyDeltaKg) >= 0.1
  ) {
    const remaining = goalWeightKg - latest.weightKg;
    // Only estimate if moving in the same direction as the goal
    if ((remaining < 0 && weeklyDeltaKg < 0) || (remaining > 0 && weeklyDeltaKg > 0)) {
      const weeks = Math.ceil(Math.abs(remaining / weeklyDeltaKg));
      if (weeks >= 1 && weeks <= 120) {
        estimatedWeeksToGoal = weeks;
      }
    }
  }

  return {
    currentKg: latest.weightKg,
    movingAvgKg: movingAvg,
    weeklyDeltaKg,
    isTooFast,
    estimatedWeeksToGoal,
  };
}

/**
 * Generates up to 2 prioritized, quiet Turkish daily coach insights.
 * Enforces:
 * - coachMode ('all' | 'important' | 'off')
 * - Time gates on today: water only >= 12:00, protein/calorie only >= 18:00
 * - 24h cooldown per topic ID
 * - Max 2 distinct messages per day
 * - Every shortSummary strictly <= 50 chars (fits 1 line with zero ellipsis)
 */
export function generateDailyCoachInsights(input: CoachInput): CoachInsight[] {
  const {
    profile,
    bmr,
    targets,
    dailyTotals,
    dayMeals,
    allMeals,
    expenses,
    budget,
    waterGlasses,
    waterTarget,
    weights,
    streakSummary,
    selectedDate,
    todayKey,
    dismissedIds = [],
    coachMode = 'all',
    coachTopicCooldownUntil = {},
    coachDailyShownIds = [],
    nowMs = Date.now(),
  } = input;

  if (coachMode === 'off') {
    return [];
  }

  const hour = input.currentHour ?? new Date(nowMs).getHours();
  const isToday = selectedDate === todayKey;
  const dismissed = new Set(dismissedIds);
  const insights: CoachInsight[] = [];

  const allowWaterNow = !isToday || hour >= 12;
  const allowNutritionNow = !isToday || hour >= 18;

  const isImportantAlert = (insight: CoachInsight) =>
    insight.type === 'safety' || insight.type === 'excess' || insight.priority >= 80;

  const pushIfActive = (insight: CoachInsight) => {
    if (dismissed.has(insight.id)) return;
    const cooldownUntil = coachTopicCooldownUntil[insight.id] ?? 0;
    if (cooldownUntil > nowMs) return;
    if (coachMode === 'important' && !isImportantAlert(insight)) return;
    insights.push(insight);
  };

  // ── 1. SAFETY & HEALTH GUARDRAILS (Highest priority: 92–100) ──

  // 1a. Healthy BMI >= 18.5 floor check
  if (profile.goalWeightKg && profile.heightCm > 0) {
    const floorKg = calculateHealthyWeightFloorKg(profile.heightCm);
    if (profile.goalWeightKg < floorKg) {
      pushIfActive({
        id: 'safety-bmi-floor',
        type: 'safety',
        priority: 100,
        screen: 'calories',
        shortSummary: `Hedef kilo alt sınırda (en az ${formatDecimal(floorKg)} kg)`,
        whatHappened: `Hedef kilon ${formatDecimal(profile.goalWeightKg)} kg olarak ayarlı.`,
        whyItMatters: `Boyuna göre BMI 18,5 sağlıklı alt sınırı ${formatDecimal(floorKg)} kg'dır; daha altı yorgunluk ve kas kaybı riski taşır.`,
        nextStep: `Profilinden hedef kilonu en az ${formatDecimal(floorKg)} kg olarak güncelleyebilirsin.`,
        dataProof: `Boy ${profile.heightCm} cm · BMI 18,5 alt sınırı ${formatDecimal(floorKg)} kg`,
        actionLabel: 'Profili aç',
        actionKind: 'open_profile',
      });
    }
  }

  // 1b. Rapid weight loss check (> 1 kg/week)
  const weightTrend = calculateWeeklyWeightTrend(weights, profile.goalWeightKg);
  if (weightTrend.isTooFast && weightTrend.weeklyDeltaKg !== null) {
    const rateAbs = Math.abs(weightTrend.weeklyDeltaKg);
    pushIfActive({
      id: 'safety-rapid-loss',
      type: 'safety',
      priority: 98,
      screen: 'progress',
      shortSummary: `Haftalık kayıp hızlı (~${formatDecimal(rateAbs)} kg/hf)`,
      whatHappened: `Son tartımlarına göre haftalık ~${formatDecimal(rateAbs)} kg hızla veriyorsun.`,
      whyItMatters: 'Haftada 1 kg üstü kayıp kas kütleni ve enerjini zorlayabilir; sürdürülebilir hız 0,25–1 kg aralığıdır.',
      nextStep: 'Günlük kalorini temel metabolizmanın üstünde tutup öğünlerini dengeli artırabilirsin.',
      dataProof: `Haftalık hız ${formatDecimal(weightTrend.weeklyDeltaKg)} kg/hf · Sağlıklı aralık 0,25–1,0 kg`,
      actionLabel: 'Öğün ekle',
      actionKind: 'open_composer',
    });
  }

  // 1c. Sustained ultra-low calorie intake pattern (restrictive eating safety check)
  const recent3Days = [0, -1, -2].map((d) => addDaysLocal(selectedDate, d));
  const recentLoggedTotals = recent3Days
    .map((d) =>
      allMeals.filter((m) => m.date === d).reduce((sum, m) => sum + m.calories, 0)
    )
    .filter((kcal) => kcal > 0);
  const safeFloor = Math.max(1000, Math.round(bmr * 0.72));
  if (recentLoggedTotals.length >= 2) {
    const avgRecent = Math.round(
      recentLoggedTotals.reduce((a, b) => a + b, 0) / recentLoggedTotals.length
    );
    if (avgRecent < safeFloor) {
      pushIfActive({
        id: 'safety-low-intake',
        type: 'safety',
        priority: 96,
        screen: 'calories',
        shortSummary: `Son günlerde kalori düşük (${formatInt(avgRecent)} kcal)`,
        whatHappened: `Son ${recentLoggedTotals.length} kayıtlı günde ortalama ${formatInt(avgRecent)} kcal almışsın.`,
        whyItMatters: `Temel metabolizma düzeyin (~${formatInt(bmr)} kcal) altında uzun süre kalmak sağlığını zorlar; istersen bir beslenme uzmanına danışabilirsin.`,
        nextStep: 'Kendine baskı yapmadan besleyici, doyurucu bir öğünle enerjini destekleyebilirsin.',
        dataProof: `Son ortalama ${formatInt(avgRecent)} kcal · BMR ${formatInt(bmr)} kcal`,
        actionLabel: 'Tarif öner',
        actionKind: 'open_chef_dinner',
      });
    }
  }

  // ── 2. TARGET-BREAKING ALERTS (Priority 70–88) ──

  // 2a. Calorie excess (gated >= 18:00 on today)
  if (allowNutritionNow && targets && dailyTotals.calories > Math.round(targets.calories * 1.08)) {
    const over = dailyTotals.calories - targets.calories;
    pushIfActive({
      id: 'excess-calories',
      type: 'excess',
      priority: 86,
      screen: 'calories',
      shortSummary: `Kalori hedefin ${formatInt(over)} kcal üstünde`,
      whatHappened: `Bugün ${formatInt(dailyTotals.calories)} kcal aldın, hedefin ${formatInt(targets.calories)} kcal.`,
      whyItMatters: 'Tek günlük küçük aşımlar sorun değil ama dengelemek haftalık gidişatı korur.',
      nextStep: 'Günün kalanında bol su içip hafif ve protein ağırlıklı seçimler yapabilirsin.',
      dataProof: `Alınan ${formatInt(dailyTotals.calories)} kcal / Hedef ${formatInt(targets.calories)} kcal (+${formatInt(over)})`,
      actionLabel: 'Tarif öner',
      actionKind: 'open_chef_dinner',
    });
  }

  // 2b. Low protein (gated >= 18:00 on today)
  if (allowNutritionNow && targets && targets.protein > 0) {
    const proteinPct = Math.round((dailyTotals.protein / targets.protein) * 100);
    const remainingProtein = Math.max(0, targets.protein - dailyTotals.protein);
    if (remainingProtein >= 25 && proteinPct < 65) {
      pushIfActive({
        id: 'deficit-protein',
        type: 'deficit',
        priority: 82,
        screen: 'macros',
        shortSummary: `Protein geride, ${formatInt(remainingProtein)} g kaldı`,
        whatHappened: `Şu ana kadar ${formatInt(dailyTotals.protein)} g protein aldın (%${proteinPct}).`,
        whyItMatters: 'Yeterli protein uzun süre tok kalmana ve kilo verirken kas kütleni korumana yardım eder.',
        nextStep: 'Protein için akşam tavuk ya da yumurta ekleyebilirsin.',
        dataProof: `Protein ${formatInt(dailyTotals.protein)} g / hedef ${formatInt(targets.protein)} g`,
        actionLabel: 'Öğün öner',
        actionKind: 'open_chef_dinner',
      });
    }
  }

  // 2c. Low water (gated >= 12:00 on today)
  const waterDeficit = Math.max(0, waterTarget - waterGlasses);
  const waterExpectedNow = isToday
    ? Math.min(waterTarget, Math.max(2, Math.floor((hour - 7) * 0.6)))
    : waterTarget;
  if (allowWaterNow && waterDeficit >= 2 && waterGlasses < waterExpectedNow) {
    pushIfActive({
      id: 'deficit-water',
      type: 'deficit',
      priority: 80,
      screen: 'water',
      shortSummary: `Su geride, ${waterGlasses}/${waterTarget} bardak`,
      whatHappened: `Bugün ${waterGlasses}/${waterTarget} bardak (${formatInt(waterGlasses * 250)} ml) su içtin.`,
      whyItMatters: 'Az su içmek susuzluğu açlıkla karıştırmana ve enerjinin düşmesine yol açabilir.',
      nextStep: `Akşama kadar ${waterDeficit} bardak daha su ekleyebilirsin.`,
      dataProof: `Su ${formatInt(waterGlasses * 250)} ml / hedef ${formatInt(waterTarget * 250)} ml`,
      actionLabel: '+1 bardak su',
      actionKind: 'add_water',
    });
  }

  // 2d. High dining-out budget share or over budget
  if (budget.isOverBudget) {
    pushIfActive({
      id: 'excess-budget',
      type: 'excess',
      priority: 78,
      screen: 'budget',
      shortSummary: 'Aylık bütçe aşıldı, evde yemek seçebilirsin',
      whatHappened: `Bu ay ${formatTry(budget.spentTry)} harcadın, bütçen ${formatTry(budget.monthlyBudgetTry)}.`,
      whyItMatters: 'Evde hazırlanan öğünler hem bütçeni rahatlatır hem porsiyon kontrolünü kolaylaştırır.',
      nextStep: 'Kilerindeki malzemelerle 100 ₺ altı pratik bir tarif seçebilirsin.',
      dataProof: `Harcanan ${formatTry(budget.spentTry)} / Bütçe ${formatTry(budget.monthlyBudgetTry)}`,
      actionLabel: 'Tarif öner',
      actionKind: 'open_chef_dinner',
    });
  } else {
    const weekStart = addDaysLocal(selectedDate, -6);
    const weekExpenses = expenses.filter((e) => e.date >= weekStart && e.date <= selectedDate);
    const weekTotal = weekExpenses.reduce((s, e) => s + e.amountTry, 0);
    const weekOut = weekExpenses
      .filter((e) => e.category === 'disarida' || e.category === 'kahve')
      .reduce((s, e) => s + e.amountTry, 0);
    if (weekTotal >= 250 && weekOut / weekTotal >= 0.5) {
      const pct = Math.round((weekOut / weekTotal) * 100);
      const saveEst = Math.round((weekOut * 0.45) / 10) * 10;
      pushIfActive({
        id: 'excess-dining-out',
        type: 'excess',
        priority: 72,
        screen: 'budget',
        shortSummary: `Dışarı harcaması yüksek (%${pct})`,
        whatHappened: `Son 7 günde dışarıda yemek ve kahveye ${formatTry(weekOut)} (%${pct}) gitti.`,
        whyItMatters: 'Dışarı öğünleri gizli yağ ve kalori içerirken aylık bütçeyi de hızla eritir.',
        nextStep: `Bu hafta 2 öğünü evde hazırlayarak yaklaşık ${formatTry(saveEst)} tasarruf edebilirsin.`,
        dataProof: `Dışarıda ${formatTry(weekOut)} / Haftalık toplam ${formatTry(weekTotal)}`,
        actionLabel: 'Tarif öner',
        actionKind: 'open_chef_dinner',
      });
    }
  }

  // 2e. Sugar / salt / fiber alerts (gated >= 18:00 on today)
  if (allowNutritionNow && dailyTotals.sugar > 38) {
    pushIfActive({
      id: 'excess-sugar',
      type: 'excess',
      priority: 74,
      screen: 'macros',
      shortSummary: `Bugünkü şeker yüksek (${formatDecimal(dailyTotals.sugar)} g)`,
      whatHappened: `Bugün ${formatDecimal(dailyTotals.sugar)} g şeker tükettin (önerilen üst sınır ~36 g).`,
      whyItMatters: 'Fazla şeker kan şekerini hızla dalgalandırıp kısa sürede tekrar acıkmaya neden olur.',
      nextStep: 'Günün kalanında sade kahve, maden suyu veya taze meyve tercih edebilirsin.',
      dataProof: `Şeker ${formatDecimal(dailyTotals.sugar)} g / sınır 36 g`,
      actionLabel: 'Öğün öner',
      actionKind: 'open_chef_dinner',
    });
  } else if (allowNutritionNow && dailyTotals.salt > 5.5) {
    pushIfActive({
      id: 'excess-salt',
      type: 'excess',
      priority: 73,
      screen: 'macros',
      shortSummary: `Tuz alımı yüksek (${formatDecimal(dailyTotals.salt)} g)`,
      whatHappened: `Bugün ${formatDecimal(dailyTotals.salt)} g tuz aldın (önerilen sınır 5 g).`,
      whyItMatters: 'Yüksek tuz vücutta su tutulumuna ve tartıda geçici artışa yol açabilir.',
      nextStep: 'Ekstra bir bardak su içip akşam yemeğinde baharatları öne çıkarabilirsin.',
      dataProof: `Tuz ${formatDecimal(dailyTotals.salt)} g / sınır 5 g`,
      actionLabel: '+1 bardak su',
      actionKind: 'add_water',
    });
  } else if (allowNutritionNow && dailyTotals.calories >= 500 && dailyTotals.fiber < 6) {
    pushIfActive({
      id: 'deficit-fiber',
      type: 'deficit',
      priority: 70,
      screen: 'macros',
      shortSummary: `Lif alımı düşük (${formatDecimal(dailyTotals.fiber)} g)`,
      whatHappened: `${formatInt(dailyTotals.calories)} kcal almana rağmen lif henüz ${formatDecimal(dailyTotals.fiber)} g.`,
      whyItMatters: 'Lif sindirimi destekler ve daha az kaloriyle uzun süre tok kalmanı sağlar.',
      nextStep: 'Sonraki öğününe yeşil salata, tam buğday veya mercimek ekleyebilirsin.',
      dataProof: `Lif ${formatDecimal(dailyTotals.fiber)} g / hedef 25 g`,
      actionLabel: 'Öğün öner',
      actionKind: 'open_chef_dinner',
    });
  }

  // ── 3. TIMING & HABIT ALERTS (Priority 45–68) ──

  // 3a. No meals logged yet (only surface after noon so mornings stay calm)
  if (dayMeals.length === 0 && (!isToday || hour >= 12)) {
    pushIfActive({
      id: 'deficit-no-meals',
      type: 'deficit',
      priority: 66,
      screen: 'meals',
      shortSummary: 'Bugün henüz öğün eklemedin',
      whatHappened: 'Seçili gün için kayıtlı öğün görünmüyor.',
      whyItMatters: 'Düzenli kayıt tutmak farkındalığı artırır ve hedefe ulaşmayı kolaylaştırır.',
      nextStep: 'Son yediğin öğünü birkaç kelimeyle yazarak hemen ekleyebilirsin.',
      dataProof: 'Kayıtlı öğün: 0',
      actionLabel: 'Öğün ekle',
      actionKind: 'open_composer',
    });
  } else if (dayMeals.length > 0) {
    // 3b. Skipped breakfast
    const hasBreakfast = dayMeals.some((m) => m.period === 'kahvalti');
    if (!hasBreakfast && (!isToday || hour >= 12)) {
      pushIfActive({
        id: 'timing-skipped-breakfast',
        type: 'timing',
        priority: 60,
        screen: 'meals',
        shortSummary: 'Bugün kahvaltı kaydı yok',
        whatHappened: 'Bugünkü kayıtlarında kahvaltı bulunmuyor.',
        whyItMatters: 'Uzun süre aç kalmak akşam saatlerinde iştah kontrolünü zorlaştırabilir.',
        nextStep: 'Akşam öncesi dengeli ve proteinli bir öğün planlayabilirsin.',
        dataProof: `Kahvaltı: 0 kcal · Toplam ${dayMeals.length} öğün`,
        actionLabel: 'Öğün ekle',
        actionKind: 'open_composer',
      });
    }

    // 3c. Late heavy meal
    const lateHeavy = dayMeals.find((m) => {
      const h = new Date(m.createdAt).getHours();
      return (m.period === 'aksam' || m.period === 'ara_ogun') && h >= 21 && m.calories >= 550;
    });
    if (lateHeavy) {
      pushIfActive({
        id: 'timing-late-meal',
        type: 'timing',
        priority: 58,
        screen: 'meals',
        shortSummary: 'Geç saatte ağır öğün kaydedildi',
        whatHappened: `21:00 sonrası ${lateHeavy.name} (${formatInt(lateHeavy.calories)} kcal) kaydedilmiş.`,
        whyItMatters: 'Geç saatte ağır öğünler uyku kalitesini ve ertesi günün açlık dengesini etkileyebilir.',
        nextStep: 'Yarın akşam yemeğini uykudan en az 2–3 saat önce bitirmeyi deneyebilirsin.',
        dataProof: `${lateHeavy.name} · ${formatInt(lateHeavy.calories)} kcal`,
        actionLabel: 'Öğün öner',
        actionKind: 'open_chef_dinner',
      });
    }
  }

  // 3d. Streak broken or no recent weight log (7+ days)
  if (streakSummary.streakDays === 0 && allMeals.length > 0) {
    pushIfActive({
      id: 'habit-streak-broken',
      type: 'habit',
      priority: 55,
      screen: 'progress',
      shortSummary: 'Seri durdu, bugün 1 öğünle yenile',
      whatHappened: `Aktif serin şu an 0 gün (en uzun serin ${streakSummary.longestStreakDays} gün).`,
      whyItMatters: 'Mükemmel günler değil, küçük adımlarla geri dönmek uzun vadede sonuç verir.',
      nextStep: 'Bugün tek bir öğün kaydederek yeni serini başlatabilirsin.',
      dataProof: `Seri: 0 gün · En uzun: ${streakSummary.longestStreakDays} gün`,
      actionLabel: 'Öğün ekle',
      actionKind: 'open_composer',
    });
  }

  if (weights.length > 0 && profile.goal !== 'maintain') {
    const latestWeight = [...weights].sort((a, b) => b.date.localeCompare(a.date))[0];
    const diffDays = Math.floor(
      (new Date(`${todayKey}T12:00:00`).getTime() -
        new Date(`${latestWeight.date}T12:00:00`).getTime()) /
        86_400_000
    );
    if (diffDays >= 7) {
      pushIfActive({
        id: 'habit-weight-stale',
        type: 'habit',
        priority: 50,
        screen: 'progress',
        shortSummary: `${diffDays} gündür kilo kaydı girilmedi`,
        whatHappened: `Son kilo kaydın ${diffDays} gün önce (${formatDecimal(latestWeight.weightKg)} kg).`,
        whyItMatters: 'Haftalık tartım takibi kalori hedefinin doğru çalışıp çalışmadığını görmeni sağlar.',
        nextStep: 'Sabah aç karnına güncel kilonu ekleyerek trendini yenileyebilirsin.',
        dataProof: `Son kayıt: ${formatDecimal(latestWeight.weightKg)} kg (${diffDays} gün önce)`,
        actionLabel: 'Seriye bak',
        actionKind: 'open_streak',
      });
    }
  }

  // ── 4. POSITIVE REINFORCEMENT (Priority 22–38 — only in 'all' mode) ──

  if (allowWaterNow && waterGlasses >= waterTarget && waterTarget > 0) {
    pushIfActive({
      id: 'positive-water',
      type: 'positive',
      priority: 36,
      screen: 'water',
      shortSummary: `Günlük ${waterTarget} bardak su hedefine ulaştın`,
      whatHappened: `Bugün ${waterGlasses}/${waterTarget} bardak (${formatInt(waterGlasses * 250)} ml) su içtin.`,
      whyItMatters: 'Düzenli su alımı metabolizmanı ve gün boyu enerjini canlı tutar.',
      nextStep: 'Bu ritmi yarın da koruyarak haftalık su serini güçlendirebilirsin.',
      dataProof: `Su ${formatInt(waterGlasses * 250)} ml / hedef ${formatInt(waterTarget * 250)} ml`,
      actionLabel: 'Su detayı',
      actionKind: 'open_water',
    });
  }

  if (allowNutritionNow && targets && dailyTotals.calories > 0) {
    const calPct = Math.round((dailyTotals.calories / targets.calories) * 100);
    if (calPct >= 88 && calPct <= 108) {
      pushIfActive({
        id: 'positive-calories',
        type: 'positive',
        priority: 38,
        screen: 'calories',
        shortSummary: `Kalori hedefin %${calPct} ile dengede`,
        whatHappened: `Bugün ${formatInt(dailyTotals.calories)} / ${formatInt(targets.calories)} kcal (%${calPct}).`,
        whyItMatters: 'Hedef bandında kalmak açlık hissetmeden sürdürülebilir ilerleme sağlar.',
        nextStep: 'Aynı dengeyi yarına taşıyıp serini bir gün daha uzatabilirsin.',
        dataProof: `Alınan ${formatInt(dailyTotals.calories)} kcal / Hedef ${formatInt(targets.calories)} kcal`,
        actionLabel: 'Kalori detayı',
        actionKind: 'open_meals',
      });
    }
  }

  if (streakSummary.streakDays >= 3) {
    pushIfActive({
      id: 'positive-streak',
      type: 'positive',
      priority: 30,
      screen: 'progress',
      shortSummary: `${streakSummary.streakDays} gündür düzenli kayıt tutuyorsun`,
      whatHappened: `Üst üste ${streakSummary.streakDays} gündür öğün kaydı tutuyorsun.`,
      whyItMatters: 'İstikrarlı takip kilo kontrolünde en güçlü alışkanlıktır.',
      nextStep: 'Aynı düzenle devam ederek serini güçlendirebilirsin.',
      dataProof: `Aktif seri: ${streakSummary.streakDays} gün`,
      actionLabel: 'Seriye bak',
      actionKind: 'open_streak',
    });
  }

  if (allowNutritionNow && targets && targets.protein > 0) {
    const proteinPct = Math.round((dailyTotals.protein / targets.protein) * 100);
    if (proteinPct >= 85) {
      pushIfActive({
        id: 'positive-protein',
        type: 'positive',
        priority: 34,
        screen: 'macros',
        shortSummary: `Protein hedefin %${proteinPct} ile çok iyi`,
        whatHappened: `Bugün ${formatInt(dailyTotals.protein)} / ${formatInt(targets.protein)} g protein aldın.`,
        whyItMatters: 'Yüksek protein tokluk süreni uzatır ve kas kütleni korur.',
        nextStep: 'Su ve lif dengenle günü kusursuz tamamlayabilirsin.',
        dataProof: `Protein ${formatInt(dailyTotals.protein)} g / hedef ${formatInt(targets.protein)} g`,
        actionLabel: 'Makrolara bak',
        actionKind: 'open_macros',
      });
    }
  }

  const sorted = insights.sort((a, b) => b.priority - a.priority);
  const shownSet = new Set(coachDailyShownIds);

  // Respect max 2 distinct messages per day
  const withinDailyLimit =
    shownSet.size >= MAX_DAILY_COACH_ALERTS
      ? sorted.filter((item) => shownSet.has(item.id))
      : sorted;

  return withinDailyLimit.slice(0, MAX_DAILY_COACH_ALERTS);
}

/**
 * Returns a single quiet bottom Coach note for a detail page ONLY when there is an
 * actionable issue on that screen and coachMode is not 'off'. Returns null when all is well.
 */
export function getScreenCoachInsight(
  screen: CoachTargetPage,
  input: CoachInput
): CoachInsight | null {
  const mode = input.coachMode ?? 'all';
  if (mode === 'off') return null;

  // Evaluate direct issues for this screen (respecting coachMode & time gates, bypassing overview daily cap)
  const directList = generateDailyCoachInsights({
    ...input,
    dismissedIds: [],
    coachTopicCooldownUntil: {},
    coachDailyShownIds: [],
  });

  const directIssue = directList.find(
    (i) => i.screen === screen && i.type !== 'positive'
  );
  if (directIssue) return directIssue;

  const { targets, dailyTotals, waterGlasses, waterTarget, streakSummary, budget, dayMeals } =
    input;

  const isImportantOnly = mode === 'important';
  const hour = input.currentHour ?? new Date(input.nowMs ?? Date.now()).getHours();
  const isToday = input.selectedDate === input.todayKey;

  switch (screen) {
    case 'macros': {
      if (isToday && hour < 18) return null;
      if (!targets || targets.protein <= 0) return null;
      const remP = Math.max(0, targets.protein - dailyTotals.protein);
      const pctP = Math.round((dailyTotals.protein / targets.protein) * 100);
      if (remP < 20 || pctP >= 75) return null;
      return {
        id: 'screen-macros-protein',
        type: 'deficit',
        priority: 82,
        screen: 'macros',
        shortSummary: `Protein geride, ${formatInt(remP)} g kaldı`,
        whatHappened: `Şu ana kadar ${formatInt(dailyTotals.protein)} g protein aldın (%${pctP}).`,
        whyItMatters: 'Yeterli protein uzun süre tok kalmana ve kas kütleni korumana yardım eder.',
        nextStep: 'Protein için akşam tavuk ya da yumurta ekleyebilirsin.',
        dataProof: `Protein ${formatInt(dailyTotals.protein)}/${formatInt(targets.protein)} g`,
        actionLabel: 'Öğün öner',
        actionKind: 'open_chef_dinner',
      };
    }
    case 'water': {
      if (isToday && hour < 12) return null;
      const rem = Math.max(0, waterTarget - waterGlasses);
      if (rem < 2) return null;
      return {
        id: 'screen-water-deficit',
        type: 'deficit',
        priority: 80,
        screen: 'water',
        shortSummary: `Su geride, ${waterGlasses}/${waterTarget} bardak`,
        whatHappened: `Bugün ${waterGlasses}/${waterTarget} bardak (${formatInt(waterGlasses * 250)} ml) su içtin.`,
        whyItMatters: 'Gün içine yayılan düzenli su tüketimi yorgunluğu ve yalancı açlığı önler.',
        nextStep: `Akşama kadar ${rem} bardak daha su ekleyebilirsin.`,
        dataProof: `Su ${formatInt(waterGlasses * 250)} ml / hedef ${formatInt(waterTarget * 250)} ml`,
        actionLabel: '+1 bardak su',
        actionKind: 'add_water',
      };
    }
    case 'meals': {
      if (isImportantOnly) return null;
      if (dayMeals.length === 0 && (!isToday || hour >= 12)) {
        return {
          id: 'screen-meals-empty',
          type: 'deficit',
          priority: 66,
          screen: 'meals',
          shortSummary: 'Bugün henüz öğün eklemedin',
          whatHappened: 'Bugün kayıtlı öğün görünmüyor.',
          whyItMatters: 'Düzenli kayıt tutmak farkındalığı artırır.',
          nextStep: 'Son yediğin öğünü birkaç kelimeyle yazarak ekleyebilirsin.',
          dataProof: 'Öğün sayısı: 0',
          actionLabel: 'Öğün ekle',
          actionKind: 'open_composer',
        };
      }
      return null;
    }
    case 'progress': {
      if (isImportantOnly) return null;
      if (streakSummary.streakDays > 0) return null;
      return {
        id: 'screen-progress-streak',
        type: 'habit',
        priority: 55,
        screen: 'progress',
        shortSummary: 'Seri durdu, bugün 1 öğünle yenile',
        whatHappened: `Aktif seri 0 gün, en uzun seri ${streakSummary.longestStreakDays} gün.`,
        whyItMatters: 'Küçük adımlarla geri dönmek uzun vadede sonuç verir.',
        nextStep: 'Bugün tek bir öğün ekleyerek yeni serini başlatabilirsin.',
        dataProof: `Aktif seri: 0 gün`,
        actionLabel: 'Öğün ekle',
        actionKind: 'open_composer',
      };
    }
    case 'budget': {
      if (!budget.isOverBudget) return null;
      return {
        id: 'screen-budget-over',
        type: 'excess',
        priority: 78,
        screen: 'budget',
        shortSummary: 'Aylık bütçe aşıldı, evde yemek seçebilirsin',
        whatHappened: `Bu ay ${formatTry(budget.spentTry)} harcadın, bütçen ${formatTry(budget.monthlyBudgetTry)}.`,
        whyItMatters: 'Evde hazırlanan öğünler bütçeni rahatlatır.',
        nextStep: 'Kilerindeki malzemelerle 100 ₺ altı pratik bir tarif seçebilirsin.',
        dataProof: `Harcanan ${formatTry(budget.spentTry)} / ${formatTry(budget.monthlyBudgetTry)}`,
        actionLabel: 'Tarif öner',
        actionKind: 'open_chef_dinner',
      };
    }
    case 'calories':
    default: {
      if (isToday && hour < 18) return null;
      if (!targets) return null;
      const over = dailyTotals.calories - targets.calories;
      if (over <= Math.round(targets.calories * 0.08)) return null;
      return {
        id: 'screen-calories-over',
        type: 'excess',
        priority: 86,
        screen: 'calories',
        shortSummary: `Kalori hedefin ${formatInt(over)} kcal üstünde`,
        whatHappened: `Alınan ${formatInt(dailyTotals.calories)} kcal / Hedef ${formatInt(targets.calories)} kcal.`,
        whyItMatters: 'Tek günlük aşımlar sorun değil, hafif bir akşamla dengeleyebilirsin.',
        nextStep: 'Günün kalanında bol su içip hafif ve proteinli seçimler yapabilirsin.',
        dataProof: `${formatInt(dailyTotals.calories)} / ${formatInt(targets.calories)} kcal`,
        actionLabel: 'Tarif öner',
        actionKind: 'open_chef_dinner',
      };
    }
  }
}

const MACRO_FOOD_CATALOG: Array<Omit<MacroMealSuggestion, 'highlightMacroLabel' | 'inPantryMatch'> & {
  keywords: string[];
}> = [
  {
    id: 'sug-tavuk-salata',
    name: 'Izgara tavuk göğsü ve yeşil salata',
    portionLabel: '160 g tavuk + 1 kase salata',
    calories: 320,
    protein: 42,
    carbs: 12,
    fat: 11,
    fiber: 4.5,
    sugar: 3.0,
    salt: 1.1,
    estimatedCostTry: 72,
    allergens: [],
    keywords: ['tavuk', 'biber', 'domates', 'marul'],
  },
  {
    id: 'sug-suzme-yogurt-yulaf',
    name: 'Süzme yoğurt, yulaf ve tarçın',
    portionLabel: '200 g yoğurt + 3 yk yulaf',
    calories: 275,
    protein: 21,
    carbs: 28,
    fat: 8,
    fiber: 4.2,
    sugar: 7.5,
    salt: 0.3,
    estimatedCostTry: 38,
    allergens: ['süt', 'laktoz', 'gluten'],
    keywords: ['yoğurt', 'yulaf'],
  },
  {
    id: 'sug-mercimek-corba-ekmek',
    name: 'Kırmızı mercimek çorbası + 1 dilim tam buğday',
    portionLabel: '1 büyük kase + 1 dilim',
    calories: 290,
    protein: 15,
    carbs: 44,
    fat: 5,
    fiber: 8.6,
    sugar: 3.2,
    salt: 1.2,
    estimatedCostTry: 28,
    allergens: ['gluten'],
    keywords: ['mercimek', 'ekmek'],
  },
  {
    id: 'sug-menemen',
    name: '3 yumurtalı bol biberli menemen',
    portionLabel: '1 porsiyon (az yağlı)',
    calories: 310,
    protein: 22,
    carbs: 11,
    fat: 19,
    fiber: 2.8,
    sugar: 4.5,
    salt: 1.0,
    estimatedCostTry: 44,
    allergens: ['yumurta'],
    keywords: ['yumurta', 'domates', 'biber'],
  },
  {
    id: 'sug-ton-balik-salata',
    name: 'Suda ton balıklı nohutlu salata',
    portionLabel: '120 g ton + 3 yk nohut',
    calories: 305,
    protein: 34,
    carbs: 22,
    fat: 8,
    fiber: 5.5,
    sugar: 2.5,
    salt: 1.3,
    estimatedCostTry: 68,
    allergens: ['balık'],
    keywords: ['ton', 'nohut', 'salata'],
  },
  {
    id: 'sug-lor-peynir-domates',
    name: 'Lor peynirli çörek otlu kahvaltı tabağı',
    portionLabel: '120 g lor + domates + salatalık',
    calories: 215,
    protein: 20,
    carbs: 9,
    fat: 10,
    fiber: 2.4,
    sugar: 3.8,
    salt: 0.7,
    estimatedCostTry: 32,
    allergens: ['süt', 'laktoz'],
    keywords: ['lor', 'peynir', 'domates'],
  },
  {
    id: 'sug-nohut-bulgur',
    name: 'Zeytinyağlı nohut ve bulgur pilavı',
    portionLabel: '1 porsiyon + 4 yk bulgur',
    calories: 390,
    protein: 16,
    carbs: 58,
    fat: 9,
    fiber: 10.4,
    sugar: 3.5,
    salt: 1.1,
    estimatedCostTry: 35,
    allergens: ['gluten'],
    keywords: ['nohut', 'bulgur'],
  },
  {
    id: 'sug-hindi-wrap',
    name: 'Izgara hindi füme ve yeşillikli sandviç',
    portionLabel: '100 g hindi + 2 dilim tam buğday',
    calories: 295,
    protein: 28,
    carbs: 30,
    fat: 6,
    fiber: 5.2,
    sugar: 2.8,
    salt: 1.4,
    estimatedCostTry: 58,
    allergens: ['gluten'],
    keywords: ['hindi', 'ekmek'],
  },
  {
    id: 'sug-kefir-badem',
    name: 'Sade kefir ve çiğ badem',
    portionLabel: '1 su bardağı + 10 adet badem',
    calories: 195,
    protein: 11,
    carbs: 11,
    fat: 12,
    fiber: 2.1,
    sugar: 6.0,
    salt: 0.2,
    estimatedCostTry: 26,
    allergens: ['süt', 'laktoz', 'kuruyemiş', 'badem'],
    keywords: ['kefir', 'badem'],
  },
  {
    id: 'sug-haslanmis-yumurta-avokado',
    name: '2 haşlanmış yumurta ve mevsim yeşillikleri',
    portionLabel: '2 adet yumurta + limonlu roka',
    calories: 175,
    protein: 14,
    carbs: 4,
    fat: 11,
    fiber: 1.8,
    sugar: 1.2,
    salt: 0.5,
    estimatedCostTry: 24,
    allergens: ['yumurta'],
    keywords: ['yumurta', 'roka'],
  },
];

/**
 * Generates 3 concrete Turkish meal suggestions tailored to remaining macros,
 * respecting user allergies and prioritizing items available in pantry.
 */
export function generateMacroMealSuggestions(params: {
  remainingCalories: number;
  remainingProtein: number;
  remainingCarbs: number;
  remainingFat: number;
  allergies?: string[];
  pantryItems?: PantryItem[];
}): MacroMealSuggestion[] {
  const {
    remainingCalories,
    remainingProtein,
    remainingCarbs,
    remainingFat,
    allergies = [],
    pantryItems = [],
  } = params;

  const normalizedAllergies = allergies.map((a) => a.toLocaleLowerCase('tr-TR'));
  const pantryText = pantryItems
    .map((p) => p.name.toLocaleLowerCase('tr-TR'))
    .join(' ');

  const safeFoods = MACRO_FOOD_CATALOG.filter((item) => {
    if (normalizedAllergies.length === 0) return true;
    return !item.allergens.some((al) =>
      normalizedAllergies.some((userAl) => userAl.includes(al) || al.includes(userAl))
    );
  });

  const pool = safeFoods.length >= 3 ? safeFoods : MACRO_FOOD_CATALOG;

  const scored = pool.map((item) => {
    let score = 0;

    // Fit protein gap strongly when protein is remaining
    if (remainingProtein > 10) {
      score += Math.min(item.protein, remainingProtein) * 2.2;
    } else {
      score += item.protein * 0.5;
    }

    // Fit carbs gap gently
    if (remainingCarbs > 15) {
      score += Math.min(item.carbs, remainingCarbs) * 0.8;
    }

    // Avoid blowing past remaining fat if fat is already near/over target
    if (remainingFat <= 5 && item.fat > 12) {
      score -= 22;
    }

    // Respect remaining calories if room is tight
    if (remainingCalories > 0 && item.calories > remainingCalories + 120) {
      score -= 18;
    }

    // Pantry match bonus
    const inPantryMatch = item.keywords.some((kw) => pantryText.includes(kw));
    if (inPantryMatch) {
      score += 14;
    }

    // Pick clearest macro highlight label
    let highlightMacroLabel = `+${item.protein} g protein`;
    if (remainingProtein <= 10 && remainingCarbs > 25 && item.carbs >= 25) {
      highlightMacroLabel = `+${item.carbs} g karb`;
    } else if (item.fiber >= 8 && remainingProtein < 15) {
      highlightMacroLabel = `+${formatDecimal(item.fiber)} g lif`;
    }

    return {
      score,
      suggestion: {
        id: item.id,
        name: item.name,
        portionLabel: item.portionLabel,
        calories: item.calories,
        protein: item.protein,
        carbs: item.carbs,
        fat: item.fat,
        fiber: item.fiber,
        sugar: item.sugar,
        salt: item.salt,
        estimatedCostTry: item.estimatedCostTry,
        highlightMacroLabel,
        inPantryMatch,
        allergens: item.allergens,
      } satisfies MacroMealSuggestion,
    };
  });

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((s) => s.suggestion);
}

interface EveningGapCatalogItem
  extends Omit<
    MacroMealSuggestion,
    'highlightMacroLabel' | 'inPantryMatch' | 'extraCostTry' | 'matchedPantryNames' | 'reasonLabel'
  > {
  keywords: string[];
  primaryKeywords: string[];
}

function normalizeTurkishSearch(text: string): string {
  return text
    .toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .trim();
}

const EVENING_GAP_CATALOG: EveningGapCatalogItem[] = [
  {
    id: 'ev-tavuk-yogurt',
    name: 'Tavada yoğurt soslu tavuk göğsü',
    portionLabel: '150 g tavuk + 3 yk yoğurt',
    calories: 390,
    protein: 41,
    carbs: 11,
    fat: 18,
    fiber: 1.5,
    sugar: 3.5,
    salt: 1.0,
    estimatedCostTry: 76,
    allergens: ['süt', 'laktoz'],
    keywords: ['tavuk', 'yoğurt'],
    primaryKeywords: ['tavuk', 'yoğurt'],
  },
  {
    id: 'ev-izgara-tavuk-salata',
    name: 'Izgara tavuk göğsü ve yeşil salata',
    portionLabel: '160 g tavuk + 1 kase salata',
    calories: 320,
    protein: 42,
    carbs: 12,
    fat: 11,
    fiber: 4.5,
    sugar: 3.0,
    salt: 1.1,
    estimatedCostTry: 72,
    allergens: [],
    keywords: ['tavuk', 'domates', 'biber', 'marul', 'salatalık'],
    primaryKeywords: ['tavuk'],
  },
  {
    id: 'ev-tavuk-sote-biber',
    name: 'Biberli tavada tavuk sote',
    portionLabel: '150 g tavuk + biber + domates',
    calories: 290,
    protein: 38,
    carbs: 9,
    fat: 10,
    fiber: 2.4,
    sugar: 3.6,
    salt: 1.0,
    estimatedCostTry: 64,
    allergens: [],
    keywords: ['tavuk', 'biber', 'domates'],
    primaryKeywords: ['tavuk'],
  },
  {
    id: 'ev-mercimek-tavuk',
    name: 'Mercimek çorbası ve tavuk dilimleri',
    portionLabel: '1 kase çorba + 100 g tavuk',
    calories: 365,
    protein: 36,
    carbs: 31,
    fat: 9,
    fiber: 6.8,
    sugar: 2.8,
    salt: 1.2,
    estimatedCostTry: 56,
    allergens: [],
    keywords: ['mercimek', 'tavuk'],
    primaryKeywords: ['mercimek', 'tavuk'],
  },
  {
    id: 'ev-yumurta-lor-omlet',
    name: 'Lor peynirli 3 yumurtalı omlet',
    portionLabel: '3 yumurta + 80 g lor + yeşillik',
    calories: 345,
    protein: 31,
    carbs: 5,
    fat: 22,
    fiber: 1.4,
    sugar: 2.0,
    salt: 0.9,
    estimatedCostTry: 46,
    allergens: ['yumurta', 'süt', 'laktoz'],
    keywords: ['yumurta', 'lor', 'peynir'],
    primaryKeywords: ['yumurta', 'lor'],
  },
  {
    id: 'ev-menemen',
    name: '3 yumurtalı bol biberli menemen',
    portionLabel: '3 yumurta + domates + biber',
    calories: 310,
    protein: 22,
    carbs: 11,
    fat: 19,
    fiber: 2.8,
    sugar: 4.5,
    salt: 1.0,
    estimatedCostTry: 42,
    allergens: ['yumurta'],
    keywords: ['yumurta', 'domates', 'biber'],
    primaryKeywords: ['yumurta'],
  },
  {
    id: 'ev-ton-nohut-salata',
    name: 'Suda ton balıklı nohutlu salata',
    portionLabel: '120 g ton + 3 yk nohut',
    calories: 305,
    protein: 34,
    carbs: 22,
    fat: 8,
    fiber: 5.5,
    sugar: 2.5,
    salt: 1.3,
    estimatedCostTry: 66,
    allergens: ['balık'],
    keywords: ['ton', 'nohut', 'marul', 'domates'],
    primaryKeywords: ['ton'],
  },
  {
    id: 'ev-suzme-yogurt-yulaf',
    name: 'Süzme yoğurt, yulaf ve tarçın kasesi',
    portionLabel: '220 g süzme yoğurt + 2 yk yulaf',
    calories: 265,
    protein: 22,
    carbs: 24,
    fat: 8,
    fiber: 3.8,
    sugar: 7.2,
    salt: 0.3,
    estimatedCostTry: 36,
    allergens: ['süt', 'laktoz', 'gluten'],
    keywords: ['yoğurt', 'yulaf'],
    primaryKeywords: ['yoğurt'],
  },
  {
    id: 'ev-lor-domates-tabak',
    name: 'Lor peynirli çörek otlu akşam tabağı',
    portionLabel: '130 g lor + domates + salatalık',
    calories: 215,
    protein: 21,
    carbs: 8,
    fat: 10,
    fiber: 2.2,
    sugar: 3.5,
    salt: 0.7,
    estimatedCostTry: 30,
    allergens: ['süt', 'laktoz'],
    keywords: ['lor', 'peynir', 'domates', 'salatalık'],
    primaryKeywords: ['lor', 'peynir'],
  },
  {
    id: 'ev-haslanmis-yumurta-peynir',
    name: '2 haşlanmış yumurta ve beyaz peynir',
    portionLabel: '2 yumurta + 60 g peynir + yeşillik',
    calories: 265,
    protein: 22,
    carbs: 4,
    fat: 18,
    fiber: 1.4,
    sugar: 1.2,
    salt: 1.1,
    estimatedCostTry: 34,
    allergens: ['yumurta', 'süt', 'laktoz'],
    keywords: ['yumurta', 'peynir', 'domates'],
    primaryKeywords: ['yumurta', 'peynir'],
  },
  {
    id: 'ev-nohut-yogurt-kase',
    name: 'Sarımsaklı yoğurtlu baharatlı nohut',
    portionLabel: '150 g yoğurt + 5 yk haşlanmış nohut',
    calories: 285,
    protein: 19,
    carbs: 33,
    fat: 8,
    fiber: 6.4,
    sugar: 5.5,
    salt: 0.7,
    estimatedCostTry: 29,
    allergens: ['süt', 'laktoz'],
    keywords: ['yoğurt', 'nohut'],
    primaryKeywords: ['yoğurt', 'nohut'],
  },
  {
    id: 'ev-hindi-sandvic',
    name: 'Hindi füme ve tam buğday sandviç',
    portionLabel: '100 g hindi + 2 dilim tam buğday',
    calories: 295,
    protein: 28,
    carbs: 30,
    fat: 6,
    fiber: 5.2,
    sugar: 2.8,
    salt: 1.4,
    estimatedCostTry: 58,
    allergens: ['gluten'],
    keywords: ['hindi', 'ekmek'],
    primaryKeywords: ['hindi'],
  },
  {
    id: 'ev-hindi-sebze',
    name: 'Tavada hindi göğsü ve köz biber',
    portionLabel: '140 g hindi + biber + limon',
    calories: 225,
    protein: 35,
    carbs: 6,
    fat: 6,
    fiber: 2.2,
    sugar: 2.4,
    salt: 0.9,
    estimatedCostTry: 62,
    allergens: [],
    keywords: ['hindi', 'biber'],
    primaryKeywords: ['hindi'],
  },
  {
    id: 'ev-mercimek-nohut-piyaz',
    name: 'Zeytinyağlı yeşil mercimek ve nohut piyazı',
    portionLabel: '1 porsiyon bakliyat + yeşillik',
    calories: 330,
    protein: 20,
    carbs: 46,
    fat: 7,
    fiber: 11.2,
    sugar: 3.2,
    salt: 0.9,
    estimatedCostTry: 28,
    allergens: [],
    keywords: ['mercimek', 'nohut', 'soğan', 'maydanoz'],
    primaryKeywords: ['mercimek', 'nohut'],
  },
  {
    id: 'ev-izgara-kofte-salata',
    name: 'Yağsız ızgara köfte ve çoban salata',
    portionLabel: '130 g dana köfte + bol salata',
    calories: 380,
    protein: 32,
    carbs: 10,
    fat: 23,
    fiber: 3.2,
    sugar: 3.0,
    salt: 1.3,
    estimatedCostTry: 88,
    allergens: [],
    keywords: ['kıyma', 'köfte', 'dana', 'domates', 'biber'],
    primaryKeywords: ['kıyma', 'köfte', 'dana'],
  },
  {
    id: 'ev-mercimek-corba-sade',
    name: 'Bol proteinli kırmızı mercimek çorbası',
    portionLabel: '1,5 kase kırmızı mercimek çorbası',
    calories: 240,
    protein: 16,
    carbs: 38,
    fat: 3,
    fiber: 9.2,
    sugar: 2.5,
    salt: 0.9,
    estimatedCostTry: 22,
    allergens: [],
    keywords: ['mercimek'],
    primaryKeywords: ['mercimek'],
  },
];

/**
 * 0 ms local "Günü Kapat" evening macro & budget closer engine.
 * Triggers when (currentHour >= 17 OR consumed/target >= 65%) AND
 * remainingCalories >= 150 AND remainingProtein >= 18.
 * Strictly excludes user allergens, prioritizes pantry items (0 ₺ extra cost),
 * respects remaining calories (+60 kcal tolerance) and dailySpendableTry.
 */
export function buildEveningGapClosers(
  input: EveningGapCloserInput
): MacroMealSuggestion[] {
  const {
    remainingCalories,
    remainingProtein,
    dailySpendableTry,
    pantryItems,
    allergies = [],
    currentHour,
    consumedCalories,
    targetCalories,
  } = input;

  const isEveningOrHighProgress =
    currentHour >= 17 ||
    (targetCalories > 0 && consumedCalories / targetCalories >= 0.65);

  if (!isEveningOrHighProgress || remainingCalories < 150 || remainingProtein < 18) {
    return [];
  }

  const normalizedAllergies = allergies
    .map((a) => normalizeTurkishSearch(a))
    .filter(Boolean);

  const normalizedPantry = pantryItems
    .map((p) => normalizeTurkishSearch(p.name))
    .filter(Boolean);

  const maxAllowedCalories = remainingCalories + 60;
  const maxExtraSpend = Math.max(0, dailySpendableTry);

  const scored: Array<{ score: number; suggestion: MacroMealSuggestion }> = [];

  for (const item of EVENING_GAP_CATALOG) {
    // Strictly exclude any candidate matching any user allergen (zero fallback!)
    if (normalizedAllergies.length > 0) {
      const hasAllergen = item.allergens.some((al) => {
        const normAl = normalizeTurkishSearch(al);
        return normalizedAllergies.some(
          (userAl) => userAl.includes(normAl) || normAl.includes(userAl)
        );
      });
      if (hasAllergen) continue;
    }

    // Respect remaining calories ceiling
    if (item.calories > maxAllowedCalories) continue;

    // Match pantry items against candidate keywords
    const matchedKeywords: string[] = [];
    for (const kw of item.keywords) {
      const normKw = normalizeTurkishSearch(kw);
      if (normalizedPantry.some((pName) => pName.includes(normKw))) {
        matchedKeywords.push(kw);
      }
    }

    const primaryMatchedCount = item.primaryKeywords.filter((pk) => {
      const normPk = normalizeTurkishSearch(pk);
      return normalizedPantry.some((pName) => pName.includes(normPk));
    }).length;

    let extraCostTry = item.estimatedCostTry;
    if (
      primaryMatchedCount >= item.primaryKeywords.length ||
      (primaryMatchedCount >= 1 && matchedKeywords.length >= 2)
    ) {
      extraCostTry = 0;
    } else if (primaryMatchedCount >= 1) {
      extraCostTry = Math.round(item.estimatedCostTry * 0.35);
    } else if (matchedKeywords.length >= 1) {
      extraCostTry = Math.round(item.estimatedCostTry * 0.7);
    }

    // Respect daily spendable budget (0 ₺ pantry options always qualify)
    if (extraCostTry > 0 && extraCostTry > maxExtraSpend) continue;

    // Score: pantry match first, then protein closure, calorie fit, and cost efficiency
    let score = 0;
    if (extraCostTry === 0) {
      score += 58;
    } else if (primaryMatchedCount > 0) {
      score += 32;
    } else if (matchedKeywords.length > 0) {
      score += 14;
    }
    score += matchedKeywords.length * 8;

    score += Math.min(item.protein, remainingProtein) * 1.9;
    if (item.protein < 18) {
      score -= 8;
    }

    const idealKcal = Math.min(remainingCalories, 440);
    score -= Math.abs(item.calories - idealKcal) * 0.04;
    if (item.calories > remainingCalories) {
      score -= 10;
    }

    score -= extraCostTry * 0.18;

    const inPantryMatch = matchedKeywords.length > 0;
    const matchedLabel = matchedKeywords.slice(0, 2).join(' + ');
    let reasonLabel: string;
    if (inPantryMatch && extraCostTry === 0) {
      reasonLabel = `Dolabındaki ${matchedLabel} ile · 0 ₺ ek masraf`;
    } else if (inPantryMatch) {
      reasonLabel = `Dolabındaki ${matchedLabel} ile · ~${formatTry(extraCostTry)} ek`;
    } else {
      reasonLabel = `Bütçene uygun · ~${formatTry(extraCostTry)}`;
    }

    scored.push({
      score,
      suggestion: {
        id: item.id,
        name: item.name,
        portionLabel: item.portionLabel,
        calories: item.calories,
        protein: item.protein,
        carbs: item.carbs,
        fat: item.fat,
        fiber: item.fiber,
        sugar: item.sugar,
        salt: item.salt,
        estimatedCostTry: item.estimatedCostTry,
        highlightMacroLabel: `+${item.protein} g protein`,
        inPantryMatch,
        allergens: item.allergens,
        extraCostTry,
        matchedPantryNames: matchedKeywords,
        reasonLabel,
      },
    });
  }

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((s) => s.suggestion);
}

/**
 * Computes the Weekly Coach Report (0–100 score, 5 sub-breakdowns,
 * top 3 wins, top 3 improvements with next-week goals, and weight trend ETA).
 */
export function calculateWeeklyCoachReport(params: {
  allMeals: MealEntry[];
  expenses: ExpenseEntry[];
  waterByDate: Record<string, number>;
  waterTarget: number;
  targets: MacroTargets | null;
  budget: MonthlyBudgetSummary;
  weights: WeightEntry[];
  goalWeightKg?: number;
  todayKey: string;
}): WeeklyCoachReport {
  const {
    allMeals,
    expenses,
    waterByDate,
    waterTarget,
    targets,
    budget,
    weights,
    goalWeightKg,
    todayKey,
  } = params;

  const last7 = Array.from({ length: 7 }, (_, i) => addDaysLocal(todayKey, -i));
  const last7Set = new Set(last7);

  let loggedDays = 0;
  let calInBandDays = 0;
  let totalCalLogged = 0;
  let totalProteinLogged = 0;
  let waterGoalDays = 0;
  let totalWaterGlasses = 0;

  for (const d of last7) {
    const dayMeals = allMeals.filter((m) => m.date === d);
    if (dayMeals.length > 0) {
      loggedDays += 1;
      const kcal = dayMeals.reduce((s, m) => s + m.calories, 0);
      const pro = dayMeals.reduce((s, m) => s + m.protein, 0);
      totalCalLogged += kcal;
      totalProteinLogged += pro;
      if (targets && targets.calories > 0) {
        const ratio = kcal / targets.calories;
        if (ratio >= 0.8 && ratio <= 1.12) {
          calInBandDays += 1;
        }
      }
    }

    const w = waterByDate[d] ?? 0;
    totalWaterGlasses += w;
    if (waterTarget > 0 && w >= waterTarget) {
      waterGoalDays += 1;
    }
  }

  const avgCalories = loggedDays > 0 ? Math.round(totalCalLogged / loggedDays) : 0;
  const avgProtein = loggedDays > 0 ? Math.round(totalProteinLogged / loggedDays) : 0;
  const avgWater = Math.round((totalWaterGlasses / 7) * 10) / 10;

  const weeklyExpenses = expenses.filter((e) => last7Set.has(e.date));
  const weeklySpendTry = weeklyExpenses.reduce((s, e) => s + e.amountTry, 0);

  // Sub-scores (0–100)
  const consistencyScore = Math.round((loggedDays / 7) * 100);
  const calorieScore =
    loggedDays === 0
      ? 0
      : targets && targets.calories > 0
      ? Math.round((calInBandDays / loggedDays) * 100)
      : 75;
  const proteinScore =
    loggedDays === 0
      ? 0
      : targets && targets.protein > 0
      ? Math.min(100, Math.round((avgProtein / targets.protein) * 100))
      : 75;
  const waterScore =
    waterTarget > 0
      ? Math.min(100, Math.round((avgWater / waterTarget) * 100))
      : 75;
  const budgetScore = budget.isOverBudget
    ? 35
    : budget.spentPercent <= 80
    ? 95
    : Math.max(55, 100 - Math.round((budget.spentPercent - 80) * 2));

  const breakdown: WeeklyCoachBreakdownItem[] = [
    {
      id: 'calories',
      label: 'Kalori',
      score: calorieScore,
      detail: loggedDays > 0 ? `Ort. ${formatInt(avgCalories)} kcal` : 'Kayıt yok',
    },
    {
      id: 'protein',
      label: 'Protein',
      score: proteinScore,
      detail: loggedDays > 0 ? `Ort. ${formatInt(avgProtein)} g` : 'Kayıt yok',
    },
    {
      id: 'water',
      label: 'Su',
      score: waterScore,
      detail: `${waterGoalDays}/7 gün hedef`,
    },
    {
      id: 'consistency',
      label: 'Düzen',
      score: consistencyScore,
      detail: `${loggedDays}/7 gün kayıt`,
    },
    {
      id: 'budget',
      label: 'Bütçe',
      score: budgetScore,
      detail: formatTry(weeklySpendTry),
    },
  ];

  const overallScore = Math.round(
    calorieScore * 0.25 +
      proteinScore * 0.25 +
      waterScore * 0.15 +
      consistencyScore * 0.2 +
      budgetScore * 0.15
  );

  // Build top 3 wins & top 3 improvements
  const sortedBest = [...breakdown].sort((a, b) => b.score - a.score);
  const sortedWeak = [...breakdown].sort((a, b) => a.score - b.score);

  const winCopy: Record<WeeklyCoachBreakdownItem['id'], WeeklyCoachItem> = {
    calories: {
      title: `Kalori dengesi güçlü (${calInBandDays}/${Math.max(1, loggedDays)} gün hedefte)`,
      nextWeekGoal: 'Aynı porsiyon dengesini hafta sonu da koru.',
    },
    protein: {
      title: `Protein alımın ort. ${formatInt(avgProtein)} g ile iyi`,
      nextWeekGoal: 'Her ana öğünde bir protein kaynağı bulundurmaya devam et.',
    },
    water: {
      title: `Su alışkanlığın güçlü (${waterGoalDays} gün hedefe ulaştın)`,
      nextWeekGoal: 'Güne bir bardak suyla başlama rutinini sürdür.',
    },
    consistency: {
      title: `Son 7 günde ${loggedDays} gün düzenli kayıt tuttun`,
      nextWeekGoal: 'Gelecek hafta en az 5 gün kayıt serisi hedefle.',
    },
    budget: {
      title: `Mutfak bütçen kontrol altında (${formatTry(weeklySpendTry)})`,
      nextWeekGoal: 'Evde pişen öğün oranını koru.',
    },
  };

  const improveCopy: Record<WeeklyCoachBreakdownItem['id'], WeeklyCoachItem> = {
    calories: {
      title: 'Kalori hedefi bazı günler dalgalandı',
      nextWeekGoal: 'Akşam atıştırmalarını önceden planlayıp haftada 5 gün bantta kal.',
    },
    protein: {
      title: `Protein ortalaması (${formatInt(avgProtein)} g) hedefin altında`,
      nextWeekGoal: 'Kahvaltıya yumurta veya yoğurt ekleyerek günlük +20 g protein artır.',
    },
    water: {
      title: `Su alımı ort. ${formatDecimal(avgWater)}/${waterTarget} bardak`,
      nextWeekGoal: 'Öğleden önce en az 4 bardak içmeyi hedefle.',
    },
    consistency: {
      title: `Haftada ${7 - loggedDays} gün kayıt eksik kaldı`,
      nextWeekGoal: 'Akşam yemekten hemen sonra 10 saniyede hızlı kayıt ekle.',
    },
    budget: {
      title: 'Dışarı harcamaları bütçeyi zorluyor',
      nextWeekGoal: 'Gelecek hafta 2 öğünü kilerdeki malzemelerle evde hazırla.',
    },
  };

  const topWins = sortedBest
    .filter((b) => b.score >= 55)
    .slice(0, 3)
    .map((b) => winCopy[b.id]);

  const topImprovements = sortedWeak
    .filter((b) => b.score < 85)
    .slice(0, 3)
    .map((b) => improveCopy[b.id]);

  const weightTrend = calculateWeeklyWeightTrend(weights, goalWeightKg);

  return {
    overallScore,
    breakdown,
    topWins,
    topImprovements,
    weightTrend,
    loggedDays,
    avgCalories,
    weeklySpendTry,
  };
}
