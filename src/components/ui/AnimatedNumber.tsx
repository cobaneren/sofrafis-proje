import { useEffect, useRef } from 'react';
import { animate, useReducedMotion } from 'motion/react';

interface AnimatedNumberProps {
  value: number;
  formatter?: (n: number) => string;
  prefix?: string;
  suffix?: string;
  className?: string;
}

const SPRING = {
  type: 'spring' as const,
  stiffness: 380,
  damping: 30,
};

/**
 * Zero-re-render spring counter:
 * Renders the exact value immediately on mount and animates ONLY on real data changes.
 * Respects `prefers-reduced-motion`.
 */
export function AnimatedNumber({
  value,
  formatter = (n) => String(Math.round(n)),
  prefix = '',
  suffix = '',
  className = '',
}: AnimatedNumberProps) {
  const reducedMotion = useReducedMotion();
  const spanRef = useRef<HTMLSpanElement | null>(null);
  const currentRef = useRef<number>(value);
  const formatterRef = useRef(formatter);
  formatterRef.current = formatter;

  useEffect(() => {
    const el = spanRef.current;
    if (!el) return;

    const write = (n: number) => {
      el.textContent = `${prefix}${formatterRef.current(n)}${suffix}`;
    };

    if (reducedMotion || currentRef.current === value) {
      currentRef.current = value;
      write(value);
      return;
    }

    const from = currentRef.current;
    const controls = animate(from, value, {
      ...SPRING,
      onUpdate: (latest) => {
        const rounded = Math.round(latest);
        if (rounded !== currentRef.current) {
          currentRef.current = rounded;
          write(rounded);
        }
      },
      onComplete: () => {
        currentRef.current = value;
        write(value);
      },
    });

    return () => {
      controls.stop();
    };
  }, [value, prefix, suffix, reducedMotion]);

  const initialText = `${prefix}${formatter(value)}${suffix}`;

  return (
    <span ref={spanRef} className={`tabular-nums ${className}`}>
      {initialText}
    </span>
  );
}
