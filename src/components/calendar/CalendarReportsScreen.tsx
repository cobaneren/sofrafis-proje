import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ChevronLeft,
  ChevronRight,
  Coffee,
  Moon,
  Plus,
  Sun,
  Sunrise,
} from 'lucide-react';
import type {
  MacroTargets,
  MealEntry,
  MealPeriod,
} from '../../types/app';
import {
  addDaysLocal,
  formatTurkishDateLabel,
  parseLocalDateKey,
  toLocalDateKey,
} from '../../utils/date';
import { sumDailyMeals } from '../../utils/calculations';
import { formatInt, MEAL_PERIOD_LABELS } from '../../utils/format';
import { SegmentedControl } from '../ui/SegmentedControl';
import { MealEditSheet } from '../overview/MealEditSheet';

export type CalendarSegment = 'gun' | 'hafta' | 'ay';

interface CalendarReportsScreenProps {
  segment: CalendarSegment;
  onChangeSegment: (seg: CalendarSegment) => void;
  todayKey: string;
  selectedDate: string;
  onSelectDate: (dateKey: string) => void;
  meals: MealEntry[];
  waterByDate: Record<string, number>;
  waterTarget: number;
  targets: MacroTargets | null;
  dailyNotesByDate: Record<string, string>;
  onSaveDailyNote: (dateKey: string, text: string) => void;
  onUpdateMeal?: (updated: MealEntry) => void;
  onDeleteMeal?: (mealId: string) => void;
  onToggleFavorite?: (mealId: string) => void;
  onAddMeal?: () => void;
}

/** Sunday-first TR initials matching native Sunday-first grid alignment */
const TR_WEEKDAY_INITIALS = ['Pz', 'Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct'];

const PERIOD_SORT_MINUTES: Record<MealPeriod, number> = {
  kahvalti: 8 * 60 + 30,
  ogle: 13 * 60,
  ara_ogun: 16 * 60 + 30,
  aksam: 19 * 60 + 30,
};

const PERIOD_TIME_LABEL: Record<MealPeriod, string> = {
  kahvalti: '08:30',
  ogle: '13:00',
  ara_ogun: '16:30',
  aksam: '19:30',
};

function getPeriodIcon(period: MealPeriod) {
  if (period === 'kahvalti') return Sunrise;
  if (period === 'ogle') return Sun;
  if (period === 'aksam') return Moon;
  return Coffee;
}

function getMonthStart(dateKey: string): { year: number; month: number } {
  const d = parseLocalDateKey(dateKey);
  return { year: d.getFullYear(), month: d.getMonth() };
}

function getSundayFirstWeekDates(dateKey: string): string[] {
  const d = parseLocalDateKey(dateKey);
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate() - d.getDay());
  return Array.from({ length: 7 }, (_, i) =>
    toLocalDateKey(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i))
  );
}

function buildSundayFirstMonthGrid(year: number, month: number): Array<string | null> {
  const firstDay = new Date(year, month, 1);
  const startOffset = firstDay.getDay(); // 0 = Pazar (Sunday)
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: Array<string | null> = [];
  for (let i = 0; i < startOffset; i += 1) cells.push(null);
  for (let day = 1; day <= daysInMonth; day += 1) {
    cells.push(toLocalDateKey(new Date(year, month, day)));
  }
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

function formatMonthTitle(year: number, month: number): string {
  const label = new Intl.DateTimeFormat('tr-TR', {
    month: 'long',
    year: 'numeric',
  }).format(new Date(year, month, 1));
  return label.charAt(0).toLocaleUpperCase('tr-TR') + label.slice(1);
}

function formatWeekRangeTitle(weekDates: string[]): string {
  const first = parseLocalDateKey(weekDates[0]);
  const last = parseLocalDateKey(weekDates[weekDates.length - 1]);
  const fmtMonth = new Intl.DateTimeFormat('tr-TR', { month: 'short' });
  if (first.getMonth() === last.getMonth()) {
    return `${first.getDate()}–${last.getDate()} ${fmtMonth.format(last).replace(/\.$/, '')}`;
  }
  return `${first.getDate()} ${fmtMonth.format(first).replace(/\.$/, '')} – ${last.getDate()} ${fmtMonth.format(last).replace(/\.$/, '')}`;
}

/**
 * 2026 Spatial Geçmiş Screen:
 * - Zero-CLS fixed-height calendar track across Hafta / Ay toggle
 * - Sunday-first Turkish initials ['Pz','Pt','Sa','Ça','Pe','Cu','Ct']
 * - Borderless 0.5px hairline-separated meal timeline
 * - Centered empty-state "+ Öğün ekle" primary pill
 */
export function CalendarReportsScreen({
  segment,
  onChangeSegment,
  todayKey,
  selectedDate,
  onSelectDate,
  meals,
  targets,
  dailyNotesByDate,
  onSaveDailyNote,
  onUpdateMeal,
  onDeleteMeal,
  onToggleFavorite,
  onAddMeal,
}: CalendarReportsScreenProps) {
  const [viewMonth, setViewMonth] = useState(() => getMonthStart(selectedDate));
  const [noteDraft, setNoteDraft] = useState(() => dailyNotesByDate[selectedDate] ?? '');
  const [noteSavedTick, setNoteSavedTick] = useState(false);
  const noteSaveTimerRef = useRef<number | null>(null);
  const [editingMeal, setEditingMeal] = useState<MealEntry | null>(null);

  useEffect(() => {
    const targetMonth = getMonthStart(selectedDate);
    setViewMonth((prev) =>
      prev.year === targetMonth.year && prev.month === targetMonth.month
        ? prev
        : targetMonth
    );
  }, [selectedDate]);

  useEffect(() => {
    setNoteDraft(dailyNotesByDate[selectedDate] ?? '');
  }, [selectedDate, dailyNotesByDate]);

  useEffect(() => {
    return () => {
      if (noteSaveTimerRef.current) window.clearTimeout(noteSaveTimerRef.current);
    };
  }, []);

  const caloriesByDate = useMemo(() => {
    const map = new Map<string, number>();
    for (const m of meals) {
      map.set(m.date, (map.get(m.date) ?? 0) + m.calories);
    }
    return map;
  }, [meals]);

  const targetCalories = targets?.calories ?? 1850;
  const weekDates = useMemo(() => getSundayFirstWeekDates(selectedDate), [selectedDate]);
  const monthCells = useMemo(
    () => buildSundayFirstMonthGrid(viewMonth.year, viewMonth.month),
    [viewMonth.year, viewMonth.month]
  );

  const selectedDayMeals = useMemo(() => {
    return meals
      .filter((m) => m.date === selectedDate)
      .slice()
      .sort((a, b) => PERIOD_SORT_MINUTES[a.period] - PERIOD_SORT_MINUTES[b.period]);
  }, [meals, selectedDate]);

  const selectedDayTotals = useMemo(
    () => sumDailyMeals(meals, selectedDate),
    [meals, selectedDate]
  );

  const weekSummary = useMemo(() => {
    let totalKcal = 0;
    let loggedDays = 0;
    for (const dk of weekDates) {
      const kcal = Math.round(caloriesByDate.get(dk) ?? 0);
      if (kcal > 0) {
        totalKcal += kcal;
        loggedDays += 1;
      }
    }
    return {
      totalKcal,
      loggedDays,
      avgKcal: loggedDays > 0 ? Math.round(totalKcal / loggedDays) : 0,
    };
  }, [weekDates, caloriesByDate]);

  const activeEditingMeal = useMemo(() => {
    if (!editingMeal) return null;
    return meals.find((m) => m.id === editingMeal.id) ?? editingMeal;
  }, [editingMeal, meals]);

  const navigateRange = (dir: -1 | 1) => {
    if (segment === 'gun') {
      onSelectDate(addDaysLocal(selectedDate, dir));
    } else if (segment === 'hafta') {
      onSelectDate(addDaysLocal(selectedDate, dir * 7));
    } else {
      const nextDate = new Date(viewMonth.year, viewMonth.month + dir, 1);
      setViewMonth({ year: nextDate.getFullYear(), month: nextDate.getMonth() });
      onSelectDate(toLocalDateKey(nextDate));
    }
  };

  const rangeTitle =
    segment === 'gun'
      ? formatTurkishDateLabel(selectedDate, todayKey)
      : segment === 'hafta'
        ? formatWeekRangeTitle(weekDates)
        : formatMonthTitle(viewMonth.year, viewMonth.month);

  const handleNoteChange = (next: string) => {
    setNoteDraft(next);
    setNoteSavedTick(false);
    if (noteSaveTimerRef.current) window.clearTimeout(noteSaveTimerRef.current);
    noteSaveTimerRef.current = window.setTimeout(() => {
      onSaveDailyNote(selectedDate, next);
      setNoteSavedTick(true);
    }, 350);
  };

  const isSelectedOverTarget =
    selectedDayTotals.calories > 0 && selectedDayTotals.calories > targetCalories;

  return (
    <div className="flex flex-col gap-6">
      {/* 1. Mode Switcher: Gün | Hafta | Ay */}
      <SegmentedControl<CalendarSegment>
        ariaLabel="Takvim görünümü"
        value={segment}
        onChange={onChangeSegment}
        options={[
          { value: 'gun', label: 'Gün' },
          { value: 'hafta', label: 'Hafta' },
          { value: 'ay', label: 'Ay' },
        ]}
      />

      {/* 2. Zero-CLS Fixed-Height Calendar Card */}
      <section className="ios-card p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => navigateRange(-1)}
            aria-label="Önceki dönem"
            className="focus-ring w-[44px] h-[44px] rounded-full flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer active:scale-[0.97]"
          >
            <ChevronLeft className="w-5 h-5" strokeWidth={1.9} />
          </button>

          <div className="flex items-center gap-2 min-w-0">
            <h2 className="text-[17px] leading-[22px] font-bold text-[var(--text-primary)] truncate">
              {rangeTitle}
            </h2>
            {selectedDate !== todayKey ? (
              <button
                type="button"
                onClick={() => onSelectDate(todayKey)}
                className="focus-ring min-h-[44px] px-3.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] text-[13px] font-semibold cursor-pointer shrink-0 active:scale-[0.97]"
              >
                Bugün
              </button>
            ) : null}
          </div>

          <button
            type="button"
            onClick={() => navigateRange(1)}
            aria-label="Sonraki dönem"
            className="focus-ring w-[44px] h-[44px] rounded-full flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer active:scale-[0.97]"
          >
            <ChevronRight className="w-5 h-5" strokeWidth={1.9} />
          </button>
        </div>

        {/* Locked-height track prevents layout jump across Hafta / Ay */}
        {segment !== 'gun' ? (
          <div className="h-[348px] overflow-hidden flex flex-col justify-between">
            <AnimatePresence mode="wait" initial={false}>
              {segment === 'hafta' ? (
                <motion.div
                  key="cal-week"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                  className="flex flex-col gap-4 pt-1"
                >
                  <div className="grid grid-cols-7 gap-1" role="grid" aria-label="Haftalık günler">
                    {weekDates.map((dk, idx) => {
                      const d = parseLocalDateKey(dk);
                      const isSelected = dk === selectedDate;
                      const isToday = dk === todayKey;
                      const kcal = Math.round(caloriesByDate.get(dk) ?? 0);
                      const isOver = kcal > 0 && kcal > targetCalories;
                      const isOnTarget = kcal > 0 && !isOver;
                      return (
                        <button
                          key={dk}
                          type="button"
                          data-testid={`calendar-week-day-${dk}`}
                          onClick={() => onSelectDate(dk)}
                          aria-pressed={isSelected}
                          className={`focus-ring min-h-[68px] rounded-[14px] px-1 py-2 flex flex-col items-center justify-between cursor-pointer tabular-nums transition-colors active:scale-[0.97] ${
                            isSelected
                              ? 'bg-[var(--text-primary)] text-[var(--bg-canvas)]'
                              : isOnTarget
                                ? 'bg-[var(--color-budget-soft)] text-[var(--color-budget-text)]'
                                : isOver
                                  ? 'bg-[var(--color-error-soft)] text-[var(--color-error)]'
                                  : 'bg-[var(--bg-well)] text-[var(--text-primary)]'
                          }`}
                        >
                          <span className="text-[12px] leading-[15px] font-medium opacity-80">
                            {TR_WEEKDAY_INITIALS[idx]}
                          </span>
                          <span
                            className={`text-[16px] leading-[20px] font-bold ${
                              isToday && !isSelected ? 'underline underline-offset-4' : ''
                            }`}
                          >
                            {d.getDate()}
                          </span>
                          <span className="text-[12px] leading-[13px] font-semibold opacity-80">
                            {kcal > 0 ? formatInt(kcal) : '—'}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Minimalist Bar Sparkline */}
                  <div className="relative h-[96px] flex flex-col justify-end pt-3" aria-hidden="true">
                    <div
                      className="w-full border-t border-dashed border-[var(--separator)] absolute left-0 right-0"
                      style={{ bottom: '62%' }}
                    />
                    <div className="grid grid-cols-7 gap-1 h-full items-end relative z-10">
                      {weekDates.map((dk) => {
                        const kcal = Math.round(caloriesByDate.get(dk) ?? 0);
                        const isOver = kcal > targetCalories;
                        const isSelected = dk === selectedDate;
                        const barPct =
                          kcal > 0
                            ? Math.min(100, Math.max(10, (kcal / targetCalories) * 62))
                            : 0;
                        return (
                          <div key={`bar-${dk}`} className="h-full flex items-end justify-center">
                            <div className="w-4 h-full rounded-full bg-[var(--bg-well)] flex items-end overflow-hidden">
                              {kcal > 0 ? (
                                <div
                                  className="w-full rounded-full transition-[height] duration-300"
                                  style={{
                                    height: `${barPct}%`,
                                    backgroundColor: isOver
                                      ? 'var(--color-error)'
                                      : isSelected
                                        ? 'var(--accent)'
                                        : 'var(--color-budget)',
                                  }}
                                />
                              ) : null}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Hairline-divided KPI strip (zero nested boxes) */}
                  <div className="pt-3 border-t-[0.5px] border-[var(--separator)] grid grid-cols-3 divide-x-[0.5px] divide-[var(--separator)] text-center tabular-nums">
                    <div className="px-2">
                      <div className="text-[12px] text-[var(--text-secondary)]">Günlük ort.</div>
                      <div className="mt-1 font-display text-[20px] leading-[24px] font-extrabold text-[var(--text-primary)]">
                        {weekSummary.avgKcal > 0 ? formatInt(weekSummary.avgKcal) : '—'}
                      </div>
                    </div>
                    <div className="px-2">
                      <div className="text-[12px] text-[var(--text-secondary)]">Kayıtlı gün</div>
                      <div className="mt-1 font-display text-[20px] leading-[24px] font-extrabold text-[var(--text-primary)]">
                        {weekSummary.loggedDays}/7
                      </div>
                    </div>
                    <div className="px-2">
                      <div className="text-[12px] text-[var(--text-secondary)]">Toplam</div>
                      <div className="mt-1 font-display text-[20px] leading-[24px] font-extrabold text-[var(--text-primary)]">
                        {weekSummary.totalKcal > 0 ? formatInt(weekSummary.totalKcal) : '—'}
                      </div>
                    </div>
                  </div>
                </motion.div>
              ) : (
                <motion.div
                  key="cal-month"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                  className="flex flex-col gap-1"
                >
                  <div className="grid grid-cols-7 gap-1 text-center">
                    {TR_WEEKDAY_INITIALS.map((wd) => (
                      <span
                        key={wd}
                        className="text-[12px] leading-[18px] font-semibold text-[var(--text-tertiary)] py-1"
                      >
                        {wd}
                      </span>
                    ))}
                  </div>
                  <div className="grid grid-cols-7 gap-1" role="grid" aria-label="Aylık günler">
                    {monthCells.map((dk, i) => {
                      if (!dk) {
                        return <div key={`empty-${i}`} className="min-h-[44px]" aria-hidden="true" />;
                      }
                      const d = parseLocalDateKey(dk);
                      const isSelected = dk === selectedDate;
                      const isToday = dk === todayKey;
                      const kcal = caloriesByDate.get(dk) ?? 0;
                      const isOver = kcal > 0 && kcal > targetCalories;
                      const isOnTarget = kcal > 0 && !isOver;
                      return (
                        <button
                          key={dk}
                          type="button"
                          data-testid={`calendar-month-day-${dk}`}
                          onClick={() => onSelectDate(dk)}
                          aria-pressed={isSelected}
                          className={`focus-ring min-h-[44px] rounded-[12px] flex items-center justify-center cursor-pointer tabular-nums transition-colors active:scale-[0.97] ${
                            isSelected
                              ? 'bg-[var(--text-primary)] text-[var(--bg-canvas)] font-bold'
                              : isOnTarget
                                ? 'bg-[var(--color-budget-soft)] text-[var(--color-budget-text)] font-semibold'
                                : isOver
                                  ? 'bg-[var(--color-error-soft)] text-[var(--color-error)] font-semibold'
                                  : 'text-[var(--text-primary)] hover:bg-[var(--bg-well)] font-medium'
                          }`}
                        >
                          <span
                            className={`text-[15px] leading-[18px] ${
                              isToday && !isSelected ? 'underline underline-offset-4' : ''
                            }`}
                          >
                            {d.getDate()}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Anchored Legend */}
            <div className="flex items-center justify-center gap-6 pt-2 text-[12px] text-[var(--text-secondary)]">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[var(--color-budget)]" />
                Hedefte
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[var(--color-error)]" />
                Hedef üstü
              </span>
            </div>
          </div>
        ) : null}
      </section>

      {/* 3. Selected Day's Meals Timeline */}
      <section aria-label="Seçili günün öğünleri" className="flex flex-col gap-2.5">
        <div className="flex items-baseline justify-between gap-2 px-1">
          <h3 className="ios-section-header">
            {formatTurkishDateLabel(selectedDate, todayKey)}
          </h3>
          {selectedDayTotals.calories > 0 ? (
            <span
              className="font-mono-receipt text-[13px] font-bold tabular-nums"
              style={{
                color: isSelectedOverTarget ? 'var(--color-error)' : 'var(--color-budget-text)',
              }}
            >
              {formatInt(selectedDayTotals.calories)} / {formatInt(targetCalories)} kcal
            </span>
          ) : null}
        </div>

        <div className="ios-card-22 overflow-hidden divide-y-[0.5px] divide-[var(--separator)]">
          {selectedDayMeals.length === 0 ? (
            <div className="px-6 py-10 flex flex-col items-center justify-center gap-4 text-center">
              <p className="text-[15px] leading-[21px] text-[var(--text-secondary)]">
                Bu gün için öğün kaydı yok.
              </p>
              {onAddMeal ? (
                <button
                  type="button"
                  data-testid="calendar-empty-add-meal"
                  onClick={onAddMeal}
                  className="btn-primary-ios focus-ring min-h-[46px] px-5 rounded-full text-[14px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" strokeWidth={2.3} aria-hidden="true" />
                  <span>Öğün ekle</span>
                </button>
              ) : null}
            </div>
          ) : (
            selectedDayMeals.map((meal) => {
              const PIcon = getPeriodIcon(meal.period);
              return (
                <button
                  key={meal.id}
                  type="button"
                  onClick={() => {
                    if (onUpdateMeal && onDeleteMeal && onToggleFavorite) {
                      setEditingMeal(meal);
                    }
                  }}
                  className="focus-ring w-full min-h-[60px] px-4 py-3.5 flex items-center gap-3.5 text-left cursor-pointer hover:bg-[var(--bg-well)]/40 active:scale-[0.99] transition-all duration-100"
                >
                  <PIcon
                    className="w-[19px] h-[19px] text-[var(--text-secondary)] shrink-0"
                    strokeWidth={1.8}
                    aria-hidden="true"
                  />

                  <div className="flex-1 min-w-0">
                    <div className="text-[15.5px] leading-[21px] font-semibold text-[var(--text-primary)] truncate">
                      {meal.name}
                    </div>
                    <div className="mt-0.5 text-[12px] leading-[16px] text-[var(--text-secondary)] truncate tabular-nums">
                      {PERIOD_TIME_LABEL[meal.period]} · {MEAL_PERIOD_LABELS[meal.period]} · P{' '}
                      {formatInt(meal.protein)} g
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0 tabular-nums">
                    <span className="text-[16px] font-bold text-[var(--text-primary)]">
                      {formatInt(meal.calories)}
                    </span>
                    <span className="text-[12px] text-[var(--text-secondary)]">kcal</span>
                    {onUpdateMeal ? (
                      <ChevronRight
                        className="w-4 h-4 text-[var(--text-tertiary)] ml-0.5"
                        strokeWidth={1.9}
                        aria-hidden="true"
                      />
                    ) : null}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </section>

      {/* 4. Daily Note */}
      <section aria-label="Günün notu" className="flex flex-col gap-2">
        <div className="flex items-center justify-between px-1.5">
          <h3 className="text-[12px] font-semibold uppercase tracking-[0.04em] text-[var(--text-secondary)]">
            Günün notu
          </h3>
          {noteSavedTick ? (
            <span className="text-[12px] font-semibold text-[var(--color-budget-text)]">
              Kaydedildi
            </span>
          ) : null}
        </div>
        <div className="ios-card-22 p-4">
          <textarea
            rows={2}
            value={noteDraft}
            onChange={(e) => handleNoteChange(e.target.value)}
            placeholder="Bugün nasıl hissettin, kısa bir not bırak..."
            aria-label="Günün notu"
            className="w-full bg-transparent text-[15px] leading-[22px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] resize-none focus:outline-none"
          />
        </div>
      </section>

      {onUpdateMeal && onDeleteMeal && onToggleFavorite ? (
        <MealEditSheet
          meal={activeEditingMeal}
          onClose={() => setEditingMeal(null)}
          onSave={onUpdateMeal}
          onDelete={onDeleteMeal}
          onToggleFavorite={onToggleFavorite}
        />
      ) : null}
    </div>
  );
}
