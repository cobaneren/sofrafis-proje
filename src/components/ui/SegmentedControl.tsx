import React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { handleGlassPointerDown } from '../../utils/liquidGlass';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: React.ComponentType<React.SVGProps<SVGSVGElement> & { strokeWidth?: number }>;
}

interface SegmentedControlProps<T extends string> {
  options: Array<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  size?: 'md' | 'sm';
  /** Use recessed well track when nested inside a sheet */
  opaque?: boolean;
  className?: string;
}

const SPRING = {
  type: 'spring' as const,
  stiffness: 380,
  damping: 30,
};

/**
 * High-performance Segmented Control:
 * - Uses a single transform-only sliding indicator (zero layoutId reflows, zero blur).
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  size = 'md',
  opaque = false,
  className = '',
}: SegmentedControlProps<T>) {
  const reducedMotion = useReducedMotion();
  const activeIndex = Math.max(
    0,
    options.findIndex((o) => o.value === value)
  );
  const count = Math.max(1, options.length);

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`${opaque ? 'surface-well p-1 rounded-[16px]' : 'glass-segmented'} ${className}`}
    >
      <div
        className="relative grid"
        style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
      >
        <motion.span
          aria-hidden="true"
          className={`pointer-events-none absolute top-0 bottom-0 left-0 ${
            opaque ? 'rounded-[12px]' : 'rounded-[16px]'
          }`}
          style={{
            width: `${100 / count}%`,
            backgroundColor: 'var(--segment-thumb-bg)',
            boxShadow: 'var(--segment-thumb-shadow)',
          }}
          animate={{ x: `${activeIndex * 100}%` }}
          transition={reducedMotion ? { duration: 0 } : SPRING}
        />

        {options.map((opt) => {
          const selected = opt.value === value;
          const Icon = opt.icon;
          return (
            <button
              key={opt.value}
              type="button"
              role="tab"
              aria-selected={selected}
              onPointerDown={opaque ? undefined : handleGlassPointerDown}
              onClick={() => onChange(opt.value)}
              className={`pressable focus-ring relative z-10 flex items-center justify-center gap-1.5 cursor-pointer select-none whitespace-nowrap ${
                opaque ? 'rounded-[12px]' : 'rounded-[16px]'
              } ${
                size === 'sm'
                  ? 'min-h-[40px] px-2 text-[14px] leading-[18px]'
                  : 'min-h-[44px] px-3 text-[15px] leading-[20px]'
              } ${
                selected
                  ? 'font-semibold text-[var(--text-primary)]'
                  : 'font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {Icon ? (
                <Icon
                  className={`w-[17px] h-[17px] shrink-0 ${
                    selected ? 'text-[var(--accent-text)]' : ''
                  }`}
                  strokeWidth={2}
                  aria-hidden="true"
                />
              ) : null}
              <span className="truncate">{opt.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
