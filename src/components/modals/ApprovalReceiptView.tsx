import { useId, useMemo, useRef, useState } from 'react';
import {
  Minus,
  Package,
  Pencil,
  Plus,
  Receipt,
  Trash2,
  Utensils,
} from 'lucide-react';
import type {
  AiParsedReceipt,
  AiParsedReceiptItem,
  FoodUnit,
  MealPeriod,
  MealSource,
} from '../../types/app';
import { scaleNutritionByPortion } from '../../utils/calculations';
import {
  MEAL_PERIOD_LABELS,
  MEAL_SOURCE_LABELS,
  UNIT_LABELS,
  formatDecimal,
  formatInt,
  formatTry,
  parseTurkishNumber,
} from '../../utils/format';
import { formatAiModelLabel } from '../../utils/aiClient';
import {
  calculatePricePer20gProtein,
  comparePriceWithMemory,
  loadUnitPriceMemory,
} from '../../utils/pantry';
import { Button } from '../ui/Button';
import { Select } from '../ui/Select';
import { SegmentedControl } from '../ui/SegmentedControl';

interface ApprovalReceiptViewProps {
  receipt: AiParsedReceipt;
  dateLabel: string;
  onChangeReceipt: (next: AiParsedReceipt) => void;
  onConfirm: (finalReceipt: AiParsedReceipt) => void;
  onBack: () => void;
}

const ALL_UNITS: FoodUnit[] = [
  'porsiyon',
  'gram',
  'kase',
  'su_bardagi',
  'kepce',
  'dilim',
  'yemek_kasigi',
  'adet',
];
const ALL_PERIODS: MealPeriod[] = ['kahvalti', 'ogle', 'aksam', 'ara_ogun'];
const ALL_SOURCES: MealSource[] = ['ev', 'disarida', 'kahve', 'atistirmalik'];

function getStepForUnit(unit: FoodUnit): number {
  if (unit === 'gram') return 25;
  if (unit === 'yemek_kasigi') return 1;
  return 0.5;
}

/**
 * Interactive Thermal Approval Receipt ("Onay Fişi"):
 * - Clean neutral thermal receipt layout with zigzag bottom edge & dotted leaders
 * - Inline portion steppers recalculate calories, macros, and cost live without AI
 * - Strict double-click lock on confirm; AI output is never saved without user approval
 */
export function ApprovalReceiptView({
  receipt,
  dateLabel,
  onChangeReceipt,
  onConfirm,
  onBack,
}: ApprovalReceiptViewProps) {
  const patternId = useId();
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const confirmLockRef = useRef(false);

  const isMarket = receipt.entryKind === 'market_receipt';
  const analyzedModelLabel = formatAiModelLabel(receipt.usedModel);
  const priceMemory = useMemo(() => loadUnitPriceMemory(), []);

  const totalTry = receipt.items.reduce((sum, it) => sum + it.costTry, 0);
  const totalCalories = receipt.items.reduce((sum, it) => sum + it.calories, 0);
  const totalProtein = receipt.items.reduce((sum, it) => sum + it.protein, 0);
  const totalCarbs = receipt.items.reduce((sum, it) => sum + it.carbs, 0);
  const totalFat = receipt.items.reduce((sum, it) => sum + it.fat, 0);
  const totalFiber =
    Math.round(receipt.items.reduce((sum, it) => sum + (it.fiber ?? 0), 0) * 10) / 10;
  const totalSugar =
    Math.round(receipt.items.reduce((sum, it) => sum + (it.sugar ?? 0), 0) * 10) / 10;
  const totalSalt =
    Math.round(receipt.items.reduce((sum, it) => sum + (it.salt ?? 0), 0) * 10) / 10;
  const hasMicros = totalFiber > 0 || totalSugar > 0 || totalSalt > 0;

  const updateItem = (
    itemId: string,
    updater: (item: AiParsedReceiptItem) => AiParsedReceiptItem
  ) => {
    onChangeReceipt({
      ...receipt,
      items: receipt.items.map((it) => (it.id === itemId ? updater(it) : it)),
    });
  };

  const handleStepPortion = (item: AiParsedReceiptItem, deltaSign: -1 | 1) => {
    const step = getStepForUnit(item.unit);
    const nextAmount = Math.max(step, Math.round((item.amount + deltaSign * step) * 100) / 100);
    const scaled = scaleNutritionByPortion(
      {
        baseAmount: item.baseAmount,
        baseCalories: item.baseCalories,
        baseProtein: item.baseProtein,
        baseCarbs: item.baseCarbs,
        baseFat: item.baseFat,
        baseFiber: item.baseFiber,
        baseSugar: item.baseSugar,
        baseSalt: item.baseSalt,
        baseCostTry: item.baseCostTry,
      },
      nextAmount
    );
    updateItem(item.id, (prev) => ({
      ...prev,
      amount: scaled.amount,
      calories: scaled.calories,
      protein: scaled.protein,
      carbs: scaled.carbs,
      fat: scaled.fat,
      fiber: scaled.fiber,
      sugar: scaled.sugar,
      salt: scaled.salt,
      costTry: scaled.costTry,
    }));
  };

  const handleRemoveItem = (itemId: string) => {
    onChangeReceipt({
      ...receipt,
      items: receipt.items.filter((it) => it.id !== itemId),
    });
  };

  const handleAddRow = () => {
    const newId = `ai-manual-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const defaultPeriod: MealPeriod = receipt.items[0]?.period ?? 'ogle';
    const newItem: AiParsedReceiptItem = {
      id: newId,
      name: '',
      amount: 1,
      unit: isMarket ? 'adet' : 'porsiyon',
      baseAmount: 1,
      baseCalories: 0,
      baseProtein: 0,
      baseCarbs: 0,
      baseFat: 0,
      baseFiber: 0,
      baseSugar: 0,
      baseSalt: 0,
      baseCostTry: 0,
      period: defaultPeriod,
      source: 'ev',
      calories: 0,
      protein: 0,
      carbs: 0,
      fat: 0,
      fiber: 0,
      sugar: 0,
      salt: 0,
      costTry: 0,
      qtyLabel: isMarket ? '1 adet' : '',
    };
    onChangeReceipt({
      ...receipt,
      items: [...receipt.items, newItem],
    });
    setEditingItemId(newId);
  };

  const handleConfirmClick = () => {
    if (confirmLockRef.current || receipt.items.length === 0) return;
    confirmLockRef.current = true;
    setConfirming(true);
    onConfirm(receipt);
  };

  return (
    <div className="flex flex-col gap-5 receipt-in-card">
      {/* Destination Toggle: Yemek günlüğü vs Market fişi */}
      <SegmentedControl<'meal' | 'market_receipt'>
        ariaLabel="Kayıt türü"
        size="sm"
        value={isMarket ? 'market_receipt' : 'meal'}
        onChange={(next) =>
          onChangeReceipt({
            ...receipt,
            entryKind: next,
            expenseCategory: next === 'market_receipt' ? 'market' : receipt.expenseCategory,
          })
        }
        options={[
          { value: 'meal', label: 'Yemek günlüğü', icon: Utensils },
          { value: 'market_receipt', label: 'Market fişi', icon: Package },
        ]}
      />

      {/* Clean Thermal Receipt Card */}
      <div className="relative">
        <div className="surface-receipt relative overflow-hidden rounded-t-[24px] border-[0.5px] border-b-0 border-black/[0.08] dark:border-white/[0.09] px-4 pt-4 pb-5">
          {/* Header */}
          <div className="flex items-start justify-between gap-2 pb-3.5 border-b-[0.5px] border-dashed border-black/[0.14] dark:border-white/[0.16]">
            <div className="flex items-center gap-2.5 min-w-0">
              <Receipt
                className="w-5 h-5 text-[var(--text-secondary)] shrink-0"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <div className="min-w-0">
                <h3 className="text-[17px] leading-[22px] font-semibold text-[var(--text-primary)] truncate">
                  {receipt.merchant || receipt.title}
                </h3>
                <p className="text-[13px] leading-[18px] font-normal text-[var(--text-secondary)]">
                  {isMarket
                    ? 'Bütçe ve kilere eklenecek (günlüğe değil)'
                    : 'Onayladığında günlüğüne işlenecek'}
                </p>
              </div>
            </div>
            <span className="font-mono text-[12px] leading-[18px] font-medium text-[var(--text-secondary)] whitespace-nowrap shrink-0 tabular-nums">
              {dateLabel}
            </span>
          </div>

          {/* Line items */}
          {receipt.items.length === 0 ? (
            <p className="py-6 text-center text-[15px] leading-[20px] font-normal text-[var(--text-secondary)]">
              Fişte satır kalmadı. Geri dönüp yeniden oluşturabilirsin.
            </p>
          ) : (
            <ul className="py-3.5 space-y-3.5" aria-label="Onay fişi kalemleri">
              {receipt.items.map((item, idx) => {
                const isEditing = editingItemId === item.id;
                return (
                  <li
                    key={item.id}
                    style={{ animationDelay: `${idx * 80}ms` }}
                    className="receipt-line-animate min-h-[48px] flex flex-col gap-2"
                  >
                    <div className="flex items-baseline text-[15px] leading-[20px]">
                      <span className="font-semibold text-[var(--text-primary)] truncate max-w-[62%]">
                        {item.name}
                      </span>
                      <span className="receipt-leader" aria-hidden="true" />
                      <span className="font-mono tabular-nums font-semibold text-[var(--text-primary)] whitespace-nowrap shrink-0">
                        {isMarket
                          ? formatTry(item.costTry)
                          : `${formatInt(item.calories)} kcal`}
                      </span>
                    </div>

                    {/* Inline stepper + metadata + actions */}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] leading-[18px]">
                      <div className="flex items-center gap-2">
                        {!isMarket ? (
                          <div className="bg-[var(--bg-subtle)] inline-flex items-center rounded-[10px] p-[2px]">
                            <button
                              type="button"
                              onClick={() => handleStepPortion(item, -1)}
                              aria-label={`${item.name} miktarı azalt`}
                              className="pressable focus-ring w-[44px] h-[44px] rounded-[9px] bg-[var(--bg-card)] flex items-center justify-center text-[var(--text-primary)] cursor-pointer"
                            >
                              <Minus className="w-4 h-4" strokeWidth={1.9} aria-hidden="true" />
                            </button>
                            <span className="px-2.5 font-semibold text-[var(--text-primary)] tabular-nums">
                              {formatDecimal(item.amount)} {UNIT_LABELS[item.unit]}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleStepPortion(item, 1)}
                              aria-label={`${item.name} miktarı artır`}
                              className="pressable focus-ring w-[44px] h-[44px] rounded-[9px] bg-[var(--bg-card)] flex items-center justify-center text-[var(--text-primary)] cursor-pointer"
                            >
                              <Plus className="w-4 h-4" strokeWidth={1.9} aria-hidden="true" />
                            </button>
                          </div>
                        ) : (
                          <span className="text-[var(--text-secondary)]">
                            {item.qtyLabel ||
                              `${formatDecimal(item.amount)} ${UNIT_LABELS[item.unit]}`}
                          </span>
                        )}

                        {!isMarket ? (
                          <span className="text-[var(--text-secondary)] tabular-nums">
                            {MEAL_SOURCE_LABELS[item.source]}
                            {item.costTry > 0 ? ` · ${formatTry(item.costTry)}` : ''}
                          </span>
                        ) : null}
                      </div>

                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => setEditingItemId(isEditing ? null : item.id)}
                          aria-label={`${item.name} satırını düzenle`}
                          className="pressable focus-ring w-[44px] h-[44px] rounded-[10px] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          <Pencil className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveItem(item.id)}
                          aria-label={`${item.name} satırını çıkar`}
                          className="pressable focus-ring w-[44px] h-[44px] rounded-[10px] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--color-error)] cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    {/* Inline detailed row editor */}
                    {isEditing ? (
                      <div className="rounded-[12px] bg-[var(--bg-canvas)] p-3 grid grid-cols-2 gap-2.5">
                        <div className="col-span-2 flex flex-col gap-1">
                          <label className="text-[13px] leading-[18px] text-[var(--text-secondary)]">
                            Adı
                          </label>
                          <input
                            type="text"
                            value={item.name}
                            onChange={(e) =>
                              updateItem(item.id, (p) => ({ ...p, name: e.target.value }))
                            }
                            className="bg-[var(--bg-subtle)] focus-ring w-full h-[44px] rounded-[12px] px-3 text-[15px] leading-[20px] text-[var(--text-primary)]"
                          />
                        </div>

                        {!isMarket ? (
                          <>
                            <Select
                              label="Birim"
                              value={item.unit}
                              onChange={(e) =>
                                updateItem(item.id, (p) => ({
                                  ...p,
                                  unit: e.target.value as FoodUnit,
                                }))
                              }
                            >
                              {ALL_UNITS.map((u) => (
                                <option key={u} value={u}>
                                  {UNIT_LABELS[u]}
                                </option>
                              ))}
                            </Select>
                            <Select
                              label="Öğün"
                              value={item.period}
                              onChange={(e) =>
                                updateItem(item.id, (p) => ({
                                  ...p,
                                  period: e.target.value as MealPeriod,
                                }))
                              }
                            >
                              {ALL_PERIODS.map((p) => (
                                <option key={p} value={p}>
                                  {MEAL_PERIOD_LABELS[p]}
                                </option>
                              ))}
                            </Select>
                            <Select
                              label="Kaynak"
                              value={item.source}
                              onChange={(e) =>
                                updateItem(item.id, (p) => ({
                                  ...p,
                                  source: e.target.value as MealSource,
                                }))
                              }
                            >
                              {ALL_SOURCES.map((s) => (
                                <option key={s} value={s}>
                                  {MEAL_SOURCE_LABELS[s]}
                                </option>
                              ))}
                            </Select>
                          </>
                        ) : null}

                        {!isMarket ? (
                          <>
                            <div className="flex flex-col gap-1.5">
                              <label className="text-[13px] leading-[18px] text-[var(--text-secondary)]">
                                Kalori (kcal)
                              </label>
                              <input
                                type="text"
                                inputMode="numeric"
                                value={String(item.calories)}
                                onChange={(e) => {
                                  const n = parseTurkishNumber(e.target.value);
                                  if (n !== null && n >= 0) {
                                    const val = Math.round(n);
                                    updateItem(item.id, (p) => ({
                                      ...p,
                                      calories: val,
                                      baseCalories: val,
                                      baseAmount: p.amount || 1,
                                    }));
                                  }
                                }}
                                className="bg-[var(--bg-subtle)] focus-ring w-full h-[44px] rounded-[12px] px-3 text-[15px] leading-[20px] text-[var(--text-primary)] tabular-nums"
                              />
                            </div>
                            <div className="flex flex-col gap-1.5">
                              <label className="text-[13px] leading-[18px] text-[var(--text-secondary)]">
                                Protein (g)
                              </label>
                              <input
                                type="text"
                                inputMode="decimal"
                                value={String(item.protein)}
                                onChange={(e) => {
                                  const n = parseTurkishNumber(e.target.value);
                                  if (n !== null && n >= 0) {
                                    const val = Math.round(n);
                                    updateItem(item.id, (p) => ({
                                      ...p,
                                      protein: val,
                                      baseProtein: val,
                                      baseAmount: p.amount || 1,
                                    }));
                                  }
                                }}
                                className="bg-[var(--bg-subtle)] focus-ring w-full h-[44px] rounded-[12px] px-3 text-[15px] leading-[20px] text-[var(--text-primary)] tabular-nums"
                              />
                            </div>
                          </>
                        ) : (
                          <div className="flex flex-col gap-1.5">
                            <label className="text-[13px] leading-[18px] text-[var(--text-secondary)]">
                              Miktar
                            </label>
                            <input
                              type="text"
                              value={item.qtyLabel}
                              placeholder="ör. 500 g, 1 L"
                              onChange={(e) =>
                                updateItem(item.id, (p) => ({
                                  ...p,
                                  qtyLabel: e.target.value,
                                }))
                              }
                              className="bg-[var(--bg-subtle)] focus-ring w-full h-[44px] rounded-[12px] px-3 text-[15px] leading-[20px] text-[var(--text-primary)]"
                            />
                          </div>
                        )}

                        <div className="flex flex-col gap-1.5">
                          <label className="text-[13px] leading-[18px] text-[var(--text-secondary)]">
                            Tutar (₺)
                          </label>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={String(item.costTry)}
                            onChange={(e) => {
                              const n = parseTurkishNumber(e.target.value);
                              if (n !== null && n >= 0) {
                                const val = Math.round(n);
                                updateItem(item.id, (p) => ({
                                  ...p,
                                  costTry: val,
                                  baseCostTry: val,
                                  baseAmount: p.amount || 1,
                                }));
                              }
                            }}
                            className="bg-[var(--bg-subtle)] focus-ring w-full h-[44px] rounded-[12px] px-3 text-[15px] leading-[20px] text-[var(--text-primary)] tabular-nums"
                          />
                        </div>
                      </div>
                    ) : null}

                    {/* Price efficiency / unit-price memory hint */}
                    {!isEditing && !isMarket && item.protein >= 5 && item.costTry > 0 ? (() => {
                      const eff = calculatePricePer20gProtein(item.costTry, item.protein);
                      if (!eff) return null;
                      return (
                        <div className="flex items-center gap-2 text-[12px] leading-[15px] tabular-nums">
                          <span
                            className="font-semibold"
                            style={{
                              color:
                                eff.tier === 'cok_iyi' || eff.tier === 'iyi'
                                  ? 'var(--color-budget-text)'
                                  : eff.tier === 'yuksek'
                                    ? 'var(--color-carb-text)'
                                    : 'var(--text-secondary)',
                            }}
                          >
                            {eff.label}
                          </span>
                        </div>
                      );
                    })() : null}

                    {!isEditing && isMarket && item.name.trim() && item.costTry > 0 ? (() => {
                      const cmp = comparePriceWithMemory(priceMemory, {
                        name: item.name,
                        qtyLabel: item.qtyLabel,
                        priceTry: item.costTry,
                      });
                      if (!cmp) return null;
                      return (
                        <div className="flex items-center gap-2 text-[12px] leading-[15px] tabular-nums">
                          <span
                            className="font-medium"
                            style={{
                              color:
                                cmp.diffPct <= -5
                                  ? 'var(--color-budget-text)'
                                  : cmp.diffPct >= 5
                                    ? 'var(--color-carb-text)'
                                    : 'var(--text-secondary)',
                            }}
                          >
                            {cmp.label}
                          </span>
                        </div>
                      );
                    })() : null}
                  </li>
                );
              })}
            </ul>
          )}

          {/* Manual add missing line button */}
          <div className="pb-3 flex justify-start">
            <button
              type="button"
              data-testid="receipt-add-row-btn"
              onClick={handleAddRow}
              className="pressable focus-ring min-h-[44px] px-4 rounded-full bg-[var(--bg-subtle)] text-[var(--text-primary)] text-[14px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4 text-[var(--accent)]" strokeWidth={2.2} aria-hidden="true" />
              <span>Satır ekle</span>
            </button>
          </div>

          {/* Perforation Tear Line + Totals */}
          <div className="receipt-perforation pt-3.5 mt-1 flex items-end justify-between gap-3">
            <div className="flex flex-col gap-0.5">
              <span className="text-[13px] leading-[18px] font-semibold text-[var(--text-secondary)]">
                {isMarket ? 'Fiş toplamı' : 'Öğün toplamı'}
              </span>
              {!isMarket ? (
                <>
                  <span className="text-[13px] leading-[18px] font-normal text-[var(--text-secondary)] tabular-nums">
                    P {formatInt(totalProtein)} g · K {formatInt(totalCarbs)} g · Y{' '}
                    {formatInt(totalFat)} g
                  </span>
                  {hasMicros ? (
                    <span className="text-[12px] leading-[16px] font-normal text-[var(--text-secondary)] tabular-nums">
                      Lif {formatDecimal(totalFiber)} g · Şeker {formatDecimal(totalSugar)} g · Tuz{' '}
                      {formatDecimal(totalSalt)} g
                    </span>
                  ) : null}
                </>
              ) : null}
            </div>
            <div className="text-right font-mono tabular-nums">
              {!isMarket ? (
                <div className="flex items-baseline justify-end gap-1">
                  <span className="text-[22px] leading-[28px] font-semibold text-[var(--text-primary)]">
                    {formatInt(totalCalories)}
                  </span>
                  <span className="text-[12px] leading-[18px] font-normal text-[var(--text-secondary)]">
                    kcal
                  </span>
                </div>
              ) : null}
              <div
                className={
                  isMarket
                    ? 'text-[22px] leading-[28px] font-semibold text-[var(--text-primary)]'
                    : 'text-[14px] leading-[20px] font-medium text-[var(--text-secondary)]'
                }
              >
                {formatTry(totalTry)}
              </div>
            </div>
          </div>

          {receipt.note ? (
            <p className="mt-2.5 text-[13px] leading-[18px] font-normal text-[var(--text-secondary)]">
              {receipt.note}
            </p>
          ) : null}

          {analyzedModelLabel ? (
            <p
              data-testid="receipt-model-caption"
              className="mt-2 text-[12px] leading-[15px] font-normal text-[var(--text-secondary)]/70"
            >
              {analyzedModelLabel} ile analiz edildi
            </p>
          ) : null}
        </div>

        {/* Serrated Zigzag Bottom Edge */}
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

      {/* Blur-free Sticky Confirm Bar */}
      <div className="sticky -bottom-4 -mx-5 -mb-4 px-5 pt-3 pb-4 bg-[var(--glass-sheet-bg)] border-t-[0.5px] border-black/[0.08] dark:border-white/[0.08] flex items-center gap-3 z-20">
        <Button variant="secondary" onClick={onBack} disabled={confirming} className="shrink-0">
          Geri
        </Button>
        <Button
          variant="primary"
          disabled={receipt.items.length === 0 || confirming}
          loading={confirming}
          onClick={handleConfirmClick}
          className="flex-1 min-w-0"
        >
          <span className="whitespace-nowrap">
            {isMarket ? 'Onayla ve işle' : 'Onayla ve kaydet'}
          </span>
        </Button>
      </div>
    </div>
  );
}
