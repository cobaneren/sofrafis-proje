import { useId, useMemo } from 'react';
import { motion } from 'motion/react';
import { Plus } from 'lucide-react';
import type { MacroTargets, MealEntry, MealPeriod } from '../../../types/app';
import {
  computeCalorieRingMetrics,
  type DailyNutritionTotals,
} from '../../../utils/calculations';
import type { CoachInsight } from '../../../utils/coach';
import { MEAL_PERIOD_LABELS, formatInt } from '../../../utils/format';
import { DetailCoachNote } from './CoachComponents';
import { FullScreenDetailShell } from './FullScreenDetailShell';

interface CaloriesDetailPageProps {
  dateLabel: string;
  dailyTotals: DailyNutritionTotals;
  targets: MacroTargets | null;
  tdeeBurnEstimate: number;
  dayMeals: MealEntry[];
  coachInsight: CoachInsight | null;
  onCoachAction: (insight: CoachInsight) => void;
  onOpenAddMeal: () => void;
  onClose: () => void;
}

const PERIOD_COLORS: Record<MealPeriod, string> = {
  kahvalti: 'var(--color-carb)',
  ogle: 'var(--color-calorie)',
  aksam: 'var(--color-protein)',
  ara_ogun: 'var(--color-fat)',
};

const PERIOD_DEFAULT_HOUR: Record<MealPeriod, number> = {
  kahvalti: 9,
  ogle: 13,
  ara_ogun: 16,
  aksam: 19,
};

export function CaloriesDetailPage({
  dateLabel,
  dailyTotals,
  targets,
  tdeeBurnEstimate,
  dayMeals,
  coachInsight,
  onCoachAction,
  onOpenAddMeal,
  onClose,
}: CaloriesDetailPageProps) {
  const gradId = useId();
  const curveGradId = useId();

  const targetCal = targets?.calories ?? 0;
  const ringMetrics = computeCalorieRingMetrics(
    dailyTotals.calories,
    targets && targets.calories > 0 ? targets.calories : null
  );
  const {
    hasTarget,
    isOver,
    remaining,
    overAmount,
    consumedPercent: pct,
    remainingPercent,
    arcRatio,
  } = ringMetrics;

  // Main ring geometry
  const ringSize = 188;
  const ringStroke = 13;
  const ringRadius = (ringSize - ringStroke) / 2 - 4;
  const ringCirc = 2 * Math.PI * ringRadius;

  // Meal period breakdown donut
  const periodBreakdown = useMemo(() => {
    const periods: MealPeriod[] = ['kahvalti', 'ogle', 'aksam', 'ara_ogun'];
    const total = Math.max(1, dailyTotals.calories);
    let offset = 0;
    return periods.map((p) => {
      const kcal = dayMeals
        .filter((m) => m.period === p)
        .reduce((s, m) => s + m.calories, 0);
      const share = dailyTotals.calories > 0 ? kcal / total : 0;
      const item = {
        period: p,
        label: MEAL_PERIOD_LABELS[p],
        kcal,
        pct: Math.round(share * 100),
        color: PERIOD_COLORS[p],
        startOffset: offset,
        share,
      };
      offset += share;
      return item;
    });
  }, [dayMeals, dailyTotals.calories]);

  // Hourly cumulative calorie curve (06:00 -> 23:00)
  const hourlyCurve = useMemo(() => {
    const slots = [6, 9, 12, 15, 18, 21, 23];
    const hourBuckets = new Map<number, number>();
    for (const m of dayMeals) {
      const rawH = new Date(m.createdAt).getHours();
      const h = rawH >= 5 && rawH <= 23 ? rawH : PERIOD_DEFAULT_HOUR[m.period];
      hourBuckets.set(h, (hourBuckets.get(h) ?? 0) + m.calories);
    }

    let running = 0;
    const pts = slots.map((h, idx) => {
      const prevH = idx === 0 ? 0 : slots[idx - 1];
      for (const [bh, val] of hourBuckets.entries()) {
        if (bh > prevH && bh <= h) {
          running += val;
        }
      }
      return { hour: h, kcal: running };
    });

    const maxKcal = Math.max(targetCal || 1600, running, 1);
    const width = 280;
    const height = 84;
    const mapped = pts.map((p, i) => ({
      ...p,
      x: 12 + (i / (pts.length - 1)) * width,
      y: 12 + (1 - p.kcal / maxKcal) * height,
    }));

    const linePath = mapped
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');
    const areaPath = `${linePath} L ${mapped[mapped.length - 1].x.toFixed(1)} 104 L ${mapped[0].x.toFixed(1)} 104 Z`;
    const targetY =
      hasTarget ? 12 + (1 - Math.min(1, targetCal / maxKcal)) * height : null;

    return { mapped, linePath, areaPath, targetY };
  }, [dayMeals, targetCal, hasTarget]);

  const donutSize = 112;
  const donutStroke = 12;
  const donutRadius = (donutSize - donutStroke) / 2 - 2;
  const donutCirc = 2 * Math.PI * donutRadius;

  return (
    <FullScreenDetailShell
      pageId="calories"
      title="Kalori"
      dateLabel={dateLabel}
      heroValue={
        hasTarget ? (
          <span style={{ color: isOver ? 'var(--color-error)' : undefined }}>
            {isOver ? `+${formatInt(overAmount)}` : formatInt(remaining)}{' '}
            <span
              className="text-[20px] font-semibold"
              style={{ color: isOver ? 'var(--color-error)' : 'var(--text-secondary)' }}
            >
              {isOver ? 'kcal fazla' : 'kcal kalan'}
            </span>
          </span>
        ) : (
          <span>
            {formatInt(dailyTotals.calories)}{' '}
            <span className="text-[20px] font-semibold text-[var(--text-secondary)]">kcal</span>
          </span>
        )
      }
      heroSubtitle={
        hasTarget
          ? `Alınan ${formatInt(dailyTotals.calories)} · Hedef ${formatInt(targetCal)} kcal · %${pct}`
          : 'Günlük hedef için profilini tamamlayabilirsin'
      }
      rightAction={
        <button
          type="button"
          onClick={onOpenAddMeal}
          className="pressable focus-ring min-h-[44px] px-2.5 rounded-[12px] inline-flex items-center gap-1 text-[13.5px] font-semibold text-[var(--accent)] cursor-pointer"
        >
          <Plus className="w-4 h-4" strokeWidth={2.3} />
          <span>Ekle</span>
        </button>
      }
      onClose={onClose}
    >
      {/* 1. Big Ring + Yenen / Yakılan / Kalan */}
      <section className="surface-hero-card p-6 flex flex-col items-center gap-5" aria-label="Kalori dengesi">
        <div
          className="relative w-[180px] h-[180px] flex items-center justify-center"
          data-testid="detail-calorie-ring"
          data-ring-state={isOver ? 'over' : 'remaining'}
        >
          <svg viewBox={`0 0 ${ringSize} ${ringSize}`} className="w-full h-full">
            <defs>
              <linearGradient id={gradId} x1="100%" y1="50%" x2="0%" y2="50%">
                {isOver ? (
                  <>
                    <stop offset="0%" stopColor="#F87171" />
                    <stop offset="50%" stopColor="#EF4444" />
                    <stop offset="100%" stopColor="#DC2626" />
                  </>
                ) : (
                  <>
                    <stop offset="0%" stopColor="var(--color-calorie)" />
                    <stop offset="55%" stopColor="var(--color-calorie)" />
                    <stop offset="100%" stopColor="var(--color-calorie-end)" />
                  </>
                )}
              </linearGradient>
            </defs>
            <circle
              cx={ringSize / 2}
              cy={ringSize / 2}
              r={ringRadius}
              fill="none"
              stroke="var(--instrument-track)"
              strokeWidth={ringStroke}
            />
            {hasTarget ? (
              <motion.circle
                cx={ringSize / 2}
                cy={ringSize / 2}
                r={ringRadius}
                fill="none"
                stroke={`url(#${gradId})`}
                strokeWidth={ringStroke}
                strokeLinecap="round"
                strokeOpacity={arcRatio > 0 ? 1 : 0}
                strokeDasharray={ringCirc}
                initial={{ strokeDashoffset: ringCirc }}
                animate={{ strokeDashoffset: ringCirc * (1 - arcRatio) }}
                transition={{ type: 'spring', stiffness: 70, damping: 18 }}
                transform={`rotate(-90 ${ringSize / 2} ${ringSize / 2})`}
              />
            ) : null}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center tabular-nums">
            <span
              className="font-display text-[36px] leading-[38px] font-extrabold"
              style={{ color: isOver ? 'var(--color-error)' : 'var(--text-primary)' }}
            >
              %{isOver ? pct : remainingPercent}
            </span>
            <span
              className="mt-0.5 text-[12px] font-semibold"
              style={{ color: isOver ? 'var(--color-error)' : 'var(--text-secondary)' }}
            >
              {isOver ? 'hedef aşıldı' : 'kalan'}
            </span>
          </div>
        </div>

        <div className="w-full pt-4 border-t border-[var(--border-line)] grid grid-cols-3 gap-2 text-center tabular-nums">
          <div>
            <div className="text-[12px] text-[var(--text-secondary)]">Yenen</div>
            <div className="mt-0.5 font-display text-[18px] font-bold text-[var(--text-primary)]">
              {formatInt(dailyTotals.calories)}
            </div>
          </div>
          <div className="border-x border-[var(--border-line)]">
            <div className="text-[12px] text-[var(--text-secondary)]">Yakılan (tah.)</div>
            <div className="mt-0.5 font-display text-[18px] font-bold text-[var(--text-primary)]">
              {formatInt(tdeeBurnEstimate)}
            </div>
          </div>
          <div>
            <div className="text-[12px] text-[var(--text-secondary)]">
              {isOver ? 'Fazla' : 'Kalan'}
            </div>
            <div
              className="mt-0.5 font-display text-[18px] font-bold"
              style={{ color: isOver ? 'var(--color-error)' : 'var(--text-primary)' }}
            >
              {isOver ? `+${formatInt(overAmount)}` : formatInt(remaining)}
            </div>
          </div>
        </div>
      </section>

      {/* 2. Meal-Period Breakdown Ring */}
      <section className="flex flex-col gap-2.5" aria-label="Öğün bazlı dağılım">
        <h2 className="detail-section-label">Öğün Bazlı Dağılım</h2>
        <div className="ios-card p-4 flex items-center gap-5">
          <div className="relative w-[108px] h-[108px] shrink-0 flex items-center justify-center">
            <svg viewBox={`0 0 ${donutSize} ${donutSize}`} className="w-full h-full">
              <circle
                cx={donutSize / 2}
                cy={donutSize / 2}
                r={donutRadius}
                fill="none"
                stroke="var(--instrument-track)"
                strokeWidth={donutStroke}
              />
              {dailyTotals.calories > 0
                ? periodBreakdown.map((seg) =>
                    seg.share > 0 ? (
                      <circle
                        key={seg.period}
                        cx={donutSize / 2}
                        cy={donutSize / 2}
                        r={donutRadius}
                        fill="none"
                        stroke={seg.color}
                        strokeWidth={donutStroke}
                        strokeDasharray={`${seg.share * donutCirc} ${donutCirc}`}
                        strokeDashoffset={-seg.startOffset * donutCirc}
                        transform={`rotate(-90 ${donutSize / 2} ${donutSize / 2})`}
                      />
                    ) : null
                  )
                : null}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center tabular-nums">
              <span className="font-display text-[16px] font-extrabold text-[var(--text-primary)]">
                {dayMeals.length}
              </span>
              <span className="text-[12px] text-[var(--text-secondary)]">öğün</span>
            </div>
          </div>

          <div className="flex-1 min-w-0 flex flex-col gap-2 tabular-nums">
            {periodBreakdown.map((seg) => (
              <div key={seg.period} className="flex items-center justify-between gap-2 text-[13px]">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: seg.color }}
                  />
                  <span className="font-medium text-[var(--text-secondary)] truncate">
                    {seg.label}
                  </span>
                </div>
                <span className="font-bold text-[var(--text-primary)] whitespace-nowrap">
                  {formatInt(seg.kcal)} kcal{' '}
                  <span className="font-normal text-[var(--text-secondary)]">%{seg.pct}</span>
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 3. Hourly Calorie Curve */}
      <section className="flex flex-col gap-2.5" aria-label="Saat bazlı kalori eğrisi">
        <h2 className="detail-section-label">Saat Bazlı Kalori Eğrisi</h2>
        <div className="ios-card p-4">
          {dayMeals.length === 0 ? (
            <div className="py-6 text-center flex flex-col items-center gap-2.5">
              <p className="text-[14px] text-[var(--text-secondary)]">
                Bugün henüz kalori girişi yok.
              </p>
              <button
                type="button"
                onClick={onOpenAddMeal}
                className="btn-secondary-ios focus-ring min-h-[44px] px-4 rounded-[12px] text-[13.5px] font-semibold cursor-pointer"
              >
                İlk öğünü ekle
              </button>
            </div>
          ) : (
            <>
              <svg viewBox="0 0 304 118" className="w-full h-[126px] overflow-visible">
                <defs>
                  <linearGradient id={curveGradId} x1="0%" y1="0%" x2="0%" y2="100%">
                    <stop
                      offset="0%"
                      stopColor={isOver ? 'var(--color-error)' : 'var(--color-calorie)'}
                      stopOpacity="0.26"
                    />
                    <stop
                      offset="100%"
                      stopColor={isOver ? 'var(--color-error)' : 'var(--color-calorie)'}
                      stopOpacity="0"
                    />
                  </linearGradient>
                </defs>

                {hourlyCurve.targetY !== null ? (
                  <line
                    x1="12"
                    y1={hourlyCurve.targetY}
                    x2="292"
                    y2={hourlyCurve.targetY}
                    stroke={isOver ? 'var(--color-error)' : 'var(--border-strong)'}
                    strokeOpacity={isOver ? '0.55' : '1'}
                    strokeDasharray="4 4"
                    strokeWidth="1.2"
                  />
                ) : null}

                <path d={hourlyCurve.areaPath} fill={`url(#${curveGradId})`} />
                <motion.path
                  d={hourlyCurve.linePath}
                  fill="none"
                  stroke={isOver ? 'var(--color-error)' : 'var(--color-calorie)'}
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
                />

                {hourlyCurve.mapped.map((p) => (
                  <g key={p.hour}>
                    <circle
                      cx={p.x}
                      cy={p.y}
                      r="3"
                      fill={isOver ? 'var(--color-error)' : 'var(--color-calorie)'}
                    />
                    <text
                      x={p.x}
                      y="115"
                      textAnchor="middle"
                      fill="var(--text-secondary)"
                      fontSize="10"
                      fontWeight="600"
                    >
                      {String(p.hour).padStart(2, '0')}
                    </text>
                  </g>
                ))}
              </svg>
            </>
          )}
        </div>
      </section>

      <DetailCoachNote insight={coachInsight} onAction={onCoachAction} />
    </FullScreenDetailShell>
  );
}
