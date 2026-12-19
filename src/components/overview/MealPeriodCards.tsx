import { useMemo, useState } from 'react';
import { ChevronRight, Plus, RotateCcw } from 'lucide-react';
import type { MealEntry, MealPeriod } from '../../types/app';
import { formatInt, MEAL_PERIOD_LABELS } from '../../utils/format';
import { triggerFeedback } from '../../utils/feedback';

interface MealPeriodCardsProps {
  dayMeals: MealEntry[];
  yesterdayMeals: MealEntry[];
  onSelectMeal: (meal: MealEntry) => void;
  onAddMealForPeriod: (period: MealPeriod) => void;
  onRepeatYesterday: () => void;
  onRepeatYesterdayPeriod?: (period: MealPeriod) => void;
}

type MealWithOptionalMedia = MealEntry & {
  imageUrl?: string;
  photoUrl?: string;
};

const PERIOD_ORDER: MealPeriod[] = ['kahvalti', 'ogle', 'aksam', 'ara_ogun'];

function MealPhotoThumbnail({ meal }: { meal: MealWithOptionalMedia }) {
  const [imgBroken, setImgBroken] = useState(false);
  const src = meal.imageUrl || meal.photoUrl;

  if (!src || imgBroken) return null;

  return (
    <img
      src={src}
      alt={meal.name}
      referrerPolicy="no-referrer"
      onError={() => setImgBroken(true)}
      className="w-[42px] h-[42px] rounded-[12px] object-cover shrink-0 bg-[var(--bg-well)]"
    />
  );
}

/**
 * Editorial Day Timeline ("Sofra Akışı"):
 * - Breaks free of the monolithic Settings box.
 * - Filled periods float lightly as cohesive tonal groups (Gestalt figure-ground).
 * - Empty periods stay whisper-quiet directly on the open canvas with 0.5px hairlines
 *   and instant "+ ekle" / "Dünkünü ekle" affordances.
 */
export function MealPeriodCards({
  dayMeals,
  yesterdayMeals,
  onSelectMeal,
  onAddMealForPeriod,
  onRepeatYesterday,
  onRepeatYesterdayPeriod,
}: MealPeriodCardsProps) {
  const grouped = useMemo(() => {
    const map: Record<MealPeriod, MealEntry[]> = {
      kahvalti: [],
      ogle: [],
      aksam: [],
      ara_ogun: [],
    };
    const sorted = [...dayMeals].sort((a, b) => a.createdAt - b.createdAt);
    for (const meal of sorted) {
      map[meal.period].push(meal);
    }
    return map;
  }, [dayMeals]);

  const yesterdayByPeriod = useMemo(() => {
    const map: Record<MealPeriod, MealEntry[]> = {
      kahvalti: [],
      ogle: [],
      aksam: [],
      ara_ogun: [],
    };
    for (const meal of yesterdayMeals) {
      map[meal.period].push(meal);
    }
    return map;
  }, [yesterdayMeals]);

  return (
    <section
      aria-label="Bugünkü öğünler"
      data-testid="bento-tile-meals"
      className="flex flex-col gap-3"
    >
      <div className="flex items-center justify-between gap-2 min-h-[28px]">
        <h2 className="ios-section-header">Öğünler</h2>
        {dayMeals.length === 0 && yesterdayMeals.length > 0 ? (
          <button
            type="button"
            data-testid="repeat-yesterday-btn"
            onClick={() => {
              triggerFeedback('tap');
              onRepeatYesterday();
            }}
            className="focus-ring min-h-[44px] px-2.5 -mr-1.5 rounded-full inline-flex items-center gap-1.5 text-[13px] font-semibold text-[var(--accent-text)] cursor-pointer active:scale-[0.96] transition-transform duration-100"
          >
            <RotateCcw className="w-3.5 h-3.5" strokeWidth={2} aria-hidden="true" />
            <span>Dünü tekrarla ({yesterdayMeals.length})</span>
          </button>
        ) : null}
      </div>

      <div className="flex flex-col">
        {PERIOD_ORDER.map((period) => {
          const meals = grouped[period];
          const periodCalories = meals.reduce((sum, m) => sum + m.calories, 0);
          const periodLabel = MEAL_PERIOD_LABELS[period];
          const isEmpty = meals.length === 0;
          const hasYesterdayForPeriod =
            isEmpty && Boolean(onRepeatYesterdayPeriod) && yesterdayByPeriod[period].length > 0;

          return (
            <div
              key={period}
              data-testid={`meal-period-card-${period}`}
              className={
                isEmpty
                  ? 'border-b-[0.5px] border-[var(--separator)] last:border-b-0'
                  : 'pb-4'
              }
            >
              {/* Open Period Header */}
              <div className="min-h-[50px] flex items-center justify-between gap-2">
                <div className="flex items-baseline gap-2.5 min-w-0 flex-1">
                  <h3
                    className={`font-display text-[17px] leading-[22px] tracking-[-0.015em] truncate ${
                      isEmpty
                        ? 'font-semibold text-[var(--text-secondary)]'
                        : 'font-bold text-[var(--text-primary)]'
                    }`}
                  >
                    {periodLabel}
                  </h3>
                  {!isEmpty ? (
                    <span className="text-[13px] leading-[18px] font-medium text-[var(--text-tertiary)] tabular-nums shrink-0">
                      {formatInt(periodCalories)} kcal
                    </span>
                  ) : null}
                </div>

                <div className="flex items-center gap-0.5 shrink-0 -mr-2">
                  {hasYesterdayForPeriod && onRepeatYesterdayPeriod ? (
                    <button
                      type="button"
                      data-testid={`repeat-yesterday-period-${period}`}
                      onClick={() => {
                        triggerFeedback('tap');
                        onRepeatYesterdayPeriod(period);
                      }}
                      className="focus-ring min-h-[44px] px-2.5 rounded-full text-[12px] leading-[16px] font-semibold text-[var(--accent-text)] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer active:scale-[0.96] transition-transform duration-100"
                    >
                      <RotateCcw className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
                      <span>Dünkünü ekle</span>
                    </button>
                  ) : null}

                  <button
                    type="button"
                    data-testid={`add-meal-${period}`}
                    aria-label={`${periodLabel} ekle`}
                    onClick={() => {
                      triggerFeedback('tap');
                      onAddMealForPeriod(period);
                    }}
                    className="focus-ring w-[44px] h-[44px] rounded-full flex items-center justify-center shrink-0 cursor-pointer active:scale-[0.92] transition-transform duration-100"
                  >
                    <span
                      className={`w-[28px] h-[28px] rounded-full inline-flex items-center justify-center ${
                        isEmpty
                          ? 'bg-[var(--bg-tonal)] text-[var(--text-secondary)]'
                          : 'bg-[var(--bg-well)] text-[var(--text-primary)]'
                      }`}
                    >
                      <Plus className="w-[16px] h-[16px]" strokeWidth={2.2} aria-hidden="true" />
                    </span>
                  </button>
                </div>
              </div>

              {/* Filled Meal Group (Single clean tonal band, zero heavy box border) */}
              {!isEmpty ? (
                <div className="mt-1 rounded-[20px] bg-[var(--bg-tonal)] overflow-hidden divide-y-[0.5px] divide-[var(--separator)]">
                  {meals.map((meal) => (
                    <button
                      key={meal.id}
                      type="button"
                      data-testid={`today-meal-row-${meal.id}`}
                      onClick={() => onSelectMeal(meal)}
                      className="focus-ring w-full min-h-[56px] px-4 py-2.5 flex items-center gap-3 text-left cursor-pointer hover:bg-[var(--bg-well)]/60 active:scale-[0.985] transition-all duration-100"
                    >
                      <MealPhotoThumbnail meal={meal as MealWithOptionalMedia} />

                      <div className="flex-1 min-w-0">
                        <div className="text-[15px] leading-[20px] font-medium text-[var(--text-primary)] truncate">
                          {meal.name}
                        </div>
                        <div className="mt-0.5 text-[12px] leading-[16px] text-[var(--text-tertiary)] truncate tabular-nums">
                          P {formatInt(meal.protein)} · K {formatInt(meal.carbs)} · Y {formatInt(meal.fat)}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0 tabular-nums">
                        <span className="font-display text-[16px] leading-[20px] font-bold text-[var(--text-primary)]">
                          {formatInt(meal.calories)}
                        </span>
                        <span className="text-[11.5px] text-[var(--text-tertiary)]">kcal</span>
                        <ChevronRight
                          className="w-4 h-4 text-[var(--text-tertiary)]/70 ml-0.5"
                          strokeWidth={1.8}
                          aria-hidden="true"
                        />
                      </div>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}
