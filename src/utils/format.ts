import type { ActivityLevel, ExpenseCategory, FoodUnit, GoalType, MealPeriod, MealSource } from '../types/app.ts';

const trIntFormatter = new Intl.NumberFormat('tr-TR', {
  maximumFractionDigits: 0,
});

const trDecFormatter = new Intl.NumberFormat('tr-TR', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 1,
});

const trCurrencyFormatter = new Intl.NumberFormat('tr-TR', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

export function formatInt(value: number): string {
  if (!Number.isFinite(value)) return '0';
  return trIntFormatter.format(Math.round(value));
}

export function formatDecimal(value: number): string {
  if (!Number.isFinite(value)) return '0';
  return trDecFormatter.format(value);
}

/**
 * Formats currency using Intl.NumberFormat('tr-TR') with ₺ symbol.
 */
export function formatTry(amount: number, showDecimals: boolean = false): string {
  if (!Number.isFinite(amount)) return '0 ₺';
  const rounded = showDecimals ? Math.round(amount * 100) / 100 : Math.round(amount);
  const formatted = showDecimals ? trCurrencyFormatter.format(rounded) : trIntFormatter.format(rounded);
  return `${formatted} ₺`;
}

/**
 * Parses Turkish numeric strings with comma decimals and optional thousand separators.
 * Examples: "72,5" -> 72.5, "1.250,50" -> 1250.5, "12000" -> 12000, "68.5" -> 68.5
 */
export function parseTurkishNumber(raw: string): number | null {
  const cleaned = raw.trim().replace(/₺/g, '').replace(/\s+/g, '');
  if (!cleaned) return null;

  let normalized = cleaned;
  const hasComma = cleaned.includes(',');
  const hasDot = cleaned.includes('.');

  if (hasComma && hasDot) {
    // e.g. 1.250,50 -> 1250.50
    normalized = cleaned.replace(/\./g, '').replace(',', '.');
  } else if (hasComma) {
    // e.g. 72,5 -> 72.5
    normalized = cleaned.replace(',', '.');
  } else if (hasDot) {
    // Distinguish 1.250 (thousands) from 72.5 (decimal)
    const parts = cleaned.split('.');
    if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3 && parts[0].length <= 3)) {
      normalized = cleaned.replace(/\./g, '');
    }
  }

  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) return null;
  return parsed;
}

export const UNIT_LABELS: Record<FoodUnit, string> = {
  gram: 'gram',
  porsiyon: 'porsiyon',
  kase: 'kase',
  su_bardagi: 'su bardağı',
  kepce: 'kepçe',
  dilim: 'dilim',
  yemek_kasigi: 'yemek kaşığı',
  adet: 'adet',
};

export const MEAL_PERIOD_LABELS: Record<MealPeriod, string> = {
  kahvalti: 'Kahvaltı',
  ogle: 'Öğle',
  aksam: 'Akşam',
  ara_ogun: 'Ara öğün',
};

export function formatYesterdayPeriodLabel(period: MealPeriod): string {
  switch (period) {
    case 'kahvalti':
      return "Dünkü Kahvaltı'yı ekle";
    case 'ogle':
      return "Dünkü Öğle'yi ekle";
    case 'aksam':
      return "Dünkü Akşam'ı ekle";
    case 'ara_ogun':
      return "Dünkü Ara öğün'ü ekle";
  }
}

export const MEAL_SOURCE_LABELS: Record<MealSource, string> = {
  ev: 'Ev yemeği',
  disarida: 'Dışarıda',
  kahve: 'Kahve',
  atistirmalik: 'Atıştırmalık',
};

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  market: 'Market',
  disarida: 'Dışarıda yemek',
  kahve: 'Kahve',
  atistirmalik: 'Atıştırmalık',
};

export const GOAL_OPTIONS: Array<{
  value: GoalType;
  label: string;
  detail: string;
  deltaLabel: string;
}> = [
  {
    value: 'lose',
    label: 'Kilo verme',
    detail: 'Dengeli kalori açığı ve yüksek protein',
    deltaLabel: 'TDEE −%15',
  },
  {
    value: 'maintain',
    label: 'Kilo koruma',
    detail: 'Mevcut kilonu ve enerjini dengede tut',
    deltaLabel: 'TDEE',
  },
  {
    value: 'gain',
    label: 'Kas yapma',
    detail: 'Temiz kalori fazlası ve yüksek protein',
    deltaLabel: 'TDEE +%10',
  },
];

export const ACTIVITY_OPTIONS: Array<{
  value: ActivityLevel;
  label: string;
  detail: string;
  multiplierText: string;
}> = [
  {
    value: 1.2,
    label: 'Hareketsiz',
    detail: 'Masa başı gün, düzenli egzersiz yok',
    multiplierText: '×1,2',
  },
  {
    value: 1.375,
    label: 'Hafif aktif',
    detail: 'Haftada 1–3 gün yürüyüş veya hafif spor',
    multiplierText: '×1,375',
  },
  {
    value: 1.55,
    label: 'Orta aktif',
    detail: 'Haftada 3–5 gün düzenli egzersiz',
    multiplierText: '×1,55',
  },
  {
    value: 1.725,
    label: 'Çok aktif',
    detail: 'Haftada 6–7 gün yoğun antrenman',
    multiplierText: '×1,725',
  },
  {
    value: 1.9,
    label: 'Ağır aktif',
    detail: 'Fiziksel iş veya günde çift antrenman',
    multiplierText: '×1,9',
  },
];
