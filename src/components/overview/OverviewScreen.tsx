import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { AlertTriangle, ChevronDown, Plus, Sparkles } from 'lucide-react';
import type {
  CoachMode,
  ExpenseEntry,
  FastingPlanHours,
  FastingState,
  MacroTargets,
  MealEntry,
  MealPeriod,
  OverviewCardConfig,
  PantryItem,
  UserProfile,
  WaterLogEntry,
  WeightEntry,
  WorkoutEntry,
} from '../../types/app';
import type { QuickAddTab } from '../modals/QuickAddSheet';
import { formatTurkishDateLabel } from '../../utils/date';
import type {
  DailyNutritionTotals,
  MonthlyBudgetSummary,
} from '../../utils/calculations';
import type { StreakAndBadgesSummary } from '../../utils/progress';
import {
  buildEveningGapClosers,
  generateDailyCoachInsights,
  getScreenCoachInsight,
  type CoachInsight,
  type MacroMealSuggestion,
} from '../../utils/coach';
import { formatInt } from '../../utils/format';
import { WeekRingStrip } from './WeekRingStrip';
import { CaloriePlateRing } from './CaloriePlateRing';
import { MacroRingCards, type MacroRingCardData } from './MacroRingCards';
import { MealPeriodCards } from './MealPeriodCards';
import { TrackingGrid2x2, type TrackTileId } from './TrackingGrid2x2';
import { MealEditSheet } from './MealEditSheet';
import { FastingTimerCard } from './FastingTimerCard';
import { OverviewCoachLine } from './details/CoachComponents';
import { FullScreenDetailShell } from './details/FullScreenDetailShell';
import { MacrosDetailPage } from './details/MacrosDetailPage';
import { WaterDetailPage } from './details/WaterDetailPage';
import { BudgetDetailPage } from './details/BudgetDetailPage';
import { CaloriesDetailPage } from './details/CaloriesDetailPage';
import { WorkoutsDetailPage } from './details/WorkoutsDetailPage';

type DetailPageId = 'calories' | 'macros' | 'fasting' | 'water' | 'budget' | 'workouts';

const TRACK_TILE_IDS: TrackTileId[] = ['water', 'budget', 'workouts', 'fasting'];

interface OverviewScreenProps {
  profile: UserProfile;
  bmr: number;
  tdeeBurnEstimate: number;
  todayKey: string;
  selectedDate: string;
  onSelectDate: (dateKey: string) => void;
  dailyTotals: DailyNutritionTotals;
  targets: MacroTargets | null;
  autoTargetBlocked: boolean;
  budget: MonthlyBudgetSummary;
  dayMeals: MealEntry[];
  allMeals: MealEntry[];
  expenses: ExpenseEntry[];
  pantryItems?: PantryItem[];
  yesterdayMeals: MealEntry[];
  waterGlasses: number;
  waterTarget: number;
  waterByDate: Record<string, number>;
  waterLogs: WaterLogEntry[];
  dismissedCoachIds: string[];
  coachMode: CoachMode;
  coachTopicCooldownUntil: Record<string, number>;
  coachDailyShownIds: string[];
  weights: WeightEntry[];
  storageWarning: string | null;
  onSetWater: (nextGlasses: number) => void;
  onAddWaterMl: (ml: number) => void;
  onRecordCoachShown: (insightId: string) => void;
  onDismissCoachInsight?: (insightId: string) => void;
  onUpdateMonthlyBudget: (nextBudgetTry: number) => void;
  onAddSuggestedMeal: (suggestion: MacroMealSuggestion) => void;
  onUpdateMeal: (updated: MealEntry) => void;
  onDeleteMeal: (mealId: string) => void;
  onDeleteExpense: (expenseId: string) => void;
  onToggleFavorite: (mealId: string) => void;
  onRepeatYesterday: () => void;
  onRepeatYesterdayPeriod?: (period: MealPeriod) => void;
  streakSummary: StreakAndBadgesSummary;
  overviewCards: OverviewCardConfig[];
  fasting: FastingState;
  onChangeFastingPlan: (planHours: FastingPlanHours) => void;
  onStartFasting: () => void;
  onStopFasting: (completed: boolean) => void;
  onUpdateFastingStart?: (startedAtMs: number) => void;
  onToggleRamadanMode?: (enabled: boolean) => void;
  onOpenComposer: (opts: {
    tab?: QuickAddTab;
    period?: MealPeriod;
    initialText?: string;
    autoSubmit?: boolean;
  }) => void;
  onOpenChef: (prompt?: string) => void;
  onOpenChatWithCoach: (insight: CoachInsight) => void;
  onOpenProfile: () => void;
  onOpenWeeklyReport: () => void;
  dayWorkouts?: WorkoutEntry[];
  allWorkouts?: WorkoutEntry[];
  onAddWorkouts?: (entries: Array<Omit<WorkoutEntry, 'id' | 'createdAt'>>) => void;
  onDeleteWorkout?: (workoutId: string) => void;
  openWorkoutsSignal?: number;
  onConsumeOpenWorkouts?: () => void;
}

const PERIOD_SORT: Record<MealPeriod, number> = {
  kahvalti: 0,
  ogle: 1,
  aksam: 2,
  ara_ogun: 3,
};

/**
 * Bugün — Open Culinary Ledger Architecture:
 * 1. Editorial Monday-first calendar ribbon (borderless, hairline anchor)
 * 2. Unified Open-Canvas Hero (68px Bricolage numeral + Macro-weighted Horizon bar + 3-col Macro ticker)
 * 3. Asymmetric Living Pulse Tiles (GPU-animated Water + calm Budget + quiet Workout/Fasting pill row)
 * 4. Editorial Day Timeline (Öğünler — figure-ground only on filled meals, open rows on empty periods)
 * 5. Progressive Disclosure hairline accordion ("Günü dengele") + accent-ruled Coach line
 */
export function OverviewScreen({
  profile,
  bmr,
  tdeeBurnEstimate,
  todayKey,
  selectedDate,
  onSelectDate,
  dailyTotals,
  targets,
  autoTargetBlocked,
  budget,
  dayMeals,
  allMeals,
  expenses,
  pantryItems = [],
  yesterdayMeals,
  waterGlasses,
  waterTarget,
  waterByDate,
  waterLogs,
  dismissedCoachIds,
  coachMode,
  coachTopicCooldownUntil,
  coachDailyShownIds,
  weights,
  storageWarning,
  onSetWater,
  onAddWaterMl,
  onRecordCoachShown,
  onDismissCoachInsight,
  onUpdateMonthlyBudget,
  onAddSuggestedMeal,
  onUpdateMeal,
  onDeleteMeal,
  onDeleteExpense,
  onToggleFavorite,
  onRepeatYesterday,
  onRepeatYesterdayPeriod,
  streakSummary,
  overviewCards,
  fasting,
  onChangeFastingPlan,
  onStartFasting,
  onStopFasting,
  onUpdateFastingStart,
  onToggleRamadanMode,
  onOpenComposer,
  onOpenChef,
  onOpenChatWithCoach,
  onOpenProfile,
  onOpenWeeklyReport,
  dayWorkouts = [],
  allWorkouts = [],
  onAddWorkouts,
  onDeleteWorkout,
  openWorkoutsSignal = 0,
  onConsumeOpenWorkouts,
}: OverviewScreenProps) {
  const [openDetail, setOpenDetail] = useState<DetailPageId | null>(null);
  const [editingMeal, setEditingMeal] = useState<MealEntry | null>(null);
  const [eveningCloserExpanded, setEveningCloserExpanded] = useState(false);

  useEffect(() => {
    if (openWorkoutsSignal > 0) {
      setOpenDetail('workouts');
      onConsumeOpenWorkouts?.();
    }
  }, [openWorkoutsSignal, onConsumeOpenWorkouts]);

  const workoutsSummary = useMemo(() => {
    const burnedKcal = dayWorkouts.reduce((sum, w) => sum + w.caloriesBurned, 0);
    const totalMinutes = dayWorkouts.reduce((sum, w) => sum + w.durationMinutes, 0);
    return { burnedKcal, totalMinutes, count: dayWorkouts.length };
  }, [dayWorkouts]);

  const dateLabel = useMemo(
    () => formatTurkishDateLabel(selectedDate, todayKey),
    [selectedDate, todayKey]
  );

  const orderedMeals = useMemo(
    () =>
      [...dayMeals].sort(
        (a, b) =>
          PERIOD_SORT[a.period] - PERIOD_SORT[b.period] ||
          a.createdAt - b.createdAt
      ),
    [dayMeals]
  );

  const activeEditingMeal = useMemo(() => {
    if (!editingMeal) return null;
    return dayMeals.find((m) => m.id === editingMeal.id) ?? editingMeal;
  }, [editingMeal, dayMeals]);

  const coachInput = useMemo(
    () => ({
      profile,
      bmr,
      targets,
      dailyTotals,
      dayMeals,
      allMeals,
      expenses,
      budget,
      waterGlasses,
      waterTarget,
      waterByDate,
      weights,
      streakSummary,
      selectedDate,
      todayKey,
      dismissedIds: dismissedCoachIds,
      coachMode,
      coachTopicCooldownUntil,
      coachDailyShownIds,
    }),
    [
      profile,
      bmr,
      targets,
      dailyTotals,
      dayMeals,
      allMeals,
      expenses,
      budget,
      waterGlasses,
      waterTarget,
      waterByDate,
      weights,
      streakSummary,
      selectedDate,
      todayKey,
      dismissedCoachIds,
      coachMode,
      coachTopicCooldownUntil,
      coachDailyShownIds,
    ]
  );

  const dailyCoachInsights = useMemo(
    () => generateDailyCoachInsights(coachInput),
    [coachInput]
  );

  const primaryCoachInsight = dailyCoachInsights[0] ?? null;

  useEffect(() => {
    if (!primaryCoachInsight) return;
    if (selectedDate !== todayKey) return;
    if (coachDailyShownIds.includes(primaryCoachInsight.id)) return;
    onRecordCoachShown(primaryCoachInsight.id);
  }, [primaryCoachInsight, selectedDate, todayKey, coachDailyShownIds, onRecordCoachShown]);

  const macroCardsData: MacroRingCardData[] = useMemo(
    () => [
      {
        key: 'protein',
        label: 'Protein',
        consumed: dailyTotals.protein,
        target: targets?.protein ?? null,
      },
      {
        key: 'carbs',
        label: 'Karb',
        consumed: dailyTotals.carbs,
        target: targets?.carbs ?? null,
      },
      {
        key: 'fat',
        label: 'Yağ',
        consumed: dailyTotals.fat,
        target: targets?.fat ?? null,
      },
    ],
    [dailyTotals.protein, dailyTotals.carbs, dailyTotals.fat, targets]
  );

  const remainingCalories = targets
    ? Math.max(0, targets.calories - dailyTotals.calories)
    : 0;
  const remainingProtein = targets
    ? Math.max(0, targets.protein - dailyTotals.protein)
    : 0;

  const eveningGapClosers = useMemo(() => {
    if (!targets || selectedDate !== todayKey) return [];
    return buildEveningGapClosers({
      remainingCalories,
      remainingProtein,
      dailySpendableTry: budget.dailySpendableTry,
      pantryItems,
      allergies: profile.allergies,
      currentHour: new Date().getHours(),
      consumedCalories: dailyTotals.calories,
      targetCalories: targets.calories,
    });
  }, [
    targets,
    selectedDate,
    todayKey,
    remainingCalories,
    remainingProtein,
    budget.dailySpendableTry,
    pantryItems,
    profile.allergies,
    dailyTotals.calories,
  ]);

  const visibleTrackTiles = useMemo((): TrackTileId[] => {
    const ordered: TrackTileId[] = [];
    for (const card of overviewCards) {
      if (!TRACK_TILE_IDS.includes(card.id as TrackTileId)) continue;
      const id = card.id as TrackTileId;
      if (!card.visible) continue;
      if (id === 'fasting' && !fasting.enabled) continue;
      if (!ordered.includes(id)) ordered.push(id);
    }
    for (const fallbackId of ['water', 'budget', 'workouts'] as TrackTileId[]) {
      const configured = overviewCards.find((c) => c.id === fallbackId);
      if (!configured && !ordered.includes(fallbackId)) {
        ordered.push(fallbackId);
      }
    }
    return ordered;
  }, [overviewCards, fasting.enabled]);

  const fastingElapsedHours =
    fasting.isActive && fasting.startedAt
      ? Math.floor(Math.max(0, Date.now() - fasting.startedAt) / 3_600_000)
      : null;

  const fastingHeroValue =
    fastingElapsedHours !== null
      ? `${fastingElapsedHours}/${fasting.planHours} sa`
      : `${fasting.planHours}:${24 - fasting.planHours}`;

  const handleCoachAction = (insight: CoachInsight) => {
    switch (insight.actionKind) {
      case 'add_water':
        onAddWaterMl(250);
        break;
      case 'open_macros':
        setOpenDetail('macros');
        break;
      case 'open_water':
        setOpenDetail('water');
        break;
      case 'open_budget':
        setOpenDetail('budget');
        break;
      case 'open_streak':
        setOpenDetail(null);
        onOpenWeeklyReport();
        break;
      case 'open_profile':
        setOpenDetail(null);
        onOpenProfile();
        break;
      case 'open_composer':
      case 'open_meals':
        setOpenDetail(null);
        onOpenComposer({ tab: 'yaz' });
        break;
      case 'open_chef_dinner':
        setOpenDetail(null);
        onOpenChef(
          'Akşam için kalan kalorime ve dolabıma uygun pratik bir tarif önerir misin?'
        );
        break;
    }
  };

  return (
    <div className="flex flex-col gap-6">
      {/* 1. Editorial Monday-First Calendar Ribbon */}
      <WeekRingStrip
        selectedDate={selectedDate}
        todayKey={todayKey}
        allMeals={allMeals}
        targetCalories={targets?.calories ?? null}
        onSelectDate={onSelectDate}
      />

      {storageWarning ? (
        <div
          role="alert"
          className="rounded-[18px] bg-[var(--color-error-soft)] px-4 py-3 flex items-start gap-2 text-[13px] leading-[18px] text-[var(--color-error)]"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.9} />
          <span>{storageWarning}</span>
        </div>
      ) : null}

      {/* 2. Unified Open-Canvas Hero (Proximity binds Energy Horizon + Macro Ticker) */}
      <div className="flex flex-col gap-3">
        <CaloriePlateRing
          variant="hero"
          consumedCalories={dailyTotals.calories}
          targetCalories={targets?.calories ?? null}
          burnedCalories={workoutsSummary.burnedKcal}
          macroBreakdown={{
            protein: dailyTotals.protein,
            carbs: dailyTotals.carbs,
            fat: dailyTotals.fat,
          }}
          autoTargetBlocked={autoTargetBlocked}
          onOpenProfile={onOpenProfile}
          onOpenDetail={() => setOpenDetail('calories')}
        />

        <MacroRingCards
          items={macroCardsData}
          onOpenMacros={() => setOpenDetail('macros')}
        />
      </div>

      {/* 3. Asymmetric Living Pulse Strip (Water + Budget + quiet Workout/Fasting pills) */}
      <TrackingGrid2x2
        visibleTileIds={visibleTrackTiles}
        waterGlasses={waterGlasses}
        waterTarget={waterTarget}
        budget={budget}
        workoutsBurnedKcal={workoutsSummary.burnedKcal}
        workoutsMinutes={workoutsSummary.totalMinutes}
        workoutsCount={workoutsSummary.count}
        fasting={fasting}
        onOpenDetail={(id) => setOpenDetail(id)}
        onAddWaterMl={onAddWaterMl}
      />

      {/* 4. Editorial Meal Timeline (Öğünler) */}
      <div className="pt-1">
        <MealPeriodCards
          dayMeals={dayMeals}
          yesterdayMeals={yesterdayMeals}
          onSelectMeal={(meal) => setEditingMeal(meal)}
          onAddMealForPeriod={(period) => onOpenComposer({ tab: 'yaz', period })}
          onRepeatYesterday={onRepeatYesterday}
          onRepeatYesterdayPeriod={onRepeatYesterdayPeriod}
        />
      </div>

      {/* 5. Progressive Disclosure Hairline Accordion ("Günü dengele") */}
      {eveningGapClosers.length > 0 ? (
        <section
          data-testid="evening-gap-closer-card"
          aria-label="Günü dengele"
          className="border-t-[0.5px] border-[var(--separator)] pt-1"
        >
          <button
            type="button"
            data-testid="evening-gap-toggle"
            aria-expanded={eveningCloserExpanded}
            onClick={() => setEveningCloserExpanded((prev) => !prev)}
            className="focus-ring w-full min-h-[48px] py-2 flex items-center justify-between gap-2.5 text-left cursor-pointer active:scale-[0.99] transition-transform duration-100 rounded-[12px]"
          >
            <span className="text-[13.5px] leading-[18px] font-semibold text-[var(--text-primary)] truncate tabular-nums">
              Günü dengele · {formatInt(remainingCalories)} kcal, {formatInt(remainingProtein)} g P kaldı
            </span>
            <ChevronDown
              className={`w-4 h-4 text-[var(--text-tertiary)] shrink-0 transition-transform duration-200 ${
                eveningCloserExpanded ? 'rotate-180' : ''
              }`}
              strokeWidth={1.9}
              aria-hidden="true"
            />
          </button>

          {eveningCloserExpanded ? (
            <div className="pt-1 pb-2 flex flex-col gap-2">
              <div className="rounded-[20px] bg-[var(--bg-tonal)] overflow-hidden divide-y-[0.5px] divide-[var(--separator)]">
                {eveningGapClosers.map((item) => (
                  <div
                    key={item.id}
                    data-testid={`evening-gap-item-${item.id}`}
                    className="px-4 py-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                      <span className="text-[14px] leading-[19px] font-semibold text-[var(--text-primary)]">
                        {item.name}
                      </span>
                      <span className="text-[12px] leading-[16px] text-[var(--text-secondary)] tabular-nums">
                        ~{formatInt(item.calories)} kcal · {formatInt(item.protein)} g protein
                      </span>
                      {item.reasonLabel ? (
                        <span
                          className={`text-[12px] leading-[16px] font-medium ${
                            item.extraCostTry === 0
                              ? 'text-[var(--color-budget-text)]'
                              : 'text-[var(--text-tertiary)]'
                          }`}
                        >
                          {item.reasonLabel}
                        </span>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      data-testid={`evening-gap-add-${item.id}`}
                      onClick={() => onAddSuggestedMeal(item)}
                      className="focus-ring min-h-[44px] px-3.5 rounded-full bg-[var(--bg-card)] text-[var(--accent-text)] text-[13px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0 active:scale-[0.95] transition-transform duration-100"
                    >
                      <Plus className="w-3.5 h-3.5" strokeWidth={2.3} />
                      <span>Ekle</span>
                    </button>
                  </div>
                ))}
              </div>

              <button
                type="button"
                data-testid="evening-gap-chef-cta"
                onClick={() => {
                  const topPantry = pantryItems.slice(0, 4).map((p) => p.name);
                  const pantryClause =
                    topPantry.length > 0 ? ` Dolabımda ${topPantry.join(', ')} var.` : '';
                  onOpenChef(
                    `Günü kapatmak için ${formatInt(remainingCalories)} kcal ve ${formatInt(remainingProtein)} g protein açığım var.${pantryClause} Bütçeme uygun pratik bir akşam tarifi önerir misin?`
                  );
                }}
                className="focus-ring w-full min-h-[44px] px-4 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.97] transition-transform duration-100"
              >
                <Sparkles className="w-4 h-4" strokeWidth={2} />
                <span>Şefle tarif üret</span>
              </button>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* 6. Quiet Accent-Ruled Coach Line */}
      <OverviewCoachLine
        insight={primaryCoachInsight}
        onOpen={onOpenChatWithCoach}
        onDismiss={onDismissCoachInsight}
      />

      {/* 1-Level Detail Pages */}
      <AnimatePresence>
        {openDetail === 'macros' ? (
          <MacrosDetailPage
            key="detail-macros"
            dateLabel={dateLabel}
            selectedDate={selectedDate}
            dailyTotals={dailyTotals}
            targets={targets}
            dayMeals={orderedMeals}
            allMeals={allMeals}
            allergies={profile.allergies}
            pantryItems={pantryItems}
            coachInsight={getScreenCoachInsight('macros', coachInput)}
            onCoachAction={handleCoachAction}
            onAddSuggestedMeal={onAddSuggestedMeal}
            onOpenChef={(prompt) => {
              setOpenDetail(null);
              onOpenChef(prompt);
            }}
            onClose={() => setOpenDetail(null)}
          />
        ) : null}

        {openDetail === 'water' ? (
          <WaterDetailPage
            key="detail-water"
            dateLabel={dateLabel}
            selectedDate={selectedDate}
            waterGlasses={waterGlasses}
            waterTarget={waterTarget}
            waterByDate={waterByDate}
            waterLogs={waterLogs}
            coachInsight={getScreenCoachInsight('water', coachInput)}
            onCoachAction={handleCoachAction}
            onSetWater={onSetWater}
            onAddWaterMl={onAddWaterMl}
            onClose={() => setOpenDetail(null)}
          />
        ) : null}

        {openDetail === 'budget' ? (
          <BudgetDetailPage
            key="detail-budget"
            selectedDate={selectedDate}
            todayKey={todayKey}
            budget={budget}
            dailyTotals={dailyTotals}
            coachInsight={getScreenCoachInsight('budget', coachInput)}
            onCoachAction={handleCoachAction}
            onUpdateMonthlyBudget={onUpdateMonthlyBudget}
            onDeleteExpense={onDeleteExpense}
            onClose={() => setOpenDetail(null)}
          />
        ) : null}

        {openDetail === 'calories' ? (
          <CaloriesDetailPage
            key="detail-calories"
            dateLabel={dateLabel}
            dailyTotals={dailyTotals}
            targets={targets}
            tdeeBurnEstimate={tdeeBurnEstimate}
            dayMeals={orderedMeals}
            coachInsight={getScreenCoachInsight('calories', coachInput)}
            onCoachAction={handleCoachAction}
            onOpenAddMeal={() => {
              setOpenDetail(null);
              onOpenComposer({ tab: 'yaz' });
            }}
            onClose={() => setOpenDetail(null)}
          />
        ) : null}

        {openDetail === 'workouts' ? (
          <WorkoutsDetailPage
            key="detail-workouts"
            dateLabel={dateLabel}
            selectedDate={selectedDate}
            profile={profile}
            dayWorkouts={dayWorkouts}
            allWorkouts={allWorkouts}
            onAddWorkouts={(entries) => onAddWorkouts?.(entries)}
            onDeleteWorkout={(id) => onDeleteWorkout?.(id)}
            onClose={() => setOpenDetail(null)}
          />
        ) : null}

        {openDetail === 'fasting' ? (
          <FullScreenDetailShell
            key="detail-fasting"
            pageId="fasting"
            title="Aralıklı oruç"
            dateLabel={dateLabel}
            heroValue={fastingHeroValue}
            heroSubtitle={fasting.isActive ? 'Oruç sayacı aktif' : 'Başlamaya hazır'}
            onClose={() => setOpenDetail(null)}
          >
            <FastingTimerCard
              fasting={fasting}
              onChangePlan={onChangeFastingPlan}
              onStartFasting={onStartFasting}
              onStopFasting={onStopFasting}
              onUpdateStartedAt={onUpdateFastingStart}
              onToggleRamadanMode={onToggleRamadanMode}
            />
          </FullScreenDetailShell>
        ) : null}
      </AnimatePresence>

      {/* 1-Level Meal Edit Sheet */}
      <MealEditSheet
        meal={activeEditingMeal}
        onClose={() => setEditingMeal(null)}
        onSave={onUpdateMeal}
        onDelete={onDeleteMeal}
        onToggleFavorite={onToggleFavorite}
      />
    </div>
  );
}
