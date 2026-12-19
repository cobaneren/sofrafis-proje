import { useMemo, useRef, useState } from 'react';
import {
  Calendar,
  Check,
  ChevronDown,
  Package,
  Plus,
  Search,
  Trash2,
  Utensils,
} from 'lucide-react';
import type {
  ExpenseCategory,
  ExpenseEntry,
  FoodUnit,
  MealEntry,
  MealPeriod,
  MealSource,
  PantryItem,
  ReceiptLineItem,
} from '../../types/app';
import { TURKISH_FOOD_CATALOG, type TurkishFoodPreset } from '../../data/turkishFoods';
import { scaleNutritionByPortion } from '../../utils/calculations';
import { formatTurkishDateLabel } from '../../utils/date';
import {
  EXPENSE_CATEGORY_LABELS,
  MEAL_PERIOD_LABELS,
  MEAL_SOURCE_LABELS,
  UNIT_LABELS,
  formatDecimal,
  formatInt,
  formatTry,
  parseTurkishNumber,
} from '../../utils/format';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Select } from '../ui/Select';

interface ManualEntryViewProps {
  todayKey: string;
  defaultPeriod: MealPeriod;
  initialBarcode?: string;
  onSaveMeal: (meal: Omit<MealEntry, 'id' | 'createdAt' | 'linkedExpenseId'>) => void;
  onSaveReceiptExpense: (
    expense: Omit<ExpenseEntry, 'id' | 'createdAt'>,
    pantryAdds: Array<Omit<PantryItem, 'id' | 'sourceExpenseId'>>
  ) => void;
  onCancel: () => void;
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
const ALL_EXP_CATS: ExpenseCategory[] = ['market', 'disarida', 'kahve', 'atistirmalik'];

export function ManualEntryView({
  todayKey,
  defaultPeriod,
  initialBarcode,
  onSaveMeal,
  onSaveReceiptExpense,
  onCancel,
}: ManualEntryViewProps) {
  const [entryType, setEntryType] = useState<'meal' | 'receipt'>('meal');
  const [date, setDate] = useState(todayKey);
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const submitLockRef = useRef(false);

  const [query, setQuery] = useState('');
  const [name, setName] = useState('');
  const [period, setPeriod] = useState<MealPeriod>(defaultPeriod);
  const [source, setSource] = useState<MealSource>(initialBarcode ? 'atistirmalik' : 'ev');
  const [unit, setUnit] = useState<FoodUnit>(initialBarcode ? 'gram' : 'porsiyon');
  const [amountStr, setAmountStr] = useState(initialBarcode ? '100' : '1');
  const [calStr, setCalStr] = useState('');
  const [proStr, setProStr] = useState('');
  const [carbStr, setCarbStr] = useState('');
  const [fatStr, setFatStr] = useState('');
  const [fiberStr, setFiberStr] = useState('');
  const [sugarStr, setSugarStr] = useState('');
  const [saltStr, setSaltStr] = useState('');
  const [costStr, setCostStr] = useState('');

  const [selectedPreset, setSelectedPreset] = useState<TurkishFoodPreset | null>(null);

  const [expCategory, setExpCategory] = useState<ExpenseCategory>('market');
  const [merchant, setMerchant] = useState('');
  const [draftLines, setDraftLines] = useState<
    Array<{ id: string; name: string; qtyLabel: string; priceStr: string }>
  >([{ id: 'l-1', name: '', qtyLabel: '', priceStr: '' }]);

  const [error, setError] = useState<string | null>(null);

  const filteredCatalog = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('tr-TR');
    if (!q) return TURKISH_FOOD_CATALOG.slice(0, 4);
    return TURKISH_FOOD_CATALOG.filter((item) =>
      item.name.toLocaleLowerCase('tr-TR').includes(q)
    ).slice(0, 5);
  }, [query]);

  const formattedDateText = useMemo(
    () => formatTurkishDateLabel(date, todayKey),
    [date, todayKey]
  );

  const applyPreset = (preset: TurkishFoodPreset) => {
    setSelectedPreset(preset);
    setName(preset.name);
    setPeriod(preset.defaultPeriod);
    setSource(preset.defaultSource);
    setUnit(preset.unit);
    setAmountStr(formatDecimal(preset.amount));
    setCalStr(String(preset.calories));
    setProStr(String(preset.protein));
    setCarbStr(String(preset.carbs));
    setFatStr(String(preset.fat));
    setFiberStr(formatDecimal(preset.fiber));
    setSugarStr(formatDecimal(preset.sugar));
    setSaltStr(formatDecimal(preset.salt));
    setCostStr(String(preset.costTry));
    setError(null);
  };

  const handleAmountChange = (raw: string) => {
    setAmountStr(raw);
    setError(null);
    if (!selectedPreset) return;
    const nextAmt = parseTurkishNumber(raw);
    if (nextAmt === null || nextAmt <= 0) return;

    const scaled = scaleNutritionByPortion(
      {
        baseAmount: selectedPreset.amount,
        baseCalories: selectedPreset.calories,
        baseProtein: selectedPreset.protein,
        baseCarbs: selectedPreset.carbs,
        baseFat: selectedPreset.fat,
        baseFiber: selectedPreset.fiber,
        baseSugar: selectedPreset.sugar,
        baseSalt: selectedPreset.salt,
        baseCostTry: selectedPreset.costTry,
      },
      nextAmt
    );
    setCalStr(String(scaled.calories));
    setProStr(String(scaled.protein));
    setCarbStr(String(scaled.carbs));
    setFatStr(String(scaled.fat));
    setFiberStr(formatDecimal(scaled.fiber));
    setSugarStr(formatDecimal(scaled.sugar));
    setSaltStr(formatDecimal(scaled.salt));
    setCostStr(String(scaled.costTry));
  };

  const optionalSummary = useMemo(() => {
    const parts: string[] = [];
    const amt = parseTurkishNumber(amountStr);
    if (amt && amt > 0 && (amt !== 1 || unit !== 'porsiyon')) {
      parts.push(`${formatDecimal(amt)} ${UNIT_LABELS[unit]}`);
    }
    const pro = parseTurkishNumber(proStr);
    const carb = parseTurkishNumber(carbStr);
    const fat = parseTurkishNumber(fatStr);
    if (pro && pro > 0) parts.push(`${Math.round(pro)}g P`);
    if (carb && carb > 0) parts.push(`${Math.round(carb)}g K`);
    if (fat && fat > 0) parts.push(`${Math.round(fat)}g Y`);
    const cost = parseTurkishNumber(costStr);
    if (cost && cost > 0) parts.push(`${Math.round(cost)} ₺`);
    return parts.join(' · ');
  }, [amountStr, unit, proStr, carbStr, fatStr, costStr]);

  const handleSaveMealClick = () => {
    if (submitLockRef.current) return;
    const cal = parseTurkishNumber(calStr);
    if (cal === null || cal < 0) {
      setError('Kalori değeri gir (ör. 320). Diğer alanlar isteğe bağlıdır.');
      return;
    }

    const fallbackName = initialBarcode
      ? `Barkodlu ürün (${initialBarcode})`
      : `${MEAL_PERIOD_LABELS[period]} öğünü`;
    const resolvedName = name.trim() || fallbackName;

    const rawAmt = parseTurkishNumber(amountStr);
    const safeAmt = rawAmt !== null && rawAmt > 0 ? Math.round(rawAmt * 100) / 100 : 1;

    const pro = Math.max(0, Math.round(parseTurkishNumber(proStr) ?? 0));
    const carb = Math.max(0, Math.round(parseTurkishNumber(carbStr) ?? 0));
    const fat = Math.max(0, Math.round(parseTurkishNumber(fatStr) ?? 0));
    const fiber = Math.max(0, Math.round((parseTurkishNumber(fiberStr) ?? 0) * 10) / 10);
    const sugar = Math.max(0, Math.round((parseTurkishNumber(sugarStr) ?? 0) * 10) / 10);
    const salt = Math.max(0, Math.round((parseTurkishNumber(saltStr) ?? 0) * 10) / 10);
    const cost = Math.max(0, Math.round(parseTurkishNumber(costStr) ?? 0));

    submitLockRef.current = true;
    onSaveMeal({
      date: date || todayKey,
      period,
      name: resolvedName,
      amount: safeAmt,
      unit,
      baseAmount: selectedPreset ? selectedPreset.amount : safeAmt,
      baseCalories: selectedPreset ? selectedPreset.calories : Math.round(cal),
      baseProtein: selectedPreset ? selectedPreset.protein : pro,
      baseCarbs: selectedPreset ? selectedPreset.carbs : carb,
      baseFat: selectedPreset ? selectedPreset.fat : fat,
      baseFiber: selectedPreset ? selectedPreset.fiber : fiber,
      baseSugar: selectedPreset ? selectedPreset.sugar : sugar,
      baseSalt: selectedPreset ? selectedPreset.salt : salt,
      baseCostTry: selectedPreset ? selectedPreset.costTry : cost,
      calories: Math.round(cal),
      protein: pro,
      carbs: carb,
      fat,
      fiber,
      sugar,
      salt,
      barcode: initialBarcode,
      source,
      costTry: cost,
    });
  };

  const receiptTotal = draftLines.reduce((sum, l) => {
    const p = parseTurkishNumber(l.priceStr);
    return sum + (p && p > 0 ? p : 0);
  }, 0);

  const handleSaveReceiptClick = () => {
    if (submitLockRef.current) return;
    const validItems: ReceiptLineItem[] = [];
    for (let i = 0; i < draftLines.length; i += 1) {
      const line = draftLines[i];
      const price = parseTurkishNumber(line.priceStr);
      const itemName = line.name.trim();
      if (!itemName && (!price || price <= 0)) continue;
      if (price === null || price <= 0) {
        setError('Tutar alanı geçerli bir sayı olmalı (ör. 125).');
        return;
      }
      validItems.push({
        name:
          itemName ||
          merchant.trim() ||
          (expCategory === 'market' ? `Market ürünü ${i + 1}` : EXPENSE_CATEGORY_LABELS[expCategory]),
        qtyLabel: line.qtyLabel.trim() || undefined,
        priceTry: Math.round(price),
      });
    }

    if (validItems.length === 0) {
      setError('En az bir harcama tutarı gir.');
      return;
    }

    const total = validItems.reduce((acc, i) => acc + i.priceTry, 0);
    const title =
      merchant.trim() ||
      (expCategory === 'market' ? 'Market alışverişi' : EXPENSE_CATEGORY_LABELS[expCategory]);
    const effectiveDate = date || todayKey;

    const pantryAdds =
      expCategory === 'market'
        ? validItems.map((it) => ({
            name: it.name,
            qtyLabel: it.qtyLabel || '1 adet',
            priceTry: it.priceTry,
            addedDate: effectiveDate,
          }))
        : [];

    submitLockRef.current = true;
    onSaveReceiptExpense(
      {
        date: effectiveDate,
        category: expCategory,
        title,
        merchant: merchant.trim() || undefined,
        amountTry: total,
        items: validItems,
      },
      pantryAdds
    );
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Top Row: Entry Type + Auto-Today Date Switch */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div role="radiogroup" aria-label="Elle kayıt türü" className="flex items-center gap-2">
          {(
            [
              { value: 'meal', label: 'Öğün', Icon: Utensils },
              { value: 'receipt', label: 'Harcama', Icon: Package },
            ] as const
          ).map(({ value, label, Icon }) => {
            const selected = entryType === value;
            return (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => {
                  setEntryType(value);
                  setError(null);
                }}
                className={`pressable focus-ring min-h-[44px] px-4 rounded-full inline-flex items-center gap-2 text-[14px] font-semibold cursor-pointer transition-colors ${
                  selected
                    ? 'bg-[var(--accent)] text-white'
                    : 'bg-[var(--bg-card)] text-[var(--text-secondary)] border border-[var(--surface-border)]'
                }`}
              >
                <Icon className="w-4 h-4" strokeWidth={2} aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setDatePickerOpen((prev) => !prev)}
          data-testid="manual-date-toggle"
          className="focus-ring min-h-[44px] px-3 rounded-[12px] bg-[var(--bg-subtle)] inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--text-primary)] cursor-pointer active:opacity-75"
        >
          <Calendar className="w-4 h-4 text-[var(--accent)] shrink-0" strokeWidth={1.9} aria-hidden="true" />
          <span>{formattedDateText}</span>
        </button>
      </div>

      {datePickerOpen ? (
        <div className="ios-card p-3.5 flex items-center gap-3">
          <div className="flex-1 min-w-0">
            <Input
              label="Kayıt tarihi"
              type="date"
              value={date}
              onChange={(e) => {
                setDate(e.target.value || todayKey);
              }}
            />
          </div>
          {date !== todayKey ? (
            <button
              type="button"
              onClick={() => {
                setDate(todayKey);
                setDatePickerOpen(false);
              }}
              className="focus-ring min-h-[44px] px-3 mt-5 rounded-[12px] bg-[var(--accent-soft)] text-[var(--accent)] text-[13px] font-semibold shrink-0 cursor-pointer"
            >
              Bugüne dön
            </button>
          ) : null}
        </div>
      ) : null}

      {entryType === 'meal' ? (
        <div className="flex flex-col gap-5">
          {/* Optional Quick Preset Search */}
          <div className="flex flex-col gap-2.5">
            <div className="relative flex items-center">
              <Search
                className="w-4 h-4 text-[var(--text-secondary)] absolute left-3.5 pointer-events-none"
                strokeWidth={1.9}
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="Hazır yemek ara"
                placeholder="Hazır listeden seç (isteğe bağlı)..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="surface-well focus-ring w-full h-[46px] rounded-[14px] pl-10 pr-3.5 text-[15px] leading-[20px] font-normal text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/70"
              />
            </div>

            {!query.trim() ? (
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar -mx-1 px-1 pb-0.5">
                {filteredCatalog.map((preset) => {
                  const selected = selectedPreset?.id === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyPreset(preset)}
                      className={`pressable focus-ring shrink-0 min-h-[44px] px-3.5 rounded-[12px] border text-[13px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                        selected
                          ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--text-primary)]'
                          : 'bg-[var(--bg-elevated)] border-[var(--border-line)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <span>{preset.name}</span>
                      <span className="text-[12px] opacity-75 tabular-nums">
                        {formatInt(preset.calories)}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : filteredCatalog.length > 0 ? (
              <div className="ios-card overflow-hidden">
                {filteredCatalog.map((preset, idx) => {
                  const selected = selectedPreset?.id === preset.id;
                  return (
                    <div key={preset.id}>
                      {idx > 0 ? <div className="inset-divider-full" aria-hidden="true" /> : null}
                      <button
                        type="button"
                        onClick={() => applyPreset(preset)}
                        className="focus-ring w-full min-h-[46px] px-4 py-2 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-[var(--bg-subtle)]/35 transition-colors"
                      >
                        <span className="text-[15px] leading-[20px] font-medium text-[var(--text-primary)] truncate">
                          {preset.name}
                        </span>
                        <span className="flex items-center gap-2 shrink-0 tabular-nums">
                          <span className="text-[13px] leading-[18px] font-normal text-[var(--text-secondary)]">
                            {formatInt(preset.calories)} kcal
                          </span>
                          {selected ? (
                            <Check
                              className="w-4 h-4 text-[var(--accent)]"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          ) : null}
                        </span>
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>

          {initialBarcode ? (
            <div className="surface-well rounded-[14px] px-4 py-3 text-[13px] leading-[18px] text-[var(--text-secondary)] tabular-nums">
              Barkod <strong className="font-semibold text-[var(--text-primary)]">{initialBarcode}</strong> için kalori değerini gir.
            </div>
          ) : null}

          {/* Clean Core Fields: Calories (required) + Meal Period + Optional Name */}
          <div className="ios-card p-4 flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-3">
              <Input
                label="Kalori (zorunlu)"
                inputMode="numeric"
                suffix="kcal"
                placeholder="Ör. 350"
                value={calStr}
                onChange={(e) => {
                  setSelectedPreset(null);
                  setCalStr(e.target.value);
                  if (error) setError(null);
                }}
              />
              <Select
                label="Öğün"
                value={period}
                onChange={(e) => setPeriod(e.target.value as MealPeriod)}
              >
                {ALL_PERIODS.map((p) => (
                  <option key={p} value={p}>
                    {MEAL_PERIOD_LABELS[p]}
                  </option>
                ))}
              </Select>
            </div>

            <Input
              label="Yemek adı (isteğe bağlı)"
              placeholder={`Ör. Ev yapımı menemen (${MEAL_PERIOD_LABELS[period]})`}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError(null);
              }}
            />
          </div>

          {/* Collapsible Optional Details */}
          <div className="ios-card overflow-hidden">
            <button
              type="button"
              data-testid="manual-optional-details-toggle"
              aria-expanded={detailsOpen}
              onClick={() => setDetailsOpen((prev) => !prev)}
              className="focus-ring w-full min-h-[52px] px-4 py-3 flex items-center justify-between gap-3 text-left cursor-pointer active:bg-[var(--bg-subtle)]/40 transition-colors"
            >
              <div className="min-w-0">
                <div className="text-[15px] leading-[20px] font-semibold text-[var(--text-primary)]">
                  Detay ekle (isteğe bağlı)
                </div>
                <div className="text-[13px] leading-[18px] text-[var(--text-secondary)] truncate tabular-nums">
                  {optionalSummary || 'Makro, porsiyon, mikro değer ve maliyet'}
                </div>
              </div>
              <ChevronDown
                className={`w-5 h-5 text-[var(--text-secondary)] shrink-0 transition-transform ${
                  detailsOpen ? 'rotate-180' : ''
                }`}
                strokeWidth={1.9}
                aria-hidden="true"
              />
            </button>

            {detailsOpen ? (
              <div className="px-4 pb-4 pt-2 border-t border-[var(--border-line)] flex flex-col gap-4">
                <div className="grid grid-cols-2 gap-3">
                  <Input
                    label="Miktar"
                    inputMode="decimal"
                    placeholder="1"
                    value={amountStr}
                    onChange={(e) => handleAmountChange(e.target.value)}
                  />
                  <Select
                    label="Birim"
                    value={unit}
                    onChange={(e) => setUnit(e.target.value as FoodUnit)}
                  >
                    {ALL_UNITS.map((u) => (
                      <option key={u} value={u}>
                        {UNIT_LABELS[u]}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <Input
                    label="Protein (g)"
                    inputMode="numeric"
                    placeholder="0"
                    value={proStr}
                    onChange={(e) => {
                      setSelectedPreset(null);
                      setProStr(e.target.value);
                    }}
                  />
                  <Input
                    label="Karb (g)"
                    inputMode="numeric"
                    placeholder="0"
                    value={carbStr}
                    onChange={(e) => {
                      setSelectedPreset(null);
                      setCarbStr(e.target.value);
                    }}
                  />
                  <Input
                    label="Yağ (g)"
                    inputMode="numeric"
                    placeholder="0"
                    value={fatStr}
                    onChange={(e) => {
                      setSelectedPreset(null);
                      setFatStr(e.target.value);
                    }}
                  />
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <Input
                    label="Lif (g)"
                    inputMode="decimal"
                    placeholder="0"
                    value={fiberStr}
                    onChange={(e) => {
                      setSelectedPreset(null);
                      setFiberStr(e.target.value);
                    }}
                  />
                  <Input
                    label="Şeker (g)"
                    inputMode="decimal"
                    placeholder="0"
                    value={sugarStr}
                    onChange={(e) => {
                      setSelectedPreset(null);
                      setSugarStr(e.target.value);
                    }}
                  />
                  <Input
                    label="Tuz (g)"
                    inputMode="decimal"
                    placeholder="0"
                    value={saltStr}
                    onChange={(e) => {
                      setSelectedPreset(null);
                      setSaltStr(e.target.value);
                    }}
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <Select
                    label="Kaynak"
                    value={source}
                    onChange={(e) => setSource(e.target.value as MealSource)}
                  >
                    {ALL_SOURCES.map((s) => (
                      <option key={s} value={s}>
                        {MEAL_SOURCE_LABELS[s]}
                      </option>
                    ))}
                  </Select>

                  <Input
                    label={source === 'ev' ? 'Tahmini maliyet' : 'Ödenen tutar'}
                    inputMode="decimal"
                    suffix="₺"
                    placeholder="0"
                    value={costStr}
                    helperText={source === 'ev' ? 'Bütçeden düşmez' : 'Bütçeden düşer'}
                    onChange={(e) => setCostStr(e.target.value)}
                  />
                </div>
              </div>
            ) : null}
          </div>

          {error ? (
            <p role="alert" className="text-[13px] leading-[18px] font-normal text-[var(--color-error)]">
              {error}
            </p>
          ) : null}

          <div className="sticky -bottom-4 -mx-5 -mb-4 px-5 pt-3 pb-4 mt-1 bg-[var(--glass-sheet-bg)] border-t-[0.5px] border-black/[0.08] dark:border-white/[0.08] flex items-center gap-3 z-20">
            <Button variant="secondary" onClick={onCancel} className="shrink-0">
              Vazgeç
            </Button>
            <Button variant="primary" onClick={handleSaveMealClick} className="flex-1 min-w-0">
              Kaydet
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          {/* Expense Category Chips */}
          <div role="radiogroup" aria-label="Harcama kategorisi" className="flex flex-wrap items-center gap-2">
            {ALL_EXP_CATS.map((cat) => {
              const selected = expCategory === cat;
              const label = cat === 'disarida' ? 'Dışarıda' : EXPENSE_CATEGORY_LABELS[cat];
              return (
                <button
                  key={cat}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setExpCategory(cat)}
                  className={`pressable focus-ring min-h-[44px] px-4 rounded-full text-[14px] font-semibold cursor-pointer transition-colors ${
                    selected
                      ? 'bg-[var(--accent)] text-white'
                      : 'bg-[var(--bg-card)] text-[var(--text-secondary)] border border-[var(--surface-border)]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <Input
            label="Market veya mekan (isteğe bağlı)"
            placeholder="Ör. Migros, Pazar"
            value={merchant}
            onChange={(e) => setMerchant(e.target.value)}
          />

          {/* Airy Receipt Line Items */}
          <div className="flex flex-col gap-3">
            <div className="flex items-baseline justify-between">
              <span className="text-[15px] leading-[20px] font-medium text-[var(--text-secondary)]">
                Tutar ve ürünler
              </span>
              <span className="text-[15px] leading-[20px] font-semibold text-[var(--text-primary)] tabular-nums">
                Toplam {formatTry(receiptTotal)}
              </span>
            </div>

            {draftLines.map((line, idx) => (
              <div key={line.id} className="ios-card p-3.5 flex flex-col gap-2.5">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    inputMode="decimal"
                    aria-label={`Tutar ${idx + 1}`}
                    placeholder="Tutar ₺ (ör. 135)"
                    value={line.priceStr}
                    onChange={(e) => {
                      setDraftLines((prev) =>
                        prev.map((l) =>
                          l.id === line.id ? { ...l, priceStr: e.target.value } : l
                        )
                      );
                      if (error) setError(null);
                    }}
                    className="surface-well focus-ring flex-1 min-w-0 h-[46px] rounded-[12px] px-3.5 text-[15px] leading-[20px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/75 tabular-nums"
                  />
                  {draftLines.length > 1 ? (
                    <button
                      type="button"
                      onClick={() =>
                        setDraftLines((prev) => prev.filter((l) => l.id !== line.id))
                      }
                      aria-label={`Satır ${idx + 1} sil`}
                      className="min-w-[44px] min-h-[44px] rounded-[12px] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--color-error)] cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-5 h-5" strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    aria-label={`Ürün ${idx + 1}`}
                    placeholder="Ürün (isteğe bağlı)"
                    value={line.name}
                    onChange={(e) =>
                      setDraftLines((prev) =>
                        prev.map((l) => (l.id === line.id ? { ...l, name: e.target.value } : l))
                      )
                    }
                    className="surface-well focus-ring h-[44px] rounded-[12px] px-3 text-[14px] leading-[20px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/75"
                  />
                  <input
                    type="text"
                    aria-label={`Miktar ${idx + 1}`}
                    placeholder="Miktar (isteğe bağlı)"
                    value={line.qtyLabel}
                    onChange={(e) =>
                      setDraftLines((prev) =>
                        prev.map((l) =>
                          l.id === line.id ? { ...l, qtyLabel: e.target.value } : l
                        )
                      )
                    }
                    className="surface-well focus-ring h-[44px] rounded-[12px] px-3 text-[14px] leading-[20px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/75"
                  />
                </div>
              </div>
            ))}

            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                setDraftLines((prev) => [
                  ...prev,
                  { id: `l-${Date.now()}`, name: '', qtyLabel: '', priceStr: '' },
                ])
              }
              className="self-start -ml-2"
            >
              <Plus className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
              <span>Satır ekle</span>
            </Button>
          </div>

          <p className="text-[13px] leading-[18px] font-normal text-[var(--text-secondary)]">
            {expCategory === 'market'
              ? 'Market fişleri bütçene ve kilere işlenir, yemek günlüğüne eklenmez.'
              : 'Harcama doğrudan aylık bütçenden düşülür.'}
          </p>

          {error ? (
            <p role="alert" className="text-[13px] leading-[18px] font-normal text-[var(--color-error)]">
              {error}
            </p>
          ) : null}

          <div className="sticky -bottom-4 -mx-5 -mb-4 px-5 pt-3 pb-4 mt-1 bg-[var(--glass-sheet-bg)] border-t-[0.5px] border-black/[0.08] dark:border-white/[0.08] flex items-center gap-3 z-20">
            <Button variant="secondary" onClick={onCancel} className="shrink-0">
              Vazgeç
            </Button>
            <Button variant="primary" onClick={handleSaveReceiptClick} className="flex-1 min-w-0">
              Fişi kaydet
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
