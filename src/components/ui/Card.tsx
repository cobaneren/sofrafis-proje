import React from 'react';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  padding?: 'sm' | 'md' | 'lg' | 'none';
}

export function Card({
  padding = 'md',
  className = '',
  children,
  ...rest
}: CardProps) {
  const paddings = {
    none: '',
    sm: 'p-4',
    md: 'p-4 sm:p-5',
    lg: 'p-5 sm:p-6',
  };

  return (
    <div
      className={`surface-group ${paddings[padding]} ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
}
