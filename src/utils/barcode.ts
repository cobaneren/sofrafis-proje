import type {
  AiParsedReceipt,
  FoodUnit,
  MealEntry,
  MealPeriod,
} from '../types/app.ts';

export interface BarcodePer100gMacros {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}

export interface BarcodeProductInfo {
  barcode: string;
  name: string;
  brand: string;
  servingLabel: string;
  amount: number;
  unit: FoodUnit;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  sugar: number;
  salt: number;
  per100g: BarcodePer100gMacros;
}

export function normalizeBarcode(raw: string): string {
  return raw.replace(/[^0-9]/g, '');
}

export function isValidBarcode(code: string): boolean {
  return /^\d{8,14}$/.test(code);
}

function toFiniteNonNegative(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(num) || num < 0) return null;
  return num;
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

/**
 * Pure parser converting Open Food Facts v2 product JSON into normalized
 * nutrition values (both per 100g and scaled to serving quantity).
 */
export function mapOpenFoodFactsProduct(
  barcode: string,
  product: Record<string, unknown>
): BarcodeProductInfo | null {
  const rawNameTr =
    typeof product.product_name_tr === 'string' ? product.product_name_tr.trim() : '';
  const rawName = typeof product.product_name === 'string' ? product.product_name.trim() : '';
  const rawGeneric =
    typeof product.generic_name_tr === 'string'
      ? product.generic_name_tr.trim()
      : typeof product.generic_name === 'string'
        ? product.generic_name.trim()
        : '';
  const brand =
    typeof product.brands === 'string' ? product.brands.split(',')[0]?.trim() || '' : '';

  const baseName = rawNameTr || rawName || rawGeneric;
  if (!baseName) return null;

  const fullName =
    brand && !baseName.toLocaleLowerCase('tr-TR').includes(brand.toLocaleLowerCase('tr-TR'))
      ? `${brand} ${baseName}`
      : baseName;

  const nutriments =
    product.nutriments && typeof product.nutriments === 'object'
      ? (product.nutriments as Record<string, unknown>)
      : {};

  const servingQty = toFiniteNonNegative(product.serving_quantity);
  const amount =
    servingQty && servingQty >= 5 && servingQty <= 1000 ? Math.round(servingQty) : 100;
  const factor = amount / 100;

  const kcalServing =
    toFiniteNonNegative(nutriments['energy-kcal_serving']) ??
    (() => {
      const kj = toFiniteNonNegative(nutriments['energy-kj_serving']);
      return kj !== null ? kj / 4.184 : null;
    })();
  const proteinServing = toFiniteNonNegative(nutriments.proteins_serving);
  const carbsServing = toFiniteNonNegative(nutriments.carbohydrates_serving);
  const fatServing = toFiniteNonNegative(nutriments.fat_serving);
  const fiberServing = toFiniteNonNegative(nutriments.fiber_serving);
  const sugarServing = toFiniteNonNegative(nutriments.sugars_serving);
  const saltServing =
    toFiniteNonNegative(nutriments.salt_serving) ??
    (() => {
      const na = toFiniteNonNegative(nutriments.sodium_serving);
      return na !== null ? na * 2.5 : null;
    })();

  const kcal100 =
    toFiniteNonNegative(nutriments['energy-kcal_100g']) ??
    toFiniteNonNegative(nutriments['energy-kcal']) ??
    (() => {
      const kj =
        toFiniteNonNegative(nutriments['energy-kj_100g']) ??
        toFiniteNonNegative(nutriments.energy_100g);
      return kj !== null ? kj / 4.184 : null;
    })() ??
    (kcalServing !== null && factor > 0 ? kcalServing / factor : 0);

  const protein100 =
    toFiniteNonNegative(nutriments.proteins_100g) ??
    toFiniteNonNegative(nutriments.proteins) ??
    (proteinServing !== null && factor > 0 ? proteinServing / factor : 0);

  const carbs100 =
    toFiniteNonNegative(nutriments.carbohydrates_100g) ??
    toFiniteNonNegative(nutriments.carbohydrates) ??
    (carbsServing !== null && factor > 0 ? carbsServing / factor : 0);

  const fat100 =
    toFiniteNonNegative(nutriments.fat_100g) ??
    toFiniteNonNegative(nutriments.fat) ??
    (fatServing !== null && factor > 0 ? fatServing / factor : 0);

  const fiber100 =
    toFiniteNonNegative(nutriments.fiber_100g) ??
    toFiniteNonNegative(nutriments.fiber) ??
    (fiberServing !== null && factor > 0 ? fiberServing / factor : 0);

  const sugar100 =
    toFiniteNonNegative(nutriments.sugars_100g) ??
    toFiniteNonNegative(nutriments.sugars) ??
    (sugarServing !== null && factor > 0 ? sugarServing / factor : 0);

  const salt100 =
    toFiniteNonNegative(nutriments.salt_100g) ??
    toFiniteNonNegative(nutriments.salt) ??
    (() => {
      const sodium =
        toFiniteNonNegative(nutriments.sodium_100g) ??
        toFiniteNonNegative(nutriments.sodium);
      return sodium !== null ? sodium * 2.5 : null;
    })() ??
    (saltServing !== null && factor > 0 ? saltServing / factor : 0);

  const servingLabel =
    typeof product.serving_size === 'string' && product.serving_size.trim()
      ? product.serving_size.trim()
      : `${amount} g`;

  const useDirectServing = servingQty !== null && Math.round(servingQty) === amount;

  return {
    barcode,
    name: fullName,
    brand,
    servingLabel,
    amount,
    unit: 'gram',
    calories: Math.round(useDirectServing && kcalServing !== null ? kcalServing : kcal100 * factor),
    protein: Math.round(
      useDirectServing && proteinServing !== null ? proteinServing : protein100 * factor
    ),
    carbs: Math.round(
      useDirectServing && carbsServing !== null ? carbsServing : carbs100 * factor
    ),
    fat: Math.round(useDirectServing && fatServing !== null ? fatServing : fat100 * factor),
    fiber: round1(
      useDirectServing && fiberServing !== null ? fiberServing : fiber100 * factor
    ),
    sugar: round1(
      useDirectServing && sugarServing !== null ? sugarServing : sugar100 * factor
    ),
    salt: round1(
      useDirectServing && saltServing !== null ? saltServing : salt100 * factor
    ),
    per100g: {
      calories: Math.round(kcal100),
      protein: Math.round(protein100),
      carbs: Math.round(carbs100),
      fat: Math.round(fat100),
    },
  };
}

/**
 * Converts a mapped Open Food Facts product directly into a MealEntry draft
 * compatible with `src/types/app.ts`.
 */
export function barcodeProductToMealInput(
  product: BarcodeProductInfo,
  date: string,
  period: MealPeriod
): Omit<MealEntry, 'id' | 'createdAt' | 'linkedExpenseId'> {
  return {
    date,
    period,
    name: product.name,
    amount: product.amount,
    unit: product.unit,
    baseAmount: product.amount,
    baseCalories: product.calories,
    baseProtein: product.protein,
    baseCarbs: product.carbs,
    baseFat: product.fat,
    baseFiber: product.fiber,
    baseSugar: product.sugar,
    baseSalt: product.salt,
    baseCostTry: 0,
    calories: product.calories,
    protein: product.protein,
    carbs: product.carbs,
    fat: product.fat,
    fiber: product.fiber,
    sugar: product.sugar,
    salt: product.salt,
    barcode: product.barcode,
    source: 'atistirmalik',
    costTry: 0,
  };
}

/**
 * Converts a mapped Open Food Facts product into an editable confirmation receipt.
 */
export function barcodeProductToReceipt(
  product: BarcodeProductInfo,
  defaultPeriod: MealPeriod
): AiParsedReceipt {
  return {
    entryKind: 'meal',
    title: product.name,
    merchant: product.brand,
    expenseCategory: 'atistirmalik',
    note: `Open Food Facts · 100g: ${product.per100g.calories} kcal (P ${product.per100g.protein}g / K ${product.per100g.carbs}g / Y ${product.per100g.fat}g)`,
    items: [
      {
        id: `barcode-${Date.now()}`,
        name: product.name,
        amount: product.amount,
        unit: product.unit,
        baseAmount: product.amount,
        baseCalories: product.calories,
        baseProtein: product.protein,
        baseCarbs: product.carbs,
        baseFat: product.fat,
        baseFiber: product.fiber,
        baseSugar: product.sugar,
        baseSalt: product.salt,
        baseCostTry: 0,
        period: defaultPeriod,
        source: 'atistirmalik',
        calories: product.calories,
        protein: product.protein,
        carbs: product.carbs,
        fat: product.fat,
        fiber: product.fiber,
        sugar: product.sugar,
        salt: product.salt,
        barcode: product.barcode,
        costTry: 0,
        qtyLabel: product.servingLabel,
      },
    ],
  };
}

export interface BarcodeLookupResult {
  found: boolean;
  barcode: string;
  product?: BarcodeProductInfo;
  message?: string;
}

/**
 * Keyless Open Food Facts API v2 direct lookup (used as a resilient client fallback
 * or standalone lookup without requiring any API key).
 */
export async function lookupOpenFoodFactsDirect(
  rawBarcode: string
): Promise<BarcodeLookupResult> {
  const code = normalizeBarcode(rawBarcode);
  if (!isValidBarcode(code)) {
    return {
      found: false,
      barcode: code,
      message: '8 ile 14 rakam arasında geçerli bir barkod numarası gir.',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const url = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(
      code
    )}.json?fields=product_name,product_name_tr,generic_name,generic_name_tr,brands,quantity,serving_size,serving_quantity,nutriments`;

    const resp = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });

    if (!resp.ok) {
      return {
        found: false,
        barcode: code,
        message: 'Bu barkod Open Food Facts veritabanında bulunamadı. Elle ekleyebilirsin.',
      };
    }

    const payload = (await resp.json()) as {
      status?: number;
      product?: Record<string, unknown>;
    };

    if (payload.status !== 1 || !payload.product) {
      return {
        found: false,
        barcode: code,
        message: 'Bu barkod Open Food Facts veritabanında bulunamadı. Elle ekleyebilirsin.',
      };
    }

    const mapped = mapOpenFoodFactsProduct(code, payload.product);
    if (!mapped) {
      return {
        found: false,
        barcode: code,
        message: 'Ürün adı veya besin değeri eksik görünüyor. Elle ekleyebilirsin.',
      };
    }

    return { found: true, barcode: code, product: mapped };
  } catch {
    return {
      found: false,
      barcode: code,
      message: 'Open Food Facts şu an yanıt vermedi. Ürünü elle ekleyebilirsin.',
    };
  } finally {
    clearTimeout(timer);
  }
}
