import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Check,
  Droplets,
  Flame,
  Minus,
  Plus,
  RotateCcw,
  ShieldAlert,
  Target,
  Wallet,
} from 'lucide-react';
import type {
  ActivityLevel,
  ApprovedTargetOverride,
  GoalType,
  UserProfile,
} from '../../types/app';
import { calculateNutritionTargets } from '../../utils/calculations';
import {
  ACTIVITY_OPTIONS,
  GOAL_OPTIONS,
  formatDecimal,
  formatInt,
  formatTry,
  parseTurkishNumber,
} from '../../utils/format';
import { FullScreenDetailShell } from '../overview/details/FullScreenDetailShell';
import { Input } from '../ui/Input';

interface GoalsDetailPageProps {
  profile: UserProfile;
  approvedTargetOverride: ApprovedTargetOverride | null;
  onSaveProfile: (next: UserProfile) => void;
  onClearApprovedOverride: () => void;
  onClose: () => void;
}

const BUDGET_PRESETS = [8000, 10000, 12000, 15000, 20000];

export function GoalsDetailPage({
  profile,
  approvedTargetOverride,
  onSaveProfile,
  onClearApprovedOverride,
  onClose,
}: GoalsDetailPageProps) {
  const [goal, setGoal] = useState<GoalType>(profile.goal);
  const [activityLevel, setActivityLevel] = useState<ActivityLevel>(
    profile.activityLevel
  );
  const [goalWeightStr, setGoalWeightStr] = useState(
    profile.goalWeightKg ? formatDecimal(profile.goalWeightKg) : ''
  );
  const [waterTarget, setWaterTarget] = useState(profile.waterTargetGlasses);
  const [budgetStr, setBudgetStr] = useState(String(profile.monthlyBudgetTry));
  const [manualCalStr, setManualCalStr] = useState(
    profile.manualTargets ? String(profile.manualTargets.calories) : ''
  );
  const [manualProStr, setManualProStr] = useState(
    profile.manualTargets ? String(profile.manualTargets.protein) : ''
  );
  const [manualCarbStr, setManualCarbStr] = useState(
    profile.manualTargets ? String(profile.manualTargets.carbs) : ''
  );
  const [manualFatStr, setManualFatStr] = useState(
    profile.manualTargets ? String(profile.manualTargets.fat) : ''
  );
  const [useManualTargets, setUseManualTargets] = useState(
    Boolean(profile.manualTargets)
  );
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    setGoal(profile.goal);
    setActivityLevel(profile.activityLevel);
    setGoalWeightStr(profile.goalWeightKg ? formatDecimal(profile.goalWeightKg) : '');
    setWaterTarget(profile.waterTargetGlasses);
    setBudgetStr(String(profile.monthlyBudgetTry));
    setUseManualTargets(Boolean(profile.manualTargets));
    setManualCalStr(profile.manualTargets ? String(profile.manualTargets.calories) : '');
    setManualProStr(profile.manualTargets ? String(profile.manualTargets.protein) : '');
    setManualCarbStr(profile.manualTargets ? String(profile.manualTargets.carbs) : '');
    setManualFatStr(profile.manualTargets ? String(profile.manualTargets.fat) : '');
  }, [profile]);

  const draftProfile: UserProfile = useMemo(() => {
    const parsedGoalW = parseTurkishNumber(goalWeightStr);
    const parsedBudget = parseTurkishNumber(budgetStr);
    const mCal = parseTurkishNumber(manualCalStr);
    const mPro = parseTurkishNumber(manualProStr);
    const mCarb = parseTurkishNumber(manualCarbStr);
    const mFat = parseTurkishNumber(manualFatStr);

    const hasValidManual =
      useManualTargets &&
      mCal !== null &&
      mCal > 0 &&
      mPro !== null &&
      mCarb !== null &&
      mFat !== null;

    return {
      ...profile,
      goal,
      activityLevel,
      goalWeightKg:
        parsedGoalW !== null && parsedGoalW > 0
          ? Math.round(parsedGoalW * 10) / 10
          : undefined,
      waterTargetGlasses: waterTarget,
      monthlyBudgetTry:
        parsedBudget !== null && parsedBudget >= 0
          ? Math.round(parsedBudget)
          : profile.monthlyBudgetTry,
      manualTargets: hasValidManual
        ? {
            calories: Math.round(mCal),
            protein: Math.round(mPro),
            carbs: Math.round(mCarb),
            fat: Math.round(mFat),
          }
        : null,
    };
  }, [
    profile,
    goal,
    activityLevel,
    goalWeightStr,
    waterTarget,
    budgetStr,
    useManualTargets,
    manualCalStr,
    manualProStr,
    manualCarbStr,
    manualFatStr,
  ]);

  const liveCalc = useMemo(
    () => calculateNutritionTargets(draftProfile),
    [draftProfile]
  );

  const handleSave = () => {
    const parsedBudget = parseTurkishNumber(budgetStr);
    if (parsedBudget === null || parsedBudget < 0 || parsedBudget > 500000) {
      setErrorMsg('Geçerli bir aylık bütçe gir.');
      return;
    }
    if (useManualTargets || liveCalc.autoTargetBlocked) {
      const mCal = parseTurkishNumber(manualCalStr);
      const mPro = parseTurkishNumber(manualProStr);
      const mCarb = parseTurkishNumber(manualCarbStr);
      const mFat = parseTurkishNumber(manualFatStr);
      if (
        useManualTargets &&
        (mCal === null ||
          mCal < 800 ||
          mPro === null ||
          mCarb === null ||
          mFat === null)
      ) {
        setErrorMsg('Özel makro hedeflerini eksiksiz doldur.');
        return;
      }
    }
    setErrorMsg('');
    onSaveProfile(draftProfile);
    onClose();
  };

  return (
    <FullScreenDetailShell
      pageId="goals-detail"
      title="Hedefler"
      headerTitle="Hedefler"
      backLabel="Ben"
      dateLabel={
        GOAL_OPTIONS.find((g) => g.value === goal)?.label ?? 'Kilo kontrolü'
      }
      heroValue={
        liveCalc.targets ? (
          <span>{formatInt(liveCalc.targets.calories)} kcal</span>
        ) : (
          <span>Özel hedef</span>
        )
      }
      heroSubtitle={
        liveCalc.targets
          ? `Protein ${formatInt(liveCalc.targets.protein)} g · Karb ${formatInt(liveCalc.targets.carbs)} g · Yağ ${formatInt(liveCalc.targets.fat)} g`
          : 'Otomatik hesaplama güvenlik nedeniyle kapalı'
      }
      bottomBar={
        <div className="flex flex-col gap-2">
          {errorMsg ? (
            <span className="text-[13px] font-medium text-[var(--color-error)] text-center">
              {errorMsg}
            </span>
          ) : null}
          <button
            type="button"
            data-testid="goals-save-btn"
            onClick={handleSave}
            className="btn-primary-ios focus-ring w-full min-h-[50px] rounded-[16px] text-[16px] font-semibold cursor-pointer"
          >
            Hedefleri kaydet
          </button>
        </div>
      }
      onClose={onClose}
    >
      {/* 1. Primary Goal */}
      <section className="flex flex-col gap-2.5">
        <div className="flex items-center gap-2 px-0.5">
          <Target className="w-4 h-4 text-[var(--accent)]" />
          <h2 className="text-[13.5px] font-semibold text-[var(--text-primary)]">
            Ana beslenme hedefi
          </h2>
        </div>

        <div className="flex flex-col gap-2">
          {GOAL_OPTIONS.map((opt) => {
            const active = goal === opt.value;
            const preview = calculateNutritionTargets({
              ...draftProfile,
              goal: opt.value,
              manualTargets: null,
            });
            return (
              <button
                key={opt.value}
                type="button"
                data-testid={`goal-option-${opt.value}`}
                onClick={() => setGoal(opt.value)}
                className={`pressable focus-ring w-full min-h-[64px] px-4 py-3 rounded-[22px] border text-left flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                  active
                    ? 'border-[var(--accent)] bg-[var(--accent)]/10'
                    : 'ios-card hover:bg-[var(--bg-subtle)]/40'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[15px] font-semibold text-[var(--text-primary)]">
                      {opt.label}
                    </span>
                    <span className="text-[12px] text-[var(--text-secondary)]">
                      {opt.deltaLabel}
                    </span>
                  </div>
                  <p className="text-[12.5px] text-[var(--text-secondary)] mt-0.5">
                    {opt.detail}
                  </p>
                </div>
                <div className="flex items-center gap-2.5 shrink-0 tabular-nums">
                  {preview.targets ? (
                    <span className="text-[13px] font-bold text-[var(--text-primary)]">
                      {formatInt(preview.targets.calories)} kcal
                    </span>
                  ) : null}
                  {active ? (
                    <span className="w-6 h-6 rounded-full bg-[var(--accent)] text-white flex items-center justify-center">
                      <Check className="w-3.5 h-3.5" strokeWidth={2.6} />
                    </span>
                  ) : null}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 2. Activity Level */}
      <section className="flex flex-col gap-2.5">
        <div className="flex items-center gap-2 px-0.5">
          <Activity className="w-4 h-4 text-[var(--color-calorie)]" />
          <h2 className="text-[13.5px] font-semibold text-[var(--text-primary)]">
            Haftalık aktivite düzeyi
          </h2>
        </div>

        <div className="ios-card overflow-hidden divide-y divide-[var(--border-line)]">
          {ACTIVITY_OPTIONS.map((opt) => {
            const active = activityLevel === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                data-testid={`activity-option-${opt.value}`}
                onClick={() => setActivityLevel(opt.value)}
                className={`focus-ring w-full min-h-[58px] px-4 py-2.5 flex items-center justify-between gap-3 text-left cursor-pointer transition-colors ${
                  active ? 'bg-[var(--accent)]/10' : 'hover:bg-[var(--bg-subtle)]/35'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[14.5px] font-semibold text-[var(--text-primary)]">
                      {opt.label}
                    </span>
                    <span className="text-[12px] text-[var(--text-secondary)]">
                      {opt.multiplierText}
                    </span>
                  </div>
                  <p className="text-[12px] text-[var(--text-secondary)] mt-0.5">
                    {opt.detail}
                  </p>
                </div>
                {active ? (
                  <span className="w-6 h-6 rounded-full bg-[var(--accent)] text-white flex items-center justify-center shrink-0">
                    <Check className="w-3.5 h-3.5" strokeWidth={2.6} />
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </section>

      {/* 3. Target Weight, Water & Budget */}
      <section className="ios-card p-4 flex flex-col gap-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            label="Hedef kilo"
            inputMode="decimal"
            suffix="kg"
            placeholder="Örn. 61"
            value={goalWeightStr}
            onChange={(e) => setGoalWeightStr(e.target.value)}
          />
          <Input
            label="Aylık mutfak bütçesi"
            inputMode="numeric"
            suffix="₺"
            value={budgetStr}
            onChange={(e) => setBudgetStr(e.target.value)}
          />
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {BUDGET_PRESETS.map((preset) => {
            const active = Number(budgetStr) === preset;
            return (
              <button
                key={preset}
                type="button"
                onClick={() => setBudgetStr(String(preset))}
                className={`pressable focus-ring min-h-[44px] px-3.5 rounded-full text-[12px] font-semibold tabular-nums cursor-pointer ${
                  active
                    ? 'bg-[var(--accent)] text-white'
                    : 'bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                }`}
              >
                {formatTry(preset)}
              </button>
            );
          })}
        </div>

        <div className="pt-2 border-t border-[var(--border-line)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="w-8 h-8 rounded-[9px] flex items-center justify-center shrink-0"
              style={{
                backgroundColor: 'var(--color-water-soft)',
                color: 'var(--color-water)',
              }}
            >
              <Droplets className="w-4 h-4" />
            </span>
            <div>
              <div className="text-[14.5px] font-semibold text-[var(--text-primary)]">
                Günlük su hedefi
              </div>
              <div className="text-[12px] text-[var(--text-secondary)] tabular-nums">
                {formatInt(waterTarget * 250)} ml / gün
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 tabular-nums">
            <button
              type="button"
              onClick={() => setWaterTarget((w) => Math.max(4, w - 1))}
              className="pressable focus-ring w-[44px] h-[44px] rounded-[11px] bg-[var(--bg-subtle)] text-[var(--text-primary)] flex items-center justify-center cursor-pointer"
              aria-label="Su hedefini azalt"
            >
              <Minus className="w-4 h-4" />
            </button>
            <span className="min-w-[54px] text-center text-[14.5px] font-bold">
              {waterTarget} brd
            </span>
            <button
              type="button"
              onClick={() => setWaterTarget((w) => Math.min(20, w + 1))}
              className="pressable focus-ring w-[44px] h-[44px] rounded-[11px] bg-[var(--bg-subtle)] text-[var(--text-primary)] flex items-center justify-center cursor-pointer"
              aria-label="Su hedefini artır"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </div>
      </section>

      {/* 4. Manual Macro Override / Weekly Override Reset */}
      <section className="ios-card p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Flame className="w-4 h-4 text-[var(--color-protein)]" />
            <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
              Kalori ve makro hedefi
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setUseManualTargets((v) => !v)}
            className="pressable focus-ring min-h-[44px] px-3.5 rounded-full bg-[var(--bg-subtle)] text-[12.5px] font-semibold text-[var(--text-primary)] cursor-pointer"
          >
            {useManualTargets ? 'Otomatiğe dön' : 'Elle belirle'}
          </button>
        </div>

        {liveCalc.autoTargetBlocked ? (
          <div className="bg-[var(--bg-subtle)] rounded-[14px] p-3 flex items-start gap-2.5 text-[13px] text-[var(--text-secondary)]">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-[var(--color-carb)]" />
            <span>{liveCalc.blockReason}</span>
          </div>
        ) : null}

        {useManualTargets || liveCalc.autoTargetBlocked ? (
          <div className="grid grid-cols-2 gap-2.5">
            <Input
              label="Kalori (kcal)"
              inputMode="numeric"
              placeholder="1850"
              value={manualCalStr}
              onChange={(e) => setManualCalStr(e.target.value)}
            />
            <Input
              label="Protein (g)"
              inputMode="numeric"
              placeholder="110"
              value={manualProStr}
              onChange={(e) => setManualProStr(e.target.value)}
            />
            <Input
              label="Karbonhidrat (g)"
              inputMode="numeric"
              placeholder="190"
              value={manualCarbStr}
              onChange={(e) => setManualCarbStr(e.target.value)}
            />
            <Input
              label="Yağ (g)"
              inputMode="numeric"
              placeholder="60"
              value={manualFatStr}
              onChange={(e) => setManualFatStr(e.target.value)}
            />
          </div>
        ) : (
          <p className="text-[13px] leading-[19px] text-[var(--text-secondary)]">
            Boy, kilo, yaş ve hareket düzeyine göre günlük kalori ve makro hedeflerin otomatik hesaplanır.
          </p>
        )}

        {approvedTargetOverride ? (
          <button
            type="button"
            onClick={onClearApprovedOverride}
            className="pressable focus-ring min-h-[44px] px-3.5 rounded-[11px] bg-[var(--bg-subtle)] text-[13px] font-semibold text-[var(--text-primary)] inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>
              Haftalık onaylı hedefi sıfırla ({formatInt(approvedTargetOverride.calories)} kcal)
            </span>
          </button>
        ) : null}
      </section>
    </FullScreenDetailShell>
  );
}
