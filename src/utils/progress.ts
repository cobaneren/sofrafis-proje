import type {
  ApprovedTargetOverride,
  ExpenseEntry,
  FastingState,
  MacroTargets,
  MealEntry,
  UserProfile,
  WeightEntry,
} from '../types/app.ts';
import type { MonthlyBudgetSummary, TargetCalculationResult } from './calculations.ts';
import { DAILY_MICRO_GUIDELINES } from './calculations.ts';
import { addDaysLocal, parseLocalDateKey } from './date.ts';
import { formatDecimal, formatInt, formatTry } from './format.ts';

export type BadgeId =
  | 'streak_3'
  | 'streak_7'
  | 'water_goal'
  | 'budget_smart'
  | 'fiber_balanced'
  | 'first_fast';

export interface ProgressBadge {
  id: BadgeId;
  label: string;
  description: string;
  earned: boolean;
  tone: 'calorie' | 'water' | 'budget' | 'kiler' | 'plan' | 'carb';
}

export interface StreakAndBadgesSummary {
  streakDays: number;
  longestStreakDays: number;
  activeDaysLast7: number;
  isLoggedToday: boolean;
  badges: ProgressBadge[];
  earnedCount: number;
}

export interface WeeklyTargetSuggestion {
  weekKey: string;
  currentCalories: number;
  suggestedCalories: number;
  deltaCalories: number;
  suggestedTargets: MacroTargets;
  bmrFloor: number;
  clampedToBmr: boolean;
  weightDeltaKg: number;
  daysSpanned: number;
  title: string;
  reason: string;
}

export interface FastingProgress {
  elapsedSec: number;
  remainingSec: number;
  targetSec: number;
  percent: number;
  isComplete: boolean;
  targetEndMs: number | null;
  phaseLabel: string;
}

/**
 * Deterministic local week key (YYYY-W##) so dismissing or approving a weekly
 * suggestion stays scoped to the current calendar week.
 */
export function getLocalWeekKey(dateKey: string): string {
  const date = parseLocalDateKey(dateKey);
  const utc = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function diffDaysBetweenKeys(olderKey: string, newerKey: string): number {
  const a = parseLocalDateKey(olderKey);
  const b = parseLocalDateKey(newerKey);
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

/**
 * Computes consecutive logging streak (anchored on todayKey, or yesterday if today
 * has no entries yet) plus compact earned progress badges.
 */
export function calculateStreakAndBadges(params: {
  meals: MealEntry[];
  waterByDate: Record<string, number>;
  waterTarget: number;
  budget: MonthlyBudgetSummary;
  fastingCompletedCount: number;
  todayKey: string;
}): StreakAndBadgesSummary {
  const { meals, waterByDate, waterTarget, budget, fastingCompletedCount, todayKey } = params;

  const loggedMealDates = new Set<string>();
  const fiberByDate = new Map<string, number>();

  for (const meal of meals) {
    loggedMealDates.add(meal.date);
    fiberByDate.set(meal.date, (fiberByDate.get(meal.date) ?? 0) + (meal.fiber ?? 0));
  }

  // Consecutive streak: starts from today if logged, otherwise checks yesterday
  const isLoggedToday = loggedMealDates.has(todayKey);
  let cursor = isLoggedToday ? todayKey : addDaysLocal(todayKey, -1);
  let streakDays = 0;
  while (loggedMealDates.has(cursor)) {
    streakDays += 1;
    cursor = addDaysLocal(cursor, -1);
    if (streakDays >= 365) break;
  }

  // Compute longest consecutive streak across all logged meal dates
  const sortedDates = [...loggedMealDates].sort();
  let longestStreakDays = streakDays;
  let run = 0;
  for (let i = 0; i < sortedDates.length; i += 1) {
    if (i === 0 || addDaysLocal(sortedDates[i - 1], 1) === sortedDates[i]) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > longestStreakDays) longestStreakDays = run;
  }

  // Active logged days in last 7 days
  let activeDaysLast7 = 0;
  let fiberGoalDaysLast7 = 0;
  let waterGoalDaysLast7 = 0;
  for (let offset = 0; offset < 7; offset += 1) {
    const key = addDaysLocal(todayKey, -offset);
    if (loggedMealDates.has(key)) activeDaysLast7 += 1;
    if ((fiberByDate.get(key) ?? 0) >= DAILY_MICRO_GUIDELINES.fiberTargetG * 0.8) {
      fiberGoalDaysLast7 += 1;
    }
    if (waterTarget > 0 && (waterByDate[key] ?? 0) >= waterTarget) {
      waterGoalDaysLast7 += 1;
    }
  }

  const badges: ProgressBadge[] = [
    {
      id: 'streak_3',
      label: '3 gün seri',
      description: 'Arka arkaya 3 gün öğün kaydı tuttun.',
      earned: streakDays >= 3,
      tone: 'calorie',
    },
    {
      id: 'water_goal',
      label: 'Su dengesi',
      description: 'Son 7 günde su hedefine ulaştın.',
      earned: waterGoalDaysLast7 >= 1,
      tone: 'water',
    },
    {
      id: 'budget_smart',
      label: 'Bütçe dostu',
      description: 'Aylık mutfak bütçesinin altında kalıyorsun.',
      earned: !budget.isOverBudget && budget.monthlyBudgetTry > 0 && budget.spentTry > 0,
      tone: 'budget',
    },
    {
      id: 'fiber_balanced',
      label: 'Lif desteği',
      description: 'Günlük lif hedefine yaklaştın.',
      earned: fiberGoalDaysLast7 >= 1,
      tone: 'kiler',
    },
    {
      id: 'streak_7',
      label: '7 gün seri',
      description: 'Tam bir hafta boyunca kaydı bırakmadın.',
      earned: streakDays >= 7,
      tone: 'carb',
    },
    {
      id: 'first_fast',
      label: 'Oruç tamam',
      description: 'En az bir aralıklı oruç penceresi tamamladın.',
      earned: fastingCompletedCount >= 1,
      tone: 'plan',
    },
  ];

  const earnedCount = badges.filter((b) => b.earned).length;

  return {
    streakDays,
    longestStreakDays,
    activeDaysLast7,
    isLoggedToday,
    badges,
    earnedCount,
  };
}

/**
 * Produces ONE crisp, data-backed Turkish sentence summarizing the past 7 days.
 */
export function buildWeeklyOneSentenceSummary(params: {
  meals: MealEntry[];
  expenses: ExpenseEntry[];
  weights: WeightEntry[];
  targets: MacroTargets | null;
  todayKey: string;
}): string {
  const { meals, expenses, weights, targets, todayKey } = params;
  const startKey = addDaysLocal(todayKey, -6);

  const dayCalories = new Map<string, number>();
  for (const meal of meals) {
    if (meal.date < startKey || meal.date > todayKey) continue;
    dayCalories.set(meal.date, (dayCalories.get(meal.date) ?? 0) + meal.calories);
  }

  let weeklySpentTry = 0;
  for (const exp of expenses) {
    if (exp.date < startKey || exp.date > todayKey) continue;
    weeklySpentTry += exp.amountTry;
  }

  const loggedDays = dayCalories.size;
  if (loggedDays === 0) {
    return 'Son 7 günde henüz öğün kaydın yok; ilk öğününü ekleyince haftalık özetin burada oluşur.';
  }

  const totalKcal = Array.from(dayCalories.values()).reduce((sum, v) => sum + v, 0);
  const avgKcal = Math.round(totalKcal / loggedDays);

  // Optional weight direction over last 10 days
  const recentWeights = weights
    .filter((w) => w.date >= addDaysLocal(todayKey, -10) && w.date <= todayKey)
    .sort((a, b) => a.date.localeCompare(b.date));

  let tailNote = '';
  if (recentWeights.length >= 2) {
    const first = recentWeights[0];
    const last = recentWeights[recentWeights.length - 1];
    const diff = Math.round((last.weightKg - first.weightKg) * 10) / 10;
    if (Math.abs(diff) >= 0.2) {
      tailNote =
        diff < 0
          ? `, kilon ${formatDecimal(Math.abs(diff))} kg geriledi`
          : `, kilon ${formatDecimal(diff)} kg arttı`;
    } else {
      tailNote = ', kilon dengede seyretti';
    }
  } else if (weeklySpentTry > 0) {
    tailNote = `, mutfak harcaman ${formatTry(Math.round(weeklySpentTry))} oldu`;
  }

  if (targets && targets.calories > 0) {
    const ratio = avgKcal / targets.calories;
    const pacing =
      ratio >= 0.88 && ratio <= 1.08
        ? 'hedefine çok yakın'
        : ratio < 0.88
          ? 'hedefinin biraz altında'
          : 'hedefinin biraz üzerinde';
    return `Son 7 günde ${loggedDays} gün kayıt tuttun; günlük ortalama ${formatInt(avgKcal)} kcal ile ${pacing} gittin${tailNote}.`;
  }

  return `Son 7 günde ${loggedDays} gün kayıt tuttun ve günlük ortalama ${formatInt(avgKcal)} kcal aldın${tailNote}.`;
}

function buildMacroTargetsForCalories(profile: UserProfile, calories: number): MacroTargets {
  const proteinPerKg = profile.goal === 'maintain' ? 1.4 : 1.8;
  const protein = Math.round(profile.weightKg * proteinPerKg);
  const fat = Math.round((calories * 0.27) / 9);
  const remainingKcal = calories - protein * 4 - fat * 9;
  const carbs = Math.max(0, Math.round(remainingKcal / 4));
  return { calories, protein, carbs, fat };
}

/**
 * Evaluates recent weight trend (last 7–14 days) and proposes a gentle weekly
 * calorie target adjustment ONLY when meaningful.
 *
 * Strict safety invariants:
 * 1. Never returns a suggestion if autoTargetBlocked (<18, pregnant, breastfeeding).
 * 2. Never mutates targets automatically — requires explicit user approval.
 * 3. Suggested calories NEVER drop below BMR (`suggestedCalories >= currentCalc.bmr`).
 */
export function calculateWeeklyTargetSuggestion(params: {
  profile: UserProfile;
  weights: WeightEntry[];
  currentCalc: TargetCalculationResult;
  activeTargets: MacroTargets | null;
  approvedOverride: ApprovedTargetOverride | null;
  dismissedWeekKey: string | null;
  todayKey: string;
}): WeeklyTargetSuggestion | null {
  const {
    profile,
    weights,
    currentCalc,
    activeTargets,
    approvedOverride,
    dismissedWeekKey,
    todayKey,
  } = params;

  if (currentCalc.autoTargetBlocked || !activeTargets || activeTargets.calories <= 0) {
    return null;
  }

  const weekKey = getLocalWeekKey(todayKey);
  if (dismissedWeekKey === weekKey) return null;
  if (approvedOverride && approvedOverride.weekKey === weekKey) return null;

  const windowStart = addDaysLocal(todayKey, -14);
  const sorted = weights
    .filter((w) => w.date >= windowStart && w.date <= todayKey)
    .sort((a, b) => a.date.localeCompare(b.date));

  if (sorted.length < 2) return null;

  const oldest = sorted[0];
  const latest = sorted[sorted.length - 1];
  const daysSpanned = diffDaysBetweenKeys(oldest.date, latest.date);
  if (daysSpanned < 5) return null;

  const weightDeltaKg = Math.round((latest.weightKg - oldest.weightKg) * 10) / 10;
  const weeklyRateKg = (weightDeltaKg / daysSpanned) * 7;

  const currentCalories = activeTargets.calories;
  const bmrFloor = currentCalc.bmr;

  let rawAdjustment = 0;
  let title = '';
  let reason = '';

  if (profile.goal === 'lose') {
    if (weeklyRateKg > -0.15) {
      rawAdjustment = -120;
      title = 'Haftalık kalori önerisi';
      reason =
        weightDeltaKg >= 0
          ? `Son ${daysSpanned} günde kilon ${weightDeltaKg === 0 ? 'sabit kaldı' : `+${formatDecimal(weightDeltaKg)} kg arttı`}. BMR sınırını (${formatInt(bmrFloor)} kcal) koruyarak günlük hedefi hafifçe düşürebilirsin.`
          : `Son ${daysSpanned} günde kilo değişimin oldukça yavaş (${formatDecimal(weightDeltaKg)} kg). İstersen günlük hedefi kontrollü biçimde güncelleyebiliriz.`;
    } else if (weeklyRateKg < -0.95) {
      rawAdjustment = 120;
      title = 'Enerjini koruma önerisi';
      reason = `Son ${daysSpanned} günde ${formatDecimal(Math.abs(weightDeltaKg))} kg verdin. Kas kütleni ve enerjini korumak için hedefi biraz yükseltmek daha dengeli olabilir.`;
    }
  } else if (profile.goal === 'gain') {
    if (weeklyRateKg < 0.1) {
      rawAdjustment = 130;
      title = 'Haftalık kalori önerisi';
      reason = `Son ${daysSpanned} günde kilon henüz yukarı yönlü kıpırdamadı (${formatDecimal(weightDeltaKg)} kg). Kontrollü artış için günlük hedefi yükseltebilirsin.`;
    } else if (weeklyRateKg > 0.65) {
      rawAdjustment = -100;
      title = 'Dengeli artış önerisi';
      reason = `Son ${daysSpanned} günde +${formatDecimal(weightDeltaKg)} kg artış görünüyor. Daha dengeli bir tempo için hedefi hafifçe daraltabilirsin.`;
    }
  } else {
    // maintain
    if (weeklyRateKg > 0.45) {
      rawAdjustment = -100;
      title = 'Kilo koruma önerisi';
      reason = `Son ${daysSpanned} günde kilon +${formatDecimal(weightDeltaKg)} kg yükseldi. Koruma dengesi için hedefi hafifçe aşağı çekebilirsin.`;
    } else if (weeklyRateKg < -0.45) {
      rawAdjustment = 100;
      title = 'Kilo koruma önerisi';
      reason = `Son ${daysSpanned} günde kilon ${formatDecimal(Math.abs(weightDeltaKg))} kg geriledi. Sabit kalmak için günlük hedefi biraz artırabilirsin.`;
    }
  }

  if (rawAdjustment === 0) return null;

  const rawSuggested = currentCalories + rawAdjustment;
  const clampedToBmr = rawSuggested < bmrFloor;
  const suggestedCalories = Math.max(bmrFloor, rawSuggested);

  // If already sitting at BMR floor and trying to cut further, don't offer a no-op suggestion
  if (suggestedCalories === currentCalories) return null;

  const deltaCalories = suggestedCalories - currentCalories;
  const suggestedTargets = buildMacroTargetsForCalories(profile, suggestedCalories);

  return {
    weekKey,
    currentCalories,
    suggestedCalories,
    deltaCalories,
    suggestedTargets,
    bmrFloor,
    clampedToBmr,
    weightDeltaKg,
    daysSpanned,
    title,
    reason,
  };
}

/**
 * Pure timer readout for the optional Intermittent Fasting module.
 */
export function calculateFastingProgress(
  fasting: FastingState,
  nowMs: number = Date.now()
): FastingProgress {
  const targetSec = fasting.planHours * 3600;

  if (!fasting.isActive || !fasting.startedAt) {
    return {
      elapsedSec: 0,
      remainingSec: targetSec,
      targetSec,
      percent: 0,
      isComplete: false,
      targetEndMs: null,
      phaseLabel: `${fasting.planHours}:${24 - fasting.planHours} düzenine hazır`,
    };
  }

  const elapsedSec = Math.max(0, Math.floor((nowMs - fasting.startedAt) / 1000));
  const remainingSec = Math.max(0, targetSec - elapsedSec);
  const percent = Math.min(100, Math.round((elapsedSec / targetSec) * 100));
  const isComplete = elapsedSec >= targetSec;
  const targetEndMs = fasting.startedAt + targetSec * 1000;

  const elapsedHours = elapsedSec / 3600;
  let phaseLabel = 'Sindirim süreci';
  if (isComplete) {
    phaseLabel = 'Oruç hedefi tamamlandı';
  } else if (elapsedHours >= 12) {
    phaseLabel = 'Yağ yakımı bölgesi';
  } else if (elapsedHours >= 4) {
    phaseLabel = 'Kan şekeri dengeleniyor';
  }

  return {
    elapsedSec,
    remainingSec,
    targetSec,
    percent,
    isComplete,
    targetEndMs,
    phaseLabel,
  };
}

export function formatDurationClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
