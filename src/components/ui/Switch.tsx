import { useId } from 'react';

interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
  compact?: boolean;
}

/**
 * Custom iOS-grade Switch control (replaces raw browser checkboxes):
 * - Smooth 220ms decelerating thumb slide, zero bounce
 * - Single accent fill when enabled, recessed neutral well when off
 */
export function Switch({
  checked,
  onChange,
  label,
  description,
  disabled = false,
  compact = false,
}: SwitchProps) {
  const id = useId();

  const track = (
    <span
      aria-hidden="true"
      className="relative inline-flex shrink-0 w-[50px] h-[30px] rounded-full p-[2px]"
      style={{
        backgroundColor: checked ? 'var(--accent)' : 'var(--bg-subtle)',
        boxShadow: checked ? 'none' : 'var(--input-inset)',
        transition: 'background-color 220ms cubic-bezier(0.22, 1, 0.36, 1)',
      }}
    >
      <span
        className="block w-[26px] h-[26px] rounded-full bg-white"
        style={{
          transform: checked ? 'translateX(20px)' : 'translateX(0px)',
          boxShadow: '0 1px 3px rgba(0, 0, 0, 0.18), 0 1px 1px rgba(0, 0, 0, 0.08)',
          transition: 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      />
    </span>
  );

  if (compact) {
    return (
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className="pressable focus-ring shrink-0 min-h-[44px] min-w-[50px] flex items-center justify-center rounded-full cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
      >
        {track}
      </button>
    );
  }

  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="focus-ring w-full min-h-[56px] px-4 py-3 flex items-center justify-between gap-4 text-left cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-colors duration-200 hover:bg-[var(--bg-subtle)]/35 active:bg-[var(--bg-subtle)]/60"
    >
      <div className="flex-1 min-w-0">
        <div className="text-[17px] leading-[22px] font-normal text-[var(--text-primary)]">
          {label}
        </div>
        {description ? (
          <div className="mt-0.5 text-[13px] leading-[18px] font-normal text-[var(--text-secondary)]">
            {description}
          </div>
        ) : null}
      </div>

      {track}
    </button>
  );
}
