import { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { Check, ChefHat, Plus } from 'lucide-react';
import type {
  MacroTargets,
  MealEntry,
  MealPeriod,
  PantryItem,
} from '../../../types/app';
import type { DailyNutritionTotals } from '../../../utils/calculations';
import {
  generateMacroMealSuggestions,
  type CoachInsight,
  type MacroMealSuggestion,
} from '../../../utils/coach';
import { addDaysLocal, parseLocalDateKey } from '../../../utils/date';
import { MEAL_PERIOD_LABELS, formatDecimal, formatInt } from '../../../utils/format';
import { DetailCoachNote } from './CoachComponents';
import { FullScreenDetailShell } from './FullScreenDetailShell';

interface MacrosDetailPageProps {
  dateLabel: string;
  selectedDate: string;
  dailyTotals: DailyNutritionTotals;
  targets: MacroTargets | null;
  dayMeals: MealEntry[];
  allMeals: MealEntry[];
  allergies?: string[];
  pantryItems: PantryItem[];
  coachInsight: CoachInsight | null;
  onCoachAction: (insight: CoachInsight) => void;
  onAddSuggestedMeal: (suggestion: MacroMealSuggestion) => void;
  onOpenChef: (prompt?: string) => void;
  onClose: () => void;
}

const MICRO_TARGETS = {
  fiber: 25,
  sugar: 36,
  salt: 5,
};

const TR_DAY_SHORT = ['Pz', 'Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct'];

function MacroMiniRing({
  label,
  value,
  target,
  color,
}: {
  label: string;
  value: number;
  target: number | null;
  color: string;
}) {
  const size = 92;
  const stroke = 8;
  const radius = (size - stroke) / 2;
  const circ = 2 * Math.PI * radius;
  const hasTarget = target !== null && target > 0;
  const pct = hasTarget ? Math.round((value / target) * 100) : 0;
  const ratio = hasTarget ? Math.min(1, Math.max(0, value / target)) : 0;
  const diff = hasTarget ? Math.round(target - value) : null;

  return (
    <div className="ios-card p-3.5 flex flex-col items-center text-center gap-2">
      <div className="relative w-[84px] h-[84px] flex items-center justify-center">
        <svg viewBox={`0 0 ${size} ${size}`} className="w-full h-full" aria-hidden="true">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="var(--instrument-track)"
            strokeWidth={stroke}
          />
          {hasTarget ? (
            <motion.circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke={color}
              strokeWidth={stroke}
              strokeLinecap="round"
              strokeDasharray={circ}
              initial={{ strokeDashoffset: circ }}
              animate={{ strokeDashoffset: circ * (1 - ratio) }}
              transition={{ type: 'spring', stiffness: 74, damping: 18 }}
              transform={`rotate(-90 ${size / 2} ${size / 2})`}
            />
          ) : null}
        </svg>
        <span className="absolute font-display text-[17px] leading-[20px] font-extrabold text-[var(--text-primary)] tabular-nums">
          %{pct}
        </span>
      </div>

      <div className="flex flex-col gap-0.5 tabular-nums">
        <span className="text-[12.5px] font-semibold text-[var(--text-secondary)]">
          {label}
        </span>
        <span className="font-display text-[15px] leading-[19px] font-bold text-[var(--text-primary)]">
          {formatInt(value)}
          {hasTarget ? (
            <span className="text-[12px] font-normal text-[var(--text-secondary)]">
              /{formatInt(target)}g
            </span>
          ) : (
            <span className="text-[12px] font-normal text-[var(--text-secondary)]"> g</span>
          )}
        </span>
        {diff !== null ? (
          <span className="text-[12px] leading-[15px] text-[var(--text-secondary)]">
            {diff >= 0 ? `${formatInt(diff)} g kaldı` : `+${formatInt(Math.abs(diff))} g`}
          </span>
        ) : null}
      </div>
    </div>
  );
}

export function MacrosDetailPage({
  dateLabel,
  selectedDate,
  dailyTotals,
  targets,
  dayMeals,
  allMeals,
  allergies,
  pantryItems,
  coachInsight,
  onCoachAction,
  onAddSuggestedMeal,
  onOpenChef,
  onClose,
}: MacrosDetailPageProps) {
  const [selectedSuggestionId, setSelectedSuggestionId] = useState<string | null>(null);
  const [addedIds, setAddedIds] = useState<Record<string, boolean>>({});

  const suggestions = useMemo(() => {
    const remCal = targets ? Math.max(0, targets.calories - dailyTotals.calories) : 500;
    const remP = targets ? Math.max(0, targets.protein - dailyTotals.protein) : 35;
    const remC = targets ? Math.max(0, targets.carbs - dailyTotals.carbs) : 60;
    const remF = targets ? Math.max(0, targets.fat - dailyTotals.fat) : 15;
    return generateMacroMealSuggestions({
      remainingCalories: remCal,
      remainingProtein: remP,
      remainingCarbs: remC,
      remainingFat: remF,
      allergies,
      pantryItems,
    });
  }, [targets, dailyTotals, allergies, pantryItems]);

  // Calorie distribution % (Protein 4 kcal/g, Carb 4 kcal/g, Fat 9 kcal/g)
  const actualDist = useMemo(() => {
    const pKcal = dailyTotals.protein * 4;
    const cKcal = dailyTotals.carbs * 4;
    const fKcal = dailyTotals.fat * 9;
    const sum = pKcal + cKcal + fKcal;
    if (sum <= 0) return { p: 0, c: 0, f: 0, hasData: false };
    const p = Math.round((pKcal / sum) * 100);
    const c = Math.round((cKcal / sum) * 100);
    const f = Math.max(0, 100 - p - c);
    return { p, c, f, hasData: true };
  }, [dailyTotals.protein, dailyTotals.carbs, dailyTotals.fat]);

  const targetDist = useMemo(() => {
    if (!targets) return null;
    const pKcal = targets.protein * 4;
    const cKcal = targets.carbs * 4;
    const fKcal = targets.fat * 9;
    const sum = pKcal + cKcal + fKcal;
    if (sum <= 0) return null;
    const p = Math.round((pKcal / sum) * 100);
    const c = Math.round((cKcal / sum) * 100);
    const f = Math.max(0, 100 - p - c);
    return { p, c, f };
  }, [targets]);

  // Last 7 days protein bar chart
  const last7Protein = useMemo(() => {
    const days = Array.from({ length: 7 }, (_, i) => {
      const dateKey = addDaysLocal(selectedDate, i - 6);
      const protein = allMeals
        .filter((m) => m.date === dateKey)
        .reduce((s, m) => s + m.protein, 0);
      const dow = parseLocalDateKey(dateKey).getDay();
      return {
        dateKey,
        label: TR_DAY_SHORT[dow] ?? '',
        protein,
        isSelected: dateKey === selectedDate,
      };
    });
    const logged = days.filter((d) => d.protein > 0);
    const avg =
      logged.length > 0
        ? Math.round(logged.reduce((s, d) => s + d.protein, 0) / logged.length)
        : 0;
    const maxVal = Math.max(targets?.protein ?? 100, ...days.map((d) => d.protein), 1);
    return { days, avg, maxVal };
  }, [allMeals, selectedDate, targets?.protein]);

  const totalMacrosGrams = dailyTotals.protein + dailyTotals.carbs + dailyTotals.fat;

  const microRows = [
    {
      key: 'fiber',
      label: 'Lif',
      value: dailyTotals.fiber,
      target: MICRO_TARGETS.fiber,
      color: 'var(--cobalt)',
      hint:
        dailyTotals.fiber >= MICRO_TARGETS.fiber
          ? 'Hedef tamam'
          : `${formatDecimal(MICRO_TARGETS.fiber - dailyTotals.fiber)} g kaldı`,
    },
    {
      key: 'sugar',
      label: 'Şeker',
      value: dailyTotals.sugar,
      target: MICRO_TARGETS.sugar,
      color: dailyTotals.sugar > MICRO_TARGETS.sugar ? 'var(--color-error)' : 'var(--color-carb)',
      hint:
        dailyTotals.sugar > MICRO_TARGETS.sugar
          ? `+${formatDecimal(dailyTotals.sugar - MICRO_TARGETS.sugar)} g üstü`
          : `${formatDecimal(MICRO_TARGETS.sugar - dailyTotals.sugar)} g sınır altı`,
    },
    {
      key: 'salt',
      label: 'Tuz',
      value: dailyTotals.salt,
      target: MICRO_TARGETS.salt,
      color: dailyTotals.salt > MICRO_TARGETS.salt ? 'var(--color-error)' : 'var(--color-water)',
      hint:
        dailyTotals.salt > MICRO_TARGETS.salt
          ? `+${formatDecimal(dailyTotals.salt - MICRO_TARGETS.salt)} g üstü`
          : `${formatDecimal(MICRO_TARGETS.salt - dailyTotals.salt)} g sınır altı`,
    },
  ];

  const handleConfirmAdd = (s: MacroMealSuggestion) => {
    onAddSuggestedMeal(s);
    setAddedIds((prev) => ({ ...prev, [s.id]: true }));
    setSelectedSuggestionId(null);
  };

  return (
    <FullScreenDetailShell
      pageId="macros"
      title="Makrolar"
      dateLabel={dateLabel}
      heroValue={
        <span>
          {formatInt(dailyTotals.protein)} g{' '}
          <span className="text-[20px] font-semibold text-[var(--text-secondary)]">protein</span>
        </span>
      }
      heroSubtitle={
        targets
          ? `Toplam ${formatInt(totalMacrosGrams)} g makro · Hedef ${formatInt(targets.protein)} g P · ${formatInt(targets.carbs)} g K · ${formatInt(targets.fat)} g Y`
          : `Toplam ${formatInt(totalMacrosGrams)} g makro kaydedildi`
      }
      rightAction={
        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenChef('Kalan protein ve makro hedefime uygun akşam yemeği öner');
          }}
          className="pressable focus-ring min-h-[44px] px-2.5 rounded-[12px] inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <ChefHat className="w-4 h-4" strokeWidth={2.1} aria-hidden="true" />
          <span>Şef</span>
        </button>
      }
      onClose={onClose}
    >
      {/* 1. 3 Side-by-Side Rings */}
      <section className="flex flex-col gap-2.5" aria-label="Makro halkaları">
        <h2 className="detail-section-label">Günlük Hedefler</h2>
        <div className="grid grid-cols-3 gap-2.5">
          <MacroMiniRing
            label="Protein"
            value={dailyTotals.protein}
            target={targets?.protein ?? null}
            color="var(--color-protein)"
          />
          <MacroMiniRing
            label="Karb"
            value={dailyTotals.carbs}
            target={targets?.carbs ?? null}
            color="var(--color-carb)"
          />
          <MacroMiniRing
            label="Yağ"
            value={dailyTotals.fat}
            target={targets?.fat ?? null}
            color="var(--color-fat)"
          />
        </div>
      </section>

      {/* 2. "Bugün ne yapmalıyım?" — 3 Concrete Meal Suggestions */}
      <section className="flex flex-col gap-2.5" aria-label="Bugün ne yapmalıyım">
        <div className="flex items-center justify-between">
          <h2 className="detail-section-label">Bugün ne yapmalıyım?</h2>
          <span className="text-[12px] text-[var(--text-secondary)]">
            Kalan makrolarına göre
          </span>
        </div>

        <div className="flex flex-col gap-2.5">
          {suggestions.map((sug) => {
            const expanded = selectedSuggestionId === sug.id;
            const added = Boolean(addedIds[sug.id]);
            return (
              <div key={sug.id} className="ios-card p-4 flex flex-col gap-2.5">
                <button
                  type="button"
                  onClick={() =>
                    setSelectedSuggestionId((cur) => (cur === sug.id ? null : sug.id))
                  }
                  className="focus-ring w-full text-left flex items-start justify-between gap-3 cursor-pointer"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-[15px] leading-[20px] font-semibold text-[var(--text-primary)]">
                      {sug.name}
                    </div>
                    <div className="mt-0.5 text-[12.5px] leading-[17px] text-[var(--text-secondary)] tabular-nums">
                      {sug.portionLabel} · {formatInt(sug.calories)} kcal
                      {sug.inPantryMatch ? ' · Kilerinde var' : ''}
                    </div>
                  </div>
                  <span className="shrink-0 px-2.5 py-1 rounded-full bg-[var(--bg-well)] text-[12px] font-bold text-[var(--text-primary)] tabular-nums whitespace-nowrap">
                    {sug.highlightMacroLabel}
                  </span>
                </button>

                {expanded || added ? (
                  <div className="pt-2 border-t border-[var(--border-line)] flex items-center justify-between gap-2">
                    <span className="text-[12px] text-[var(--text-secondary)] tabular-nums">
                      P {sug.protein}g · K {sug.carbs}g · Y {sug.fat}g
                    </span>
                    <button
                      type="button"
                      disabled={added}
                      onClick={() => handleConfirmAdd(sug)}
                      className="btn-primary-ios focus-ring min-h-[44px] px-4 rounded-[14px] inline-flex items-center gap-1.5 text-[13.5px] font-semibold cursor-pointer"
                    >
                      {added ? (
                        <>
                          <Check className="w-4 h-4" strokeWidth={2.4} />
                          <span>Eklendi</span>
                        </>
                      ) : (
                        <>
                          <Plus className="w-4 h-4" strokeWidth={2.4} />
                          <span>Öğüne ekle</span>
                        </>
                      )}
                    </button>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </section>

      {/* 3. Macro Calorie Distribution (Stacked Bar vs Target) */}
      <section className="flex flex-col gap-2.5" aria-label="Makro dağılımı">
        <h2 className="detail-section-label">Makro Dağılımı</h2>
        <div className="ios-card p-4 flex flex-col gap-3.5 tabular-nums">
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-[12.5px]">
              <span className="font-semibold text-[var(--text-primary)]">Bugün</span>
              <span className="text-[var(--text-secondary)]">
                {actualDist.hasData
                  ? `P %${actualDist.p} · K %${actualDist.c} · Y %${actualDist.f}`
                  : 'Henüz kayıt yok'}
              </span>
            </div>
            <div className="h-[10px] w-full rounded-full bg-[var(--bg-subtle)] overflow-hidden flex">
              {actualDist.hasData ? (
                <>
                  <div
                    style={{ width: `${actualDist.p}%`, backgroundColor: 'var(--color-protein)' }}
                    className="h-full"
                  />
                  <div
                    style={{ width: `${actualDist.c}%`, backgroundColor: 'var(--color-carb)' }}
                    className="h-full"
                  />
                  <div
                    style={{ width: `${actualDist.f}%`, backgroundColor: 'var(--color-fat)' }}
                    className="h-full"
                  />
                </>
              ) : null}
            </div>
          </div>

          {targetDist ? (
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-[12.5px]">
                <span className="font-medium text-[var(--text-secondary)]">Hedef</span>
                <span className="text-[var(--text-secondary)]">
                  P %{targetDist.p} · K %{targetDist.c} · Y %{targetDist.f}
                </span>
              </div>
              <div className="h-[6px] w-full rounded-full bg-[var(--bg-subtle)] overflow-hidden flex opacity-70">
                <div
                  style={{ width: `${targetDist.p}%`, backgroundColor: 'var(--color-protein)' }}
                  className="h-full"
                />
                <div
                  style={{ width: `${targetDist.c}%`, backgroundColor: 'var(--color-carb)' }}
                  className="h-full"
                />
                <div
                  style={{ width: `${targetDist.f}%`, backgroundColor: 'var(--color-fat)' }}
                  className="h-full"
                />
              </div>
            </div>
          ) : null}
        </div>
      </section>

      {/* 4. Fiber / Sugar / Salt */}
      <section className="flex flex-col gap-2.5" aria-label="Lif şeker tuz">
        <h2 className="detail-section-label">Lif · Şeker · Tuz</h2>
        <div className="ios-card p-4 flex flex-col gap-3.5 tabular-nums">
          {microRows.map((row) => {
            const pct = Math.min(100, Math.round((row.value / row.target) * 100));
            return (
              <div key={row.key} className="flex flex-col gap-1.5">
                <div className="flex items-baseline justify-between gap-2 text-[13px]">
                  <span className="font-semibold text-[var(--text-primary)]">{row.label}</span>
                  <div className="flex items-baseline gap-2">
                    <span className="font-bold text-[var(--text-primary)]">
                      {formatDecimal(row.value)} / {formatInt(row.target)} g
                    </span>
                    <span className="text-[12px] text-[var(--text-secondary)]">{row.hint}</span>
                  </div>
                </div>
                <div className="h-[6px] w-full rounded-full bg-[var(--bg-subtle)] overflow-hidden">
                  <div
                    className="h-full w-full rounded-full origin-left transition-transform duration-300"
                    style={{ transform: `scaleX(${pct / 100})`, backgroundColor: row.color }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 5. Per-Meal Macro Breakdown */}
      <section className="flex flex-col gap-2.5" aria-label="Öğün öğün katkı">
        <h2 className="detail-section-label">Öğün Öğün Katkı</h2>
        {dayMeals.length === 0 ? (
          <div className="ios-card p-5 text-center text-[13.5px] text-[var(--text-secondary)]">
            Henüz öğün kaydı yok. Yukarıdaki önerilerden birini ekleyerek başlayabilirsin.
          </div>
        ) : (
          <div className="ios-card overflow-hidden">
            {dayMeals.map((meal, idx) => (
              <div key={meal.id}>
                {idx > 0 ? <div className="inset-divider-full" aria-hidden="true" /> : null}
                <div className="px-4 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[14.5px] font-semibold text-[var(--text-primary)] truncate">
                      {meal.name}
                    </div>
                    <div className="text-[12px] text-[var(--text-secondary)]">
                      {MEAL_PERIOD_LABELS[meal.period as MealPeriod]} · {formatInt(meal.calories)} kcal
                    </div>
                  </div>
                  <div className="shrink-0 text-[12.5px] font-semibold text-[var(--text-primary)] tabular-nums whitespace-nowrap">
                    {formatInt(meal.protein)}P · {formatInt(meal.carbs)}K · {formatInt(meal.fat)}Y
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 6. Last 7 Days Protein Average Bar Chart */}
      <section className="flex flex-col gap-2.5" aria-label="Son 7 gün protein">
        <div className="flex items-center justify-between">
          <h2 className="detail-section-label">Son 7 Gün Protein</h2>
          <span className="text-[12.5px] font-semibold text-[var(--text-primary)] tabular-nums">
            Ort. {formatInt(last7Protein.avg)} g
          </span>
        </div>

        <div className="ios-card p-4">
          <div className="h-[112px] grid grid-cols-7 gap-2 items-end">
            {last7Protein.days.map((d) => {
              const hRatio =
                d.protein > 0
                  ? Math.max(0.1, Math.min(1, d.protein / last7Protein.maxVal))
                  : 0.04;
              return (
                <div
                  key={d.dateKey}
                  className="h-full flex flex-col items-center justify-end gap-1.5"
                >
                  <span className="text-[12px] text-[var(--text-secondary)] tabular-nums">
                    {d.protein > 0 ? formatInt(d.protein) : ''}
                  </span>
                  <div className="w-full max-w-[26px] h-[72px] rounded-[8px] bg-[var(--bg-subtle)] flex items-end overflow-hidden">
                    <div
                      className="w-full h-full rounded-t-[6px] origin-bottom transition-transform duration-300"
                      style={{
                        transform: `scaleY(${hRatio})`,
                        backgroundColor:
                          d.protein > 0 ? 'var(--color-protein)' : 'transparent',
                        opacity: d.isSelected ? 1 : 0.72,
                      }}
                    />
                  </div>
                  <span
                    className={`text-[12px] font-semibold ${
                      d.isSelected
                        ? 'text-[var(--text-primary)]'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {d.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <DetailCoachNote insight={coachInsight} onAction={onCoachAction} />
    </FullScreenDetailShell>
  );
}
