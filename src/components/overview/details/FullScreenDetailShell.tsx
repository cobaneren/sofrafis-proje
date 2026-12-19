import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import { ChevronLeft } from 'lucide-react';
import { lockBodyScroll } from '../../../utils/scrollLock';

interface FullScreenDetailShellProps {
  pageId: string;
  title: string;
  headerTitle?: string;
  backLabel?: string;
  dateLabel: string;
  heroValue: React.ReactNode;
  heroSubtitle?: React.ReactNode;
  rightAction?: React.ReactNode;
  bottomBar?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
}

/**
 * Full-Screen Detail Page Shell (Portaled to document.body at z-[50]):
 * - Always renders cleanly ABOVE AppShell header (z-20/z-30) and floating bottom dock (z-40)
 * - Always renders cleanly BELOW BottomSheet (z-[60]) and Toast (z-[70])
 * - Sticky opaque header: left "‹ Bugün" (44px+ hit target), centered title, right contextual action
 * - Supports left-edge swipe right (>84px) and Escape key to close
 */
export function FullScreenDetailShell({
  pageId,
  title,
  headerTitle,
  backLabel = 'Bugün',
  dateLabel,
  heroValue,
  heroSubtitle,
  rightAction,
  bottomBar,
  onClose,
  children,
}: FullScreenDetailShellProps) {
  const swipeStartRef = useRef<{ x: number; y: number; t: number; active: boolean } | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const unlock = lockBodyScroll();
    window.dispatchEvent(new Event('sofrafis:dismiss-toast'));

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      unlock();
      window.removeEventListener('keydown', onKeyDown);
      window.dispatchEvent(new Event('sofrafis:dismiss-toast'));
    };
  }, []);

  const resetPanelTransform = (animate: boolean) => {
    const el = panelRef.current;
    if (!el) return;
    el.style.transition = animate ? 'transform 180ms cubic-bezier(0.16, 1, 0.3, 1)' : '';
    el.style.transform = '';
    if (animate) {
      window.setTimeout(() => {
        if (panelRef.current === el) {
          el.style.transition = '';
        }
      }, 200);
    }
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const touch = e.touches[0];
    if (!touch) return;
    // Trigger swipe-back when gesture starts near left screen edge (<= 48px)
    if (touch.clientX <= 48) {
      swipeStartRef.current = { x: touch.clientX, y: touch.clientY, t: performance.now(), active: false };
    } else {
      swipeStartRef.current = null;
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = swipeStartRef.current;
    const touch = e.touches[0];
    if (!start || !touch) return;
    const dx = touch.clientX - start.x;
    const dy = Math.abs(touch.clientY - start.y);
    if (!start.active) {
      if (dy > 48 && dy > dx) {
        swipeStartRef.current = null;
        resetPanelTransform(false);
        return;
      }
      if (dx > 8 && dx > dy) {
        start.active = true;
      }
    }
    if (start.active && panelRef.current) {
      panelRef.current.style.transition = 'none';
      panelRef.current.style.transform = `translate3d(${Math.max(0, dx)}px, 0, 0)`;
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    if (!start) return;
    const touch = e.changedTouches[0];
    if (!touch) {
      resetPanelTransform(true);
      return;
    }
    const dx = touch.clientX - start.x;
    const dy = Math.abs(touch.clientY - start.y);
    const dtSec = Math.max(0.016, (performance.now() - start.t) / 1000);
    const velocityX = dx / dtSec;
    if ((dx > 96 || (velocityX > 380 && dx > 36)) && dy < 84) {
      onCloseRef.current();
    } else {
      resetPanelTransform(true);
    }
  };

  const handleTouchCancel = () => {
    swipeStartRef.current = null;
    resetPanelTransform(true);
  };

  const content = (
    <motion.div
      ref={panelRef}
      initial={{ opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 14 }}
      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-testid={`detail-page-${pageId}`}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchCancel}
      className="fixed inset-0 z-[50] bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col overflow-hidden will-change-transform"
    >
      {/* Crisp Near-Opaque Sticky Top Bar (zero backdrop-blur) */}
      <header className="sticky top-0 z-20 bg-[var(--bg-canvas)] border-b-[0.5px] border-black/[0.07] dark:border-white/[0.08] pt-safe shrink-0">
        <div className="max-w-[720px] mx-auto min-h-[56px] px-4 sm:px-5 flex items-center justify-between gap-3">
          <div className="flex items-center justify-start shrink-0">
            <button
              type="button"
              data-testid="detail-back-btn"
              onClick={() => onCloseRef.current()}
              className="pressable focus-ring min-h-[44px] px-2 -ml-1 rounded-[12px] inline-flex items-center gap-0.5 text-[16px] font-medium text-[var(--accent-text)] cursor-pointer whitespace-nowrap"
            >
              <ChevronLeft className="w-5 h-5" strokeWidth={2.2} aria-hidden="true" />
              <span>{backLabel}</span>
            </button>
          </div>

          <div className="flex-1 flex items-center justify-center min-w-0 px-1">
            <span className="font-display text-[16px] leading-[20px] font-semibold text-[var(--text-primary)] truncate">
              {headerTitle ?? title}
            </span>
          </div>

          <div className="flex items-center justify-end shrink-0 min-w-[24px]">
            {rightAction ?? null}
          </div>
        </div>
      </header>

      {/* Scrollable Page Content */}
      <div className="relative flex-1 overflow-y-auto overscroll-contain">
        <div
          className={`relative z-[1] max-w-[720px] mx-auto px-4 sm:px-5 pt-5 flex flex-col gap-5 ${
            bottomBar ? 'pb-28' : 'pb-12 pb-safe'
          }`}
        >
          {/* Unified Page Header: 13px date eyebrow -> 34px Large Title -> Primary metric */}
          <div className="flex flex-col gap-1">
            <p className="text-[13px] leading-[18px] font-medium text-[var(--text-secondary)]">
              {dateLabel}
            </p>
            <h1 className="text-large-title text-[var(--text-primary)]">
              {title}
            </h1>
            <div className="mt-2 flex flex-col gap-1">
              <div className="font-display text-[36px] leading-[40px] font-bold tracking-[-0.03em] text-[var(--text-primary)] tabular-nums">
                {heroValue}
              </div>
              {heroSubtitle ? (
                <div className="text-[14px] leading-[19px] text-[var(--text-secondary)] tabular-nums">
                  {heroSubtitle}
                </div>
              ) : null}
            </div>
          </div>

          {children}
        </div>
      </div>

      {/* Optional Fixed Bottom Action Bar (near-opaque, zero blur) */}
      {bottomBar ? (
        <div className="shrink-0 bg-[var(--bg-canvas)] border-t border-[var(--separator)] pb-safe">
          <div className="max-w-[720px] mx-auto px-4 sm:px-5 py-3">{bottomBar}</div>
        </div>
      ) : null}
    </motion.div>
  );

  if (typeof document === 'undefined') return content;
  return createPortal(content, document.body);
}
