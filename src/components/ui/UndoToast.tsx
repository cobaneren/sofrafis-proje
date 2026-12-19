import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Check, RotateCcw, X } from 'lucide-react';
import { handleGlassPointerDown } from '../../utils/liquidGlass';

export interface ToastItem {
  id: string;
  message: string;
  canUndo?: boolean;
}

interface UndoToastProps {
  toast: ToastItem | null;
  onUndo: () => void;
  onDismiss: () => void;
}

/**
 * Inverted High-Contrast Floating Toast (Dynamic Island inspired):
 * - Deep ink (#141416) on Light / Crisp chalk (#F5F5F7) on Dark, zero blur.
 * - Seated cleanly above the centered bottom Island Bar with >= 44px touch targets.
 */
export function UndoToast({ toast, onUndo, onDismiss }: UndoToastProps) {
  const reducedMotion = useReducedMotion();

  const tree = (
    <AnimatePresence>
      {toast ? (
        <motion.div
          key={toast.id}
          role="status"
          aria-live="polite"
          initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 14, scale: 0.96 }}
          animate={reducedMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
          exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.96 }}
          transition={{ type: 'spring', stiffness: 460, damping: 36 }}
          className="fixed inset-x-4 bottom-[calc(92px+env(safe-area-inset-bottom,0px))] lg:left-auto lg:right-6 lg:bottom-6 lg:max-w-[390px] z-[70] flex justify-center lg:justify-end pointer-events-none"
        >
          <div className="glass-toast pointer-events-auto w-full max-w-[374px] rounded-full pl-3.5 pr-1.5 py-1 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0 py-1.5">
              <span
                aria-hidden="true"
                className="w-5 h-5 rounded-full bg-[var(--accent)] text-white flex items-center justify-center shrink-0"
              >
                <Check className="w-3 h-3" strokeWidth={2.75} />
              </span>
              <span className="text-[14px] leading-[19px] font-medium truncate">
                {toast.message}
              </span>
            </div>

            <div className="flex items-center gap-0.5 shrink-0">
              {toast.canUndo ? (
                <button
                  type="button"
                  onPointerDown={handleGlassPointerDown}
                  onClick={onUndo}
                  className="focus-ring min-h-[44px] px-3 rounded-full inline-flex items-center gap-1.5 text-[14px] font-semibold cursor-pointer whitespace-nowrap active:scale-[0.95] transition-transform duration-100"
                  style={{ color: 'var(--toast-accent)' }}
                >
                  <RotateCcw className="w-3.5 h-3.5" strokeWidth={2.2} aria-hidden="true" />
                  <span>Geri al</span>
                </button>
              ) : null}
              <button
                type="button"
                onClick={onDismiss}
                aria-label="Bildirimi kapat"
                className="focus-ring min-h-[44px] min-w-[44px] rounded-full inline-flex items-center justify-center cursor-pointer active:scale-[0.95] transition-transform duration-100"
                style={{ color: 'var(--toast-fg-muted)' }}
              >
                <X className="w-[17px] h-[17px]" strokeWidth={2} aria-hidden="true" />
              </button>
            </div>
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );

  if (typeof document === 'undefined') return tree;
  return createPortal(tree, document.body);
}
