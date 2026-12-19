import { Flame } from 'lucide-react';

interface StreakFlameProps {
  streakDays: number;
  isLoggedToday?: boolean;
  size?: 'sm' | 'md' | 'lg';
}

const SIZE_MAP = {
  sm: 17,
  md: 24,
  lg: 32,
} as const;

/**
 * Crisp Lucide Flame icon with progressive fire intensity as the streak grows:
 * - Tier 0 (0 days): muted outline flame
 * - Tier 1 (1–2 days): warm orange flame with gentle flicker
 * - Tier 2 (3–6 days): glowing filled orange-red flame
 * - Tier 3 (7–13 days): dual-layer blazing flame (crimson outer + gold core)
 * - Tier 4 (14+ days): intense blazing dual-layer flame with luminous inner core
 */
export function StreakFlame({
  streakDays,
  isLoggedToday = false,
  size = 'md',
}: StreakFlameProps) {
  const px = SIZE_MAP[size];
  const tier =
    streakDays >= 14
      ? 4
      : streakDays >= 7
        ? 3
        : streakDays >= 3
          ? 2
          : streakDays >= 1
            ? 1
            : 0;

  if (tier === 0) {
    return (
      <Flame
        width={px}
        height={px}
        strokeWidth={2}
        className="shrink-0 text-[var(--text-secondary)] opacity-70"
        aria-hidden="true"
      />
    );
  }

  const flickerClass =
    tier >= 3
      ? 'flame-flicker-blazing'
      : tier === 2
        ? 'flame-flicker-lively'
        : 'flame-flicker-gentle';

  const outerColor =
    tier >= 4
      ? '#DC2626'
      : tier === 3
        ? '#EA580C'
        : tier === 2
          ? '#F97316'
          : '#F59E0B';

  const coreColor =
    tier >= 4 ? '#FEF08A' : tier === 3 ? '#FCD34D' : '#FDBA74';

  const glowColor =
    tier >= 4
      ? 'rgba(220, 38, 38, 0.45)'
      : tier === 3
        ? 'rgba(234, 88, 12, 0.36)'
        : tier === 2
          ? 'rgba(249, 115, 22, 0.28)'
          : 'rgba(245, 158, 11, 0.2)';

  const outerScale = tier >= 4 ? 1.12 : tier === 3 ? 1.07 : 1;

  return (
    <span
      className="relative inline-flex items-center justify-center shrink-0"
      style={{
        width: px,
        height: px,
        filter:
          isLoggedToday || tier >= 2
            ? `drop-shadow(0 1px ${tier >= 3 ? '7px' : '4px'} ${glowColor})`
            : undefined,
      }}
      aria-hidden="true"
    >
      <span
        className={`relative inline-flex items-center justify-center ${flickerClass}`}
        style={
          outerScale !== 1
            ? { transform: `scale(${outerScale})` }
            : undefined
        }
      >
        <Flame
          width={px}
          height={px}
          strokeWidth={tier >= 3 ? 2.25 : 2.1}
          color={outerColor}
          fill={outerColor}
          fillOpacity={tier >= 3 ? 0.42 : tier === 2 ? 0.26 : 0.14}
        />

        {tier >= 3 ? (
          <Flame
            width={Math.round(px * 0.6)}
            height={Math.round(px * 0.6)}
            strokeWidth={2.1}
            color={coreColor}
            fill={coreColor}
            fillOpacity={0.85}
            className="flame-core-anim absolute bottom-[2px]"
          />
        ) : null}
      </span>
    </span>
  );
}
