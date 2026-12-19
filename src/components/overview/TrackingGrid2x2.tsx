import { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ChevronRight, Clock, Droplet, Flame, Plus } from 'lucide-react';
import type { FastingState } from '../../types/app';
import type { MonthlyBudgetSummary } from '../../utils/calculations';
import { calculateFastingProgress, formatDurationClock } from '../../utils/progress';
import { formatInt, formatTry } from '../../utils/format';
import { AnimatedNumber } from '../ui/AnimatedNumber';

export type TrackTileId = 'water' | 'budget' | 'workouts' | 'fasting';

interface TrackingGrid2x2Props {
  visibleTileIds: TrackTileId[];
  waterGlasses: number;
  waterTarget: number;
  budget: MonthlyBudgetSummary;
  workoutsBurnedKcal: number;
  workoutsMinutes: number;
  workoutsCount: number;
  fasting: FastingState;
  onOpenDetail: (id: TrackTileId) => void;
  onAddWaterMl: (ml: number) => void;
}

function WaterPulseTile({
  waterGlasses,
  waterTarget,
  onOpenDetail,
  onAddWaterMl,
}: {
  waterGlasses: number;
  waterTarget: number;
  onOpenDetail: () => void;
  onAddWaterMl: (ml: number) => void;
}) {
  const reducedMotion = useReducedMotion();
  const totalMl = waterGlasses * 250;
  const targetMl = Math.max(250, waterTarget * 250);
  const ratio = Math.min(1, Math.max(0, totalMl / targetMl));

  return (
    <div
      data-testid="bento-tile-water"
      className="relative overflow-hidden rounded-[22px] bg-[var(--bg-tonal)] p-3.5 min-h-[118px] flex flex-col justify-between gap-2"
    >
      {/* Subtle rising vertical liquid level backdrop (purely GPU scaleY) */}
      <motion.div
        aria-hidden="true"
        initial={false}
        animate={{ scaleY: ratio }}
        transition={reducedMotion ? { duration: 0 } : { type: 'spring', stiffness: 260, damping: 32 }}
        className="absolute inset-x-0 bottom-0 h-full origin-bottom bg-[var(--color-water)]/[0.11] dark:bg-[var(--color-water)]/[0.16] pointer-events-none will-change-transform"
      />

      <button
        type="button"
        onClick={onOpenDetail}
        aria-label={`Su: ${formatInt(totalMl)} / ${formatInt(targetMl)} ml. Su detayını aç`}
        className="relative z-10 focus-ring flex flex-col items-start gap-1 text-left cursor-pointer rounded-[12px]"
      >
        <div className="flex items-center gap-1.5 text-[var(--color-water)]">
          <Droplet className="w-[14px] h-[14px]" strokeWidth={2.2} aria-hidden="true" />
          <span className="text-[12px] leading-[15px] font-semibold">Su</span>
        </div>

        <div className="flex items-baseline gap-1 tabular-nums flex-wrap">
          <span className="font-display text-[22px] leading-[26px] font-bold tracking-[-0.025em] text-[var(--text-primary)]">
            <AnimatedNumber value={totalMl} formatter={formatInt} />
          </span>
          <span className="text-[12px] font-medium text-[var(--text-secondary)]">
            / {formatInt(targetMl)} ml
          </span>
        </div>
      </button>

      <button
        type="button"
        data-testid="water-tile-quick-add"
        aria-label="+250 ml su ekle"
        onClick={() => onAddWaterMl(250)}
        className="relative z-10 focus-ring self-start min-h-[44px] px-3.5 rounded-full bg-[var(--bg-card)] text-[var(--color-water)] text-[12.5px] font-bold inline-flex items-center gap-1 cursor-pointer tabular-nums shadow-[0_1px_2px_rgba(20,20,22,0.06)] dark:shadow-none active:scale-[0.94] transition-transform duration-100"
      >
        <Plus className="w-3.5 h-3.5" strokeWidth={2.5} aria-hidden="true" />
        <span>250 ml</span>
      </button>
    </div>
  );
}

function BudgetPulseTile({
  budget,
  onOpenDetail,
}: {
  budget: MonthlyBudgetSummary;
  onOpenDetail: () => void;
}) {
  const spentRatio = Math.min(1, Math.max(0, (budget.spentPercent || 0) / 100));

  return (
    <button
      type="button"
      data-testid="bento-tile-budget"
      onClick={onOpenDetail}
      className="focus-ring rounded-[22px] bg-[var(--bg-tonal)] p-3.5 min-h-[118px] flex flex-col justify-between gap-2 text-left cursor-pointer active:scale-[0.97] transition-transform duration-100"
    >
      <div className="w-full flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className="w-[7px] h-[7px] rounded-full"
            style={{
              backgroundColor: budget.isOverBudget
                ? 'var(--color-error)'
                : 'var(--color-budget)',
            }}
          />
          <span className="text-[12px] leading-[15px] font-semibold text-[var(--text-secondary)]">
            Bütçe
          </span>
        </div>
        <ChevronRight className="w-4 h-4 text-[var(--text-tertiary)]" strokeWidth={1.9} aria-hidden="true" />
      </div>

      <div className="w-full flex flex-col gap-2 tabular-nums min-w-0">
        <div className="flex flex-col gap-0.5 min-w-0">
          <span
            className="font-display text-[22px] leading-[26px] font-bold tracking-[-0.025em] truncate"
            style={{
              color: budget.isOverBudget ? 'var(--color-error)' : 'var(--text-primary)',
            }}
          >
            {budget.isOverBudget ? 'Aşıldı' : formatTry(budget.remainingTry)}
          </span>
          <span
            className="text-[12px] leading-[16px] font-medium truncate"
            style={{
              color: budget.isOverBudget ? 'var(--color-error)' : 'var(--color-budget-text)',
            }}
          >
            {budget.isOverBudget
              ? 'Aylık limit aşıldı'
              : `${formatTry(budget.dailySpendableTry)}/gün kaldı`}
          </span>
        </div>

        <div className="w-full h-[3px] rounded-full bg-[var(--separator)] overflow-hidden" aria-hidden="true">
          <div
            className="h-full rounded-full transition-all duration-300"
            style={{
              width: `${Math.round(spentRatio * 100)}%`,
              backgroundColor: budget.isOverBudget
                ? 'var(--color-error)'
                : 'var(--color-budget)',
            }}
          />
        </div>
      </div>
    </button>
  );
}

function WorkoutsCompactPill({
  burnedKcal,
  minutes,
  count,
  onOpenDetail,
}: {
  burnedKcal: number;
  minutes: number;
  count: number;
  onOpenDetail: () => void;
}) {
  return (
    <button
      type="button"
      data-testid="bento-tile-workouts"
      onClick={onOpenDetail}
      className="focus-ring flex-1 min-w-[140px] min-h-[44px] px-3.5 rounded-full bg-[var(--bg-tonal)] flex items-center justify-between gap-2 text-left cursor-pointer active:scale-[0.96] transition-transform duration-100"
    >
      <span className="inline-flex items-center gap-1.5 min-w-0">
        <Flame className="w-4 h-4 text-[var(--color-carb)] shrink-0" strokeWidth={2} aria-hidden="true" />
        <span className="text-[13px] font-semibold text-[var(--text-primary)] truncate">Spor</span>
      </span>
      <span className="text-[12.5px] font-semibold tabular-nums whitespace-nowrap shrink-0" style={{ color: count > 0 ? 'var(--color-carb-text)' : 'var(--text-tertiary)' }}>
        {count > 0 ? (
          <>
            {formatInt(minutes)} dk · −<AnimatedNumber value={Math.round(burnedKcal)} formatter={formatInt} />
          </>
        ) : (
          '+ Ekle'
        )}
      </span>
    </button>
  );
}

function FastingCompactPill({
  fasting,
  onOpenDetail,
}: {
  fasting: FastingState;
  onOpenDetail: () => void;
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!fasting.isActive) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [fasting.isActive]);

  const progress = calculateFastingProgress(fasting, nowMs);

  return (
    <button
      type="button"
      data-testid="bento-tile-fasting"
      onClick={onOpenDetail}
      className="focus-ring flex-1 min-w-[140px] min-h-[44px] px-3.5 rounded-full bg-[var(--bg-tonal)] flex items-center justify-between gap-2 text-left cursor-pointer active:scale-[0.96] transition-transform duration-100"
    >
      <span className="inline-flex items-center gap-1.5 min-w-0">
        <Clock className="w-4 h-4 text-[var(--accent-text)] shrink-0" strokeWidth={2} aria-hidden="true" />
        <span className="text-[13px] font-semibold text-[var(--text-primary)] truncate">Oruç</span>
      </span>
      <span className="text-[12.5px] font-medium text-[var(--text-secondary)] tabular-nums whitespace-nowrap shrink-0">
        {fasting.isActive
          ? formatDurationClock(progress.remainingSec)
          : `${fasting.planHours}:${24 - fasting.planHours}`}
      </span>
    </button>
  );
}

/**
 * Asymmetric Living Pulse Strip:
 * - Water & Budget sit side-by-side as serene borderless tonal tiles (Water features a subtle GPU liquid fill level).
 * - Workouts & Fasting collapse neatly into a quiet compact pill row directly underneath.
 */
export function TrackingGrid2x2({
  visibleTileIds,
  waterGlasses,
  waterTarget,
  budget,
  workoutsBurnedKcal,
  workoutsMinutes,
  workoutsCount,
  fasting,
  onOpenDetail,
  onAddWaterMl,
}: TrackingGrid2x2Props) {
  if (visibleTileIds.length === 0) return null;

  const hasWater = visibleTileIds.includes('water');
  const hasBudget = visibleTileIds.includes('budget');
  const hasWorkouts = visibleTileIds.includes('workouts');
  const hasFasting = visibleTileIds.includes('fasting');
  const showPrimaryGrid = hasWater || hasBudget;
  const showSecondaryPills = hasWorkouts || hasFasting;

  return (
    <section aria-label="Günlük takip" className="flex flex-col gap-2.5">
      {showPrimaryGrid ? (
        <div className={`grid gap-3 ${hasWater && hasBudget ? 'grid-cols-2' : 'grid-cols-1'}`}>
          {hasWater ? (
            <WaterPulseTile
              waterGlasses={waterGlasses}
              waterTarget={waterTarget}
              onOpenDetail={() => onOpenDetail('water')}
              onAddWaterMl={onAddWaterMl}
            />
          ) : null}
          {hasBudget ? (
            <BudgetPulseTile
              budget={budget}
              onOpenDetail={() => onOpenDetail('budget')}
            />
          ) : null}
        </div>
      ) : null}

      {showSecondaryPills ? (
        <div className="flex items-center gap-2.5 flex-wrap">
          {hasWorkouts ? (
            <WorkoutsCompactPill
              burnedKcal={workoutsBurnedKcal}
              minutes={workoutsMinutes}
              count={workoutsCount}
              onOpenDetail={() => onOpenDetail('workouts')}
            />
          ) : null}
          {hasFasting ? (
            <FastingCompactPill
              fasting={fasting}
              onOpenDetail={() => onOpenDetail('fasting')}
            />
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
