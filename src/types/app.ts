export type ThemeMode = 'dark' | 'light';

export type Sex = 'female' | 'male';

export type ActivityLevel = 1.2 | 1.375 | 1.55 | 1.725 | 1.9;

export type GoalType = 'lose' | 'maintain' | 'gain';

export type FoodUnit =
  | 'gram'
  | 'porsiyon'
  | 'kase'
  | 'su_bardagi'
  | 'kepce'
  | 'dilim'
  | 'yemek_kasigi'
  | 'adet';

export type MealPeriod = 'kahvalti' | 'ogle' | 'aksam' | 'ara_ogun';

export type MealSource = 'ev' | 'disarida' | 'kahve' | 'atistirmalik';

export type ExpenseCategory = 'market' | 'disarida' | 'kahve' | 'atistirmalik';

export type NavTab = 'ozet' | 'spor' | 'plan' | 'sohbet' | 'profil' | 'kiler';

export type ChefSubTab = 'sohbet' | 'dolap' | 'liste';

export type PantryCategory =
  | 'sebze_meyve'
  | 'et_tavuk'
  | 'sut_kahvalti'
  | 'bakliyat'
  | 'kuru_gida'
  | 'diger';

export interface MacroTargets {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}

export interface UserProfile {
  name: string;
  sex: Sex;
  age: number;
  heightCm: number;
  weightKg: number;
  goalWeightKg?: number;
  activityLevel: ActivityLevel;
  goal: GoalType;
  isPregnant: boolean;
  isBreastfeeding: boolean;
  monthlyBudgetTry: number;
  waterTargetGlasses: number;
  allergies?: string[];
  manualTargets?: MacroTargets | null;
  onboardingCompleted: boolean;
}

export interface MealEntry {
  id: string;
  date: string; // Local YYYY-MM-DD
  period: MealPeriod;
  name: string;
  amount: number;
  unit: FoodUnit;
  baseAmount: number;
  baseCalories: number;
  baseProtein: number;
  baseCarbs: number;
  baseFat: number;
  baseFiber?: number;
  baseSugar?: number;
  baseSalt?: number;
  baseCostTry: number;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber?: number;
  sugar?: number;
  salt?: number;
  barcode?: string;
  source: MealSource;
  /** Paid cost (for disarida/kahve/atistirmalik) or info-only estimated cost (for ev) */
  costTry: number;
  /** Links to an ExpenseEntry if this meal deducted from budget */
  linkedExpenseId?: string;
  isFavorite?: boolean;
  isDemo?: boolean;
  createdAt: number;
}

export interface ReceiptLineItem {
  name: string;
  qtyLabel?: string;
  priceTry: number;
}

export interface ExpenseEntry {
  id: string;
  date: string; // Local YYYY-MM-DD
  category: ExpenseCategory;
  title: string;
  merchant?: string;
  amountTry: number;
  items?: ReceiptLineItem[];
  linkedMealId?: string;
  isDemo?: boolean;
  createdAt: number;
}

export interface WeightEntry {
  id: string;
  date: string; // Local YYYY-MM-DD
  weightKg: number;
  isDemo?: boolean;
}

export interface CoachCache {
  signature: string;
  message: string;
  updatedAt: number;
}

export interface PantryItem {
  id: string;
  name: string;
  qtyLabel: string;
  category?: PantryCategory;
  priceTry: number;
  addedDate: string;
  sourceExpenseId?: string;
  isDemo?: boolean;
}

export interface ChefIngredient {
  name: string;
  amount: string;
  estimatedCostTry: number;
  inPantry?: boolean;
}

export interface ChefRecipe {
  id: string;
  title: string;
  summary: string;
  prepMinutes: number;
  servings: number;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  sugar: number;
  salt: number;
  estimatedCostTry: number;
  ingredients: ChefIngredient[];
  steps: string[];
  tags: string[];
}

export interface SavedRecipe extends ChefRecipe {
  savedAt: number;
  folder: string;
  pinned: boolean;
  isDemo?: boolean;
}

export interface ChatMealPreview {
  name: string;
  portionLabel: string;
  amount: number;
  unit: FoodUnit;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber?: number;
  sugar?: number;
  salt?: number;
  costTry: number;
  period: MealPeriod;
  source: MealSource;
}

export interface ChatRecipeSuggestion {
  id: string;
  name: string;
  summary?: string;
  prepMinutes: number;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  estimatedCostTry: number;
  ingredients?: string[];
  missingIngredients: string[];
  steps: string[];
  period?: MealPeriod;
  sourceUrl?: string;
  sourceTitle?: string;
  sourceDomain?: string;
  verifiedFromWeb?: boolean;
  sourceNote?: string;
  pantryMatchCount?: number;
  totalIngredientCount?: number;
}

export interface ChatShoppingItem {
  name: string;
  amount: string;
  category: PantryCategory;
  estimatedPriceTry: number;
}

export type ChatActionKind =
  | 'add_meal'
  | 'add_shopping_items'
  | 'update_water_target'
  | 'update_calorie_target'
  | 'update_budget';

export interface ChatActionProposal {
  id: string;
  kind: ChatActionKind;
  field: string;
  value: number | string;
  oldValue?: number | string;
  label: string;
  reason: string;
  meal?: ChatMealPreview;
  shoppingItems?: ChatShoppingItem[];
  warning?: string;
  blocked?: boolean;
  status?: 'pending' | 'applied' | 'dismissed';
}

export interface ChefMessageUiState {
  addedMealId?: string;
  addedMealMode?: 'meal' | 'budget';
  addedSuggestionMealIds?: Record<string, string>;
  addedMissingItemIds?: Record<string, string[]>;
  transferredShopItemIds?: string[];
  savedRecipeIds?: Record<string, string>;
}

export interface WebSearchSuggestion {
  query: string;
  url: string;
}

export interface ChefMessage {
  id: string;
  role: 'user' | 'chef';
  text: string;
  recipe?: ChefRecipe | null;
  mealSuggestion?: ChatMealPreview | null;
  suggestions?: ChatRecipeSuggestion[] | null;
  shoppingSuggestions?: ChatShoppingItem[] | null;
  action?: ChatActionProposal | null;
  isOfflineFallback?: boolean;
  quickChips?: string[];
  usedModel?: string;
  provider?: 'groq' | 'gemini' | 'local';
  webSearchQueries?: string[];
  searchSuggestions?: WebSearchSuggestion[];
  webRecipesGrounded?: boolean;
  webRecipesNote?: string;
  uiState?: ChefMessageUiState;
  createdAt: number;
}

export interface ChefThread {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: ChefMessage[];
}

export interface ShoppingListItem {
  id: string;
  name: string;
  amount: string;
  category?: PantryCategory;
  estimatedPriceTry?: number;
  checked: boolean;
  addedFromRecipe?: string;
  isDemo?: boolean;
  createdAt: number;
}

export interface AiParsedReceiptItem {
  id: string;
  name: string;
  amount: number;
  unit: FoodUnit;
  baseAmount: number;
  baseCalories: number;
  baseProtein: number;
  baseCarbs: number;
  baseFat: number;
  baseFiber?: number;
  baseSugar?: number;
  baseSalt?: number;
  baseCostTry: number;
  period: MealPeriod;
  source: MealSource;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber?: number;
  sugar?: number;
  salt?: number;
  barcode?: string;
  costTry: number;
  qtyLabel?: string;
}

export interface AiParsedReceipt {
  entryKind: 'meal' | 'market_receipt';
  title: string;
  merchant: string;
  expenseCategory: ExpenseCategory;
  note?: string;
  items: AiParsedReceiptItem[];
  usedModel?: string;
  provider?: 'groq' | 'gemini' | 'local';
}

export type OverviewCardId =
  | 'calories'
  | 'macros'
  | 'workouts'
  | 'fasting'
  | 'water'
  | 'budget'
  | 'meals'
  | 'calendar'
  | 'weight'
  | 'pantry'
  | 'coach';

export interface OverviewCardConfig {
  id: OverviewCardId;
  visible: boolean;
  pinned?: boolean;
}

export type FastingPlanHours = 14 | 16 | 18;

export interface FastingState {
  /** Optional intermittent fasting timer — strictly OFF by default */
  enabled: boolean;
  planHours: FastingPlanHours;
  isActive: boolean;
  startedAt: number | null;
  completedCount: number;
  ramadanMode?: boolean;
}

export interface ApprovedTargetOverride {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  appliedAt: number;
  weekKey: string;
  reason: string;
}

export interface WaterLogEntry {
  id: string;
  ml: number;
  timestamp: number;
  isDemo?: boolean;
}

export type CoachMode = 'all' | 'important' | 'off';

export type CalendarEventCategory =
  | 'genel'
  | 'is'
  | 'spor'
  | 'bulusma'
  | 'alisveris';

export interface CalendarEvent {
  id: string;
  date: string; // Local YYYY-MM-DD
  title: string;
  time?: string; // Start time HH:MM
  endTime?: string; // End time HH:MM
  allDay?: boolean;
  location?: string;
  note?: string;
  category: CalendarEventCategory;
  customLabel?: string; // Optional user-written category/type label
  customColor?: string; // Optional user-chosen color hex
  completed?: boolean;
  order: number;
  isDemo?: boolean;
  createdAt: number;
}

export type AiCoachPeriod = 'gun' | 'hafta' | 'ay';

export interface AiCoachMistakeItem {
  title: string;
  detail: string;
  severity: 'yuksek' | 'orta' | 'hafif';
}

export interface AiCoachActionItem {
  label: string;
  detail: string;
  chefPrompt?: string;
}

export interface AiCoachReviewResult {
  period: AiCoachPeriod;
  headline: string;
  summary: string;
  mistakes: AiCoachMistakeItem[];
  wins: string[];
  actions: AiCoachActionItem[];
  generatedAt: number;
}

export type WorkoutIntensity = 'hafif' | 'orta' | 'yuksek';

export type WorkoutCategory = 'kardiyo' | 'kuvvet' | 'esneklik' | 'gunluk';

export interface WorkoutEntry {
  id: string;
  date: string; // Local YYYY-MM-DD
  name: string;
  durationMinutes: number;
  caloriesBurned: number;
  intensity: WorkoutIntensity;
  category: WorkoutCategory;
  note?: string;
  isDemo?: boolean;
  createdAt: number;
}

export type TimeFormat = '24h' | '12h';

export interface UserPreferences {
  hapticsEnabled: boolean;
  soundEnabled: boolean;
  timeFormat: TimeFormat;
  timeZone: string;
  lastActiveAt: number;
}

export interface AppState {
  schemaVersion: number;
  theme: ThemeMode;
  preferences?: UserPreferences;
  profile: UserProfile;
  meals: MealEntry[];
  workouts?: WorkoutEntry[];
  expenses: ExpenseEntry[];
  pantryItems: PantryItem[];
  waterByDate: Record<string, number>;
  waterLogsByDate?: Record<string, WaterLogEntry[]>;
  dailyNotesByDate?: Record<string, string>;
  calendarEvents?: CalendarEvent[];
  dismissedCoachAlerts?: Record<string, string[]>;
  coachMode?: CoachMode;
  coachTopicCooldownUntil?: Record<string, number>;
  coachDailyShownByDate?: Record<string, string[]>;
  weights: WeightEntry[];
  coachCache: CoachCache | null;
  overviewCards: OverviewCardConfig[];
  fasting: FastingState;
  approvedTargetOverride: ApprovedTargetOverride | null;
  dismissedSuggestionWeekKey: string | null;
  chefThreads: ChefThread[];
  activeChefThreadId: string | null;
  savedRecipes: SavedRecipe[];
  recipeFolders: string[];
  shoppingList: ShoppingListItem[];
  isDemoActive: boolean;
}

export const CURRENT_SCHEMA_VERSION = 1;
