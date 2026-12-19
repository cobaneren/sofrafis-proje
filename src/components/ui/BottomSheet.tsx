import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  animate,
  motion,
  useDragControls,
  useMotionValue,
  useReducedMotion,
  useTransform,
  type PanInfo,
} from 'motion/react';
import { X } from 'lucide-react';
import { triggerFeedback } from '../../utils/feedback';
import { lockBodyScroll } from '../../utils/scrollLock';

export interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * Opaque Native BottomSheet (Portaled to document.body at z-[60]):
 * - Solid elevated surface (#FFFFFF light / #18181B dark), ZERO backdrop-filter
 * - Animates ONLY translateY on panel and opacity on scrim
 * - Velocity-coupled swipe-to-dismiss with critically damped spring physics
 */
export function BottomSheet({
  open,
  onClose,
  title,
  subtitle,
  footer,
  children,
}: BottomSheetProps) {
  const dragControls = useDragControls();
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const scrollBodyRef = useRef<HTMLDivElement | null>(null);
  const bodyTouchStartYRef = useRef<number | null>(null);
  const backdropPointerDownRef = useRef(false);
  const closingRef = useRef(false);
  const prevOpenRef = useRef(false);
  const activeAnimRef = useRef<{ stop: () => void } | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const reducedMotion = useReducedMotion();
  const [rendered, setRendered] = useState(open);

  const y = useMotionValue(700);
  const scrimOpacity = useTransform(y, [0, 320, 620], [1, 0.35, 0]);

  const stopActiveAnim = useCallback(() => {
    if (activeAnimRef.current) {
      activeAnimRef.current.stop();
      activeAnimRef.current = null;
    }
  }, []);

  const dismissSmoothly = useCallback(
    (initialVelocity = 0) => {
      if (closingRef.current) return;
      closingRef.current = true;
      stopActiveAnim();
      triggerFeedback('sheet_close');

      const sheetHeight = Math.max(
        340,
        sheetRef.current?.getBoundingClientRect().height || 480
      );
      const targetY = sheetHeight + 96;

      if (reducedMotion) {
        y.set(targetY);
        activeAnimRef.current = null;
        setRendered(false);
        onCloseRef.current();
        return;
      }

      activeAnimRef.current = animate(y, targetY, {
        type: 'spring',
        stiffness: 420,
        damping: 38,
        velocity: Math.max(initialVelocity, 220),
        restDelta: 2.5,
        restSpeed: 12,
        onComplete: () => {
          activeAnimRef.current = null;
          setRendered(false);
          onCloseRef.current();
        },
      });
    },
    [reducedMotion, stopActiveAnim, y]
  );

  useEffect(() => {
    const wasOpen = prevOpenRef.current;
    prevOpenRef.current = open;

    if (open && !wasOpen) {
      closingRef.current = false;
      setRendered(true);
      stopActiveAnim();
      triggerFeedback('sheet_open');

      if (reducedMotion) {
        y.set(0);
        return undefined;
      }

      y.set(600);
      const frame = window.requestAnimationFrame(() => {
        activeAnimRef.current = animate(y, 0, {
          type: 'spring',
          stiffness: 420,
          damping: 36,
          mass: 0.9,
        });
      });

      return () => window.cancelAnimationFrame(frame);
    }

    if (!open && wasOpen && !closingRef.current) {
      closingRef.current = true;
      stopActiveAnim();
      const sheetHeight = Math.max(
        340,
        sheetRef.current?.getBoundingClientRect().height || 480
      );
      if (reducedMotion) {
        y.set(sheetHeight + 96);
        setRendered(false);
        return undefined;
      }
      activeAnimRef.current = animate(y, sheetHeight + 96, {
        type: 'spring',
        stiffness: 420,
        damping: 38,
        restDelta: 3,
        onComplete: () => {
          activeAnimRef.current = null;
          setRendered(false);
        },
      });
    }

    return undefined;
  }, [open, reducedMotion, stopActiveAnim, y]);

  useEffect(() => {
    if (!rendered) return undefined;
    const unlock = lockBodyScroll();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismissSmoothly(0);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      unlock();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [rendered, dismissSmoothly]);

  useEffect(() => () => stopActiveAnim(), [stopActiveAnim]);

  const handleDragEnd = (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (closingRef.current) return;
    const sheetHeight = Math.max(
      320,
      sheetRef.current?.getBoundingClientRect().height || 460
    );
    const currentY = Math.max(0, y.get());
    const velocityY = info.velocity.y;
    const projectedY = currentY + velocityY * 0.28;
    const shouldDismiss =
      (velocityY > 420 && currentY > 24) ||
      projectedY > Math.min(220, sheetHeight * 0.38) ||
      currentY > sheetHeight * 0.44;

    if (shouldDismiss) {
      dismissSmoothly(Math.max(velocityY, 180));
    } else {
      activeAnimRef.current = animate(y, 0, {
        type: 'spring',
        stiffness: 420,
        damping: 36,
        mass: 0.9,
        velocity: velocityY,
      });
    }
  };

  const handleBodyPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const scroller = scrollBodyRef.current;
    if (!scroller || scroller.scrollTop > 2) {
      bodyTouchStartYRef.current = null;
      return;
    }
    const target = e.target as HTMLElement | null;
    if (target?.closest('input, textarea, select, [data-no-sheet-drag]')) {
      bodyTouchStartYRef.current = null;
      return;
    }
    bodyTouchStartYRef.current = e.clientY;
  };

  const handleBodyPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (bodyTouchStartYRef.current === null) return;
    const scroller = scrollBodyRef.current;
    if (!scroller || scroller.scrollTop > 2) {
      bodyTouchStartYRef.current = null;
      return;
    }
    const deltaY = e.clientY - bodyTouchStartYRef.current;
    if (deltaY > 10) {
      bodyTouchStartYRef.current = null;
      dragControls.start(e);
    } else if (deltaY < -8) {
      bodyTouchStartYRef.current = null;
    }
  };

  if (!rendered) return null;

  const content = (
    <div
      className="fixed inset-0 z-[60] flex items-end lg:items-center justify-center"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <motion.div
        aria-hidden="true"
        style={{ opacity: scrimOpacity }}
        className="fixed inset-0 bg-black/50"
        onPointerDown={() => {
          backdropPointerDownRef.current = true;
        }}
        onClick={() => {
          const shouldClose = backdropPointerDownRef.current;
          backdropPointerDownRef.current = false;
          if (shouldClose) dismissSmoothly(0);
        }}
      />

      <motion.div
        ref={sheetRef}
        style={{ y }}
        drag="y"
        dragListener={false}
        dragControls={dragControls}
        dragDirectionLock
        dragConstraints={{ top: 0, bottom: 900 }}
        dragElastic={{ top: 0.1, bottom: 0.85 }}
        dragMomentum={false}
        onDragStart={stopActiveAnim}
        onDragEnd={handleDragEnd}
        className="relative z-10 w-full max-w-[520px] max-h-[90dvh] flex flex-col rounded-t-[30px] lg:rounded-[28px] bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-[0_-16px_48px_rgba(0,0,0,0.22)] border-t-[0.5px] border-[rgba(255,255,255,0.6)] dark:border-[rgba(255,255,255,0.09)] lg:border-[0.5px] overflow-hidden will-change-transform"
      >
        <div
          onPointerDown={(e) => {
            const target = e.target as HTMLElement | null;
            if (target?.closest('button, a, input, textarea, select')) return;
            dragControls.start(e);
          }}
          className="shrink-0 touch-none select-none cursor-grab active:cursor-grabbing"
        >
          <div className="flex justify-center pt-2.5 pb-1.5" aria-hidden="true">
            <div className="w-9 h-[4px] rounded-full bg-[var(--separator-strong)]" />
          </div>

          <div className="flex items-start justify-between gap-3 px-5 pt-1 pb-3.5 border-b-[0.5px] border-[var(--separator)]">
            <div className="min-w-0">
              <h2 className="font-display text-[22px] leading-[26px] font-bold tracking-[-0.025em] text-[var(--text-primary)] truncate">
                {title}
              </h2>
              {subtitle ? (
                <p className="text-[13px] leading-[18px] text-[var(--text-secondary)] mt-0.5 truncate">
                  {subtitle}
                </p>
              ) : null}
            </div>
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => dismissSmoothly(0)}
              aria-label="Paneli kapat"
              className="focus-ring min-h-[44px] min-w-[44px] -mr-2 -mt-1 rounded-full flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer shrink-0 active:scale-[0.95] transition-transform duration-100"
            >
              <span className="w-8 h-8 rounded-full bg-[var(--bg-well)] shadow-[inset_0_1px_0_rgba(255,255,255,0.5)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] flex items-center justify-center">
                <X className="w-[17px] h-[17px]" strokeWidth={2.1} aria-hidden="true" />
              </span>
            </button>
          </div>
        </div>

        <div
          ref={scrollBodyRef}
          onPointerDown={handleBodyPointerDown}
          onPointerMove={handleBodyPointerMove}
          onPointerUp={() => {
            bodyTouchStartYRef.current = null;
          }}
          onPointerCancel={() => {
            bodyTouchStartYRef.current = null;
          }}
          className="flex-1 overflow-y-auto px-5 py-4 overscroll-contain"
        >
          {children}
        </div>

        {footer ? (
          <div className="shrink-0 px-5 py-3 pb-safe border-t-[0.5px] border-[var(--separator)] bg-[var(--bg-elevated)]">
            {footer}
          </div>
        ) : null}
      </motion.div>
    </div>
  );

  if (typeof document === 'undefined') return content;
  return createPortal(content, document.body);
}
