import { useId, useMemo } from 'react';
import { motion } from 'motion/react';
import { Clock, Minus, Plus } from 'lucide-react';
import type { WaterLogEntry } from '../../../types/app';
import type { CoachInsight } from '../../../utils/coach';
import { addDaysLocal, parseLocalDateKey } from '../../../utils/date';
import { formatInt } from '../../../utils/format';
import { DetailCoachNote } from './CoachComponents';
import { FullScreenDetailShell } from './FullScreenDetailShell';

interface WaterDetailPageProps {
  dateLabel: string;
  selectedDate: string;
  waterGlasses: number;
  waterTarget: number;
  waterByDate: Record<string, number>;
  waterLogs: WaterLogEntry[];
  coachInsight: CoachInsight | null;
  onCoachAction: (insight: CoachInsight) => void;
  onSetWater: (nextGlasses: number) => void;
  onAddWaterMl: (ml: number) => void;
  onClose: () => void;
}

const TR_DAY_SHORT = ['Pz', 'Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct'];

function formatClock(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function LargeWaterVessel({
  ratio,
  ml,
  glasses,
  target,
}: {
  ratio: number;
  ml: number;
  glasses: number;
  target: number;
}) {
  const clipId = useId();
  const clamped = Math.max(0, Math.min(1, ratio));
  const liquidHeight = clamped * 114;

  return (
    <div className="relative w-[134px] h-[146px] flex items-center justify-center shrink-0">
      <svg viewBox="0 0 120 140" className="w-full h-full" aria-hidden="true">
        <defs>
          <clipPath id={clipId}>
            <path d="M22 14 L98 14 L88 124 C87.4 128.5 83.8 131 79 131 L41 131 C36.2 131 32.6 128.5 32 124 Z" />
          </clipPath>
          <linearGradient id={`${clipId}-water`} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.92" />
            <stop offset="100%" stopColor="#0284C7" stopOpacity="0.86" />
          </linearGradient>
        </defs>

        <path
          d="M20 12 L100 12 L90 124.5 C89.3 130 85 133 79 133 L41 133 C35 133 30.7 130 30 124.5 Z"
          fill="var(--bg-subtle)"
          fillOpacity="0.55"
        />

        <g clipPath={`url(#${clipId})`}>
          <motion.rect
            x="16"
            y="14"
            width="88"
            height="120"
            style={{ transformOrigin: '60px 134px' }}
            initial={{ scaleY: 0 }}
            animate={{ scaleY: clamped }}
            transition={{ type: 'spring', stiffness: 380, damping: 30 }}
            fill={`url(#${clipId}-water)`}
          />
          {clamped > 0.04 ? (
            <motion.ellipse
              cx="60"
              cy={132}
              rx="36"
              ry="4.5"
              initial={{ y: 0, opacity: 0 }}
              animate={{ y: -liquidHeight, opacity: 0.55 }}
              transition={{ type: 'spring', stiffness: 380, damping: 30 }}
              fill="#BAE6FD"
            />
          ) : null}
        </g>

        <path
          d="M20 12 L100 12 L90 124.5 C89.3 130 85 133 79 133 L41 133 C35 133 30.7 130 30 124.5 Z"
          fill="none"
          stroke="var(--border-strong)"
          strokeWidth="2"
          strokeLinejoin="round"
        />
      </svg>

      <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none tabular-nums">
        <div className="px-2.5 py-1 rounded-[10px] bg-[var(--bg-card)] border border-[var(--separator)] flex flex-col items-center">
          <span className="font-display text-[20px] leading-[23px] font-extrabold text-[var(--text-primary)]">
            {formatInt(ml)}
          </span>
          <span className="text-[12px] leading-[14px] font-semibold text-[var(--text-secondary)]">
            ml · {glasses}/{target}
          </span>
        </div>
      </div>
    </div>
  );
}

/**
 * Full-Screen Water Detail Page:
 * Strictly focused on water tracking — NO daily note (lives in Takvim) and NO weight chart (lives in Raporlar).
 */
export function WaterDetailPage({
  dateLabel,
  selectedDate,
  waterGlasses,
  waterTarget,
  waterByDate,
  waterLogs,
  coachInsight,
  onCoachAction,
  onSetWater,
  onAddWaterMl,
  onClose,
}: WaterDetailPageProps) {
  const totalMl = useMemo(() => {
    if (waterLogs.length > 0) {
      const logSum = waterLogs.reduce((s, l) => s + l.ml, 0);
      // Keep consistent if user adjusted via stepper
      const glassMl = waterGlasses * 250;
      return Math.abs(logSum - glassMl) <= 350 ? logSum : glassMl;
    }
    return waterGlasses * 250;
  }, [waterLogs, waterGlasses]);

  const targetMl = waterTarget * 250;
  const ratio = targetMl > 0 ? totalMl / targetMl : 0;
  const glassSlots = Math.min(10, Math.max(8, waterTarget));

  const last7Water = useMemo(() => {
    const days = Array.from({ length: 7 }, (_, i) => {
      const dateKey = addDaysLocal(selectedDate, i - 6);
      const g = waterByDate[dateKey] ?? 0;
      const dow = parseLocalDateKey(dateKey).getDay();
      return {
        dateKey,
        label: TR_DAY_SHORT[dow] ?? '',
        glasses: g,
        metGoal: waterTarget > 0 && g >= waterTarget,
        isSelected: dateKey === selectedDate,
      };
    });
    const goalDays = days.filter((d) => d.metGoal).length;
    const maxG = Math.max(waterTarget, ...days.map((d) => d.glasses), 1);
    return { days, goalDays, maxG };
  }, [waterByDate, selectedDate, waterTarget]);

  const sortedTimeline = useMemo(
    () => [...waterLogs].sort((a, b) => a.timestamp - b.timestamp),
    [waterLogs]
  );

  return (
    <FullScreenDetailShell
      pageId="water"
      title="Su"
      dateLabel={dateLabel}
      heroValue={
        <span>
          {formatInt(totalMl)}{' '}
          <span className="text-[20px] font-semibold text-[var(--text-secondary)]">ml</span>
        </span>
      }
      heroSubtitle={`${waterGlasses}/${waterTarget} bardak · hedef ${formatInt(targetMl)} ml`}
      rightAction={
        <button
          type="button"
          onClick={() => onAddWaterMl(250)}
          className="pressable focus-ring min-h-[44px] px-2.5 rounded-[12px] inline-flex items-center gap-1 text-[13.5px] font-semibold text-[var(--accent)] cursor-pointer"
        >
          <Plus className="w-4 h-4" strokeWidth={2.3} />
          <span>250 ml</span>
        </button>
      }
      onClose={onClose}
    >
      {/* 1. Large Vessel + 44px -/+ Stepper + 8-cell Glass Strip + Quick ml Chips */}
      <section className="surface-hero-card p-5 flex flex-col gap-5" aria-label="Su kontrolü">
        <div className="flex items-center justify-center gap-6">
          <button
            type="button"
            onClick={() => onSetWater(Math.max(0, waterGlasses - 1))}
            disabled={waterGlasses <= 0}
            aria-label="Bir bardak azalt"
            className="btn-secondary-ios focus-ring w-[48px] h-[48px] rounded-[14px] flex items-center justify-center cursor-pointer disabled:opacity-40"
          >
            <Minus className="w-5 h-5" strokeWidth={2.2} />
          </button>

          <LargeWaterVessel
            ratio={ratio}
            ml={totalMl}
            glasses={waterGlasses}
            target={waterTarget}
          />

          <button
            type="button"
            onClick={() => onAddWaterMl(250)}
            aria-label="Bir bardak artır"
            className="btn-secondary-ios focus-ring w-[48px] h-[48px] rounded-[14px] flex items-center justify-center cursor-pointer"
          >
            <Plus className="w-5 h-5" strokeWidth={2.2} />
          </button>
        </div>

        {/* 8-cell Interactive Glass Strip */}
        <div
          className="grid gap-1.5"
          style={{ gridTemplateColumns: `repeat(${glassSlots}, minmax(0, 1fr))` }}
          role="group"
          aria-label="Bardak şeridi"
        >
          {Array.from({ length: glassSlots }, (_, i) => {
            const idx = i + 1;
            const filled = idx <= waterGlasses;
            return (
              <button
                key={idx}
                type="button"
                onClick={() => onSetWater(idx === waterGlasses ? idx - 1 : idx)}
                aria-label={`${idx} bardak su`}
                aria-pressed={filled}
                className="pressable focus-ring min-h-[44px] py-2 flex items-center justify-center cursor-pointer"
              >
                <span
                  className="w-full h-[26px] rounded-[8px] transition-colors"
                  style={{
                    backgroundColor: filled ? 'var(--color-water)' : 'var(--bg-subtle)',
                  }}
                />
              </button>
            );
          })}
        </div>

        {/* Quick-Add ml Chips */}
        <div className="grid grid-cols-3 gap-2">
          {[200, 330, 500].map((ml) => (
            <button
              key={ml}
              type="button"
              onClick={() => onAddWaterMl(ml)}
              className="btn-secondary-ios focus-ring min-h-[44px] rounded-[12px] text-[13.5px] font-semibold text-[var(--text-primary)] tabular-nums cursor-pointer"
            >
              +{ml} ml
            </button>
          ))}
        </div>
      </section>

      {/* 2. Intraday Water Timeline */}
      <section className="flex flex-col gap-2.5" aria-label="Gün içi su zaman çizelgesi">
        <h2 className="detail-section-label">Gün İçi Zaman Çizelgesi</h2>
        {sortedTimeline.length === 0 ? (
          <div className="ios-card p-5 text-center flex flex-col items-center gap-2.5">
            <p className="text-[14px] text-[var(--text-secondary)]">
              Bugün saatli su kaydı henüz yok.
            </p>
            <button
              type="button"
              onClick={() => onAddWaterMl(250)}
              className="btn-secondary-ios focus-ring min-h-[44px] px-4 rounded-[12px] text-[13.5px] font-semibold cursor-pointer"
            >
              İlk bardağı ekle (+250 ml)
            </button>
          </div>
        ) : (
          <div className="ios-card p-4 flex flex-col gap-3">
            {sortedTimeline.map((entry, idx) => (
              <div key={entry.id} className="flex items-center gap-3 tabular-nums">
                <div className="flex flex-col items-center">
                  <span
                    className="w-2.5 h-2.5 rounded-full"
                    style={{ backgroundColor: 'var(--color-water)' }}
                  />
                  {idx < sortedTimeline.length - 1 ? (
                    <span className="w-[1.5px] h-5 bg-[var(--border-line)] mt-1" />
                  ) : null}
                </div>
                <Clock className="w-4 h-4 text-[var(--text-tertiary)] shrink-0" strokeWidth={1.9} aria-hidden="true" />
                <span className="text-[14px] font-semibold text-[var(--text-primary)] flex-1">
                  {formatClock(entry.timestamp)}
                </span>
                <span className="text-[13.5px] font-bold text-[var(--text-primary)]">
                  +{entry.ml} ml
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 3. Last 7 Days Water Chart */}
      <section className="flex flex-col gap-2.5" aria-label="Son 7 gün su grafiği">
        <div className="flex items-center justify-between">
          <h2 className="detail-section-label">Son 7 Gün Su</h2>
          <span className="text-[12.5px] font-semibold text-[var(--text-primary)] tabular-nums">
            {last7Water.goalDays}/7 gün hedefte
          </span>
        </div>

        <div className="ios-card p-4">
          <div className="h-[116px] grid grid-cols-7 gap-2 items-end">
            {last7Water.days.map((d) => {
              const hRatio =
                d.glasses > 0
                  ? Math.max(0.12, Math.min(1, d.glasses / last7Water.maxG))
                  : 0.04;
              return (
                <div
                  key={d.dateKey}
                  className="h-full flex flex-col items-center justify-end gap-1.5"
                >
                  <span className="text-[12px] text-[var(--text-secondary)] tabular-nums">
                    {d.glasses > 0 ? d.glasses : ''}
                  </span>
                  <div className="w-full max-w-[26px] h-[74px] rounded-[8px] bg-[var(--bg-subtle)] flex items-end overflow-hidden">
                    <div
                      className="w-full h-full rounded-t-[6px] origin-bottom transition-transform duration-300"
                      style={{
                        transform: `scaleY(${hRatio})`,
                        backgroundColor:
                          d.glasses > 0 ? 'var(--color-water)' : 'transparent',
                        opacity: d.metGoal || d.isSelected ? 1 : 0.6,
                      }}
                    />
                  </div>
                  <span
                    className={`text-[12px] font-semibold ${
                      d.isSelected
                        ? 'text-[var(--text-primary)]'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {d.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <DetailCoachNote insight={coachInsight} onAction={onCoachAction} />
    </FullScreenDetailShell>
  );
}
