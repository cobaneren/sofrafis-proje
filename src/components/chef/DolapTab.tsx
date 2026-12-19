import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Camera,
  Check,
  ChefHat,
  Clock,
  PenLine,
  Plus,
  ReceiptText,
  ScanBarcode,
  Search,
  ShoppingBasket,
  Trash2,
  X,
} from 'lucide-react';
import type { PantryCategory, PantryItem } from '../../types/app';
import {
  PANTRY_CATEGORY_LABELS,
  PANTRY_CATEGORY_ORDER,
  estimatePantryProteinEfficiency,
  estimatePantryShelfLife,
  inferPantryCategory,
} from '../../utils/pantry';
import { toLocalDateKey } from '../../utils/date';
import { PANTRY_CATEGORY_META } from './categoryMeta';
import type { PantryScanMode } from './PantryScanSheet';

interface DolapTabProps {
  pantryItems: PantryItem[];
  todayKey?: string;
  onCookWithPantry: () => void;
  onCookWithSpecificItems?: (items: string[]) => void;
  onOpenScan: (mode: PantryScanMode) => void;
  onUpdateItem: (item: PantryItem) => void;
  onDeleteItem: (itemId: string) => void;
  onFinishAndListItem?: (item: PantryItem) => void;
}

const ADD_MODES: Array<{
  mode: PantryScanMode;
  label: string;
  hint: string;
  color: string;
  icon: typeof PenLine;
}> = [
  {
    mode: 'text',
    label: 'Yaz / Sesle',
    hint: 'Malzeme yaz, ayırsın',
    color: 'var(--accent-text)',
    icon: PenLine,
  },
  {
    mode: 'photo',
    label: 'Fotoğraf',
    hint: 'Dolap ya da poşet',
    color: 'var(--color-budget-text)',
    icon: Camera,
  },
  {
    mode: 'barcode',
    label: 'Barkod',
    hint: 'Ambalajlı ürün',
    color: 'var(--accent-text)',
    icon: ScanBarcode,
  },
  {
    mode: 'receipt',
    label: 'Fiş okut',
    hint: 'Dolap + bütçe',
    color: 'var(--color-carb-text)',
    icon: ReceiptText,
  },
];

function PantryRow({
  item,
  todayKey,
  onUpdate,
  onDelete,
  onFinishAndList,
}: {
  item: PantryItem;
  todayKey: string;
  onUpdate: (item: PantryItem) => void;
  onDelete: (id: string) => void;
  onFinishAndList?: (item: PantryItem) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [swipedOpen, setSwipedOpen] = useState(false);
  const [qtyDraft, setQtyDraft] = useState(item.qtyLabel);
  const [catDraft, setCatDraft] = useState<PantryCategory>(
    item.category ?? inferPantryCategory(item.name)
  );
  const [dragging, setDragging] = useState(false);

  const shelf = useMemo(
    () => estimatePantryShelfLife(item, todayKey),
    [item, todayKey]
  );
  const proteinEff = useMemo(() => estimatePantryProteinEfficiency(item), [item]);

  const handleSave = () => {
    onUpdate({
      ...item,
      qtyLabel: qtyDraft.trim() || item.qtyLabel,
      category: catDraft,
    });
    setEditing(false);
  };

  if (editing) {
    return (
      <div
        data-testid={`pantry-edit-row-${item.id}`}
        className="px-4 py-4 flex flex-col gap-3 bg-[var(--bg-well)]/50"
      >
        <div className="flex items-center justify-between gap-3">
          <span className="text-[15px] font-semibold text-[var(--text-primary)] truncate">
            {item.name}
          </span>
          <button
            type="button"
            onClick={() => setEditing(false)}
            aria-label="Düzenlemeyi kapat"
            className="focus-ring w-[44px] h-[44px] -mr-2 rounded-full flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer active:scale-[0.97]"
          >
            <X className="w-[18px] h-[18px]" strokeWidth={2} />
          </button>
        </div>

        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5">
          <input
            type="text"
            value={qtyDraft}
            onChange={(e) => setQtyDraft(e.target.value)}
            placeholder="Miktar (ör. 500 g)"
            aria-label="Miktarı düzenle"
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSave();
            }}
            className="w-[128px] h-[44px] rounded-[12px] px-3.5 bg-[var(--bg-card)] border-[0.5px] border-[var(--separator)] font-mono-receipt text-[14px] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
          />
          <select
            value={catDraft}
            onChange={(e) => setCatDraft(e.target.value as PantryCategory)}
            aria-label="Kategoriyi düzenle"
            className="flex-1 min-w-[130px] h-[44px] rounded-[12px] px-3 bg-[var(--bg-card)] border-[0.5px] border-[var(--separator)] text-[14px] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
          >
            {PANTRY_CATEGORY_ORDER.map((cat) => (
              <option key={cat} value={cat}>
                {PANTRY_CATEGORY_LABELS[cat]}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleSave}
            aria-label="Kaydet"
            className="focus-ring h-[44px] px-4 rounded-full bg-[var(--accent)] text-white text-[14px] font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 active:scale-[0.97] transition-transform duration-100"
          >
            <Check className="w-4 h-4" strokeWidth={2.3} />
            <span>Kaydet</span>
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 pt-2 border-t-[0.5px] border-[var(--separator)]">
          {onFinishAndList ? (
            <button
              type="button"
              data-testid={`pantry-edit-restock-btn-${item.id}`}
              onClick={() => {
                setEditing(false);
                onFinishAndList(item);
              }}
              className="focus-ring min-h-[44px] px-3.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer active:scale-[0.97]"
            >
              <ShoppingBasket className="w-4 h-4" strokeWidth={1.9} />
              <span>Bitti + Listele</span>
            </button>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={() => {
              setEditing(false);
              onDelete(item.id);
            }}
            className="focus-ring min-h-[44px] px-3.5 rounded-full text-[var(--color-error)] text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer active:scale-[0.97]"
          >
            <Trash2 className="w-4 h-4" strokeWidth={1.9} />
            <span>Sil</span>
          </button>
        </div>
      </div>
    );
  }

  const swipeRevealWidth = onFinishAndList ? 172 : 86;

  return (
    <div className="relative overflow-hidden">
      {/* Revealed Swipe Actions */}
      <div
        className={`absolute inset-y-0 right-0 flex items-stretch transition-opacity duration-150 ${
          onFinishAndList ? 'w-[172px]' : 'w-[86px]'
        } ${swipedOpen || dragging ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
      >
        {onFinishAndList ? (
          <button
            type="button"
            data-testid={`pantry-swipe-restock-btn-${item.id}`}
            onClick={() => {
              setSwipedOpen(false);
              onFinishAndList(item);
            }}
            aria-label={`${item.name} bitti, listeye ekle`}
            className="w-[96px] h-full px-2 flex flex-col items-center justify-center gap-1 bg-[var(--accent)] text-white cursor-pointer"
          >
            <ShoppingBasket className="w-4 h-4" strokeWidth={2} />
            <span className="text-[12px] leading-[12px] font-semibold whitespace-nowrap">
              Listele
            </span>
          </button>
        ) : null}
        <button
          type="button"
          data-testid={`pantry-delete-btn-${item.id}`}
          onClick={() => onDelete(item.id)}
          aria-label={`${item.name} sil`}
          className="flex-1 h-full flex flex-col items-center justify-center gap-1 bg-[var(--color-error)] text-white cursor-pointer"
        >
          <Trash2 className="w-4 h-4" strokeWidth={2} />
          <span className="text-[12px] leading-[12px] font-semibold">Sil</span>
        </button>
      </div>

      <motion.div
        drag="x"
        dragDirectionLock
        dragConstraints={{ left: -swipeRevealWidth, right: 0 }}
        dragElastic={0.08}
        animate={{ x: swipedOpen ? -swipeRevealWidth : 0 }}
        transition={{ type: 'spring', stiffness: 420, damping: 36, mass: 0.9 }}
        onDragStart={() => setDragging(true)}
        onDragEnd={(_e, info) => {
          setDragging(false);
          setSwipedOpen(info.offset.x < -36);
        }}
        style={{ touchAction: 'pan-y' }}
        className="relative bg-[var(--bg-card)] flex items-center justify-between gap-2 pl-4 pr-1.5 min-h-[60px]"
      >
        <button
          type="button"
          data-testid={`pantry-row-${item.id}`}
          onClick={() => {
            if (swipedOpen) {
              setSwipedOpen(false);
              return;
            }
            setQtyDraft(item.qtyLabel);
            setCatDraft(item.category ?? inferPantryCategory(item.name));
            setEditing(true);
          }}
          className="focus-ring flex-1 min-w-0 min-h-[52px] py-3.5 flex items-center justify-between gap-3 text-left cursor-pointer active:scale-[0.99] transition-transform duration-100"
        >
          <div className="min-w-0 flex flex-col gap-0.5">
            <span className="text-[15px] leading-[20px] font-semibold text-[var(--text-primary)] truncate">
              {item.name}
            </span>
            {(shelf.status !== 'taze' || proteinEff) ? (
              <div className="flex items-center gap-2 flex-wrap">
                {shelf.status !== 'taze' ? (
                  <span
                    className="text-[12px] leading-[15px] font-medium tabular-nums"
                    style={{
                      color:
                        shelf.status === 'tuketilmeli'
                          ? 'var(--color-error)'
                          : 'var(--color-carb-text)',
                    }}
                  >
                    {shelf.label}
                  </span>
                ) : null}
                {proteinEff ? (
                  <span
                    className="font-mono-receipt text-[12px] leading-[15px] font-medium tabular-nums"
                    style={{
                      color:
                        proteinEff.tier === 'cok_iyi' || proteinEff.tier === 'iyi'
                          ? 'var(--color-budget-text)'
                          : proteinEff.tier === 'yuksek'
                            ? 'var(--color-carb-text)'
                            : 'var(--text-secondary)',
                    }}
                  >
                    {proteinEff.label}
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>
          {item.qtyLabel ? (
            <span className="font-mono-receipt text-[13px] leading-[18px] font-medium text-[var(--text-secondary)] shrink-0 tabular-nums">
              {item.qtyLabel}
            </span>
          ) : null}
        </button>

        <div className="flex items-center shrink-0">
          {onFinishAndList ? (
            <button
              type="button"
              data-testid={`pantry-restock-btn-${item.id}`}
              onClick={() => onFinishAndList(item)}
              title="Bitti → Listeye ekle"
              aria-label={`${item.name} bitti, listeye ekle`}
              className="focus-ring w-[44px] h-[44px] rounded-full flex items-center justify-center text-[var(--accent-text)] cursor-pointer shrink-0 active:scale-[0.97] transition-transform duration-100"
            >
              <ShoppingBasket className="w-[18px] h-[18px]" strokeWidth={1.85} />
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => onDelete(item.id)}
            aria-label={`${item.name} sil`}
            className="focus-ring w-[44px] h-[44px] rounded-full flex items-center justify-center text-[var(--text-tertiary)] hover:text-[var(--color-error)] cursor-pointer shrink-0 active:scale-[0.97] transition-transform duration-100"
          >
            <Trash2 className="w-[17px] h-[17px]" strokeWidth={1.75} />
          </button>
        </div>
      </motion.div>
    </div>
  );
}

/**
 * 2026 Spatial Dolap Tab (Low-Chrome Above-The-Fold):
 * - Strictly 2 airy top rows:
 *   (1) Compact search pill + 44x44 circular "+" action
 *   (2) Horizontal category pills
 * - Dismissible single-line SKT warning directly above the first pantry group
 * - Clean uppercase 12px category headers + 0.5px hairline rows with JetBrains Mono metrics
 */
export function DolapTab({
  pantryItems,
  todayKey: todayKeyProp,
  onCookWithPantry,
  onCookWithSpecificItems,
  onOpenScan,
  onUpdateItem,
  onDeleteItem,
  onFinishAndListItem,
}: DolapTabProps) {
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<PantryCategory | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sktDismissed, setSktDismissed] = useState(false);

  const effectiveTodayKey = useMemo(
    () => todayKeyProp ?? toLocalDateKey(new Date()),
    [todayKeyProp]
  );

  const expiringItems = useMemo(() => {
    return pantryItems
      .map((item) => ({
        item,
        shelf: estimatePantryShelfLife(item, effectiveTodayKey),
      }))
      .filter((entry) => entry.shelf.status !== 'taze')
      .sort((a, b) => a.shelf.daysRemaining - b.shelf.daysRemaining);
  }, [pantryItems, effectiveTodayKey]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase('tr-TR');
    if (!q) return pantryItems;
    return pantryItems.filter((item) =>
      item.name.toLocaleLowerCase('tr-TR').includes(q)
    );
  }, [pantryItems, searchQuery]);

  const grouped = useMemo(() => {
    const map = new Map<PantryCategory, PantryItem[]>();
    for (const item of filteredItems) {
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
  }, [filteredItems]);

  const allCategoriesPresent = useMemo(() => {
    const set = new Set<PantryCategory>();
    for (const item of pantryItems) {
      set.add(item.category ?? inferPantryCategory(item.name));
    }
    return PANTRY_CATEGORY_ORDER.filter((c) => set.has(c));
  }, [pantryItems]);

  const visibleGroups = useMemo(() => {
    if (selectedCategory === 'all') return grouped;
    const matched = grouped.filter((g) => g.category === selectedCategory);
    return matched.length > 0 ? matched : [];
  }, [grouped, selectedCategory]);

  return (
    <div data-testid="chef-dolap-tab" className="flex flex-col gap-5 pt-1 pb-6">
      {/* Row 1: Compact Search Pill + Circular "+" Button */}
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-2.5">
          <div className="relative flex-1 min-w-0">
            <Search
              className="w-[17px] h-[17px] text-[var(--text-tertiary)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              strokeWidth={1.85}
              aria-hidden="true"
            />
            <input
              type="search"
              data-testid="dolap-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={`Dolapta ara (${pantryItems.length} ürün)`}
              aria-label="Dolap malzemelerinde ara"
              className="w-full h-[44px] rounded-full pl-10 pr-4 bg-[var(--bg-card)] border-[0.5px] border-black/[0.06] dark:border-white/[0.08] text-[15px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>

          <button
            type="button"
            data-testid="dolap-add-pill"
            aria-expanded={addMenuOpen}
            aria-label="Malzeme ekle"
            onClick={() => setAddMenuOpen((v) => !v)}
            className="focus-ring w-[44px] h-[44px] rounded-full bg-[var(--accent)] text-white inline-flex items-center justify-center shrink-0 cursor-pointer active:scale-[0.97] transition-transform duration-100"
          >
            <Plus
              className={`w-5 h-5 transition-transform duration-150 ${addMenuOpen ? 'rotate-45' : ''}`}
              strokeWidth={2.3}
              aria-hidden="true"
            />
          </button>
        </div>

        {/* Expandable 4-Mode Spatial Add Menu */}
        <AnimatePresence initial={false}>
          {addMenuOpen ? (
            <motion.div
              key="dolap-add-menu"
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ type: 'spring', stiffness: 420, damping: 36, mass: 0.9 }}
              className="grid grid-cols-2 gap-2.5"
            >
              {ADD_MODES.map(({ mode, label, hint, color, icon: Icon }) => (
                <button
                  key={mode}
                  type="button"
                  data-testid={`dolap-mode-${mode}`}
                  onClick={() => {
                    setAddMenuOpen(false);
                    onOpenScan(mode);
                  }}
                  className="focus-ring ios-card-22 min-h-[60px] px-3.5 py-2.5 flex items-center gap-3 text-left cursor-pointer active:scale-[0.97] transition-transform duration-100"
                >
                  <Icon
                    className="w-5 h-5 shrink-0"
                    style={{ color }}
                    strokeWidth={1.85}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <div className="text-[14px] leading-[18px] font-semibold text-[var(--text-primary)] truncate">
                      {label}
                    </div>
                    <div className="text-[12px] leading-[15px] text-[var(--text-secondary)] truncate">
                      {hint}
                    </div>
                  </div>
                </button>
              ))}
            </motion.div>
          ) : null}
        </AnimatePresence>

        {/* Row 2: Horizontal Category Pills */}
        {allCategoriesPresent.length >= 2 ? (
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar -mx-1 px-1">
            <button
              type="button"
              onClick={() => setSelectedCategory('all')}
              className={`focus-ring shrink-0 min-h-[44px] px-3.5 rounded-full text-[13px] font-semibold transition-colors cursor-pointer whitespace-nowrap active:scale-[0.97] ${
                selectedCategory === 'all'
                  ? 'bg-[var(--text-primary)] text-[var(--bg-canvas)]'
                  : 'bg-[var(--bg-card)] border-[0.5px] border-black/[0.06] dark:border-white/[0.08] text-[var(--text-secondary)]'
              }`}
            >
              Tümü ({pantryItems.length})
            </button>
            {allCategoriesPresent.map((cat) => {
              const active = selectedCategory === cat;
              const count = pantryItems.filter(
                (i) => (i.category ?? inferPantryCategory(i.name)) === cat
              ).length;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`focus-ring shrink-0 min-h-[44px] px-3.5 rounded-full text-[13px] font-semibold transition-colors cursor-pointer whitespace-nowrap active:scale-[0.97] ${
                    active
                      ? 'bg-[var(--text-primary)] text-[var(--bg-canvas)]'
                      : 'bg-[var(--bg-card)] border-[0.5px] border-black/[0.06] dark:border-white/[0.08] text-[var(--text-secondary)]'
                  }`}
                >
                  {PANTRY_CATEGORY_LABELS[cat]} ({count})
                </button>
              );
            })}
          </div>
        ) : null}
      </div>

      {/* Empty State or Pantry Groups */}
      {pantryItems.length === 0 ? (
        <div
          data-testid="dolap-empty-state"
          className="ios-card p-8 text-center flex flex-col items-center gap-5"
        >
          <div className="flex items-center justify-center gap-5" aria-hidden="true">
            <PANTRY_CATEGORY_META.sebze_meyve.Icon
              className="w-6 h-6"
              style={{ color: PANTRY_CATEGORY_META.sebze_meyve.color }}
              strokeWidth={1.75}
            />
            <ChefHat
              className="w-7 h-7 text-[var(--accent-text)]"
              strokeWidth={1.75}
            />
            <PANTRY_CATEGORY_META.et_tavuk.Icon
              className="w-6 h-6"
              style={{ color: PANTRY_CATEGORY_META.et_tavuk.color }}
              strokeWidth={1.75}
            />
          </div>
          <p className="text-[15px] leading-[22px] text-[var(--text-secondary)] max-w-[300px]">
            Dolabın boş. Fotoğraf çek ya da yaz, Şef elindekilerle plan yapsın.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => onOpenScan('text')}
              className="btn-primary-ios focus-ring min-h-[44px] px-4 rounded-full text-[14px] font-semibold cursor-pointer"
            >
              Yaz / Konuş
            </button>
            <button
              type="button"
              onClick={() => onOpenScan('photo')}
              className="btn-secondary-ios focus-ring min-h-[44px] px-4 rounded-full text-[14px] font-semibold cursor-pointer"
            >
              Fotoğraf okut
            </button>
            <button
              type="button"
              onClick={() => onOpenScan('receipt')}
              className="btn-secondary-ios focus-ring min-h-[44px] px-4 rounded-full text-[14px] font-semibold cursor-pointer"
            >
              Fiş okut
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          {/* Sleek Single-Line Dismissible SKT Warning directly above first pantry group */}
          {expiringItems.length > 0 && !sktDismissed ? (
            <div
              data-testid="dolap-expiring-card"
              className="flex items-center justify-between gap-2 px-1 -mb-2 border-b-[0.5px] border-[var(--separator)] pb-2"
            >
              <button
                type="button"
                onClick={() => {
                  const names = expiringItems.slice(0, 4).map((e) => e.item.name);
                  if (onCookWithSpecificItems) {
                    onCookWithSpecificItems(names);
                  } else {
                    onCookWithPantry();
                  }
                }}
                className="focus-ring flex-1 min-w-0 min-h-[44px] flex items-center gap-2 text-left cursor-pointer active:scale-[0.99]"
              >
                <Clock
                  className="w-4 h-4 shrink-0 text-[var(--color-carb-text)]"
                  strokeWidth={1.9}
                  aria-hidden="true"
                />
                <span className="text-[13px] leading-[17px] text-[var(--text-primary)] truncate">
                  <strong className="font-semibold">Yaklaşan SKT:</strong>{' '}
                  <span className="text-[var(--text-secondary)]">
                    {expiringItems.slice(0, 2).map((e) => e.item.name).join(', ')}
                    {expiringItems.length > 2 ? ` +${expiringItems.length - 2}` : ''}
                  </span>
                </span>
                <span
                  data-testid="dolap-expiring-cook-btn"
                  className="text-[12px] font-semibold text-[var(--accent-text)] shrink-0 whitespace-nowrap ml-auto"
                >
                  Tarif bul
                </span>
              </button>
              <button
                type="button"
                onClick={() => setSktDismissed(true)}
                aria-label="SKT uyarısını gizle"
                className="focus-ring w-[44px] h-[44px] -mr-2 rounded-full flex items-center justify-center text-[var(--text-tertiary)] cursor-pointer shrink-0 active:scale-[0.97]"
              >
                <X className="w-4 h-4" strokeWidth={1.9} />
              </button>
            </div>
          ) : null}

          {visibleGroups.map((group) => (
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
                  <PantryRow
                    key={item.id}
                    item={item}
                    todayKey={effectiveTodayKey}
                    onUpdate={onUpdateItem}
                    onDelete={onDeleteItem}
                    onFinishAndList={onFinishAndListItem}
                  />
                ))}
              </div>
            </section>
          ))}

          {/* Bottom Cook CTA pill */}
          <button
            type="button"
            data-testid="dolap-cook-cta"
            onClick={onCookWithPantry}
            className="btn-primary-ios focus-ring w-full min-h-[50px] px-4 rounded-full text-[15px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <ChefHat className="w-[18px] h-[18px]" strokeWidth={2} aria-hidden="true" />
            <span>Elimdekilerle ne pişirsem?</span>
          </button>
        </div>
      )}
    </div>
  );
}
