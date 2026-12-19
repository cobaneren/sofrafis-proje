import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Plus,
  Ruler,
  Scale,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { Sex, UserProfile, WeightEntry } from '../../types/app';
import { COMMON_ALLERGIES } from '../../utils/chef';
import { formatDecimal, parseTurkishNumber } from '../../utils/format';
import { FullScreenDetailShell } from '../overview/details/FullScreenDetailShell';
import { Input } from '../ui/Input';
import { SegmentedControl } from '../ui/SegmentedControl';
import { Switch } from '../ui/Switch';

interface MeasurementsDetailPageProps {
  profile: UserProfile;
  weights: WeightEntry[];
  todayKey: string;
  onSaveProfile: (next: UserProfile) => void;
  onAddWeight: (weightKg: number, dateKey: string) => void;
  onClose: () => void;
}

export function MeasurementsDetailPage({
  profile,
  weights,
  todayKey,
  onSaveProfile,
  onAddWeight,
  onClose,
}: MeasurementsDetailPageProps) {
  const [name, setName] = useState(profile.name);
  const [sex, setSex] = useState<Sex>(profile.sex);
  const [ageStr, setAgeStr] = useState(String(profile.age));
  const [heightStr, setHeightStr] = useState(String(profile.heightCm));
  const [weightStr, setWeightStr] = useState(formatDecimal(profile.weightKg));
  const [isPregnant, setIsPregnant] = useState(profile.isPregnant);
  const [isBreastfeeding, setIsBreastfeeding] = useState(profile.isBreastfeeding);
  const [allergyDraft, setAllergyDraft] = useState<string[]>(profile.allergies ?? []);
  const [customAllergy, setCustomAllergy] = useState('');
  const [quickWeightStr, setQuickWeightStr] = useState(
    formatDecimal(profile.weightKg)
  );
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    setName(profile.name);
    setSex(profile.sex);
    setAgeStr(String(profile.age));
    setHeightStr(String(profile.heightCm));
    setWeightStr(formatDecimal(profile.weightKg));
    setQuickWeightStr(formatDecimal(profile.weightKg));
    setIsPregnant(profile.isPregnant);
    setIsBreastfeeding(profile.isBreastfeeding);
    setAllergyDraft(profile.allergies ?? []);
  }, [profile]);

  const draftProfile: UserProfile = useMemo(() => {
    const parsedAge = parseTurkishNumber(ageStr) ?? profile.age;
    const parsedHeight = parseTurkishNumber(heightStr) ?? profile.heightCm;
    const parsedWeight = parseTurkishNumber(weightStr) ?? profile.weightKg;
    return {
      ...profile,
      name: name.trim(),
      sex,
      age: Math.round(parsedAge),
      heightCm: Math.round(parsedHeight),
      weightKg: Math.round(parsedWeight * 10) / 10,
      isPregnant: sex === 'female' ? isPregnant : false,
      isBreastfeeding: sex === 'female' ? isBreastfeeding : false,
      allergies: allergyDraft,
      onboardingCompleted: true,
    };
  }, [
    profile,
    name,
    sex,
    ageStr,
    heightStr,
    weightStr,
    isPregnant,
    isBreastfeeding,
    allergyDraft,
  ]);

  const bmi = useMemo(() => {
    if (!draftProfile.heightCm || !draftProfile.weightKg) return null;
    const hM = draftProfile.heightCm / 100;
    return Math.round((draftProfile.weightKg / (hM * hM)) * 10) / 10;
  }, [draftProfile.heightCm, draftProfile.weightKg]);

  const bmiBand = useMemo(() => {
    if (!bmi) return { label: '—', color: 'var(--text-secondary)' };
    if (bmi < 18.5) return { label: 'Düşük kilo', color: 'var(--color-carb-text)' };
    if (bmi < 25) return { label: 'Normal aralık', color: 'var(--color-budget-text)' };
    if (bmi < 30) return { label: 'Fazla kilolu', color: 'var(--color-carb-text)' };
    return { label: 'Yüksek', color: 'var(--color-protein)' };
  }, [bmi]);

  const handleQuickLogWeight = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseTurkishNumber(quickWeightStr);
    if (parsed === null || parsed < 25 || parsed > 280) return;
    const rounded = Math.round(parsed * 10) / 10;
    setWeightStr(formatDecimal(rounded));
    onAddWeight(rounded, todayKey);
  };

  const handleAddCustomAllergy = () => {
    const clean = customAllergy.trim();
    if (!clean) return;
    if (!allergyDraft.some((a) => a.toLowerCase() === clean.toLowerCase())) {
      setAllergyDraft((prev) => [...prev, clean]);
    }
    setCustomAllergy('');
  };

  const handleSave = () => {
    const nextErrors: Record<string, string> = {};
    const age = parseTurkishNumber(ageStr);
    const height = parseTurkishNumber(heightStr);
    const weight = parseTurkishNumber(weightStr);

    if (age === null || age < 10 || age > 110) {
      nextErrors.age = '10 ile 110 arasında bir yaş gir.';
    }
    if (height === null || height < 100 || height > 240) {
      nextErrors.height = '100 ile 240 cm arasında boy gir.';
    }
    if (weight === null || weight < 25 || weight > 300) {
      nextErrors.weight = 'Geçerli bir kilo gir.';
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    onSaveProfile(draftProfile);
    onClose();
  };

  return (
    <FullScreenDetailShell
      pageId="measurements-detail"
      title="Ölçüler"
      headerTitle="Vücut Ölçüleri"
      backLabel="Ben"
      dateLabel={`${draftProfile.heightCm} cm · ${draftProfile.age} yaş`}
      heroValue={<span>{formatDecimal(draftProfile.weightKg)} kg</span>}
      heroSubtitle={bmi ? `BMI ${formatDecimal(bmi)} · ${bmiBand.label}` : 'Ölçülerini güncel tut'}
      bottomBar={
        <button
          type="button"
          data-testid="measurements-save-btn"
          onClick={handleSave}
          className="btn-primary-ios focus-ring w-full min-h-[50px] rounded-[16px] text-[16px] font-semibold cursor-pointer"
        >
          Ölçüleri kaydet
        </button>
      }
      onClose={onClose}
    >
      {/* 1. Weight Trend + Quick Today Log */}
      <section className="ios-card p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Scale className="w-4 h-4 text-[var(--accent)]" />
            <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
              Hızlı tartım
            </h2>
          </div>
          <span
            className="text-[12px] font-semibold tabular-nums"
            style={{ color: bmiBand.color }}
          >
            {weights.length > 0 ? `${weights.length} kayıt` : ''}
            {weights.length > 0 && bmi ? ' · ' : ''}
            {bmi ? `BMI ${formatDecimal(bmi)} · ${bmiBand.label}` : ''}
          </span>
        </div>

        <form
          onSubmit={handleQuickLogWeight}
          className="flex items-center gap-2"
        >
          <input
            type="text"
            inputMode="decimal"
            value={quickWeightStr}
            onChange={(e) => setQuickWeightStr(e.target.value)}
            placeholder="Bugünkü kilo (ör. 63,8)"
            className="flex-1 min-w-0 h-[46px] px-3.5 rounded-[14px] bg-[var(--bg-subtle)] text-[16px] font-semibold text-[var(--text-primary)] tabular-nums focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/40"
          />
          <button
            type="submit"
            className="btn-secondary-ios pressable focus-ring h-[46px] px-4 rounded-[14px] text-[14px] font-semibold cursor-pointer shrink-0"
          >
            Tartım ekle
          </button>
        </form>
      </section>

      {/* 2. Body Metrics */}
      <section className="ios-card p-4 flex flex-col gap-4">
        <div className="flex items-center gap-2">
          <Ruler className="w-4 h-4 text-[var(--color-calorie)]" />
          <h2 className="text-[14.5px] font-semibold text-[var(--text-primary)]">
            Kişisel ölçüler
          </h2>
        </div>

        <Input
          label="Adın"
          placeholder="Örn. Zeynep"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />

        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium text-[var(--text-secondary)]">
            Cinsiyet
          </span>
          <SegmentedControl<Sex>
            ariaLabel="Cinsiyet"
            value={sex}
            onChange={(val) => {
              setSex(val);
              if (val === 'male') {
                setIsPregnant(false);
                setIsBreastfeeding(false);
              }
            }}
            options={[
              { value: 'female', label: 'Kadın' },
              { value: 'male', label: 'Erkek' },
            ]}
          />
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          <Input
            label="Yaş"
            inputMode="numeric"
            value={ageStr}
            error={errors.age}
            onChange={(e) => {
              setAgeStr(e.target.value);
              setErrors((p) => ({ ...p, age: '' }));
            }}
          />
          <Input
            label="Boy (cm)"
            inputMode="numeric"
            value={heightStr}
            error={errors.height}
            onChange={(e) => {
              setHeightStr(e.target.value);
              setErrors((p) => ({ ...p, height: '' }));
            }}
          />
          <Input
            label="Kilo (kg)"
            inputMode="decimal"
            value={weightStr}
            error={errors.weight}
            onChange={(e) => {
              setWeightStr(e.target.value);
              setErrors((p) => ({ ...p, weight: '' }));
            }}
          />
        </div>

        {sex === 'female' ? (
          <div className="bg-[var(--bg-subtle)] rounded-[14px] overflow-hidden divide-y divide-[var(--border-line)]">
            <Switch
              checked={isPregnant}
              onChange={setIsPregnant}
              label="Hamilelik"
            />
            <Switch
              checked={isBreastfeeding}
              onChange={setIsBreastfeeding}
              label="Emzirme"
            />
          </div>
        ) : null}
      </section>

      {/* 3. Allergies & Dietary Exclusions */}
      <section className="ios-card p-4 flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-[var(--color-carb)]" />
          <h2 className="text-[14.5px] font-semibold text-[var(--text-primary)]">
            Alerjiler ve kaçınılanlar
          </h2>
        </div>

        <div className="flex flex-wrap gap-2">
          {COMMON_ALLERGIES.map((item) => {
            const selected = allergyDraft.some(
              (a) => a.toLowerCase() === item.toLowerCase()
            );
            return (
              <button
                key={item}
                type="button"
                onClick={() =>
                  setAllergyDraft((prev) =>
                    selected
                      ? prev.filter((a) => a.toLowerCase() !== item.toLowerCase())
                      : [...prev, item]
                  )
                }
                className={`pressable focus-ring min-h-[44px] px-3.5 rounded-full text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer border ${
                  selected
                    ? 'border-[var(--color-error)] bg-[var(--color-error-soft)] text-[var(--color-error)]'
                    : 'border-[var(--border-line)] bg-[var(--bg-subtle)]/50 text-[var(--text-primary)]'
                }`}
              >
                {selected ? <Check className="w-3.5 h-3.5" strokeWidth={2.4} /> : null}
                <span>{item}</span>
              </button>
            );
          })}
        </div>

        {allergyDraft.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {allergyDraft.map((item) => (
              <span
                key={item}
                className="inline-flex items-center pl-3.5 pr-0 py-0 min-h-[44px] rounded-full bg-[var(--color-error-soft)] text-[var(--color-error)] text-[12.5px] font-semibold"
              >
                <span>{item}</span>
                <button
                  type="button"
                  onClick={() =>
                    setAllergyDraft((prev) => prev.filter((a) => a !== item))
                  }
                  aria-label={`${item} çıkar`}
                  className="focus-ring min-w-[44px] min-h-[44px] rounded-full inline-flex items-center justify-center cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" strokeWidth={2.2} />
                </button>
              </span>
            ))}
          </div>
        ) : null}

        <div className="flex items-center gap-2">
          <input
            type="text"
            value={customAllergy}
            onChange={(e) => setCustomAllergy(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddCustomAllergy();
              }
            }}
            placeholder="Başka alerji ekle (ör. kivi)"
            className="flex-1 h-[44px] px-3.5 rounded-[14px] bg-[var(--bg-subtle)] text-[14px] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/40"
          />
          <button
            type="button"
            onClick={handleAddCustomAllergy}
            className="pressable focus-ring h-[44px] px-3.5 rounded-[12px] bg-[var(--bg-subtle)] text-[var(--text-primary)] text-[13px] font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Ekle</span>
          </button>
        </div>
      </section>
    </FullScreenDetailShell>
  );
}
