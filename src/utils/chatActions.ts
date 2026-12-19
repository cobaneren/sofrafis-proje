import type {
  ChatActionKind,
  ChatActionProposal,
  ChatMealPreview,
  ChatRecipeSuggestion,
  ChatShoppingItem,
  FoodUnit,
  GoalType,
  MacroTargets,
  MealEntry,
  MealPeriod,
  MealSource,
  PantryItem,
  ShoppingListItem,
  UserProfile,
  WorkoutEntry,
} from '../types/app.ts';
import type { CoachInsight } from './coach.ts';
import {
  estimateIngredientPriceTry,
  filterMissingFromPantry,
  inferPantryCategory,
  parseLocalPantryText,
  sanitizePantryCategory,
} from './pantry.ts';

export const CHAT_SUGGESTION_CHIPS = [
  'Akşam pizza yesem ne olur?',
  'Tavuk yerine nohut koysam?',
  'Bugünkü durumumu özetle',
  'Elimdekilerle ne pişirsem?',
  'Tatlı krizi var',
  '100 ₺ altı',
] as const;

export const MIN_WATER_GLASSES = 4;
export const MAX_WATER_GLASSES = 20;
export const MIN_BUDGET_TRY = 500;
export const MAX_BUDGET_TRY = 500_000;

export interface LiveChatContext {
  selectedDate: string;
  userName: string;
  goal: GoalType;
  bmr: number;
  autoTargetBlocked: boolean;
  targetCalories: number;
  remainingCalories: number;
  consumedCalories: number;
  targetProtein: number;
  remainingProtein: number;
  consumedProtein: number;
  targetCarbs: number;
  remainingCarbs: number;
  targetFat: number;
  remainingFat: number;
  waterGlasses: number;
  waterTarget: number;
  monthlyBudgetTry: number;
  remainingBudgetTry: number;
  dailySpendableTry: number;
  weightKg: number;
  goalWeightKg?: number;
  bmi: number | null;
  streakDays: number;
  weeklySummary: string;
  allergies: string[];
  todayMeals: Array<{
    name: string;
    period: MealPeriod;
    calories: number;
    protein: number;
  }>;
  burnedWorkoutCalories?: number;
  todayWorkouts?: Array<{
    name: string;
    durationMinutes: number;
    caloriesBurned: number;
  }>;
  pantryItems: Array<{ name: string; qtyLabel: string; priceTry: number }>;
  shoppingList?: Array<{ name: string; amount: string; checked: boolean }>;
  currentHour?: number;
}

export interface ChatHistoryTurn {
  role: 'user' | 'chef';
  text: string;
  mealSuggestion?: ChatMealPreview | null;
  suggestions?: ChatRecipeSuggestion[] | null;
}

export interface StructuredChatResult {
  cevap: string;
  oneriYemek: ChatMealPreview | null;
  oneriler?: ChatRecipeSuggestion[] | null;
  alisverisListesi?: ChatShoppingItem[] | null;
  eylem: ChatActionProposal | null;
  quickChips?: string[];
  isOfflineFallback?: boolean;
  usedModel?: string;
  provider?: 'groq' | 'gemini' | 'local';
}

const VALID_UNITS = new Set<FoodUnit>([
  'gram',
  'porsiyon',
  'kase',
  'su_bardagi',
  'kepce',
  'dilim',
  'yemek_kasigi',
  'adet',
]);

const VALID_PERIODS = new Set<MealPeriod>([
  'kahvalti',
  'ogle',
  'aksam',
  'ara_ogun',
]);

const VALID_SOURCES = new Set<MealSource>([
  'ev',
  'disarida',
  'kahve',
  'atistirmalik',
]);

function normalizeTr(value: string): string {
  return value.toLocaleLowerCase('tr-TR').trim();
}

export function defaultPeriodByHour(hour: number = new Date().getHours()): MealPeriod {
  if (hour < 11) return 'kahvalti';
  if (hour < 16) return 'ogle';
  if (hour < 21) return 'aksam';
  return 'ara_ogun';
}

export function sanitizeChatMealPreview(
  raw: unknown,
  fallbackPeriod: MealPeriod = defaultPeriodByHour()
): ChatMealPreview | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const nameRaw = obj.ad ?? obj.name ?? obj.baslik;
  const name = typeof nameRaw === 'string' ? nameRaw.trim() : '';
  if (!name) return null;

  const amountNum = Number(obj.miktar ?? obj.amount ?? 1);
  const amount =
    Number.isFinite(amountNum) && amountNum > 0
      ? Math.round(amountNum * 100) / 100
      : 1;

  const unitRaw = String(obj.birim ?? obj.unit ?? 'porsiyon').trim() as FoodUnit;
  const unit: FoodUnit = VALID_UNITS.has(unitRaw) ? unitRaw : 'porsiyon';

  const periodRaw = String(
    obj.ogunDonemi ?? obj.period ?? fallbackPeriod
  ).trim() as MealPeriod;
  const period: MealPeriod = VALID_PERIODS.has(periodRaw)
    ? periodRaw
    : fallbackPeriod;

  const sourceRaw = String(obj.kaynak ?? obj.source ?? 'ev').trim() as MealSource;
  const source: MealSource = VALID_SOURCES.has(sourceRaw) ? sourceRaw : 'ev';

  const portionRaw = obj.porsiyon ?? obj.portionLabel;
  const unitLabelMap: Record<FoodUnit, string> = {
    gram: 'g',
    porsiyon: 'porsiyon',
    kase: 'kase',
    su_bardagi: 'su bardağı',
    kepce: 'kepçe',
    dilim: 'dilim',
    yemek_kasigi: 'yemek kaşığı',
    adet: 'adet',
  };
  const portionLabel =
    typeof portionRaw === 'string' && portionRaw.trim()
      ? portionRaw.trim()
      : `${amount} ${unitLabelMap[unit]}`;

  const calories = Math.max(0, Math.min(4000, Math.round(Number(obj.kalori ?? obj.calories) || 0)));
  const protein = Math.max(0, Math.min(300, Math.round(Number(obj.protein) || 0)));
  const carbs = Math.max(0, Math.min(500, Math.round(Number(obj.karbonhidrat ?? obj.carbs) || 0)));
  const fat = Math.max(0, Math.min(250, Math.round(Number(obj.yag ?? obj.fat) || 0)));
  const costTry = Math.max(0, Math.min(20000, Math.round(Number(obj.maliyetTry ?? obj.costTry) || 0)));

  return {
    name,
    portionLabel,
    amount,
    unit,
    calories,
    protein,
    carbs,
    fat,
    fiber: Math.max(0, Math.round((Number(obj.lif ?? obj.fiber) || 0) * 10) / 10),
    sugar: Math.max(0, Math.round((Number(obj.seker ?? obj.sugar) || 0) * 10) / 10),
    salt: Math.max(0, Math.round((Number(obj.tuz ?? obj.salt) || 0) * 10) / 10),
    costTry,
    period,
    source,
  };
}

export function scaleChatMealPreview(
  meal: ChatMealPreview,
  multiplier: number
): ChatMealPreview {
  const safeMult = Math.max(0.25, Math.min(4, multiplier));
  const scaledAmount = Math.round(meal.amount * safeMult * 100) / 100;
  const unitLabelMap: Record<FoodUnit, string> = {
    gram: 'g',
    porsiyon: 'porsiyon',
    kase: 'kase',
    su_bardagi: 'su bardağı',
    kepce: 'kepçe',
    dilim: 'dilim',
    yemek_kasigi: 'yemek kaşığı',
    adet: 'adet',
  };
  return {
    ...meal,
    amount: scaledAmount,
    portionLabel: `${scaledAmount} ${unitLabelMap[meal.unit]}`,
    calories: Math.round(meal.calories * safeMult),
    protein: Math.round(meal.protein * safeMult),
    carbs: Math.round(meal.carbs * safeMult),
    fat: Math.round(meal.fat * safeMult),
    fiber: meal.fiber !== undefined ? Math.round(meal.fiber * safeMult * 10) / 10 : undefined,
    sugar: meal.sugar !== undefined ? Math.round(meal.sugar * safeMult * 10) / 10 : undefined,
    salt: meal.salt !== undefined ? Math.round(meal.salt * safeMult * 10) / 10 : undefined,
    costTry: Math.round(meal.costTry * safeMult),
  };
}

export function chatMealToMealDraft(
  meal: ChatMealPreview,
  dateKey: string,
  options?: { deductFromBudget?: boolean; period?: MealPeriod }
): Omit<MealEntry, 'id' | 'createdAt' | 'linkedExpenseId'> {
  const source: MealSource = options?.deductFromBudget
    ? meal.source === 'ev'
      ? 'disarida'
      : meal.source
    : meal.source;

  return {
    date: dateKey,
    period: options?.period ?? meal.period,
    name: meal.name,
    amount: meal.amount,
    unit: meal.unit,
    baseAmount: meal.amount,
    baseCalories: meal.calories,
    baseProtein: meal.protein,
    baseCarbs: meal.carbs,
    baseFat: meal.fat,
    baseFiber: meal.fiber ?? 0,
    baseSugar: meal.sugar ?? 0,
    baseSalt: meal.salt ?? 0,
    baseCostTry: meal.costTry,
    calories: meal.calories,
    protein: meal.protein,
    carbs: meal.carbs,
    fat: meal.fat,
    fiber: meal.fiber ?? 0,
    sugar: meal.sugar ?? 0,
    salt: meal.salt ?? 0,
    source,
    costTry: meal.costTry,
  };
}

export function recipeSuggestionToMealDraft(
  suggestion: ChatRecipeSuggestion,
  dateKey: string,
  period?: MealPeriod
): Omit<MealEntry, 'id' | 'createdAt' | 'linkedExpenseId'> {
  return {
    date: dateKey,
    period: period ?? suggestion.period ?? defaultPeriodByHour(),
    name: suggestion.name,
    amount: 1,
    unit: 'porsiyon',
    baseAmount: 1,
    baseCalories: suggestion.calories,
    baseProtein: suggestion.protein,
    baseCarbs: suggestion.carbs,
    baseFat: suggestion.fat,
    baseFiber: 4,
    baseSugar: 4,
    baseSalt: 1.2,
    baseCostTry: suggestion.estimatedCostTry,
    calories: suggestion.calories,
    protein: suggestion.protein,
    carbs: suggestion.carbs,
    fat: suggestion.fat,
    fiber: 4,
    sugar: 4,
    salt: 1.2,
    source: 'ev',
    costTry: suggestion.estimatedCostTry,
  };
}

export function sanitizeChatRecipeSuggestions(
  raw: unknown
): ChatRecipeSuggestion[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const now = Date.now();
  const list: ChatRecipeSuggestion[] = [];

  raw.slice(0, 4).forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const obj = item as Record<string, unknown>;
    const nameRaw = obj.ad ?? obj.name ?? obj.baslik;
    const name = typeof nameRaw === 'string' ? nameRaw.trim() : '';
    if (!name) return;

    const prepMinutes = Math.max(
      5,
      Math.min(180, Math.round(Number(obj.sureDk ?? obj.prepMinutes) || 20))
    );
    const calories = Math.max(
      50,
      Math.min(2500, Math.round(Number(obj.kalori ?? obj.kcal ?? obj.calories) || 380))
    );
    const protein = Math.max(
      0,
      Math.min(180, Math.round(Number(obj.protein) || 24))
    );
    const carbs = Math.max(
      0,
      Math.min(250, Math.round(Number(obj.karb ?? obj.karbonhidrat ?? obj.carbs) || 30))
    );
    const fat = Math.max(
      0,
      Math.min(140, Math.round(Number(obj.yag ?? obj.fat) || 14))
    );
    const estimatedCostTry = Math.max(
      0,
      Math.min(2000, Math.round(Number(obj.maliyetTry ?? obj.estimatedCostTry) || 65))
    );

    const rawSummary = obj.ozet ?? obj.summary;
    const summary =
      typeof rawSummary === 'string' && rawSummary.trim()
        ? rawSummary.trim().slice(0, 180)
        : undefined;

    const rawIngredients = obj.malzemeler ?? obj.ingredients;
    const ingredients = Array.isArray(rawIngredients)
      ? rawIngredients
          .map((entry) => {
            if (typeof entry === 'string') return entry.trim();
            if (entry && typeof entry === 'object') {
              const rec = entry as Record<string, unknown>;
              const ingName = typeof (rec.ad ?? rec.name) === 'string' ? String(rec.ad ?? rec.name).trim() : '';
              const ingAmt = typeof (rec.miktar ?? rec.amount) === 'string' ? String(rec.miktar ?? rec.amount).trim() : '';
              return ingName ? (ingAmt ? `${ingAmt} ${ingName}` : ingName) : '';
            }
            return '';
          })
          .filter((x) => x.length > 0)
          .slice(0, 16)
      : undefined;

    const rawMissing = obj.eksik ?? obj.missingIngredients;
    const missingIngredients = Array.isArray(rawMissing)
      ? rawMissing
          .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
          .map((x) => x.trim())
          .slice(0, 8)
      : [];

    const rawSteps = obj.adimlar ?? obj.steps;
    const steps = Array.isArray(rawSteps)
      ? rawSteps
          .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
          .map((x) => x.trim())
          .slice(0, 6)
      : [];

    list.push({
      id: `sug-${now}-${idx}`,
      name,
      summary,
      prepMinutes,
      calories,
      protein,
      carbs,
      fat,
      estimatedCostTry,
      ingredients: ingredients && ingredients.length > 0 ? ingredients : undefined,
      missingIngredients,
      steps:
        steps.length > 0
          ? steps
          : [
              'Malzemeleri doğrayıp baharatlarla harmanla.',
              'Tavada orta-yüksek ateşte pişirip sıcak servis et.',
            ],
    });
  });

  return list.length > 0 ? list : null;
}

export function sanitizeChatShoppingItems(raw: unknown): ChatShoppingItem[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const seen = new Set<string>();
  const items: ChatShoppingItem[] = [];

  for (const entry of raw.slice(0, 14)) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const nameRaw = obj.ad ?? obj.name;
    const name = typeof nameRaw === 'string' ? nameRaw.trim() : '';
    if (!name) continue;
    const key = name.toLocaleLowerCase('tr-TR');
    if (seen.has(key)) continue;
    seen.add(key);

    const amountRaw = obj.miktar ?? obj.amount;
    const amount =
      typeof amountRaw === 'string' && amountRaw.trim() ? amountRaw.trim() : '1 adet';
    const category = sanitizePantryCategory(obj.kategori ?? obj.category, name);
    const priceNum = Number(obj.tahminiFiyatTry ?? obj.estimatedPriceTry);
    const estimatedPriceTry =
      Number.isFinite(priceNum) && priceNum > 0
        ? Math.min(5000, Math.round(priceNum))
        : estimateIngredientPriceTry(name);

    items.push({ name, amount, category, estimatedPriceTry });
  }

  return items.length > 0 ? items : null;
}

export interface ActionSafetyContext {
  bmr: number;
  autoTargetBlocked: boolean;
  currentCaloriesTarget: number;
  currentWaterTarget: number;
  currentMonthlyBudgetTry: number;
}

function mapRawActionKind(rawKind: string, rawField: string): ChatActionKind | null {
  const k = normalizeTr(rawKind);
  const f = normalizeTr(rawField);
  if (
    k === 'add_meal' ||
    k === 'ogun_ekle' ||
    k === 'yemek_ekle' ||
    f === 'meal' ||
    f === 'ogun'
  ) {
    return 'add_meal';
  }
  if (
    k === 'update_water_target' ||
    k === 'su_hedefi' ||
    f.includes('water') ||
    f.includes('su')
  ) {
    return 'update_water_target';
  }
  if (
    k === 'update_calorie_target' ||
    k === 'kalori_hedefi' ||
    f.includes('calor') ||
    f.includes('kalori')
  ) {
    return 'update_calorie_target';
  }
  if (
    k === 'add_shopping_items' ||
    k === 'listeye_ekle' ||
    f.includes('shopping') ||
    f.includes('liste')
  ) {
    return 'add_shopping_items';
  }
  if (
    k === 'update_budget' ||
    k === 'butce_guncelle' ||
    f.includes('budget') ||
    f.includes('butce') ||
    f.includes('bütçe')
  ) {
    return 'update_budget';
  }
  return null;
}

/**
 * Code-side safety validation (Section F-4):
 * - Calorie target NEVER drops below BMR and respects <18 / pregnancy / breastfeeding guardrails.
 * - Water target clamped to [4, 20] glasses.
 * - Budget clamped to [500, 500_000] ₺.
 */
export function validateChatAction(
  raw: unknown,
  safety: ActionSafetyContext
): ChatActionProposal | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const rawKind = String(obj.tur ?? obj.tür ?? obj.kind ?? '');
  const rawField = String(obj.alan ?? obj.field ?? '');
  const kind = mapRawActionKind(rawKind, rawField);
  if (!kind) return null;

  const reasonRaw = obj.neden ?? obj.reason;
  const reason =
    typeof reasonRaw === 'string' && reasonRaw.trim()
      ? reasonRaw.trim()
      : 'İsteğine göre hazırlandı.';
  const id = `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  if (kind === 'add_meal') {
    const meal = sanitizeChatMealPreview(obj.yemek ?? obj.meal ?? obj);
    if (!meal) return null;
    return {
      id,
      kind: 'add_meal',
      field: 'ogun',
      value: meal.name,
      label: `${meal.name} (${meal.portionLabel})`,
      reason,
      meal,
      status: 'pending',
    };
  }

  if (kind === 'add_shopping_items') {
    const shoppingItems = sanitizeChatShoppingItems(
      obj.urunler ?? obj.shoppingItems ?? obj.items
    );
    if (!shoppingItems || shoppingItems.length === 0) return null;
    return {
      id,
      kind: 'add_shopping_items',
      field: 'shoppingList',
      value: shoppingItems.length,
      label: `${shoppingItems.length} ürün alışveriş listesine eklensin`,
      reason,
      shoppingItems,
      status: 'pending',
    };
  }

  const numericValue = Number(obj.deger ?? obj.değer ?? obj.value);
  if (!Number.isFinite(numericValue) || numericValue <= 0) return null;

  if (kind === 'update_water_target') {
    const rawGlasses = numericValue >= 500 ? Math.round(numericValue / 250) : Math.round(numericValue);
    const clamped = Math.max(MIN_WATER_GLASSES, Math.min(MAX_WATER_GLASSES, rawGlasses));
    const warning =
      clamped !== rawGlasses
        ? `Günlük su hedefi güvenli aralıkta (${MIN_WATER_GLASSES}–${MAX_WATER_GLASSES} bardak) tutuldu.`
        : undefined;
    return {
      id,
      kind: 'update_water_target',
      field: 'waterTargetGlasses',
      oldValue: safety.currentWaterTarget,
      value: clamped,
      label: `Su hedefi: ${safety.currentWaterTarget} → ${clamped} bardak (${clamped * 250} ml)`,
      reason,
      warning,
      status: 'pending',
    };
  }

  if (kind === 'update_calorie_target') {
    const requested = Math.round(numericValue);
    if (safety.autoTargetBlocked) {
      return {
        id,
        kind: 'update_calorie_target',
        field: 'calories',
        oldValue: safety.currentCaloriesTarget,
        value: safety.currentCaloriesTarget,
        label: 'Kalori hedefi korumada',
        reason:
          'Yaş, hamilelik veya emzirme bilgin nedeniyle kalori hedefini otomatik düşürmüyorum; bunu uzman eşliğinde Profil ekranından belirleyebilirsin.',
        warning: 'Güvenlik sınırı nedeniyle değişiklik uygulanamaz.',
        blocked: true,
        status: 'pending',
      };
    }

    const bmrFloor = Math.max(1200, Math.round(safety.bmr));
    const safeCalories = Math.max(bmrFloor, Math.min(5000, requested));
    const wasClampedToBmr = requested < bmrFloor;
    return {
      id,
      kind: 'update_calorie_target',
      field: 'calories',
      oldValue: safety.currentCaloriesTarget,
      value: safeCalories,
      label: `Kalori hedefi: ${safety.currentCaloriesTarget} → ${safeCalories} kcal`,
      reason,
      warning: wasClampedToBmr
        ? `Temel metabolizma sınırının (${bmrFloor} kcal BMR) altına inmemek için hedef ${bmrFloor} kcal olarak korundu.`
        : undefined,
      status: 'pending',
    };
  }

  if (kind === 'update_budget') {
    const requested = Math.round(numericValue);
    const clamped = Math.max(MIN_BUDGET_TRY, Math.min(MAX_BUDGET_TRY, requested));
    const warning =
      clamped !== requested
        ? `Aylık bütçe ${MIN_BUDGET_TRY}–${MAX_BUDGET_TRY} ₺ aralığına uyarlandı.`
        : undefined;
    return {
      id,
      kind: 'update_budget',
      field: 'monthlyBudgetTry',
      oldValue: safety.currentMonthlyBudgetTry,
      value: clamped,
      label: `Aylık bütçe: ${safety.currentMonthlyBudgetTry.toLocaleString('tr-TR')} → ${clamped.toLocaleString('tr-TR')} ₺`,
      reason,
      warning,
      status: 'pending',
    };
  }

  return null;
}

export function sanitizeQuickChips(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const seen = new Set<string>();
  const chips: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim().slice(0, 44);
    if (!trimmed) continue;
    const key = normalizeTr(trimmed);
    if (seen.has(key)) continue;
    seen.add(key);
    chips.push(trimmed);
    if (chips.length >= 3) break;
  }
  return chips.length > 0 ? chips : undefined;
}

export function sanitizeStructuredChatResponse(
  raw: unknown,
  safety: ActionSafetyContext
): StructuredChatResult {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const cevapRaw = obj.cevap ?? obj.reply ?? obj.text;
  const cevap =
    typeof cevapRaw === 'string' && cevapRaw.trim()
      ? cevapRaw.trim()
      : 'Senin gün içi verilerine göre pratik bir öneri hazırladım.';

  const oneriYemek = sanitizeChatMealPreview(obj.oneriYemek ?? obj.mealSuggestion ?? null);
  const oneriler = sanitizeChatRecipeSuggestions(obj.oneriler ?? obj.suggestions ?? null);
  const alisverisListesi = sanitizeChatShoppingItems(
    obj.alisverisListesi ?? obj.shoppingSuggestions ?? null
  );
  const eylem = validateChatAction(obj.eylem ?? obj.action ?? null, safety);
  const quickChips = sanitizeQuickChips(obj.takipOnerileri ?? obj.quickChips ?? null);

  return {
    cevap,
    oneriYemek,
    oneriler,
    alisverisListesi,
    eylem,
    quickChips,
  };
}

export function buildLiveChatContext(params: {
  selectedDate: string;
  profile: UserProfile;
  bmr: number;
  autoTargetBlocked: boolean;
  targets: MacroTargets | null;
  consumed: { calories: number; protein: number; carbs: number; fat: number };
  waterGlasses: number;
  remainingBudgetTry: number;
  dailySpendableTry: number;
  streakDays: number;
  weeklySummary: string;
  dayMeals: MealEntry[];
  dayWorkouts?: WorkoutEntry[];
  pantryItems: PantryItem[];
  shoppingList?: ShoppingListItem[];
}): LiveChatContext {
  const targetCalories = params.targets?.calories ?? Math.max(1600, Math.round(params.bmr * 1.25));
  const targetProtein = params.targets?.protein ?? 100;
  const targetCarbs = params.targets?.carbs ?? 180;
  const targetFat = params.targets?.fat ?? 60;
  const heightM = params.profile.heightCm > 0 ? params.profile.heightCm / 100 : 0;
  const bmi =
    heightM > 0
      ? Math.round((params.profile.weightKg / (heightM * heightM)) * 10) / 10
      : null;

  return {
    selectedDate: params.selectedDate,
    userName: params.profile.name || 'Kullanıcı',
    goal: params.profile.goal,
    bmr: Math.round(params.bmr),
    autoTargetBlocked: params.autoTargetBlocked,
    targetCalories,
    remainingCalories: Math.round(targetCalories - params.consumed.calories),
    consumedCalories: Math.round(params.consumed.calories),
    targetProtein,
    remainingProtein: Math.max(0, Math.round(targetProtein - params.consumed.protein)),
    consumedProtein: Math.round(params.consumed.protein),
    targetCarbs,
    remainingCarbs: Math.max(0, Math.round(targetCarbs - params.consumed.carbs)),
    targetFat,
    remainingFat: Math.max(0, Math.round(targetFat - params.consumed.fat)),
    waterGlasses: params.waterGlasses,
    waterTarget: params.profile.waterTargetGlasses,
    monthlyBudgetTry: params.profile.monthlyBudgetTry,
    remainingBudgetTry: Math.round(params.remainingBudgetTry),
    dailySpendableTry: Math.round(params.dailySpendableTry),
    weightKg: params.profile.weightKg,
    goalWeightKg: params.profile.goalWeightKg,
    bmi,
    streakDays: params.streakDays,
    weeklySummary: params.weeklySummary,
    allergies: params.profile.allergies ?? [],
    todayMeals: params.dayMeals.map((m) => ({
      name: m.name,
      period: m.period,
      calories: Math.round(m.calories),
      protein: Math.round(m.protein),
    })),
    burnedWorkoutCalories: Math.round(
      (params.dayWorkouts ?? []).reduce((sum, w) => sum + (w.caloriesBurned || 0), 0)
    ),
    todayWorkouts: (params.dayWorkouts ?? []).map((w) => ({
      name: w.name,
      durationMinutes: w.durationMinutes,
      caloriesBurned: Math.round(w.caloriesBurned),
    })),
    pantryItems: params.pantryItems.slice(0, 30).map((p) => ({
      name: p.name,
      qtyLabel: p.qtyLabel,
      priceTry: p.priceTry,
    })),
    shoppingList: (params.shoppingList ?? []).slice(0, 25).map((s) => ({
      name: s.name,
      amount: s.amount,
      checked: s.checked,
    })),
    currentHour: new Date().getHours(),
  };
}

const ALLERGEN_SYNONYMS: Record<string, string[]> = {
  süt: ['süt', 'sut', 'yoğurt', 'yogurt', 'peynir', 'kaşar', 'kasar', 'ayran', 'tereyağ', 'krema', 'latte', 'cappuccino', 'lor', 'labne'],
  sut: ['süt', 'sut', 'yoğurt', 'yogurt', 'peynir', 'kaşar', 'kasar', 'ayran', 'tereyağ', 'krema', 'latte', 'cappuccino', 'lor', 'labne'],
  laktoz: ['süt', 'sut', 'yoğurt', 'yogurt', 'peynir', 'kaşar', 'kasar', 'ayran', 'tereyağ', 'krema', 'latte', 'cappuccino', 'lor', 'labne'],
  gluten: ['ekmek', 'makarna', 'pizza', 'börek', 'borek', 'simit', 'bulgur', 'yulaf', 'lavaş', 'lavas', 'mantı', 'manti', 'lahmacun', 'un', 'tost', 'hamburger', 'burger', 'dürüm', 'durum', 'baklava'],
  buğday: ['ekmek', 'makarna', 'pizza', 'börek', 'borek', 'simit', 'bulgur', 'lavaş', 'lavas', 'mantı', 'manti', 'lahmacun', 'un', 'tost', 'hamburger'],
  bugday: ['ekmek', 'makarna', 'pizza', 'börek', 'borek', 'simit', 'bulgur', 'lavaş', 'lavas', 'mantı', 'manti', 'lahmacun', 'un', 'tost', 'hamburger'],
  yumurta: ['yumurta', 'omlet', 'menemen'],
  fıstık: ['fıstık', 'fistik', 'yer fıstığı'],
  fistik: ['fıstık', 'fistik', 'yer fıstığı'],
  kuruyemiş: ['ceviz', 'badem', 'fındık', 'findik', 'fıstık', 'fistik', 'kaju'],
  kuruyemis: ['ceviz', 'badem', 'fındık', 'findik', 'fıstık', 'fistik', 'kaju'],
  balık: ['balık', 'balik', 'somon', 'ton', 'hamsi', 'levrek', 'çipura'],
  balik: ['balık', 'balik', 'somon', 'ton', 'hamsi', 'levrek', 'çipura'],
  deniz: ['balık', 'balik', 'somon', 'ton', 'karides', 'kalamar'],
  tavuk: ['tavuk'],
  et: ['kıyma', 'kiyma', 'köfte', 'kofte', 'döner', 'doner', 'iskender', 'dana', 'kuzu', 'et'],
};

export function containsAllergen(text: string, allergies: string[]): boolean {
  if (!allergies || allergies.length === 0) return false;
  const hay = normalizeTr(text);
  for (const rawAllergy of allergies) {
    const token = normalizeTr(rawAllergy);
    if (!token) continue;
    if (hay.includes(token)) return true;
    for (const [key, synonyms] of Object.entries(ALLERGEN_SYNONYMS)) {
      if (token.includes(key) || key.includes(token)) {
        if (synonyms.some((syn) => hay.includes(syn))) return true;
      }
    }
  }
  return false;
}

interface LocalFoodEntry {
  keywords: string[];
  ingredients?: string[];
  meal: ChatMealPreview;
}

const LOCAL_FOOD_DICTIONARY: LocalFoodEntry[] = [
  {
    keywords: ['lahmacun'],
    ingredients: ['Lavaş', 'Kıyma', 'Domates', 'Maydanoz'],
    meal: {
      name: 'Çıtır lahmacun ve yeşillik',
      portionLabel: '1 adet',
      amount: 1,
      unit: 'adet',
      calories: 230,
      protein: 10,
      carbs: 28,
      fat: 8,
      fiber: 2.5,
      sugar: 2,
      salt: 1.1,
      costTry: 110,
      period: 'ogle',
      source: 'disarida',
    },
  },
  {
    keywords: ['pizza'],
    ingredients: ['Un', 'Kaşar peyniri', 'Domates'],
    meal: {
      name: 'İnce hamur karışık pizza',
      portionLabel: '1 dilim',
      amount: 1,
      unit: 'dilim',
      calories: 270,
      protein: 12,
      carbs: 31,
      fat: 11,
      fiber: 2,
      sugar: 3,
      salt: 1.3,
      costTry: 85,
      period: 'aksam',
      source: 'disarida',
    },
  },
  {
    keywords: ['hamburger', 'burger', 'cheeseburger'],
    ingredients: ['Hamburger ekmeği', 'Dana köfte', 'Marul'],
    meal: {
      name: 'Izgara dana burger',
      portionLabel: '1 adet',
      amount: 1,
      unit: 'adet',
      calories: 540,
      protein: 28,
      carbs: 44,
      fat: 27,
      fiber: 3,
      sugar: 7,
      salt: 1.9,
      costTry: 260,
      period: 'aksam',
      source: 'disarida',
    },
  },
  {
    keywords: ['iskender'],
    ingredients: ['Dana döner', 'Pide', 'Yoğurt', 'Tereyağı'],
    meal: {
      name: 'İskender kebap',
      portionLabel: '1 porsiyon',
      amount: 1,
      unit: 'porsiyon',
      calories: 780,
      protein: 38,
      carbs: 62,
      fat: 41,
      fiber: 3,
      sugar: 6,
      salt: 2.8,
      costTry: 390,
      period: 'aksam',
      source: 'disarida',
    },
  },
  {
    keywords: ['döner', 'doner', 'dürüm', 'durum'],
    ingredients: ['Tavuk', 'Lavaş', 'Ayran'],
    meal: {
      name: 'Tavuk döner dürüm ve ayran',
      portionLabel: '1 porsiyon',
      amount: 1,
      unit: 'porsiyon',
      calories: 540,
      protein: 35,
      carbs: 47,
      fat: 22,
      fiber: 3,
      sugar: 5,
      salt: 2.1,
      costTry: 195,
      period: 'ogle',
      source: 'disarida',
    },
  },
  {
    keywords: ['mantı', 'manti'],
    ingredients: ['Hamur', 'Kıyma', 'Yoğurt'],
    meal: {
      name: 'Yoğurtlu ev mantısı',
      portionLabel: '1 porsiyon',
      amount: 1,
      unit: 'porsiyon',
      calories: 480,
      protein: 19,
      carbs: 62,
      fat: 16,
      fiber: 3,
      sugar: 4,
      salt: 1.6,
      costTry: 145,
      period: 'aksam',
      source: 'ev',
    },
  },
  {
    keywords: ['börek', 'borek', 'poğaça', 'pogaca'],
    ingredients: ['Yufka', 'Beyaz peynir'],
    meal: {
      name: 'Peynirli su böreği',
      portionLabel: '1 dilim',
      amount: 1,
      unit: 'dilim',
      calories: 310,
      protein: 10,
      carbs: 34,
      fat: 15,
      fiber: 1.5,
      sugar: 2,
      salt: 1.3,
      costTry: 75,
      period: 'kahvalti',
      source: 'disarida',
    },
  },
  {
    keywords: ['simit'],
    ingredients: ['Un', 'Susam'],
    meal: {
      name: 'Çıtır susamlı simit',
      portionLabel: '1 adet',
      amount: 1,
      unit: 'adet',
      calories: 275,
      protein: 9,
      carbs: 51,
      fat: 4,
      fiber: 3,
      sugar: 4,
      salt: 1.2,
      costTry: 20,
      period: 'kahvalti',
      source: 'disarida',
    },
  },
  {
    keywords: ['latte', 'cappuccino', 'mocha', 'macchiato', 'kahve', 'flat white'],
    ingredients: ['Süt', 'Kahve'],
    meal: {
      name: 'Orta boy sütlü latte',
      portionLabel: '1 adet',
      amount: 1,
      unit: 'adet',
      calories: 150,
      protein: 8,
      carbs: 14,
      fat: 7,
      fiber: 0,
      sugar: 12,
      salt: 0.2,
      costTry: 135,
      period: 'ara_ogun',
      source: 'kahve',
    },
  },
  {
    keywords: ['köfte', 'kofte', 'ızgara et', 'izgara et'],
    ingredients: ['Dana kıyma', 'Salata'],
    meal: {
      name: 'Izgara ev köftesi ve çoban salata',
      portionLabel: '1 porsiyon',
      amount: 1,
      unit: 'porsiyon',
      calories: 460,
      protein: 36,
      carbs: 18,
      fat: 26,
      fiber: 4,
      sugar: 4,
      salt: 1.5,
      costTry: 115,
      period: 'aksam',
      source: 'ev',
    },
  },
  {
    keywords: ['balık', 'balik', 'somon', 'ton balığı', 'ton baligi', 'levrek'],
    ingredients: ['Somon', 'Roka', 'Limon'],
    meal: {
      name: 'Tavada limonlu somon ve yeşil salata',
      portionLabel: '1 porsiyon',
      amount: 1,
      unit: 'porsiyon',
      calories: 430,
      protein: 38,
      carbs: 10,
      fat: 26,
      fiber: 4,
      sugar: 3,
      salt: 1.0,
      costTry: 140,
      period: 'aksam',
      source: 'ev',
    },
  },
  {
    keywords: ['kuru fasulye', 'fasulye', 'nohut'],
    ingredients: ['Kuru fasulye', 'Bulgur', 'Domates'],
    meal: {
      name: 'Zeytinyağlı kuru fasulye ve bulgur pilavı',
      portionLabel: '1 porsiyon',
      amount: 1,
      unit: 'porsiyon',
      calories: 470,
      protein: 21,
      carbs: 68,
      fat: 11,
      fiber: 13,
      sugar: 5,
      salt: 1.4,
      costTry: 52,
      period: 'aksam',
      source: 'ev',
    },
  },
  {
    keywords: ['pilav', 'bulgur'],
    ingredients: ['Bulgur', 'Zeytinyağı'],
    meal: {
      name: 'Sebzeli bulgur pilavı',
      portionLabel: '1 porsiyon',
      amount: 1,
      unit: 'porsiyon',
      calories: 265,
      protein: 8,
      carbs: 48,
      fat: 5,
      fiber: 6,
      sugar: 3,
      salt: 0.9,
      costTry: 28,
      period: 'ogle',
      source: 'ev',
    },
  },
  {
    keywords: ['yulaf', 'granola', 'müsli'],
    ingredients: ['Yulaf', 'Süt', 'Elma'],
    meal: {
      name: 'Tarçınlı elmalı yulaf kasesi',
      portionLabel: '1 kase',
      amount: 1,
      unit: 'kase',
      calories: 340,
      protein: 15,
      carbs: 49,
      fat: 9,
      fiber: 7,
      sugar: 11,
      salt: 0.2,
      costTry: 36,
      period: 'kahvalti',
      source: 'ev',
    },
  },
  {
    keywords: ['menemen'],
    ingredients: ['Yumurta', 'Domates', 'Yeşil biber'],
    meal: {
      name: 'Bol sebzeli ev yapımı menemen',
      portionLabel: '1 porsiyon',
      amount: 1,
      unit: 'porsiyon',
      calories: 310,
      protein: 17,
      carbs: 14,
      fat: 21,
      fiber: 3.5,
      sugar: 5,
      salt: 1.2,
      costTry: 38,
      period: 'kahvalti',
      source: 'ev',
    },
  },
  {
    keywords: ['omlet', 'yumurta'],
    ingredients: ['Yumurta', 'Yeşil biber', 'Domates'],
    meal: {
      name: '3 yumurtalı sebzeli tava omlet',
      portionLabel: '1 porsiyon',
      amount: 1,
      unit: 'porsiyon',
      calories: 325,
      protein: 23,
      carbs: 10,
      fat: 21,
      fiber: 2.5,
      sugar: 3,
      salt: 1.0,
      costTry: 35,
      period: 'kahvalti',
      source: 'ev',
    },
  },
  {
    keywords: ['tost', 'sandviç', 'sandvic'],
    ingredients: ['Tam buğday ekmeği', 'Kaşar peyniri', 'Domates'],
    meal: {
      name: 'Tam buğday kaşarlı tost ve domates',
      portionLabel: '1 adet',
      amount: 1,
      unit: 'adet',
      calories: 320,
      protein: 16,
      carbs: 34,
      fat: 13,
      fiber: 4,
      sugar: 4,
      salt: 1.4,
      costTry: 45,
      period: 'kahvalti',
      source: 'ev',
    },
  },
  {
    keywords: ['tavuk', 'hindi'],
    ingredients: ['Tavuk göğsü', 'Yeşil biber', 'Domates', 'Zeytinyağı'],
    meal: {
      name: 'Tavada baharatlı tavuk ve mevsim salata',
      portionLabel: '1 porsiyon',
      amount: 1,
      unit: 'porsiyon',
      calories: 410,
      protein: 44,
      carbs: 15,
      fat: 18,
      fiber: 5,
      sugar: 4,
      salt: 1.1,
      costTry: 74,
      period: 'aksam',
      source: 'ev',
    },
  },
  {
    keywords: ['salata', 'hafif', 'sebze'],
    ingredients: ['Yeşillik', 'Domates', 'Salatalık', 'Zeytinyağı'],
    meal: {
      name: 'Zeytinyağlı ızgara sebze ve bakliyat salatası',
      portionLabel: '1 kase',
      amount: 1,
      unit: 'kase',
      calories: 270,
      protein: 14,
      carbs: 30,
      fat: 10,
      fiber: 8,
      sugar: 5,
      salt: 0.9,
      costTry: 45,
      period: 'aksam',
      source: 'ev',
    },
  },
  {
    keywords: ['mercimek', 'çorba', 'corba'],
    ingredients: ['Kırmızı mercimek', 'Soğan', 'Limon'],
    meal: {
      name: 'Kırmızı mercimek çorbası ve yeşillik',
      portionLabel: '1 kase',
      amount: 1,
      unit: 'kase',
      calories: 245,
      protein: 14,
      carbs: 36,
      fat: 5,
      fiber: 8,
      sugar: 3,
      salt: 1.1,
      costTry: 30,
      period: 'aksam',
      source: 'ev',
    },
  },
  {
    keywords: ['makarna', 'spagetti', 'penne'],
    ingredients: ['Makarna', 'Domates sos', 'Kıyma'],
    meal: {
      name: 'Kıymalı domates soslu tam buğday makarna',
      portionLabel: '1 porsiyon',
      amount: 1,
      unit: 'porsiyon',
      calories: 465,
      protein: 27,
      carbs: 54,
      fat: 15,
      fiber: 6,
      sugar: 5,
      salt: 1.2,
      costTry: 68,
      period: 'aksam',
      source: 'ev',
    },
  },
  {
    keywords: ['baklava', 'künefe', 'kunefe', 'tatlı', 'tatli', 'çikolata', 'cikolata', 'dondurma', 'kriz'],
    ingredients: ['Elma', 'Tarçın', 'Bitter çikolata'],
    meal: {
      name: 'Tarçınlı elma dilimleri ve 2 kare bitter',
      portionLabel: '1 kase',
      amount: 1,
      unit: 'kase',
      calories: 185,
      protein: 4,
      carbs: 26,
      fat: 7,
      fiber: 4.5,
      sugar: 17,
      salt: 0.1,
      costTry: 28,
      period: 'ara_ogun',
      source: 'ev',
    },
  },
  {
    keywords: ['pirinç pilavı', 'pirinc pilavi', 'pirinç', 'pirinc'],
    ingredients: ['Pirinç', 'Tereyağı'],
    meal: {
      name: 'Tereyağlı pirinç pilavı',
      portionLabel: '1 porsiyon',
      amount: 1,
      unit: 'porsiyon',
      calories: 330,
      protein: 6,
      carbs: 62,
      fat: 7,
      fiber: 1.5,
      sugar: 1,
      salt: 1.0,
      costTry: 32,
      period: 'aksam',
      source: 'ev',
    },
  },
  {
    keywords: ['patates kızartması', 'patates kizartmasi', 'kızartma', 'kizartma', 'cips'],
    ingredients: ['Patates', 'Ayçiçek yağı'],
    meal: {
      name: 'Patates kızartması',
      portionLabel: '1 porsiyon',
      amount: 1,
      unit: 'porsiyon',
      calories: 365,
      protein: 4,
      carbs: 46,
      fat: 18,
      fiber: 4,
      sugar: 1,
      salt: 1.2,
      costTry: 85,
      period: 'ara_ogun',
      source: 'disarida',
    },
  },
  {
    keywords: ['kebap', 'adana', 'urfa'],
    ingredients: ['Kıyma', 'Lavaş', 'Domates'],
    meal: {
      name: 'Adana kebap ve köz sebze',
      portionLabel: '1 porsiyon',
      amount: 1,
      unit: 'porsiyon',
      calories: 590,
      protein: 34,
      carbs: 34,
      fat: 35,
      fiber: 4,
      sugar: 4,
      salt: 2.3,
      costTry: 340,
      period: 'aksam',
      source: 'disarida',
    },
  },
  {
    keywords: ['çiğ köfte', 'cig kofte'],
    ingredients: ['Bulgur', 'Salça', 'Yeşillik'],
    meal: {
      name: 'Etsiz çiğ köfte dürüm',
      portionLabel: '1 porsiyon',
      amount: 1,
      unit: 'porsiyon',
      calories: 345,
      protein: 10,
      carbs: 58,
      fat: 8,
      fiber: 7,
      sugar: 4,
      salt: 1.9,
      costTry: 95,
      period: 'ogle',
      source: 'disarida',
    },
  },
  {
    keywords: ['pide'],
    ingredients: ['Un', 'Kıyma', 'Kaşar peyniri'],
    meal: {
      name: 'Kıymalı kaşarlı pide',
      portionLabel: '1 porsiyon',
      amount: 1,
      unit: 'porsiyon',
      calories: 560,
      protein: 24,
      carbs: 68,
      fat: 20,
      fiber: 3,
      sugar: 4,
      salt: 2.1,
      costTry: 240,
      period: 'aksam',
      source: 'disarida',
    },
  },
  {
    keywords: ['kısır', 'kisir'],
    ingredients: ['Bulgur', 'Salça', 'Zeytinyağı', 'Maydanoz'],
    meal: {
      name: 'Zeytinyağlı nar ekşili kısır',
      portionLabel: '1 kase',
      amount: 1,
      unit: 'kase',
      calories: 310,
      protein: 8,
      carbs: 46,
      fat: 10,
      fiber: 7,
      sugar: 5,
      salt: 1.2,
      costTry: 38,
      period: 'ara_ogun',
      source: 'ev',
    },
  },
  {
    keywords: ['muz'],
    ingredients: ['Muz'],
    meal: {
      name: 'Orta boy muz',
      portionLabel: '1 adet',
      amount: 1,
      unit: 'adet',
      calories: 105,
      protein: 1,
      carbs: 27,
      fat: 0,
      fiber: 3,
      sugar: 14,
      salt: 0,
      costTry: 15,
      period: 'ara_ogun',
      source: 'ev',
    },
  },
  {
    keywords: ['elma', 'meyve', 'çilek', 'armut', 'portakal'],
    ingredients: ['Elma'],
    meal: {
      name: 'Taze mevsim meyvesi',
      portionLabel: '1 adet',
      amount: 1,
      unit: 'adet',
      calories: 85,
      protein: 1,
      carbs: 21,
      fat: 0,
      fiber: 4,
      sugar: 15,
      salt: 0,
      costTry: 14,
      period: 'ara_ogun',
      source: 'ev',
    },
  },
  {
    keywords: ['badem', 'ceviz', 'fındık', 'findik', 'kuruyemiş', 'kuruyemis'],
    ingredients: ['Çiğ badem'],
    meal: {
      name: 'Çiğ kuruyemiş (1 avuç)',
      portionLabel: '30 g',
      amount: 1,
      unit: 'porsiyon',
      calories: 180,
      protein: 6,
      carbs: 5,
      fat: 16,
      fiber: 3.5,
      sugar: 1,
      salt: 0,
      costTry: 35,
      period: 'ara_ogun',
      source: 'ev',
    },
  },
  {
    keywords: ['yoğurt', 'yogurt', 'cacık', 'cacik', 'ayran'],
    ingredients: ['Yoğurt'],
    meal: {
      name: 'Süzme yoğurt veya cacık',
      portionLabel: '1 kase',
      amount: 1,
      unit: 'kase',
      calories: 130,
      protein: 10,
      carbs: 7,
      fat: 6,
      fiber: 0,
      sugar: 6,
      salt: 0.4,
      costTry: 24,
      period: 'ara_ogun',
      source: 'ev',
    },
  },
  {
    keywords: ['ekmek'],
    ingredients: ['Ekmek'],
    meal: {
      name: 'Tam buğday ekmeği',
      portionLabel: '1 dilim',
      amount: 1,
      unit: 'dilim',
      calories: 70,
      protein: 3,
      carbs: 13,
      fat: 1,
      fiber: 2,
      sugar: 1,
      salt: 0.3,
      costTry: 6,
      period: 'kahvalti',
      source: 'ev',
    },
  },
  {
    keywords: ['kola', 'gazoz', 'meyve suyu', 'ice tea', 'gazlı'],
    ingredients: ['Şekerli içecek'],
    meal: {
      name: 'Kutu gazlı içecek',
      portionLabel: '1 adet',
      amount: 1,
      unit: 'adet',
      calories: 140,
      protein: 0,
      carbs: 35,
      fat: 0,
      fiber: 0,
      sugar: 35,
      salt: 0.1,
      costTry: 40,
      period: 'ara_ogun',
      source: 'atistirmalik',
    },
  },
  {
    keywords: ['waffle', 'pasta', 'kek', 'sütlaç', 'sutlac', 'tiramisu', 'brownie'],
    ingredients: ['Un', 'Şeker', 'Süt'],
    meal: {
      name: 'Tatlı / pasta dilimi',
      portionLabel: '1 dilim',
      amount: 1,
      unit: 'dilim',
      calories: 385,
      protein: 6,
      carbs: 52,
      fat: 17,
      fiber: 2,
      sugar: 32,
      salt: 0.4,
      costTry: 165,
      period: 'ara_ogun',
      source: 'disarida',
    },
  },
];

interface IngredientNutritionProfile {
  keys: string[];
  label: string;
  serving: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  dietNote: string;
  chefTip: string;
}

const INGREDIENT_PROFILES: IngredientNutritionProfile[] = [
  {
    keys: ['tavuk', 'tavuk göğsü'],
    label: 'Tavuk göğsü',
    serving: '150 g',
    calories: 245,
    protein: 44,
    carbs: 0,
    fat: 6,
    fiber: 0,
    dietNote: 'yağsız ve çok yüksek proteinli olduğu için kas koruma ve toklukta en güçlü seçeneklerden biridir',
    chefTip: 'yüksek ateşte kısa sürede mühürlersen suyunu kaybetmez',
  },
  {
    keys: ['hindi'],
    label: 'Hindi göğsü',
    serving: '150 g',
    calories: 215,
    protein: 42,
    carbs: 0,
    fat: 4,
    fiber: 0,
    dietNote: 'tavuktan biraz daha düşük yağlı ve aynı ölçüde yüksek proteinlidir',
    chefTip: 'tavuğa göre daha çabuk kuruyabileceği için 1 tatlı kaşığı zeytinyağı ve kekikle marine etmen iyi olur',
  },
  {
    keys: ['nohut'],
    label: 'Haşlanmış nohut',
    serving: '1 su bardağı (160 g)',
    calories: 260,
    protein: 14,
    carbs: 42,
    fat: 4,
    fiber: 12,
    dietNote: 'proteini ete göre daha düşük olsa da yüksek lifi sayesinde kan şekerini yavaş yükseltir ve uzun süre tok tutar',
    chefTip: 'kimyon ve sarımsakla kısa süre soteleyip limon sıkarsan kıvamı ve aroması çok daha zengin olur',
  },
  {
    keys: ['mercimek'],
    label: 'Haşlanmış mercimek',
    serving: '1 kase (180 g)',
    calories: 215,
    protein: 16,
    carbs: 36,
    fat: 1,
    fiber: 14,
    dietNote: 'hem yüksek bitkisel protein hem de 14 g lifle bağırsak ve kan şekeri dostudur',
    chefTip: 'soğan, kimyon ve çok az salçayla kavurursan etli yemeklere yakın doyurucu bir doku verir',
  },
  {
    keys: ['fasulye', 'kuru fasulye', 'barbunya'],
    label: 'Haşlanmış kuru fasulye',
    serving: '1 porsiyon (170 g)',
    calories: 225,
    protein: 15,
    carbs: 40,
    fat: 1,
    fiber: 13,
    dietNote: 'düşük yağlı, bol lifli yapısıyla uzun süreli tokluk sağlar',
    chefTip: 'pişerken bir tutam kimyon eklemek hem lezzetini açar hem gaz etkisini azaltır',
  },
  {
    keys: ['ton balığı', 'ton baligi', 'balık', 'balik', 'somon'],
    label: 'Ton balığı / balık',
    serving: '150 g',
    calories: 230,
    protein: 34,
    carbs: 0,
    fat: 9,
    fiber: 0,
    dietNote: 'yüksek protein ve omega-3 yağ asitleriyle iltihap ve tokluk yönetimini destekler',
    chefTip: 'pişmiş sosa veya salataya son anda eklersen dağılmaz ve taze kalır',
  },
  {
    keys: ['yumurta'],
    label: 'Yumurta',
    serving: '2 adet',
    calories: 150,
    protein: 13,
    carbs: 1,
    fat: 10,
    fiber: 0,
    dietNote: 'biyoyararlanımı en yüksek tam protein kaynağıdır',
    chefTip: 'kısık ateşte pişirirsen hem daha yumuşak hem sindirimi daha rahat olur',
  },
  {
    keys: ['kıyma', 'kiyma', 'köfte', 'kofte', 'dana', 'kırmızı et'],
    label: 'Dana kıyma / et',
    serving: '120 g',
    calories: 295,
    protein: 28,
    carbs: 0,
    fat: 20,
    fiber: 0,
    dietNote: 'protein ve demir açısından zengindir ama doymuş yağ oranı tavuk ve bakliyata göre daha yüksektir',
    chefTip: 'kendi yağıyla kavurup ekstra yağ eklemeden pişirirsen gereksiz kaloriyi önlersin',
  },
  {
    keys: ['lor', 'lor peyniri'],
    label: 'Lor peyniri',
    serving: '100 g',
    calories: 105,
    protein: 17,
    carbs: 3,
    fat: 3,
    fiber: 0,
    dietNote: 'çok düşük yağ ve tuz oranıyla en hafif protein destekçilerinden biridir',
    chefTip: 'tadı nötr olduğu için dereotu, çörek otu veya tarçınla hem tuzluya hem tatlıya uyar',
  },
  {
    keys: ['beyaz peynir', 'kaşar', 'kasar', 'peynir'],
    label: 'Beyaz peynir / kaşar',
    serving: '50 g',
    calories: 145,
    protein: 10,
    carbs: 1,
    fat: 11,
    fiber: 0,
    dietNote: 'kalsiyum ve protein sağlar ancak yağ ve tuz içeriği lor veya yoğurda göre daha yüksektir',
    chefTip: 'tuzu yoğun ise servis öncesi 10 dk ılık suda bekletmek lezzetini dengeler',
  },
  {
    keys: ['süzme yoğurt', 'suzme yogurt', 'yoğurt', 'yogurt', 'ayran', 'cacık'],
    label: 'Süzme yoğurt / yoğurt',
    serving: '150 g',
    calories: 145,
    protein: 12,
    carbs: 7,
    fat: 7,
    fiber: 0,
    dietNote: 'probiyotik ve protein desteği sunar, kremaya göre çok daha hafif ve doyurucudur',
    chefTip: 'sıcak sosun içine koyacaksan ocağı kapatıp 1 kaşık sosla ılıtarak ekle ki kesilmesin',
  },
  {
    keys: ['krema'],
    label: 'Mutfak kreması',
    serving: '100 ml',
    calories: 315,
    protein: 2,
    carbs: 3,
    fat: 33,
    fiber: 0,
    dietNote: 'kalori ve doymuş yağ yoğunluğu çok yüksektir; porsiyon başına çabuk kalori ekler',
    chefTip: 'kıvam vermek için yerine yarım su bardağı süt + 1 kaşık süzme yoğurt veya nişasta kullanabilirsin',
  },
  {
    keys: ['mayonez'],
    label: 'Mayonez',
    serving: '2 yemek kaşığı (30 g)',
    calories: 205,
    protein: 0,
    carbs: 1,
    fat: 22,
    fiber: 0,
    dietNote: 'küçük miktarda yüksek yağ ve kalori taşır',
    chefTip: '2 kaşık süzme yoğurdu birkaç damla limon ve hardalla çırparsan neredeyse aynı sos dokusunu yakalarsın',
  },
  {
    keys: ['badem sütü', 'badem sutu', 'yulaf sütü', 'yulaf sutu', 'bitkisel süt'],
    label: 'Bitkisel süt (badem/yulaf)',
    serving: '200 ml',
    calories: 65,
    protein: 2,
    carbs: 8,
    fat: 2,
    fiber: 1,
    dietNote: 'laktozsuz ve genellikle inek sütünden daha hafif kalorilidir (proteini biraz daha düşüktür)',
    chefTip: 'kahvede veya yulafta hafif tatlı bir aroma verir; şekersiz olanını seçmek en iyisidir',
  },
  {
    keys: ['süt', 'sut'],
    label: 'Yarım yağlı süt',
    serving: '200 ml',
    calories: 100,
    protein: 7,
    carbs: 10,
    fat: 3,
    fiber: 0,
    dietNote: 'kalsiyum ve protein dengesi iyidir ama laktoz hassasiyetin varsa şişkinlik yapabilir',
    chefTip: 'ısıtırken kaynatmadan ılık tutmak köpüğünü ve doğal tatlılığını korur',
  },
  {
    keys: ['pirinç', 'pirinc'],
    label: 'Pirinç (pişmiş)',
    serving: '1 porsiyon (160 g)',
    calories: 215,
    protein: 4,
    carbs: 46,
    fat: 1,
    fiber: 1,
    dietNote: 'hızlı sindirilen karbonhidrattır; tek başına kan şekerini çabuk yükseltip daha erken acıktırabilir',
    chefTip: 'tane tane olması için nişastasını iyi yıkayıp 1:1.5 sıcak suyla demlemek gerekir',
  },
  {
    keys: ['bulgur'],
    label: 'Bulgur pilavı (pişmiş)',
    serving: '1 porsiyon (160 g)',
    calories: 185,
    protein: 6,
    carbs: 38,
    fat: 1,
    fiber: 6,
    dietNote: 'pirince göre lifi çok daha yüksektir, glisemik indeksi düşüktür ve çok daha uzun süre tok tutar',
    chefTip: 'pilav yaparken 1:2 oranında sıcak su ve biraz domates-biber eklersen pirinci hiç aratmaz',
  },
  {
    keys: ['kinoa', 'karabuğday', 'karabugday'],
    label: 'Kinoa / karabuğday',
    serving: '1 porsiyon (160 g)',
    calories: 190,
    protein: 7,
    carbs: 34,
    fat: 3,
    fiber: 5,
    dietNote: 'glutensizdir ve tahıllara kıyasla daha yüksek kaliteli protein ile lif sunar',
    chefTip: 'haşlamadan önce soğuk suda iyice durulamak hafif acımsı tadı tamamen alır',
  },
  {
    keys: ['makarna'],
    label: 'Makarna (pişmiş)',
    serving: '1 porsiyon (170 g)',
    calories: 245,
    protein: 8,
    carbs: 48,
    fat: 2,
    fiber: 3,
    dietNote: 'orta seviyede enerji verir; yanına protein ve sebze eklemezsen çabuk acıktırabilir',
    chefTip: 'al dente (hafif diri) pişirmek hem dokusunu korur hem kan şekerini daha yavaş yükseltir',
  },
  {
    keys: ['tam buğday', 'tam bugday', 'ekşi maya', 'çavdar', 'cavdar'],
    label: 'Tam buğday / çavdar ekmeği',
    serving: '2 dilim',
    calories: 140,
    protein: 6,
    carbs: 26,
    fat: 2,
    fiber: 4.5,
    dietNote: 'lif ve B vitamini içeriği beyaz ekmeğe göre yüksek olduğu için kan şekerini daha dengeli tutar',
    chefTip: 'hafifçe kızartmak hem çıtırlığını artırır hem kahvaltıda daha tok hissettirir',
  },
  {
    keys: ['beyaz ekmek', 'ekmek', 'lavaş', 'lavas'],
    label: 'Beyaz ekmek / lavaş',
    serving: '2 dilim',
    calories: 155,
    protein: 5,
    carbs: 31,
    fat: 1,
    fiber: 1.5,
    dietNote: 'rafine un nedeniyle hızlı sindirilir; mümkünse yanında protein veya yeşillikle dengelemek gerekir',
    chefTip: 'tost veya dürümde ince açılmış tam buğday lavaşa geçmek lezzeti bozmadan hafifleştirir',
  },
  {
    keys: ['yulaf'],
    label: 'Yulaf ezmesi',
    serving: '4 yemek kaşığı (45 g)',
    calories: 165,
    protein: 6,
    carbs: 28,
    fat: 3,
    fiber: 4.5,
    dietNote: 'beta-glukan lifi sayesinde kolesterol ve tokluk yönetiminde harikadır',
    chefTip: 'tarçın ve bir tutam tuzla pişirirsen hem tatlıya hem tuzluya kolayca uyar',
  },
  {
    keys: ['tereyağı', 'tereyagi', 'margarin'],
    label: 'Tereyağı',
    serving: '1 yemek kaşığı (14 g)',
    calories: 102,
    protein: 0,
    carbs: 0,
    fat: 11.5,
    fiber: 0,
    dietNote: 'yoğun enerji ve doymuş yağ içerir; aroma için az miktar kullanmak daha dengelidir',
    chefTip: 'yüksek ateşte çabuk yanar, pişirmeye zeytinyağıyla başlayıp sonunda çay kaşığı ucu eklemek daha lezzetlidir',
  },
  {
    keys: ['zeytinyağı', 'zeytinyagi'],
    label: 'Zeytinyağı',
    serving: '1 yemek kaşığı (14 g)',
    calories: 120,
    protein: 0,
    carbs: 0,
    fat: 13.5,
    fiber: 0,
    dietNote: 'tekli doymamış yağ asitleriyle kalp-damar ve tokluk dostudur; yine de kaşık ölçüsüne dikkat edilmelidir',
    chefTip: 'salata ve zeytinyağlılarda ısıtmadan çiğ gezdirmek polifenol aromasını korur',
  },
  {
    keys: ['avokado'],
    label: 'Avokado',
    serving: 'Yarım adet (75 g)',
    calories: 120,
    protein: 1.5,
    carbs: 6,
    fat: 11,
    fiber: 5,
    dietNote: 'sağlıklı yağlara ek olarak 5 g lif verdiği için tereyağı veya mayonezden çok daha doyurucudur',
    chefTip: 'limon suyu ve az karabiberle ezersen ekmeğe sürülen kremamsı bir sos olur',
  },
  {
    keys: ['şeker', 'seker'],
    label: 'Rafine toz şeker',
    serving: '1 yemek kaşığı (15 g)',
    calories: 60,
    protein: 0,
    carbs: 15,
    fat: 0,
    fiber: 0,
    dietNote: 'boş kalori ve ani kan şekeri dalgalanması yaratır, ardından daha hızlı acıktırır',
    chefTip: 'tatlılarda şekeri azaltıp tarçın veya vanilya artırmak tatlılık algısını korur',
  },
  {
    keys: ['bal', 'pekmez', 'hurma', 'muz'],
    label: 'Bal / hurma / muz',
    serving: '1 yemek kaşığı veya 2 hurma',
    calories: 65,
    protein: 0.5,
    carbs: 16,
    fat: 0,
    fiber: 1.5,
    dietNote: 'kalorisi şekere yakın olsa da eser mineral ve hurma/muzda lif içerdiği için daha dengeli bir tatlılık sağlar',
    chefTip: 'balı çok sıcak karışıma koyma, ılındıktan sonra eklersen aroması korunur; hurmayı sıcak suda 5 dk bekletip ezebilirsin',
  },
  {
    keys: ['patates'],
    label: 'Patates (haşlama/fırın)',
    serving: '1 orta boy (150 g)',
    calories: 125,
    protein: 3,
    carbs: 28,
    fat: 0,
    fiber: 3,
    dietNote: 'kızartılmadığı sürece sanılanın aksine düşük kalorili ve tokluk indeksi çok yüksek bir sebzedir',
    chefTip: 'elma dilimi kesip 1 tatlı kaşığı zeytinyağı ve biberiye ile fırın/airfryer yapmak kızartmayı aratmaz',
  },
];

function findIngredientProfile(fragment: string): IngredientNutritionProfile | null {
  const lower = normalizeTr(fragment);
  if (!lower) return null;
  let best: { profile: IngredientNutritionProfile; len: number } | null = null;
  for (const prof of INGREDIENT_PROFILES) {
    for (const k of prof.keys) {
      if (lower.includes(k) && (!best || k.length > best.len)) {
        best = { profile: prof, len: k.length };
      }
    }
  }
  if (best) return best.profile;

  let bestFood: { entry: LocalFoodEntry; len: number } | null = null;
  for (const entry of LOCAL_FOOD_DICTIONARY) {
    for (const k of entry.keywords) {
      if (lower.includes(k) && (!bestFood || k.length > bestFood.len)) {
        bestFood = { entry, len: k.length };
      }
    }
  }
  if (bestFood) {
    const m = bestFood.entry.meal;
    return {
      keys: bestFood.entry.keywords,
      label: m.name,
      serving: m.portionLabel,
      calories: m.calories,
      protein: m.protein,
      carbs: m.carbs,
      fat: m.fat,
      fiber: m.fiber ?? 2,
      dietNote:
        m.protein >= 20
          ? 'yüksek protein desteğiyle uzun süre tok tutar'
          : (m.fiber ?? 0) >= 5
            ? 'yüksek lifiyle kan şekerini daha dengeli tutar'
            : 'porsiyon ölçüsüne dikkat edildiğinde güne rahatça uyar',
      chefTip:
        m.source === 'ev'
          ? 'taze yeşillik ve limonla servis etmek lezzet dengesini artırır'
          : 'yanına ayran ya da yeşil salata eklemek hem porsiyonu dengeler hem tokluğu uzatır',
    };
  }
  return null;
}

function cleanSwapPhrase(raw: string): string {
  return raw
    .replace(/\b(koysam|koyarsam|kullansam|kullanırsam|eklesem|yapsam|yesem|yiyeyim|olur mu|nasıl olur|nolur|ne olur|fark eder mi|değişir mi|acaba|sence|yerine)\b/gi, ' ')
    .replace(/[?!.,]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function analyzeIngredientSubstitution(
  userText: string,
  ctx: LiveChatContext
): StructuredChatResult | null {
  const lower = normalizeTr(userText);
  const allergies = ctx.allergies ?? [];

  if (
    !lower.includes('yerine') &&
    !lower.includes('değiştirsem') &&
    !lower.includes('degistirsem') &&
    !lower.includes('alternatif')
  ) {
    return null;
  }

  // Case 1: "X yerine Y koysam / kullansam ne olur?"
  const pairMatch = lower.match(/(.+?)\s+yerine\s+(.+)/);
  if (pairMatch) {
    const leftRaw = cleanSwapPhrase(pairMatch[1]);
    const rightRaw = cleanSwapPhrase(pairMatch[2]);

    // "X yerine ne koysam / kullanabilirim?"
    if (
      !rightRaw ||
      rightRaw === 'ne' ||
      rightRaw.startsWith('ne ') ||
      rightRaw.includes('neler') ||
      rightRaw.includes('hangi')
    ) {
      const fromProf = findIngredientProfile(leftRaw);
      const fromLabel = fromProf?.label ?? (leftRaw || 'bu malzeme');
      const alternativesMap: Array<{ match: string[]; alts: string[]; tip: string }> = [
        {
          match: ['tavuk', 'et', 'kıyma', 'köfte'],
          alts: ['haşlanmış nohut', 'kırmızı mercimek', 'yumurta', 'ton balığı'],
          tip: 'Bitkisel alternatife geçersen kimyon ve sarımsakla baharatı biraz artır; protein açığını yanına yoğurt veya yumurta ile dengeleyebilirsin.',
        },
        {
          match: ['yoğurt', 'süt', 'peynir', 'krema'],
          alts: ['badem/yulaf sütü', 'avokado', 'haşlanmış patates püresi', 'süzme yoğurt (sadece krema yerine)'],
          tip: 'Krema yerine kıvam için ılık süt veya haşlanmış sebze püresi çok iyi bağlayıcı olur.',
        },
        {
          match: ['pirinç', 'makarna', 'ekmek', 'un'],
          alts: ['bulgur', 'kinoa', 'karabuğday', 'yulaf ezmesi'],
          tip: 'Tam tahıla geçince lif artar; pilavda bulgur kullanırken suyu biraz artırıp 2 dakika fazla demle.',
        },
        {
          match: ['şeker', 'bal'],
          alts: ['olgun muz püresi', 'sıcak suda yumuşatılmış hurma', 'tarçın + vanilya'],
          tip: 'Muz ve hurma hem doğal tatlılık hem nem verir; tarçın ise şeker kullanmadan tatlı tadı öne çıkarır.',
        },
        {
          match: ['tereyağı', 'mayonez', 'yağ'],
          alts: ['zeytinyağı', 'ezilmiş avokado', 'hardallı süzme yoğurt'],
          tip: 'Soğuk soslarda süzme yoğurt + limon + hardal üçlüsü mayonezin kremamsı dokusunu neredeyse yarı kaloride verir.',
        },
      ];

      const foundMap = alternativesMap.find((m) =>
        m.match.some((kw) => normalizeTr(fromLabel).includes(kw))
      );
      const safeAlts = (
        foundMap?.alts ?? ['bulgur', 'haşlanmış nohut', 'zeytinyağı']
      ).filter((alt) => !containsAllergen(alt, allergies));

      return {
        cevap: `${fromLabel} yerine ${
          safeAlts.length > 0 ? safeAlts.join(', ') : 'alerjine uygun taze sebze ve bakliyatları'
        } kullanabilirsin. ${
          foundMap?.tip ??
          'Yeni malzemenin pişme süresine ve tuz-baharat dengesine dikkat edersen lezzetten ödün vermezsin.'
        }`,
        oneriYemek: null,
        oneriler: null,
        eylem: null,
        quickChips: ['Kalori ve protein farkı ne?', 'Elimdekilerle ne pişirsem?', 'Bugünkü durumumu özetle'],
        isOfflineFallback: true,
      };
    }

    const fromProf = findIngredientProfile(leftRaw);
    const toProf = findIngredientProfile(rightRaw);

    if (toProf && containsAllergen(toProf.label, allergies)) {
      return {
        cevap: `Dikkat: Profilinde kayıtlı alerjin nedeniyle ${toProf.label} kullanmanı önermem. İstersen alerjine tamamen güvenli başka bir alternatif önereyim.`,
        oneriYemek: null,
        oneriler: null,
        eylem: null,
        quickChips: [`${fromProf?.label ?? leftRaw} yerine ne koysam?`, 'Bugünkü durumumu özetle'],
        isOfflineFallback: true,
      };
    }

    if (fromProf && toProf) {
      const kcalDiff = toProf.calories - fromProf.calories;
      const protDiff = toProf.protein - fromProf.protein;
      const fiberDiff = Math.round((toProf.fiber - fromProf.fiber) * 10) / 10;

      const kcalText =
        Math.abs(kcalDiff) <= 25
          ? `Kalorileri neredeyse başa baş (${fromProf.calories} yerine ~${toProf.calories} kcal)`
          : kcalDiff < 0
            ? `${Math.abs(kcalDiff)} kcal daha hafif olur (${fromProf.calories} → ${toProf.calories} kcal)`
            : `${kcalDiff} kcal daha yoğun enerji verir (${fromProf.calories} → ${toProf.calories} kcal)`;

      const macroParts: string[] = [];
      if (Math.abs(protDiff) >= 3) {
        macroParts.push(
          protDiff > 0
            ? `protein ${protDiff} g artar`
            : `protein ${Math.abs(protDiff)} g azalır (bugün ${ctx.remainingProtein} g protein açığın varken yanına yoğurt/yumurta gibi bir destek iyi olur)`
        );
      }
      if (Math.abs(fiberDiff) >= 2) {
        macroParts.push(
          fiberDiff > 0
            ? `lif ${fiberDiff} g artıp tokluğunu uzatır`
            : `lif ${Math.abs(fiberDiff)} g düşer`
        );
      }

      const dietSummary =
        macroParts.length > 0
          ? `${kcalText} ve ${macroParts.join(', ')}. ${toProf.dietNote.charAt(0).toLocaleUpperCase('tr-TR')}${toProf.dietNote.slice(1)}.`
          : `${kcalText}. ${toProf.dietNote.charAt(0).toLocaleUpperCase('tr-TR')}${toProf.dietNote.slice(1)}.`;

      return {
        cevap: `Diyetisyen gözüyle: ${fromProf.label} (${fromProf.serving}) yerine ${toProf.label} (${toProf.serving}) koyduğunda ${dietSummary}\nŞef dokunuşu: ${toProf.chefTip.charAt(0).toLocaleUpperCase('tr-TR')}${toProf.chefTip.slice(1)}.`,
        oneriYemek: null,
        oneriler: null,
        eylem: null,
        quickChips: ['Başka alternatif var mı?', 'Bununla tarif öner', 'Bugünkü durumumu özetle'],
        isOfflineFallback: true,
      };
    }

    const fromName = fromProf?.label ?? leftRaw;
    const toName = toProf?.label ?? rightRaw;
    return {
      cevap: `${fromName} yerine ${toName} kullanman gayet mümkün. Diyetisyen olarak ${
        toProf
          ? `${toProf.serving} için ~${toProf.calories} kcal ve ${toProf.protein} g protein getirdiğini söyleyebilirim (${toProf.dietNote}).`
          : 'toplam porsiyon kalorisi ve protein dengesini koruduğun sürece hedefine uyum sağlar.'
      } Şef gözüyle ise ${
        toProf
          ? `${toProf.chefTip}.`
          : 'yeni malzemenin su salma ve pişme süresini kontrol ederek tuzu en son ayarlaman kıvamı korur.'
      }`,
      oneriYemek: null,
      oneriler: null,
      eylem: null,
      quickChips: ['Bugünkü durumumu özetle', 'Akşama ne yapsam?', 'Elimdekilerle ne pişirsem?'],
      isOfflineFallback: true,
    };
  }

  return null;
}

function analyzeHypotheticalMealImpact(
  userText: string,
  ctx: LiveChatContext,
  activePeriod: MealPeriod
): StructuredChatResult | null {
  const lower = normalizeTr(userText);

  const isHypothetical =
    lower.includes('yesem') ||
    lower.includes('içsem') ||
    lower.includes('icsem') ||
    lower.includes('yersem') ||
    lower.includes('içersem') ||
    lower.includes('icersem') ||
    lower.includes('yiyeyim mi') ||
    lower.includes('içeyim mi') ||
    lower.includes('iceyim mi') ||
    lower.includes('ne olur') ||
    lower.includes('nolur') ||
    lower.includes('bozar mı') ||
    lower.includes('bozar mi') ||
    lower.includes('bozulur mu') ||
    lower.includes('kilo alır mıyım') ||
    lower.includes('kilo alir miyim') ||
    lower.includes('kilo aldırır mı') ||
    lower.includes('sığar mı') ||
    lower.includes('sigar mi') ||
    lower.includes('zararlı mı') ||
    lower.includes('zararli mi') ||
    lower.includes('etkiler mi');

  // Do not hijack past logging ("2 lahmacun yedim") or swap questions ("yerine")
  if (!isHypothetical || lower.includes('yerine')) return null;

  const matched = LOCAL_FOOD_DICTIONARY.find((entry) =>
    entry.keywords.some((kw) => lower.includes(kw))
  );
  if (!matched) return null;

  const qty = extractTurkishQuantity(lower);
  const meal = scaleChatMealPreview({ ...matched.meal, period: activePeriod }, qty);
  const allergies = ctx.allergies ?? [];
  const hasAllergyConflict = containsAllergen(
    [meal.name, ...(matched.ingredients ?? [])].join(' '),
    allergies
  );

  if (hasAllergyConflict) {
    return {
      cevap: `Alerji uyarısı: ${meal.name} profilindeki ${allergies.join(', ')} alerjisiyle çakışabilecek içerik taşıyor. Yaklaşık ${meal.calories} kcal (${meal.protein} g protein) olsa da senin için güvenli bir eşlik veya alternatif seçmemiz çok daha doğru olur.`,
      oneriYemek: null,
      oneriler: null,
      eylem: null,
      quickChips: ['Güvenli alternatif öner', 'Bugünkü durumumu özetle', 'Elimdekilerle ne pişirsem?'],
      isOfflineFallback: true,
    };
  }

  const afterRemaining = ctx.remainingCalories - meal.calories;
  const sidePairing = containsAllergen('Yoğurt', allergies)
    ? 'bol limonlu yeşil salata'
    : 'yeşil salata veya ayran';

  let verdictLine = '';
  if (afterRemaining >= 150) {
    verdictLine = `Bugün ${ctx.remainingCalories} kcal hakkın varken rahatça sığar; yedikten sonra geriye ~${afterRemaining} kcal alanın bile kalır.`;
  } else if (afterRemaining >= -120) {
    verdictLine = `Günlük hedefine tam sınırda oturur (kalan fark: ${afterRemaining >= 0 ? `${afterRemaining} kcal` : `+${Math.abs(afterRemaining)} kcal`}). Günün devamını hafif tutarsan hedefi hiç bozmazsın.`;
  } else {
    const over = Math.abs(afterRemaining);
    verdictLine = `Günlük hedefin +${over} kcal üstüne çıkar ama tek bir öğün yağlanmaya yol açmaz (1 kg yağ ~7.700 kcal'dir). İstersen yarım porsiyonla dengeleyebilir veya 25–30 dk tempolu yürüyüş + ekstra 2 bardak su ekleyebilirsin.`;
  }

  const dietitianNote =
    meal.protein < 12 && ctx.remainingProtein >= 20
      ? `Proteini düşük (${meal.protein} g) olduğu için yanına ${sidePairing} eklersen kan şekerin daha dengeli yükselir ve daha uzun tok kalırsın.`
      : (meal.sugar ?? 0) >= 15
        ? `Şeker içeriği (${meal.sugar ?? 0} g) nedeniyle aç karnına değil, proteinli bir öğünün ardından veya yanında tarçın/yoğurtla yemek iştah dalgalanmasını azaltır.`
        : (meal.salt ?? 0) >= 1.8
          ? `Tuz oranı biraz yüksek olduğu için ertesi sabah tartıda geçici su tutumu görebilirsin; bugün su tüketimini (${ctx.waterTarget} bardak) tam tutmak ödemi önler.`
          : `${meal.protein} g protein desteği de sağladığı için dengeli bir seçim olur.`;

  return {
    cevap: `${meal.portionLabel} ${meal.name} yaklaşık ${meal.calories} kcal, ${meal.protein} g protein, ${meal.carbs} g karb ve ${meal.fat} g yağ içerir. ${verdictLine} ${dietitianNote}`,
    oneriYemek: meal,
    oneriler: null,
    eylem: null,
    quickChips: ['Yarım porsiyon nasıl olur?', 'Bunu yedim', 'Daha hafif alternatifi ne?'],
    isOfflineFallback: true,
  };
}

function answerDietitianQuestion(
  userText: string,
  ctx: LiveChatContext
): StructuredChatResult | null {
  const lower = normalizeTr(userText);

  // Night eating / late snacks
  if (
    (lower.includes('gece') || lower.includes('geç saat') || lower.includes('gec saat') || lower.includes('yatmadan')) &&
    (lower.includes('ye') || lower.includes('zarar') || lower.includes('kilo') || lower.includes('saat'))
  ) {
    const calNote =
      ctx.remainingCalories >= 150
        ? `Bugün hâlâ ${ctx.remainingCalories} kcal hakkın var.`
        : `Bugün kalorin zaten sınıra yaklaşmış (${ctx.consumedCalories}/${ctx.targetCalories} kcal).`;
    return {
      cevap: `Diyetisyen olarak şunu net söyleyeyim: Saatin kendisi tek başına yağ aldırmaz, belirleyici olan gün toplamındaki kaloridir. Ancak geç saatte ağır veya şekerli yemek uyku kalitesini ve ertesi günkü su dengesini bozar. ${calNote} Gece gerçekten açlık hissedersen 1 küçük kase yoğurt, 1 bardak süt/kefir ya da salatalık-ceviz gibi hafif ve sindirimi kolay bir şey tercih et.`,
      oneriYemek: null,
      oneriler: null,
      eylem: null,
      quickChips: ['Hafif bir akşam öner', 'Bugünkü durumumu özetle', 'Tatlı krizi var'],
      isOfflineFallback: true,
    };
  }

  // Weight loss plateau / stuck scale
  if (
    lower.includes('kilo veremiyorum') ||
    lower.includes('kilo durdu') ||
    lower.includes('plato') ||
    lower.includes('tartı') ||
    lower.includes('tarti') ||
    lower.includes('neden kilo')
  ) {
    const minProt = Math.round(ctx.weightKg * 1.4);
    return {
      cevap: `Tartıdaki günlük oynamaların çoğu yağ değil su, glikojen ve tuz dengesinden gelir. ${ctx.weightKg} kg ağırlığın için günde yaklaşık ${minProt}–${Math.round(ctx.weightKg * 1.6)} g protein almak, ${ctx.waterTarget} bardak suyu yakalamak ve haftalık ortalamaya bakmak gerçek gidişatı gösterir. Kalorini BMR sınırının (${ctx.bmr} kcal) altına çekmeden adımlarını günde 1.500–2.000 adım artırmak platoyu kırmada çok etkilidir.`,
      oneriYemek: null,
      oneriler: null,
      eylem: null,
      quickChips: ['Bugünkü durumumu özetle', 'Akşama ne yapsam?', 'Akşama kadar su planı yap'],
      isOfflineFallback: true,
    };
  }

  // Bloating / edema / salt
  if (lower.includes('ödem') || lower.includes('odem') || lower.includes('şişkin') || lower.includes('siskin')) {
    const waterLeft = Math.max(0, ctx.waterTarget - ctx.waterGlasses);
    return {
      cevap: `Ödem ve şişkinliği azaltmanın en hızlı yolu suyu kısmak değil, aksine artırmaktır (${waterLeft > 0 ? `bugün ${waterLeft} bardak suyun daha var` : 'bugünkü su hedefin tam!'}). Dışarıdan gelen yüksek tuzu, paketli sosları 2-3 gün azaltıp maydanoz, salatalık, yeşil yapraklı sebze ve 25 dk yürüyüş eklersen vücut tuttuğu fazla suyu hızla bırakır.`,
      oneriYemek: null,
      oneriler: null,
      eylem: null,
      quickChips: ['Akşama kadar su planı yap', 'Bugünkü durumumu özetle'],
      isOfflineFallback: true,
    };
  }

  // Intermittent fasting / meal frequency
  if (
    lower.includes('aralıklı oruç') ||
    lower.includes('aralikli oruc') ||
    lower.includes('kaç öğün') ||
    lower.includes('kac ogun') ||
    lower.includes('öğün atla')
  ) {
    return {
      cevap: `Aralıklı oruç (örneğin 16:8) metabolik bir mucize değildir; yeme penceresini daraltarak günlük kaloriyi (${ctx.targetCalories} kcal) ve gereksiz atıştırmaları kontrol etmeyi kolaylaştırır. Günlük ${ctx.targetProtein} g proteinini 2 ya da 3 dengeli öğüne böldüğün sürece senin yaşam düzenine en kolay uyan saat planı en sağlıklı olanıdır.`,
      oneriYemek: null,
      oneriler: null,
      eylem: null,
      quickChips: ['Bugünkü durumumu özetle', 'Akşama ne yapsam?'],
      isOfflineFallback: true,
    };
  }

  // Protein / muscle / workout
  if (
    (lower.includes('protein') || lower.includes('spor') || lower.includes('kas') || lower.includes('antrenman')) &&
    !lower.includes('art') &&
    !lower.includes('yüksek protein')
  ) {
    const recMin = Math.round(ctx.weightKg * 1.4);
    const recMax = Math.round(ctx.weightKg * 1.8);
    return {
      cevap: `${ctx.weightKg} kg hedefin ve ${ctx.goal === 'gain' ? 'kas/kilo artışı' : ctx.goal === 'lose' ? 'yağ yakarken kas koruma' : 'kilo koruma'} planın için günde yaklaşık ${recMin}–${recMax} g protein idealdir; uygulamadaki hedefin ${ctx.targetProtein} g (bugün ${ctx.consumedProtein} g aldın, ${ctx.remainingProtein} g kaldı). Antrenmandan sonraki 1–2 saat içinde yumurta, tavuk, balık veya yoğurt-bakliyat ikilisiyle 25–35 g protein almak toparlanmayı hızlandırır.`,
      oneriYemek: null,
      oneriler: null,
      eylem: null,
      quickChips: ['Elimdekilerle yüksek protein', 'Bugünkü durumumu özetle'],
      isOfflineFallback: true,
    };
  }

  // Constant hunger / cravings / blood sugar
  if (
    lower.includes('hep acık') ||
    lower.includes('çok acık') ||
    lower.includes('doymuyorum') ||
    lower.includes('açlık kriz') ||
    lower.includes('kan şeker')
  ) {
    return {
      cevap: `Sık acıkmanın en yaygın sebebi öğünlerin sadece karbonhidrat ağırlıklı kalmasıdır. Tabağa mutlaka 25–30 g protein, bol lifli sebze ve 1 tatlı kaşığı sağlıklı yağ koyduğunda mide boşalması yavaşlar ve 4–5 saat tok kalırsın. Bir de açlık sandığımız sinyallerin önemli bir kısmı susuzluktan gelir; önce 1 büyük bardak su içip 10 dakika beklemek çok işe yarar.`,
      oneriYemek: null,
      oneriler: null,
      eylem: null,
      quickChips: ['Akşama ne yapsam?', 'Akşama kadar su planı yap', 'Tatlı krizi var'],
      isOfflineFallback: true,
    };
  }

  // Who are you / capabilities
  if (
    lower.includes('sen kimsin') ||
    lower.includes('ne yapabilirsin') ||
    lower.includes('neler yapıyorsun') ||
    lower.includes('yardımcı ol') ||
    lower.includes('hem şef hem diyetisyen')
  ) {
    return {
      cevap: `Ben senin hem Türk mutfağı şefin hem de bilimsel diyetisyeninim, ${ctx.userName}. İstersen "akşam 2 dilim börek yesem ne olur?" diye vücuduna ve hedefine etkisini analiz edebilir, "tavuk yerine nohut koysam?" gibi malzeme değişimlerini lezzet ve besin açısından kıyaslayabilir, elindekilerle tarif çıkarabilir ya da günlük beslenme planın üzerine konuşabiliriz.`,
      oneriYemek: null,
      oneriler: null,
      eylem: null,
      quickChips: ['Akşam pizza yesem ne olur?', 'Tavuk yerine nohut koysam?', 'Bugünkü durumumu özetle'],
      isOfflineFallback: true,
    };
  }

  return null;
}

function handleConversationalChat(
  userText: string,
  ctx: LiveChatContext
): StructuredChatResult | null {
  const lower = normalizeTr(userText);
  const name = ctx.userName && ctx.userName !== 'Kullanıcı' ? ctx.userName : 'dostum';

  // Greetings & how are you
  if (
    /^(merhaba|selam|slm|mrb|hey|hi|günaydın|gunaydin|iyi akşamlar|iyi aksamlar|iyi geceler|tünaydın|nasılsın|nasilsin|naber|ne haber)\b/.test(
      lower
    ) ||
    lower === 'merhaba şef' ||
    lower === 'selam şef'
  ) {
    const statusSnip =
      ctx.remainingCalories >= 0
        ? `Bugün hedefine göre ${ctx.remainingCalories} kcal alanın var`
        : `Bugün hedefinin +${Math.abs(ctx.remainingCalories)} kcal üstündesin ama sorun yok, dengeleriz`;
    return {
      cevap: `Merhaba ${name}! İyiyim, şef ve diyetisyen olarak mutfak ve beslenme planın için buradayım. ${statusSnip}. Aklında "şunu yesem ne olur?", bir malzeme değişimi ya da bugünkü öğünlerinle ilgili bir soru var mı?`,
      oneriYemek: null,
      oneriler: null,
      eylem: null,
      quickChips: ['Akşam pizza yesem ne olur?', 'Tavuk yerine nohut koysam?', 'Bugünkü durumumu özetle'],
      isOfflineFallback: true,
    };
  }

  // Pragmatic dietitian + chef response if user feels restricted on a diet (no emotional counseling)
  if (lower.includes('diyetten sıkıldım') || lower.includes('diyetten sikildim')) {
    const remainingText =
      ctx.remainingCalories >= 350
        ? `Şu an ${ctx.remainingCalories} kcal alanın varken sevdiğin bir yemeği kontrollü porsiyonla bugüne rahatça sığdırabiliriz.`
        : `Hedefini çok kasmadan sevdiğin lezzetleri daha hafif pişirme ve porsiyon dengesiyle uyarlayabiliriz.`;
    return {
      cevap: `Diyet katı kurallarla yürümek zorunda değil, ${name}. ${remainingText} Canının çektiği belirli bir yemek varsa yaz, porsiyonunu ve yanına gelecek dengeleyiciyi diyetisyen & şef gözüyle birlikte ayarlayalım.`,
      oneriYemek: null,
      oneriler: null,
      eylem: null,
      quickChips: ['Bugün pizza yemek istiyorum', 'Tatlı krizi var', 'Tavuk yerine nohut koysam?'],
      isOfflineFallback: true,
    };
  }

  // Explicit request to chat — stay in Chef + Dietitian domain
  if (
    lower.includes('sohbet ed') ||
    lower.includes('konuşalım') ||
    lower.includes('konusalim') ||
    lower.includes('sadece konuş')
  ) {
    return {
      cevap: `Tabii ${name}, illa elindeki malzemelerden tarif çıkarmak zorunda değiliz. Beslenme düzenin, merak ettiğin bir yiyeceğin etkisi, pişirme teknikleri ya da günlük makroların üzerine keyifle konuşabiliriz — nereden başlayalım?`,
      oneriYemek: null,
      oneriler: null,
      eylem: null,
      quickChips: ['Kilo vermem durdu gibi', 'Gece yemek zararlı mı?', 'Bugünkü durumumu özetle'],
      isOfflineFallback: true,
    };
  }

  // Thanks / short acknowledgements
  if (
    /^(teşekkür|tesekkur|sağ ol|sagol|eyvallah|harika|süper|super|güzel|guzel|tamam|olur|peki|anladım|anladim)/.test(
      lower
    ) &&
    lower.length <= 45
  ) {
    return {
      cevap: `Rica ederim ${name}! Aklına "şunu yesem ne olur?" ya da "bunun yerine şunu koysam nasıl olur?" gibi herhangi bir soru takılırsa hemen yaz, buradayım.`,
      oneriYemek: null,
      oneriler: null,
      eylem: null,
      quickChips: ['Akşam pizza yesem ne olur?', 'Tavuk yerine nohut koysam?', 'Bugünkü durumumu özetle'],
      isOfflineFallback: true,
    };
  }

  return null;
}

function extractTurkishQuantity(lower: string): number {
  if (lower.includes('bir buçuk') || lower.includes('bir bucuk')) return 1.5;
  if (lower.includes('iki buçuk') || lower.includes('iki bucuk')) return 2.5;
  if (lower.includes('yarım') || lower.includes('yarim')) return 0.5;
  const numMatch = lower.match(/(\d+(?:[.,]\d+)?)\s*(dilim|porsiyon|kase|adet|bardak|fincan|tabak)?/);
  if (numMatch) {
    const parsed = Number(numMatch[1].replace(',', '.'));
    if (Number.isFinite(parsed) && parsed > 0 && parsed <= 6) return parsed;
  }
  if (/\biki\b/.test(lower)) return 2;
  if (/\büç\b|\buc\b/.test(lower)) return 3;
  if (/\bdört\b|\bdort\b/.test(lower)) return 4;
  return 1;
}

function findLastChefTurn(history: ChatHistoryTurn[]): {
  meal: ChatMealPreview | null;
  suggestions: ChatRecipeSuggestion[] | null;
} {
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const turn = history[i];
    if (turn.role !== 'chef') continue;
    if (turn.mealSuggestion) {
      return { meal: turn.mealSuggestion, suggestions: turn.suggestions ?? null };
    }
    if (turn.suggestions && turn.suggestions.length > 0) {
      return { meal: null, suggestions: turn.suggestions };
    }
  }
  return { meal: null, suggestions: null };
}

function isEntrySafeForAllergies(entry: LocalFoodEntry, allergies: string[]): boolean {
  if (!allergies || allergies.length === 0) return true;
  const fullText = [entry.meal.name, ...(entry.ingredients ?? [])].join(' ');
  return !containsAllergen(fullText, allergies);
}

/**
 * Smart Local / Offline AI Responder (Chef + Dietitian):
 * Runs when network is offline or Gemini endpoint is unreachable/rate-limited.
 * Handles casual chat, hypothetical food impact ("şunu yesem ne olur"),
 * culinary+nutritional ingredient swaps ("şunun yerine şunu koysam"),
 * dietitian Q&A, pantry recipes, shopping lists, logging, and multi-turn revisions.
 */
export function buildLocalChatFallback(
  userText: string,
  ctx: LiveChatContext,
  history: ChatHistoryTurn[] = []
): StructuredChatResult {
  const lower = normalizeTr(userText);
  const allergies = ctx.allergies ?? [];
  const currentHour = ctx.currentHour ?? new Date().getHours();
  const activePeriod = defaultPeriodByHour(currentHour);
  const isOverCal = ctx.remainingCalories < 0;
  const overCalAmount = Math.abs(Math.min(0, ctx.remainingCalories));

  const safety: ActionSafetyContext = {
    bmr: ctx.bmr,
    autoTargetBlocked: ctx.autoTargetBlocked,
    currentCaloriesTarget: ctx.targetCalories,
    currentWaterTarget: ctx.waterTarget,
    currentMonthlyBudgetTry: ctx.monthlyBudgetTry,
  };

  // 1) Setting change intents: water target
  const waterMatch = lower.match(/su(?:\s+hedefi(?:mi)?)?.*?(\d+)\s*(bardak|ml|lt|litre)?/);
  if (
    waterMatch &&
    (lower.includes('hedef') || lower.includes('yap') || lower.includes('çıkar') || lower.includes('güncelle'))
  ) {
    let val = Number(waterMatch[1]);
    const unit = waterMatch[2] ?? '';
    if (unit === 'lt' || unit === 'litre') val = val * 4;
    const action = validateChatAction(
      {
        tur: 'update_water_target',
        alan: 'waterTargetGlasses',
        deger: val,
        neden: 'Günlük su hedefini isteğine göre güncelliyorum.',
      },
      safety
    );
    return {
      cevap: `Günlük su hedefini ${action?.value ?? val} bardak olacak şekilde hazırladım. Aşağıdan onayladığında hemen güncellenir.`,
      oneriYemek: null,
      eylem: action,
      quickChips: ['Akşama kadar su planı yap', 'Bugünkü durumumu özetle'],
      isOfflineFallback: true,
    };
  }

  // 2) Setting change intents: calorie target
  const calMatch = lower.match(/kalori(?:\s+hedefi(?:mi)?)?.*?(\d{3,4})/);
  if (
    calMatch &&
    (lower.includes('hedef') || lower.includes('yap') || lower.includes('çek') || lower.includes('güncelle'))
  ) {
    const requested = Number(calMatch[1]);
    const action = validateChatAction(
      {
        tur: 'update_calorie_target',
        alan: 'calories',
        deger: requested,
        neden: 'Günlük kalori hedefini istediğin sınıra göre hazırladım.',
      },
      safety
    );
    const reply = action?.blocked
      ? action.reason
      : action?.warning
        ? `Kalori hedefini BMR sınırının (${ctx.bmr} kcal) altına indirmeden ${action.value} kcal olarak hazırladım. Onaylarsan uygulayabilirim.`
        : `Günlük kalori hedefini ${action?.value ?? requested} kcal olarak hazırladım. Onayladığında hemen aktif olur.`;
    return {
      cevap: reply,
      oneriYemek: null,
      eylem: action,
      quickChips: ['Bugünkü durumumu özetle', 'Akşama ne yapsam?'],
      isOfflineFallback: true,
    };
  }

  // 3) Setting change intents: budget
  const budgetMatch = lower.match(/bütçe(?:mi|yi)?.*?(\d[\d.,]*)/);
  if (
    budgetMatch &&
    (lower.includes('yap') || lower.includes('güncelle') || lower.includes('belirle') || lower.includes('tl') || lower.includes('₺'))
  ) {
    const digits = Number(budgetMatch[1].replace(/[.,]/g, ''));
    const action = validateChatAction(
      {
        tur: 'update_budget',
        alan: 'monthlyBudgetTry',
        deger: digits,
        neden: 'Aylık mutfak bütçeni isteğine göre hazırladım.',
      },
      safety
    );
    return {
      cevap: `Aylık mutfak bütçeni ${Number(action?.value ?? digits).toLocaleString('tr-TR')} ₺ olarak hazırladım. Onayladığında bütçe takibin buna göre hesaplanır.`,
      oneriYemek: null,
      eylem: action,
      quickChips: ['Bu hafta ne alayım?', '100 ₺ altı'],
      isOfflineFallback: true,
    };
  }

  // 3a) Multi-turn "bunu yedim" / "ilkini yedim" referring to previous suggestion
  const lastTurn = findLastChefTurn(history);
  if (
    (lastTurn.meal || (lastTurn.suggestions && lastTurn.suggestions.length > 0)) &&
    (lower.includes('bunu yedim') ||
      lower.includes('ilkini yedim') ||
      lower.includes('ikincisini yedim') ||
      lower.includes('üçüncüsünü yedim') ||
      lower === 'yedim')
  ) {
    let chosenMeal: ChatMealPreview | null = lastTurn.meal;
    if (!chosenMeal && lastTurn.suggestions && lastTurn.suggestions.length > 0) {
      const idx = lower.includes('ikinci') ? 1 : lower.includes('üçüncü') ? 2 : 0;
      const sug = lastTurn.suggestions[Math.min(idx, lastTurn.suggestions.length - 1)];
      chosenMeal = {
        name: sug.name,
        portionLabel: '1 porsiyon',
        amount: 1,
        unit: 'porsiyon',
        calories: sug.calories,
        protein: sug.protein,
        carbs: sug.carbs,
        fat: sug.fat,
        fiber: 4,
        sugar: 4,
        salt: 1.2,
        costTry: sug.estimatedCostTry,
        period: activePeriod,
        source: 'ev',
      };
    }
    if (chosenMeal) {
      const action = validateChatAction(
        {
          tur: 'add_meal',
          alan: 'ogun',
          neden: 'Az önce konuştuğumuz öneriyi günlüğüne ekliyorum.',
          yemek: chosenMeal,
        },
        safety
      );
      return {
        cevap: `${chosenMeal.name} (${chosenMeal.calories} kcal, ${chosenMeal.protein} g protein) kaydını hazırladım. Ekle dediğinde hemen bugüne işlenir.`,
        oneriYemek: null,
        eylem: action,
        quickChips: ['Bugünkü durumumu özetle', 'Su hedefimi kontrol et'],
        isOfflineFallback: true,
      };
    }
  }

  // 3a-2) Multi-turn Follow-up Revisions ("daha ucuz", "fırınsız", "protein artsın", "daha hafif", "daha hızlı", "yarım porsiyon")
  const wantsCheaper = lower.includes('daha ucuz') || lower.includes('maliyeti düş') || lower.includes('maliyet düş');
  const wantsNoOven = lower.includes('fırınsız') || lower.includes('firinsiz') || lower.includes('fırın yok') || lower.includes('tavada olsun');
  const wantsMoreProtein = lower.includes('protein art') || lower.includes('daha fazla protein') || lower.includes('proteini yükselt') || lower.includes('yüksek protein');
  const wantsLighter = lower.includes('daha hafif') || lower.includes('az kalorili') || lower.includes('kalorisi düş') || lower.includes('yarım porsiyon');
  const wantsFaster = lower.includes('daha hızlı') || lower.includes('daha hizli') || lower.includes('10 dk') || lower.includes('pratik olsun');

  const isRevisionFollowUp =
    (wantsCheaper || wantsNoOven || wantsMoreProtein || wantsLighter || wantsFaster) &&
    (lastTurn.meal !== null || (lastTurn.suggestions !== null && lastTurn.suggestions.length > 0)) &&
    !lower.includes('elimdekiler') &&
    !lower.includes('ne pişirsem');

  if (isRevisionFollowUp) {
    const baseMeal: ChatMealPreview = lastTurn.meal
      ? { ...lastTurn.meal }
      : {
          name: lastTurn.suggestions![0].name,
          portionLabel: '1 porsiyon',
          amount: 1,
          unit: 'porsiyon',
          calories: lastTurn.suggestions![0].calories,
          protein: lastTurn.suggestions![0].protein,
          carbs: lastTurn.suggestions![0].carbs,
          fat: lastTurn.suggestions![0].fat,
          fiber: 4,
          sugar: 4,
          salt: 1.1,
          costTry: lastTurn.suggestions![0].estimatedCostTry,
          period: activePeriod,
          source: 'ev',
        };

    const notes: string[] = [];
    let revised: ChatMealPreview = { ...baseMeal };

    if (wantsLighter) {
      const mult = lower.includes('yarım') ? 0.5 : 0.75;
      revised = scaleChatMealPreview(revised, mult);
      revised.name = `${baseMeal.name} (hafif porsiyon)`;
      notes.push(`kaloriyi ${revised.calories} kcal seviyesine çektim`);
    }
    if (wantsCheaper) {
      revised = {
        ...revised,
        name: revised.name.includes('ekonomik') ? revised.name : `${revised.name} (ekonomik)`,
        costTry: Math.max(32, Math.min(75, Math.round(revised.costTry * 0.65))),
        source: 'ev',
      };
      notes.push(`maliyeti yaklaşık ${revised.costTry} ₺ civarına indirdim`);
    }
    if (wantsNoOven) {
      revised = {
        ...revised,
        name: revised.name.replace(/fırın(?:da|\/tava)?/gi, 'Tavada').trim(),
      };
      if (!normalizeTr(revised.name).includes('tava')) {
        revised.name = `Tavada ${revised.name}`;
      }
      notes.push('tamamen tavada ve fırınsız hazırlanan sürüme çevirdim');
    }
    if (wantsMoreProtein) {
      const booster = !containsAllergen('Tavuk göğsü', allergies)
        ? { label: '+80 g tavuk göğsü', p: 20, kcal: 115, cost: 22 }
        : !containsAllergen('Yumurta', allergies)
          ? { label: '+2 yumurta akı', p: 14, kcal: 70, cost: 14 }
          : !containsAllergen('Kırmızı mercimek', allergies)
            ? { label: '+yarım kase mercimek', p: 12, kcal: 110, cost: 12 }
            : { label: '+ek protein porsiyonu', p: 15, kcal: 100, cost: 18 };
      revised = {
        ...revised,
        name: `${revised.name} (${booster.label})`,
        protein: revised.protein + booster.p,
        calories: revised.calories + booster.kcal,
        costTry: revised.costTry + booster.cost,
      };
      notes.push(`proteini ${revised.protein} g seviyesine çıkardım (${booster.label})`);
    }
    if (wantsFaster) {
      revised = {
        ...revised,
        name: revised.name.includes('10 dk') ? revised.name : `10 dk ${revised.name}`,
      };
      notes.push('10–12 dakikada pişen hızlı sürüme uyarladım');
    }

    return {
      cevap: `Önceki öneriyi güncelledim: ${notes.join(', ')}. Yeni hali ~${revised.calories} kcal, ${revised.protein} g protein ve ~${revised.costTry} ₺ maliyetli.`,
      oneriYemek: revised,
      eylem: null,
      quickChips: ['Bunu yedim', 'Daha hafif olsun', 'Eksikleri listeye ekle'],
      isOfflineFallback: true,
    };
  }

  // 3b) Daily Status / Analysis / Overshoot Coaching
  if (
    lower.includes('durum') ||
    lower.includes('özet') ||
    lower.includes('ozet') ||
    lower.includes('nasıl gidiyor') ||
    lower.includes('nasil gidiyor') ||
    lower.includes('kaç kalori kaldı') ||
    lower.includes('ne kadar kaldı') ||
    lower.includes('fazla yedim') ||
    lower.includes('hedefi aştım')
  ) {
    const waterGap = Math.max(0, ctx.waterTarget - ctx.waterGlasses);
    const calLine = isOverCal
      ? `Kaloride hedefinin +${overCalAmount} kcal üstündesin (${ctx.consumedCalories}/${ctx.targetCalories} kcal) — sorun değil, akşamı hafif tutup yarın dengeleriz.`
      : `Bugün ${ctx.remainingCalories} kcal hakkın kaldı (${ctx.consumedCalories}/${ctx.targetCalories} kcal).`;
    const proteinLine =
      ctx.remainingProtein > 15
        ? `Proteinde ${ctx.remainingProtein} g açık var.`
        : 'Protein hedefin gayet iyi durumda.';
    const waterLine =
      waterGap > 0
        ? `Suda ${ctx.waterGlasses}/${ctx.waterTarget} bardaktasın (${waterGap} bardak kaldı).`
        : 'Su hedefini tamamladın!';
    const budgetLine = `Bütçende günlük ~${ctx.dailySpendableTry} ₺ alan görünüyor.`;

    const chips = isOverCal
      ? ['Hafif bir akşam öner', 'Akşama kadar su planı yap', 'Yarın için alışveriş listesi']
      : ctx.remainingProtein >= 25
        ? ['Elimdekilerle yüksek protein', '100 ₺ altı', 'Akşama kadar su planı yap']
        : ['Akşama ne yapsam?', 'Elimdekilerle ne pişirsem?', 'Bu hafta ne alayım?'];

    return {
      cevap: `${calLine} ${proteinLine} ${waterLine} ${budgetLine}`,
      oneriYemek: null,
      eylem: null,
      quickChips: chips,
      isOfflineFallback: true,
    };
  }

  // 3b-2) Ingredient / Meal Substitution Q&A ("Tavuk yerine nohut koysam?", "Pirinç yerine bulgur?")
  const swapReply = analyzeIngredientSubstitution(userText, ctx);
  if (swapReply) return swapReply;

  // 3b-3) Hypothetical Food Impact Q&A ("Akşam 2 dilim börek yesem ne olur?", "Pizza yesem nolur?")
  const hypotheticalReply = analyzeHypotheticalMealImpact(userText, ctx, activePeriod);
  if (hypotheticalReply) return hypotheticalReply;

  // 3b-4) General Dietitian & Nutrition Science Q&A
  const dietitianReply = answerDietitianQuestion(userText, ctx);
  if (dietitianReply) return dietitianReply;

  // 3b-5) Conversational Chat, Greetings & Emotional Support
  const conversationalReply = handleConversationalChat(userText, ctx);
  if (conversationalReply) return conversationalReply;

  // 3c) Hydration & Nutrition Q&A
  if (lower.includes('su plan') || (lower.includes('su') && (lower.includes('nasıl') || lower.includes('kaldı')))) {
    const waterGap = Math.max(0, ctx.waterTarget - ctx.waterGlasses);
    if (waterGap === 0) {
      return {
        cevap: `Harika, bugün ${ctx.waterGlasses}/${ctx.waterTarget} bardakla su hedefini zaten yakaladın. Akşam susadıkça küçük yudumlarla devam etmen yeterli.`,
        oneriYemek: null,
        eylem: null,
        quickChips: ['Bugünkü durumumu özetle', 'Su hedefimi 10 bardak yap'],
        isOfflineFallback: true,
      };
    }
    const remainingHours = Math.max(2, 22 - currentHour);
    const intervalMin = Math.max(30, Math.round((remainingHours * 60) / waterGap));
    return {
      cevap: `Bugün ${waterGap} bardak su kaldı (${ctx.waterGlasses}/${ctx.waterTarget}). Saat 22:00'ye kadar yaklaşık her ${intervalMin} dakikada 1 bardak içersen hedefi zorlanmadan tamamlarsın; özellikle yemeklerden 15 dk önce 1 bardak çok işe yarar.`,
      oneriYemek: null,
      eylem: null,
      quickChips: ['Çay/kahve su yerine geçer mi?', 'Bugünkü durumumu özetle'],
      isOfflineFallback: true,
    };
  }

  if (lower.includes('çay') && (lower.includes('su') || lower.includes('yerine'))) {
    return {
      cevap: `Şekersiz çay ve filtre kahve sıvı alımına kısmen katkı sağlar ama kafein idrar çıkışını artırdığı için saf suyun yerini birebir tutmaz. Pratik kural: içtiğin her fincan kahvenin yanına 1 bardak su eklersen ${ctx.waterTarget} bardak hedefin çok rahat oturur.`,
      oneriYemek: null,
      eylem: null,
      quickChips: ['Akşama kadar su planı yap', 'Bugünkü durumumu özetle'],
      isOfflineFallback: true,
    };
  }

  // 3d) Weekly shopping plan ("Bu hafta ne alayım?") — allergy-safe & pantry-aware
  if (
    lower.includes('ne alay') ||
    lower.includes('hafta al') ||
    lower.includes('haftalık alışveriş') ||
    lower.includes('haftalik alisveris') ||
    lower.includes('alışveriş plan') ||
    lower.includes('alisveris plan') ||
    lower.includes('alışveriş listesi')
  ) {
    const pantryAsItems: PantryItem[] = ctx.pantryItems.map((p, i) => ({
      id: `ctx-p-${i}`,
      name: p.name,
      qtyLabel: p.qtyLabel,
      priceTry: p.priceTry,
      addedDate: ctx.selectedDate,
    }));

    const weeklyCandidates: Array<{
      name: string;
      amount: string;
      estimatedPriceTry: number;
    }> = [
      { name: 'Tavuk göğsü', amount: '1 kg', estimatedPriceTry: 240 },
      { name: 'Gezen yumurta', amount: '15 adet', estimatedPriceTry: 130 },
      { name: 'Süzme yoğurt', amount: '900 g', estimatedPriceTry: 155 },
      { name: 'Kırmızı mercimek', amount: '1 kg', estimatedPriceTry: 68 },
      { name: 'Nohut', amount: '1 kg', estimatedPriceTry: 74 },
      { name: 'Yulaf ezmesi', amount: '500 g', estimatedPriceTry: 55 },
      { name: 'Domates', amount: '1,5 kg', estimatedPriceTry: 85 },
      { name: 'Yeşil biber', amount: '500 g', estimatedPriceTry: 48 },
      { name: 'Ispanak ve roka', amount: '2 bağ', estimatedPriceTry: 65 },
      { name: 'Elma ve muz', amount: '1,5 kg', estimatedPriceTry: 115 },
      { name: 'Bulgur', amount: '1 kg', estimatedPriceTry: 52 },
      { name: 'Pirinç', amount: '1 kg', estimatedPriceTry: 72 },
      { name: 'Zeytinyağı', amount: '500 ml', estimatedPriceTry: 210 },
    ].filter((c) => !containsAllergen(c.name, allergies));

    const missingNames = new Set(
      filterMissingFromPantry(
        weeklyCandidates.map((c) => c.name),
        pantryAsItems
      )
    );
    const chosen = weeklyCandidates
      .filter((c) => missingNames.has(c.name))
      .slice(0, 6);
    const finalList: ChatShoppingItem[] = (
      chosen.length >= 3 ? chosen : weeklyCandidates.slice(0, 5)
    ).map((c) => ({
      name: c.name,
      amount: c.amount,
      category: inferPantryCategory(c.name),
      estimatedPriceTry: c.estimatedPriceTry,
    }));

    const estTotal = finalList.reduce((sum, i) => sum + i.estimatedPriceTry, 0);
    const allergyNote =
      allergies.length > 0 ? ` (${allergies.join(', ')} içermeyen ürünler seçildi)` : '';
    return {
      cevap: `Kalan ${ctx.remainingBudgetTry.toLocaleString('tr-TR')} ₺ bütçene ve hedefine göre dolabındaki eksikleri seçtim${allergyNote}. Toplam tahmini ~${estTotal.toLocaleString('tr-TR')} ₺ tutar; tek dokunuşla listene aktarabilirsin.`,
      oneriYemek: null,
      oneriler: null,
      alisverisListesi: finalList,
      eylem: null,
      quickChips: ['Elimdekilerle ne pişirsem?', '100 ₺ altı'],
      isOfflineFallback: true,
    };
  }

  // 3e) Direct "listeye ekle ..." intent
  if (lower.includes('listeye ekle') || lower.includes('alışveriş listesine')) {
    const cleaned = userText
      .replace(/alışveriş\s+listesine\s+ekle/gi, '')
      .replace(/listeye\s+ekle/gi, '')
      .replace(/bunu\s+/gi, '')
      .replace(/eksikleri\s+/gi, '')
      .trim();
    const parsedDrafts = parseLocalPantryText(cleaned || 'Roka, Limon');
    const shoppingItems: ChatShoppingItem[] = parsedDrafts.map((d) => ({
      name: d.name,
      amount: d.qtyLabel,
      category: d.category,
      estimatedPriceTry: d.estimatedPriceTry,
    }));
    const action = validateChatAction(
      {
        tur: 'add_shopping_items',
        alan: 'shoppingList',
        neden: 'Alışveriş listene eklemek üzere hazırladım.',
        urunler: shoppingItems,
      },
      safety
    );
    return {
      cevap: `${shoppingItems.map((i) => i.name).join(', ')} ürünlerini alışveriş listen için hazırladım. Onayladığında hemen eklenir.`,
      oneriYemek: null,
      oneriler: null,
      alisverisListesi: null,
      eylem: action,
      quickChips: ['Bu hafta ne alayım?', 'Elimdekilerle ne pişirsem?'],
      isOfflineFallback: true,
    };
  }

  // 3f) "Elimdekilerle ne pişirsem?" -> 3 structured pantry-aware, allergy-safe recipes!
  if (
    lower.includes('elimdekiler') ||
    lower.includes('dolaptakiler') ||
    lower.includes('ne pişirsem') ||
    lower.includes('ne pisirsem') ||
    lower.includes('kiler')
  ) {
    const pantryAsItems: PantryItem[] = ctx.pantryItems.map((p, i) => ({
      id: `ctx-p-${i}`,
      name: p.name,
      qtyLabel: p.qtyLabel,
      priceTry: p.priceTry,
      addedDate: ctx.selectedDate,
    }));

    const now = Date.now();
    const templates: Array<{
      name: string;
      prepMinutes: number;
      calories: number;
      protein: number;
      carbs: number;
      fat: number;
      estimatedCostTry: number;
      ingredients: string[];
      steps: string[];
    }> = [
      {
        name: 'Tavada Baharatlı Tavuk ve Biber Sote',
        prepMinutes: 16,
        calories: 395,
        protein: 45,
        carbs: 12,
        fat: 18,
        estimatedCostTry: 72,
        ingredients: ['Tavuk göğsü', 'Yeşil biber', 'Domates', 'Zeytinyağı'],
        steps: [
          'Tavuk göğsünü ince şeritler halinde doğra, kekik, pul biber ve karabiberle harmanla.',
          'Kızgın tavada 6 dakika yüksek ateşte mühürle, doğranmış biber ve domatesi ekleyip 5 dakika daha sotele.',
          'Limon ve yeşillikle sıcak servis et.',
        ],
      },
      {
        name: 'Tavada Yoğurt Soslu Baharatlı Tavuk',
        prepMinutes: 18,
        calories: 435,
        protein: 48,
        carbs: 14,
        fat: 20,
        estimatedCostTry: 78,
        ingredients: ['Tavuk göğsü', 'Süzme yoğurt', 'Yeşil biber', 'Domates'],
        steps: [
          'Tavuk göğsünü ince şeritler halinde doğra, kekik ve karabiberle harmanla.',
          'Kızgın tavada 6 dakika yüksek ateşte mühürle, biber ve domatesi ekleyip 5 dakika daha sotele.',
          'Sarımsaklı süzme yoğurtla birlikte sıcak servis et.',
        ],
      },
      {
        name: 'Sebzeli Peynirli Tava Omlet',
        prepMinutes: 12,
        calories: 350,
        protein: 26,
        carbs: 14,
        fat: 21,
        estimatedCostTry: 46,
        ingredients: ['Yumurta', 'Beyaz peynir', 'Domates', 'Yeşil biber'],
        steps: [
          'Biber ve domatesi 1 tatlı kaşığı zeytinyağında 3 dakika yumuşat.',
          '3 yumurtayı çırpıp tavaya dök, üzerine ufalanmış beyaz peynir serpiştir.',
          'Kapağı kapalı şekilde kısık ateşte 4 dakika pişirip servis et.',
        ],
      },
      {
        name: 'Zeytinyağlı Kırmızı Mercimek Çorbası ve Yeşillik',
        prepMinutes: 22,
        calories: 310,
        protein: 18,
        carbs: 46,
        fat: 7,
        estimatedCostTry: 36,
        ingredients: ['Kırmızı mercimek', 'Soğan', 'Domates', 'Limon'],
        steps: [
          'Soğanı 1 tatlı kaşığı zeytinyağında yumuşat, yıkanmış kırmızı mercimek ve kimyonu ekle.',
          'Üzerini geçecek sıcak suyla 18 dakika haşlayıp blenderdan geçir.',
          'Bol limon ve taze yeşillikle servis et.',
        ],
      },
      {
        name: 'Kırmızı Mercimek Çorbası ve Yoğurtlu Yumurta',
        prepMinutes: 25,
        calories: 395,
        protein: 25,
        carbs: 44,
        fat: 12,
        estimatedCostTry: 52,
        ingredients: ['Kırmızı mercimek', 'Yumurta', 'Süzme yoğurt', 'Tam buğday ekmeği'],
        steps: [
          'Kırmızı mercimeği soğan ve kimyonla 18 dakika haşlayıp blenderdan geçir.',
          'Yumurtayı haşlayıp veya poşe pişirip süzme yoğurt üzerine al.',
          'Sıcak çorba ve 1 dilim tam buğday ekmeğiyle servis et.',
        ],
      },
      {
        name: 'Zeytinyağlı Nohutlu Sebze Tavası',
        prepMinutes: 15,
        calories: 345,
        protein: 15,
        carbs: 44,
        fat: 12,
        estimatedCostTry: 42,
        ingredients: ['Nohut', 'Domates', 'Yeşil biber', 'Zeytinyağı'],
        steps: [
          'Biber ve domatesi tavada 1 yemek kaşığı zeytinyağı ve kimyonla sotele.',
          'Haşlanmış nohutu ekleyip 6 dakika harmanlayarak pişir.',
          'Üzerine taze maydanoz ve limon sıkıp servis et.',
        ],
      },
      {
        name: 'Tavada Sebzeli Menemen (Sütsüz)',
        prepMinutes: 12,
        calories: 310,
        protein: 18,
        carbs: 14,
        fat: 20,
        estimatedCostTry: 38,
        ingredients: ['Yumurta', 'Domates', 'Yeşil biber', 'Zeytinyağı'],
        steps: [
          'İnce doğranmış yeşil biberi zeytinyağında 3 dakika kavur.',
          'Küp domatesleri ekleyip suyunu çekene kadar pişir, ardından 3 yumurtayı kırıp karıştır.',
          'Kısık ateşte 2 dakika pişirip sıcak servis et.',
        ],
      },
      {
        name: 'Süzme Yoğurtlu ve Peynirli Protein Kasesi',
        prepMinutes: 10,
        calories: 320,
        protein: 24,
        carbs: 28,
        fat: 12,
        estimatedCostTry: 44,
        ingredients: ['Süzme yoğurt', 'Domates', 'Salatalık', 'Tam buğday ekmeği'],
        steps: [
          'Süzme yoğurdu hafif zeytinyağı ve nane ile çırpıp kaseye al.',
          'Doğranmış domates ve salatalığı ekleyip kızarmış tam buğday ekmeğiyle servis et.',
        ],
      },
    ];

    const safeTemplates = templates.filter(
      (tpl) => !containsAllergen([tpl.name, ...tpl.ingredients].join(' '), allergies)
    );
    const pool = safeTemplates.length >= 3 ? safeTemplates : templates;

    const ranked: ChatRecipeSuggestion[] = pool
      .map((tpl, idx) => {
        const missing = filterMissingFromPantry(tpl.ingredients, pantryAsItems);
        const proteinBonus =
          ctx.remainingProtein >= 30 || wantsMoreProtein ? tpl.protein * 0.6 : 0;
        const budgetBonus = wantsCheaper || lower.includes('100') ? (100 - tpl.estimatedCostTry) * 0.4 : 0;
        const lightBonus = isOverCal || wantsLighter ? (500 - tpl.calories) * 0.2 : 0;
        const score =
          (tpl.ingredients.length - missing.length) * 22 +
          proteinBonus +
          budgetBonus +
          lightBonus;
        return {
          score,
          item: {
            id: `pantry-sug-${now}-${idx}`,
            name: tpl.name,
            prepMinutes: tpl.prepMinutes,
            calories: tpl.calories,
            protein: tpl.protein,
            carbs: tpl.carbs,
            fat: tpl.fat,
            estimatedCostTry: tpl.estimatedCostTry,
            ingredients: tpl.ingredients,
            missingIngredients: missing,
            steps: tpl.steps,
          },
        };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map((entry) => entry.item);

    const calContext = isOverCal
      ? `hedefini +${overCalAmount} kcal geçtiğin için daha hafif`
      : `kalan ${ctx.remainingCalories} kcal ve ${ctx.remainingProtein} g proteinine uygun`;
    const pantryLead =
      ctx.pantryItems.length > 0
        ? `Dolabındaki ${ctx.pantryItems.length} malzemeye ve ${calContext} 3 pratik seçenek çıkardım.`
        : `Dolabın şu an boş görünüyor; ${calContext} 3 pratik ev yemeği önerdim, eksiklerini tek tıkla listeye atabilirsin.`;

    return {
      cevap: pantryLead,
      oneriYemek: null,
      oneriler: ranked,
      alisverisListesi: null,
      eylem: null,
      quickChips: ['Daha ucuz olsun', 'Protein artsın', 'Fırınsız olsun'],
      isOfflineFallback: true,
    };
  }

  // 4) Meal logging intent ("2 lahmacun yedim", "1 latte içtim", "yarım porsiyon mantı yedim")
  const isLogging =
    lower.includes('yedim') ||
    lower.includes('yiyorum') ||
    lower.includes('içtim') ||
    lower.includes('ictim') ||
    (lower.includes('ekle') && !lower.includes('listeye'));
  if (isLogging && !lower.includes('istiyorum') && !lower.includes('fazla yedim')) {
    const qty = extractTurkishQuantity(lower);
    const matched =
      LOCAL_FOOD_DICTIONARY.find((entry) =>
        entry.keywords.some((kw) => lower.includes(kw))
      ) ?? LOCAL_FOOD_DICTIONARY.find((e) => e.keywords.includes('tavuk'))!;
    const scaled = scaleChatMealPreview(matched.meal, qty);
    const action = validateChatAction(
      {
        tur: 'add_meal',
        alan: 'ogun',
        neden: 'Günlüğüne eklemek üzere hazırlandı.',
        yemek: scaled,
      },
      safety
    );
    const afterRemaining = ctx.remainingCalories - scaled.calories;
    const balanceHint =
      afterRemaining < 0
        ? ` Eklediğinde günlük hedefin +${Math.abs(afterRemaining)} kcal üstüne çıkar; akşamı hafif tutarak rahatça dengeleriz.`
        : ` Eklediğinde bugün ${afterRemaining} kcal hakkın kalır.`;

    return {
      cevap: `${scaled.name} (${scaled.portionLabel}) kaydını hazırladım: ~${scaled.calories} kcal, ${scaled.protein} g protein.${balanceHint}`,
      oneriYemek: null,
      eylem: action,
      quickChips: ['Bugünkü durumumu özetle', 'Akşama ne yapsam?'],
      isOfflineFallback: true,
    };
  }

  // 5) Specific Cravings — pizza, lahmacun, hamburger, döner, iskender (guilt-free portion math!)
  const cravingKeywords: Array<{ keys: string[]; dictKey: string; unitWord: string }> = [
    { keys: ['pizza'], dictKey: 'pizza', unitWord: 'dilim' },
    { keys: ['lahmacun'], dictKey: 'lahmacun', unitWord: 'adet' },
    { keys: ['hamburger', 'burger'], dictKey: 'hamburger', unitWord: 'adet' },
    { keys: ['döner', 'doner', 'dürüm', 'durum'], dictKey: 'döner', unitWord: 'porsiyon' },
    { keys: ['iskender'], dictKey: 'iskender', unitWord: 'porsiyon' },
  ];
  const matchedCraving = cravingKeywords.find((c) =>
    c.keys.some((k) => lower.includes(k))
  );
  if (matchedCraving) {
    const entry = LOCAL_FOOD_DICTIONARY.find((e) =>
      e.keywords.includes(matchedCraving.dictKey)
    )!;
    const unitKcal = entry.meal.calories;
    const maxUnits =
      matchedCraving.dictKey === 'pizza' || matchedCraving.dictKey === 'lahmacun' ? 3 : 1;
    const fitting = isOverCal
      ? matchedCraving.dictKey === 'pizza' || matchedCraving.dictKey === 'lahmacun'
        ? 1
        : 0.5
      : Math.max(
          maxUnits === 1 ? 0.5 : 1,
          Math.min(maxUnits, Math.floor(ctx.remainingCalories / unitKcal) || (maxUnits === 1 ? 0.5 : 1))
        );
    const suggestion = scaleChatMealPreview(entry.meal, fitting);
    const sidePairing = containsAllergen('Yoğurt', allergies)
      ? 'bol limonlu yeşil salata'
      : 'yeşil salata ve ayran ya da yoğurt';
    const advice = isOverCal
      ? `Bugün hedefini +${overCalAmount} kcal geçtin ama yasak yok: ${suggestion.portionLabel} ${entry.meal.name.toLocaleLowerCase('tr-TR')} (~${suggestion.calories} kcal) keyfini çıkarıp yanına ${sidePairing} eklersen yarın rahatça dengeleriz.`
      : ctx.remainingCalories >= unitKcal * fitting
        ? `Bugün ${ctx.remainingCalories} kcal hakkın var; ${suggestion.portionLabel} ${entry.meal.name.toLocaleLowerCase('tr-TR')} (~${suggestion.calories} kcal) rahatça sığar. Yanına ${sidePairing} eklersen hem daha tok kalırsın hem kalan ${ctx.remainingProtein} g proteinine destek olur.`
        : `Bugün ${ctx.remainingCalories} kcal kalmış; ${suggestion.portionLabel} (~${suggestion.calories} kcal) ile isteğini karşılayıp yanına ${sidePairing} eklemek günü dengede tutar.`;

    return {
      cevap: advice,
      oneriYemek: suggestion,
      eylem: null,
      quickChips: ['Yarım porsiyon olsun', 'Daha ucuz olsun', 'Bunu yedim'],
      isOfflineFallback: true,
    };
  }

  // 6) Sweet craving (allergy-safe!)
  if (
    lower.includes('tatlı') ||
    lower.includes('tatli') ||
    lower.includes('kriz') ||
    lower.includes('çikolata') ||
    lower.includes('cikolata') ||
    lower.includes('baklava')
  ) {
    const dairyOk = !containsAllergen('Süzme yoğurt', allergies);
    const sweet: ChatMealPreview = dairyOk
      ? {
          name: 'Süzme yoğurt, tarçınlı elma ve 1 kare bitter',
          portionLabel: '1 kase',
          amount: 1,
          unit: 'kase',
          calories: 215,
          protein: 13,
          carbs: 24,
          fat: 7,
          fiber: 4,
          sugar: 15,
          salt: 0.2,
          costTry: 32,
          period: 'ara_ogun',
          source: 'ev',
        }
      : LOCAL_FOOD_DICTIONARY.find((e) => e.keywords.includes('tatlı'))!.meal;

    return {
      cevap: `Tatlı isteği çok normal; ${isOverCal ? 'yasak koymadan en hafif şekilde' : `${ctx.remainingCalories} kcal kalanla`} dengeleyebiliriz. ${sweet.name} (~${sweet.calories} kcal, ${sweet.protein} g protein) hem isteğini bastırır hem kan şekerini dengede tutar.`,
      oneriYemek: sweet,
      eylem: null,
      quickChips: ['Bunu yedim', 'Daha hafif olsun', 'Akşama ne yapsam?'],
      isOfflineFallback: true,
    };
  }

  // 7) Under 100 TL / Budget meal (allergy-safe!)
  if (lower.includes('100') || lower.includes('ucuz') || lower.includes('ekonomik')) {
    const budgetPool = LOCAL_FOOD_DICTIONARY.filter(
      (e) =>
        e.meal.costTry <= 80 &&
        e.meal.source === 'ev' &&
        isEntrySafeForAllergies(e, allergies)
    ).sort((a, b) => b.meal.protein - a.meal.protein);
    const budgetMeal = (budgetPool[0] ?? LOCAL_FOOD_DICTIONARY.find((e) => e.keywords.includes('mercimek'))!).meal;
    return {
      cevap: `Bütçende bugünlük yaklaşık ${ctx.dailySpendableTry} ₺ alan var. Yaklaşık ${budgetMeal.costTry} ₺ maliyetle ${budgetMeal.name} (${budgetMeal.calories} kcal, ${budgetMeal.protein} g protein) hem ekonomik hem çok doyurucu olur.`,
      oneriYemek: { ...budgetMeal, period: activePeriod },
      eylem: null,
      quickChips: ['Protein artsın', 'Fırınsız olsun', 'Bunu yedim'],
      isOfflineFallback: true,
    };
  }

  // 8) Meal suggestion ONLY when user actually asks for food/meal ideas; otherwise converse naturally!
  const asksForMeal =
    lower.includes('ne yesem') ||
    lower.includes('ne yapsam') ||
    lower.includes('yemek öner') ||
    lower.includes('yemek oner') ||
    lower.includes('tarif') ||
    lower.includes('akşama') ||
    lower.includes('aksama') ||
    lower.includes('öğlene') ||
    lower.includes('oglene') ||
    lower.includes('kahvaltı') ||
    lower.includes('kahvalti') ||
    lower.includes('açım') ||
    lower.includes('acim') ||
    lower.includes('karnım aç') ||
    lower.includes('hafif');

  if (!asksForMeal) {
    return {
      cevap: `Sorunu hem şef hem diyetisyen gözüyle yanıtlamak isterim. Eğer belirli bir yemeğin kalorini ve hedefini nasıl etkileyeceğini ("akşam börek yesem ne olur?"), iki malzeme arasındaki farkı ("pirinç yerine bulgur koysam?") ya da gününü nasıl dengeleyeceğimizi sormak istersen direkt yazabilirsin.`,
      oneriYemek: null,
      oneriler: null,
      eylem: null,
      quickChips: ['Akşam pizza yesem ne olur?', 'Tavuk yerine nohut koysam?', 'Bugünkü durumumu özetle'],
      isOfflineFallback: true,
    };
  }

  const safePool = LOCAL_FOOD_DICTIONARY.filter((e) =>
    isEntrySafeForAllergies(e, allergies)
  );
  const pickSafe = (kw: string): ChatMealPreview => {
    const found = safePool.find((e) => e.keywords.includes(kw));
    if (found) return { ...found.meal, period: activePeriod };
    return { ...(safePool[0] ?? LOCAL_FOOD_DICTIONARY[0]).meal, period: activePeriod };
  };

  let meal: ChatMealPreview;
  if (isOverCal || lower.includes('hafif') || lower.includes('gece')) {
    meal = pickSafe('salata');
  } else if (activePeriod === 'kahvalti' || lower.includes('kahvaltı') || lower.includes('kahvalti')) {
    meal = pickSafe('menemen');
  } else if (ctx.remainingProtein >= 30) {
    meal = pickSafe('tavuk');
  } else {
    meal = pickSafe('mercimek');
  }

  const pantryNames = ctx.pantryItems
    .filter((p) => !containsAllergen(p.name, allergies))
    .slice(0, 3)
    .map((p) => p.name);
  const pantryLine =
    pantryNames.length > 0
      ? `Dolabındaki ${pantryNames.join(', ')} ile `
      : 'Evdeki temel malzemelerle ';
  const calLine = isOverCal
    ? `Bugün hedefini +${overCalAmount} kcal geçtiğin için hafif ve doyurucu tuttum.`
    : `Kalan ${ctx.remainingCalories} kcal ve ${ctx.remainingProtein} g protein hedefine tam uyuyor.`;

  return {
    cevap: `${pantryLine}15–20 dakikada ${meal.name} hazırlayabilirsin (~${meal.calories} kcal, ${meal.protein} g protein). ${calLine}`,
    oneriYemek: meal,
    eylem: null,
    quickChips: ['Daha ucuz olsun', 'Protein artsın', 'Elimdekilerle ne pişirsem?'],
    isOfflineFallback: true,
  };
}

/**
 * Coach & Chat Single Brain:
 * When the user taps any Coach alert on Overview, Şef opens with a calm, contextual message
 * and 2-3 tailored quick reply chips.
 */
export function buildCoachChatStarter(
  insight: CoachInsight,
  ctx: LiveChatContext
): { text: string; quickChips: string[] } {
  switch (insight.screen) {
    case 'water':
      return {
        text: `Su takibinde şu an ${ctx.waterGlasses}/${ctx.waterTarget} bardaktasın. Günün geri kalanı için küçük aralıklarla bir plan yapalım mı, yoksa su hedefini güncelleyelim mi?`,
        quickChips: [
          'Su hedefimi 10 bardak yap',
          'Akşama kadar su planı yap',
          'Çay/kahve su yerine geçer mi?',
        ],
      };
    case 'macros':
      return {
        text: `Bugün protein hedefinde ${ctx.remainingProtein} g, kaloride ${Math.max(0, ctx.remainingCalories)} kcal alanın kaldı. Kilerindeki malzemelerle akşamı dengeleyecek bir seçenek planlayalım mı?`,
        quickChips: ['Elimdekilerle yüksek protein', 'Akşama ne yapsam?', '100 ₺ altı proteinli öğün'],
      };
    case 'budget':
      return {
        text: `Bu ay mutfak bütçende ${ctx.remainingBudgetTry.toLocaleString('tr-TR')} ₺ (günlük ~${ctx.dailySpendableTry} ₺) kaldı. Evde ekonomik bir öğün planlayalım mı, yoksa bütçe limitini güncelleyelim mi?`,
        quickChips: ['100 ₺ altı', 'Elimdekilerle', 'Aylık bütçemi 15000 TL yap'],
      };
    case 'calories':
    case 'meals':
      return {
        text: `${insight.whatHappened} ${insight.nextStep} Birlikte günün geri kalanı için rahat bir porsiyon planı çıkaralım mı?`,
        quickChips: ['Akşama ne yapsam?', 'Hafif bir akşam öner', 'Tatlı krizi var'],
      };
    default:
      return {
        text: `${insight.whatHappened} ${insight.nextStep} Nasıl devam etmek istersin, birlikte bakalım mı?`,
        quickChips: ['Akşama ne yapsam?', 'Bugünkü durumumu özetle', 'Elimdekilerle'],
      };
  }
}

/**
 * Local fallback when the user taps "Tarifi açıkla" while offline or without an AI key.
 * Explains ingredients, cooking sequence, and dish-specific culinary tips (püf noktaları).
 */
export function buildLocalRecipeExplanation(
  recipe: ChatRecipeSuggestion,
  ctx: LiveChatContext
): StructuredChatResult {
  const fullText = normalizeTr(
    [recipe.name, ...(recipe.ingredients ?? []), ...recipe.steps].join(' ')
  );

  const tips: string[] = [];
  if (fullText.includes('tavuk') || fullText.includes('hindi')) {
    tips.push(
      'Tavuğu tavaya almadan önce kağıt havluyla iyice kurula ve tavanın tam ısınmasını bekle; böylece suyunu salıp haşlanmaz, dışı mühürlenip içi sulu kalır.'
    );
  }
  if (
    fullText.includes('yumurta') ||
    fullText.includes('omlet') ||
    fullText.includes('menemen')
  ) {
    tips.push(
      'Yumurtayı yüksek ateşte değil kısık-orta ateşte ve kenarlardan merkeze nazikçe iterek pişir; ocaktan tam katılaşmadan 20-30 saniye önce alırsan kendi sıcaklığında ipeksi kıvama gelir.'
    );
  }
  if (
    fullText.includes('mercimek') ||
    fullText.includes('nohut') ||
    fullText.includes('fasulye')
  ) {
    tips.push(
      'Bakliyatın dağılmaması ve daha iyi sindirilmesi için pişirme suyuna bir tutam kimyon ekle, tuzu ise mutlaka son 5 dakikada koy.'
    );
  }
  if (
    fullText.includes('pilav') ||
    fullText.includes('bulgur') ||
    fullText.includes('pirinc') ||
    fullText.includes('makarna')
  ) {
    tips.push(
      'Tahılı sıcak suyla buluştuktan sonra kapağı açmadan demlenmeye bırak; ocaktan aldıktan sonra 5 dakika dinlendirip çatalla havalandırmak tane tane kıvam verir.'
    );
  }
  if (fullText.includes('yogurt') || fullText.includes('yoğurt') || fullText.includes('salata')) {
    tips.push(
      'Yoğurtlu sosu veya zeytinyağı-limon dokunuşunu yemeğin çok sıcak anında değil servisten hemen önce eklersen hem sos kesilmez hem tazeliğini korur.'
    );
  }
  if (fullText.includes('kofte') || fullText.includes('köfte') || fullText.includes('et')) {
    tips.push(
      'Kırmızı eti veya köfteyi yüksek ısıda mühürledikten sonra tabağa alıp 3-4 dakika dinlendir; etin suları liflere geri dağılır.'
    );
  }

  if (tips.length < 2) {
    tips.push(
      'Önce tüm malzemeleri doğrayıp ölçerek tezgaha hazırla (mise en place); böylece pişirme sırasında baharat veya sarımsak yanmaz, süre kontrolü kolaylaşır.'
    );
  }
  if (tips.length < 2) {
    tips.push(
      'Baharatları ve taze otları pişirmenin son 1-2 dakikasında eklemek aromayı korur, fazla tuz ihtiyacını azaltır.'
    );
  }

  const ingredientsLine =
    recipe.ingredients && recipe.ingredients.length > 0
      ? `Malzemeler: ${recipe.ingredients.join(', ')}.`
      : '';
  const stepsLine =
    recipe.steps.length > 0
      ? `Hazırlanış akışı:\n${recipe.steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}`
      : '';
  const tipsLine = `Şefin püf noktaları:\n${tips
    .slice(0, 3)
    .map((t) => `• ${t}`)
    .join('\n')}`;

  const missingLine =
    recipe.missingIngredients.length > 0
      ? `Eksik görünenler (${recipe.missingIngredients.join(', ')}) yerine dolaptaki benzer bir sebze veya baharatla kolayca uyarlayabilirsin.`
      : 'Tüm malzemeler elinin altında hazır görünüyor.';

  const afterCalories = ctx.remainingCalories - recipe.calories;
  const macroLine =
    afterCalories >= 0
      ? `1 porsiyonu ${recipe.calories} kcal ve ${recipe.protein} g protein veriyor; eklediğinde gün için ${afterCalories} kcal alanın kalır.`
      : `1 porsiyonu ${recipe.calories} kcal ve ${recipe.protein} g protein veriyor; bugün kalan kaloriyi ${Math.abs(afterCalories)} kcal aşacağı için porsiyonu biraz hafifletmek dengeli olur.`;

  const sections = [
    `${recipe.name} (${recipe.prepMinutes} dk · ${recipe.calories} kcal · ${recipe.protein} g protein)`,
    ingredientsLine,
    stepsLine,
    tipsLine,
    `${missingLine} ${macroLine}`,
  ].filter(Boolean);

  return {
    cevap: sections.join('\n\n'),
    oneriYemek: null,
    oneriler: null,
    alisverisListesi: null,
    eylem: null,
    quickChips: [
      'Pişirmeye başla',
      'Eksik malzeme yerine ne kullanabilirim?',
      'Yarım porsiyon yapsam kaç kalori?',
    ],
    isOfflineFallback: true,
  };
}

export type ChefTextBlock =
  | { kind: 'heading'; text: string }
  | { kind: 'step'; number: string; text: string }
  | { kind: 'bullet'; text: string }
  | { kind: 'paragraph'; text: string };

const CHEF_SECTION_LABELS = [
  'Ön hazırlık ve yapılış',
  'Ön hazırlık',
  'Hazırlanış akışı',
  'Hazırlanışı',
  'Hazırlanış',
  'Yapılışı',
  'Yapılış',
  'Malzemeler',
  'Şefin püf noktaları',
  'Püf noktaları',
  'Püf Noktaları',
  'Hedefe uyum',
  'Porsiyon notu',
  'Servis önerisi',
  'Servis',
];

function stripMarkdownBold(text: string): string {
  return text.replace(/\*\*([^*\n]+)\*\*/g, '$1');
}

function splitLongProseIntoParagraphs(text: string): string[] {
  const clean = text.trim();
  if (!clean) return [];
  if (clean.length < 220) return [clean];
  // Split at sentence endings followed by whitespace and an uppercase Turkish letter
  const sentences = clean
    .split(/(?<=[.!?])\s+(?=[A-ZÇĞİÖŞÜ0-9])/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (sentences.length < 3) return [clean];

  const grouped: string[] = [];
  for (let i = 0; i < sentences.length; i += 2) {
    grouped.push(sentences.slice(i, i + 2).join(' '));
  }
  return grouped;
}

/**
 * Formats AI / local chef text into scannable headings, numbered steps, bullets,
 * and short readable paragraphs — even if the model returned a dense single paragraph.
 */
export function formatChefMessageBlocks(rawText: string): ChefTextBlock[] {
  const cleaned = stripMarkdownBold(rawText).replace(/\r\n/g, '\n').trim();
  if (!cleaned) return [];

  // Normalize inline section cues onto their own lines
  let normalized = cleaned;
  const escapedLabels = CHEF_SECTION_LABELS.map((l) =>
    l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  ).join('|');
  normalized = normalized.replace(
    new RegExp(`(^|[.!?\\n])\\s*(${escapedLabels})\\s*:`, 'gi'),
    (_m, lead: string, label: string) => {
      const prefix = lead === '\n' || !lead ? '' : `${lead}\n\n`;
      return `${prefix}${label.trim()}:\n`;
    }
  );

  // Split inline numbered steps (e.g. "... 1. Tavuğu... 2. Sosu...") onto new lines
  if (/(?:^|[:.!?\n]|\s)1[.)]\s+/.test(normalized) && /\s2[.)]\s+/.test(normalized)) {
    normalized = normalized.replace(
      /(^|[:.!?;]\s+|\s+)(\d{1,2})[.)]\s+(?=[A-ZÇĞİÖŞÜa-zçğıöşü])/g,
      (_m, lead: string, num: string) => {
        const cleanLead = lead.trimEnd();
        return cleanLead ? `${cleanLead}\n${num}. ` : `${num}. `;
      }
    );
  }

  // Split inline bullets (•) onto separate lines
  normalized = normalized.replace(/\s*•\s+/g, '\n• ');

  const rawLines = normalized
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  const blocks: ChefTextBlock[] = [];
  const headingMatcher = new RegExp(`^(${escapedLabels})\\s*:\\s*(.*)$`, 'i');

  for (const line of rawLines) {
    const headingMatch = line.match(headingMatcher);
    if (headingMatch) {
      blocks.push({ kind: 'heading', text: `${headingMatch[1].trim()}:` });
      const rest = headingMatch[2]?.trim();
      if (rest) {
        const stepRest = rest.match(/^(\d{1,2})[.)]\s+(.+)$/);
        if (stepRest) {
          blocks.push({ kind: 'step', number: stepRest[1], text: stepRest[2].trim() });
        } else {
          for (const para of splitLongProseIntoParagraphs(rest)) {
            blocks.push({ kind: 'paragraph', text: para });
          }
        }
      }
      continue;
    }

    const stepMatch = line.match(/^(\d{1,2})[.)]\s+(.+)$/);
    if (stepMatch) {
      blocks.push({ kind: 'step', number: stepMatch[1], text: stepMatch[2].trim() });
      continue;
    }

    const bulletMatch = line.match(/^(?:•|-|\*)\s+(.+)$/);
    if (bulletMatch) {
      blocks.push({ kind: 'bullet', text: bulletMatch[1].trim() });
      continue;
    }

    for (const para of splitLongProseIntoParagraphs(line)) {
      blocks.push({ kind: 'paragraph', text: para });
    }
  }

  return blocks;
}


