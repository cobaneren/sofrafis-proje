import { ChevronRight, X } from 'lucide-react';
import type { CoachInsight } from '../../../utils/coach';

/**
 * Quiet Open-Canvas Coach Line for Bugün:
 * - Zero enclosing box: a calm 2px left semantic rule anchors the single-line insight.
 */
export function OverviewCoachLine({
  insight,
  onOpen,
  onDismiss,
}: {
  insight: CoachInsight | null;
  onOpen: (insight: CoachInsight) => void;
  onDismiss?: (insightId: string) => void;
}) {
  if (!insight) return null;

  return (
    <div
      data-testid="overview-coach-line"
      className="flex items-center justify-between gap-1 pl-3.5 pr-0 min-h-[44px] border-l-2 border-[var(--accent)]"
    >
      <button
        type="button"
        onClick={() => onOpen(insight)}
        className="focus-ring flex-1 min-w-0 min-h-[44px] flex items-center justify-between gap-2 text-left text-[13px] leading-[18px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer active:scale-[0.985] transition-all duration-100"
      >
        <span className="truncate">{insight.shortSummary}</span>
        <ChevronRight
          className="w-4 h-4 shrink-0 text-[var(--text-tertiary)]"
          strokeWidth={1.9}
          aria-hidden="true"
        />
      </button>

      {onDismiss ? (
        <button
          type="button"
          data-testid="overview-coach-dismiss"
          onClick={() => onDismiss(insight.id)}
          aria-label="Koç notunu kapat"
          className="focus-ring w-[44px] h-[44px] rounded-full flex items-center justify-center text-[var(--text-tertiary)] hover:text-[var(--text-primary)] cursor-pointer shrink-0 active:scale-[0.94] transition-transform duration-100"
        >
          <X className="w-4 h-4" strokeWidth={1.9} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}

/**
 * Quiet Detail Page Coach Note:
 * - Placed at the bottom of a detail page after all content
 * - Renders nothing when there is no issue or insight is null/positive
 */
export function DetailCoachNote({
  insight,
  onAction,
}: {
  insight: CoachInsight | null;
  onAction: (insight: CoachInsight) => void;
}) {
  if (!insight || insight.type === 'positive') return null;

  return (
    <p
      data-testid={`detail-coach-note-${insight.screen}`}
      className="pt-2 px-1 text-[13px] leading-[18px] font-normal text-[var(--text-secondary)]"
    >
      <span>Koç notu: {insight.nextStep}</span>{' '}
      <button
        type="button"
        onClick={() => onAction(insight)}
        className="focus-ring inline min-h-[44px] font-semibold text-[var(--accent-text)] underline underline-offset-4 cursor-pointer"
      >
        {insight.actionLabel}
      </button>
    </p>
  );
}
