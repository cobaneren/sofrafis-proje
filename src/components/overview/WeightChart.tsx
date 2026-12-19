import { useState } from 'react';
import type { WeightEntry } from '../../types/app';
import { formatDecimal } from '../../utils/format';
import { getShortDayInfo } from '../../utils/date';

interface WeightChartProps {
  entries: WeightEntry[];
  goalWeightKg?: number;
}

/**
 * Calm minimal Weight Chart:
 * - Flat solid single-accent line with rounded caps, minimal strokes, zero glow
 * - Subtle dashed goal weight line
 * - Tap any point to inspect exact date & weight
 */
export function WeightChart({ entries, goalWeightKg }: WeightChartProps) {
  const sorted = [...entries].sort((a, b) => a.date.localeCompare(b.date)).slice(-7);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);

  if (sorted.length === 0) {
    return (
      <div className="py-5 text-center text-[15px] leading-[20px] font-normal text-[var(--text-secondary)]">
        Henüz kilo kaydı yok. İlk ölçümünü ekleyebilirsin.
      </div>
    );
  }

  const weights = sorted.map((e) => e.weightKg);
  const allVals = goalWeightKg ? [...weights, goalWeightKg] : weights;
  const minVal = Math.floor(Math.min(...allVals) - 1);
  const maxVal = Math.ceil(Math.max(...allVals) + 1);
  const range = Math.max(1, maxVal - minVal);

  const width = 320;
  const height = 124;
  const padX = 16;
  const padTop = 18;
  const padBottom = 24;
  const chartW = width - padX * 2;
  const chartH = height - padTop - padBottom;

  const xFor = (idx: number) =>
    sorted.length === 1 ? width / 2 : padX + (idx / (sorted.length - 1)) * chartW;
  const yFor = (val: number) => padTop + chartH - ((val - minVal) / range) * chartH;

  const goalY = goalWeightKg ? yFor(goalWeightKg) : null;
  const firstWeight = sorted[0].weightKg;
  const lastWeight = sorted[sorted.length - 1].weightKg;
  const delta = Math.round((lastWeight - firstWeight) * 10) / 10;

  const activeIndex =
    selectedIdx !== null && sorted[selectedIdx] ? selectedIdx : sorted.length - 1;
  const activeEntry = sorted[activeIndex];

  const points = sorted.map((entry, idx) => ({
    x: xFor(idx),
    y: yFor(entry.weightKg),
  }));

  const polylinePoints = points.map((p) => `${p.x},${p.y}`).join(' ');

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-2 tabular-nums">
        <div className="flex items-baseline gap-1.5">
          <span className="text-[22px] leading-[28px] font-semibold text-[var(--text-primary)]">
            {formatDecimal(activeEntry.weightKg)}
          </span>
          <span className="text-[13px] leading-[18px] font-normal text-[var(--text-secondary)]">
            kg
          </span>
        </div>

        <span className="text-[13px] leading-[18px] font-normal text-[var(--text-secondary)]">
          {getShortDayInfo(activeEntry.date).dayNum}{' '}
          {getShortDayInfo(activeEntry.date).dayShort}
          {sorted.length >= 2 && delta !== 0
            ? ` · ${delta > 0 ? `+${formatDecimal(delta)}` : formatDecimal(delta)} kg`
            : ''}
        </span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-[124px] overflow-visible select-none"
        role="img"
        aria-label="Kilo grafiği"
      >
        {/* Minimal baseline */}
        <line
          x1={padX}
          x2={width - padX}
          y1={padTop + chartH}
          y2={padTop + chartH}
          stroke="var(--border-line)"
          strokeWidth="1"
        />

        {/* Subtle dashed target line */}
        {goalY !== null && goalWeightKg ? (
          <g>
            <line
              x1={padX}
              x2={width - padX}
              y1={goalY}
              y2={goalY}
              stroke="var(--text-secondary)"
              strokeWidth="1"
              strokeDasharray="3 4"
              strokeOpacity="0.6"
            />
            <text
              x={width - padX}
              y={Math.max(12, goalY - 6)}
              textAnchor="end"
              fill="var(--text-secondary)"
              fontSize="11"
              fontWeight="400"
            >
              Hedef {formatDecimal(goalWeightKg)} kg
            </text>
          </g>
        ) : null}

        {/* Flat solid accent trend line with rounded caps */}
        {points.length >= 2 ? (
          <polyline
            points={polylinePoints}
            fill="none"
            stroke="var(--accent)"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : null}

        {/* Interactive data points */}
        {points.map((pt, idx) => {
          const entry = sorted[idx];
          const isSelected = idx === activeIndex;
          const { dayNum } = getShortDayInfo(entry.date);
          const hitW = sorted.length === 1 ? width : chartW / Math.max(1, sorted.length - 1);

          return (
            <g
              key={entry.id}
              onClick={() => setSelectedIdx(idx)}
              className="cursor-pointer"
            >
              <rect
                x={pt.x - hitW / 2}
                y={0}
                width={hitW}
                height={height}
                fill="transparent"
              />
              <circle
                cx={pt.x}
                cy={pt.y}
                r={isSelected ? 5 : 3.25}
                fill={isSelected ? 'var(--accent)' : 'var(--bg-card)'}
                stroke="var(--accent)"
                strokeWidth="2"
              />
              <text
                x={pt.x}
                y={height - 4}
                textAnchor="middle"
                fill={isSelected ? 'var(--text-primary)' : 'var(--text-secondary)'}
                fontSize="12"
                fontWeight={isSelected ? '600' : '400'}
                className="tabular-nums"
              >
                {dayNum}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
