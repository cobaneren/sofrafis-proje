import { useId, useMemo } from 'react';
import { Receipt, Trash2 } from 'lucide-react';
import type { ReceiptLineItem } from '../../types/app';
import { formatInt, formatTry } from '../../utils/format';

export interface ReceiptCardProps {
  title: string;
  subtitle?: string;
  dateLabel?: string;
  items: ReceiptLineItem[];
  totalLabel?: string;
  totalTry: number;
  totalCalories?: number;
  footnote?: string;
  animateLines?: boolean;
  printing?: boolean;
  inCard?: boolean;
  onDelete?: () => void;
  className?: string;
}

/**
 * Signature Turkish thermal market receipt ("Fiş") component:
 * - Authentic subtle paper fiber grain + cast shadow hugging every serrated zigzag tooth
 * - Optional thermal printer slot & scanning head while AI runs
 * - Dotted leader lines aligning item names to right-aligned tabular-nums prices
 * - Semicircular side perforation tear line above Total
 * - Minimalist thermal vector barcode + serrated bottom edge
 */
export function ReceiptCard({
  title,
  subtitle,
  dateLabel,
  items,
  totalLabel = 'Toplam',
  totalTry,
  totalCalories,
  footnote,
  animateLines = false,
  printing = false,
  inCard = false,
  onDelete,
  className = '',
}: ReceiptCardProps) {
  const patternId = useId();

  // Deterministic quiet receipt barcode bars from title + total
  const barcodeBars = useMemo(() => {
    const seed =
      title.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0) +
      Math.round(totalTry) * 7 +
      items.length * 13;
    const bars: Array<{ x: number; w: number }> = [];
    let x = 0;
    for (let i = 0; i < 34; i++) {
      const bit = (seed * (i + 3) + i * 17) % 5;
      const w = bit === 0 ? 2.6 : bit === 1 || bit === 2 ? 1.5 : 0.9;
      bars.push({ x, w });
      x += w + (bit % 2 === 0 ? 1.8 : 1.1);
    }
    return { bars, totalWidth: x };
  }, [title, totalTry, items.length]);

  const receiptCode = useMemo(() => {
    const hash =
      (title.split('').reduce((acc, ch) => acc + ch.charCodeAt(0) * 3, 100) +
        Math.round(totalTry)) %
      9000;
    return `SF-${1000 + hash}`;
  }, [title, totalTry]);

  return (
    <div
      className={`surface-receipt-wrapper relative ${inCard ? 'receipt-in-card' : 'hover:-translate-y-0.5'} ${className}`}
    >
      {/* Thermal Printer Slot (shown while printing) */}
      {printing ? (
        <div
          aria-hidden="true"
          className="mx-3 h-3 rounded-full bg-[var(--text-primary)]/15 dark:bg-black/45 border border-[var(--border-line)] relative overflow-hidden mb-[-6px] z-10"
        >
          <div className="printhead-bar absolute inset-y-0 w-1/3 bg-[var(--color-protein)]/65 rounded-full" />
        </div>
      ) : null}

      <div
        className={`surface-receipt overflow-hidden rounded-t-[14px] border border-b-0 border-[var(--border-line)] px-4 pt-4 pb-4 sm:px-5 sm:pt-5 ${
          animateLines ? 'receipt-feed-animate' : ''
        }`}
      >
        {/* Receipt header */}
        <div className="relative flex items-start justify-between gap-3 pb-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <Receipt className="w-5 h-5 text-[var(--accent-text)] shrink-0" strokeWidth={1.9} aria-hidden="true" />
            <div className="min-w-0">
              <h3 className="font-display text-[17px] leading-[22px] font-bold text-[var(--text-primary)] truncate">
                {title}
              </h3>
              {subtitle ? (
                <p className="text-[13px] leading-[18px] font-normal text-[var(--text-secondary)] truncate">
                  {subtitle}
                </p>
              ) : null}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {dateLabel ? (
              <span className="text-[13px] leading-[18px] font-normal text-[var(--text-secondary)] whitespace-nowrap tabular-nums">
                {dateLabel}
              </span>
            ) : null}
            {onDelete ? (
              <button
                type="button"
                onClick={onDelete}
                aria-label={`${title} fişini sil`}
                className="pressable focus-ring min-h-[44px] min-w-[44px] -mr-2 rounded-[12px] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--color-error)] cursor-pointer"
              >
                <Trash2 className="w-5 h-5" strokeWidth={1.75} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>

        {/* Fine dashed thermal header rule */}
        <div className="relative border-t border-dashed border-[var(--border-line)]" />

        {/* Line items (or thermal printing skeleton lines) */}
        {printing ? (
          <div className="relative py-4 space-y-3" aria-label="Fiş satır satır basılıyor" aria-busy="true">
            {[0, 1, 2].map((row) => (
              <div
                key={row}
                style={{ animationDelay: `${row * 160}ms` }}
                className="receipt-line-animate flex items-center gap-2"
              >
                <div
                  className="h-3.5 rounded-full skeleton-block"
                  style={{ width: row === 0 ? '48%' : row === 1 ? '62%' : '40%' }}
                />
                <span className="receipt-leader" aria-hidden="true" />
                <div className="h-3.5 w-12 rounded-full skeleton-block shrink-0" />
              </div>
            ))}
          </div>
        ) : (
          <ul className="relative py-3.5 space-y-2.5" aria-label="Fiş kalemleri">
            {items.map((item, idx) => (
              <li
                key={`${item.name}-${idx}`}
                style={animateLines ? { animationDelay: `${idx * 85}ms` } : undefined}
                className={`flex items-baseline text-[15px] leading-[20px] ${
                  animateLines ? 'receipt-line-animate' : ''
                }`}
              >
                <span className="text-[var(--text-primary)] font-normal truncate max-w-[64%]">
                  {item.name}
                  {item.qtyLabel ? (
                    <span className="text-[13px] leading-[18px] font-normal text-[var(--text-secondary)] ml-1.5">
                      {item.qtyLabel}
                    </span>
                  ) : null}
                </span>
                <span className="receipt-leader" aria-hidden="true" />
                <span className="font-mono-receipt tabular-nums font-semibold text-[14px] text-[var(--text-primary)] whitespace-nowrap shrink-0">
                  {formatTry(item.priceTry)}
                </span>
              </li>
            ))}
          </ul>
        )}

        {/* Perforation tear line */}
        <div className="receipt-perforation pt-3.5 mt-1 flex items-baseline justify-between gap-3">
          <div className="flex flex-col">
            <span className="text-[13px] leading-[18px] font-semibold text-[var(--text-secondary)]">
              {totalLabel}
            </span>
            {typeof totalCalories === 'number' && totalCalories > 0 ? (
              <span className="text-[13px] leading-[18px] font-normal text-[var(--text-secondary)] tabular-nums">
                {formatInt(totalCalories)} kcal
              </span>
            ) : null}
          </div>
          {printing ? (
            <div className="h-6 w-20 rounded-full skeleton-block" />
          ) : (
            <span className="font-display text-[24px] leading-[28px] font-extrabold text-[var(--text-primary)] tabular-nums tracking-tight">
              {formatTry(totalTry)}
            </span>
          )}
        </div>

        {footnote ? (
          <p className="relative mt-2.5 text-[13px] leading-[18px] font-normal text-[var(--text-secondary)]">
            {footnote}
          </p>
        ) : null}

        {/* Minimalist thermal receipt barcode footer */}
        {!printing ? (
          <div
            aria-hidden="true"
            className="relative mt-3.5 pt-2.5 border-t border-dotted border-[var(--border-line)] flex items-center justify-between gap-3 opacity-55"
          >
            <svg
              viewBox={`0 0 ${barcodeBars.totalWidth} 16`}
              className="h-3.5 w-[104px] text-[var(--text-primary)]"
              preserveAspectRatio="none"
            >
              {barcodeBars.bars.map((b, idx) => (
                <rect key={idx} x={b.x} y={0} width={b.w} height={16} fill="currentColor" />
              ))}
            </svg>
            <span className="font-mono-receipt text-[12px] leading-[16px] font-medium text-[var(--text-secondary)] tabular-nums">
              {receiptCode}
            </span>
          </div>
        ) : null}
      </div>

      {/* Serrated zigzag bottom edge */}
      <svg
        aria-hidden="true"
        className="block w-full h-[12px]"
        preserveAspectRatio="none"
        viewBox="0 0 320 12"
      >
        <defs>
          <pattern id={patternId} width="16" height="12" patternUnits="userSpaceOnUse">
            <path d="M0 0 L16 0 L16 2 L8 10.5 L0 2 Z" fill="var(--bg-receipt)" />
            <path
              d="M0 2 L8 10.5 L16 2"
              fill="none"
              stroke="var(--border-line)"
              strokeWidth="1.25"
              strokeLinejoin="miter"
            />
          </pattern>
        </defs>
        <rect x="0" y="0" width="320" height="12" fill={`url(#${patternId})`} />
      </svg>
    </div>
  );
}
