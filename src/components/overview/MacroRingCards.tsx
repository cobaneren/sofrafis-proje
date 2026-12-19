import { motion, useReducedMotion } from 'motion/react';
import { formatInt } from '../../utils/format';
import { AnimatedNumber } from '../ui/AnimatedNumber';

export interface MacroRingCardData {
  key: 'protein' | 'carbs' | 'fat';
  label: string;
  consumed: number;
  target: number | null;
}

interface MacroRingCardsProps {
  items: MacroRingCardData[];
  onOpenMacros: () => void;
}

const SPRING = {
  type: 'spring' as const,
  stiffness: 400,
  damping: 36,
};

const MACRO_META: Record<'protein' | 'carbs' | 'fat', { barColor: string; textColor: string }> = {
  protein: { barColor: 'var(--color-protein)', textColor: 'var(--color-protein-text)' },
  carbs: { barColor: 'var(--color-carb)', textColor: 'var(--color-carb-text)' },
  fat: { barColor: 'var(--color-fat)', textColor: 'var(--color-fat-text)' },
};

/**
 * Open-Canvas 3-Column Macro Ticker:
 * - Zero box border or card container: pairs directly under the Horizon Fuel bar
 *   through pure proximity and optical grid alignment.
 * - Minimal 4px semantic bars + bold Bricolage grams + calm remaining/over label.
 */
export function MacroRingCards({ items, onOpenMacros }: MacroRingCardsProps) {
  const reducedMotion = useReducedMotion();

  const summaryLabel = items
    .map((item) => `${item.label} ${formatInt(Math.round(item.consumed))} g`)
    .join(', ');

  return (
    <section aria-label="Günlük makrolar">
      <button
        type="button"
        data-testid="bento-tile-macros"
        onClick={onOpenMacros}
        aria-label={`Günlük makrolar: ${summaryLabel}. Makro detayını aç`}
        className="focus-ring w-full py-1.5 rounded-[14px] grid grid-cols-3 gap-4 text-left cursor-pointer select-none active:scale-[0.985] transition-transform duration-150"
      >
        {items.map((item) => {
          const meta = MACRO_META[item.key];
          const hasTarget = item.target !== null && item.target > 0;
          const rawDiff = hasTarget ? Math.round(item.target! - item.consumed) : null;
          const isOver = rawDiff !== null && rawDiff < 0;
          const ratio = hasTarget ? Math.min(1, Math.max(0, item.consumed / item.target!)) : 0;

          const subText = hasTarget
            ? isOver
              ? `+${formatInt(Math.abs(rawDiff!))}g fazla`
              : `${formatInt(Math.max(0, rawDiff!))}g kaldı`
            : 'hedef yok';

          return (
            <div
              key={item.key}
              data-testid={`macro-card-${item.key}`}
              className="flex flex-col gap-1.5 min-w-0 tabular-nums"
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  aria-hidden="true"
                  className="w-[6px] h-[6px] rounded-full shrink-0"
                  style={{ backgroundColor: meta.barColor }}
                />
                <span className="text-[12px] leading-[15px] font-medium text-[var(--text-secondary)] truncate">
                  {item.label}
                </span>
              </div>

              <div className="flex items-baseline gap-0.5 min-w-0">
                <span className="font-display text-[19px] leading-[22px] font-bold text-[var(--text-primary)] tracking-[-0.02em]">
                  <AnimatedNumber value={Math.round(item.consumed)} suffix="g" formatter={formatInt} />
                </span>
                {hasTarget ? (
                  <span className="text-[12px] leading-[16px] font-medium text-[var(--text-tertiary)] truncate">
                    /{formatInt(item.target!)}
                  </span>
                ) : null}
              </div>

              <div className="h-[4px] w-full rounded-full bg-[var(--bg-well)] overflow-hidden">
                <motion.div
                  className="h-full w-full rounded-full origin-left will-change-transform"
                  style={{
                    backgroundColor: isOver ? 'var(--color-error)' : meta.barColor,
                  }}
                  initial={false}
                  animate={{ scaleX: hasTarget ? ratio : 0 }}
                  transition={reducedMotion ? { duration: 0 } : SPRING}
                />
              </div>

              <span
                className="text-[11.5px] leading-[14px] font-medium truncate"
                style={{
                  color: isOver ? 'var(--color-error)' : 'var(--text-tertiary)',
                }}
              >
                {subText}
              </span>
            </div>
          );
        })}
      </button>
    </section>
  );
}
