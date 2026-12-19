import type React from 'react';

/**
 * Sets tap coordinates on a `.glass-interactive` element so the press
 * highlight radiates from the exact finger/pointer position.
 */
export function handleGlassPointerDown<T extends HTMLElement>(
  e: React.PointerEvent<T>
): void {
  const el = e.currentTarget;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  const xPct = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
  const yPct = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
  el.style.setProperty('--press-x', `${xPct.toFixed(1)}%`);
  el.style.setProperty('--press-y', `${yPct.toFixed(1)}%`);
}
