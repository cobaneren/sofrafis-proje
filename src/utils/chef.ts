import type {
  ChefIngredient,
  ChefRecipe,
  MealEntry,
  MealPeriod,
  PantryItem,
  SavedRecipe,
} from '../types/app.ts';

export const DEFAULT_RECIPE_FOLDERS = [
  'Genel',
  'Hızlı',
  'Ekonomik',
  'Yüksek Protein',
  'Fırınsız',
];

export const COMMON_ALLERGIES = [
  'Gluten',
  'Laktoz',
  'Süt ürünleri',
  'Yumurta',
  'Yer fıstığı',
  'Kuruyemiş',
  'Soya',
  'Balık ve deniz ürünleri',
  'Susam',
];

const TR_CHAR_MAP: Record<string, string> = {
  ç: 'c',
  ğ: 'g',
  ı: 'i',
  i: 'i',
  İ: 'i',
  ö: 'o',
  ş: 's',
  ü: 'u',
  Ç: 'c',
  Ğ: 'g',
  I: 'i',
  Ö: 'o',
  Ş: 's',
  Ü: 'u',
};

export function normalizeTurkishText(value: string): string {
  return value
    .replace(/[çğıiİöşüÇĞIÖŞÜ]/g, (ch) => TR_CHAR_MAP[ch] ?? ch)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const STOP_WORDS = new Set([
  'taze',
  'kuru',
  'sızma',
  'sizma',
  'gezen',
  'dogal',
  'doğal',
  'tam',
  'yarim',
  'yarım',
  'buyuk',
  'büyük',
  'kucuk',
  'küçük',
  'orta',
  'adet',
  'gram',
  'yemek',
  'kasigi',
  'kaşığı',
  'su',
  'bardagi',
  'bardağı',
  'tutam',
  'bir',
  'az',
  've',
]);

function significantTokens(text: string): string[] {
  return normalizeTurkishText(text)
    .split(' ')
    .filter((token) => token.length >= 3 && !STOP_WORDS.has(token));
}

export function isIngredientInPantry(
  ingredientName: string,
  pantryItems: PantryItem[]
): boolean {
  const normIng = normalizeTurkishText(ingredientName);
  if (!normIng) return false;
  const ingTokens = significantTokens(ingredientName);

  for (const pantry of pantryItems) {
    const normPantry = normalizeTurkishText(pantry.name);
    if (!normPantry) continue;
    if (normPantry.includes(normIng) || normIng.includes(normPantry)) {
      return true;
    }
    const pantryTokens = significantTokens(pantry.name);
    if (ingTokens.length > 0 && pantryTokens.length > 0) {
      const overlap = ingTokens.some((t) =>
        pantryTokens.some((pt) => pt === t || (t.length >= 4 && pt.startsWith(t)) || (pt.length >= 4 && t.startsWith(pt)))
      );
      if (overlap) return true;
    }
  }
  return false;
}

export function annotateRecipeIngredientsWithPantry(
  recipe: ChefRecipe,
  pantryItems: PantryItem[]
): ChefRecipe {
  return {
    ...recipe,
    ingredients: recipe.ingredients.map((ing) => ({
      ...ing,
      inPantry: isIngredientInPantry(ing.name, pantryItems),
    })),
  };
}

export function getMissingIngredients(
  recipe: ChefRecipe,
  pantryItems: PantryItem[]
): ChefIngredient[] {
  const annotated = annotateRecipeIngredientsWithPantry(recipe, pantryItems);
  return annotated.ingredients.filter((ing) => !ing.inPantry);
}

export function recipeToMealDraft(
  recipe: ChefRecipe,
  dateKey: string,
  period: MealPeriod
): Omit<MealEntry, 'id' | 'createdAt' | 'linkedExpenseId'> {
  return {
    date: dateKey,
    period,
    name: recipe.title,
    amount: 1,
    unit: 'porsiyon',
    baseAmount: 1,
    baseCalories: recipe.calories,
    baseProtein: recipe.protein,
    baseCarbs: recipe.carbs,
    baseFat: recipe.fat,
    baseFiber: recipe.fiber,
    baseSugar: recipe.sugar,
    baseSalt: recipe.salt,
    baseCostTry: recipe.estimatedCostTry,
    calories: recipe.calories,
    protein: recipe.protein,
    carbs: recipe.carbs,
    fat: recipe.fat,
    fiber: recipe.fiber,
    sugar: recipe.sugar,
    salt: recipe.salt,
    source: 'ev',
    costTry: recipe.estimatedCostTry,
  };
}

export function sortAndFilterSavedRecipes(
  recipes: SavedRecipe[],
  query: string,
  folder: string | 'ALL'
): SavedRecipe[] {
  const normQuery = normalizeTurkishText(query);

  return recipes
    .filter((recipe) => {
      if (folder !== 'ALL' && recipe.folder !== folder) return false;
      if (!normQuery) return true;
      const haystack = normalizeTurkishText(
        [
          recipe.title,
          recipe.summary,
          recipe.folder,
          ...recipe.tags,
          ...recipe.ingredients.map((i) => i.name),
        ].join(' ')
      );
      return haystack.includes(normQuery);
    })
    .sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return b.savedAt - a.savedAt;
    });
}

export function deriveThreadTitle(firstMessage: string): string {
  const clean = firstMessage.trim().replace(/\s+/g, ' ');
  if (!clean) return 'Yeni tarif sohbeti';
  return clean.length > 42 ? `${clean.slice(0, 41).trim()}…` : clean;
}

export interface SanitizedChefResponse {
  reply: string;
  recipe: ChefRecipe | null;
}

export function sanitizeChefResponse(raw: unknown): SanitizedChefResponse {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const reply =
    typeof obj.reply === 'string' && obj.reply.trim()
      ? obj.reply.trim()
      : 'İşte senin için hazırladığım öneri:';

  const rawRecipe = obj.recipe;
  if (!rawRecipe || typeof rawRecipe !== 'object') {
    return { reply, recipe: null };
  }

  const r = rawRecipe as Record<string, unknown>;
  const title = typeof r.title === 'string' ? r.title.trim() : '';
  const rawIngredients = Array.isArray(r.ingredients) ? r.ingredients : [];
  const rawSteps = Array.isArray(r.steps) ? r.steps : [];

  const ingredients: ChefIngredient[] = rawIngredients
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      name: typeof item.name === 'string' && item.name.trim() ? item.name.trim() : 'Malzeme',
      amount: typeof item.amount === 'string' && item.amount.trim() ? item.amount.trim() : '1 porsiyon',
      estimatedCostTry: Math.max(0, Math.round(Number(item.estimatedCostTry) || 0)),
    }));

  const steps: string[] = rawSteps
    .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
    .map((s) => s.trim());

  if (!title || ingredients.length === 0 || steps.length === 0) {
    return { reply, recipe: null };
  }

  const tags = Array.isArray(r.tags)
    ? r.tags
        .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
        .map((t) => t.trim())
        .slice(0, 5)
    : [];

  const recipe: ChefRecipe = {
    id: `recipe-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title,
    summary: typeof r.summary === 'string' ? r.summary.trim() : '',
    prepMinutes: Math.max(5, Math.min(240, Math.round(Number(r.prepMinutes) || 20))),
    servings: Math.max(1, Math.min(12, Math.round(Number(r.servings) || 1))),
    calories: Math.max(50, Math.round(Number(r.calories) || 400)),
    protein: Math.max(0, Math.round(Number(r.protein) || 20)),
    carbs: Math.max(0, Math.round(Number(r.carbs) || 35)),
    fat: Math.max(0, Math.round(Number(r.fat) || 14)),
    fiber: Math.max(0, Math.round((Number(r.fiber) || 4) * 10) / 10),
    sugar: Math.max(0, Math.round((Number(r.sugar) || 4) * 10) / 10),
    salt: Math.max(0, Math.round((Number(r.salt) || 1) * 10) / 10),
    estimatedCostTry: Math.max(5, Math.round(Number(r.estimatedCostTry) || 65)),
    ingredients,
    steps,
    tags,
  };

  return { reply, recipe };
}
