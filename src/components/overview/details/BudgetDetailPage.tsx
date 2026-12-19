import { useMemo, useState } from 'react';
import { Check, Pencil, Trash2, X } from 'lucide-react';
import type { ExpenseCategory } from '../../../types/app';
import type { DailyNutritionTotals, MonthlyBudgetSummary } from '../../../utils/calculations';
import type { CoachInsight } from '../../../utils/coach';
import { formatMonthTitle, formatTurkishDateLabel } from '../../../utils/date';
import {
  EXPENSE_CATEGORY_LABELS,
  formatInt,
  formatTry,
  parseTurkishNumber,
} from '../../../utils/format';
import { ReceiptCard } from '../../ui/ReceiptCard';
import { DetailCoachNote } from './CoachComponents';
import { FullScreenDetailShell } from './FullScreenDetailShell';

interface BudgetDetailPageProps {
  selectedDate: string;
  todayKey: string;
  budget: MonthlyBudgetSummary;
  dailyTotals: DailyNutritionTotals;
  coachInsight: CoachInsight | null;
  onCoachAction: (insight: CoachInsight) => void;
  onDeleteExpense: (expenseId: string) => void;
  onUpdateMonthlyBudget: (nextBudgetTry: number) => void;
  onClose: () => void;
}

const CATEGORIES: ExpenseCategory[] = ['market', 'disarida', 'kahve', 'atistirmalik'];

export function BudgetDetailPage({
  selectedDate,
  todayKey,
  budget,
  dailyTotals,
  coachInsight,
  onCoachAction,
  onDeleteExpense,
  onUpdateMonthlyBudget,
  onClose,
}: BudgetDetailPageProps) {
  const [editingBudget, setEditingBudget] = useState(false);
  const [budgetInput, setBudgetInput] = useState(String(budget.monthlyBudgetTry));
  const [budgetError, setBudgetError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const sortedExpenses = useMemo(
    () =>
      [...budget.monthExpenses].sort(
        (a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt
      ),
    [budget.monthExpenses]
  );

  // Daily spending series for the current month (last 10 days up to selectedDate)
  const dailySpendBars = useMemo(() => {
    const year = Number(selectedDate.slice(0, 4));
    const month = Number(selectedDate.slice(5, 7));
    const selectedDay = Number(selectedDate.slice(8, 10));
    const startDay = Math.max(1, selectedDay - 9);

    const byDay = new Map<number, number>();
    for (const e of budget.monthExpenses) {
      const d = Number(e.date.slice(8, 10));
      byDay.set(d, (byDay.get(d) ?? 0) + e.amountTry);
    }

    const bars: Array<{ day: number; amount: number; isToday: boolean }> = [];
    for (let d = startDay; d <= selectedDay; d += 1) {
      const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      bars.push({
        day: d,
        amount: byDay.get(d) ?? 0,
        isToday: dateStr === todayKey || d === selectedDay,
      });
    }
    const maxVal = Math.max(1, ...bars.map((b) => b.amount));
    return { bars, maxVal };
  }, [budget.monthExpenses, selectedDate, todayKey]);

  // Category breakdown
  const categoryBreakdown = useMemo(() => {
    const total = Math.max(1, budget.spentTry);
    return CATEGORIES.map((cat) => {
      const sum = budget.monthExpenses
        .filter((e) => e.category === cat)
        .reduce((s, e) => s + e.amountTry, 0);
      return {
        category: cat,
        label: EXPENSE_CATEGORY_LABELS[cat],
        amount: sum,
        pct: budget.spentTry > 0 ? Math.round((sum / total) * 100) : 0,
      };
    }).sort((a, b) => b.amount - a.amount);
  }, [budget.monthExpenses, budget.spentTry]);

  // Month-end projection
  const monthEndProjection = useMemo(() => {
    const dayOfMonth = Math.max(1, Number(selectedDate.slice(8, 10)));
    const totalDaysInMonth = dayOfMonth + Math.max(0, budget.remainingDays - 1);
    const projectedTotal = Math.round((budget.spentTry / dayOfMonth) * totalDaysInMonth);
    const projectedDiff = budget.monthlyBudgetTry - projectedTotal;
    return { projectedTotal, projectedDiff };
  }, [budget.spentTry, budget.monthlyBudgetTry, budget.remainingDays, selectedDate]);

  const handleSaveBudget = () => {
    const parsed = parseTurkishNumber(budgetInput);
    if (parsed === null || parsed < 500 || parsed > 500000) {
      setBudgetError('500 ₺ ile 500.000 ₺ arasında geçerli bir tutar gir.');
      return;
    }
    onUpdateMonthlyBudget(Math.round(parsed));
    setEditingBudget(false);
    setBudgetError(null);
  };

  return (
    <FullScreenDetailShell
      pageId="budget"
      title="Bütçe"
      dateLabel={formatMonthTitle(selectedDate)}
      heroValue={
        budget.isOverBudget && budget.overBudgetLabel ? (
          <span>{budget.overBudgetLabel}</span>
        ) : (
          <span>{formatTry(budget.remainingTry)}</span>
        )
      }
      heroSubtitle={
        budget.isOverBudget
          ? `Harcanan ${formatTry(budget.spentTry)} / ${formatTry(budget.monthlyBudgetTry)}`
          : `Günlük ${formatTry(budget.dailySpendableTry)} · ${budget.remainingDays} gün kaldı`
      }
      rightAction={
        <button
          type="button"
          onClick={() => {
            setBudgetInput(String(budget.monthlyBudgetTry));
            setBudgetError(null);
            setEditingBudget((v) => !v);
          }}
          className="pressable focus-ring min-h-[44px] px-2.5 rounded-[12px] inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-[var(--accent)] cursor-pointer whitespace-nowrap"
        >
          <Pencil className="w-3.5 h-3.5" strokeWidth={2.2} aria-hidden="true" />
          <span>Düzenle</span>
        </button>
      }
      onClose={onClose}
    >
      {/* Inline Budget Edit Box */}
      {editingBudget ? (
        <section className="ios-card p-4 flex flex-col gap-3" aria-label="Bütçeyi düzenle">
          <div className="flex items-center justify-between">
            <span className="detail-section-label">Aylık Mutfak Bütçesi</span>
            <button
              type="button"
              onClick={() => setEditingBudget(false)}
              aria-label="İptal"
              className="pressable focus-ring min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center text-[var(--text-secondary)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              inputMode="numeric"
              value={budgetInput}
              onChange={(e) => {
                setBudgetInput(e.target.value);
                setBudgetError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSaveBudget();
              }}
              className="focus-ring flex-1 h-[46px] px-3.5 rounded-[14px] bg-[var(--bg-subtle)] text-[16px] font-semibold text-[var(--text-primary)] tabular-nums"
              placeholder="Ör. 12000"
            />
            <button
              type="button"
              onClick={handleSaveBudget}
              className="btn-primary-ios focus-ring h-[46px] px-4 rounded-[14px] inline-flex items-center gap-1.5 text-[14px] font-semibold cursor-pointer"
            >
              <Check className="w-4 h-4" strokeWidth={2.3} />
              <span>Kaydet</span>
            </button>
          </div>
          {budgetError ? (
            <p className="text-[12.5px] text-[var(--color-error)]">{budgetError}</p>
          ) : null}
        </section>
      ) : null}

      {/* 1. Budget Bar + Month-End Projection */}
      <section className="ios-card p-4 flex flex-col gap-3.5 tabular-nums" aria-label="Bütçe özeti">
        <div className="flex items-center justify-between text-[13px]">
          <span className="text-[var(--text-secondary)]">
            Harcanan: <strong className="text-[var(--text-primary)]">{formatTry(budget.spentTry)}</strong>
          </span>
          <span className="text-[var(--text-secondary)]">
            Toplam: <strong className="text-[var(--text-primary)]">{formatTry(budget.monthlyBudgetTry)}</strong>
          </span>
        </div>

        <div className="h-[8px] w-full rounded-full bg-[var(--bg-subtle)] overflow-hidden">
          <div
            className="h-full w-full rounded-full origin-left transition-transform duration-300"
            style={{
              transform: `scaleX(${Math.min(100, Math.max(0, budget.spentPercent)) / 100})`,
              backgroundColor: budget.isOverBudget ? 'var(--color-error)' : 'var(--cobalt)',
            }}
          />
        </div>

        <div className="pt-2 border-t border-[var(--border-line)] flex items-center justify-between gap-2 text-[13px]">
          <span className="text-[var(--text-secondary)]">Ay sonu tahmini</span>
          <span className="font-bold text-[var(--text-primary)]">
            ~{formatTry(monthEndProjection.projectedTotal)}
            <span className="ml-1.5 text-[12px] font-medium text-[var(--text-secondary)]">
              ({monthEndProjection.projectedDiff >= 0
                ? `${formatTry(monthEndProjection.projectedDiff)} artar`
                : `${formatTry(Math.abs(monthEndProjection.projectedDiff))} aşım`})
            </span>
          </span>
        </div>

        {dailyTotals.homeEstimatedCostTry > 0 ? (
          <div className="text-[12px] text-[var(--text-secondary)]">
            Ev yemeği tahmini değeri (bütçeden düşülmez): {formatTry(dailyTotals.homeEstimatedCostTry)}
          </div>
        ) : null}
      </section>

      {/* 2. Daily Spending Chart */}
      <section className="flex flex-col gap-2.5" aria-label="Günlük harcama grafiği">
        <h2 className="detail-section-label">Günlük Harcama</h2>
        <div className="ios-card p-4">
          <div
            className="h-[116px] grid gap-1.5 items-end"
            style={{
              gridTemplateColumns: `repeat(${dailySpendBars.bars.length}, minmax(0, 1fr))`,
            }}
          >
            {dailySpendBars.bars.map((b) => {
              const hPct =
                b.amount > 0
                  ? Math.max(12, Math.round((b.amount / dailySpendBars.maxVal) * 100))
                  : 4;
              return (
                <div
                  key={b.day}
                  className="h-full flex flex-col items-center justify-end gap-1.5"
                >
                  <span className="text-[12px] text-[var(--text-secondary)] tabular-nums truncate max-w-full">
                    {b.amount > 0 ? formatInt(b.amount) : ''}
                  </span>
                  <div className="w-full max-w-[24px] h-[74px] rounded-[7px] bg-[var(--bg-subtle)] flex items-end overflow-hidden">
                    <div
                      className="w-full rounded-t-[6px]"
                      style={{
                        height: `${hPct}%`,
                        backgroundColor:
                          b.amount > 0
                            ? budget.isOverBudget
                              ? 'var(--color-error)'
                              : 'var(--cobalt)'
                            : 'transparent',
                        opacity: b.isToday ? 1 : 0.65,
                      }}
                    />
                  </div>
                  <span
                    className={`text-[12px] font-semibold tabular-nums ${
                      b.isToday ? 'text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {b.day}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 3. Category Breakdown */}
      <section className="flex flex-col gap-2.5" aria-label="Kategori kırılımı">
        <h2 className="detail-section-label">Kategori Kırılımı</h2>
        <div className="ios-card p-4 flex flex-col gap-3 tabular-nums">
          {categoryBreakdown.map((cat) => (
            <div key={cat.category} className="flex flex-col gap-1.5">
              <div className="flex items-baseline justify-between gap-2 text-[13px]">
                <span className="font-semibold text-[var(--text-primary)]">{cat.label}</span>
                <span className="text-[var(--text-secondary)]">
                  <strong className="text-[var(--text-primary)]">{formatTry(cat.amount)}</strong> · %{cat.pct}
                </span>
              </div>
              <div className="h-[6px] w-full rounded-full bg-[var(--bg-subtle)] overflow-hidden">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${cat.pct}%`,
                    backgroundColor: 'var(--cobalt)',
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 4. Receipts List with 2-step Delete Confirmation */}
      <section className="flex flex-col gap-3" aria-label="Harcama fişleri">
        <h2 className="detail-section-label">Harcama Fişleri ({sortedExpenses.length})</h2>
        {sortedExpenses.length === 0 ? (
          <div className="ios-card p-6 text-center flex flex-col items-center gap-2">
            <p className="text-[14.5px] font-semibold text-[var(--text-primary)]">
              Bu ay henüz harcama fişi yok
            </p>
            <p className="text-[13px] text-[var(--text-secondary)]">
              Market fişi veya dışarıda ödediğin öğünleri eklediğinde burada listelenir.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {sortedExpenses.map((exp) => {
              const askingConfirm = confirmDeleteId === exp.id;
              return (
                <div key={exp.id} className="flex flex-col gap-2">
                  <ReceiptCard
                    title={exp.merchant || exp.title}
                    subtitle={EXPENSE_CATEGORY_LABELS[exp.category]}
                    dateLabel={formatTurkishDateLabel(exp.date, todayKey)}
                    items={
                      exp.items && exp.items.length > 0
                        ? exp.items
                        : [{ name: exp.title, priceTry: exp.amountTry }]
                    }
                    totalLabel="Ödenen toplam"
                    totalTry={exp.amountTry}
                  />
                  <div className="flex items-center justify-end gap-2">
                    {askingConfirm ? (
                      <div className="ios-card px-3 py-1.5 rounded-[14px] flex items-center gap-2">
                        <span className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                          Fiş silinsin mi?
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteExpense(exp.id);
                            setConfirmDeleteId(null);
                          }}
                          className="pressable focus-ring min-h-[44px] px-3.5 rounded-[10px] bg-[var(--color-error-soft)] text-[12.5px] font-bold text-[var(--color-error)] cursor-pointer"
                        >
                          Sil
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="pressable focus-ring min-h-[44px] px-3 rounded-[10px] text-[12.5px] font-semibold text-[var(--text-secondary)] cursor-pointer"
                        >
                          Vazgeç
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(exp.id)}
                        className="pressable focus-ring min-h-[44px] px-3 rounded-[10px] inline-flex items-center gap-1.5 text-[13px] font-semibold text-[var(--text-secondary)] hover:text-[var(--color-error)] cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" strokeWidth={2} />
                        <span>Fişi sil</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <DetailCoachNote insight={coachInsight} onAction={onCoachAction} />
    </FullScreenDetailShell>
  );
}
