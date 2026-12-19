import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { BarChart3, History, ReceiptText, ShoppingBasket } from 'lucide-react';
import type {
  AiParsedReceipt,
  AppState,
  ChatActionProposal,
  ChatMealPreview,
  ChatRecipeSuggestion,
  ChatShoppingItem,
  ChefMessage,
  ChefMessageUiState,
  ChefSubTab,
  CoachMode,
  ExpenseEntry,
  FastingPlanHours,
  MacroTargets,
  MealEntry,
  MealPeriod,
  NavTab,
  OverviewCardConfig,
  PantryCategory,
  PantryItem,
  ShoppingListItem,
  TimeFormat,
  UserProfile,
  WorkoutEntry,
} from './types/app';
import { createDemoState } from './data/demoData';
import {
  addDaysLocal,
  formatTurkishDateLabel,
  parseLocalDateKey,
  toLocalDateKey,
} from './utils/date';
import {
  buildCoachSignature,
  calculateMonthlyBudget,
  calculateNutritionTargets,
  doesSourceDeductBudget,
  generateCoachSentence,
  sumDailyMeals,
} from './utils/calculations';
import {
  buildWeeklyOneSentenceSummary,
  calculateStreakAndBadges,
  calculateWeeklyTargetSuggestion,
  type WeeklyTargetSuggestion,
} from './utils/progress';
import {
  COACH_TOPIC_COOLDOWN_MS,
  calculateWeeklyCoachReport,
  generateDailyCoachInsights,
  type CoachInsight,
  type MacroMealSuggestion,
} from './utils/coach';
import { buildSavedRecipeFromSuggestion } from './utils/webRecipes';
import {
  MAX_BUDGET_TRY,
  MAX_WATER_GLASSES,
  MIN_BUDGET_TRY,
  MIN_WATER_GLASSES,
  buildCoachChatStarter,
  buildLiveChatContext,
  chatMealToMealDraft,
  recipeSuggestionToMealDraft,
} from './utils/chatActions';
import {
  estimateIngredientPriceTry,
  findMatchingPantryForMeal,
  inferPantryCategory,
  loadUnitPriceMemory,
  normalizeIngredientKey,
  saveUnitPriceMemory,
  updateUnitPriceMemoryMap,
} from './utils/pantry';
import {
  createDefaultOverviewCards,
  createEmptyState,
  loadAppState,
  normalizePreferences,
  saveAppState,
} from './utils/storage';
import {
  auth,
  signInWithGoogle,
  signOutUser,
  testConnection,
} from './firebase';
import {
  loadUserCloudState,
  syncUserCloudState,
  type CloudSyncContext,
} from './utils/cloudSync';
import {
  clearDemoWaterState,
  reconcileExpensesAfterMealDelete,
  reconcileExpensesAfterMealUpdate,
  resolveActiveChefThreadId,
} from './utils/stateIntegrity';
import { setFeedbackConfig, triggerFeedback } from './utils/feedback';
import { handleGlassPointerDown } from './utils/liquidGlass';
import { AppShell } from './components/layout/AppShell';
import { OnboardingFlow } from './components/onboarding/OnboardingFlow';
import { OverviewScreen } from './components/overview/OverviewScreen';
import { WorkoutsDetailPage } from './components/overview/details/WorkoutsDetailPage';
import { ProfileScreen } from './components/profile/ProfileScreen';
import {
  PantryScanSheet,
  type PantryScanMode,
} from './components/chef/PantryScanSheet';
import {
  CalendarReportsScreen,
  type CalendarSegment,
} from './components/calendar/CalendarReportsScreen';
import { ChefHubScreen } from './components/chef/ChefHubScreen';
import type { ReportPeriod } from './components/reports/NutritionReportsPage';
import { QuickAddSheet, type QuickAddTab } from './components/modals/QuickAddSheet';
import { DailyReceiptModal } from './components/modals/DailyReceiptModal';
import { CustomizeOverviewSheet } from './components/overview/CustomizeOverviewSheet';
import { UndoToast, type ToastItem } from './components/ui/UndoToast';

const NutritionReportsPage = lazy(() =>
  import('./components/reports/NutritionReportsPage').then((m) => ({
    default: m.NutritionReportsPage,
  }))
);

function resolveInitialState(): AppState {
  const params = new URLSearchParams(window.location.search);
  const autostart = params.get('autostart') === '1';
  const themeParam = params.get('theme');
  const preferredTheme: 'dark' | 'light' =
    themeParam === 'dark' ? 'dark' : 'light';

  const saved = loadAppState();
  if (saved) {
    if (themeParam === 'light' || themeParam === 'dark') {
      return { ...saved, theme: themeParam };
    }
    return saved;
  }

  if (autostart) {
    return createDemoState(toLocalDateKey(), preferredTheme);
  }

  return createEmptyState(preferredTheme);
}

function defaultPeriodForNow(now: Date = new Date()): MealPeriod {
  const mins = now.getHours() * 60 + now.getMinutes();
  if (mins < 11 * 60) return 'kahvalti';
  if (mins < 16 * 60) return 'ogle';
  if (mins <= 22 * 60 + 30) return 'aksam';
  return 'ara_ogun';
}

export default function App() {
  const todayKey = toLocalDateKey();
  const [state, setState] = useState<AppState>(() => resolveInitialState());
  const [activeTab, setActiveTab] = useState<NavTab>('ozet');
  const [selectedDate, setSelectedDate] = useState<string>(todayKey);
  const [storageWarning, setStorageWarning] = useState<string | null>(null);

  // Composer sheet state
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerTab, setComposerTab] = useState<QuickAddTab>('yaz');
  const [composerPeriod, setComposerPeriod] = useState<MealPeriod>(() => defaultPeriodForNow());
  const [composerText, setComposerText] = useState('');
  const [composerAutoSubmit, setComposerAutoSubmit] = useState(false);

  // AI Şef (Sohbet | Dolap | Liste) & Takvim state
  const [pendingChefPrompt, setPendingChefPrompt] = useState<string | null>(null);
  const [chefSubTab, setChefSubTab] = useState<ChefSubTab>('sohbet');
  const [pantryScanModal, setPantryScanModal] = useState<{
    open: boolean;
    mode: PantryScanMode;
  }>({ open: false, mode: 'photo' });
  const [pendingPantryDeduction, setPendingPantryDeduction] = useState<{
    mealId?: string;
    mealName: string;
    items: PantryItem[];
  } | null>(null);
  const [calendarSegment, setCalendarSegment] = useState<CalendarSegment>('hafta');
  const [reportsSheet, setReportsSheet] = useState<{
    open: boolean;
    period: ReportPeriod;
    backLabel: string;
  }>({ open: false, period: 'hafta', backLabel: 'Geçmiş' });
  const [customizeSheetOpen, setCustomizeSheetOpen] = useState(false);
  const [dailyReceiptOpen, setDailyReceiptOpen] = useState(false);
  const [workoutModalOpen, setWorkoutModalOpen] = useState(false);
  const [chefHistoryOpen, setChefHistoryOpen] = useState(false);
  const [chatInputFocused, setChatInputFocused] = useState(false);

  // Per-user Firebase Auth & Cloud Sync state
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [cloudSyncStatus, setCloudSyncStatus] = useState<'idle' | 'syncing' | 'synced' | 'error'>('idle');
  const cloudCtxRef = useRef<CloudSyncContext>({
    accountExists: false,
    hashes: {},
    existingBuckets: new Set<string>(),
  });
  const hydratingCloudRef = useRef(false);
  const cloudSyncTimerRef = useRef<number | null>(null);
  const activeUidRef = useRef<string | null>(null);

  const [toast, setToast] = useState<ToastItem | null>(null);
  const undoSnapshotRef = useRef<AppState | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const preferences = useMemo(
    () => normalizePreferences(state.preferences),
    [state.preferences]
  );

  // Keep tactile haptics & sound synthesizer in sync with user preferences
  useEffect(() => {
    setFeedbackConfig({
      hapticsEnabled: preferences.hapticsEnabled,
      soundEnabled: preferences.soundEnabled,
    });
  }, [preferences.hapticsEnabled, preferences.soundEnabled]);

  // Verify Firestore connection once on startup & listen to Firebase Auth
  useEffect(() => {
    void testConnection();
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (cloudSyncTimerRef.current) {
        window.clearTimeout(cloudSyncTimerRef.current);
        cloudSyncTimerRef.current = null;
      }

      setAuthUser(user);

      if (!user) {
        const wasSignedIn = activeUidRef.current !== null;
        activeUidRef.current = null;
        cloudCtxRef.current = {
          accountExists: false,
          hashes: {},
          existingBuckets: new Set<string>(),
        };
        setCloudSyncStatus('idle');
        if (wasSignedIn) {
          const guestLocal = loadAppState(null);
          setState(guestLocal ?? createEmptyState('dark'));
        }
        return;
      }

      activeUidRef.current = user.uid;
      hydratingCloudRef.current = true;
      setCloudSyncStatus('syncing');

      const cachedUserState = loadAppState(user.uid);
      if (cachedUserState) {
        setState(cachedUserState);
      }

      try {
        const cloudResult = await loadUserCloudState(user.uid, {
          email: user.email,
          displayName: user.displayName,
        });

        if (activeUidRef.current !== user.uid) return;

        if (cloudResult.exists && cloudResult.state) {
          cloudCtxRef.current = {
            accountExists: true,
            hashes: cloudResult.hashes,
            existingBuckets: cloudResult.existingBuckets,
          };
          setState(cloudResult.state);
          setCloudSyncStatus('synced');
        } else {
          // Brand-new cloud account: start clean for this user (or keep their cached UID state)
          cloudCtxRef.current = {
            accountExists: false,
            hashes: {},
            existingBuckets: new Set<string>(),
          };
          if (!cachedUserState) {
            setState((prev) => {
              const firstName = user.displayName?.split(' ')[0]?.trim() || prev.profile.name;
              return {
                ...prev,
                profile: {
                  ...prev.profile,
                  name: prev.profile.name || firstName,
                },
              };
            });
          }
          setCloudSyncStatus('idle');
        }
      } catch (err) {
        console.error('Bulut verisi yüklenemedi:', err);
        setCloudSyncStatus('error');
      } finally {
        window.setTimeout(() => {
          hydratingCloudRef.current = false;
        }, 120);
      }
    });

    return () => unsubscribe();
  }, []);

  // Sync dark/light class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (state.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [state.theme]);

  // Reset window scroll to top when switching tabs
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [activeTab]);

  // Debounced per-user isolated localStorage save (400 ms) with immediate flush on unload/hide
  const pendingLocalSaveRef = useRef<{ state: AppState; uid: string | null }>({
    state,
    uid: authUser?.uid ?? null,
  });
  const localSaveTimerRef = useRef<number | null>(null);
  const hasPendingLocalSaveRef = useRef(false);
  const lastSavedUidRef = useRef<string | null>(authUser?.uid ?? null);

  const flushLocalSave = useCallback(() => {
    if (localSaveTimerRef.current !== null) {
      window.clearTimeout(localSaveTimerRef.current);
      localSaveTimerRef.current = null;
    }
    if (!hasPendingLocalSaveRef.current) return;
    hasPendingLocalSaveRef.current = false;
    const { state: latestState, uid: latestUid } = pendingLocalSaveRef.current;
    const result = saveAppState(latestState, latestUid);
    if (!result.ok) {
      setStorageWarning(result.errorMessage ?? 'Veriler kaydedilemedi.');
    } else {
      setStorageWarning(null);
    }
  }, []);

  useEffect(() => {
    const currentUid = authUser?.uid ?? null;
    if (lastSavedUidRef.current !== currentUid && hasPendingLocalSaveRef.current) {
      flushLocalSave();
    }
    lastSavedUidRef.current = currentUid;
    pendingLocalSaveRef.current = { state, uid: currentUid };
    hasPendingLocalSaveRef.current = true;

    if (localSaveTimerRef.current !== null) {
      window.clearTimeout(localSaveTimerRef.current);
    }
    localSaveTimerRef.current = window.setTimeout(() => {
      flushLocalSave();
    }, 400);

    return () => {
      if (localSaveTimerRef.current !== null) {
        window.clearTimeout(localSaveTimerRef.current);
        localSaveTimerRef.current = null;
      }
    };
  }, [state, authUser?.uid, flushLocalSave]);

  useEffect(() => {
    const handleBeforeUnload = () => {
      flushLocalSave();
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushLocalSave();
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      flushLocalSave();
    };
  }, [flushLocalSave]);

  // Debounced per-user dirty-bucket Firestore sync
  useEffect(() => {
    if (!authUser || !authUser.emailVerified || hydratingCloudRef.current) return;

    if (cloudSyncTimerRef.current) {
      window.clearTimeout(cloudSyncTimerRef.current);
    }

    cloudSyncTimerRef.current = window.setTimeout(async () => {
      if (!authUser || activeUidRef.current !== authUser.uid) return;
      setCloudSyncStatus('syncing');
      try {
        const nextCtx = await syncUserCloudState(
          authUser.uid,
          { email: authUser.email, displayName: authUser.displayName },
          state,
          cloudCtxRef.current
        );
        cloudCtxRef.current = nextCtx;
        setCloudSyncStatus('synced');
      } catch (err) {
        console.error('Bulut eşitleme hatası:', err);
        setCloudSyncStatus('error');
      }
    }, 1800);

    return () => {
      if (cloudSyncTimerRef.current) {
        window.clearTimeout(cloudSyncTimerRef.current);
      }
    };
  }, [state, authUser]);

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    undoSnapshotRef.current = null;
    setToast(null);
  }, []);

  useEffect(() => {
    const onDismiss = () => dismissToast();
    window.addEventListener('sofrafis:dismiss-toast', onDismiss);
    return () => window.removeEventListener('sofrafis:dismiss-toast', onDismiss);
  }, [dismissToast]);

  const showToast = useCallback((message: string, undoSnapshot?: AppState) => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    undoSnapshotRef.current = undoSnapshot ?? null;
    setToast({
      id: `${Date.now()}`,
      message,
      canUndo: Boolean(undoSnapshot),
    });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      undoSnapshotRef.current = null;
    }, 5000);
  }, []);

  const handleUndo = useCallback(() => {
    const prev = undoSnapshotRef.current;
    if (!prev) return;
    setState(prev);
    dismissToast();
  }, [dismissToast]);

  const openComposer = useCallback(
    (opts?: {
      tab?: QuickAddTab;
      period?: MealPeriod;
      text?: string;
      autoSubmit?: boolean;
    }) => {
      setComposerTab(opts?.tab ?? 'yaz');
      setComposerPeriod(opts?.period ?? defaultPeriodForNow());
      setComposerText(opts?.text ?? '');
      setComposerAutoSubmit(Boolean(opts?.autoSubmit));
      setComposerOpen(true);
    },
    []
  );

  const targetCalc = useMemo(
    () => calculateNutritionTargets(state.profile),
    [state.profile]
  );

  // Active targets respect user-approved weekly override while NEVER dropping below BMR
  const activeTargets: MacroTargets | null = useMemo(() => {
    if (targetCalc.autoTargetBlocked) return targetCalc.targets;
    if (state.approvedTargetOverride) {
      const safeCalories = Math.max(targetCalc.bmr, state.approvedTargetOverride.calories);
      return {
        calories: safeCalories,
        protein: state.approvedTargetOverride.protein,
        carbs: state.approvedTargetOverride.carbs,
        fat: state.approvedTargetOverride.fat,
      };
    }
    return targetCalc.targets;
  }, [targetCalc, state.approvedTargetOverride]);

  const dailyTotals = useMemo(
    () => sumDailyMeals(state.meals, selectedDate),
    [state.meals, selectedDate]
  );

  const budget = useMemo(
    () =>
      calculateMonthlyBudget(
        state.profile.monthlyBudgetTry,
        state.expenses,
        selectedDate
      ),
    [state.profile.monthlyBudgetTry, state.expenses, selectedDate]
  );

  const waterGlasses = state.waterByDate[selectedDate] ?? 0;

  const streakSummary = useMemo(
    () =>
      calculateStreakAndBadges({
        meals: state.meals,
        waterByDate: state.waterByDate,
        waterTarget: state.profile.waterTargetGlasses,
        budget,
        fastingCompletedCount: state.fasting.completedCount,
        todayKey,
      }),
    [
      state.meals,
      state.waterByDate,
      state.profile.waterTargetGlasses,
      budget,
      state.fasting.completedCount,
      todayKey,
    ]
  );

  const weeklySummarySentence = useMemo(
    () =>
      buildWeeklyOneSentenceSummary({
        meals: state.meals,
        expenses: state.expenses,
        weights: state.weights,
        targets: activeTargets,
        todayKey,
      }),
    [state.meals, state.expenses, state.weights, activeTargets, todayKey]
  );

  const weeklySuggestion = useMemo(
    () =>
      calculateWeeklyTargetSuggestion({
        profile: state.profile,
        weights: state.weights,
        currentCalc: targetCalc,
        activeTargets,
        approvedOverride: state.approvedTargetOverride,
        dismissedWeekKey: state.dismissedSuggestionWeekKey,
        todayKey,
      }),
    [
      state.profile,
      state.weights,
      targetCalc,
      activeTargets,
      state.approvedTargetOverride,
      state.dismissedSuggestionWeekKey,
      todayKey,
    ]
  );

  // Coach sentence: regenerated and cached ONLY when data signature changes
  const coachSignature = useMemo(
    () =>
      buildCoachSignature(
        selectedDate,
        dailyTotals,
        activeTargets,
        budget,
        waterGlasses
      ),
    [selectedDate, dailyTotals, activeTargets, budget, waterGlasses]
  );

  const coachMessage = useMemo(() => {
    if (state.coachCache && state.coachCache.signature === coachSignature) {
      return state.coachCache.message;
    }
    return generateCoachSentence(
      dailyTotals,
      activeTargets,
      budget,
      waterGlasses,
      state.profile.waterTargetGlasses
    );
  }, [
    state.coachCache,
    coachSignature,
    dailyTotals,
    activeTargets,
    budget,
    waterGlasses,
    state.profile.waterTargetGlasses,
  ]);

  useEffect(() => {
    if (!state.profile.onboardingCompleted) return;
    if (state.coachCache?.signature === coachSignature) return;
    setState((prev) => ({
      ...prev,
      coachCache: {
        signature: coachSignature,
        message: coachMessage,
        updatedAt: Date.now(),
      },
    }));
  }, [coachSignature, coachMessage, state.coachCache?.signature, state.profile.onboardingCompleted]);

  const dayMeals = useMemo(
    () =>
      state.meals
        .filter((m) => m.date === selectedDate)
        .sort((a, b) => a.createdAt - b.createdAt),
    [state.meals, selectedDate]
  );

  const dayWorkouts = useMemo(
    () =>
      (state.workouts ?? [])
        .filter((w) => w.date === selectedDate)
        .sort((a, b) => b.createdAt - a.createdAt),
    [state.workouts, selectedDate]
  );

  const handleAddWorkouts = useCallback(
    (entries: Array<Omit<WorkoutEntry, 'id' | 'createdAt'>>) => {
      if (entries.length === 0) return;
      const now = Date.now();
      const created: WorkoutEntry[] = entries.map((item, idx) => ({
        ...item,
        id: `workout-${now}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        createdAt: now + idx,
      }));
      const totalBurned = created.reduce((sum, w) => sum + w.caloriesBurned, 0);
      setState((prev) => ({
        ...prev,
        workouts: [...(prev.workouts ?? []), ...created],
      }));
      showToast(
        created.length === 1
          ? `${created[0].name} kaydedildi (-${Math.round(totalBurned)} kcal)`
          : `${created.length} spor aktivitesi kaydedildi (-${Math.round(totalBurned)} kcal)`
      );
    },
    [showToast]
  );

  const handleDeleteWorkout = useCallback(
    (workoutId: string) => {
      const target = (state.workouts ?? []).find((w) => w.id === workoutId);
      if (!target) return;
      const snapshot = state;
      setState((prev) => ({
        ...prev,
        workouts: (prev.workouts ?? []).filter((w) => w.id !== workoutId),
      }));
      showToast(`${target.name} silindi.`, snapshot);
    },
    [state, showToast]
  );

  const yesterdayKey = useMemo(() => addDaysLocal(selectedDate, -1), [selectedDate]);
  const yesterdayMeals = useMemo(
    () => state.meals.filter((m) => m.date === yesterdayKey),
    [state.meals, yesterdayKey]
  );

  const recentMeals = useMemo(() => {
    const seen = new Set<string>();
    const sorted = [...state.meals].sort((a, b) => {
      if (Boolean(a.isFavorite) !== Boolean(b.isFavorite)) {
        return a.isFavorite ? -1 : 1;
      }
      return b.createdAt - a.createdAt;
    });
    const list: MealEntry[] = [];
    for (const m of sorted) {
      const key = `${m.name.toLowerCase()}|${m.unit}|${m.source}`;
      if (seen.has(key)) continue;
      seen.add(key);
      list.push(m);
    }
    return list;
  }, [state.meals]);

  // Handlers
  const handleToggleTheme = (origin?: { x: number; y: number }) => {
    const nextTheme = state.theme === 'dark' ? 'light' : 'dark';
    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => { ready: Promise<void> };
    };
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const applyThemeNow = () => {
      const root = document.documentElement;
      if (nextTheme === 'dark') {
        root.classList.add('dark');
      } else {
        root.classList.remove('dark');
      }
      setState((prev) => ({
        ...prev,
        theme: nextTheme,
      }));
    };

    if (!doc.startViewTransition || prefersReducedMotion) {
      applyThemeNow();
      return;
    }

    const x = origin?.x ?? Math.round(window.innerWidth - 32);
    const y = origin?.y ?? 24;
    const maxRadius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y)
    );

    const transition = doc.startViewTransition(() => {
      applyThemeNow();
    });

    transition.ready
      .then(() => {
        document.documentElement.animate(
          {
            clipPath: [
              `circle(0px at ${x}px ${y}px)`,
              `circle(${Math.ceil(maxRadius)}px at ${x}px ${y}px)`,
            ],
          },
          {
            duration: 420,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            pseudoElement: '::view-transition-new(root)',
          }
        );
      })
      .catch(() => {
        // Ignore cancelled transitions
      });
  };

  const handleCompleteOnboarding = (profile: UserProfile, includeDemoData: boolean) => {
    if (includeDemoData) {
      const demo = createDemoState(todayKey, state.theme);
      setState({
        ...demo,
        profile,
        isDemoActive: true,
      });
    } else {
      setState((prev) => ({
        ...prev,
        profile,
        weights: [
          {
            id: `w-${Date.now()}`,
            date: todayKey,
            weightKg: profile.weightKg,
          },
        ],
        isDemoActive: false,
      }));
    }
    setActiveTab('ozet');
    showToast('Kurulum tamamlandı.');
  };

  const handleQuickDemo = () => {
    const demo = createDemoState(todayKey, state.theme);
    setState(demo);
    setActiveTab('ozet');
    showToast('Demo verisi yüklendi.');
  };

  const handleClearDemo = () => {
    const prevSnapshot = state;
    setState((prev) => {
      const cleanedWater = clearDemoWaterState(
        prev.waterByDate,
        prev.waterLogsByDate
      );
      return {
        ...prev,
        meals: prev.meals.filter((m) => !m.isDemo),
        expenses: prev.expenses.filter((e) => !e.isDemo),
        pantryItems: prev.pantryItems.filter((p) => !p.isDemo),
        shoppingList: prev.shoppingList.filter((s) => !s.isDemo),
        weights: prev.weights.filter((w) => !w.isDemo),
        savedRecipes: prev.savedRecipes.filter((r) => !r.isDemo),
        calendarEvents: (prev.calendarEvents ?? []).filter((e) => !e.isDemo),
        waterByDate: cleanedWater.waterByDate,
        waterLogsByDate: cleanedWater.waterLogsByDate,
        isDemoActive: false,
      };
    });
    showToast('Demo verisi silindi.', prevSnapshot);
  };

  const handleLoadDemo = () => {
    const prevSnapshot = state;
    const demo = createDemoState(todayKey, state.theme);
    setState({
      ...demo,
      profile: {
        ...state.profile,
        onboardingCompleted: true,
      },
      isDemoActive: true,
    });
    showToast('Demo verisi yüklendi.', prevSnapshot);
  };

  const handleSetWater = (glasses: number) => {
    const safe = Math.max(0, Math.min(30, glasses));
    const now = Date.now();
    setState((prev) => {
      const currentGlasses = prev.waterByDate[selectedDate] ?? 0;
      const existingLogs = prev.waterLogsByDate?.[selectedDate] ?? [];
      let nextLogs = existingLogs;

      if (safe === 0) {
        nextLogs = [];
      } else if (safe > currentGlasses) {
        const addedCount = safe - currentGlasses;
        const additions = Array.from({ length: addedCount }, (_, idx) => ({
          id: `wl-${now}-${idx}`,
          ml: 250,
          timestamp: now + idx,
        }));
        nextLogs = [...existingLogs, ...additions];
      } else if (safe < currentGlasses && existingLogs.length > 0) {
        let remainingMlToRemove = (currentGlasses - safe) * 250;
        const trimmed = [...existingLogs];
        while (remainingMlToRemove > 0 && trimmed.length > 0) {
          const tail = trimmed[trimmed.length - 1];
          if (tail.ml > remainingMlToRemove) {
            trimmed[trimmed.length - 1] = {
              ...tail,
              ml: tail.ml - remainingMlToRemove,
            };
            remainingMlToRemove = 0;
          } else {
            remainingMlToRemove -= tail.ml;
            trimmed.pop();
          }
        }
        nextLogs = trimmed;
      }

      return {
        ...prev,
        waterByDate: {
          ...prev.waterByDate,
          [selectedDate]: safe,
        },
        waterLogsByDate: {
          ...(prev.waterLogsByDate ?? {}),
          [selectedDate]: nextLogs,
        },
      };
    });
  };

  const handleAddWaterMl = (ml: number) => {
    const prevSnapshot = state;
    const safeMl = Math.max(50, Math.min(2000, Math.round(ml)));
    const addedGlasses = Math.max(1, Math.round(safeMl / 250));
    const now = Date.now();
    setState((prev) => {
      const prevGlasses = prev.waterByDate[selectedDate] ?? 0;
      const nextGlasses = Math.min(30, prevGlasses + addedGlasses);
      const prevLogs = prev.waterLogsByDate?.[selectedDate] ?? [];
      return {
        ...prev,
        waterByDate: {
          ...prev.waterByDate,
          [selectedDate]: nextGlasses,
        },
        waterLogsByDate: {
          ...(prev.waterLogsByDate ?? {}),
          [selectedDate]: [
            ...prevLogs,
            {
              id: `wl-${now}-${Math.random().toString(36).slice(2, 5)}`,
              ml: safeMl,
              timestamp: now,
            },
          ],
        },
      };
    });
    showToast(`+${safeMl} ml su eklendi.`, prevSnapshot);
    triggerFeedback('water');
  };

  const handleUpdatePreferences = useCallback(
    (
      patch: Partial<{
        hapticsEnabled: boolean;
        soundEnabled: boolean;
        timeFormat: TimeFormat;
        timeZone: string;
      }>
    ) => {
      setState((prev) => {
        const nextPrefs = {
          ...normalizePreferences(prev.preferences),
          ...patch,
          lastActiveAt: Date.now(),
        };
        setFeedbackConfig({
          hapticsEnabled: nextPrefs.hapticsEnabled,
          soundEnabled: nextPrefs.soundEnabled,
        });
        return {
          ...prev,
          preferences: nextPrefs,
        };
      });
    },
    []
  );

  const handleGoogleSignIn = useCallback(async () => {
    setAuthBusy(true);
    try {
      const user = await signInWithGoogle();
      triggerFeedback('success');
      showToast(
        `${user.displayName || user.email || 'Hesabın'} ile giriş yapıldı.`
      );
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code !== 'auth/popup-closed-by-user') {
        showToast('Google girişi tamamlanamadı. Tekrar dene.');
      }
    } finally {
      setAuthBusy(false);
    }
  }, [showToast]);

  const handleGoogleSignOut = useCallback(async () => {
    setAuthBusy(true);
    try {
      await signOutUser();
      triggerFeedback('toggle');
      showToast('Hesaptan çıkış yapıldı.');
    } catch {
      showToast('Çıkış yapılırken sorun oluştu.');
    } finally {
      setAuthBusy(false);
    }
  }, [showToast]);

  const handleChangeCoachMode = useCallback(
    (mode: CoachMode) => {
      triggerFeedback('toggle');
      setState((prev) => ({
        ...prev,
        coachMode: mode,
      }));
      const labels: Record<CoachMode, string> = {
        all: 'Koç: Açık',
        important: 'Koç: Sadece önemli',
        off: 'Koç: Kapalı',
      };
      showToast(labels[mode]);
    },
    [showToast]
  );

  const handleRecordCoachShown = useCallback(
    (insightId: string) => {
      setState((prev) => {
        const prevMap = prev.coachDailyShownByDate ?? {};
        const dayList = prevMap[todayKey] ?? [];
        if (dayList.includes(insightId) || dayList.length >= 2) return prev;
        return {
          ...prev,
          coachDailyShownByDate: {
            ...prevMap,
            [todayKey]: [...dayList, insightId],
          },
        };
      });
    },
    [todayKey]
  );

  const handleDismissCoachInsight = useCallback(
    (insightId: string) => {
      setState((prev) => {
        const prevMap = prev.dismissedCoachAlerts ?? {};
        const dayList = prevMap[selectedDate] ?? [];
        if (dayList.includes(insightId)) return prev;
        return {
          ...prev,
          dismissedCoachAlerts: {
            ...prevMap,
            [selectedDate]: [...dayList, insightId],
          },
        };
      });
    },
    [selectedDate]
  );

  const handleUpdateMonthlyBudget = (nextBudgetTry: number) => {
    const safeBudget = Math.max(0, Math.round(nextBudgetTry));
    setState((prev) => ({
      ...prev,
      profile: {
        ...prev.profile,
        monthlyBudgetTry: safeBudget,
      },
    }));
    showToast('Aylık bütçe güncellendi.');
  };

  const handleAddSuggestedMeal = (suggestion: MacroMealSuggestion) => {
    handleSaveManualMeal({
      date: selectedDate,
      period: defaultPeriodForNow(),
      name: suggestion.name,
      amount: 1,
      unit: 'porsiyon',
      baseAmount: 1,
      baseCalories: suggestion.calories,
      baseProtein: suggestion.protein,
      baseCarbs: suggestion.carbs,
      baseFat: suggestion.fat,
      baseFiber: suggestion.fiber,
      baseSugar: suggestion.sugar,
      baseSalt: suggestion.salt,
      baseCostTry: suggestion.estimatedCostTry,
      calories: suggestion.calories,
      protein: suggestion.protein,
      carbs: suggestion.carbs,
      fat: suggestion.fat,
      fiber: suggestion.fiber,
      sugar: suggestion.sugar,
      salt: suggestion.salt,
      source: 'ev',
      costTry: suggestion.estimatedCostTry,
    });
  };

  const handleAddWeight = (weightKg: number, dateKey: string) => {
    setState((prev) => {
      const filtered = prev.weights.filter((w) => w.date !== dateKey);
      return {
        ...prev,
        profile: {
          ...prev.profile,
          weightKg,
        },
        weights: [...filtered, { id: `w-${Date.now()}`, date: dateKey, weightKg }],
      };
    });
    showToast('Kilo kaydedildi.');
  };

  const handleSaveManualMeal = (
    draft: Omit<MealEntry, 'id' | 'createdAt' | 'linkedExpenseId'>,
    opts?: { silentToast?: boolean }
  ): string => {
    const prevSnapshot = state;
    const now = Date.now();
    const mealId = `meal-${now}-${Math.random().toString(36).slice(2, 6)}`;
    const deducts = doesSourceDeductBudget(draft.source) && draft.costTry > 0;
    const expId = deducts ? `exp-${now}` : undefined;

    const newMeal: MealEntry = {
      ...draft,
      id: mealId,
      linkedExpenseId: expId,
      createdAt: now,
    };

    setState((prev) => ({
      ...prev,
      meals: [...prev.meals, newMeal],
      expenses:
        deducts && expId
          ? [
              ...prev.expenses,
              {
                id: expId,
                date: draft.date,
                category: draft.source === 'ev' ? 'disarida' : draft.source,
                title: draft.name,
                amountTry: draft.costTry,
                linkedMealId: mealId,
                createdAt: now,
              },
            ]
          : prev.expenses,
    }));
    if (!opts?.silentToast) {
      showToast(`"${draft.name}" kaydedildi.`, prevSnapshot);
    }

    // 1-tap post-meal pantry deduction suggestion (NEVER auto-deduct!)
    const matchedPantry = findMatchingPantryForMeal(draft.name, state.pantryItems);
    if (matchedPantry.length > 0) {
      setPendingPantryDeduction({
        mealId,
        mealName: draft.name,
        items: matchedPantry,
      });
    }
    return mealId;
  };

  const handleRemoveMealSilently = (mealId: string) => {
    setState((prev) => {
      const target = prev.meals.find((m) => m.id === mealId);
      if (!target) return prev;
      const remainingMeals = prev.meals.filter((m) => m.id !== mealId);
      return {
        ...prev,
        meals: remainingMeals,
        expenses: reconcileExpensesAfterMealDelete(
          remainingMeals,
          prev.expenses,
          target
        ),
      };
    });
    setPendingPantryDeduction((prev) => (prev?.mealId === mealId ? null : prev));
  };

  const handleSaveManualReceipt = (
    expenseDraft: Omit<ExpenseEntry, 'id' | 'createdAt'>,
    pantryAdds: Array<Omit<PantryItem, 'id' | 'sourceExpenseId'>>
  ) => {
    const prevSnapshot = state;
    const now = Date.now();
    const expId = `exp-${now}-${Math.random().toString(36).slice(2, 6)}`;

    const newExpense: ExpenseEntry = {
      ...expenseDraft,
      id: expId,
      createdAt: now,
    };

    const newPantryItems: PantryItem[] = pantryAdds.map((p, idx) => ({
      ...p,
      id: `pantry-${now}-${idx}`,
      sourceExpenseId: expId,
    }));

    setState((prev) => ({
      ...prev,
      expenses: [...prev.expenses, newExpense],
      pantryItems: [...prev.pantryItems, ...newPantryItems],
    }));

    showToast(
      expenseDraft.category === 'market'
        ? 'Market fişi bütçeye ve kilere kaydedildi.'
        : 'Harcama fişi bütçeye kaydedildi.',
      prevSnapshot
    );
  };

  const handleConfirmAiReceipt = (receipt: AiParsedReceipt, dateKey: string) => {
    const prevSnapshot = state;
    const now = Date.now();

    if (receipt.entryKind === 'market_receipt') {
      // Market receipt -> Budget + Pantry ONLY (never food diary!)
      const expId = `exp-${now}-${Math.random().toString(36).slice(2, 6)}`;
      const lineItems = receipt.items.map((it) => ({
        name: it.name,
        qtyLabel: it.qtyLabel || `${it.amount} ${it.unit}`,
        priceTry: it.costTry,
      }));
      const totalTry = lineItems.reduce((s, l) => s + l.priceTry, 0);

      const newExp: ExpenseEntry = {
        id: expId,
        date: dateKey,
        category: 'market',
        title: receipt.title || 'Market fişi',
        merchant: receipt.merchant || undefined,
        amountTry: totalTry,
        items: lineItems,
        createdAt: now,
      };

      const newPantry: PantryItem[] = lineItems.map((l, idx) => ({
        id: `pantry-${now}-${idx}`,
        name: l.name,
        qtyLabel: l.qtyLabel || '1 adet',
        category: inferPantryCategory(l.name),
        priceTry: l.priceTry,
        addedDate: dateKey,
        sourceExpenseId: expId,
      }));

      setState((prev) => ({
        ...prev,
        expenses: [...prev.expenses, newExp],
        pantryItems: [...prev.pantryItems, ...newPantry],
      }));
      saveUnitPriceMemory(updateUnitPriceMemoryMap(loadUnitPriceMemory(), lineItems, dateKey));
      showToast('Market fişi bütçeye ve kilere eklendi.', prevSnapshot);
      return;
    }

    // Meal receipt -> Food diary (+ single grouped expense if any paid items!)
    const newMeals: MealEntry[] = [];
    const paidLines: Array<{ name: string; qtyLabel: string; priceTry: number }> = [];
    let paidCategory: ExpenseEntry['category'] = 'disarida';

    const expId = `exp-${now}-${Math.random().toString(36).slice(2, 6)}`;

    receipt.items.forEach((it, idx) => {
      const mealId = `meal-${now}-${idx}-${Math.random().toString(36).slice(2, 5)}`;
      const deducts = doesSourceDeductBudget(it.source) && it.costTry > 0;
      if (deducts) {
        paidLines.push({
          name: it.name,
          qtyLabel: `${it.amount} ${it.unit}`,
          priceTry: it.costTry,
        });
        if (it.source !== 'ev') paidCategory = it.source;
      }

      newMeals.push({
        id: mealId,
        date: dateKey,
        period: it.period,
        name: it.name,
        amount: it.amount,
        unit: it.unit,
        baseAmount: it.baseAmount,
        baseCalories: it.baseCalories,
        baseProtein: it.baseProtein,
        baseCarbs: it.baseCarbs,
        baseFat: it.baseFat,
        baseFiber: it.baseFiber,
        baseSugar: it.baseSugar,
        baseSalt: it.baseSalt,
        baseCostTry: it.baseCostTry,
        calories: it.calories,
        protein: it.protein,
        carbs: it.carbs,
        fat: it.fat,
        fiber: it.fiber,
        sugar: it.sugar,
        salt: it.salt,
        barcode: it.barcode,
        source: it.source,
        costTry: it.costTry,
        linkedExpenseId: deducts ? expId : undefined,
        createdAt: now + idx,
      });
    });

    const paidTotal = paidLines.reduce((s, l) => s + l.priceTry, 0);
    const newExpense: ExpenseEntry | null =
      paidTotal > 0
        ? {
            id: expId,
            date: dateKey,
            category: paidCategory,
            title: receipt.title || newMeals[0]?.name || 'Öğün harcaması',
            merchant: receipt.merchant || undefined,
            amountTry: paidTotal,
            items: paidLines,
            createdAt: now,
          }
        : null;

    setState((prev) => ({
      ...prev,
      meals: [...prev.meals, ...newMeals],
      expenses: newExpense ? [...prev.expenses, newExpense] : prev.expenses,
    }));
    showToast(`${newMeals.length} öğün fişi kaydedildi.`, prevSnapshot);
  };

  const handleUpdateMeal = (updated: MealEntry) => {
    const prevSnapshot = state;
    setState((prev) => {
      const nextMeals = prev.meals.map((m) => (m.id === updated.id ? updated : m));
      const reconciled = reconcileExpensesAfterMealUpdate(
        nextMeals,
        prev.expenses,
        updated
      );
      return {
        ...prev,
        meals: reconciled.meals,
        expenses: reconciled.expenses,
      };
    });
    showToast('Kaydedildi.', prevSnapshot);
  };

  const handleDeleteMeal = (mealId: string) => {
    const prevSnapshot = state;
    const target = state.meals.find((m) => m.id === mealId);
    if (!target) return;

    setState((prev) => {
      const remainingMeals = prev.meals.filter((m) => m.id !== mealId);
      return {
        ...prev,
        meals: remainingMeals,
        expenses: reconcileExpensesAfterMealDelete(
          remainingMeals,
          prev.expenses,
          target
        ),
      };
    });
    showToast(`"${target.name}" silindi.`, prevSnapshot);
  };

  const handleDeleteExpense = (expenseId: string) => {
    const prevSnapshot = state;
    const target = state.expenses.find((e) => e.id === expenseId);
    if (!target) return;

    setState((prev) => ({
      ...prev,
      expenses: prev.expenses.filter((e) => e.id !== expenseId),
      pantryItems: prev.pantryItems.filter((p) => p.sourceExpenseId !== expenseId),
    }));
    showToast(`"${target.merchant || target.title}" fişi silindi.`, prevSnapshot);
  };

  const handleToggleFavorite = (mealId: string) => {
    setState((prev) => ({
      ...prev,
      meals: prev.meals.map((m) =>
        m.id === mealId ? { ...m, isFavorite: !m.isFavorite } : m
      ),
    }));
  };

  const handleQuickAddMeal = (template: MealEntry) => {
    const prevSnapshot = state;
    const now = Date.now();
    const newMealId = `meal-${now}-${Math.random().toString(36).slice(2, 6)}`;
    const deducts = doesSourceDeductBudget(template.source) && template.costTry > 0;
    const newExpId = deducts ? `exp-${now}` : undefined;

    const clonedMeal: MealEntry = {
      ...template,
      id: newMealId,
      date: selectedDate,
      linkedExpenseId: newExpId,
      isDemo: false,
      createdAt: now,
    };

    setState((prev) => ({
      ...prev,
      meals: [...prev.meals, clonedMeal],
      expenses:
        deducts && newExpId
          ? [
              ...prev.expenses,
              {
                id: newExpId,
                date: selectedDate,
                category: template.source === 'ev' ? 'disarida' : template.source,
                title: template.name,
                amountTry: template.costTry,
                linkedMealId: newMealId,
                createdAt: now,
              },
            ]
          : prev.expenses,
    }));
    showToast(`"${template.name}" eklendi.`, prevSnapshot);
  };

  const handleRepeatYesterday = () => {
    if (yesterdayMeals.length === 0) return;
    const prevSnapshot = state;
    const baseNow = Date.now();

    const newMeals: MealEntry[] = [];
    const newExpenses: ExpenseEntry[] = [];

    yesterdayMeals.forEach((m, i) => {
      const mealId = `meal-${baseNow}-${i}`;
      const deducts = doesSourceDeductBudget(m.source) && m.costTry > 0;
      const expId = deducts ? `exp-${baseNow}-${i}` : undefined;

      newMeals.push({
        ...m,
        id: mealId,
        date: selectedDate,
        linkedExpenseId: expId,
        isDemo: false,
        createdAt: baseNow + i,
      });

      if (deducts && expId) {
        newExpenses.push({
          id: expId,
          date: selectedDate,
          category: m.source === 'ev' ? 'disarida' : m.source,
          title: m.name,
          amountTry: m.costTry,
          linkedMealId: mealId,
          createdAt: baseNow + i,
        });
      }
    });

    setState((prev) => ({
      ...prev,
      meals: [...prev.meals, ...newMeals],
      expenses: [...prev.expenses, ...newExpenses],
    }));
    showToast(`Dünkü ${newMeals.length} öğün eklendi.`, prevSnapshot);
  };

  const handleRepeatYesterdayPeriod = (period: MealPeriod) => {
    const sourceMeals = yesterdayMeals.filter((m) => m.period === period);
    if (sourceMeals.length === 0) return;
    const prevSnapshot = state;
    const baseNow = Date.now();
    const newMeals: MealEntry[] = [];
    const newExpenses: ExpenseEntry[] = [];

    sourceMeals.forEach((m, i) => {
      const mealId = `meal-${baseNow}-${i}`;
      const deducts = doesSourceDeductBudget(m.source) && m.costTry > 0;
      const expId = deducts ? `exp-${baseNow}-${i}` : undefined;

      newMeals.push({
        ...m,
        id: mealId,
        date: selectedDate,
        linkedExpenseId: expId,
        isDemo: false,
        createdAt: baseNow + i,
      });

      if (deducts && expId) {
        newExpenses.push({
          id: expId,
          date: selectedDate,
          category: m.source === 'ev' ? 'disarida' : m.source,
          title: m.name,
          amountTry: m.costTry,
          linkedMealId: mealId,
          createdAt: baseNow + i,
        });
      }
    });

    setState((prev) => ({
      ...prev,
      meals: [...prev.meals, ...newMeals],
      expenses: [...prev.expenses, ...newExpenses],
    }));
    showToast(`Dünkü ${sourceMeals.length} kayıt eklendi.`, prevSnapshot);
  };

  const handleSaveProfile = (nextProfile: UserProfile) => {
    setState((prev) => ({
      ...prev,
      profile: nextProfile,
      // Reset weekly override when user explicitly edits profile metrics or goals
      approvedTargetOverride: null,
    }));
    showToast('Bilgiler kaydedildi.');
  };

  const handleApproveTargetSuggestion = (suggestion: WeeklyTargetSuggestion) => {
    const prevSnapshot = state;
    const safeCalories = Math.max(targetCalc.bmr, suggestion.suggestedTargets.calories);
    setState((prev) => ({
      ...prev,
      approvedTargetOverride: {
        calories: safeCalories,
        protein: suggestion.suggestedTargets.protein,
        carbs: suggestion.suggestedTargets.carbs,
        fat: suggestion.suggestedTargets.fat,
        appliedAt: Date.now(),
        weekKey: suggestion.weekKey,
        reason: suggestion.reason,
      },
    }));
    showToast(`Günlük hedefin ${safeCalories} kcal olarak güncellendi.`, prevSnapshot);
  };

  const handleDismissTargetSuggestion = (weekKey: string) => {
    setState((prev) => ({
      ...prev,
      dismissedSuggestionWeekKey: weekKey,
    }));
    showToast('Öneri bu hafta için gizlendi; hedefin değişmedi.');
  };

  const handleClearApprovedOverride = () => {
    setState((prev) => ({
      ...prev,
      approvedTargetOverride: null,
    }));
    showToast('Standart hedefe dönüldü.');
  };

  const handleChangeOverviewCards = (cards: OverviewCardConfig[]) => {
    setState((prev) => ({
      ...prev,
      overviewCards: cards,
    }));
  };

  const handleResetOverviewCards = () => {
    setState((prev) => ({
      ...prev,
      overviewCards: createDefaultOverviewCards(),
    }));
    showToast('Özet kartları varsayılan düzene döndü.');
  };

  const handleToggleFastingEnabled = (enabled: boolean) => {
    setState((prev) => ({
      ...prev,
      fasting: {
        ...prev.fasting,
        enabled,
        isActive: enabled ? prev.fasting.isActive : false,
        startedAt: enabled ? prev.fasting.startedAt : null,
      },
    }));
    showToast(enabled ? 'Aralıklı oruç sayacı açıldı.' : 'Aralıklı oruç sayacı kapatıldı.');
  };

  const handleChangeFastingPlan = (planHours: FastingPlanHours) => {
    setState((prev) => ({
      ...prev,
      fasting: {
        ...prev.fasting,
        planHours,
      },
    }));
  };

  const handleStartFasting = () => {
    setState((prev) => ({
      ...prev,
      fasting: {
        ...prev.fasting,
        enabled: true,
        isActive: true,
        startedAt: Date.now(),
      },
    }));
    showToast('Oruç sayacı başladı.');
  };

  const handleStopFasting = (completed: boolean) => {
    const prevSnapshot = state;
    setState((prev) => ({
      ...prev,
      fasting: {
        ...prev.fasting,
        isActive: false,
        startedAt: null,
        completedCount: completed
          ? prev.fasting.completedCount + 1
          : prev.fasting.completedCount,
      },
    }));
    showToast(
      completed ? 'Oruç hedefini tamamladın — harika!' : 'Oruç sayacı durduruldu.',
      prevSnapshot
    );
  };

  const handleUpdateFastingStart = (startedAtMs: number) => {
    setState((prev) => ({
      ...prev,
      fasting: {
        ...prev.fasting,
        startedAt: startedAtMs,
      },
    }));
    showToast('Başlangıç saati güncellendi.');
  };

  const handleToggleRamadanMode = (enabled: boolean) => {
    setState((prev) => ({
      ...prev,
      fasting: {
        ...prev.fasting,
        ramadanMode: enabled,
        ...(enabled && !prev.fasting.isActive ? { planHours: 16 } : {}),
      },
    }));
    showToast(enabled ? 'Ramazan (İftar / Sahur) modu açıldı.' : 'Ramazan modu kapatıldı.');
  };

  // --- AI Şef (Sohbet | Dolap | Liste) & Takvim Handlers ---
  const handleOpenChef = useCallback((prompt?: string) => {
    setChefSubTab('sohbet');
    setActiveTab('sohbet');
    if (prompt && prompt.trim()) {
      setPendingChefPrompt(prompt.trim());
    }
  }, []);


  const handleOpenReports = useCallback(
    (period: ReportPeriod = 'hafta', backLabel: string = 'Özet') => {
      setReportsSheet({ open: true, period, backLabel });
    },
    []
  );

  const handleSaveDailyNote = useCallback((dateKey: string, text: string) => {
    setState((prev) => ({
      ...prev,
      dailyNotesByDate: {
        ...(prev.dailyNotesByDate ?? {}),
        [dateKey]: text,
      },
    }));
  }, []);

  const handleSelectChefThread = (threadId: string) => {
    setState((prev) => ({
      ...prev,
      activeChefThreadId: threadId,
    }));
  };

  const handleCreateNewChefThread = () => {
    const now = Date.now();
    const newId = `thread-${now}`;
    setChefSubTab('sohbet');
    setState((prev) => ({
      ...prev,
      chefThreads: [
        {
          id: newId,
          title: 'Yeni tarif sohbeti',
          createdAt: now,
          updatedAt: now,
          messages: [],
        },
        ...prev.chefThreads.filter((t) => t.messages.length > 0),
      ],
      activeChefThreadId: newId,
    }));
    showToast('Yeni sohbet açıldı.');
  };

  const handleDeleteChefThread = (threadId: string) => {
    setState((prev) => {
      const remaining = prev.chefThreads.filter((t) => t.id !== threadId);
      return {
        ...prev,
        chefThreads: remaining,
        activeChefThreadId:
          prev.activeChefThreadId === threadId
            ? remaining[0]?.id ?? null
            : prev.activeChefThreadId,
      };
    });
    showToast('Sohbet silindi.');
  };

  const handleAppendChefMessages = (
    threadId: string,
    titleIfNew: string,
    newMessages: ChefMessage[]
  ) => {
    const now = Date.now();
    setState((prev) => {
      const nextActiveThreadId = resolveActiveChefThreadId(
        prev.activeChefThreadId,
        threadId
      );
      const existing = prev.chefThreads.find((t) => t.id === threadId);
      if (existing) {
        const shouldSetTitle =
          existing.messages.length === 0 || existing.title === 'Yeni tarif sohbeti';
        const updated = {
          ...existing,
          title: shouldSetTitle ? titleIfNew : existing.title,
          updatedAt: now,
          messages: [...existing.messages, ...newMessages],
        };
        return {
          ...prev,
          chefThreads: [
            updated,
            ...prev.chefThreads.filter((t) => t.id !== threadId),
          ],
          activeChefThreadId: nextActiveThreadId,
        };
      }
      return {
        ...prev,
        chefThreads: [
          {
            id: threadId,
            title: titleIfNew,
            createdAt: now,
            updatedAt: now,
            messages: newMessages,
          },
          ...prev.chefThreads,
        ],
        activeChefThreadId: nextActiveThreadId,
      };
    });
  };

  const handleUpdateChefMessageUiState = (
    threadId: string,
    messageId: string,
    updater: (prev: ChefMessageUiState) => ChefMessageUiState
  ) => {
    setState((prev) => ({
      ...prev,
      chefThreads: prev.chefThreads.map((thread) =>
        thread.id !== threadId
          ? thread
          : {
              ...thread,
              messages: thread.messages.map((msg) =>
                msg.id !== messageId
                  ? msg
                  : {
                      ...msg,
                      uiState: updater(msg.uiState ?? {}),
                    }
              ),
            }
      ),
    }));
  };

  const handleAddPantryItemsBatch = (
    items: Array<Omit<PantryItem, 'id' | 'sourceExpenseId'>>
  ) => {
    if (items.length === 0) return;
    const prevSnapshot = state;
    const now = Date.now();
    const additions: PantryItem[] = items.map((it, idx) => ({
      ...it,
      id: `pantry-${now}-${idx}`,
      category: it.category ?? inferPantryCategory(it.name),
    }));
    setState((prev) => ({
      ...prev,
      pantryItems: [...additions, ...prev.pantryItems],
    }));
    showToast(`${additions.length} malzeme dolaba eklendi.`, prevSnapshot);
  };

  const handleUpdatePantryItem = (updated: PantryItem) => {
    setState((prev) => ({
      ...prev,
      pantryItems: prev.pantryItems.map((p) =>
        p.id === updated.id ? updated : p
      ),
    }));
    showToast(`"${updated.name}" güncellendi.`);
  };

  const handleDeletePantryItem = (itemId: string) => {
    const prevSnapshot = state;
    setState((prev) => ({
      ...prev,
      pantryItems: prev.pantryItems.filter((p) => p.id !== itemId),
    }));
    showToast('Malzeme dolaptan çıkarıldı.', prevSnapshot);
  };

  const handleFinishAndListPantryItem = (item: PantryItem) => {
    const prevSnapshot = state;
    const addedIds = handleAddShoppingItemsBatch(
      [
        {
          name: item.name,
          amount: item.qtyLabel || '1 adet',
          category: item.category ?? inferPantryCategory(item.name),
          estimatedPriceTry:
            item.priceTry > 0 ? item.priceTry : estimateIngredientPriceTry(item.name),
        },
      ],
      { silentToast: true }
    );
    setState((prev) => ({
      ...prev,
      pantryItems: prev.pantryItems.filter((p) => p.id !== item.id),
    }));
    showToast(
      addedIds.length > 0
        ? `"${item.name}" dolaptan çıkarıldı ve listeye eklendi.`
        : `"${item.name}" dolaptan çıkarıldı (listede zaten var).`,
      prevSnapshot
    );
  };

  const handleConfirmPantryDeduction = () => {
    if (!pendingPantryDeduction) return;
    const prevSnapshot = state;
    const removeIds = new Set(pendingPantryDeduction.items.map((i) => i.id));
    setState((prev) => ({
      ...prev,
      pantryItems: prev.pantryItems.filter((p) => !removeIds.has(p.id)),
    }));
    showToast(
      `${pendingPantryDeduction.items.length} malzeme dolaptan düşüldü.`,
      prevSnapshot
    );
    setPendingPantryDeduction(null);
  };

  const handleConfirmPantryDeductionAndList = () => {
    if (!pendingPantryDeduction) return;
    const prevSnapshot = state;
    const deductedItems = pendingPantryDeduction.items;
    const removeIds = new Set(deductedItems.map((i) => i.id));
    const addedIds = handleAddShoppingItemsBatch(
      deductedItems.map((it) => ({
        name: it.name,
        amount: it.qtyLabel || '1 adet',
        category: it.category ?? inferPantryCategory(it.name),
        estimatedPriceTry:
          it.priceTry > 0 ? it.priceTry : estimateIngredientPriceTry(it.name),
      })),
      { silentToast: true }
    );
    setState((prev) => ({
      ...prev,
      pantryItems: prev.pantryItems.filter((p) => !removeIds.has(p.id)),
    }));
    showToast(
      addedIds.length > 0
        ? `${deductedItems.length} malzeme dolaptan düşüldü ve listeye eklendi.`
        : `${deductedItems.length} malzeme dolaptan düşüldü (listede zaten vardı).`,
      prevSnapshot
    );
    setPendingPantryDeduction(null);
  };

  const handleConfirmMarketReceipt = (params: {
    title: string;
    merchant: string;
    totalTry: number;
    items: Array<{
      name: string;
      qtyLabel: string;
      category: PantryCategory;
      priceTry: number;
    }>;
  }) => {
    if (params.items.length === 0) return;
    const prevSnapshot = state;
    const now = Date.now();
    const expId = `exp-${now}-${Math.random().toString(36).slice(2, 6)}`;
    const newExpense: ExpenseEntry = {
      id: expId,
      date: selectedDate,
      category: 'market',
      title: params.title || 'Market fişi',
      merchant: params.merchant || undefined,
      amountTry: params.totalTry,
      items: params.items.map((it) => ({
        name: it.name,
        qtyLabel: it.qtyLabel,
        priceTry: it.priceTry,
      })),
      createdAt: now,
    };
    const newPantry: PantryItem[] = params.items.map((it, idx) => ({
      id: `pantry-${now}-${idx}`,
      name: it.name,
      qtyLabel: it.qtyLabel,
      category: it.category,
      priceTry: it.priceTry,
      addedDate: selectedDate,
      sourceExpenseId: expId,
    }));
    setState((prev) => ({
      ...prev,
      expenses: [...prev.expenses, newExpense],
      pantryItems: [...newPantry, ...prev.pantryItems],
    }));
    saveUnitPriceMemory(updateUnitPriceMemoryMap(loadUnitPriceMemory(), params.items, selectedDate));
    showToast(
      `Market fişi işlendi: ${newPantry.length} malzeme dolaba, ${params.totalTry.toLocaleString('tr-TR')} ₺ Bütçe > Market'e eklendi.`,
      prevSnapshot
    );
  };

  const handleAddShoppingItemsBatch = (
    items: Array<{
      name: string;
      amount: string;
      category?: PantryCategory;
      estimatedPriceTry?: number;
      addedFromRecipe?: string;
    }>,
    opts?: { silentToast?: boolean }
  ): string[] => {
    if (items.length === 0) return [];
    const prevSnapshot = state;
    const now = Date.now();
    const existingKeys = new Set(
      state.shoppingList
        .filter((s) => !s.checked)
        .map((s) => normalizeIngredientKey(s.name))
    );
    const additions: ShoppingListItem[] = [];
    items.forEach((it, idx) => {
      const cleanName = it.name.trim();
      const key = normalizeIngredientKey(cleanName);
      if (!key || existingKeys.has(key)) return;
      existingKeys.add(key);
      additions.push({
        id: `shop-${now}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
        name: cleanName,
        amount: it.amount.trim() || '1 adet',
        category: it.category ?? inferPantryCategory(cleanName),
        estimatedPriceTry:
          it.estimatedPriceTry !== undefined
            ? it.estimatedPriceTry
            : estimateIngredientPriceTry(cleanName),
        checked: false,
        addedFromRecipe: it.addedFromRecipe,
        createdAt: now + idx,
      });
    });

    if (additions.length === 0) {
      if (!opts?.silentToast) {
        showToast('Bu ürünler zaten alışveriş listende.');
      }
      return [];
    }

    setState((prev) => ({
      ...prev,
      shoppingList: [...additions, ...prev.shoppingList],
    }));
    if (!opts?.silentToast) {
      showToast(`${additions.length} ürün alışveriş listesine eklendi.`, prevSnapshot);
    }
    return additions.map((a) => a.id);
  };

  const handleRemoveShoppingItemsSilently = (itemIds: string[]) => {
    if (itemIds.length === 0) return;
    const removeSet = new Set(itemIds);
    setState((prev) => ({
      ...prev,
      shoppingList: prev.shoppingList.filter((item) => !removeSet.has(item.id)),
    }));
  };

  const handleAddMissingIngredients = (
    missingNames: string[],
    recipeTitle?: string
  ): string[] => {
    return handleAddShoppingItemsBatch(
      missingNames.map((name) => ({
        name,
        amount: '1 adet',
        category: inferPantryCategory(name),
        estimatedPriceTry: estimateIngredientPriceTry(name),
        addedFromRecipe: recipeTitle,
      })),
      { silentToast: true }
    );
  };

  const handleAddShoppingSuggestions = (items: ChatShoppingItem[]): string[] => {
    return handleAddShoppingItemsBatch(items, { silentToast: true });
  };

  const handleToggleShoppingItem = (itemId: string) => {
    setState((prev) => ({
      ...prev,
      shoppingList: prev.shoppingList.map((item) =>
        item.id === itemId ? { ...item, checked: !item.checked } : item
      ),
    }));
  };

  const handleDeleteShoppingItem = (itemId: string) => {
    setState((prev) => ({
      ...prev,
      shoppingList: prev.shoppingList.filter((item) => item.id !== itemId),
    }));
  };

  const handleMoveCheckedToPantry = () => {
    const checkedItems = state.shoppingList.filter((i) => i.checked);
    if (checkedItems.length === 0) return;
    const prevSnapshot = state;
    const now = Date.now();
    const existingPantryKeys = new Set(
      state.pantryItems.map((p) => normalizeIngredientKey(p.name))
    );
    const additions: PantryItem[] = checkedItems
      .filter((i) => !existingPantryKeys.has(normalizeIngredientKey(i.name)))
      .map((i, idx) => ({
        id: `pantry-${now}-${idx}`,
        name: i.name,
        qtyLabel: i.amount || '1 adet',
        category: i.category ?? inferPantryCategory(i.name),
        priceTry: i.estimatedPriceTry ?? 0,
        addedDate: selectedDate,
      }));

    setState((prev) => ({
      ...prev,
      pantryItems: [...additions, ...prev.pantryItems],
      shoppingList: prev.shoppingList.filter((i) => !i.checked),
    }));
    showToast(
      `${checkedItems.length} ürün dolaba taşındı.`,
      prevSnapshot
    );
  };

  const handleClearCheckedShoppingItems = () => {
    setState((prev) => ({
      ...prev,
      shoppingList: prev.shoppingList.filter((item) => !item.checked),
    }));
    showToast('Alınan ürünler listeden temizlendi.');
  };

  const handleAddRecipeSuggestionMeal = (suggestion: ChatRecipeSuggestion): string => {
    const draft = recipeSuggestionToMealDraft(suggestion, selectedDate);
    return handleSaveManualMeal(draft, { silentToast: true });
  };

  const handleToggleSaveRecipe = (suggestion: ChatRecipeSuggestion): boolean => {
    const savedId = `saved-${suggestion.id}`;
    const alreadySaved = state.savedRecipes.some((r) => r.id === savedId);
    if (alreadySaved) {
      setState((prev) => ({
        ...prev,
        savedRecipes: prev.savedRecipes.filter((r) => r.id !== savedId),
      }));
      showToast('Tarif kayıtlardan kaldırıldı.');
      return false;
    }
    const nextSaved = buildSavedRecipeFromSuggestion(suggestion);
    setState((prev) => ({
      ...prev,
      savedRecipes: [nextSaved, ...prev.savedRecipes],
    }));
    showToast('Tarif kaydedildi.');
    return true;
  };

  const liveChatContext = useMemo(
    () =>
      buildLiveChatContext({
        selectedDate,
        profile: state.profile,
        bmr: targetCalc.bmr,
        autoTargetBlocked: targetCalc.autoTargetBlocked,
        targets: activeTargets,
        consumed: dailyTotals,
        waterGlasses,
        remainingBudgetTry: budget.remainingTry,
        dailySpendableTry: budget.dailySpendableTry,
        streakDays: streakSummary.streakDays,
        weeklySummary: weeklySummarySentence,
        dayMeals,
        dayWorkouts,
        pantryItems: state.pantryItems,
        shoppingList: state.shoppingList,
      }),
    [
      selectedDate,
      state.profile,
      targetCalc.bmr,
      targetCalc.autoTargetBlocked,
      activeTargets,
      dailyTotals,
      waterGlasses,
      budget.remainingTry,
      budget.dailySpendableTry,
      streakSummary.streakDays,
      weeklySummarySentence,
      dayMeals,
      dayWorkouts,
      state.pantryItems,
      state.shoppingList,
    ]
  );

  const weeklyCoachReport = useMemo(
    () =>
      calculateWeeklyCoachReport({
        allMeals: state.meals,
        expenses: state.expenses,
        waterByDate: state.waterByDate,
        waterTarget: state.profile.waterTargetGlasses,
        targets: activeTargets,
        budget,
        weights: state.weights,
        goalWeightKg: state.profile.goalWeightKg,
        todayKey,
      }),
    [
      state.meals,
      state.expenses,
      state.waterByDate,
      state.profile.waterTargetGlasses,
      state.profile.goalWeightKg,
      activeTargets,
      budget,
      state.weights,
      todayKey,
    ]
  );

  const dailyCoachInsights = useMemo(
    () =>
      generateDailyCoachInsights({
        profile: state.profile,
        bmr: targetCalc.bmr,
        targets: activeTargets,
        dailyTotals,
        dayMeals,
        allMeals: state.meals,
        expenses: state.expenses,
        budget,
        waterGlasses,
        waterTarget: state.profile.waterTargetGlasses,
        waterByDate: state.waterByDate,
        weights: state.weights,
        streakSummary,
        selectedDate,
        todayKey,
        dismissedIds: state.dismissedCoachAlerts?.[selectedDate] ?? [],
        coachMode: state.coachMode ?? 'all',
        coachTopicCooldownUntil: state.coachTopicCooldownUntil ?? {},
        coachDailyShownIds: state.coachDailyShownByDate?.[selectedDate] ?? [],
      }),
    [
      state.profile,
      targetCalc.bmr,
      activeTargets,
      dailyTotals,
      dayMeals,
      state.meals,
      state.expenses,
      budget,
      waterGlasses,
      state.waterByDate,
      state.weights,
      streakSummary,
      selectedDate,
      todayKey,
      state.dismissedCoachAlerts,
      state.coachMode,
      state.coachTopicCooldownUntil,
      state.coachDailyShownByDate,
    ]
  );

  const handleOpenChatWithCoach = useCallback(
    (insight: CoachInsight) => {
      const starter = buildCoachChatStarter(insight, liveChatContext);
      const now = Date.now();
      const threadId = `thread-${now}`;
      const title =
        insight.shortSummary.length > 36
          ? `${insight.shortSummary.slice(0, 34)}…`
          : insight.shortSummary;
      const openingMsg: ChefMessage = {
        id: `msg-coach-${now}`,
        role: 'chef',
        text: starter.text,
        quickChips: starter.quickChips,
        createdAt: now,
      };
      setState((prev) => {
        const prevShownMap = prev.coachDailyShownByDate ?? {};
        const dayShown = prevShownMap[selectedDate] ?? [];
        const nextDayShown = dayShown.includes(insight.id)
          ? dayShown
          : [...dayShown, insight.id].slice(0, 2);

        return {
          ...prev,
          coachTopicCooldownUntil: {
            ...(prev.coachTopicCooldownUntil ?? {}),
            [insight.id]: now + COACH_TOPIC_COOLDOWN_MS,
          },
          coachDailyShownByDate: {
            ...prevShownMap,
            [selectedDate]: nextDayShown,
          },
          chefThreads: [
            {
              id: threadId,
              title,
              createdAt: now,
              updatedAt: now,
              messages: [openingMsg],
            },
            ...prev.chefThreads.filter((t) => t.messages.length > 0),
          ],
          activeChefThreadId: threadId,
        };
      });
      setChefSubTab('sohbet');
      setActiveTab('sohbet');
    },
    [liveChatContext, selectedDate]
  );

  const handleAddChatMeal = (
    meal: ChatMealPreview,
    opts?: { deductFromBudget?: boolean }
  ): string => {
    const draft = chatMealToMealDraft(meal, selectedDate, opts);
    return handleSaveManualMeal(draft, { silentToast: true });
  };

  const handleDismissChatAction = (threadId: string, messageId: string) => {
    setState((prev) => ({
      ...prev,
      chefThreads: prev.chefThreads.map((thread) =>
        thread.id !== threadId
          ? thread
          : {
              ...thread,
              messages: thread.messages.map((m) =>
                m.id === messageId && m.action
                  ? { ...m, action: { ...m.action, status: 'dismissed' as const } }
                  : m
              ),
            }
      ),
    }));
  };

  const handleApplyChatAction = (
    threadId: string,
    messageId: string,
    action: ChatActionProposal
  ) => {
    if (action.blocked) return;
    const prevSnapshot = state;
    const markApplied = (threads: AppState['chefThreads']): AppState['chefThreads'] =>
      threads.map((thread) =>
        thread.id !== threadId
          ? thread
          : {
              ...thread,
              messages: thread.messages.map((m) =>
                m.id === messageId && m.action
                  ? { ...m, action: { ...m.action, status: 'applied' as const } }
                  : m
              ),
            }
      );

    if (action.kind === 'add_meal' && action.meal) {
      const draft = chatMealToMealDraft(action.meal, selectedDate);
      const now = Date.now();
      const mealId = `meal-${now}-${Math.random().toString(36).slice(2, 6)}`;
      const deducts = doesSourceDeductBudget(draft.source) && draft.costTry > 0;
      const expId = deducts ? `exp-${now}` : undefined;
      const newMeal: MealEntry = {
        ...draft,
        id: mealId,
        linkedExpenseId: expId,
        createdAt: now,
      };
      setState((prev) => ({
        ...prev,
        meals: [...prev.meals, newMeal],
        expenses:
          deducts && expId
            ? [
                ...prev.expenses,
                {
                  id: expId,
                  date: draft.date,
                  category: draft.source === 'ev' ? 'disarida' : draft.source,
                  title: draft.name,
                  amountTry: draft.costTry,
                  linkedMealId: mealId,
                  createdAt: now,
                },
              ]
            : prev.expenses,
        chefThreads: markApplied(prev.chefThreads),
      }));
      showToast(`"${draft.name}" eklendi.`, prevSnapshot);
      const matchedPantry = findMatchingPantryForMeal(draft.name, state.pantryItems);
      if (matchedPantry.length > 0) {
        setPendingPantryDeduction({ mealId, mealName: draft.name, items: matchedPantry });
      }
      return;
    }

    if (action.kind === 'add_shopping_items' && action.shoppingItems) {
      const now = Date.now();
      const existingKeys = new Set(
        state.shoppingList
          .filter((s) => !s.checked)
          .map((s) => normalizeIngredientKey(s.name))
      );
      const additions: ShoppingListItem[] = action.shoppingItems
        .filter((it) => !existingKeys.has(normalizeIngredientKey(it.name)))
        .map((it, idx) => ({
          id: `shop-${now}-${idx}`,
          name: it.name,
          amount: it.amount,
          category: it.category,
          estimatedPriceTry: it.estimatedPriceTry,
          checked: false,
          createdAt: now + idx,
        }));
      setState((prev) => ({
        ...prev,
        shoppingList: [...additions, ...prev.shoppingList],
        chefThreads: markApplied(prev.chefThreads),
      }));
      showToast(
        additions.length > 0
          ? `${additions.length} ürün alışveriş listesine eklendi.`
          : 'Ürünler zaten alışveriş listende.',
        prevSnapshot
      );
      return;
    }

    if (action.kind === 'update_water_target') {
      const nextWater = Math.max(
        MIN_WATER_GLASSES,
        Math.min(MAX_WATER_GLASSES, Math.round(Number(action.value) || 8))
      );
      setState((prev) => ({
        ...prev,
        profile: { ...prev.profile, waterTargetGlasses: nextWater },
        chefThreads: markApplied(prev.chefThreads),
      }));
      showToast(`Su hedefin ${nextWater} bardak olarak güncellendi.`, prevSnapshot);
      return;
    }

    if (action.kind === 'update_calorie_target') {
      if (targetCalc.autoTargetBlocked) return;
      const bmrFloor = Math.max(1200, Math.round(targetCalc.bmr));
      const safeCalories = Math.max(
        bmrFloor,
        Math.min(5000, Math.round(Number(action.value) || bmrFloor))
      );
      const base = activeTargets ?? {
        calories: safeCalories,
        protein: Math.round((safeCalories * 0.25) / 4),
        carbs: Math.round((safeCalories * 0.45) / 4),
        fat: Math.round((safeCalories * 0.3) / 9),
      };
      const ratio = base.calories > 0 ? safeCalories / base.calories : 1;
      setState((prev) => ({
        ...prev,
        approvedTargetOverride: {
          calories: safeCalories,
          protein: Math.max(40, Math.round(base.protein * ratio)),
          carbs: Math.max(50, Math.round(base.carbs * ratio)),
          fat: Math.max(25, Math.round(base.fat * ratio)),
          appliedAt: Date.now(),
          weekKey: selectedDate,
          reason: action.reason,
        },
        chefThreads: markApplied(prev.chefThreads),
      }));
      showToast(`Günlük hedefin ${safeCalories} kcal olarak güncellendi.`, prevSnapshot);
      return;
    }

    if (action.kind === 'update_budget') {
      const safeBudget = Math.max(
        MIN_BUDGET_TRY,
        Math.min(MAX_BUDGET_TRY, Math.round(Number(action.value) || 12000))
      );
      setState((prev) => ({
        ...prev,
        profile: { ...prev.profile, monthlyBudgetTry: safeBudget },
        chefThreads: markApplied(prev.chefThreads),
      }));
      showToast(
        `Aylık bütçen ${safeBudget.toLocaleString('tr-TR')} ₺ olarak güncellendi.`,
        prevSnapshot
      );
    }
  };

  if (!state.profile.onboardingCompleted) {
    return (
      <>
        <OnboardingFlow
          initialProfile={state.profile}
          theme={state.theme}
          onToggleTheme={handleToggleTheme}
          onComplete={handleCompleteOnboarding}
          onQuickDemo={handleQuickDemo}
        />
        <UndoToast toast={toast} onUndo={handleUndo} onDismiss={dismissToast} />
      </>
    );
  }

  const normalizedTab: NavTab =
    activeTab === 'kiler'
      ? 'sohbet'
      : activeTab === 'spor'
        ? 'ozet'
        : activeTab;

  const bugunHeaderInfo = (() => {
    const dt = parseLocalDateKey(selectedDate);
    const shortMonth = new Intl.DateTimeFormat('tr-TR', { month: 'short' })
      .format(dt)
      .replace(/\.$/, '');
    const shortWeekday = new Intl.DateTimeFormat('tr-TR', { weekday: 'short' })
      .format(dt)
      .replace(/\.$/, '');
    const compactDate = `${dt.getDate()} ${shortMonth}, ${shortWeekday}`;
    const weekdayOnly = new Intl.DateTimeFormat('tr-TR', {
      weekday: 'long',
    }).format(dt);
    const dayMonth = new Intl.DateTimeFormat('tr-TR', {
      day: 'numeric',
      month: 'long',
    }).format(dt);

    if (selectedDate === todayKey) {
      return { title: 'Bugün', eyebrow: compactDate };
    }
    if (selectedDate === addDaysLocal(todayKey, -1)) {
      return { title: 'Dün', eyebrow: `${compactDate} · Bugüne dön` };
    }
    if (selectedDate === addDaysLocal(todayKey, 1)) {
      return { title: 'Yarın', eyebrow: `${compactDate} · Bugüne dön` };
    }
    return { title: dayMonth, eyebrow: `${weekdayOnly} · Bugüne dön` };
  })();

  const pageTitle =
    normalizedTab === 'ozet'
      ? bugunHeaderInfo.title
      : normalizedTab === 'plan'
        ? 'Geçmiş'
        : normalizedTab === 'sohbet'
          ? 'Mutfak'
          : 'Ben';

  const bugunDateEyebrow = bugunHeaderInfo.eyebrow;

  const tabAction =
    normalizedTab === 'ozet' ? (
      <button
        type="button"
        data-testid="overview-shortcut-receipt"
        aria-label="Günün Fişi"
        title="Günün Fişi"
        onClick={() => {
          triggerFeedback('tap');
          setDailyReceiptOpen(true);
        }}
        className="focus-ring w-[44px] h-[44px] rounded-full bg-[var(--bg-card)] border border-[var(--separator)] inline-flex items-center justify-center text-[var(--text-primary)] cursor-pointer shrink-0 active:scale-[0.97] transition-transform duration-100"
      >
        <ReceiptText className="w-[19px] h-[19px]" strokeWidth={1.85} aria-hidden="true" />
      </button>
    ) : normalizedTab === 'plan' ? (
      <button
        type="button"
        data-testid="calendar-reports-btn"
        onPointerDown={handleGlassPointerDown}
        onClick={() => {
          triggerFeedback('tap');
          handleOpenReports('hafta', 'Geçmiş');
        }}
        className="glass-liquid-btn glass-interactive focus-ring min-h-[44px] px-4 rounded-full inline-flex items-center gap-1.5 text-[15px] font-semibold text-[var(--accent-text)] cursor-pointer shrink-0"
      >
        <BarChart3 className="w-[18px] h-[18px]" strokeWidth={1.9} aria-hidden="true" />
        <span>Raporlar</span>
      </button>
    ) : normalizedTab === 'sohbet' && chefSubTab === 'sohbet' ? (
      <button
        type="button"
        data-testid="chat-history-btn"
        onPointerDown={handleGlassPointerDown}
        onClick={() => {
          triggerFeedback('tap');
          setChefHistoryOpen(true);
        }}
        className="glass-liquid-btn glass-interactive focus-ring min-h-[44px] px-4 rounded-full inline-flex items-center gap-1.5 text-[15px] font-semibold text-[var(--accent-text)] cursor-pointer shrink-0"
      >
        <History className="w-[18px] h-[18px]" strokeWidth={1.9} aria-hidden="true" />
        <span>Geçmiş</span>
      </button>
    ) : null;

  const headerAction = tabAction;

  return (
    <MotionConfig reducedMotion="user">
      <AppShell
        activeTab={normalizedTab}
        pageTitle={pageTitle}
        headerEyebrow={normalizedTab === 'ozet' ? bugunDateEyebrow : undefined}
        onTitleClick={
          normalizedTab === 'ozet'
            ? () => {
                triggerFeedback('tap');
                setSelectedDate(todayKey);
              }
            : undefined
        }
        headerAction={headerAction}
        onSelectTab={(tab) => {
          dismissToast();
          setChatInputFocused(false);
          setActiveTab(tab);
        }}
        onOpenQuickAdd={() => openComposer({ tab: 'yaz' })}
        hideBottomDock={normalizedTab === 'sohbet' && chefSubTab === 'sohbet' && chatInputFocused}
        fullHeight={normalizedTab === 'sohbet' && chefSubTab === 'sohbet'}
      >
        <div
          key={normalizedTab}
          className={`animate-tab-enter ${
            normalizedTab === 'sohbet' && chefSubTab === 'sohbet'
              ? 'flex-1 min-h-0 flex flex-col overflow-hidden'
              : ''
          }`}
        >
          {normalizedTab === 'ozet' ? (
            <OverviewScreen
              profile={state.profile}
              bmr={targetCalc.bmr}
              tdeeBurnEstimate={targetCalc.tdee}
              todayKey={todayKey}
              selectedDate={selectedDate}
              onSelectDate={setSelectedDate}
              dailyTotals={dailyTotals}
              targets={activeTargets}
              autoTargetBlocked={targetCalc.autoTargetBlocked}
              budget={budget}
              dayMeals={dayMeals}
              allMeals={state.meals}
              expenses={state.expenses}
              pantryItems={state.pantryItems}
              yesterdayMeals={yesterdayMeals}
              waterGlasses={waterGlasses}
              waterTarget={state.profile.waterTargetGlasses}
              waterByDate={state.waterByDate}
              waterLogs={state.waterLogsByDate?.[selectedDate] ?? []}
              dismissedCoachIds={state.dismissedCoachAlerts?.[selectedDate] ?? []}
              coachMode={state.coachMode ?? 'all'}
              coachTopicCooldownUntil={state.coachTopicCooldownUntil ?? {}}
              coachDailyShownIds={state.coachDailyShownByDate?.[selectedDate] ?? []}
              weights={state.weights}
              storageWarning={storageWarning}
              onSetWater={handleSetWater}
              onAddWaterMl={handleAddWaterMl}
              onRecordCoachShown={handleRecordCoachShown}
              onDismissCoachInsight={handleDismissCoachInsight}
              onUpdateMonthlyBudget={handleUpdateMonthlyBudget}
              onAddSuggestedMeal={handleAddSuggestedMeal}
              onUpdateMeal={handleUpdateMeal}
              onDeleteMeal={handleDeleteMeal}
              onDeleteExpense={handleDeleteExpense}
              onToggleFavorite={handleToggleFavorite}
              onRepeatYesterday={handleRepeatYesterday}
              onRepeatYesterdayPeriod={handleRepeatYesterdayPeriod}
              streakSummary={streakSummary}
              overviewCards={state.overviewCards}
              fasting={state.fasting}
              onChangeFastingPlan={handleChangeFastingPlan}
              onStartFasting={handleStartFasting}
              onStopFasting={handleStopFasting}
              onUpdateFastingStart={handleUpdateFastingStart}
              onToggleRamadanMode={handleToggleRamadanMode}
              onOpenComposer={openComposer}
              onOpenChef={handleOpenChef}
              onOpenChatWithCoach={handleOpenChatWithCoach}
              onOpenProfile={() => setActiveTab('profil')}
              onOpenWeeklyReport={() => handleOpenReports('hafta', 'Bugün')}
              dayWorkouts={dayWorkouts}
              allWorkouts={state.workouts ?? []}
              onAddWorkouts={handleAddWorkouts}
              onDeleteWorkout={handleDeleteWorkout}
            />
          ) : normalizedTab === 'plan' ? (
            <CalendarReportsScreen
              segment={calendarSegment}
              onChangeSegment={setCalendarSegment}
              todayKey={todayKey}
              selectedDate={selectedDate}
              onSelectDate={setSelectedDate}
              meals={state.meals}
              waterByDate={state.waterByDate}
              waterTarget={state.profile.waterTargetGlasses}
              targets={activeTargets}
              dailyNotesByDate={state.dailyNotesByDate ?? {}}
              onSaveDailyNote={handleSaveDailyNote}
              onUpdateMeal={handleUpdateMeal}
              onDeleteMeal={handleDeleteMeal}
              onToggleFavorite={handleToggleFavorite}
              onAddMeal={() => openComposer({ tab: 'yaz' })}
            />
          ) : normalizedTab === 'sohbet' ? (
            <ChefHubScreen
              subTab={chefSubTab}
              onChangeSubTab={setChefSubTab}
              todayKey={todayKey}
              selectedDate={selectedDate}
              threads={state.chefThreads}
              activeThreadId={state.activeChefThreadId}
              liveContext={liveChatContext}
              pantryItems={state.pantryItems}
              shoppingList={state.shoppingList}
              remainingBudgetTry={budget.remainingTry}
              pendingPrompt={pendingChefPrompt}
              onConsumePendingPrompt={() => setPendingChefPrompt(null)}
              onSelectThread={handleSelectChefThread}
              onCreateNewThread={handleCreateNewChefThread}
              onDeleteThread={handleDeleteChefThread}
              onAppendMessages={handleAppendChefMessages}
              onUpdateMessageUiState={handleUpdateChefMessageUiState}
              onAddMealSuggestion={handleAddChatMeal}
              onAddRecipeSuggestionMeal={handleAddRecipeSuggestionMeal}
              savedRecipes={state.savedRecipes}
              onToggleSaveRecipe={handleToggleSaveRecipe}
              onRemoveMeal={handleRemoveMealSilently}
              onAddMissingIngredients={handleAddMissingIngredients}
              onAddShoppingSuggestions={handleAddShoppingSuggestions}
              onRemoveShoppingItems={handleRemoveShoppingItemsSilently}
              onApplyAction={handleApplyChatAction}
              onDismissAction={handleDismissChatAction}
              onInputFocusChange={setChatInputFocused}
              dockHidden={chatInputFocused}
              onCookWithPantry={() => handleOpenChef('Elimdekilerle ne pişirsem?')}
              onCookWithSpecificItems={(names) =>
                handleOpenChef(
                  `Elimdeki şu malzemeler bozulmadan ne pişirebilirim: ${names.join(', ')}`
                )
              }
              onAskChefWeeklyPlan={() => handleOpenChef('Bu hafta ne alayım?')}
              onOpenPantryScan={(mode) => setPantryScanModal({ open: true, mode })}
              onUpdatePantryItem={handleUpdatePantryItem}
              onDeletePantryItem={handleDeletePantryItem}
              onFinishAndListPantryItem={handleFinishAndListPantryItem}
              onAddShoppingItems={handleAddShoppingItemsBatch}
              onToggleShoppingItem={handleToggleShoppingItem}
              onDeleteShoppingItem={handleDeleteShoppingItem}
              onMoveCheckedToPantry={handleMoveCheckedToPantry}
              onClearCheckedShopping={handleClearCheckedShoppingItems}
              onNotify={(msg) => showToast(msg)}
              historyOpenExternal={chefHistoryOpen}
              onHistoryOpenExternalChange={setChefHistoryOpen}
              coachInsights={dailyCoachInsights}
              onDismissCoachInsight={handleDismissCoachInsight}
              coachReviewSource={{
                profile: state.profile,
                bmr: targetCalc.bmr,
                targets: activeTargets,
                meals: state.meals,
                expenses: state.expenses,
                waterByDate: state.waterByDate,
                weights: state.weights,
              }}
            />
          ) : (
            <ProfileScreen
              todayKey={todayKey}
              profile={state.profile}
              targets={activeTargets}
              weights={state.weights}
              theme={state.theme}
              isDemoActive={state.isDemoActive}
              fastingEnabled={state.fasting.enabled}
              coachMode={state.coachMode ?? 'all'}
              approvedTargetOverride={state.approvedTargetOverride}
              streakSummary={streakSummary}
              preferences={preferences}
              authUser={authUser}
              authBusy={authBusy}
              cloudSyncStatus={cloudSyncStatus}
              onGoogleSignIn={handleGoogleSignIn}
              onGoogleSignOut={handleGoogleSignOut}
              onUpdatePreferences={handleUpdatePreferences}
              onOpenCustomize={() => setCustomizeSheetOpen(true)}
              onSaveProfile={handleSaveProfile}
              onAddWeight={handleAddWeight}
              onToggleTheme={handleToggleTheme}
              onToggleFastingEnabled={handleToggleFastingEnabled}
              onChangeCoachMode={handleChangeCoachMode}
              onClearApprovedOverride={handleClearApprovedOverride}
              onClearDemo={handleClearDemo}
              onLoadDemo={handleLoadDemo}
              onRestartOnboarding={() =>
                setState((prev) => ({
                  ...prev,
                  profile: { ...prev.profile, onboardingCompleted: false },
                }))
              }
            />
          )}
        </div>
      </AppShell>

      {/* 1-Level Full-Screen Raporlar Page (Lazy-Loaded) */}
      <AnimatePresence>
        {reportsSheet.open ? (
          <Suspense key="nutrition-reports-suspense" fallback={null}>
            <NutritionReportsPage
              key="nutrition-reports-sheet"
              backLabel={reportsSheet.backLabel}
              initialPeriod={reportsSheet.period}
              todayKey={todayKey}
              selectedDate={selectedDate}
              onSelectDate={setSelectedDate}
              profile={state.profile}
              targets={activeTargets}
              meals={state.meals}
              expenses={state.expenses}
              waterByDate={state.waterByDate}
              weights={state.weights}
              streakSummary={streakSummary}
              weeklySummarySentence={weeklySummarySentence}
              weeklySuggestion={weeklySuggestion}
              weeklyCoachReport={weeklyCoachReport}
              onApproveSuggestion={handleApproveTargetSuggestion}
              onDismissSuggestion={handleDismissTargetSuggestion}
              onClose={() => setReportsSheet((prev) => ({ ...prev, open: false }))}
            />
          </Suspense>
        ) : null}
      </AnimatePresence>

      {/* 1-Level Full-Screen Spor Page opened from [+] > Spor */}
      <AnimatePresence>
        {workoutModalOpen ? (
          <WorkoutsDetailPage
            key="quick-add-workouts-page"
            dateLabel={formatTurkishDateLabel(selectedDate, todayKey)}
            selectedDate={selectedDate}
            profile={state.profile}
            dayWorkouts={dayWorkouts}
            allWorkouts={state.workouts ?? []}
            onAddWorkouts={handleAddWorkouts}
            onDeleteWorkout={handleDeleteWorkout}
            onClose={() => setWorkoutModalOpen(false)}
          />
        ) : null}
      </AnimatePresence>

      {/* Unified "Okut" Sheet (Pantry & Market Receipt with Auto-Detection & Mandatory Preview) */}
      <PantryScanSheet
        open={pantryScanModal.open}
        initialMode={pantryScanModal.mode}
        selectedDate={selectedDate}
        onClose={() => setPantryScanModal((prev) => ({ ...prev, open: false }))}
        onConfirmPantryItems={handleAddPantryItemsBatch}
        onConfirmMarketReceipt={handleConfirmMarketReceipt}
      />

      {/* Quiet 1-Tap Post-Meal Pantry Deduction Prompt (opaque bottom prompt queued after UndoToast) */}
      <AnimatePresence>
        {pendingPantryDeduction && !toast ? (
          <motion.div
            key="pantry-deduct-prompt"
            data-testid="pantry-deduction-prompt"
            initial={{ opacity: 0, y: 16, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.98 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="fixed left-4 right-4 bottom-[calc(86px+env(safe-area-inset-bottom,0px))] lg:left-auto lg:right-6 lg:bottom-6 lg:max-w-[420px] z-[65] max-w-[440px] mx-auto lg:mx-0"
          >
            <div className="bg-[var(--bg-elevated)] border border-[var(--separator)] shadow-lg rounded-[20px] px-4 py-3 flex flex-col gap-2.5">
              <p className="text-[14px] leading-[19px] text-[var(--text-primary)] min-w-0">
                <span className="text-[var(--text-secondary)]">Dolaptan düşülsün mü? </span>
                <span className="font-semibold">
                  {pendingPantryDeduction.items.map((i) => i.name).join(', ')}
                </span>
              </p>
              <div className="flex items-center justify-end gap-1.5 flex-wrap">
                <button
                  type="button"
                  data-testid="pantry-deduct-dismiss"
                  onClick={() => setPendingPantryDeduction(null)}
                  className="pressable focus-ring min-h-[44px] min-w-[44px] px-3 rounded-full text-[13.5px] font-medium text-[var(--text-secondary)] cursor-pointer"
                >
                  Hayır
                </button>
                <button
                  type="button"
                  data-testid="pantry-deduct-and-list"
                  onClick={handleConfirmPantryDeductionAndList}
                  className="pressable focus-ring min-h-[44px] px-3.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] text-[13.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ShoppingBasket className="w-4 h-4" strokeWidth={2.2} />
                  <span>Düş + Listele</span>
                </button>
                <button
                  type="button"
                  data-testid="pantry-deduct-confirm"
                  onClick={handleConfirmPantryDeduction}
                  className="pressable focus-ring min-h-[44px] min-w-[44px] px-4 rounded-full bg-[var(--accent)] text-white text-[13.5px] font-semibold cursor-pointer"
                >
                  Düş
                </button>
              </div>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <QuickAddSheet
        open={composerOpen}
        initialTab={composerTab}
        initialText={composerText}
        autoSubmitText={composerAutoSubmit}
        defaultPeriod={composerPeriod}
        selectedDate={selectedDate}
        todayKey={todayKey}
        onClose={() => setComposerOpen(false)}
        recentMeals={recentMeals}
        onQuickAddMeal={handleQuickAddMeal}
        onAddWaterMl={handleAddWaterMl}
        onOpenWorkouts={() => {
          setComposerOpen(false);
          setWorkoutModalOpen(true);
        }}
        onSaveManualMeal={handleSaveManualMeal}
        onSaveManualReceipt={handleSaveManualReceipt}
        onConfirmAiReceipt={handleConfirmAiReceipt}
      />

      <CustomizeOverviewSheet
        open={customizeSheetOpen}
        cards={state.overviewCards}
        fastingEnabled={state.fasting.enabled}
        onClose={() => setCustomizeSheetOpen(false)}
        onChangeCards={handleChangeOverviewCards}
        onToggleFastingEnabled={handleToggleFastingEnabled}
        onResetDefaults={handleResetOverviewCards}
      />

      <DailyReceiptModal
        open={dailyReceiptOpen}
        onClose={() => setDailyReceiptOpen(false)}
        userName={state.profile.name}
        selectedDate={selectedDate}
        todayKey={todayKey}
        dayMeals={dayMeals}
        dailyTotals={dailyTotals}
        targets={activeTargets}
        waterGlasses={waterGlasses}
        waterTarget={state.profile.waterTargetGlasses}
        dailySpendTry={state.expenses
          .filter((e) => e.date === selectedDate)
          .reduce((sum, e) => sum + e.amountTry, 0)}
        remainingBudgetTry={budget.remainingTry}
        onNotify={(msg) => showToast(msg)}
      />

      <UndoToast toast={toast} onUndo={handleUndo} onDismiss={dismissToast} />
    </MotionConfig>
  );
}
