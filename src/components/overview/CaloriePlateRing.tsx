import { useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ChevronRight, Target } from 'lucide-react';
import { computeCalorieRingMetrics } from '../../utils/calculations';
import { formatInt } from '../../utils/format';
import { AnimatedNumber } from '../ui/AnimatedNumber';

export interface HeroMacroItem {
  key: string;
  label: string;
  value: number;
  target: number | null;
  barColor: string;
  pct: number;
  isOver: boolean;
  remainingLabel: string;
  hasTarget: boolean;
}

export interface HeroMacroBreakdown {
  protein: number;
  carbs: number;
  fat: number;
}

interface CaloriePlateRingProps {
  consumedCalories: number;
  targetCalories: number | null;
  burnedCalories?: number;
  macroBreakdown?: HeroMacroBreakdown;
  autoTargetBlocked: boolean;
  onOpenProfile: () => void;
  onOpenDetail?: () => void;
  onOpenMacros?: () => void;
  macroItems?: HeroMacroItem[];
  compact?: boolean;
  variant?: 'hero' | 'compact' | 'card';
}

type RingMode = 'remaining' | 'consumed' | 'percent';

const RING_MODES: Array<{ id: RingMode; label: string }> = [
  { id: 'remaining', label: 'Kalan' },
  { id: 'consumed', label: 'Alınan' },
  { id: 'percent', label: 'Yüzde' },
];

const SPRING = {
  type: 'spring' as const,
  stiffness: 380,
  damping: 34,
};

/**
 * Open-Canvas Horizon Fuel Composition (Hero Variant):
 * - Replaces the dated boxed donut card with a gallery-open sculptural typographic centerpiece.
 * - Top eyebrow row: KALAN KALORİ + quiet interactive meta readout (consumed / target · %XX).
 * - Massive 68px Bricolage Grotesque hero figure.
 * - Full-width 14px Horizon Energy Track composed of proportional macro calorie segments
 *   (Protein vermilion · Karb amber · Yağ gold) so energy headroom AND macro balance read in one glance.
 */
export function CaloriePlateRing({
  consumedCalories,
  targetCalories,
  burnedCalories = 0,
  macroBreakdown,
  autoTargetBlocked,
  onOpenProfile,
  onOpenDetail,
  compact = false,
  variant,
}: CaloriePlateRingProps) {
  const [mode, setMode] = useState<RingMode>('remaining');
  const reducedMotion = useReducedMotion();

  const resolvedVariant = variant ?? (compact ? 'compact' : 'card');

  const {
    hasTarget,
    isOver,
    remaining,
    overAmount,
    consumedPercent: rawPercent,
    remainingPercent,
    arcRatio,
    isSweetSpot,
  } = computeCalorieRingMetrics(consumedCalories, targetCalories);

  const ringStrokeColor = isOver
    ? 'var(--color-protein)'
    : isSweetSpot
      ? 'var(--color-budget)'
      : 'var(--accent)';

  const cycleMode = () => {
    if (!hasTarget) return;
    setMode((prev) =>
      prev === 'remaining' ? 'consumed' : prev === 'consumed' ? 'percent' : 'remaining'
    );
  };

  const reading = (() => {
    if (!hasTarget) {
      return { label: 'alınan kcal', value: consumedCalories, unit: '', isAlert: false, prefix: '' };
    }
    if (mode === 'consumed') {
      return { label: 'alınan kcal', value: consumedCalories, unit: '', isAlert: isOver, prefix: '' };
    }
    if (mode === 'percent') {
      return isOver
        ? { label: 'hedef üstü', value: rawPercent, unit: '%', isAlert: true, prefix: '' }
        : { label: 'kalan oran', value: remainingPercent, unit: '%', isAlert: false, prefix: '' };
    }
    return isOver
      ? { label: 'kcal fazla', value: overAmount, unit: '', isAlert: true, prefix: '+' }
      : { label: 'kcal kalan', value: remaining, unit: '', isAlert: false, prefix: '' };
  })();

  /* ── HERO VARIANT (Open-Canvas Horizon Composition — ZERO Box, ZERO Donut) ── */
  if (resolvedVariant === 'hero') {
    if (!hasTarget) {
      return (
        <section
          aria-label="Günlük kalori hedefi"
          data-testid="hero-calorie-ring"
          data-ring-state="no-target"
          className="py-4 flex flex-col items-start gap-3 select-none"
        >
          <div className="flex items-center gap-2 text-[var(--accent-text)]">
            <Target className="w-4 h-4" strokeWidth={2} aria-hidden="true" />
            <span className="text-[11.5px] font-semibold uppercase tracking-[0.06em]">
              Günlük hedef
            </span>
          </div>
          <div className="flex flex-col gap-1 max-w-[320px]">
            <h2 className="font-display text-[32px] leading-[36px] font-bold tracking-[-0.03em] text-[var(--text-primary)]">
              Hedefini belirle
            </h2>
            <p className="text-[14px] leading-[20px] text-[var(--text-secondary)]">
              {autoTargetBlocked
                ? 'Otomatik hedef kapalı. Ben sekmesinden günlük kalori hedefini kendin girebilirsin.'
                : 'Kalan kalorini ve günlük dengeni görmek için temel ölçülerini tamamla.'}
            </p>
          </div>
          <div className="flex items-center gap-4 pt-1">
            <button
              type="button"
              data-testid="hero-calorie-ring-btn"
              onClick={onOpenProfile}
              className="btn-primary-ios focus-ring min-h-[44px] px-5 rounded-full text-[14px] font-semibold cursor-pointer"
            >
              Hedefini belirle
            </button>
            {consumedCalories > 0 ? (
              <span className="text-[13px] text-[var(--text-secondary)] tabular-nums">
                Bugün{' '}
                <strong className="font-semibold text-[var(--text-primary)]">
                  <AnimatedNumber value={Math.round(consumedCalories)} formatter={formatInt} /> kcal
                </strong>
              </span>
            ) : null}
          </div>
        </section>
      );
    }

    // Compute proportional macro calorie shares inside the Horizon bar
    const pKcal = Math.max(0, (macroBreakdown?.protein ?? 0) * 4);
    const cKcal = Math.max(0, (macroBreakdown?.carbs ?? 0) * 4);
    const fKcal = Math.max(0, (macroBreakdown?.fat ?? 0) * 9);
    const macroSumKcal = pKcal + cKcal + fKcal;
    const hasSegments = macroSumKcal > 0 && arcRatio > 0;
    const fillPct = Math.min(100, Math.max(0, arcRatio * 100));

    const segments = hasSegments
      ? [
          { key: 'protein', share: pKcal / macroSumKcal, color: 'var(--color-protein)' },
          { key: 'carbs', share: cKcal / macroSumKcal, color: 'var(--color-carb)' },
          { key: 'fat', share: fKcal / macroSumKcal, color: 'var(--color-fat)' },
        ].filter((s) => s.share > 0.015)
      : [];

    return (
      <section
        aria-label="Günlük kalori özeti"
        data-testid="hero-calorie-ring"
        data-ring-state={isOver ? 'over' : isSweetSpot ? 'sweet-spot' : 'remaining'}
        data-arc-ratio={arcRatio.toFixed(3)}
        className="select-none"
      >
        <button
          type="button"
          data-testid="hero-calorie-ring-btn"
          onClick={onOpenDetail}
          aria-label={`${isOver ? 'Hedef fazlası' : 'Kalan kalori'}: ${formatInt(
            isOver ? overAmount : remaining
          )} kcal. Kalori detayını aç`}
          className="focus-ring group w-full py-1 rounded-[18px] flex flex-col gap-3.5 text-left cursor-pointer active:scale-[0.985] transition-transform duration-150"
        >
          {/* Top Eyebrow + Ratio Readout */}
          <div className="w-full flex items-center justify-between gap-2 tabular-nums">
            <span
              className="text-[11.5px] leading-[15px] font-semibold uppercase tracking-[0.06em]"
              style={{
                color: isOver ? 'var(--color-protein-text)' : 'var(--text-tertiary)',
              }}
            >
              {isOver ? 'Hedef fazlası' : 'Kalan kalori'}
            </span>

            <span className="inline-flex items-center gap-1 text-[13px] leading-[16px] font-medium text-[var(--text-secondary)]">
              <strong className="font-semibold text-[var(--text-primary)]">
                <AnimatedNumber value={Math.round(consumedCalories)} formatter={formatInt} />
              </strong>
              <span>/ {formatInt(targetCalories ?? 0)}</span>
              {burnedCalories > 0 ? (
                <span className="text-[var(--color-carb-text)] font-medium">
                  · −{formatInt(burnedCalories)}
                </span>
              ) : null}
              <ChevronRight
                className="w-3.5 h-3.5 text-[var(--text-tertiary)] group-hover:translate-x-0.5 transition-transform"
                strokeWidth={2}
                aria-hidden="true"
              />
            </span>
          </div>

          {/* Sculptural Display Numeral */}
          <div className="w-full flex items-end justify-between gap-3 tabular-nums">
            <div className="flex items-baseline gap-2 min-w-0">
              <span
                className="font-display text-[68px] leading-[0.92] font-bold tracking-[-0.045em]"
                style={{
                  color: isOver
                    ? 'var(--color-protein-text)'
                    : isSweetSpot
                      ? 'var(--color-budget-text)'
                      : 'var(--text-primary)',
                }}
              >
                <AnimatedNumber
                  value={isOver ? overAmount : remaining}
                  prefix={isOver ? '+' : ''}
                  formatter={formatInt}
                />
              </span>
              <span className="font-display text-[20px] leading-[24px] font-semibold text-[var(--text-tertiary)] mb-1">
                kcal
              </span>
            </div>

            <span
              className="mb-1.5 text-[14px] leading-[18px] font-semibold shrink-0"
              style={{
                color: isOver
                  ? 'var(--color-protein-text)'
                  : isSweetSpot
                    ? 'var(--color-budget-text)'
                    : 'var(--accent-text)',
              }}
            >
              %{formatInt(rawPercent)}
            </span>
          </div>

          {/* Signature Horizon Fuel Composition Bar (Macro-weighted proportional energy track) */}
          <div
            aria-hidden="true"
            className="w-full h-[14px] rounded-full bg-[var(--bg-well)] overflow-hidden p-[2px]"
          >
            {fillPct > 0 ? (
              <motion.div
                initial={false}
                animate={{ scaleX: 1 }}
                transition={reducedMotion ? { duration: 0 } : SPRING}
                style={{ width: `${Math.max(4, fillPct)}%` }}
                className="h-full rounded-full flex items-center gap-[2px] overflow-hidden origin-left will-change-transform"
              >
                {hasSegments && !isOver ? (
                  segments.map((seg) => (
                    <span
                      key={seg.key}
                      className="h-full rounded-[3px] first:rounded-l-full last:rounded-r-full transition-all duration-300"
                      style={{
                        flexGrow: seg.share,
                        backgroundColor: seg.color,
                      }}
                    />
                  ))
                ) : (
                  <span
                    className="h-full w-full rounded-full"
                    style={{ backgroundColor: ringStrokeColor }}
                  />
                )}
              </motion.div>
            ) : null}
          </div>
        </button>
      </section>
    );
  }

  /* ── COMPACT & CARD VARIANTS (Detail Pages) ─────────────────────────────── */
  const size = resolvedVariant === 'compact' ? 116 : 196;
  const center = size / 2;
  const strokeWidth = resolvedVariant === 'compact' ? 10 : 12;
  const radius = center - strokeWidth;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - arcRatio);

  if (resolvedVariant === 'compact') {
    return (
      <section
        aria-label="Kalori özeti"
        data-ring-state={isOver ? 'over' : 'remaining'}
        className="ios-card px-4 py-4 flex items-center gap-4 select-none"
      >
        <button
          type="button"
          onClick={cycleMode}
          disabled={!hasTarget}
          className="focus-ring relative w-[104px] h-[104px] shrink-0 rounded-full flex items-center justify-center cursor-pointer disabled:cursor-default active:scale-[0.97] transition-transform duration-100"
        >
          <svg viewBox={`0 0 ${size} ${size}`} className="w-full h-full" aria-hidden="true">
            <circle cx={center} cy={center} r={radius} fill="none" stroke="var(--bg-well)" strokeWidth={strokeWidth} />
            {hasTarget ? (
              <circle
                cx={center}
                cy={center}
                r={radius}
                fill="none"
                stroke={ringStrokeColor}
                strokeWidth={strokeWidth}
                strokeLinecap="round"
                strokeOpacity={arcRatio > 0 ? 1 : 0}
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                transform={`rotate(-90 ${center} ${center})`}
                style={{ transition: 'stroke-dashoffset 320ms cubic-bezier(0.22, 1, 0.36, 1)' }}
              />
            ) : null}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-2 tabular-nums">
            <span
              className="font-display text-[22px] leading-[24px] font-bold tracking-[-0.02em]"
              style={{ color: reading.isAlert ? 'var(--color-error)' : 'var(--text-primary)' }}
            >
              {reading.prefix}
              {formatInt(reading.value)}
              {reading.unit}
            </span>
            <span className="text-[12px] leading-[16px] text-[var(--text-secondary)]">
              {reading.label}
            </span>
          </div>
        </button>

        <div className="flex-1 min-w-0 flex flex-col gap-1.5">
          <span
            className="font-display text-[17px] leading-[22px] font-bold"
            style={{ color: isOver ? 'var(--color-error)' : 'var(--text-primary)' }}
          >
            {isOver ? 'Hedef aşıldı' : 'Kalan kalori'}
          </span>
          {hasTarget ? (
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[13px] text-[var(--text-secondary)] tabular-nums">
              <span>
                Alınan <strong className="font-semibold text-[var(--text-primary)]">{formatInt(consumedCalories)}</strong>
              </span>
              <span>
                Hedef <strong className="font-semibold text-[var(--text-primary)]">{formatInt(targetCalories ?? 0)}</strong>
              </span>
              <span className="font-semibold" style={{ color: ringStrokeColor }}>
                %{rawPercent}
              </span>
            </div>
          ) : (
            <button
              type="button"
              onClick={onOpenProfile}
              className="btn-secondary-ios focus-ring self-start min-h-[44px] px-4 rounded-full text-[13px] font-semibold cursor-pointer"
            >
              Hedef belirle
            </button>
          )}
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label="Kalori özeti"
      data-ring-state={isOver ? 'over' : 'remaining'}
      className="ios-card p-5 flex flex-col items-center select-none"
    >
      <div className="w-full flex items-center justify-between gap-2">
        <span className="font-display text-[17px] leading-[22px] font-bold text-[var(--text-primary)]">
          Enerji
        </span>
        {hasTarget ? (
          <div role="tablist" aria-label="Kalori görünümü" className="flex items-center p-1 rounded-[14px] bg-[var(--bg-well)]">
            {RING_MODES.map((m) => {
              const active = mode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setMode(m.id)}
                  className={`focus-ring min-h-[44px] px-3 rounded-[10px] text-[13px] font-semibold cursor-pointer whitespace-nowrap active:scale-[0.97] transition-transform duration-100 ${
                    active
                      ? 'bg-[var(--segment-thumb-bg)] text-[var(--text-primary)] shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {m.label}
                </button>
              );
            })}
          </div>
        ) : null}
      </div>

      <button
        type="button"
        onClick={cycleMode}
        disabled={!hasTarget}
        className="focus-ring relative mt-4 w-[196px] h-[196px] rounded-full flex items-center justify-center cursor-pointer disabled:cursor-default active:scale-[0.97] transition-transform duration-100"
      >
        <svg viewBox={`0 0 ${size} ${size}`} className="w-full h-full" aria-hidden="true">
          <circle cx={center} cy={center} r={radius} fill="none" stroke="var(--bg-well)" strokeWidth={strokeWidth} />
          {hasTarget ? (
            <circle
              cx={center}
              cy={center}
              r={radius}
              fill="none"
              stroke={ringStrokeColor}
              strokeWidth={strokeWidth}
              strokeLinecap="round"
              strokeOpacity={arcRatio > 0 ? 1 : 0}
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              transform={`rotate(-90 ${center} ${center})`}
              style={{ transition: 'stroke-dashoffset 320ms cubic-bezier(0.22, 1, 0.36, 1)' }}
            />
          ) : null}
        </svg>

        <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-6 tabular-nums">
          <span
            className="font-display text-[44px] leading-[46px] font-bold tracking-[-0.035em]"
            style={{ color: reading.isAlert ? 'var(--color-error)' : 'var(--text-primary)' }}
          >
            {reading.prefix}
            {formatInt(reading.value)}
            {reading.unit}
          </span>
          <span className="mt-1 text-[13px] font-medium text-[var(--text-secondary)]">
            {reading.label}
          </span>
        </div>
      </button>

      {hasTarget ? (
        <div className="mt-5 w-full pt-4 border-t-[0.5px] border-[var(--separator)] grid grid-cols-3 gap-2 text-center tabular-nums">
          <div className="flex flex-col">
            <span className="text-[12px] text-[var(--text-secondary)]">Alınan</span>
            <span className="mt-0.5 font-display text-[18px] font-bold text-[var(--text-primary)]">
              {formatInt(consumedCalories)} kcal
            </span>
          </div>
          <div className="flex flex-col border-x-[0.5px] border-[var(--separator)]">
            <span className="text-[12px] text-[var(--text-secondary)]">Hedef</span>
            <span className="mt-0.5 font-display text-[18px] font-bold text-[var(--text-primary)]">
              {formatInt(targetCalories ?? 0)} kcal
            </span>
          </div>
          <div className="flex flex-col">
            <span className="text-[12px] text-[var(--text-secondary)]">
              {isOver ? 'Hedef üstü' : 'Kalan'}
            </span>
            <span className="mt-0.5 font-display text-[18px] font-bold" style={{ color: ringStrokeColor }}>
              %{formatInt(isOver ? rawPercent : remainingPercent)}
            </span>
          </div>
        </div>
      ) : (
        <div className="mt-4 pt-4 border-t-[0.5px] border-[var(--separator)] w-full flex flex-col items-center gap-2 text-center">
          <p className="text-[13px] text-[var(--text-secondary)] max-w-[290px]">
            {autoTargetBlocked
              ? 'Otomatik hedef kapalı. Hedefini Ben sekmesinden girebilirsin.'
              : 'Günlük hedef belirlemek için profilini tamamla.'}
          </p>
          <button
            type="button"
            onClick={onOpenProfile}
            className="btn-secondary-ios focus-ring min-h-[44px] px-5 rounded-full text-[14px] font-semibold cursor-pointer"
          >
            Hedeflere git
          </button>
        </div>
      )}
    </section>
  );
}
