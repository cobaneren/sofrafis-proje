import type { PantryCategory, PantryItem, ShoppingListItem } from '../types/app.ts';

export const PANTRY_CATEGORY_ORDER: PantryCategory[] = [
  'sebze_meyve',
  'et_tavuk',
  'sut_kahvalti',
  'bakliyat',
  'kuru_gida',
  'diger',
];

export const PANTRY_CATEGORY_LABELS: Record<PantryCategory, string> = {
  sebze_meyve: 'Sebze & Meyve',
  et_tavuk: 'Et & Tavuk',
  sut_kahvalti: 'Süt & Kahvaltılık',
  bakliyat: 'Bakliyat',
  kuru_gida: 'Kuru Gıda',
  diger: 'Diğer',
};

const VALID_PANTRY_CATEGORIES = new Set<PantryCategory>(PANTRY_CATEGORY_ORDER);

/** Diacritic- and case-insensitive Turkish normalizer for matching ingredients */
export function normalizeIngredientKey(value: string): string {
  return value
    .toLocaleLowerCase('tr-TR')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ı/g, 'i')
    .replace(/İ/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function sanitizePantryCategory(raw: unknown, fallbackName = ''): PantryCategory {
  if (typeof raw === 'string') {
    const clean = raw.trim().toLowerCase() as PantryCategory;
    if (VALID_PANTRY_CATEGORIES.has(clean)) return clean;
    if (clean.includes('sebze') || clean.includes('meyve')) return 'sebze_meyve';
    if (clean.includes('et') || clean.includes('tavuk') || clean.includes('balik')) return 'et_tavuk';
    if (clean.includes('sut') || clean.includes('süt') || clean.includes('kahvalti')) return 'sut_kahvalti';
    if (clean.includes('bakliyat')) return 'bakliyat';
    if (clean.includes('kuru') || clean.includes('tahil') || clean.includes('makarna')) return 'kuru_gida';
  }
  return inferPantryCategory(fallbackName);
}

const CATEGORY_KEYWORDS: Array<{ category: PantryCategory; words: string[] }> = [
  {
    category: 'et_tavuk',
    words: [
      'tavuk',
      'hindi',
      'kiyma',
      'kusbasi',
      'biftek',
      'bonfile',
      'kofte',
      'dana',
      'kuzu',
      'et ',
      'balik',
      'somon',
      'ton baligi',
      'hamsi',
      'levrek',
      'cupra',
      'sucuk',
      'pastirma',
      'sosis',
      'jambon',
    ],
  },
  {
    category: 'sut_kahvalti',
    words: [
      'yumurta',
      'yogurt',
      'sut',
      'peynir',
      'kasar',
      'lor',
      'labne',
      'tereyagi',
      'kaymak',
      'kefir',
      'ayran',
      'krema',
      'zeytin',
      'bal',
      'recel',
      'tahin',
      'pekmez',
      'fistik ezmesi',
    ],
  },
  {
    category: 'bakliyat',
    words: [
      'mercimek',
      'nohut',
      'kuru fasulye',
      'barbunya',
      'fasulye',
      'borulce',
      'bezelye',
      'bakla',
      'kinoa',
      'chia',
    ],
  },
  {
    category: 'sebze_meyve',
    words: [
      'domates',
      'salatalik',
      'biber',
      'sogan',
      'sarimsak',
      'patates',
      'havuc',
      'ispanak',
      'roka',
      'marul',
      'maydanoz',
      'dereotu',
      'nane',
      'kabak',
      'patlican',
      'brokoli',
      'karnabahar',
      'lahana',
      'pirasa',
      'kereviz',
      'mantar',
      'limon',
      'elma',
      'muz',
      'portakal',
      'mandalina',
      'cilek',
      'uzum',
      'armut',
      'avokado',
      'nar',
      'yesillik',
      'salata',
    ],
  },
  {
    category: 'kuru_gida',
    words: [
      'ekmek',
      'ekmeg',
      'bugday',
      'cavdar',
      'simit',
      'pide',
      'yulaf',
      'bulgur',
      'pirinc',
      'makarna',
      'eriste',
      'sehriye',
      'un',
      'zeytinyag',
      'sivi yag',
      'salca',
      'baharat',
      'kekik',
      'kimyon',
      'karabiber',
      'tuz',
      'seker',
      'kahve',
      'cay',
      'badem',
      'ceviz',
      'findik',
      'fistik',
      'galeta',
      'kraker',
      'muesli',
      'granola',
      'lavas',
      'yufka',
    ],
  },
];

function matchesKeyword(key: string, word: string): boolean {
  const cleanWord = word.trim();
  if (cleanWord.length <= 3) {
    const tokens = key.split(' ');
    return tokens.some((tok) => tok === cleanWord || tok.startsWith(`${cleanWord}i`) || tok.startsWith(`${cleanWord}u`));
  }
  return key.includes(cleanWord);
}

export function inferPantryCategory(name: string): PantryCategory {
  const key = normalizeIngredientKey(name);
  if (!key) return 'diger';

  // Specific check: "taze fasulye" is vegetable, "kuru fasulye" is legume
  if (key.includes('taze fasulye')) return 'sebze_meyve';
  if (key.includes('tavuk yumurta') || key.includes('yumurta')) return 'sut_kahvalti';

  for (const group of CATEGORY_KEYWORDS) {
    if (group.words.some((w) => matchesKeyword(key, w))) {
      return group.category;
    }
  }
  return 'diger';
}

export function estimateIngredientPriceTry(name: string): number {
  const key = normalizeIngredientKey(name);
  if (!key) return 65;
  if (matchesKeyword(key, 'et') || key.includes('kiyma') || key.includes('somon')) return 280;
  if (key.includes('tavuk') || key.includes('hindi')) return 185;
  if (key.includes('zeytinyag')) return 390;
  if (key.includes('peynir') || key.includes('kasar')) return 195;
  if (key.includes('badem') || key.includes('ceviz') || key.includes('findik')) return 175;
  if (key.includes('yogurt')) return 115;
  if (key.includes('yumurta')) return 110;
  if (matchesKeyword(key, 'sut')) return 48;
  if (key.includes('mercimek') || key.includes('nohut') || key.includes('bulgur') || key.includes('pirinc')) return 68;
  if (key.includes('yulaf') || key.includes('makarna')) return 52;
  if (key.includes('ekmek') || key.includes('ekmeg') || key.includes('lavas')) return 38;
  if (key.includes('domates') || key.includes('salatalik') || key.includes('biber') || key.includes('elma') || key.includes('muz')) return 65;
  if (key.includes('roka') || key.includes('maydanoz') || key.includes('ispanak') || key.includes('marul') || key.includes('limon')) return 35;
  return 70;
}

export interface ParsedPantryDraft {
  id: string;
  name: string;
  qtyLabel: string;
  category: PantryCategory;
  estimatedPriceTry: number;
  selected: boolean;
}

function capitalizeTr(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  return trimmed.charAt(0).toLocaleUpperCase('tr-TR') + trimmed.slice(1);
}

/**
 * Smart Turkish natural-language pantry parser (offline/local fallback + instant split):
 * e.g. "2 yumurta, yarım tavuk, 1 kg mercimek ve süzme yoğurt"
 */
export function parseLocalPantryText(rawText: string): ParsedPantryDraft[] {
  const cleaned = rawText
    .replace(/\r?\n/g, ',')
    .replace(/\s+ve\s+/gi, ',')
    .replace(/;/g, ',');

  const segments = cleaned
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);

  const results: ParsedPantryDraft[] = [];
  const seen = new Set<string>();
  const now = Date.now();

  const qtyPrefixRegex =
    /^((?:\d+(?:[.,]\d+)?|yarım|yarim|çeyrek|ceyrek|bir|iki|üç|uc|dört|dort|beş|bes)\s*(?:kg|kilo|g|gr|gram|ml|lt|l|litre|adet|tane|paket|kutu|kavanoz|şişe|sise|bağ|bag|demet|dilim|kase|bardak|kilo)?)\s+(.+)$/i;

  segments.forEach((seg, idx) => {
    let name = seg;
    let qtyLabel = '1 adet';

    const match = seg.match(qtyPrefixRegex);
    if (match) {
      const rawQty = match[1].trim();
      const rawName = match[2].trim();
      if (rawName.length >= 2) {
        qtyLabel = rawQty;
        name = rawName;
      }
    }

    const finalName = capitalizeTr(name);
    const key = normalizeIngredientKey(finalName);
    if (!key || seen.has(key)) return;
    seen.add(key);

    results.push({
      id: `draft-${now}-${idx}`,
      name: finalName,
      qtyLabel,
      category: inferPantryCategory(finalName),
      estimatedPriceTry: estimateIngredientPriceTry(finalName),
      selected: true,
    });
  });

  return results;
}

const MATCH_STOP_WORDS = new Set([
  've',
  'ile',
  'ev',
  'yapimi',
  'izgara',
  'tava',
  'tavada',
  'firin',
  'firinda',
  'haslama',
  'soslu',
  'baharatli',
  'taze',
  'kuru',
  'tam',
  'yarim',
  'sade',
  'gezen',
  'canakkale',
  'ezine',
  'suzme',
  'kirmizi',
  'yesil',
  'beyaz',
  'sivri',
  'cig',
  'sizma',
  'salatasi',
  'salata',
  'corbasi',
  'corba',
  'pilavi',
  'porsiyon',
  'adet',
]);

function extractCoreTokens(text: string): string[] {
  return normalizeIngredientKey(text)
    .split(' ')
    .filter((tok) => tok.length >= 3 && !MATCH_STOP_WORDS.has(tok));
}

/**
 * Checks whether an ingredient name is already present in Dolap.
 */
export function isIngredientInPantry(
  ingredientName: string,
  pantryItems: PantryItem[]
): boolean {
  const ingKey = normalizeIngredientKey(ingredientName);
  if (!ingKey) return false;
  const ingTokens = extractCoreTokens(ingredientName);

  return pantryItems.some((p) => {
    const pKey = normalizeIngredientKey(p.name);
    if (!pKey) return false;
    if (pKey.includes(ingKey) || ingKey.includes(pKey)) return true;
    const pTokens = extractCoreTokens(p.name);
    return ingTokens.some((t) =>
      pTokens.some((pt) => pt.includes(t) || t.includes(pt))
    );
  });
}

/**
 * Filters a list of ingredient names to ONLY those missing from Dolap.
 */
export function filterMissingFromPantry(
  ingredientNames: string[],
  pantryItems: PantryItem[]
): string[] {
  const seen = new Set<string>();
  const missing: string[] = [];
  for (const raw of ingredientNames) {
    const clean = raw.trim();
    if (!clean) continue;
    const key = normalizeIngredientKey(clean);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    if (!isIngredientInPantry(clean, pantryItems)) {
      missing.push(clean);
    }
  }
  return missing;
}

/**
 * Given a logged meal name (e.g. "Tavada baharatlı tavuk ve yoğurt"),
 * returns matching Dolap items to offer a 1-tap deduction prompt (NEVER auto-deduct!).
 */
export function findMatchingPantryForMeal(
  mealName: string,
  pantryItems: PantryItem[]
): PantryItem[] {
  const mealKey = normalizeIngredientKey(mealName);
  if (!mealKey || pantryItems.length === 0) return [];
  const mealTokens = extractCoreTokens(mealName);
  if (mealTokens.length === 0) return [];

  // Special common dish-to-ingredient links in Turkish cuisine
  const expandedTokens = new Set<string>(mealTokens);
  if (mealKey.includes('menemen') || mealKey.includes('omlet')) {
    expandedTokens.add('yumurta');
    expandedTokens.add('domates');
    expandedTokens.add('biber');
  }
  if (mealKey.includes('cacik')) {
    expandedTokens.add('yogurt');
    expandedTokens.add('salatalik');
  }
  if (mealKey.includes('tost')) {
    expandedTokens.add('ekmek');
    expandedTokens.add('peynir');
  }

  const mealRequestsEgg = expandedTokens.has('yumurta') || mealKey.includes('yumurta');

  return pantryItems
    .filter((item) => {
      const pKey = normalizeIngredientKey(item.name);
      const pTokens = extractCoreTokens(item.name);
      // Never match egg products (e.g. "Gezen tavuk yumurtası") when logging chicken meat meals
      if (pKey.includes('yumurta') && !mealRequestsEgg) {
        return false;
      }
      for (const tok of expandedTokens) {
        if (pKey.includes(tok)) return true;
        if (
          pTokens.some(
            (pt) =>
              Math.min(tok.length, pt.length) >= 4 &&
              (pt.startsWith(tok.slice(0, 4)) || tok.startsWith(pt.slice(0, 4)))
          )
        ) {
          return true;
        }
      }
      return false;
    })
    .slice(0, 4);
}

/**
 * Formats the shopping list into clean shareable Turkish plain text grouped by category.
 */
export function formatShoppingListForShare(items: ShoppingListItem[]): string {
  const active = items.filter((i) => !i.checked);
  const list = active.length > 0 ? active : items;
  if (list.length === 0) return 'Alışveriş listesi boş.';

  const grouped = new Map<PantryCategory, ShoppingListItem[]>();
  for (const item of list) {
    const cat = item.category ?? inferPantryCategory(item.name);
    const arr = grouped.get(cat) ?? [];
    arr.push(item);
    grouped.set(cat, arr);
  }

  const lines: string[] = ['SofraFiş Alışveriş Listesi', ''];
  let totalEst = 0;

  for (const cat of PANTRY_CATEGORY_ORDER) {
    const groupItems = grouped.get(cat);
    if (!groupItems || groupItems.length === 0) continue;
    lines.push(`${PANTRY_CATEGORY_LABELS[cat]}:`);
    for (const it of groupItems) {
      const qtyPart = it.amount ? ` (${it.amount})` : '';
      const price = it.estimatedPriceTry ?? 0;
      totalEst += price;
      const pricePart = price > 0 ? ` — ~${Math.round(price)} ₺` : '';
      lines.push(`• ${it.name}${qtyPart}${pricePart}`);
    }
    lines.push('');
  }

  if (totalEst > 0) {
    lines.push(`Tahmini toplam: ~${Math.round(totalEst).toLocaleString('tr-TR')} ₺`);
  }

  return lines.join('\n').trim();
}

export type ShelfLifeStatus = 'taze' | 'yakinda' | 'tuketilmeli';

export interface PantryShelfLifeEstimate {
  maxDays: number;
  daysElapsed: number;
  daysRemaining: number;
  status: ShelfLifeStatus;
  label: string;
}

const DEFAULT_CATEGORY_SHELF_DAYS: Record<PantryCategory, number> = {
  et_tavuk: 3,
  sebze_meyve: 5,
  sut_kahvalti: 6,
  diger: 14,
  kuru_gida: 60,
  bakliyat: 90,
};

function parseUtcDayMs(dateKey: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey.trim());
  if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

/**
 * Estimates remaining freshness days from addedDate and category without requiring schema migration.
 */
export function estimatePantryShelfLife(
  item: PantryItem,
  todayKey: string
): PantryShelfLifeEstimate {
  const cat = item.category ?? inferPantryCategory(item.name);
  const maxDays = DEFAULT_CATEGORY_SHELF_DAYS[cat] ?? 14;
  const addedMs = parseUtcDayMs(item.addedDate);
  const todayMs = parseUtcDayMs(todayKey);

  const daysElapsed =
    addedMs !== null && todayMs !== null
      ? Math.max(0, Math.round((todayMs - addedMs) / 86_400_000))
      : 0;

  const daysRemaining = maxDays - daysElapsed;

  if (daysRemaining <= 1) {
    return {
      maxDays,
      daysElapsed,
      daysRemaining,
      status: 'tuketilmeli',
      label: daysRemaining <= 0 ? 'Bugün tüket' : 'Son 1 gün',
    };
  }

  if (daysRemaining <= 3) {
    return {
      maxDays,
      daysElapsed,
      daysRemaining,
      status: 'yakinda',
      label: `Son ${daysRemaining} gün`,
    };
  }

  return {
    maxDays,
    daysElapsed,
    daysRemaining,
    status: 'taze',
    label: daysElapsed === 0 ? 'Yeni eklendi' : 'Taze',
  };
}

export interface UnitPriceMemoryEntry {
  normalizedKey: string;
  name: string;
  lastPriceTry: number;
  lastQtyLabel: string;
  unitPriceTry: number;
  unitLabel: string;
  updatedAt: string; // YYYY-MM-DD
}

export type UnitPriceMemoryMap = Record<string, UnitPriceMemoryEntry>;

const UNIT_PRICE_STORAGE_KEY = 'sofrafis_unit_prices_v1';

/**
 * Extracts a normalized numeric quantity + unit so price-per-unit memory compares apples to apples.
 */
export function parseQtyForUnitPrice(qtyLabel?: string): { qty: number; unit: string } {
  const clean = (qtyLabel ?? '').toLocaleLowerCase('tr-TR').trim();
  if (!clean) return { qty: 1, unit: 'adet' };

  const match = clean.match(/(\d+(?:[.,]\d+)?)\s*(kg|kilo|g|gr|gram|ml|lt|l|litre|adet|tane|paket|kutu|kase|dilim|bardak|kepçe|kepce)?/i);
  if (!match) {
    if (clean.includes('yarım') || clean.includes('yarim')) return { qty: 0.5, unit: 'adet' };
    return { qty: 1, unit: 'adet' };
  }

  const rawNum = Number((match[1] ?? '1').replace(',', '.'));
  const num = Number.isFinite(rawNum) && rawNum > 0 ? rawNum : 1;
  const rawUnit = (match[2] ?? 'adet').toLowerCase();

  if (rawUnit === 'g' || rawUnit === 'gr' || rawUnit === 'gram') {
    return { qty: num / 1000, unit: 'kg' };
  }
  if (rawUnit === 'kg' || rawUnit === 'kilo') {
    return { qty: num, unit: 'kg' };
  }
  if (rawUnit === 'ml') {
    return { qty: num / 1000, unit: 'lt' };
  }
  if (rawUnit === 'lt' || rawUnit === 'l' || rawUnit === 'litre') {
    return { qty: num, unit: 'lt' };
  }
  return { qty: num, unit: rawUnit === 'tane' ? 'adet' : rawUnit };
}

export function loadUnitPriceMemory(): UnitPriceMemoryMap {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(UNIT_PRICE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as UnitPriceMemoryMap;
  } catch {
    return {};
  }
}

export function saveUnitPriceMemory(memory: UnitPriceMemoryMap): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(UNIT_PRICE_STORAGE_KEY, JSON.stringify(memory));
  } catch {
    // Ignore storage quota errors silently
  }
}

/**
 * Pure updater returning a new unit price memory map after a market receipt is confirmed.
 */
export function updateUnitPriceMemoryMap(
  prev: UnitPriceMemoryMap,
  items: Array<{ name: string; qtyLabel?: string; priceTry: number }>,
  dateKey: string
): UnitPriceMemoryMap {
  const next: UnitPriceMemoryMap = { ...prev };
  for (const item of items) {
    if (!item.name.trim() || !Number.isFinite(item.priceTry) || item.priceTry <= 0) continue;
    const key = normalizeIngredientKey(item.name);
    if (!key) continue;
    const { qty, unit } = parseQtyForUnitPrice(item.qtyLabel);
    const unitPriceTry = Math.round((item.priceTry / Math.max(0.05, qty)) * 10) / 10;
    next[key] = {
      normalizedKey: key,
      name: item.name.trim(),
      lastPriceTry: Math.round(item.priceTry),
      lastQtyLabel: (item.qtyLabel ?? '1 adet').trim() || '1 adet',
      unitPriceTry,
      unitLabel: unit,
      updatedAt: dateKey,
    };
  }
  return next;
}

export interface PriceComparisonResult {
  previousUnitPrice: number;
  currentUnitPrice: number;
  diffPct: number;
  unitLabel: string;
  label: string;
  tone: 'cheaper' | 'same' | 'pricier';
}

export function comparePriceWithMemory(
  memory: UnitPriceMemoryMap,
  item: { name: string; qtyLabel?: string; priceTry: number }
): PriceComparisonResult | null {
  if (!Number.isFinite(item.priceTry) || item.priceTry <= 0) return null;
  const key = normalizeIngredientKey(item.name);
  const entry = memory[key];
  if (!entry || entry.unitPriceTry <= 0) return null;

  const { qty, unit } = parseQtyForUnitPrice(item.qtyLabel);
  if (unit !== entry.unitLabel) return null;

  const currentUnitPrice = Math.round((item.priceTry / Math.max(0.05, qty)) * 10) / 10;
  const diffPct = Math.round(((currentUnitPrice - entry.unitPriceTry) / entry.unitPriceTry) * 100);

  if (Math.abs(diffPct) < 3) {
    return {
      previousUnitPrice: entry.unitPriceTry,
      currentUnitPrice,
      diffPct,
      unitLabel: unit,
      label: `Son: ${Math.round(entry.unitPriceTry)} ₺/${unit} (aynı)`,
      tone: 'same',
    };
  }

  return {
    previousUnitPrice: entry.unitPriceTry,
    currentUnitPrice,
    diffPct,
    unitLabel: unit,
    label:
      diffPct < 0
        ? `Son fiyattan %${Math.abs(diffPct)} ucuz`
        : `Son fiyattan +%${diffPct} pahalı`,
    tone: diffPct < 0 ? 'cheaper' : 'pricier',
  };
}

export interface ProteinEfficiencyBadge {
  costPer20gTry: number;
  label: string;
  tier: 'cok_iyi' | 'iyi' | 'normal' | 'yuksek';
}

/**
 * Computes "TL / 20g Protein" efficiency for budget-conscious nutrition decisions.
 */
export function calculatePricePer20gProtein(
  costTry: number,
  proteinGrams: number
): ProteinEfficiencyBadge | null {
  if (!Number.isFinite(costTry) || !Number.isFinite(proteinGrams)) return null;
  if (costTry <= 0 || proteinGrams < 5) return null;

  const costPer20gTry = Math.round((costTry / proteinGrams) * 20);
  if (!Number.isFinite(costPer20gTry) || costPer20gTry <= 0) return null;

  if (costPer20gTry <= 35) {
    return { costPer20gTry, label: `${costPer20gTry} ₺ / 20g P`, tier: 'cok_iyi' };
  }
  if (costPer20gTry <= 65) {
    return { costPer20gTry, label: `${costPer20gTry} ₺ / 20g P`, tier: 'iyi' };
  }
  if (costPer20gTry <= 110) {
    return { costPer20gTry, label: `${costPer20gTry} ₺ / 20g P`, tier: 'normal' };
  }
  return { costPer20gTry, label: `${costPer20gTry} ₺ / 20g P`, tier: 'yuksek' };
}

/**
 * Estimates typical protein grams per 1000g/1L/1pkg for common Turkish pantry staples
 * so Dolap can surface "TL / 20g P" value labels on protein sources.
 */
export function estimatePantryProteinEfficiency(item: PantryItem): ProteinEfficiencyBadge | null {
  if (!item.priceTry || item.priceTry <= 0) return null;
  const key = normalizeIngredientKey(item.name);
  const { qty, unit } = parseQtyForUnitPrice(item.qtyLabel);

  let proteinPerUnit = 0;
  // Check eggs BEFORE poultry so "Gezen tavuk yumurtası" never uses chicken meat density
  if (key.includes('yumurta')) proteinPerUnit = unit === 'adet' ? 6 : 95;
  else if (key.includes('tavuk') || key.includes('hindi'))
    proteinPerUnit = unit === 'kg' ? 220 : 110;
  else if (key.includes('kiyma') || key.includes('dana') || key.includes('kuzu') || key.includes('biftek'))
    proteinPerUnit = unit === 'kg' ? 200 : 100;
  else if (key.includes('somon') || key.includes('ton baligi') || key.includes('balik'))
    proteinPerUnit = unit === 'kg' ? 200 : 32;
  else if (key.includes('lor')) proteinPerUnit = unit === 'kg' ? 140 : 70;
  else if (key.includes('peynir') || key.includes('kasar')) proteinPerUnit = unit === 'kg' ? 180 : 60;
  else if (key.includes('suzme yogurt')) proteinPerUnit = unit === 'kg' ? 85 : 42;
  else if (key.includes('yogurt')) proteinPerUnit = unit === 'kg' ? 40 : 28;
  else if (key.includes('sut')) proteinPerUnit = unit === 'lt' ? 32 : 32;
  else if (key.includes('mercimek') || key.includes('nohut') || key.includes('kuru fasulye'))
    proteinPerUnit = unit === 'kg' ? 220 : 180;

  if (proteinPerUnit <= 0) return null;
  const totalProtein = proteinPerUnit * Math.max(0.1, qty);
  return calculatePricePer20gProtein(item.priceTry, totalProtein);
}
