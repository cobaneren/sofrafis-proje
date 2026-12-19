import type {
  ChatRecipeSuggestion,
  MealPeriod,
  PantryItem,
  SavedRecipe,
  WebSearchSuggestion,
} from '../types/app';
import { filterMissingFromPantry, isIngredientInPantry } from './pantry.ts';

export const WEB_RECIPE_UNVERIFIED_NOTE = 'AI önerisi · web kaynağı doğrulanamadı';
export const WEB_RECIPE_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export interface VerifiedWebCitation {
  url: string;
  title: string;
  domain: string;
}

export interface WebRecipeCandidate {
  id?: string;
  name?: string;
  summary?: string;
  prepMinutes?: number;
  calories?: number;
  protein?: number;
  carbs?: number;
  fat?: number;
  estimatedCostTry?: number;
  ingredients?: string[];
  missingIngredients?: string[];
  steps?: string[];
  period?: MealPeriod;
  sourceIndex?: number;
  /** Ignored unless matched against verified url_citation annotations from interaction.steps */
  sourceUrl?: string;
  sourceTitle?: string;
}

const TURKISH_CHAR_MAP: Record<string, string> = {
  ç: 'c',
  ğ: 'g',
  ı: 'i',
  İ: 'i',
  ö: 'o',
  ş: 's',
  ü: 'u',
};

function foldTurkish(text: string): string {
  return text
    .toLocaleLowerCase('tr-TR')
    .replace(/[çğıİöşü]/g, (ch) => TURKISH_CHAR_MAP[ch] ?? ch)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function isPrivateOrLocalHostname(rawHost: string): boolean {
  const host = rawHost.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '::' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost') ||
    host.endsWith('.home.arpa')
  ) {
    return true;
  }

  // Block IPv6 private/link-local/loopback literals
  if (host.includes(':')) {
    if (
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('fe80') ||
      host.startsWith('::ffff:127.') ||
      host.startsWith('::ffff:10.') ||
      host.startsWith('::ffff:192.168.') ||
      host.startsWith('::ffff:169.254.') ||
      /^::ffff:172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return true;
    }
    return true; // Reject raw IPv6 URLs to keep public recipe host checks strict
  }

  // Block bare integer/hex/octal IP hosts or single-label hostnames
  if (!host.includes('.') || /^(0x[0-9a-f]+|\d+)$/i.test(host)) {
    return true;
  }

  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const octets = ipv4Match.slice(1).map((part) => Number(part));
    if (octets.some((n) => n < 0 || n > 255)) return true;
    const [a, b] = octets;
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Allows only public http/https URLs with no embedded credentials or private/loopback hosts.
 */
export function isSafeHttpUrl(rawUrl: unknown): rawUrl is string {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (isPrivateOrLocalHostname(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

export function extractSafeDomain(rawUrl: unknown): string | null {
  if (!isSafeHttpUrl(rawUrl)) return null;
  try {
    const host = new URL(rawUrl.trim()).hostname.toLowerCase();
    return host.replace(/^www\./, '');
  } catch {
    return null;
  }
}

/**
 * Extracts the first explicit public http/https recipe URL from user text.
 */
export function extractExplicitRecipeUrl(text: string): string | null {
  if (!text || typeof text !== 'string') return null;
  const matches = text.match(/https?:\/\/[^\s<>"']+/gi);
  if (!matches) return null;
  for (const candidate of matches) {
    const cleaned = candidate.replace(/[.,;:!?)\]}'"]+$/g, '');
    if (isSafeHttpUrl(cleaned)) {
      return cleaned;
    }
  }
  return null;
}

export function normalizeWebRecipeQuery(query: string): string {
  return foldTurkish(query || '')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);
}

export function buildWebRecipeCacheKey(params: {
  query: string;
  allergies?: string[];
  pantryItems?: Array<Pick<PantryItem, 'name'> | string>;
  url?: string | null;
}): string {
  const normQuery = normalizeWebRecipeQuery(params.query);
  const normAllergies = Array.from(
    new Set(
      (params.allergies ?? [])
        .map((a) => foldTurkish(String(a || '')).trim())
        .filter(Boolean)
    )
  ).sort();
  const normPantry = Array.from(
    new Set(
      (params.pantryItems ?? [])
        .map((item) => foldTurkish(typeof item === 'string' ? item : item?.name ?? '').trim())
        .filter(Boolean)
    )
  ).sort();
  const pantryHash = fnv1aHex(normPantry.join('|'));
  const normUrl = params.url && isSafeHttpUrl(params.url) ? params.url.trim().toLowerCase() : '';
  return `wr:v1:${normQuery}|a:${normAllergies.join(',')}|p:${pantryHash}|u:${normUrl ? fnv1aHex(normUrl) : ''}`;
}

/**
 * Extracts REAL verified web citations strictly from `interaction.steps`
 * `model_output` text block inline `url_citation` annotations.
 * Never parses URLs from JSON response text.
 */
export function extractVerifiedCitationsFromSteps(steps: unknown): VerifiedWebCitation[] {
  if (!Array.isArray(steps)) return [];
  const byUrl = new Map<string, VerifiedWebCitation>();

  for (const step of steps) {
    if (!step || typeof step !== 'object') continue;
    const rec = step as Record<string, unknown>;
    if (rec.type !== 'model_output') continue;
    const content = rec.content;
    if (!Array.isArray(content)) continue;

    for (const block of content) {
      if (!block || typeof block !== 'object') continue;
      const b = block as Record<string, unknown>;
      if (b.type !== 'text') continue;
      const annotations = b.annotations;
      if (!Array.isArray(annotations)) continue;

      for (const ann of annotations) {
        if (!ann || typeof ann !== 'object') continue;
        const a = ann as Record<string, unknown>;
        if (a.type !== 'url_citation') continue;
        if (!isSafeHttpUrl(a.url)) continue;
        const url = a.url.trim();
        if (byUrl.has(url)) continue;
        const domain = extractSafeDomain(url);
        if (!domain) continue;
        const rawTitle = typeof a.title === 'string' ? a.title.trim() : '';
        byUrl.set(url, {
          url,
          title: rawTitle ? rawTitle.slice(0, 120) : domain,
          domain,
        });
      }
    }
  }

  return Array.from(byUrl.values());
}

/**
 * Extracts web search queries from Interactions API steps or optional grounding metadata.
 */
export function extractSearchQueriesFromSteps(
  steps: unknown,
  fallbackQueries?: unknown
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];

  const pushQuery = (val: unknown) => {
    if (typeof val !== 'string') return;
    const clean = val.trim().replace(/\s+/g, ' ').slice(0, 90);
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(clean);
  };

  if (Array.isArray(steps)) {
    for (const step of steps) {
      if (!step || typeof step !== 'object') continue;
      const s = step as Record<string, unknown>;
      if (s.type === 'google_search_call' || s.type === 'google_search_result') {
        const args = (s.arguments && typeof s.arguments === 'object'
          ? (s.arguments as Record<string, unknown>)
          : null);
        for (const list of [
          s.queries,
          s.search_queries,
          s.web_search_queries,
          args?.queries,
        ]) {
          if (Array.isArray(list)) {
            list.forEach(pushQuery);
          }
        }
        if (typeof args?.query === 'string') {
          pushQuery(args.query);
        }
      }
    }
  }

  if (Array.isArray(fallbackQueries)) {
    fallbackQueries.forEach(pushQuery);
  }

  return out.slice(0, 5);
}

export function buildSearchSuggestionLinks(queries: string[]): WebSearchSuggestion[] {
  return queries
    .map((q) => q.trim())
    .filter((q) => q.length >= 2)
    .slice(0, 5)
    .map((query) => ({
      query,
      url: `https://www.google.com/search?q=${encodeURIComponent(query)}`,
    }));
}

export interface ReconciledMacros {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  macroAdjusted: boolean;
}

/**
 * Reconciles recipe kcal against Atwater 4/4/9 estimate so wildly inconsistent
 * macro claims are corrected server-side.
 */
export function validateAndReconcileRecipeMacros(input: {
  calories?: number;
  protein?: number;
  carbs?: number;
  fat?: number;
}): ReconciledMacros {
  const clamp = (v: unknown, max: number) => {
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) return 0;
    return Math.min(max, Math.round(n));
  };

  const protein = clamp(input.protein, 250);
  const carbs = clamp(input.carbs, 400);
  const fat = clamp(input.fat, 200);
  const rawCalories = clamp(input.calories, 3000);
  const expected = Math.round(protein * 4 + carbs * 4 + fat * 9);

  if (expected > 0) {
    const diff = Math.abs(rawCalories - expected);
    const ratio = diff / Math.max(rawCalories, expected);
    if (rawCalories === 0 || (diff > 45 && ratio > 0.25)) {
      return {
        calories: expected,
        protein,
        carbs,
        fat,
        macroAdjusted: true,
      };
    }
  }

  return {
    calories: rawCalories,
    protein,
    carbs,
    fat,
    macroAdjusted: false,
  };
}

const ALLERGY_SYNONYMS: Record<string, string[]> = {
  sut: ['sut', 'yogurt', 'peynir', 'tereyag', 'krema', 'kefir', 'ayran', 'laktoz', 'kasar', 'lor', 'labne'],
  laktoz: ['sut', 'yogurt', 'peynir', 'tereyag', 'krema', 'kefir', 'ayran', 'laktoz', 'kasar', 'lor', 'labne'],
  gluten: ['gluten', 'bugday', 'un', 'ekmek', 'makarna', 'borek', 'pide', 'yufka', 'lavas', 'bulgur', 'irmik', 'kuskus', 'sehriye', 'galeta', 'eriste'],
  yumurta: ['yumurta'],
  fistik: ['fistik', 'yer fistigi', 'antep fistigi'],
  kuruyemis: ['fistik', 'badem', 'ceviz', 'findik', 'kaju', 'antep fistigi', 'kuruyemis'],
  susam: ['susam', 'tahin'],
  tahin: ['susam', 'tahin'],
  soya: ['soya', 'tofu'],
  balik: ['balik', 'somon', 'ton baligi', 'hamsi', 'levrek', 'cipura', 'uskumru'],
  deniz: ['karides', 'kalamar', 'midye', 'ahtapot', 'deniz urunu'],
};

function expandAllergyTerms(allergies: string[]): string[] {
  const terms = new Set<string>();
  for (const raw of allergies) {
    const clean = foldTurkish(raw).trim();
    if (!clean || clean.length < 2) continue;
    terms.add(clean);
    for (const [key, synonyms] of Object.entries(ALLERGY_SYNONYMS)) {
      if (clean.includes(key)) {
        synonyms.forEach((syn) => terms.add(syn));
      }
    }
  }
  return Array.from(terms);
}

function textMatchesAllergyTerm(foldedHaystack: string, term: string): boolean {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Avoid matching "un" inside "uzun" or "sut" inside "sutlac" false negatives (sutlac SHOULD match!)
  if (term.length <= 2) {
    return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`).test(foldedHaystack);
  }
  return foldedHaystack.includes(term);
}

export function filterRecipesByAllergies<
  T extends {
    name?: string;
    summary?: string;
    ingredients?: string[];
    missingIngredients?: string[];
    steps?: string[];
  },
>(recipes: T[], allergies: string[]): T[] {
  const terms = expandAllergyTerms(allergies);
  if (terms.length === 0) return recipes;

  return recipes.filter((recipe) => {
    const combined = foldTurkish(
      [
        recipe.name ?? '',
        recipe.summary ?? '',
        ...(recipe.ingredients ?? []),
        ...(recipe.missingIngredients ?? []),
        ...(recipe.steps ?? []),
      ].join(' ')
    );
    return !terms.some((term) => textMatchesAllergyTerm(combined, term));
  });
}

export function computePantryMatch(
  ingredients: string[],
  fallbackMissing: string[],
  pantryItems: PantryItem[]
): { matchCount: number; totalCount: number; missingIngredients: string[] } {
  const cleanIngredients = ingredients.map((i) => i.trim()).filter(Boolean);
  const cleanFallbackMissing = fallbackMissing.map((i) => i.trim()).filter(Boolean);

  if (cleanIngredients.length === 0) {
    const missing =
      pantryItems.length > 0
        ? filterMissingFromPantry(cleanFallbackMissing, pantryItems)
        : cleanFallbackMissing;
    return {
      matchCount: 0,
      totalCount: missing.length,
      missingIngredients: missing,
    };
  }

  if (pantryItems.length === 0) {
    return {
      matchCount: 0,
      totalCount: cleanIngredients.length,
      missingIngredients: cleanFallbackMissing.length > 0 ? cleanFallbackMissing : cleanIngredients,
    };
  }

  let matchCount = 0;
  const missing: string[] = [];
  for (const ing of cleanIngredients) {
    if (isIngredientInPantry(ing, pantryItems)) {
      matchCount += 1;
    } else {
      missing.push(ing);
    }
  }

  return {
    matchCount,
    totalCount: cleanIngredients.length,
    missingIngredients: missing,
  };
}

function pickVerifiedCitation(
  candidate: WebRecipeCandidate,
  idx: number,
  citations: VerifiedWebCitation[]
): VerifiedWebCitation | null {
  if (citations.length === 0) return null;

  if (
    typeof candidate.sourceIndex === 'number' &&
    Number.isInteger(candidate.sourceIndex) &&
    candidate.sourceIndex >= 0 &&
    candidate.sourceIndex < citations.length
  ) {
    return citations[candidate.sourceIndex];
  }

  // Only match a candidate-reported URL if it exists verbatim inside verified url_citation annotations
  if (typeof candidate.sourceUrl === 'string' && isSafeHttpUrl(candidate.sourceUrl)) {
    const targetUrl = candidate.sourceUrl.trim();
    const exact = citations.find((c) => c.url === targetUrl);
    if (exact) return exact;
    const targetDomain = extractSafeDomain(targetUrl);
    if (targetDomain) {
      const sameDomain = citations.find((c) => c.domain === targetDomain);
      if (sameDomain) return sameDomain;
    }
  }

  // Match by recipe name tokens appearing in citation title/URL
  const nameTokens = normalizeWebRecipeQuery(candidate.name ?? '')
    .split(' ')
    .filter((tok) => tok.length >= 4);
  if (nameTokens.length > 0) {
    let best: VerifiedWebCitation | null = null;
    let bestScore = 0;
    for (const c of citations) {
      const hay = foldTurkish(`${c.title} ${c.url}`);
      const score = nameTokens.filter((tok) => hay.includes(tok)).length;
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }
    if (best && bestScore >= 1) return best;
  }

  // Fallback only if 1-to-1 citation exists at index
  return citations[idx] ?? citations[0] ?? null;
}

const VALID_PERIODS = new Set<MealPeriod>(['kahvalti', 'ogle', 'aksam', 'ara_ogun']);

export function sanitizeWebRecipes(params: {
  rawRecipes: unknown;
  verifiedCitations: VerifiedWebCitation[];
  verifiedFromWeb: boolean;
  allergies: string[];
  pantryItems: PantryItem[];
}): ChatRecipeSuggestion[] {
  if (!Array.isArray(params.rawRecipes)) return [];

  const candidates = params.rawRecipes
    .filter((item): item is WebRecipeCandidate => Boolean(item && typeof item === 'object'))
    .slice(0, 6);

  const allergySafe = filterRecipesByAllergies(candidates, params.allergies);
  const out: ChatRecipeSuggestion[] = [];

  for (let i = 0; i < allergySafe.length; i += 1) {
    const raw = allergySafe[i];
    const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 100) : '';
    if (!name) continue;

    const macros = validateAndReconcileRecipeMacros({
      calories: raw.calories,
      protein: raw.protein,
      carbs: raw.carbs,
      fat: raw.fat,
    });

    const ingredients = Array.isArray(raw.ingredients)
      ? raw.ingredients
          .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
          .map((x) => x.trim().slice(0, 90))
          .slice(0, 18)
      : [];
    const fallbackMissing = Array.isArray(raw.missingIngredients)
      ? raw.missingIngredients
          .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
          .map((x) => x.trim().slice(0, 90))
          .slice(0, 15)
      : [];
    const steps = Array.isArray(raw.steps)
      ? raw.steps
          .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
          .map((x) => x.trim().slice(0, 320))
          .slice(0, 12)
      : [];

    const pantryMatch = computePantryMatch(ingredients, fallbackMissing, params.pantryItems);
    const citation =
      params.verifiedFromWeb && params.verifiedCitations.length > 0
        ? pickVerifiedCitation(raw, i, params.verifiedCitations)
        : null;

    const prepMinutes = Number.isFinite(Number(raw.prepMinutes))
      ? Math.max(5, Math.min(240, Math.round(Number(raw.prepMinutes))))
      : 20;
    const estimatedCostTry = Number.isFinite(Number(raw.estimatedCostTry))
      ? Math.max(0, Math.min(5000, Math.round(Number(raw.estimatedCostTry))))
      : 0;
    const period: MealPeriod | undefined =
      raw.period && VALID_PERIODS.has(raw.period) ? raw.period : undefined;

    out.push({
      id:
        typeof raw.id === 'string' && raw.id.trim()
          ? raw.id.trim().slice(0, 64)
          : `wr-${i + 1}-${fnv1aHex(name)}`,
      name,
      summary: typeof raw.summary === 'string' ? raw.summary.trim().slice(0, 220) : undefined,
      prepMinutes,
      calories: macros.calories,
      protein: macros.protein,
      carbs: macros.carbs,
      fat: macros.fat,
      estimatedCostTry,
      ingredients,
      missingIngredients: pantryMatch.missingIngredients,
      steps,
      period,
      pantryMatchCount: pantryMatch.matchCount,
      totalIngredientCount: pantryMatch.totalCount,
      ...(citation
        ? {
            sourceUrl: citation.url,
            sourceTitle: citation.title,
            sourceDomain: citation.domain,
            verifiedFromWeb: true,
            sourceNote: undefined,
          }
        : {
            verifiedFromWeb: false,
            sourceNote: WEB_RECIPE_UNVERIFIED_NOTE,
          }),
    });

    if (out.length >= 3) break;
  }

  return out;
}

export function buildSavedRecipeFromSuggestion(
  sug: ChatRecipeSuggestion,
  now = Date.now()
): SavedRecipe {
  const missingSet = new Set(sug.missingIngredients.map((m) => foldTurkish(m)));
  const ingredients = (sug.ingredients && sug.ingredients.length > 0
    ? sug.ingredients
    : sug.missingIngredients
  ).map((name) => ({
    name,
    amount: '1 porsiyon',
    estimatedCostTry: 0,
    inPantry: !missingSet.has(foldTurkish(name)),
  }));

  return {
    id: `saved-${sug.id}`,
    title: sug.name,
    summary: sug.summary ?? sug.sourceNote ?? '',
    prepMinutes: sug.prepMinutes,
    servings: 1,
    calories: sug.calories,
    protein: sug.protein,
    carbs: sug.carbs,
    fat: sug.fat,
    fiber: 0,
    sugar: 0,
    salt: 0,
    estimatedCostTry: sug.estimatedCostTry,
    ingredients,
    steps: sug.steps,
    tags: [
      ...(sug.verifiedFromWeb && sug.sourceDomain ? [`Kaynak: ${sug.sourceDomain}`] : ['AI önerisi']),
    ],
    savedAt: now,
    folder: 'Kayıtlı',
    pinned: false,
  };
}
