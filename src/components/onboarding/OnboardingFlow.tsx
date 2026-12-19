import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Info,
  ShieldAlert,
} from 'lucide-react';
import type { ActivityLevel, GoalType, Sex, ThemeMode, UserProfile } from '../../types/app';
import { calculateNutritionTargets } from '../../utils/calculations';
import { getRemainingDaysInMonth, toLocalDateKey } from '../../utils/date';
import {
  ACTIVITY_OPTIONS,
  GOAL_OPTIONS,
  formatInt,
  formatTry,
  parseTurkishNumber,
} from '../../utils/format';
import { BrandMark } from '../layout/AppShell';
import { Button } from '../ui/Button';
import { Switch } from '../ui/Switch';

interface OnboardingFlowProps {
  initialProfile: UserProfile;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onComplete: (profile: UserProfile, includeDemoData: boolean) => void;
  onQuickDemo: () => void;
}

type StepId = 'basics' | 'body' | 'goals' | 'budget';

const STEPS: StepId[] = ['basics', 'body', 'goals', 'budget'];
const BUDGET_PRESETS = [8000, 12000, 18000];

const STEP_COPY: Record<StepId, { title: string; subtitle: string }> = {
  basics: {
    title: 'Seni tanıyalım',
    subtitle: 'Günlük ihtiyacını doğru hesaplamam için temel bilgiler.',
  },
  body: {
    title: 'Ölçülerin',
    subtitle: 'Boy ve güncel kilon güvenli kalori hedefi için kullanılır.',
  },
  goals: {
    title: 'Hareket ve hedefin',
    subtitle: 'Tempo ve makro dağılımını buna göre ayarlayalım.',
  },
  budget: {
    title: 'Mutfak bütçen',
    subtitle: 'Önerilerini aylık bütçene uyacak şekilde dengeleyelim.',
  },
};

export function OnboardingFlow({
  initialProfile,
  theme,
  onToggleTheme,
  onComplete,
  onQuickDemo,
}: OnboardingFlowProps) {
  const [name, setName] = useState(initialProfile.name);
  const [sex, setSex] = useState<Sex>(initialProfile.sex);
  const [ageStr, setAgeStr] = useState(String(initialProfile.age));
  const [heightStr, setHeightStr] = useState(String(initialProfile.heightCm));
  const [weightStr, setWeightStr] = useState(String(initialProfile.weightKg));
  const [isPregnant, setIsPregnant] = useState(initialProfile.isPregnant);
  const [isBreastfeeding, setIsBreastfeeding] = useState(initialProfile.isBreastfeeding);
  const [activityLevel, setActivityLevel] = useState<ActivityLevel>(initialProfile.activityLevel);
  const [goal, setGoal] = useState<GoalType>(initialProfile.goal);
  const [budgetStr, setBudgetStr] = useState(String(initialProfile.monthlyBudgetTry));
  const [includeDemo, setIncludeDemo] = useState(false);

  const [stepIndex, setStepIndex] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const currentStep = STEPS[stepIndex] ?? 'basics';
  const progressPct = Math.round(((stepIndex + 1) / STEPS.length) * 100);

  const draftProfile: UserProfile = useMemo(() => {
    const parsedAge = parseTurkishNumber(ageStr) ?? 28;
    const parsedHeight = parseTurkishNumber(heightStr) ?? 165;
    const parsedWeight = parseTurkishNumber(weightStr) ?? 64;
    const parsedBudget = parseTurkishNumber(budgetStr) ?? 12000;

    return {
      ...initialProfile,
      name: name.trim(),
      sex,
      age: Math.round(parsedAge),
      heightCm: Math.round(parsedHeight),
      weightKg: Math.round(parsedWeight * 10) / 10,
      activityLevel,
      goal,
      isPregnant: sex === 'female' ? isPregnant : false,
      isBreastfeeding: sex === 'female' ? isBreastfeeding : false,
      monthlyBudgetTry: Math.max(0, Math.round(parsedBudget)),
      onboardingCompleted: true,
    };
  }, [
    initialProfile,
    name,
    sex,
    ageStr,
    heightStr,
    weightStr,
    activityLevel,
    goal,
    isPregnant,
    isBreastfeeding,
    budgetStr,
  ]);

  const calc = useMemo(() => calculateNutritionTargets(draftProfile), [draftProfile]);
  const todayKey = toLocalDateKey();
  const remainingDays = getRemainingDaysInMonth(todayKey);
  const dailyBudgetPreview = Math.floor(draftProfile.monthlyBudgetTry / remainingDays);

  const handleBack = () => {
    setError(null);
    setStepIndex((prev) => Math.max(0, prev - 1));
  };

  const handleContinue = () => {
    setError(null);
    if (currentStep === 'basics') {
      const age = parseTurkishNumber(ageStr);
      if (age === null || age < 10 || age > 110) {
        setError('10 ile 110 arasında bir yaş gir.');
        return;
      }
      setStepIndex(1);
      return;
    }

    if (currentStep === 'body') {
      const height = parseTurkishNumber(heightStr);
      const weight = parseTurkishNumber(weightStr);
      if (height === null || height < 100 || height > 240) {
        setError('100 ile 240 cm arasında bir boy gir.');
        return;
      }
      if (weight === null || weight < 25 || weight > 300) {
        setError('25 ile 300 kg arasında bir kilo gir (ör. 68,5).');
        return;
      }
      setStepIndex(2);
      return;
    }

    if (currentStep === 'goals') {
      setStepIndex(3);
      return;
    }

    const budget = parseTurkishNumber(budgetStr);
    if (budget === null || budget < 500 || budget > 500000) {
      setError('En az 500 ₺ olacak şekilde aylık mutfak bütçeni gir.');
      return;
    }
    onComplete(draftProfile, includeDemo);
  };

  const stepCopy = STEP_COPY[currentStep];

  return (
    <div
      data-testid="onboarding-flow"
      className="relative min-h-dvh flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)] overflow-x-clip"
    >

      {/* Header */}
      <header className="sticky top-0 z-30 pt-safe bg-[var(--bg-canvas)]/95 border-b border-[var(--border-line)]">
        <div className="max-w-[560px] mx-auto h-[54px] px-5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <BrandMark size={26} />
            <span className="font-display text-[17px] leading-[21px] font-extrabold tracking-[-0.025em] text-[var(--text-primary)]">
              SofraFiş
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onQuickDemo}
              className="pressable focus-ring min-h-[44px] px-3 rounded-[12px] text-[13px] leading-[18px] font-semibold text-[var(--accent-text)] bg-[var(--accent-soft)] cursor-pointer whitespace-nowrap"
            >
              Demo ile incele
            </button>
          </div>
        </div>

        {/* 4-Step Progress Bar */}
        <div className="max-w-[560px] mx-auto px-5 pb-2.5">
          <div className="h-[3px] w-full rounded-full bg-[var(--bg-subtle)] overflow-hidden">
            <div
              className="h-full w-full rounded-full bg-[var(--accent)] origin-left transition-transform duration-300"
              style={{ transform: `scaleX(${progressPct / 100})` }}
            />
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-[560px] mx-auto px-5 pt-6 pb-[132px] flex flex-col gap-5">
        <div>
          <p
            data-testid="onboarding-step-label"
            className="text-[13px] leading-[18px] font-semibold text-[var(--accent-text)] tabular-nums"
          >
            Adım {stepIndex + 1} / {STEPS.length}
          </p>
          <h1 className="text-large-title text-[var(--text-primary)] mt-1">
            {stepCopy.title}
          </h1>
          <p className="mt-1.5 text-[15px] leading-[21px] text-[var(--text-secondary)]">
            {stepCopy.subtitle}
          </p>
        </div>

        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={currentStep}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="flex flex-col gap-4"
          >
            {/* Screen 1: Basics (Name + Sex + Age) */}
            {currentStep === 'basics' ? (
              <div className="ios-card p-5 flex flex-col gap-4">
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="onboarding-name-input"
                    className="text-[14px] font-semibold text-[var(--text-primary)]"
                  >
                    Adın <span className="font-normal text-[var(--text-secondary)]">(isteğe bağlı)</span>
                  </label>
                  <input
                    id="onboarding-name-input"
                    type="text"
                    placeholder="Ör. Zeynep"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="focus-ring w-full h-[50px] rounded-[14px] bg-[var(--bg-subtle)] px-4 text-[17px] leading-[22px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/75"
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <span className="text-[14px] font-semibold text-[var(--text-primary)]">
                    Cinsiyet
                  </span>
                  <div className="grid grid-cols-2 gap-2.5">
                    {(
                      [
                        { value: 'female', label: 'Kadın' },
                        { value: 'male', label: 'Erkek' },
                      ] as const
                    ).map((opt) => {
                      const active = sex === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => {
                            setSex(opt.value);
                            if (opt.value === 'male') {
                              setIsPregnant(false);
                              setIsBreastfeeding(false);
                            }
                          }}
                          className={`pressable focus-ring min-h-[50px] rounded-[14px] border text-[16px] font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                            active
                              ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent-text)]'
                              : 'bg-[var(--bg-subtle)] border-transparent text-[var(--text-primary)]'
                          }`}
                        >
                          {active ? <Check className="w-4 h-4 shrink-0" strokeWidth={2.4} /> : null}
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="onboarding-age-input"
                    className="text-[14px] font-semibold text-[var(--text-primary)]"
                  >
                    Yaş
                  </label>
                  <input
                    id="onboarding-age-input"
                    type="text"
                    inputMode="numeric"
                    placeholder="Ör. 28"
                    value={ageStr}
                    onChange={(e) => {
                      setAgeStr(e.target.value);
                      setError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleContinue();
                    }}
                    className="focus-ring w-full h-[50px] rounded-[14px] bg-[var(--bg-subtle)] px-4 text-[17px] leading-[22px] text-[var(--text-primary)] tabular-nums"
                  />
                </div>
              </div>
            ) : null}

            {/* Screen 2: Body (Height + Weight + optional Special Period) */}
            {currentStep === 'body' ? (
              <div className="ios-card p-5 flex flex-col gap-4">
                <div className="grid grid-cols-2 gap-3">
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="onboarding-height-input"
                      className="text-[14px] font-semibold text-[var(--text-primary)]"
                    >
                      Boy
                    </label>
                    <div className="relative flex items-center">
                      <input
                        id="onboarding-height-input"
                        type="text"
                        inputMode="numeric"
                        placeholder="168"
                        value={heightStr}
                        onChange={(e) => {
                          setHeightStr(e.target.value);
                          setError(null);
                        }}
                        className="focus-ring w-full h-[50px] rounded-[14px] bg-[var(--bg-subtle)] pl-4 pr-11 text-[17px] text-[var(--text-primary)] tabular-nums"
                      />
                      <span className="absolute right-3.5 text-[14px] text-[var(--text-secondary)] pointer-events-none">
                        cm
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="onboarding-weight-input"
                      className="text-[14px] font-semibold text-[var(--text-primary)]"
                    >
                      Kilo
                    </label>
                    <div className="relative flex items-center">
                      <input
                        id="onboarding-weight-input"
                        type="text"
                        inputMode="decimal"
                        placeholder="64,5"
                        value={weightStr}
                        onChange={(e) => {
                          setWeightStr(e.target.value);
                          setError(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleContinue();
                        }}
                        className="focus-ring w-full h-[50px] rounded-[14px] bg-[var(--bg-subtle)] pl-4 pr-11 text-[17px] text-[var(--text-primary)] tabular-nums"
                      />
                      <span className="absolute right-3.5 text-[14px] text-[var(--text-secondary)] pointer-events-none">
                        kg
                      </span>
                    </div>
                  </div>
                </div>

                {sex === 'female' ? (
                  <div className="pt-3 border-t border-[var(--border-line)] flex flex-col gap-2">
                    <span className="text-[14px] font-semibold text-[var(--text-primary)]">
                      Özel dönem <span className="font-normal text-[var(--text-secondary)]">(güvenlik kontrolü)</span>
                    </span>
                    <div className="flex flex-col gap-2">
                      {[
                        { label: 'Normal dönem', p: false, b: false },
                        { label: 'Hamilelik dönemindeyim', p: true, b: false },
                        { label: 'Emzirme dönemindeyim', p: false, b: true },
                      ].map((opt) => {
                        const active = isPregnant === opt.p && isBreastfeeding === opt.b;
                        return (
                          <button
                            key={opt.label}
                            type="button"
                            onClick={() => {
                              setIsPregnant(opt.p);
                              setIsBreastfeeding(opt.b);
                            }}
                            className={`pressable focus-ring min-h-[48px] px-4 rounded-[14px] border text-left text-[15px] font-semibold flex items-center justify-between cursor-pointer transition-colors ${
                              active
                                ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent-text)]'
                                : 'bg-[var(--bg-subtle)] border-transparent text-[var(--text-primary)]'
                            }`}
                          >
                            <span>{opt.label}</span>
                            {active ? <Check className="w-4 h-4 shrink-0" strokeWidth={2.4} /> : null}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* Screen 3: Activity + Goal */}
            {currentStep === 'goals' ? (
              <div className="flex flex-col gap-4">
                <div className="ios-card p-4 flex flex-col gap-2">
                  <span className="text-[14px] font-semibold text-[var(--text-primary)] px-1">
                    Hedefin
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {GOAL_OPTIONS.map((opt) => {
                      const active = goal === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setGoal(opt.value)}
                          className={`pressable focus-ring min-h-[68px] px-2 py-2.5 rounded-[14px] border flex flex-col items-center justify-center text-center gap-0.5 cursor-pointer transition-colors ${
                            active
                              ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent-text)]'
                              : 'bg-[var(--bg-subtle)] border-transparent text-[var(--text-primary)]'
                          }`}
                        >
                          <span className="text-[14px] leading-[18px] font-semibold">
                            {opt.label}
                          </span>
                          <span className="text-[12px] leading-[14px] text-[var(--text-secondary)]">
                            {opt.value === 'lose' ? '-%15' : opt.value === 'gain' ? '+%10' : 'Dengeli'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="ios-card p-4 flex flex-col gap-2">
                  <span className="text-[14px] font-semibold text-[var(--text-primary)] px-1">
                    Hareket düzeyin
                  </span>
                  <div className="flex flex-col gap-2">
                    {ACTIVITY_OPTIONS.map((opt) => {
                      const active = activityLevel === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setActivityLevel(opt.value)}
                          className={`pressable focus-ring min-h-[52px] px-4 py-2.5 rounded-[14px] border text-left flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                            active
                              ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent-text)]'
                              : 'bg-[var(--bg-subtle)] border-transparent text-[var(--text-primary)]'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-[15px] leading-[19px] font-semibold">
                              {opt.label}
                            </div>
                            <div className="text-[12px] leading-[16px] text-[var(--text-secondary)] truncate">
                              {opt.detail}
                            </div>
                          </div>
                          {active ? (
                            <Check className="w-4 h-4 shrink-0" strokeWidth={2.4} aria-hidden="true" />
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : null}

            {/* Screen 4: Budget + Live Summary + Demo Switch (default false) */}
            {currentStep === 'budget' ? (
              <div className="flex flex-col gap-3.5">
                <div className="ios-card p-4 flex flex-col gap-3">
                  <label
                    htmlFor="onboarding-budget-input"
                    className="text-[14px] font-semibold text-[var(--text-primary)]"
                  >
                    Aylık mutfak bütçesi
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {BUDGET_PRESETS.map((amt) => {
                      const active = draftProfile.monthlyBudgetTry === amt;
                      return (
                        <button
                          key={amt}
                          type="button"
                          onClick={() => {
                            setBudgetStr(String(amt));
                            setError(null);
                          }}
                          className={`pressable focus-ring min-h-[44px] rounded-[12px] border text-[13px] font-semibold tabular-nums cursor-pointer transition-colors ${
                            active
                              ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent-text)]'
                              : 'bg-[var(--bg-subtle)] border-transparent text-[var(--text-primary)]'
                          }`}
                        >
                          {formatTry(amt)}
                        </button>
                      );
                    })}
                  </div>
                  <div className="relative flex items-center">
                    <input
                      id="onboarding-budget-input"
                      type="text"
                      inputMode="decimal"
                      placeholder="12000"
                      value={budgetStr}
                      onChange={(e) => {
                        setBudgetStr(e.target.value);
                        setError(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleContinue();
                      }}
                      className="focus-ring w-full h-[50px] rounded-[14px] bg-[var(--bg-subtle)] pl-4 pr-10 text-[17px] text-[var(--text-primary)] tabular-nums"
                    />
                    <span className="absolute right-3.5 text-[15px] font-semibold text-[var(--text-secondary)] pointer-events-none">
                      ₺
                    </span>
                  </div>
                </div>

                {calc.autoTargetBlocked ? (
                  <div
                    role="alert"
                    className="ios-card p-4 flex items-start gap-3"
                  >
                    <ShieldAlert
                      className="w-5 h-5 text-[var(--color-error)] shrink-0 mt-0.5"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <p className="text-[15px] leading-[20px] font-semibold text-[var(--text-primary)]">
                        Uzman yönlendirmesi gerekli
                      </p>
                      <p className="mt-1 text-[13px] leading-[18px] text-[var(--text-secondary)]">
                        {calc.blockReason}
                      </p>
                    </div>
                  </div>
                ) : calc.targets ? (
                  <div className="surface-hero-card p-5 flex flex-col gap-3.5">
                    <div className="flex items-baseline justify-between gap-3">
                      <div>
                        <div className="text-[12.5px] leading-[17px] font-medium text-[var(--text-secondary)]">
                          Hesaplanan günlük hedef
                        </div>
                        <div className="mt-0.5 flex items-baseline gap-1.5 tabular-nums">
                          <span className="font-display text-[32px] leading-[36px] font-extrabold tracking-[-0.03em] text-[var(--text-primary)]">
                            {formatInt(calc.targets.calories)}
                          </span>
                          <span className="text-[14px] font-semibold text-[var(--color-calorie)]">
                            kcal
                          </span>
                        </div>
                      </div>
                      <div className="text-right text-[12.5px] leading-[18px] text-[var(--text-secondary)] tabular-nums">
                        <div>Günlük bütçe</div>
                        <div className="font-semibold text-[var(--text-primary)]">
                          {formatTry(dailyBudgetPreview)}
                        </div>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-[var(--border-line)] grid grid-cols-3 gap-2 text-center tabular-nums">
                      <div>
                        <div className="text-[12px] font-semibold text-[var(--color-protein)]">
                          Protein
                        </div>
                        <div className="font-display text-[17px] font-bold text-[var(--text-primary)]">
                          {formatInt(calc.targets.protein)} g
                        </div>
                      </div>
                      <div className="border-x border-[var(--border-line)]">
                        <div className="text-[12px] font-semibold text-[var(--color-carb-text)]">
                          Karb
                        </div>
                        <div className="font-display text-[17px] font-bold text-[var(--text-primary)]">
                          {formatInt(calc.targets.carbs)} g
                        </div>
                      </div>
                      <div>
                        <div className="text-[12px] font-semibold text-[var(--color-fat-text)]">
                          Yağ
                        </div>
                        <div className="font-display text-[17px] font-bold text-[var(--text-primary)]">
                          {formatInt(calc.targets.fat)} g
                        </div>
                      </div>
                    </div>

                    {calc.clampedToBmr ? (
                      <p className="text-[12px] leading-[17px] text-[var(--text-secondary)]">
                        Kalori hedefin güvenli alt sınırın altına düşürülmedi.
                      </p>
                    ) : null}
                  </div>
                ) : null}

                <div className="ios-card overflow-hidden">
                  <Switch
                    checked={includeDemo}
                    onChange={setIncludeDemo}
                    label="Örnek verilerle başla"
                    description="Türk mutfağı ve market fişi örneklerini yükle, istediğin an sil."
                  />
                </div>

                <p className="flex items-start gap-2 text-[12px] leading-[17px] text-[var(--text-secondary)] px-1">
                  <Info className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.75} aria-hidden="true" />
                  <span>Bu hesaplama genel bilgilendirme amaçlıdır, tıbbi tavsiye değildir.</span>
                </p>
              </div>
            ) : null}
          </motion.div>
        </AnimatePresence>
      </main>

      {/* Fixed Bottom Navigation */}
      <footer className="fixed bottom-0 left-0 right-0 z-30 bg-[var(--bg-canvas)]/96 border-t border-[var(--border-line)] pb-safe">
        <div className="max-w-[560px] mx-auto px-5 py-3.5 flex flex-col gap-2.5">
          {error ? (
            <p role="alert" className="text-[13px] leading-[18px] font-medium text-[var(--color-error)]">
              {error}
            </p>
          ) : null}

          <div className="flex items-center gap-2.5">
            {stepIndex > 0 ? (
              <Button
                variant="secondary"
                onClick={handleBack}
                className="min-h-[48px] px-4 shrink-0"
                aria-label="Önceki adım"
              >
                <ArrowLeft className="w-4 h-4" strokeWidth={2.2} aria-hidden="true" />
                <span>Geri</span>
              </Button>
            ) : null}

            <Button
              variant="primary"
              data-testid={currentStep === 'budget' ? 'onboarding-finish' : 'onboarding-next'}
              onClick={handleContinue}
              className="min-h-[48px] flex-1 min-w-0"
            >
              <span>{currentStep === 'budget' ? 'Başla' : 'Devam et'}</span>
              {currentStep === 'budget' ? null : (
                <ArrowRight className="w-4 h-4" strokeWidth={2.2} aria-hidden="true" />
              )}
            </Button>
          </div>
        </div>
      </footer>
    </div>
  );
}
