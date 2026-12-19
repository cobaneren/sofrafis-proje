import {
  CURRENT_SCHEMA_VERSION,
  type AppState,
  type FastingState,
  type OverviewCardConfig,
  type OverviewCardId,
  type UserPreferences,
  type UserProfile,
} from '../types/app.ts';
import { DEFAULT_RECIPE_FOLDERS } from './chef.ts';

export const STORAGE_KEY = 'sofrafis_state_v1';

export function getStorageKeyForUser(userId?: string | null): string {
  if (userId && userId.trim().length > 0) {
    return `${STORAGE_KEY}_${userId.trim()}`;
  }
  return `${STORAGE_KEY}_guest`;
}

export function detectDeviceTimeZone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (typeof tz === 'string' && tz.length >= 2 && tz.length <= 64) {
      return tz;
    }
  } catch {
    // Fallback below
  }
  return 'Europe/Istanbul';
}

export function createDefaultPreferences(): UserPreferences {
  return {
    hapticsEnabled: true,
    soundEnabled: true,
    timeFormat: '24h',
    timeZone: detectDeviceTimeZone(),
    lastActiveAt: Date.now(),
  };
}

export function normalizePreferences(candidate: unknown): UserPreferences {
  const defaults = createDefaultPreferences();
  if (!candidate || typeof candidate !== 'object') return defaults;
  const rec = candidate as Record<string, unknown>;
  return {
    hapticsEnabled:
      typeof rec.hapticsEnabled === 'boolean'
        ? rec.hapticsEnabled
        : defaults.hapticsEnabled,
    soundEnabled:
      typeof rec.soundEnabled === 'boolean'
        ? rec.soundEnabled
        : defaults.soundEnabled,
    timeFormat: rec.timeFormat === '12h' ? '12h' : '24h',
    timeZone:
      typeof rec.timeZone === 'string' && rec.timeZone.length >= 2 && rec.timeZone.length <= 64
        ? rec.timeZone
        : defaults.timeZone,
    lastActiveAt:
      typeof rec.lastActiveAt === 'number' && Number.isFinite(rec.lastActiveAt)
        ? rec.lastActiveAt
        : Date.now(),
  };
}

export const DEFAULT_OVERVIEW_CARDS: OverviewCardConfig[] = [
  { id: 'macros', visible: true, pinned: false },
  { id: 'meals', visible: true, pinned: false },
  { id: 'water', visible: true, pinned: false },
  { id: 'budget', visible: true, pinned: false },
  { id: 'workouts', visible: false, pinned: false },
  { id: 'calendar', visible: false, pinned: false },
  { id: 'weight', visible: false, pinned: false },
  { id: 'pantry', visible: false, pinned: false },
  { id: 'coach', visible: false, pinned: false },
  { id: 'fasting', visible: true, pinned: false },
  { id: 'calories', visible: true, pinned: false },
];

export function createDefaultOverviewCards(): OverviewCardConfig[] {
  return DEFAULT_OVERVIEW_CARDS.map((card) => ({ ...card }));
}

export function createDefaultFastingState(): FastingState {
  return {
    enabled: false,
    planHours: 16,
    isActive: false,
    startedAt: null,
    completedCount: 0,
  };
}

export function normalizeOverviewCards(
  candidate: unknown
): OverviewCardConfig[] {
  const validIds = new Set<OverviewCardId>(DEFAULT_OVERVIEW_CARDS.map((c) => c.id));
  const result: OverviewCardConfig[] = [];
  const seen = new Set<OverviewCardId>();

  if (Array.isArray(candidate)) {
    for (const item of candidate) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const id = rec.id as OverviewCardId;
      if (!validIds.has(id) || seen.has(id)) continue;
      seen.add(id);
      result.push({
        id,
        visible: typeof rec.visible === 'boolean' ? rec.visible : true,
        pinned: typeof rec.pinned === 'boolean' ? rec.pinned : false,
      });
    }
  }

  for (const fallback of DEFAULT_OVERVIEW_CARDS) {
    if (!seen.has(fallback.id)) {
      result.push({ ...fallback });
    }
  }

  return result;
}

export interface StorageSaveResult {
  ok: boolean;
  quotaExceeded: boolean;
  errorMessage?: string;
}

export function createDefaultProfile(): UserProfile {
  return {
    name: '',
    sex: 'female',
    age: 28,
    heightCm: 165,
    weightKg: 64,
    goalWeightKg: 62,
    activityLevel: 1.55,
    goal: 'maintain',
    isPregnant: false,
    isBreastfeeding: false,
    monthlyBudgetTry: 12000,
    waterTargetGlasses: 8,
    allergies: [],
    manualTargets: null,
    onboardingCompleted: false,
  };
}

export function createEmptyState(theme: 'dark' | 'light' = 'dark'): AppState {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    theme,
    preferences: createDefaultPreferences(),
    profile: createDefaultProfile(),
    meals: [],
    workouts: [],
    expenses: [],
    pantryItems: [],
    waterByDate: {},
    waterLogsByDate: {},
    dailyNotesByDate: {},
    calendarEvents: [],
    dismissedCoachAlerts: {},
    coachMode: 'all',
    coachTopicCooldownUntil: {},
    coachDailyShownByDate: {},
    weights: [],
    coachCache: null,
    overviewCards: createDefaultOverviewCards(),
    fasting: createDefaultFastingState(),
    approvedTargetOverride: null,
    dismissedSuggestionWeekKey: null,
    chefThreads: [],
    activeChefThreadId: null,
    savedRecipes: [],
    recipeFolders: [...DEFAULT_RECIPE_FOLDERS],
    shoppingList: [],
    isDemoActive: false,
  };
}

export function isValidAppState(candidate: unknown): candidate is AppState {
  if (!candidate || typeof candidate !== 'object') return false;
  const obj = candidate as Record<string, unknown>;
  if (typeof obj.schemaVersion !== 'number') return false;
  if (!obj.profile || typeof obj.profile !== 'object') return false;
  if (!Array.isArray(obj.meals) || !Array.isArray(obj.expenses)) return false;
  if (!obj.waterByDate || typeof obj.waterByDate !== 'object') return false;
  if (!Array.isArray(obj.weights)) return false;
  return true;
}

export function normalizeAppState(parsed: Partial<AppState>): AppState {
  const rawFasting = parsed.fasting;
  const planHours =
    rawFasting?.planHours === 14 || rawFasting?.planHours === 18
      ? rawFasting.planHours
      : 16;
  const savedFolders = Array.isArray(parsed.recipeFolders)
    ? parsed.recipeFolders.filter(
        (f): f is string => typeof f === 'string' && f.trim().length > 0
      )
    : [];
  const mergedFolders = Array.from(new Set([...DEFAULT_RECIPE_FOLDERS, ...savedFolders]));
  const theme = parsed.theme === 'light' ? 'light' : 'dark';

  return {
    ...createEmptyState(theme),
    ...parsed,
    theme,
    preferences: normalizePreferences(parsed.preferences),
    workouts: Array.isArray(parsed.workouts) ? parsed.workouts : [],
    pantryItems: Array.isArray(parsed.pantryItems) ? parsed.pantryItems : [],
    waterLogsByDate:
      parsed.waterLogsByDate && typeof parsed.waterLogsByDate === 'object'
        ? parsed.waterLogsByDate
        : {},
    dailyNotesByDate:
      parsed.dailyNotesByDate && typeof parsed.dailyNotesByDate === 'object'
        ? parsed.dailyNotesByDate
        : {},
    calendarEvents: Array.isArray(parsed.calendarEvents) ? parsed.calendarEvents : [],
    dismissedCoachAlerts:
      parsed.dismissedCoachAlerts && typeof parsed.dismissedCoachAlerts === 'object'
        ? parsed.dismissedCoachAlerts
        : {},
    coachMode:
      parsed.coachMode === 'important' || parsed.coachMode === 'off'
        ? parsed.coachMode
        : 'all',
    coachTopicCooldownUntil:
      parsed.coachTopicCooldownUntil && typeof parsed.coachTopicCooldownUntil === 'object'
        ? parsed.coachTopicCooldownUntil
        : {},
    coachDailyShownByDate:
      parsed.coachDailyShownByDate && typeof parsed.coachDailyShownByDate === 'object'
        ? parsed.coachDailyShownByDate
        : {},
    overviewCards: normalizeOverviewCards(parsed.overviewCards),
    fasting: {
      ...createDefaultFastingState(),
      ...(rawFasting && typeof rawFasting === 'object' ? rawFasting : {}),
      planHours,
    },
    approvedTargetOverride: parsed.approvedTargetOverride ?? null,
    dismissedSuggestionWeekKey: parsed.dismissedSuggestionWeekKey ?? null,
    chefThreads: Array.isArray(parsed.chefThreads) ? parsed.chefThreads : [],
    activeChefThreadId:
      typeof parsed.activeChefThreadId === 'string' ? parsed.activeChefThreadId : null,
    savedRecipes: Array.isArray(parsed.savedRecipes) ? parsed.savedRecipes : [],
    recipeFolders: mergedFolders,
    shoppingList: Array.isArray(parsed.shoppingList) ? parsed.shoppingList : [],
    schemaVersion: CURRENT_SCHEMA_VERSION,
    profile: {
      ...createDefaultProfile(),
      ...(parsed.profile && typeof parsed.profile === 'object' ? parsed.profile : {}),
      allergies: Array.isArray(parsed.profile?.allergies)
        ? parsed.profile.allergies.filter((a): a is string => typeof a === 'string')
        : [],
    },
  };
}

export function loadAppState(userId?: string | null): AppState | null {
  try {
    const key = getStorageKeyForUser(userId);
    let raw = window.localStorage.getItem(key);
    // One-time migration for legacy guest state so existing local data isn't lost
    if (!raw && !userId) {
      raw = window.localStorage.getItem(STORAGE_KEY);
    }
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isValidAppState(parsed)) return null;
    return normalizeAppState(parsed);
  } catch {
    return null;
  }
}

/**
 * Persists versioned app state safely per user ID, ensuring photos/data URLs are never saved
 * and surfacing a clear warning if localStorage quota is exceeded.
 */
export function saveAppState(
  state: AppState,
  userId?: string | null
): StorageSaveResult {
  try {
    const key = getStorageKeyForUser(userId);
    const serialized = JSON.stringify({
      ...state,
      preferences: {
        ...normalizePreferences(state.preferences),
        lastActiveAt: Date.now(),
      },
      schemaVersion: CURRENT_SCHEMA_VERSION,
    });
    window.localStorage.setItem(key, serialized);
    return { ok: true, quotaExceeded: false };
  } catch (err) {
    const isQuota =
      err instanceof DOMException &&
      (err.name === 'QuotaExceededError' ||
        err.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
        err.code === 22);
    return {
      ok: false,
      quotaExceeded: isQuota,
      errorMessage: isQuota
        ? 'Tarayıcı depolama alanı doldu. Eski kayıtları temizleyebilir veya JSON yedeği alabilirsin.'
        : 'Veriler kaydedilirken bir sorun oluştu. Tarayıcı depolama izinlerini kontrol et.',
    };
  }
}
