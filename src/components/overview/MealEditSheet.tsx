import { useEffect, useState } from 'react';
import { ChevronDown, Minus, Plus, Star, Trash2 } from 'lucide-react';
import type { FoodUnit, MealEntry, MealPeriod, MealSource } from '../../types/app';
import { BottomSheet } from '../ui/BottomSheet';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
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

interface MealEditSheetProps {
  meal: MealEntry | null;
  onClose: () => void;
  onSave: (updated: MealEntry) => void;
  onDelete?: (mealId: string) => void;
  onToggleFavorite?: (mealId: string) => void;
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

function getStepForUnit(u: FoodUnit): number {
  if (u === 'gram') return 25;
  if (u === 'porsiyon' || u === 'kase') return 0.5;
  return 1;
}

export function MealEditSheet({
  meal,
  onClose,
  onSave,
  onDelete,
  onToggleFavorite,
}: MealEditSheetProps) {
  const [name, setName] = useState('');
  const [period, setPeriod] = useState<MealPeriod>('ogle');
  const [amountStr, setAmountStr] = useState('1');
  const [unit, setUnit] = useState<FoodUnit>('porsiyon');
  const [source, setSource] = useState<MealSource>('ev');
  const [costStr, setCostStr] = useState('0');
  const [costManuallyEdited, setCostManuallyEdited] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!meal) return;
    setName(meal.name);
    setPeriod(meal.period);
    setAmountStr(formatDecimal(meal.amount));
    setUnit(meal.unit);
    setSource(meal.source);
    setCostStr(String(meal.costTry));
    setCostManuallyEdited(false);
    setError(null);
  }, [meal]);

  if (!meal) return null;

  const parsedAmount = parseTurkishNumber(amountStr);
  const validAmount = parsedAmount !== null && parsedAmount > 0 ? parsedAmount : meal.amount;

  const scaled = scaleNutritionByPortion(
    {
      baseAmount: meal.baseAmount,
      baseCalories: meal.baseCalories,
      baseProtein: meal.baseProtein,
      baseCarbs: meal.baseCarbs,
      baseFat: meal.baseFat,
      baseFiber: meal.baseFiber,
      baseSugar: meal.baseSugar,
      baseSalt: meal.baseSalt,
      baseCostTry: meal.baseCostTry,
    },
    validAmount
  );

  const displayedCost = costManuallyEdited
    ? parseTurkishNumber(costStr) ?? 0
    : scaled.costTry;

  const handleAmountChange = (val: string) => {
    setAmountStr(val);
    setError(null);
    const num = parseTurkishNumber(val);
    if (!costManuallyEdited && num !== null && num > 0) {
      const next = scaleNutritionByPortion(
        {
          baseAmount: meal.baseAmount,
          baseCalories: meal.baseCalories,
          baseProtein: meal.baseProtein,
          baseCarbs: meal.baseCarbs,
          baseFat: meal.baseFat,
          baseFiber: meal.baseFiber,
          baseSugar: meal.baseSugar,
          baseSalt: meal.baseSalt,
          baseCostTry: meal.baseCostTry,
        },
        num
      );
      setCostStr(String(next.costTry));
    }
  };

  const handleStepAmount = (dir: -1 | 1) => {
    const step = getStepForUnit(unit);
    const minVal = step === 25 ? 25 : 0.5;
    const nextVal = Math.max(minVal, Math.round((validAmount + dir * step) * 100) / 100);
    handleAmountChange(formatDecimal(nextVal));
  };

  const handleSubmit = () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Yemek adını boş bırakma.');
      return;
    }
    const amt = parseTurkishNumber(amountStr);
    if (amt === null || amt <= 0) {
      setError('Geçerli bir miktar gir (ör. 1,5).');
      return;
    }
    const parsedCost = parseTurkishNumber(costStr);
    if (parsedCost === null || parsedCost < 0) {
      setError('Geçerli bir tutar gir (ör. 45).');
      return;
    }

    onSave({
      ...meal,
      name: trimmed,
      period,
      unit,
      source,
      amount: scaled.amount,
      calories: scaled.calories,
      protein: scaled.protein,
      carbs: scaled.carbs,
      fat: scaled.fat,
      fiber: scaled.fiber,
      sugar: scaled.sugar,
      salt: scaled.salt,
      costTry: Math.round(parsedCost),
    });
  };

  return (
    <BottomSheet
      open={Boolean(meal)}
      onClose={onClose}
      title="Öğün detayı"
      subtitle="Miktar değişince kalori, makro ve tutar anında güncellenir."
      footer={
        <div className="flex items-center gap-3">
          {onDelete ? (
            <Button
              variant="danger"
              size="icon"
              onClick={() => {
                onDelete(meal.id);
                onClose();
              }}
              aria-label="Öğünü sil"
            >
              <Trash2 className="w-5 h-5" strokeWidth={1.75} aria-hidden="true" />
            </Button>
          ) : null}
          <Button
            variant="primary"
            onClick={handleSubmit}
            disabled={!name.trim()}
            className="flex-1"
          >
            Kaydet
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-5">
        {/* Quick favorite toggle row */}
        {onToggleFavorite ? (
          <div className="ios-card overflow-hidden">
            <button
              type="button"
              onClick={() => onToggleFavorite(meal.id)}
              className="focus-ring w-full min-h-[52px] px-4 py-3 flex items-center justify-between gap-3 cursor-pointer hover:bg-[var(--bg-subtle)]/40 transition-colors"
            >
              <span className="flex items-center gap-3">
                <Star
                  className={`w-5 h-5 ${
                    meal.isFavorite
                      ? 'fill-[var(--accent)] text-[var(--accent)]'
                      : 'text-[var(--text-secondary)]'
                  }`}
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span className="text-[16px] leading-[22px] font-medium text-[var(--text-primary)]">
                  Favori öğün
                </span>
              </span>
              <span className="text-[15px] leading-[20px] font-semibold text-[var(--accent)]">
                {meal.isFavorite ? 'Favoride' : 'Ekle'}
              </span>
            </button>
          </div>
        ) : null}

        {/* Live Scaled Nutrition Summary */}
        <div className="ios-card p-4 flex flex-col gap-3 tabular-nums">
          <div className="grid grid-cols-4 gap-2 text-center">
            <div>
              <div className="text-[12px] leading-[16px] font-semibold text-[var(--color-calorie)]">
                Kalori
              </div>
              <div className="mt-0.5 text-[17px] leading-[22px] font-bold text-[var(--text-primary)]">
                {formatInt(scaled.calories)}
              </div>
            </div>
            <div>
              <div className="text-[12px] leading-[16px] font-semibold text-[var(--color-protein)]">
                Protein
              </div>
              <div className="mt-0.5 text-[17px] leading-[22px] font-bold text-[var(--text-primary)]">
                {formatInt(scaled.protein)}
                <span className="text-[12.5px] font-normal text-[var(--text-secondary)]"> g</span>
              </div>
            </div>
            <div>
              <div className="text-[12px] leading-[16px] font-semibold text-[var(--color-carb-text)]">
                Karb
              </div>
              <div className="mt-0.5 text-[17px] leading-[22px] font-bold text-[var(--text-primary)]">
                {formatInt(scaled.carbs)}
                <span className="text-[12.5px] font-normal text-[var(--text-secondary)]"> g</span>
              </div>
            </div>
            <div>
              <div className="text-[12px] leading-[16px] font-semibold text-[var(--color-fat-text)]">
                Yağ
              </div>
              <div className="mt-0.5 text-[17px] leading-[22px] font-bold text-[var(--text-primary)]">
                {formatInt(scaled.fat)}
                <span className="text-[12.5px] font-normal text-[var(--text-secondary)]"> g</span>
              </div>
            </div>
          </div>

          <div className="pt-2.5 border-t border-[var(--border-line)] grid grid-cols-3 gap-2 text-center">
            <div>
              <span className="text-[12px] leading-[16px] text-[var(--text-secondary)]">Lif </span>
              <span className="text-[13px] leading-[18px] font-semibold text-[var(--text-primary)]">
                {formatDecimal(scaled.fiber)} g
              </span>
            </div>
            <div>
              <span className="text-[12px] leading-[16px] text-[var(--text-secondary)]">Şeker </span>
              <span className="text-[13px] leading-[18px] font-semibold text-[var(--text-primary)]">
                {formatDecimal(scaled.sugar)} g
              </span>
            </div>
            <div>
              <span className="text-[12px] leading-[16px] text-[var(--text-secondary)]">Tuz </span>
              <span className="text-[13px] leading-[18px] font-semibold text-[var(--text-primary)]">
                {formatDecimal(scaled.salt)} g
              </span>
            </div>
          </div>
        </div>

        <Input
          label="Yemek adı"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setError(null);
          }}
        />

        {/* Quick stepper + exact input + custom select */}
        <div className="grid grid-cols-2 gap-3 items-start">
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="meal-amount-input"
              className="text-[15px] leading-[20px] font-normal text-[var(--text-secondary)]"
            >
              Miktar
            </label>
            <div className="bg-[var(--bg-subtle)] h-[48px] rounded-[14px] px-1.5 flex items-center gap-1">
              <button
                type="button"
                onClick={() => handleStepAmount(-1)}
                aria-label="Miktarı azalt"
                className="pressable focus-ring w-9 h-9 rounded-[10px] bg-[var(--bg-card)] text-[var(--text-primary)] flex items-center justify-center shrink-0 cursor-pointer"
              >
                <Minus className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
              </button>
              <input
                id="meal-amount-input"
                inputMode="decimal"
                value={amountStr}
                onChange={(e) => handleAmountChange(e.target.value)}
                className="w-full min-w-0 bg-transparent text-center text-[17px] leading-[22px] font-semibold text-[var(--text-primary)] tabular-nums focus:outline-none"
              />
              <button
                type="button"
                onClick={() => handleStepAmount(1)}
                aria-label="Miktarı artır"
                className="pressable focus-ring w-9 h-9 rounded-[10px] bg-[var(--bg-card)] text-[var(--text-primary)] flex items-center justify-center shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
            {error ? (
              <span className="text-[13px] leading-[18px] text-[var(--color-error)]">
                {error}
              </span>
            ) : null}
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="meal-unit-select"
              className="text-[15px] leading-[20px] font-normal text-[var(--text-secondary)]"
            >
              Birim
            </label>
            <div className="relative">
              <select
                id="meal-unit-select"
                value={unit}
                onChange={(e) => setUnit(e.target.value as FoodUnit)}
                className="bg-[var(--bg-subtle)] focus-ring w-full h-[48px] rounded-[14px] pl-3.5 pr-9 text-[16px] leading-[22px] text-[var(--text-primary)] cursor-pointer appearance-none"
              >
                {ALL_UNITS.map((u) => (
                  <option key={u} value={u}>
                    {UNIT_LABELS[u]}
                  </option>
                ))}
              </select>
              <ChevronDown
                className="pointer-events-none w-5 h-5 text-[var(--text-secondary)] absolute right-3 top-1/2 -translate-y-1/2"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </div>
          </div>
        </div>

        {/* Period segmented control */}
        <div className="flex flex-col gap-2">
          <span className="text-[15px] leading-[20px] font-normal text-[var(--text-secondary)]">
            Öğün
          </span>
          <div className="bg-[var(--bg-subtle)] p-1 rounded-[14px] grid grid-cols-4 gap-1">
            {ALL_PERIODS.map((p) => {
              const active = period === p;
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPeriod(p)}
                  className={`focus-ring min-h-[44px] px-1 rounded-[10px] text-[12.5px] leading-[16px] whitespace-nowrap transition-colors duration-150 cursor-pointer ${
                    active
                      ? 'bg-[var(--bg-card)] font-semibold text-[var(--text-primary)]'
                      : 'font-medium text-[var(--text-secondary)]'
                  }`}
                >
                  {MEAL_PERIOD_LABELS[p]}
                </button>
              );
            })}
          </div>
        </div>

        {/* Source segmented control */}
        <div className="flex flex-col gap-2">
          <span className="text-[15px] leading-[20px] font-normal text-[var(--text-secondary)]">
            Kaynak
          </span>
          <div className="bg-[var(--bg-subtle)] p-1 rounded-[14px] grid grid-cols-2 sm:grid-cols-4 gap-1">
            {ALL_SOURCES.map((s) => {
              const active = source === s;
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSource(s)}
                  className={`focus-ring min-h-[44px] px-2 rounded-[10px] text-[12.5px] leading-[16px] whitespace-nowrap transition-colors duration-150 cursor-pointer ${
                    active
                      ? 'bg-[var(--bg-card)] font-semibold text-[var(--text-primary)]'
                      : 'font-medium text-[var(--text-secondary)]'
                  }`}
                >
                  {MEAL_SOURCE_LABELS[s]}
                </button>
              );
            })}
          </div>
          <p className="text-[13px] leading-[18px] text-[var(--text-secondary)]">
            {source === 'ev'
              ? 'Ev yemeği bütçeden düşmez, maliyet yalnızca bilgi olarak gösterilir.'
              : 'Bu harcama aylık bütçenden otomatik düşer.'}
          </p>
        </div>

        <Input
          label={source === 'ev' ? 'Tahmini maliyet (bilgi amaçlı)' : 'Ödenen tutar'}
          inputMode="decimal"
          suffix="₺"
          value={costStr}
          helperText={`Güncel tutar: ${formatTry(displayedCost)}`}
          onChange={(e) => {
            setCostManuallyEdited(true);
            setCostStr(e.target.value);
          }}
        />
      </div>
    </BottomSheet>
  );
}
