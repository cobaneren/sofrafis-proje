import { TURKISH_FOOD_CATALOG, type TurkishFoodPreset } from '../data/turkishFoods.ts';
import type {
  ExpenseCategory,
  FoodUnit,
  MealPeriod,
  MealSource,
} from '../types/app.ts';

export interface LocalParsedReceiptItem {
  name: string;
  amount: number;
  unit: FoodUnit;
  period: MealPeriod;
  source: MealSource;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  sugar: number;
  salt: number;
  costTry: number;
  qtyLabel: string;
}

export interface LocalParsedReceipt {
  entryKind: 'meal' | 'market_receipt';
  title: string;
  merchant: string;
  expenseCategory: ExpenseCategory;
  note: string;
  items: LocalParsedReceiptItem[];
  sourceMode?: 'local_catalog';
}

function normalizeTr(text: string): string {
  return text
    .toLocaleLowerCase('tr-TR')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ı/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const CATALOG_INDEX: Array<{ preset: TurkishFoodPreset; tokens: string[]; normName: string }> =
  TURKISH_FOOD_CATALOG.map((preset) => {
    const normName = normalizeTr(preset.name);
    const tokens = normName.split(' ').filter((w) => w.length >= 3);
    return { preset, tokens, normName };
  });

function findBestCatalogMatch(segment: string): { preset: TurkishFoodPreset; qty: number } | null {
  const normSeg = normalizeTr(segment);
  if (!normSeg) return null;

  const qtyMatch = normSeg.match(/^(\d+(?:[.,]\d+)?)\s+/);
  const qty = qtyMatch ? Math.max(0.25, Math.min(10, Number(qtyMatch[1].replace(',', '.')))) : 1;

  let bestScore = 0;
  let bestPreset: TurkishFoodPreset | null = null;

  for (const entry of CATALOG_INDEX) {
    if (normSeg.includes(entry.normName) || entry.normName.includes(normSeg)) {
      const score = entry.normName.length + 10;
      if (score > bestScore) {
        bestScore = score;
        bestPreset = entry.preset;
      }
      continue;
    }

    let tokenHits = 0;
    for (const tk of entry.tokens) {
      if (normSeg.includes(tk)) tokenHits += 1;
    }
    if (tokenHits > 0) {
      const score = tokenHits * 4;
      if (score > bestScore) {
        bestScore = score;
        bestPreset = entry.preset;
      }
    }
  }

  if (!bestPreset) return null;
  return { preset: bestPreset, qty };
}

/**
 * Matches free-form Turkish food text against `TURKISH_FOOD_CATALOG` (`turkishFoods.ts`)
 * so the app never crashes or hits a dead end when API keys are unconfigured or offline.
 */
export function parseTextWithTurkishFoods(
  rawText: string,
  defaultPeriod: MealPeriod
): LocalParsedReceipt | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  const segments = trimmed
    .split(/[,;\n+]+|\s+\bve\b\s+/i)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 8);

  const items: LocalParsedReceiptItem[] = [];
  const seenIds = new Set<string>();

  for (const seg of segments) {
    const match = findBestCatalogMatch(seg);
    if (!match) continue;
    const { preset, qty } = match;
    if (seenIds.has(preset.id) && segments.length === 1) continue;
    seenIds.add(preset.id);

    const multiplier = qty === 1 ? 1 : qty / Math.max(1, preset.amount);
    const amount = Math.round(preset.amount * multiplier * 10) / 10;

    items.push({
      name: preset.name,
      amount,
      unit: preset.unit,
      period: defaultPeriod || preset.defaultPeriod,
      source: preset.defaultSource,
      calories: Math.round(preset.calories * multiplier),
      protein: Math.round(preset.protein * multiplier),
      carbs: Math.round(preset.carbs * multiplier),
      fat: Math.round(preset.fat * multiplier),
      fiber: Math.round(preset.fiber * multiplier * 10) / 10,
      sugar: Math.round(preset.sugar * multiplier * 10) / 10,
      salt: Math.round(preset.salt * multiplier * 10) / 10,
      costTry: Math.round(preset.costTry * multiplier),
      qtyLabel: `${amount} ${preset.unit}`,
    });
  }

  if (items.length === 0) return null;

  return {
    entryKind: 'meal',
    title: items.length === 1 ? items[0].name : 'Yerel öğün tahmini',
    merchant: '',
    expenseCategory: items[0].source === 'ev' ? 'market' : items[0].source,
    note: 'Yerel Türk mutfağı kataloğundan eşleştirildi; onaylamadan önce düzenleyebilirsin.',
    items,
    sourceMode: 'local_catalog',
  };
}
