import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  Check,
  Droplets,
  Flame,
  ShieldCheck,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type {
  ExpenseCategory,
  ExpenseEntry,
  MacroTargets,
  MealEntry,
  UserProfile,
  WeightEntry,
} from '../../types/app';
import {
  addDaysLocal,
  formatTurkishDateLabel,
  getShortDayInfo,
  parseLocalDateKey,
} from '../../utils/date';
import { sumDailyMeals } from '../../utils/calculations';
import type { WeeklyCoachReport } from '../../utils/coach';
import { formatDecimal, formatInt, formatTry } from '../../utils/format';
import type {
  StreakAndBadgesSummary,
  WeeklyTargetSuggestion,
} from '../../utils/progress';
import { SegmentedControl } from '../ui/SegmentedControl';
import { StreakFlame } from '../ui/StreakFlame';
import { FullScreenDetailShell } from '../overview/details/FullScreenDetailShell';

export type ReportPeriod = 'hafta' | 'ay';

interface NutritionReportsPageProps {
  backLabel?: string;
  initialPeriod?: ReportPeriod;
  todayKey: string;
  selectedDate: string;
  onSelectDate: (dateKey: string) => void;
  profile: UserProfile;
  targets: MacroTargets | null;
  meals: MealEntry[];
  expenses: ExpenseEntry[];
  waterByDate: Record<string, number>;
  weights: WeightEntry[];
  streakSummary: StreakAndBadgesSummary;
  weeklySummarySentence: string;
  weeklySuggestion: WeeklyTargetSuggestion | null;
  weeklyCoachReport: WeeklyCoachReport;
  onApproveSuggestion: (suggestion: WeeklyTargetSuggestion) => void;
  onDismissSuggestion: (weekKey: string) => void;
  onClose: () => void;
}

const TR_WEEKDAY_INITIALS = ['Pz', 'Pt', 'Sa', 'Ca', 'Pe', 'Cu', 'Ct'];
const STREAK_MILESTONES = [3, 7, 14, 30, 60];

const EXPENSE_CATEGORY_META: Record<
  ExpenseCategory,
  { label: string; color: string }
> = {
  market: { label: 'Market', color: 'var(--color-calorie)' },
  disarida: { label: 'Dışarıda', color: 'var(--color-carb)' },
  kahve: { label: 'Kahve', color: 'var(--color-fat)' },
  atistirmalik: { label: 'Atıştırmalık', color: 'var(--color-protein)' },
};

export function NutritionReportsPage({
  backLabel = 'Geri',
  initialPeriod = 'hafta',
  todayKey,
  selectedDate,
  onSelectDate,
  profile,
  targets,
  meals,
  expenses,
  waterByDate,
  weights,
  streakSummary,
  weeklySummarySentence,
  weeklySuggestion,
  weeklyCoachReport,
  onApproveSuggestion,
  onDismissSuggestion,
  onClose,
}: NutritionReportsPageProps) {
  const [period, setPeriod] = useState<ReportPeriod>(initialPeriod);

  const caloriesByDate = useMemo(() => {
    const map = new Map<string, number>();
    for (const m of meals) {
      map.set(m.date, (map.get(m.date) ?? 0) + m.calories);
    }
    return map;
  }, [meals]);

  const last7Strip = useMemo(() => {
    const loggedDates = new Set(meals.map((m) => m.date));
    return Array.from({ length: 7 }, (_, i) => {
      const dk = addDaysLocal(selectedDate, i - 6);
      const dow = parseLocalDateKey(dk).getDay();
      return {
        dateKey: dk,
        initial: TR_WEEKDAY_INITIALS[dow] ?? '',
        hasLog: loggedDates.has(dk),
        isSelected: dk === selectedDate,
      };
    });
  }, [meals, selectedDate]);

  const nextMilestone =
    STREAK_MILESTONES.find((m) => m > streakSummary.streakDays) ??
    streakSummary.streakDays + 10;
  const remainingForNext = Math.max(0, nextMilestone - streakSummary.streakDays);
  const milestonePct = Math.min(
    100,
    Math.round((streakSummary.streakDays / nextMilestone) * 100)
  );

  const reportDaysCount = period === 'ay' ? 30 : 7;
  const periodDateKeys = useMemo(
    () =>
      Array.from({ length: reportDaysCount }, (_, idx) =>
        addDaysLocal(selectedDate, idx - (reportDaysCount - 1))
      ),
    [selectedDate, reportDaysCount]
  );

  const periodDateSet = useMemo(() => new Set(periodDateKeys), [periodDateKeys]);

  const calorieBars = useMemo(() => {
    if (period === 'hafta') {
      return periodDateKeys.map((dk) => {
        const cal = Math.round(caloriesByDate.get(dk) ?? 0);
        const info = getShortDayInfo(dk);
        return {
          key: dk,
          label: info.dayShort,
          calories: cal,
          isSelected: dk === selectedDate,
        };
      });
    }

    const buckets: Array<{
      key: string;
      label: string;
      calories: number;
      isSelected: boolean;
    }> = [];
    for (let i = 0; i < periodDateKeys.length; i += 5) {
      const slice = periodDateKeys.slice(i, i + 5);
      const logged = slice
        .map((dk) => caloriesByDate.get(dk) ?? 0)
        .filter((v) => v > 0);
      const avg =
        logged.length > 0
          ? Math.round(logged.reduce((s, v) => s + v, 0) / logged.length)
          : 0;
      const startInfo = getShortDayInfo(slice[0]);
      const endInfo = getShortDayInfo(slice[slice.length - 1]);
      buckets.push({
        key: slice[0],
        label: `${startInfo.dayNum}-${endInfo.dayNum}`,
        calories: avg,
        isSelected: slice.includes(selectedDate),
      });
    }
    return buckets;
  }, [period, periodDateKeys, caloriesByDate, selectedDate]);

  const periodAverages = useMemo(() => {
    let loggedCalDays = 0;
    let totalCal = 0;
    let totalProt = 0;
    let waterDays = 0;
    let totalWater = 0;

    for (const dk of periodDateKeys) {
      const totals = sumDailyMeals(meals, dk);
      if (totals.calories > 0) {
        loggedCalDays += 1;
        totalCal += totals.calories;
        totalProt += totals.protein;
      }
      const w = waterByDate[dk] ?? 0;
      if (w > 0) {
        waterDays += 1;
        totalWater += w;
      }
    }

    return {
      loggedCalDays,
      avgCalories: loggedCalDays > 0 ? Math.round(totalCal / loggedCalDays) : 0,
      avgProtein: loggedCalDays > 0 ? Math.round(totalProt / loggedCalDays) : 0,
      avgWater: waterDays > 0 ? Math.round((totalWater / waterDays) * 10) / 10 : 0,
    };
  }, [periodDateKeys, meals, waterByDate]);

  const spendingBreakdown = useMemo(() => {
    const totals: Record<ExpenseCategory, number> = {
      market: 0,
      disarida: 0,
      kahve: 0,
      atistirmalik: 0,
    };
    for (const exp of expenses) {
      if (!periodDateSet.has(exp.date)) continue;
      totals[exp.category] = (totals[exp.category] ?? 0) + exp.amountTry;
    }
    const entries = (Object.keys(totals) as ExpenseCategory[])
      .map((cat) => ({
        category: cat,
        label: EXPENSE_CATEGORY_META[cat].label,
        color: EXPENSE_CATEGORY_META[cat].color,
        amount: Math.round(totals[cat]),
      }))
      .filter((e) => e.amount > 0)
      .sort((a, b) => b.amount - a.amount);

    const total = entries.reduce((s, e) => s + e.amount, 0);
    return { entries, total };
  }, [expenses, periodDateSet]);

  const targetCal = targets?.calories ?? 1850;
  const maxBarCal = Math.max(
    targetCal * 1.15,
    ...calorieBars.map((b) => b.calories),
    1000
  );

  const donutSize = 122;
  const donutStroke = 14;
  const donutRadius = (donutSize - donutStroke) / 2;
  const donutCircumference = 2 * Math.PI * donutRadius;

  return (
    <FullScreenDetailShell
      pageId="nutrition-reports"
      title="Seri ve Raporlar"
      headerTitle="Beslenme Raporu"
      backLabel={backLabel}
      dateLabel={formatTurkishDateLabel(selectedDate, todayKey)}
      heroValue={
        <span>
          {streakSummary.streakDays > 0
            ? `${streakSummary.streakDays} gün seri`
            : 'Seri başlat'}
        </span>
      }
      heroSubtitle={`Son 7 günde ${weeklyCoachReport.loggedDays}/7 kayıt · ort. ${formatInt(weeklyCoachReport.avgCalories)} kcal`}
      onClose={onClose}
    >
      {/* 1. Streak & 7-Day Consistency */}
      <section
        aria-label="Seri ve düzen"
        data-testid="calendar-streak-card"
        className="ios-card p-4 flex flex-col gap-3"
      >
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <StreakFlame
              streakDays={streakSummary.streakDays}
              isLoggedToday={streakSummary.isLoggedToday}
              size="md"
            />
            <div className="min-w-0">
              <div className="font-display text-[17px] leading-[21px] font-extrabold text-[var(--text-primary)] tabular-nums">
                En uzun: {streakSummary.longestStreakDays} gün
              </div>
              <div className="text-[12px] leading-[16px] text-[var(--text-secondary)] tabular-nums">
                Son 7 gün aktiflik: {streakSummary.activeDaysLast7}/7
              </div>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1.5 pt-1" aria-hidden="true">
            {last7Strip.map((d) => (
              <div key={d.dateKey} className="flex flex-col items-center gap-1">
                <span
                  className="w-2.5 h-2.5 rounded-full"
                  style={{
                    backgroundColor: d.hasLog
                      ? 'var(--color-carb)'
                      : 'var(--bg-subtle)',
                    outline: d.isSelected
                      ? '1.5px solid var(--text-primary)'
                      : undefined,
                    outlineOffset: d.isSelected ? '1.5px' : undefined,
                  }}
                />
                <span
                  className={`text-[12px] leading-[12px] font-semibold ${
                    d.isSelected
                      ? 'text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)]/80'
                  }`}
                >
                  {d.initial}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="pt-3 border-t-[0.5px] border-black/[0.08] dark:border-white/[0.08] flex flex-col gap-1.5">
          <div className="flex items-baseline justify-between gap-2 text-[12px] tabular-nums">
            <span className="font-medium text-[var(--text-secondary)]">
              {nextMilestone} gün seriye {remainingForNext} gün kaldı
            </span>
            <span className="font-semibold text-[var(--color-carb-text)]">
              %{milestonePct}
            </span>
          </div>
          <div className="h-[6px] w-full rounded-full bg-[var(--bg-subtle)] overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{
                width: `${milestonePct}%`,
                background:
                  'linear-gradient(90deg, var(--color-carb) 0%, var(--color-protein) 100%)',
              }}
            />
          </div>
        </div>
      </section>

      {/* Period Toggle (Hafta | Ay) */}
      <SegmentedControl<ReportPeriod>
        ariaLabel="Rapor dönemi"
        value={period}
        onChange={setPeriod}
        options={[
          { value: 'hafta', label: 'Son 7 gün' },
          { value: 'ay', label: 'Son 30 gün' },
        ]}
      />

      {/* Reports Body */}
      <div className="flex flex-col gap-6" data-testid={`report-view-${period}`}>
        {period === 'hafta' ? (
          <section
            aria-label="Haftanın özeti"
            data-testid="weekly-summary-card"
            className="ios-card p-5 flex flex-col gap-4"
          >
            <p className="text-[15px] leading-[22px] text-[var(--text-primary)]">
              {weeklySummarySentence}
            </p>
            <div className="pt-4 border-t-[0.5px] border-black/[0.08] dark:border-white/[0.08] grid grid-cols-3 gap-2 text-center tabular-nums">
              <div>
                <div className="text-[12px] text-[var(--text-secondary)]">Kayıt günü</div>
                <div className="mt-1 font-display text-[22px] leading-[26px] font-bold tracking-[-0.02em] text-[var(--text-primary)]">
                  {weeklyCoachReport.loggedDays}/7
                </div>
              </div>
              <div className="border-x-[0.5px] border-black/[0.08] dark:border-white/[0.08]">
                <div className="text-[12px] text-[var(--text-secondary)]">Ort. kalori</div>
                <div className="mt-1 font-display text-[22px] leading-[26px] font-bold tracking-[-0.02em] text-[var(--text-primary)]">
                  {formatInt(weeklyCoachReport.avgCalories)}
                </div>
              </div>
              <div>
                <div className="text-[12px] text-[var(--text-secondary)]">Harcama</div>
                <div className="mt-1 font-display text-[22px] leading-[26px] font-bold tracking-[-0.02em] text-[var(--text-primary)]">
                  {formatTry(weeklyCoachReport.weeklySpendTry)}
                </div>
              </div>
            </div>
          </section>
        ) : null}

        {weeklySuggestion ? (
          <section
            aria-label="Haftalık hedef önerisi"
            data-testid="weekly-target-suggestion"
            className="ios-card p-4 flex flex-col gap-3"
          >
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-[var(--accent-text)] shrink-0 mt-0.5" strokeWidth={1.9} aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <div className="text-[12px] font-semibold text-[var(--text-secondary)]">
                  Haftalık hedef önerisi
                </div>
                <div className="mt-0.5 font-display text-[18px] font-bold text-[var(--text-primary)] tabular-nums">
                  {formatInt(weeklySuggestion.currentCalories)} →{' '}
                  {formatInt(weeklySuggestion.suggestedCalories)} kcal
                </div>
                <p className="mt-1 text-[13.5px] leading-[19px] text-[var(--text-secondary)]">
                  {weeklySuggestion.reason}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="approve-target-suggestion"
                onClick={() => onApproveSuggestion(weeklySuggestion)}
                className="btn-primary-ios focus-ring flex-1 min-h-[46px] rounded-[16px] text-[15px] font-semibold cursor-pointer"
              >
                Onayla ve uygula
              </button>
              <button
                type="button"
                data-testid="dismiss-target-suggestion"
                onClick={() => onDismissSuggestion(weeklySuggestion.weekKey)}
                className="btn-secondary-ios focus-ring min-h-[46px] px-4 rounded-[16px] text-[14px] font-semibold cursor-pointer"
              >
                Şimdi değil
              </button>
            </div>
          </section>
        ) : null}

        {/* Calorie Bar Chart */}
        <section className="ios-card p-4 flex flex-col gap-3">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <Flame className="w-[18px] h-[18px] text-[var(--accent-text)] shrink-0" strokeWidth={1.9} aria-hidden="true" />
              <div>
                <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">
                  Kalori grafiği
                </h2>
                <p className="text-[12px] text-[var(--text-secondary)] tabular-nums">
                  {period === 'hafta' ? 'Son 7 gün' : 'Son 30 gün (5’er günlük ort.)'} · Hedef{' '}
                  {formatInt(targetCal)} kcal
                </p>
              </div>
            </div>
            <div className="text-right tabular-nums">
              <span className="font-display text-[36px] leading-[38px] font-bold tracking-[-0.03em] text-[var(--text-primary)]">
                {formatInt(periodAverages.avgCalories)}
              </span>
              <p className="text-[12px] text-[var(--text-secondary)]">ort. kcal</p>
            </div>
          </div>

          <div className="relative pt-2 pb-1">
            <div
              aria-hidden="true"
              className="absolute inset-x-0 pointer-events-none z-10"
              style={{ top: '28px', bottom: '24px' }}
            >
              <span
                className="absolute inset-x-0 border-t border-dashed border-[var(--border-strong)]/80"
                style={{
                  bottom: `${Math.min(94, Math.max(12, Math.round((targetCal / maxBarCal) * 100)))}%`,
                }}
              />
            </div>

            <div
              className="grid gap-2 items-end h-[152px]"
              style={{
                gridTemplateColumns: `repeat(${calorieBars.length}, minmax(0, 1fr))`,
              }}
            >
              {calorieBars.map((bar) => {
                const pct =
                  bar.calories > 0
                    ? Math.max(10, Math.min(100, Math.round((bar.calories / maxBarCal) * 100)))
                    : 0;
                const isOver = bar.calories > targetCal * 1.05;
                const canSelect = period === 'hafta';
                return (
                  <button
                    key={bar.key}
                    type="button"
                    disabled={!canSelect}
                    onClick={() => {
                      if (canSelect) onSelectDate(bar.key);
                    }}
                    aria-label={`${bar.label}: ${bar.calories > 0 ? `${formatInt(bar.calories)} kcal` : 'kayıt yok'}`}
                    className={`flex flex-col items-center justify-end gap-1.5 h-full focus-ring rounded-[8px] ${
                      canSelect ? 'cursor-pointer' : 'cursor-default'
                    }`}
                  >
                    <span
                      className={`text-[12px] leading-[13px] tabular-nums ${
                        bar.isSelected && bar.calories > 0
                          ? 'font-bold text-[var(--text-primary)]'
                          : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      {bar.calories > 0 ? formatInt(bar.calories) : '·'}
                    </span>
                    <div className="relative w-full max-w-[28px] flex-1 flex items-end rounded-[8px] bg-[var(--bg-subtle)]/40 overflow-hidden">
                      {bar.calories > 0 ? (
                        <motion.div
                          initial={{ scaleY: 0 }}
                          animate={{ scaleY: pct / 100 }}
                          transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
                          className="w-full h-full origin-bottom rounded-t-[8px] will-change-transform"
                          style={{
                            backgroundColor: isOver
                              ? 'var(--color-protein)'
                              : 'var(--color-calorie)',
                            opacity: bar.isSelected || period === 'ay' ? 1 : 0.85,
                          }}
                        />
                      ) : (
                        <div className="w-full h-[3px] rounded-full bg-[var(--border-line)]" />
                      )}
                    </div>
                    <span
                      className={`text-[12px] leading-[14px] tabular-nums ${
                        bar.isSelected
                          ? 'font-bold text-[var(--text-primary)]'
                          : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      {bar.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Protein & Water Averages */}
        <div className="grid grid-cols-2 gap-3 tabular-nums">
          <div className="ios-card p-4 flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-[18px] h-[18px] text-[var(--color-protein)] shrink-0" strokeWidth={1.9} aria-hidden="true" />
              <span className="text-[13px] font-semibold text-[var(--text-secondary)]">
                Protein ort.
              </span>
            </div>
            <div className="font-display text-[22px] leading-[26px] font-bold text-[var(--text-primary)]">
              {formatInt(periodAverages.avgProtein)}
              <span className="ml-1 text-[13px] font-medium text-[var(--text-secondary)]">
                g/gün
              </span>
            </div>
            <div className="h-[6px] rounded-full bg-[var(--bg-subtle)] overflow-hidden">
              <div
                className="h-full rounded-full"
                style={{
                  width: `${Math.min(
                    100,
                    targets?.protein
                      ? Math.round((periodAverages.avgProtein / targets.protein) * 100)
                      : 0
                  )}%`,
                  backgroundColor: 'var(--color-protein)',
                }}
              />
            </div>
          </div>

          <div className="ios-card p-4 flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <Droplets className="w-[18px] h-[18px] text-[var(--color-water)] shrink-0" strokeWidth={1.9} aria-hidden="true" />
              <span className="text-[13px] font-semibold text-[var(--text-secondary)]">
                Su ort.
              </span>
            </div>
            <div className="font-display text-[22px] leading-[26px] font-bold text-[var(--text-primary)]">
              {formatDecimal(periodAverages.avgWater)}
              <span className="ml-1 text-[13px] font-medium text-[var(--text-secondary)]">
                /{profile.waterTargetGlasses}
              </span>
            </div>
            <div className="h-[6px] rounded-full bg-[var(--bg-subtle)] overflow-hidden">
              <div
                className="h-full rounded-full"
                style={{
                  width: `${Math.min(
                    100,
                    profile.waterTargetGlasses > 0
                      ? Math.round(
                          (periodAverages.avgWater / profile.waterTargetGlasses) * 100
                        )
                      : 0
                  )}%`,
                  backgroundColor: 'var(--color-water)',
                }}
              />
            </div>
          </div>
        </div>

        {/* Spending Donut Chart */}
        <section className="ios-card p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Wallet className="w-[18px] h-[18px] text-[var(--color-budget)] shrink-0" strokeWidth={1.9} aria-hidden="true" />
              <div>
                <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">
                  Harcama dağılımı
                </h2>
                <p className="text-[12px] text-[var(--text-secondary)]">
                  {period === 'hafta' ? 'Son 7 gün' : 'Son 30 gün'}
                </p>
              </div>
            </div>
            <span className="font-display text-[18px] font-extrabold text-[var(--text-primary)] tabular-nums">
              {formatTry(spendingBreakdown.total)}
            </span>
          </div>

          {spendingBreakdown.total === 0 ? (
            <p className="py-3 text-[13.5px] text-[var(--text-secondary)]">
              Bu dönem için henüz harcama kaydı bulunmuyor.
            </p>
          ) : (
            <div className="flex items-center gap-5">
              <svg
                width={donutSize}
                height={donutSize}
                viewBox={`0 0 ${donutSize} ${donutSize}`}
                className="shrink-0 -rotate-90"
                role="img"
                aria-label="Harcama dağılım halkası"
              >
                <circle
                  cx={donutSize / 2}
                  cy={donutSize / 2}
                  r={donutRadius}
                  fill="none"
                  stroke="var(--bg-subtle)"
                  strokeWidth={donutStroke}
                />
                {(() => {
                  let cumulative = 0;
                  return spendingBreakdown.entries.map((entry) => {
                    const ratio = entry.amount / spendingBreakdown.total;
                    const dash = ratio * donutCircumference;
                    const offset = -cumulative * donutCircumference;
                    cumulative += ratio;
                    return (
                      <circle
                        key={entry.category}
                        cx={donutSize / 2}
                        cy={donutSize / 2}
                        r={donutRadius}
                        fill="none"
                        stroke={entry.color}
                        strokeWidth={donutStroke}
                        strokeDasharray={`${Math.max(2, dash - 2)} ${donutCircumference}`}
                        strokeDashoffset={offset}
                      />
                    );
                  });
                })()}
              </svg>

              <div className="flex-1 min-w-0 flex flex-col gap-2 tabular-nums">
                {spendingBreakdown.entries.map((entry) => {
                  const pct = Math.round(
                    (entry.amount / spendingBreakdown.total) * 100
                  );
                  return (
                    <div
                      key={entry.category}
                      className="flex items-center justify-between gap-2 text-[13px]"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: entry.color }}
                        />
                        <span className="text-[var(--text-primary)] font-medium truncate">
                          {entry.label}
                        </span>
                      </div>
                      <span className="text-[var(--text-secondary)] whitespace-nowrap">
                        {formatTry(entry.amount)} ({pct}%)
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {/* Weekly Coach Evaluation */}
        <section className="ios-card p-4 flex flex-col gap-3">
          <div className="flex items-baseline justify-between gap-2">
            <div>
              <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
                Haftalık değerlendirme
              </h2>
              <p className="text-[13px] text-[var(--text-secondary)]">
                Son 7 günde {weeklyCoachReport.loggedDays} gün kayıt · ort.{' '}
                {formatInt(weeklyCoachReport.avgCalories)} kcal
              </p>
            </div>
            <div className="text-right tabular-nums shrink-0">
              <span className="font-display text-[38px] leading-[40px] font-bold tracking-[-0.03em] text-[var(--text-primary)]">
                {weeklyCoachReport.overallScore}
              </span>
              <span className="text-[13px] text-[var(--text-secondary)]">/100</span>
            </div>
          </div>

          <div className="flex flex-col gap-2.5 tabular-nums">
            {weeklyCoachReport.breakdown.map((row) => (
              <div
                key={row.id}
                className="grid grid-cols-[74px_1fr_36px] items-center gap-2.5"
              >
                <span className="text-[13px] text-[var(--text-secondary)] truncate">
                  {row.label}
                </span>
                <div className="h-[6px] rounded-full bg-[var(--bg-subtle)] overflow-hidden">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.min(100, Math.max(0, row.score))}%`,
                      backgroundColor:
                        row.score >= 75
                          ? 'var(--coach-positive)'
                          : row.score >= 50
                            ? 'var(--color-calorie)'
                            : 'var(--color-carb)',
                    }}
                  />
                </div>
                <span className="text-[13px] font-semibold text-[var(--text-primary)] text-right">
                  {row.score}
                </span>
              </div>
            ))}
          </div>

          {weeklyCoachReport.topWins.length > 0 ||
          weeklyCoachReport.topImprovements.length > 0 ||
          weeklyCoachReport.weightTrend.estimatedWeeksToGoal ? (
            <div className="pt-3 border-t-[0.5px] border-black/[0.08] dark:border-white/[0.08] flex flex-col gap-1.5 text-[13.5px] leading-[19px]">
              {weeklyCoachReport.topWins.slice(0, 2).map((win) => (
                <p key={win.title} className="text-[var(--text-primary)]">
                  · {win.title}
                </p>
              ))}
              {weeklyCoachReport.topImprovements.slice(0, 2).map((imp) => (
                <p key={imp.title} className="text-[var(--text-secondary)]">
                  · {imp.title} — {imp.nextWeekGoal}
                </p>
              ))}
              {weeklyCoachReport.weightTrend.estimatedWeeksToGoal ? (
                <p className="text-[13px] text-[var(--text-secondary)] pt-0.5 tabular-nums">
                  Mevcut gidişle hedef kilona tahmini{' '}
                  {weeklyCoachReport.weightTrend.estimatedWeeksToGoal} hafta.
                </p>
              ) : null}
            </div>
          ) : null}
        </section>
      </div>
    </FullScreenDetailShell>
  );
}
