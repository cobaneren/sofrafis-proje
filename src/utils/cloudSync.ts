import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase.ts';
import type {
  AppState,
  CalendarEvent,
  ChefThread,
  ExpenseEntry,
  MealEntry,
  PantryItem,
  SavedRecipe,
  ShoppingListItem,
  WaterLogEntry,
  WeightEntry,
  WorkoutEntry,
} from '../types/app.ts';
import {
  createEmptyState,
  normalizeAppState,
  normalizePreferences,
} from './storage.ts';

export type BucketName =
  | 'meals'
  | 'workouts'
  | 'expenses'
  | 'pantry'
  | 'shopping'
  | 'calendar'
  | 'water'
  | 'weights'
  | 'notes'
  | 'recipes'
  | 'chef';

const ALL_BUCKETS: BucketName[] = [
  'meals',
  'workouts',
  'expenses',
  'pantry',
  'shopping',
  'calendar',
  'water',
  'weights',
  'notes',
  'recipes',
  'chef',
];

const MAX_BUCKET_ENTRIES = 500;

export interface CloudUserMeta {
  email?: string | null;
  displayName?: string | null;
}

export interface CloudLoadResult {
  state: AppState | null;
  exists: boolean;
  hashes: Record<string, string>;
  existingBuckets: Set<string>;
}

/**
 * Recursively strips `undefined` values so Firestore accepts all payloads cleanly.
 */
function sanitizeForFirestore<T>(value: T): T {
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => sanitizeForFirestore(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = sanitizeForFirestore(v);
      }
    }
    return out as T;
  }
  return value;
}

function buildAccountPayload(state: AppState, userMeta: CloudUserMeta) {
  const prefs = normalizePreferences(state.preferences);
  const safeFolders = Array.isArray(state.recipeFolders)
    ? state.recipeFolders
        .filter((f): f is string => typeof f === 'string' && f.trim().length > 0)
        .map((f) => f.trim().slice(0, 64))
        .slice(0, 30)
    : [];
  const safeOverviewCards = Array.isArray(state.overviewCards)
    ? state.overviewCards.slice(0, 20)
    : [];

  return sanitizeForFirestore({
    email: userMeta.email ? userMeta.email.slice(0, 254) : null,
    displayName: userMeta.displayName ? userMeta.displayName.slice(0, 120) : null,
    theme: state.theme === 'light' ? 'light' : 'dark',
    hapticsEnabled: Boolean(prefs.hapticsEnabled),
    soundEnabled: Boolean(prefs.soundEnabled),
    timeFormat: prefs.timeFormat === '12h' ? '12h' : '24h',
    timeZone:
      typeof prefs.timeZone === 'string' && prefs.timeZone.length >= 2
        ? prefs.timeZone.slice(0, 64)
        : 'Europe/Istanbul',
    coachMode:
      state.coachMode === 'important' || state.coachMode === 'off'
        ? state.coachMode
        : 'all',
    isDemoActive: Boolean(state.isDemoActive),
    profile: state.profile,
    fasting: state.fasting,
    overviewCards: safeOverviewCards,
    recipeFolders: safeFolders,
    approvedTargetOverride: state.approvedTargetOverride ?? null,
    dismissedSuggestionWeekKey: state.dismissedSuggestionWeekKey
      ? state.dismissedSuggestionWeekKey.slice(0, 32)
      : null,
    lastActiveAt: Date.now(),
  });
}

interface BucketDataPayload {
  entries?: Record<string, unknown>[];
  records?: Record<string, unknown>;
}

function extractBucketPayload(state: AppState, bucket: BucketName): BucketDataPayload {
  switch (bucket) {
    case 'meals':
      return {
        entries: sanitizeForFirestore(
          (state.meals ?? []).slice(-MAX_BUCKET_ENTRIES)
        ) as unknown as Record<string, unknown>[],
      };
    case 'workouts':
      return {
        entries: sanitizeForFirestore(
          (state.workouts ?? []).slice(-MAX_BUCKET_ENTRIES)
        ) as unknown as Record<string, unknown>[],
      };
    case 'expenses':
      return {
        entries: sanitizeForFirestore(
          (state.expenses ?? []).slice(-MAX_BUCKET_ENTRIES)
        ) as unknown as Record<string, unknown>[],
      };
    case 'pantry':
      return {
        entries: sanitizeForFirestore(
          (state.pantryItems ?? []).slice(-MAX_BUCKET_ENTRIES)
        ) as unknown as Record<string, unknown>[],
      };
    case 'shopping':
      return {
        entries: sanitizeForFirestore(
          (state.shoppingList ?? []).slice(-MAX_BUCKET_ENTRIES)
        ) as unknown as Record<string, unknown>[],
      };
    case 'calendar':
      return {
        entries: sanitizeForFirestore(
          (state.calendarEvents ?? []).slice(-MAX_BUCKET_ENTRIES)
        ) as unknown as Record<string, unknown>[],
      };
    case 'water':
      return {
        records: sanitizeForFirestore({
          waterByDate: state.waterByDate ?? {},
          waterLogsByDate: state.waterLogsByDate ?? {},
        }),
      };
    case 'weights':
      return {
        entries: sanitizeForFirestore(
          (state.weights ?? []).slice(-MAX_BUCKET_ENTRIES)
        ) as unknown as Record<string, unknown>[],
      };
    case 'notes':
      return {
        records: sanitizeForFirestore({
          dailyNotesByDate: state.dailyNotesByDate ?? {},
          dismissedCoachAlerts: state.dismissedCoachAlerts ?? {},
          coachTopicCooldownUntil: state.coachTopicCooldownUntil ?? {},
          coachDailyShownByDate: state.coachDailyShownByDate ?? {},
        }),
      };
    case 'recipes':
      return {
        entries: sanitizeForFirestore(
          (state.savedRecipes ?? []).slice(-MAX_BUCKET_ENTRIES)
        ) as unknown as Record<string, unknown>[],
      };
    case 'chef':
      return {
        entries: sanitizeForFirestore(
          (state.chefThreads ?? []).slice(-50)
        ) as unknown as Record<string, unknown>[],
        records: sanitizeForFirestore({
          activeChefThreadId: state.activeChefThreadId ?? null,
        }),
      };
  }
}

export function buildStateHashes(
  state: AppState,
  userMeta: CloudUserMeta
): Record<string, string> {
  const account = buildAccountPayload(state, userMeta);
  const { lastActiveAt: _ignored, ...stableAccount } = account;
  const hashes: Record<string, string> = {
    account: JSON.stringify(stableAccount),
  };
  for (const bucket of ALL_BUCKETS) {
    hashes[bucket] = JSON.stringify(extractBucketPayload(state, bucket));
  }
  return hashes;
}

export async function loadUserCloudState(
  uid: string,
  userMeta: CloudUserMeta
): Promise<CloudLoadResult> {
  const accountPath = `users/${uid}`;
  let accountSnap;
  try {
    accountSnap = await getDoc(doc(db, 'users', uid));
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, accountPath);
  }

  if (!accountSnap.exists()) {
    return {
      state: null,
      exists: false,
      hashes: {},
      existingBuckets: new Set<string>(),
    };
  }

  const accountData = accountSnap.data();
  const bucketsPath = `users/${uid}/buckets`;
  let bucketsSnap;
  try {
    const q = query(
      collection(db, 'users', uid, 'buckets'),
      where('ownerId', '==', uid),
      limit(15)
    );
    bucketsSnap = await getDocs(q);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, bucketsPath);
  }

  const base = createEmptyState(accountData.theme === 'light' ? 'light' : 'dark');
  const existingBuckets = new Set<string>();

  const merged: Partial<AppState> = {
    ...base,
    theme: accountData.theme === 'light' ? 'light' : 'dark',
    preferences: normalizePreferences({
      hapticsEnabled: accountData.hapticsEnabled,
      soundEnabled: accountData.soundEnabled,
      timeFormat: accountData.timeFormat,
      timeZone: accountData.timeZone,
      lastActiveAt: accountData.lastActiveAt,
    }),
    coachMode: accountData.coachMode,
    isDemoActive: Boolean(accountData.isDemoActive),
    profile: accountData.profile,
    fasting: accountData.fasting,
    overviewCards: accountData.overviewCards,
    recipeFolders: accountData.recipeFolders,
    approvedTargetOverride: accountData.approvedTargetOverride ?? null,
    dismissedSuggestionWeekKey: accountData.dismissedSuggestionWeekKey ?? null,
  };

  for (const bDoc of bucketsSnap.docs) {
    const bucketId = bDoc.id as BucketName;
    existingBuckets.add(bucketId);
    const data = bDoc.data();
    switch (bucketId) {
      case 'meals':
        if (Array.isArray(data.entries)) merged.meals = data.entries as MealEntry[];
        break;
      case 'workouts':
        if (Array.isArray(data.entries)) merged.workouts = data.entries as WorkoutEntry[];
        break;
      case 'expenses':
        if (Array.isArray(data.entries)) merged.expenses = data.entries as ExpenseEntry[];
        break;
      case 'pantry':
        if (Array.isArray(data.entries)) merged.pantryItems = data.entries as PantryItem[];
        break;
      case 'shopping':
        if (Array.isArray(data.entries)) merged.shoppingList = data.entries as ShoppingListItem[];
        break;
      case 'calendar':
        if (Array.isArray(data.entries)) merged.calendarEvents = data.entries as CalendarEvent[];
        break;
      case 'water':
        if (data.records && typeof data.records === 'object') {
          const rec = data.records as Record<string, unknown>;
          if (rec.waterByDate && typeof rec.waterByDate === 'object') {
            merged.waterByDate = rec.waterByDate as Record<string, number>;
          }
          if (rec.waterLogsByDate && typeof rec.waterLogsByDate === 'object') {
            merged.waterLogsByDate = rec.waterLogsByDate as Record<string, WaterLogEntry[]>;
          }
        }
        break;
      case 'weights':
        if (Array.isArray(data.entries)) merged.weights = data.entries as WeightEntry[];
        break;
      case 'notes':
        if (data.records && typeof data.records === 'object') {
          const rec = data.records as Record<string, unknown>;
          if (rec.dailyNotesByDate && typeof rec.dailyNotesByDate === 'object') {
            merged.dailyNotesByDate = rec.dailyNotesByDate as Record<string, string>;
          }
          if (rec.dismissedCoachAlerts && typeof rec.dismissedCoachAlerts === 'object') {
            merged.dismissedCoachAlerts = rec.dismissedCoachAlerts as Record<string, string[]>;
          }
          if (rec.coachTopicCooldownUntil && typeof rec.coachTopicCooldownUntil === 'object') {
            merged.coachTopicCooldownUntil = rec.coachTopicCooldownUntil as Record<string, number>;
          }
          if (rec.coachDailyShownByDate && typeof rec.coachDailyShownByDate === 'object') {
            merged.coachDailyShownByDate = rec.coachDailyShownByDate as Record<string, string[]>;
          }
        }
        break;
      case 'recipes':
        if (Array.isArray(data.entries)) merged.savedRecipes = data.entries as SavedRecipe[];
        break;
      case 'chef':
        if (Array.isArray(data.entries)) merged.chefThreads = data.entries as ChefThread[];
        if (data.records && typeof data.records === 'object') {
          const rec = data.records as Record<string, unknown>;
          merged.activeChefThreadId =
            typeof rec.activeChefThreadId === 'string' ? rec.activeChefThreadId : null;
        }
        break;
    }
  }

  const normalized = normalizeAppState(merged);
  return {
    state: normalized,
    exists: true,
    hashes: buildStateHashes(normalized, userMeta),
    existingBuckets,
  };
}

export interface CloudSyncContext {
  accountExists: boolean;
  hashes: Record<string, string>;
  existingBuckets: Set<string>;
}

/**
 * Syncs ONLY dirty account fields and dirty domain buckets to Firestore,
 * strictly matching firestore.rules allowlists and server timestamps.
 */
export async function syncUserCloudState(
  uid: string,
  userMeta: CloudUserMeta,
  state: AppState,
  ctx: CloudSyncContext
): Promise<CloudSyncContext> {
  const nextHashes = buildStateHashes(state, userMeta);
  const nextExistingBuckets = new Set(ctx.existingBuckets);
  let accountExists = ctx.accountExists;

  const accountRef = doc(db, 'users', uid);
  const accountPayload = buildAccountPayload(state, userMeta);

  // First-time creation: atomically create account + non-empty buckets in one writeBatch
  if (!accountExists) {
    const batch = writeBatch(db);
    batch.set(accountRef, {
      ownerId: uid,
      ...accountPayload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    for (const bucket of ALL_BUCKETS) {
      const payload = extractBucketPayload(state, bucket);
      const hasEntries = Array.isArray(payload.entries) && payload.entries.length > 0;
      const hasRecords =
        payload.records !== undefined && Object.keys(payload.records).length > 0;
      if (!hasEntries && !hasRecords) continue;

      const bucketRef = doc(db, 'users', uid, 'buckets', bucket);
      batch.set(bucketRef, {
        ownerId: uid,
        bucket,
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      nextExistingBuckets.add(bucket);
    }

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
    }

    return {
      accountExists: true,
      hashes: nextHashes,
      existingBuckets: nextExistingBuckets,
    };
  }

  // Account already exists: update only if account hash changed
  if (nextHashes.account !== ctx.hashes.account) {
    try {
      await updateDoc(accountRef, {
        ...accountPayload,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
    }
  }

  // Write ONLY dirty buckets
  for (const bucket of ALL_BUCKETS) {
    if (nextHashes[bucket] === ctx.hashes[bucket]) continue;
    const payload = extractBucketPayload(state, bucket);
    const bucketRef = doc(db, 'users', uid, 'buckets', bucket);
    const bucketPath = `users/${uid}/buckets/${bucket}`;

    if (nextExistingBuckets.has(bucket)) {
      try {
        await updateDoc(bucketRef, {
          ...payload,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, bucketPath);
      }
    } else {
      try {
        await setDoc(bucketRef, {
          ownerId: uid,
          bucket,
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        nextExistingBuckets.add(bucket);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, bucketPath);
      }
    }
  }

  return {
    accountExists: true,
    hashes: nextHashes,
    existingBuckets: nextExistingBuckets,
  };
}
