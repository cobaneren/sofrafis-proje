import React, { useId } from 'react';
import { ChevronDown } from 'lucide-react';

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
}

/**
 * Custom recessed Select dropdown (no raw browser arrow or default chrome)
 */
export function Select({ label, id, className = '', children, ...rest }: SelectProps) {
  const autoId = useId();
  const selectId = id ?? autoId;

  return (
    <div className="flex flex-col gap-1.5">
      {label ? (
        <label
          htmlFor={selectId}
          className="text-[15px] leading-[20px] font-normal text-[var(--text-secondary)]"
        >
          {label}
        </label>
      ) : null}
      <div className="relative">
        <select
          id={selectId}
          className={`surface-well focus-ring w-full h-[48px] rounded-[12px] pl-3.5 pr-9 text-[17px] leading-[22px] font-normal text-[var(--text-primary)] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${className}`}
          {...rest}
        >
          {children}
        </select>
        <ChevronDown
          className="pointer-events-none w-5 h-5 text-[var(--text-secondary)] absolute right-3 top-1/2 -translate-y-1/2"
          strokeWidth={1.75}
          aria-hidden="true"
        />
      </div>
    </div>
  );
}
