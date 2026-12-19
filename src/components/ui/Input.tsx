import React, { useId } from 'react';
import { AlertCircle } from 'lucide-react';

export interface InputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'size'> {
  label: string;
  helperText?: string;
  error?: string | null;
  suffix?: string;
}

/**
 * Custom recessed input field:
 * - Slightly recessed neutral well instead of heavy borders
 * - 12px radius, 17/22 body text, weights strictly 400/600
 */
export function Input({
  label,
  helperText,
  error,
  suffix,
  id,
  className = '',
  disabled,
  ...rest
}: InputProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const errorId = `${inputId}-error`;
  const helperId = `${inputId}-helper`;

  return (
    <div className="flex flex-col gap-1.5">
      <label
        htmlFor={inputId}
        className="text-[15px] leading-[20px] font-normal text-[var(--text-secondary)]"
      >
        {label}
      </label>
      <div className="relative flex items-center">
        <input
          id={inputId}
          disabled={disabled}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={error ? errorId : helperText ? helperId : undefined}
          className={`surface-well focus-ring w-full h-[48px] rounded-[12px] px-3.5 text-[17px] leading-[22px] font-normal text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/75 transition-standard disabled:opacity-45 disabled:cursor-not-allowed ${
            suffix ? 'pr-11' : ''
          } ${error ? 'ring-1 ring-[var(--color-error)]' : ''} ${className}`}
          {...rest}
        />
        {suffix ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-3.5 text-[15px] leading-[20px] font-normal text-[var(--text-secondary)] tabular-nums"
          >
            {suffix}
          </span>
        ) : null}
      </div>
      {error ? (
        <p
          id={errorId}
          role="alert"
          className="flex items-start gap-1.5 text-[13px] leading-[18px] font-normal text-[var(--color-error)]"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.75} aria-hidden="true" />
          <span>{error}</span>
        </p>
      ) : helperText ? (
        <p
          id={helperId}
          className="text-[13px] leading-[18px] font-normal text-[var(--text-secondary)]"
        >
          {helperText}
        </p>
      ) : null}
    </div>
  );
}
