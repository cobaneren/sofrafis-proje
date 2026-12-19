import React, { useMemo, useState } from 'react';
import {
  Check,
  Plus,
  ReceiptText,
  Share2,
  ShoppingBag,
  Trash2,
} from 'lucide-react';
import type { PantryCategory, ShoppingListItem } from '../../types/app';
import {
  PANTRY_CATEGORY_LABELS,
  PANTRY_CATEGORY_ORDER,
  formatShoppingListForShare,
  inferPantryCategory,
  parseLocalPantryText,
} from '../../utils/pantry';
import { formatTry } from '../../utils/format';

interface ShoppingListTabProps {
  items: ShoppingListItem[];
  remainingBudgetTry: number;
  onAddItems: (
    items: Array<{
      name: string;
      amount: string;
      category: PantryCategory;
      estimatedPriceTry: number;
    }>
  ) => void;
  onToggleItem: (itemId: string) => void;
  onDeleteItem: (itemId: string) => void;
  onMoveCheckedToPantry: () => void;
  onClearChecked: () => void;
  onOpenReceiptScan: () => void;
  onAskChefWeeklyPlan: () => void;
  onNotify: (msg: string) => void;
}

/**
 * 2026 Spatial Alışveriş Listesi Tab:
 * - Clean quick-add capsule + circular checkboxes (min-h-[48px] rows)
 * - Uppercase 12px category headers + 0.5px hairline-divided inset cards
 * - Signature perforated JetBrains Mono thermal receipt summary with symmetric Fiş okut & Paylaş buttons
 */
export function ShoppingListTab({
  items,
  remainingBudgetTry,
  onAddItems,
  onToggleItem,
  onDeleteItem,
  onMoveCheckedToPantry,
  onClearChecked,
  onOpenReceiptScan,
  onAskChefWeeklyPlan,
  onNotify,
}: ShoppingListTabProps) {
  const [quickInput, setQuickInput] = useState('');

  const handleQuickAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = quickInput.trim();
    if (!trimmed) return;
    const parsed = parseLocalPantryText(trimmed);
    if (parsed.length === 0) return;
    onAddItems(
      parsed.map((d) => ({
        name: d.name,
        amount: d.qtyLabel,
        category: d.category,
        estimatedPriceTry: d.estimatedPriceTry,
      }))
    );
    setQuickInput('');
  };

  const checkedCount = useMemo(
    () => items.filter((i) => i.checked).length,
    [items]
  );

  const uncheckedCount = items.length - checkedCount;

  const estimatedTotalTry = useMemo(
    () =>
      items
        .filter((i) => !i.checked)
        .reduce((sum, i) => sum + Math.max(0, Math.round(i.estimatedPriceTry ?? 0)), 0),
    [items]
  );

  const grouped = useMemo(() => {
    const map = new Map<PantryCategory, ShoppingListItem[]>();
    for (const item of items) {
      const cat = item.category ?? inferPantryCategory(item.name);
      const arr = map.get(cat) ?? [];
      arr.push(item);
      map.set(cat, arr);
    }
    return PANTRY_CATEGORY_ORDER.filter((cat) => (map.get(cat)?.length ?? 0) > 0).map(
      (cat) => ({
        category: cat,
        label: PANTRY_CATEGORY_LABELS[cat],
        items: map.get(cat)!,
      })
    );
  }, [items]);

  const handleShare = async () => {
    const text = formatShoppingListForShare(items);
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        onNotify('Alışveriş listesi panoya kopyalandı.');
        return;
      }
    } catch {
      // Fallback below
    }
    onNotify('Liste metni paylaşıma hazır.');
  };

  const afterShopBudget = Math.round(remainingBudgetTry - estimatedTotalTry);

  return (
    <div data-testid="chef-liste-tab" className="flex flex-col gap-5 pt-1 pb-6">
      {/* Quick-Add Pill Row */}
      <form onSubmit={handleQuickAdd} className="flex items-center gap-2.5">
        <input
          type="text"
          data-testid="liste-quick-input"
          value={quickInput}
          onChange={(e) => setQuickInput(e.target.value)}
          placeholder="Ürün ekle (ör. 1 kg domates, yulaf)"
          aria-label="Alışveriş listesine ürün ekle"
          className="flex-1 min-w-0 h-[44px] rounded-full px-4 bg-[var(--bg-card)] border-[0.5px] border-black/[0.06] dark:border-white/[0.08] text-[15px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none focus:border-[var(--accent)]"
        />
        <button
          type="submit"
          data-testid="liste-quick-add-btn"
          disabled={!quickInput.trim()}
          aria-label="Listeye ekle"
          className="btn-primary-ios focus-ring w-[44px] h-[44px] rounded-full inline-flex items-center justify-center cursor-pointer shrink-0"
        >
          <Plus className="w-5 h-5" strokeWidth={2.3} />
        </button>
      </form>

      {/* Checked Action Bar */}
      {checkedCount > 0 ? (
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            data-testid="liste-bought-btn"
            onClick={onMoveCheckedToPantry}
            className="btn-primary-ios focus-ring flex-1 min-h-[48px] px-4 rounded-full text-[14px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <ShoppingBag className="w-[18px] h-[18px] shrink-0" strokeWidth={1.9} />
            <span className="truncate">Dolap&apos;a taşı ({checkedCount})</span>
          </button>
          <button
            type="button"
            data-testid="liste-clear-btn"
            onClick={onClearChecked}
            className="btn-secondary-ios focus-ring min-h-[48px] px-4 rounded-full text-[14px] font-semibold text-[var(--text-secondary)] cursor-pointer shrink-0"
          >
            Temizle
          </button>
        </div>
      ) : null}

      {/* Empty State or Grouped Checklist */}
      {items.length === 0 ? (
        <div
          data-testid="liste-empty-state"
          className="ios-card p-8 text-center flex flex-col items-center gap-4"
        >
          <ShoppingBag
            className="w-8 h-8 text-[var(--color-budget)]"
            strokeWidth={1.65}
            aria-hidden="true"
          />
          <p className="text-[15px] leading-[22px] text-[var(--text-secondary)] max-w-[300px]">
            Liste boş. Şef&apos;ten bir plan iste, eksikleri buraya ekleyeyim.
          </p>
          <button
            type="button"
            onClick={onAskChefWeeklyPlan}
            className="btn-primary-ios focus-ring min-h-[46px] px-5 rounded-full text-[14px] font-semibold cursor-pointer"
          >
            Bu hafta ne alayım?
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          {grouped.map((group) => (
            <section key={group.category} className="flex flex-col gap-2">
              <div className="flex items-center justify-between px-1.5">
                <h2 className="text-[12px] leading-[16px] font-semibold tracking-[0.04em] uppercase text-[var(--text-secondary)]">
                  {group.label}
                </h2>
                <span className="font-mono-receipt text-[12px] text-[var(--text-tertiary)] tabular-nums">
                  {group.items.length}
                </span>
              </div>

              <div className="ios-card-22 overflow-hidden divide-y-[0.5px] divide-[var(--separator)]">
                {group.items.map((item) => (
                  <div
                    key={item.id}
                    data-testid={`liste-item-${item.id}`}
                    className="min-h-[54px] pl-2.5 pr-1.5 py-1 flex items-center gap-1"
                  >
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={item.checked}
                      aria-label={`${item.name} işaretli`}
                      onClick={() => onToggleItem(item.id)}
                      className="focus-ring w-[44px] h-[44px] rounded-full flex items-center justify-center cursor-pointer shrink-0 active:scale-[0.97]"
                    >
                      <span
                        className={`w-[24px] h-[24px] rounded-full flex items-center justify-center transition-all ${
                          item.checked
                            ? 'bg-[var(--color-budget)] text-white'
                            : 'border-[1.5px] border-[var(--border-strong)] text-transparent'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5" strokeWidth={2.8} />
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onToggleItem(item.id)}
                      className="focus-ring flex-1 min-w-0 min-h-[48px] text-left py-2 flex items-center justify-between gap-3 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p
                          className={`text-[15px] leading-[20px] font-medium truncate ${
                            item.checked
                              ? 'line-through text-[var(--text-tertiary)]'
                              : 'text-[var(--text-primary)]'
                          }`}
                        >
                          {item.name}
                        </p>
                        {item.amount ? (
                          <p className="mt-0.5 font-mono-receipt text-[12px] leading-[16px] text-[var(--text-secondary)] truncate">
                            {item.amount}
                          </p>
                        ) : null}
                      </div>

                      {item.estimatedPriceTry && item.estimatedPriceTry > 0 ? (
                        <span className="font-mono-receipt text-[13px] font-medium text-[var(--text-secondary)] tabular-nums shrink-0">
                          ~{formatTry(item.estimatedPriceTry)}
                        </span>
                      ) : null}
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeleteItem(item.id)}
                      aria-label={`${item.name} sil`}
                      className="focus-ring w-[44px] h-[44px] rounded-full flex items-center justify-center text-[var(--text-tertiary)] hover:text-[var(--color-error)] cursor-pointer shrink-0 active:scale-[0.97]"
                    >
                      <Trash2 className="w-[17px] h-[17px]" strokeWidth={1.75} />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          ))}

          {/* Signature Perforated JetBrains Mono Thermal Receipt Card */}
          <div
            data-testid="liste-budget-summary"
            className="surface-receipt rounded-[24px] border-[0.5px] border-[var(--separator)] p-5 flex flex-col gap-3.5 tabular-nums"
          >
            <div className="flex items-center justify-between gap-2 text-[12px] font-mono-receipt tracking-wider text-[var(--text-secondary)] uppercase">
              <span>SofraFiş · Sepet Özeti</span>
              <span>{uncheckedCount} / {items.length} Kalem</span>
            </div>

            <div className="receipt-perforation pt-3 flex flex-col gap-2 font-mono-receipt text-[13.5px]">
              <div className="flex items-baseline">
                <span className="text-[var(--text-secondary)]">Tahmini sepet</span>
                <span className="receipt-leader" aria-hidden="true" />
                <span className="font-bold text-[var(--text-primary)]">
                  ~{formatTry(estimatedTotalTry)}
                </span>
              </div>

              <div className="flex items-baseline">
                <span className="text-[var(--text-secondary)]">Bütçeden kalan</span>
                <span className="receipt-leader" aria-hidden="true" />
                <span
                  className="font-bold"
                  style={{
                    color:
                      afterShopBudget < 0
                        ? 'var(--color-error)'
                        : 'var(--color-budget-text)',
                  }}
                >
                  {formatTry(Math.max(0, remainingBudgetTry))}
                  {estimatedTotalTry > 0
                    ? ` → ${afterShopBudget >= 0 ? formatTry(afterShopBudget) : 'Aşım'}`
                    : ''}
                </span>
              </div>
            </div>

            <div className="pt-3 border-t border-dashed border-[var(--separator)] grid grid-cols-2 gap-2.5">
              <button
                type="button"
                data-testid="liste-scan-receipt-btn"
                onClick={onOpenReceiptScan}
                className="btn-secondary-ios focus-ring min-h-[44px] px-3.5 rounded-full text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ReceiptText className="w-4 h-4 text-[var(--color-carb-text)]" strokeWidth={1.85} />
                <span>Fiş okut</span>
              </button>

              <button
                type="button"
                data-testid="liste-share-btn"
                onClick={() => void handleShare()}
                className="btn-secondary-ios focus-ring min-h-[44px] px-3.5 rounded-full text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Share2 className="w-4 h-4 text-[var(--accent-text)]" strokeWidth={1.85} />
                <span>Paylaş</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
