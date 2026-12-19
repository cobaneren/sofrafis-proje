import React from 'react';
import { Loader2 } from 'lucide-react';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'md' | 'sm' | 'icon';
  loading?: boolean;
  fullWidth?: boolean;
}

/**
 * Unified iOS 26 Button System:
 * - primary: vivid Apple blue when ready, solid neutral gray when disabled (never washed-out blue)
 * - secondary: crisp neutral surface
 * - ghost: clean blue typographic action
 * - danger: high-clarity destructive action
 */
export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  fullWidth = false,
  disabled,
  className = '',
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  const isDisabled = disabled || loading;

  const base =
    'focus-ring inline-flex items-center justify-center gap-2 font-semibold whitespace-nowrap shrink-0 rounded-[16px] cursor-pointer disabled:cursor-not-allowed select-none';

  const variants: Record<NonNullable<ButtonProps['variant']>, string> = {
    primary: 'btn-primary-ios font-display tracking-[-0.01em]',
    secondary: 'btn-secondary-ios disabled:opacity-45',
    ghost:
      'pressable bg-transparent text-[var(--accent)] hover:bg-[var(--accent-soft)] disabled:opacity-45',
    danger:
      'pressable bg-[var(--color-error-soft)] text-[var(--color-error)] disabled:opacity-45',
  };

  const sizes: Record<NonNullable<ButtonProps['size']>, string> = {
    md:
      variant === 'primary'
        ? 'min-h-[52px] px-6 text-[16px] leading-[22px]'
        : 'min-h-[46px] px-4 py-2.5 text-[15px] leading-[20px]',
    sm: 'min-h-[44px] px-4 py-2 text-[14px] leading-[20px]',
    icon: 'min-h-[44px] min-w-[44px] p-2.5 text-[15px]',
  };

  return (
    <button
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      className={`${base} ${variants[variant]} ${sizes[size]} ${fullWidth ? 'w-full' : ''} ${className}`}
      {...rest}
    >
      {loading ? <Loader2 className="w-5 h-5 animate-spin" strokeWidth={2} aria-hidden="true" /> : null}
      {children}
    </button>
  );
}
