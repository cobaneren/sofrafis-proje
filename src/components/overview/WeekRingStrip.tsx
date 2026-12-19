import { useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion, type PanInfo } from 'motion/react';
import type { MealEntry } from '../../types/app';
import { addDaysLocal, parseLocalDateKey, toLocalDateKey } from '../../utils/date';
import { triggerFeedback } from '../../utils/feedback';

interface WeekRingStripProps {
  selectedDate: string;
  todayKey: string;
  allMeals: MealEntry[];
  targetCalories: number | null;
  onSelectDate: (dateKey: string) => void;
}

const TR_WEEKDAY_SHORT = ['Pz', 'Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct'] as const;

function getMondayWeekDates(anchorDateKey: string): string[] {
  const dt = parseLocalDateKey(anchorDateKey);
  const day = dt.getDay();
  const offsetToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(dt);
  monday.setDate(dt.getDate() + offsetToMonday);
  return Array.from({ length: 7 }, (_, i) => addDaysLocal(toLocalDateKey(monday), i));
}

/**
 * Editorial Calendar Ribbon (Monday-first Turkish week):
 * - Open canvas with zero boxed cells; terminated by a single 0.5px horizon hairline.
 * - Selected day highlights with a smooth sliding layoutId ink capsule.
 * - Activity shows as a crisp 4px semantic indicator dot directly below the date.
 */
export function WeekRingStrip({
  selectedDate,
  todayKey,
  allMeals,
  targetCalories,
  onSelectDate,
}: WeekRingStripProps) {
  const reducedMotion = useReducedMotion();
  const [slideDir, setSlideDir] = useState(0);

  const weekDates = useMemo(() => getMondayWeekDates(selectedDate), [selectedDate]);
  const weekKey = weekDates[0];

  const caloriesByDate = useMemo(() => {
    const map = new Map<string, number>();
    for (const meal of allMeals) {
      map.set(meal.date, (map.get(meal.date) ?? 0) + meal.calories);
    }
    return map;
  }, [allMeals]);

  const shiftWeek = (deltaWeeks: number) => {
    setSlideDir(deltaWeeks);
    triggerFeedback('tap');
    onSelectDate(addDaysLocal(selectedDate, deltaWeeks * 7));
  };

  const handleDragEnd = (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (info.offset.x < -44 || info.velocity.x < -280) {
      shiftWeek(1);
    } else if (info.offset.x > 44 || info.velocity.x > 280) {
      shiftWeek(-1);
    }
  };

  return (
    <section
      aria-label="Haftalık tarih seçici"
      data-testid="week-ring-strip"
      className="select-none overflow-hidden pb-3 border-b-[0.5px] border-[var(--separator)]"
    >
      <AnimatePresence mode="popLayout" initial={false} custom={slideDir}>
        <motion.div
          key={weekKey}
          custom={slideDir}
          drag="x"
          dragDirectionLock
          dragConstraints={{ left: 0, right: 0 }}
          dragElastic={0.14}
          onDragEnd={handleDragEnd}
          initial={
            reducedMotion || slideDir === 0
              ? { opacity: 1, x: 0 }
              : { opacity: 0.4, x: slideDir > 0 ? 40 : -40 }
          }
          animate={{ opacity: 1, x: 0 }}
          exit={
            reducedMotion
              ? { opacity: 0 }
              : { opacity: 0, x: slideDir > 0 ? -40 : 40 }
          }
          transition={
            reducedMotion
              ? { duration: 0 }
              : { type: 'spring', stiffness: 420, damping: 36 }
          }
          className="grid grid-cols-7 gap-0.5 touch-pan-y"
        >
          {weekDates.map((dateKey) => {
            const dt = parseLocalDateKey(dateKey);
            const dayShort = TR_WEEKDAY_SHORT[dt.getDay()];
            const dayNum = dt.getDate();
            const isSelected = dateKey === selectedDate;
            const isToday = dateKey === todayKey;
            const isFuture = dateKey > todayKey;

            const dayKcal = caloriesByDate.get(dateKey) ?? 0;
            const hasActivity = dayKcal > 0;
            const isOver =
              targetCalories !== null && targetCalories > 0 && dayKcal > targetCalories;

            const dotColor = !hasActivity
              ? 'transparent'
              : isOver
                ? 'var(--color-protein)'
                : 'var(--color-budget)';

            return (
              <button
                key={dateKey}
                type="button"
                data-testid={isSelected ? 'date-pill-label' : `week-day-${dateKey}`}
                aria-pressed={isSelected}
                aria-label={`${dayNum} ${dayShort}${isToday ? ' (Bugün)' : ''}${
                  hasActivity ? `, ${Math.round(dayKcal)} kcal` : ''
                }`}
                onClick={() => {
                  if (dateKey !== selectedDate) {
                    setSlideDir(0);
                    triggerFeedback('tap');
                    onSelectDate(dateKey);
                  }
                }}
                className={`relative focus-ring min-w-[44px] min-h-[54px] py-1.5 rounded-full flex flex-col items-center justify-center gap-0.5 cursor-pointer active:scale-[0.94] transition-transform duration-100 ${
                  isSelected
                    ? 'text-[var(--bg-canvas)]'
                    : isFuture
                      ? 'opacity-40 text-[var(--text-tertiary)]'
                      : 'text-[var(--text-primary)]'
                }`}
              >
                {isSelected ? (
                  <motion.span
                    layoutId={reducedMotion ? undefined : 'week-ribbon-selected-pill'}
                    transition={{ type: 'spring', stiffness: 460, damping: 38, mass: 0.85 }}
                    aria-hidden="true"
                    className="absolute inset-x-1 inset-y-0.5 rounded-full bg-[var(--text-primary)]"
                  />
                ) : null}

                <span
                  className={`relative z-10 text-[11px] leading-[14px] whitespace-nowrap ${
                    isSelected
                      ? 'font-semibold opacity-75'
                      : isToday
                        ? 'font-bold text-[var(--accent-text)]'
                        : 'font-medium text-[var(--text-tertiary)]'
                  }`}
                >
                  {dayShort}
                </span>

                <span
                  className={`relative z-10 font-display text-[16px] leading-[20px] tabular-nums ${
                    isSelected
                      ? 'font-bold'
                      : isToday
                        ? 'font-bold text-[var(--accent-text)]'
                        : 'font-semibold text-[var(--text-primary)]'
                  }`}
                >
                  {dayNum}
                </span>

                <span
                  aria-hidden="true"
                  className="relative z-10 w-[4px] h-[4px] rounded-full mt-0.5"
                  style={{ backgroundColor: dotColor }}
                />
              </button>
            );
          })}
        </motion.div>
      </AnimatePresence>
    </section>
  );
}
