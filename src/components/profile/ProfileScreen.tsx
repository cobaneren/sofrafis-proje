import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import type { User } from 'firebase/auth';
import {
  Check,
  ChevronRight,
  Clock,
  Cloud,
  Database,
  Flame,
  Info,
  LayoutGrid,
  LogIn,
  LogOut,
  Plus,
  RotateCcw,
  Ruler,
  ShieldCheck,
  Target,
  Trash2,
  Vibrate,
  Volume2,
} from 'lucide-react';
import type { StreakAndBadgesSummary } from '../../utils/progress';
import type {
  ApprovedTargetOverride,
  CoachMode,
  MacroTargets,
  ThemeMode,
  TimeFormat,
  UserPreferences,
  UserProfile,
  WeightEntry,
} from '../../types/app';
import { calculateNutritionTargets } from '../../utils/calculations';
import {
  ACTIVITY_OPTIONS,
  GOAL_OPTIONS,
  formatDecimal,
  formatInt,
  formatTry,
} from '../../utils/format';
import { triggerFeedback } from '../../utils/feedback';
import {
  AI_OWNER_EMAIL,
  fetchAiAccessStatus,
  grantAiAllowlistAccess,
  isAiOwnerUser,
  isValidEmailAddress,
  listAiAllowlist,
  revokeAiAllowlistAccess,
  type AiAccessStatus,
  type AiAllowlistRecord,
} from '../../utils/aiClient';
import { Switch } from '../ui/Switch';
import { WeightChart } from '../overview/WeightChart';
import { GoalsDetailPage } from './GoalsDetailPage';
import { MeasurementsDetailPage } from './MeasurementsDetailPage';

const TIMEZONE_OPTIONS = [
  { value: 'Europe/Istanbul', label: 'İstanbul (TRT)' },
  { value: 'Europe/Berlin', label: 'Berlin (CET)' },
  { value: 'Europe/Paris', label: 'Paris (CET)' },
  { value: 'Europe/London', label: 'Londra (GMT)' },
  { value: 'America/New_York', label: 'New York (EST)' },
  { value: 'UTC', label: 'UTC' },
];

interface ProfileScreenProps {
  todayKey: string;
  profile: UserProfile;
  targets: MacroTargets | null;
  weights: WeightEntry[];
  theme: ThemeMode;
  isDemoActive: boolean;
  fastingEnabled: boolean;
  coachMode: CoachMode;
  approvedTargetOverride: ApprovedTargetOverride | null;
  streakSummary?: StreakAndBadgesSummary;
  preferences: UserPreferences;
  authUser: User | null;
  authBusy: boolean;
  cloudSyncStatus: 'idle' | 'syncing' | 'synced' | 'error';
  onGoogleSignIn: () => void;
  onGoogleSignOut: () => void;
  onUpdatePreferences: (
    patch: Partial<{
      hapticsEnabled: boolean;
      soundEnabled: boolean;
      timeFormat: TimeFormat;
      timeZone: string;
    }>
  ) => void;
  onOpenCustomize: () => void;
  onSaveProfile: (profile: UserProfile) => void;
  onAddWeight: (weightKg: number, dateKey: string) => void;
  onToggleTheme: (origin?: { x: number; y: number }) => void;
  onToggleFastingEnabled: (enabled: boolean) => void;
  onChangeCoachMode: (mode: CoachMode) => void;
  onClearApprovedOverride: () => void;
  onClearDemo: () => void;
  onLoadDemo: () => void;
  onRestartOnboarding: () => void;
}

type ActiveDetail = null | 'goals' | 'measurements';

export function ProfileScreen({
  todayKey,
  profile,
  targets,
  weights,
  theme,
  isDemoActive,
  fastingEnabled,
  coachMode,
  approvedTargetOverride,
  streakSummary,
  preferences,
  authUser,
  authBusy,
  cloudSyncStatus,
  onGoogleSignIn,
  onGoogleSignOut,
  onUpdatePreferences,
  onOpenCustomize,
  onSaveProfile,
  onAddWeight,
  onToggleTheme,
  onToggleFastingEnabled,
  onChangeCoachMode,
  onClearApprovedOverride,
  onClearDemo,
  onLoadDemo,
  onRestartOnboarding,
}: ProfileScreenProps) {
  const [activeDetail, setActiveDetail] = useState<ActiveDetail>(null);
  const [quickWeightInput, setQuickWeightInput] = useState('');
  const [weightEditorOpen, setWeightEditorOpen] = useState(false);

  const isAiOwner = isAiOwnerUser(authUser);
  const [aiAccessStatus, setAiAccessStatus] = useState<AiAccessStatus | null>(null);
  const [allowlist, setAllowlist] = useState<AiAllowlistRecord[]>([]);
  const [allowlistLoading, setAllowlistLoading] = useState(false);
  const [allowEmailInput, setAllowEmailInput] = useState('');
  const [allowNoteInput, setAllowNoteInput] = useState('');
  const [allowSubmitting, setAllowSubmitting] = useState(false);
  const [allowError, setAllowError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!authUser) {
      setAiAccessStatus(null);
      setAllowlist([]);
      return;
    }
    void fetchAiAccessStatus().then((status) => {
      if (active) setAiAccessStatus(status);
    });
    if (isAiOwner && authUser.email) {
      setAllowlistLoading(true);
      void listAiAllowlist(authUser.email)
        .then((rows) => {
          if (active) setAllowlist(rows);
        })
        .catch(() => {
          if (active) setAllowError('İzin listesi yüklenemedi.');
        })
        .finally(() => {
          if (active) setAllowlistLoading(false);
        });
    } else {
      setAllowlist([]);
    }
    return () => {
      active = false;
    };
  }, [authUser, isAiOwner]);

  const handleGrantAiAccess = async () => {
    if (!authUser?.uid || !authUser.email || !isAiOwner || allowSubmitting) return;
    const trimmedEmail = allowEmailInput.trim().toLowerCase();
    if (!isValidEmailAddress(trimmedEmail)) {
      setAllowError('Geçerli bir e-posta adresi gir.');
      return;
    }
    setAllowError(null);
    setAllowSubmitting(true);
    try {
      const created = await grantAiAllowlistAccess({
        ownerUid: authUser.uid,
        ownerEmail: authUser.email,
        targetEmail: trimmedEmail,
        note: allowNoteInput,
      });
      triggerFeedback('success');
      setAllowlist((prev) => [
        created,
        ...prev.filter((item) => item.emailHash !== created.emailHash),
      ]);
      setAllowEmailInput('');
      setAllowNoteInput('');
    } catch (err) {
      setAllowError(err instanceof Error ? err.message : 'Erişim izni eklenemedi.');
    } finally {
      setAllowSubmitting(false);
    }
  };

  const handleRevokeAiAccess = async (emailHash: string) => {
    if (!isAiOwner) return;
    setAllowError(null);
    try {
      await revokeAiAllowlistAccess(emailHash);
      triggerFeedback('toggle');
      setAllowlist((prev) => prev.filter((item) => item.emailHash !== emailHash));
    } catch {
      setAllowError('Erişim izni kaldırılamadı.');
    }
  };

  const liveCalc = useMemo(() => calculateNutritionTargets(profile), [profile]);
  const effectiveTargets = targets ?? liveCalc.targets;

  const bmiValue = useMemo(() => {
    if (!profile.heightCm || !profile.weightKg) return null;
    const hM = profile.heightCm / 100;
    return Math.round((profile.weightKg / (hM * hM)) * 10) / 10;
  }, [profile.heightCm, profile.weightKg]);

  const currentGoalOption = useMemo(
    () => GOAL_OPTIONS.find((g) => g.value === profile.goal) ?? GOAL_OPTIONS[0],
    [profile.goal]
  );

  const currentActivityOption = useMemo(
    () =>
      ACTIVITY_OPTIONS.find((a) => a.value === profile.activityLevel) ??
      ACTIVITY_OPTIONS[2],
    [profile.activityLevel]
  );

  const initialLetter = (profile.name?.trim().charAt(0) || 'S').toLocaleUpperCase('tr-TR');

  const liveTimeText = useMemo(() => {
    try {
      return new Intl.DateTimeFormat('tr-TR', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: preferences.timeFormat === '12h',
        timeZone: preferences.timeZone,
      }).format(new Date());
    } catch {
      return new Intl.DateTimeFormat('tr-TR', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: preferences.timeFormat === '12h',
      }).format(new Date());
    }
  }, [preferences.timeFormat, preferences.timeZone]);

  const handleQuickLogWeight = () => {
    const parsed = Number(quickWeightInput.replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed < 25 || parsed > 300) return;
    triggerFeedback('success');
    onAddWeight(Math.round(parsed * 10) / 10, todayKey);
    setQuickWeightInput('');
    setWeightEditorOpen(false);
  };

  return (
    <div
      data-testid="profile-screen"
      className="w-full mx-auto flex flex-col gap-6"
    >
      {/* Profile Identity Row */}
      <section aria-label="Profil özeti" className="ios-card overflow-hidden">
        <button
          type="button"
          data-testid="profile-edit-identity"
          onClick={() => setActiveDetail('measurements')}
          className="focus-ring w-full min-h-[68px] px-4 py-3 flex items-center justify-between gap-3 text-left cursor-pointer active:bg-[var(--bg-subtle)]/50 transition-colors"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-12 h-12 rounded-full flex items-center justify-center text-[20px] font-bold text-white shrink-0"
              style={{ backgroundColor: 'var(--accent)' }}
              aria-hidden="true"
            >
              {initialLetter}
            </div>
            <div className="min-w-0">
              <div className="text-[17px] leading-[22px] font-semibold text-[var(--text-primary)] truncate">
                {profile.name?.trim() || 'Kullanıcı'}
              </div>
              <p className="text-[13px] leading-[18px] text-[var(--text-secondary)] truncate">
                {currentGoalOption.label} · {currentActivityOption.label}
              </p>
            </div>
          </div>
          <ChevronRight
            className="w-5 h-5 text-[var(--text-tertiary)] shrink-0"
            strokeWidth={1.9}
            aria-hidden="true"
          />
        </button>
      </section>

      {/* SECTION 1: GELİŞİM (Kilo grafiği, Ölçüler, Seri) */}
      <section aria-label="Gelişim" className="flex flex-col gap-2">
        <h2 className="ios-section-header">Gelişim</h2>

        {/* Inline Weight Chart Card */}
        <div className="ios-card p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-[17px] leading-[22px] font-semibold text-[var(--text-primary)]">
                Kilo takibi
              </h3>
              <p className="text-[13px] leading-[18px] text-[var(--text-secondary)] tabular-nums">
                {profile.goalWeightKg
                  ? `Hedef ${formatDecimal(profile.goalWeightKg)} kg`
                  : 'Son 7 ölçüm'}
              </p>
            </div>
            <button
              type="button"
              data-testid="profile-log-weight-toggle"
              onClick={() => {
                setWeightEditorOpen((prev) => !prev);
                setQuickWeightInput(String(profile.weightKg));
              }}
              className="focus-ring min-h-[44px] px-3 rounded-[12px] inline-flex items-center gap-1.5 text-[15px] font-semibold text-[var(--accent)] cursor-pointer active:opacity-70"
            >
              <Plus className="w-4 h-4" strokeWidth={1.9} />
              <span>Tartım ekle</span>
            </button>
          </div>

          {weightEditorOpen ? (
            <div className="flex items-center gap-2 pt-1">
              <input
                type="text"
                inputMode="decimal"
                aria-label="Güncel kilo (kg)"
                value={quickWeightInput}
                onChange={(e) => setQuickWeightInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleQuickLogWeight();
                }}
                placeholder={`${formatDecimal(profile.weightKg)} kg`}
                className="flex-1 min-h-[46px] px-3.5 rounded-[14px] bg-[var(--bg-subtle)] text-[17px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus-ring tabular-nums"
              />
              <button
                type="button"
                disabled={!quickWeightInput.trim()}
                onClick={handleQuickLogWeight}
                className="btn-primary-ios focus-ring min-h-[46px] px-4 rounded-[14px] text-[15px] font-semibold cursor-pointer"
              >
                Kaydet
              </button>
            </div>
          ) : null}

          <WeightChart entries={weights} goalWeightKg={profile.goalWeightKg} />
        </div>

        {/* Ölçüler & Seri Grouped List */}
        <div className="ios-card overflow-hidden">
          <button
            type="button"
            data-testid="section-olculer"
            onClick={() => setActiveDetail('measurements')}
            className="focus-ring w-full min-h-[56px] px-4 py-3 flex items-center justify-between gap-3 text-left cursor-pointer active:bg-[var(--bg-subtle)]/50 transition-colors"
          >
            <div className="flex items-center gap-3 min-w-0">
              <Ruler className="w-[20px] h-[20px] text-[var(--accent-text)] shrink-0" strokeWidth={1.85} aria-hidden="true" />
              <div className="min-w-0">
                <div className="text-[17px] leading-[22px] text-[var(--text-primary)]">
                  Ölçüler
                </div>
                <div className="text-[13px] leading-[18px] text-[var(--text-secondary)] tabular-nums truncate">
                  {formatDecimal(profile.weightKg)} kg · {profile.heightCm} cm
                  {bmiValue ? ` · BMI ${formatDecimal(bmiValue)}` : ''}
                </div>
              </div>
            </div>
            <ChevronRight
              className="w-5 h-5 text-[var(--text-tertiary)] shrink-0"
              strokeWidth={1.9}
              aria-hidden="true"
            />
          </button>
        </div>
      </section>

      {/* SECTION 2: HEDEFLER */}
      <section aria-label="Hedefler" className="flex flex-col gap-2">
        <h2 className="ios-section-header">Hedefler</h2>

        <div className="ios-card overflow-hidden">
          <button
            type="button"
            data-testid="section-hedefler"
            onClick={() => setActiveDetail('goals')}
            className="focus-ring w-full min-h-[64px] px-4 py-3.5 flex items-center justify-between gap-3 text-left cursor-pointer active:bg-[var(--bg-subtle)]/50 transition-colors"
          >
            <div className="flex items-center gap-3 min-w-0">
              <Target className="w-[20px] h-[20px] text-[var(--accent-text)] shrink-0" strokeWidth={1.85} aria-hidden="true" />
              <div className="min-w-0">
                <div className="text-[17px] leading-[22px] text-[var(--text-primary)]">
                  Kalori, makrolar, su ve bütçe
                </div>
                <div className="text-[13px] leading-[18px] text-[var(--text-secondary)] tabular-nums truncate">
                  {effectiveTargets
                    ? `${formatInt(effectiveTargets.calories)} kcal · P ${formatInt(effectiveTargets.protein)}g · K ${formatInt(effectiveTargets.carbs)}g · Y ${formatInt(effectiveTargets.fat)}g`
                    : 'Elle hedef ayarla'}
                  {' · '}
                  {profile.waterTargetGlasses} bardak · {formatTry(profile.monthlyBudgetTry)}
                </div>
              </div>
            </div>
            <ChevronRight
              className="w-5 h-5 text-[var(--text-tertiary)] shrink-0"
              strokeWidth={1.9}
              aria-hidden="true"
            />
          </button>
        </div>
      </section>

      {/* SECTION 3: TERCİHLER */}
      <section aria-label="Tercihler" className="flex flex-col gap-2">
        <h2 className="ios-section-header">Tercihler</h2>

        <div className="ios-card overflow-hidden">
          <Switch
            checked={theme === 'dark'}
            onChange={() => onToggleTheme()}
            label="Koyu tema"
            description="Saf siyah arka plan ve yüksek kontrast"
          />

          <div className="inset-divider-full" />

          {/* Coach Notes Mode */}
          <div
            className="px-4 py-3.5 flex flex-col gap-2.5"
            data-testid="profile-coach-setting"
          >
            <div className="flex flex-col gap-0.5">
              <span className="text-[17px] leading-[22px] text-[var(--text-primary)]">
                Koç notları
              </span>
              <span className="text-[13px] leading-[18px] text-[var(--text-secondary)]">
                Bugün ekranında günde en fazla iki kısa hatırlatma
              </span>
            </div>
            <div
              role="radiogroup"
              aria-label="Koç notları düzeyi"
              className="p-1 rounded-[12px] bg-[var(--bg-subtle)] grid grid-cols-3 gap-1"
            >
              {(
                [
                  { value: 'all', label: 'Açık' },
                  { value: 'important', label: 'Önemli' },
                  { value: 'off', label: 'Kapalı' },
                ] as const
              ).map((opt) => {
                const active = coachMode === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => onChangeCoachMode(opt.value)}
                    className={`focus-ring min-h-[44px] rounded-[9px] text-[15px] font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'bg-[var(--bg-card)] text-[var(--text-primary)] shadow-xs'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="inset-divider-full" />

          <Switch
            checked={fastingEnabled}
            onChange={(next) => onToggleFastingEnabled(next)}
            label="Aralıklı oruç"
            description="Bugün ekranında oruç sayacını göster"
          />

          <div className="inset-divider-full" />

          {/* Haptics */}
          <div className="px-4 py-3 flex items-center justify-between gap-3 min-h-[56px]">
            <div className="flex items-center gap-3 min-w-0">
              <Vibrate className="w-[20px] h-[20px] text-[var(--text-secondary)] shrink-0" strokeWidth={1.85} aria-hidden="true" />
              <div className="min-w-0">
                <div className="text-[17px] leading-[22px] text-[var(--text-primary)]">
                  Titreşim
                </div>
                <div className="text-[13px] leading-[18px] text-[var(--text-secondary)]">
                  Dokunuşlarda hafif titreşim
                </div>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={preferences.hapticsEnabled}
              aria-label="Titreşim aç veya kapat"
              data-testid="settings-toggle-haptics"
              onClick={() => {
                const next = !preferences.hapticsEnabled;
                onUpdatePreferences({ hapticsEnabled: next });
                if (next) triggerFeedback('success');
              }}
              className="focus-ring min-w-[52px] min-h-[44px] inline-flex items-center justify-end cursor-pointer shrink-0"
            >
              <span
                className={`w-[51px] h-[31px] rounded-full p-[2px] flex items-center transition-colors ${
                  preferences.hapticsEnabled
                    ? 'bg-[var(--color-budget)] justify-end'
                    : 'bg-[var(--bg-subtle)] justify-start'
                }`}
              >
                <span className="w-[27px] h-[27px] rounded-full bg-white shadow-xs" />
              </span>
            </button>
          </div>

          <div className="inset-divider" />

          {/* Sound Effects */}
          <div className="px-4 py-3 flex items-center justify-between gap-3 min-h-[56px]">
            <div className="flex items-center gap-3 min-w-0">
              <Volume2 className="w-[20px] h-[20px] text-[var(--text-secondary)] shrink-0" strokeWidth={1.85} aria-hidden="true" />
              <div className="min-w-0">
                <div className="text-[17px] leading-[22px] text-[var(--text-primary)]">
                  Ses efektleri
                </div>
                <div className="text-[13px] leading-[18px] text-[var(--text-secondary)]">
                  Su ve öğün eklemelerinde kısa ses tonu
                </div>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={preferences.soundEnabled}
              aria-label="Ses efektlerini aç veya kapat"
              data-testid="settings-toggle-sound"
              onClick={() => {
                const next = !preferences.soundEnabled;
                onUpdatePreferences({ soundEnabled: next });
                if (next) triggerFeedback('success');
              }}
              className="focus-ring min-w-[52px] min-h-[44px] inline-flex items-center justify-end cursor-pointer shrink-0"
            >
              <span
                className={`w-[51px] h-[31px] rounded-full p-[2px] flex items-center transition-colors ${
                  preferences.soundEnabled
                    ? 'bg-[var(--color-budget)] justify-end'
                    : 'bg-[var(--bg-subtle)] justify-start'
                }`}
              >
                <span className="w-[27px] h-[27px] rounded-full bg-white shadow-xs" />
              </span>
            </button>
          </div>

          <div className="inset-divider" />

          {/* Time Format & Timezone */}
          <div className="px-4 py-3.5 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-3 min-w-0">
                <Clock className="w-[20px] h-[20px] text-[var(--text-secondary)] shrink-0" strokeWidth={1.85} aria-hidden="true" />
                <div className="min-w-0">
                  <div className="text-[17px] leading-[22px] text-[var(--text-primary)]">
                    Saat ve zaman dilimi
                  </div>
                  <div className="text-[13px] leading-[18px] text-[var(--text-secondary)] tabular-nums">
                    Şu an {liveTimeText}
                  </div>
                </div>
              </div>

              <div className="inline-flex rounded-[10px] p-0.5 bg-[var(--bg-subtle)] shrink-0">
                {(['24h', '12h'] as TimeFormat[]).map((fmt) => {
                  const active = preferences.timeFormat === fmt;
                  return (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => {
                        triggerFeedback('toggle');
                        onUpdatePreferences({ timeFormat: fmt });
                      }}
                      className={`focus-ring min-h-[44px] px-3 rounded-[9px] text-[13px] font-semibold transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--bg-card)] text-[var(--text-primary)] shadow-xs'
                          : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      {fmt === '24h' ? '24 saat' : '12 saat'}
                    </button>
                  );
                })}
              </div>
            </div>

            <select
              aria-label="Zaman dilimi"
              value={preferences.timeZone}
              onChange={(e) => {
                triggerFeedback('toggle');
                onUpdatePreferences({ timeZone: e.target.value });
              }}
              className="focus-ring w-full min-h-[44px] px-3 rounded-[10px] bg-[var(--bg-subtle)] text-[15px] text-[var(--text-primary)]"
            >
              {TIMEZONE_OPTIONS.some((tz) => tz.value === preferences.timeZone) ? null : (
                <option value={preferences.timeZone}>{preferences.timeZone}</option>
              )}
              {TIMEZONE_OPTIONS.map((tz) => (
                <option key={tz.value} value={tz.value}>
                  {tz.label}
                </option>
              ))}
            </select>
          </div>

          <div className="inset-divider" />

          {/* Customize Bugün Rows */}
          <button
            type="button"
            data-testid="settings-open-customize"
            onClick={() => {
              triggerFeedback('tap');
              onOpenCustomize();
            }}
            className="focus-ring w-full min-h-[56px] px-4 py-3 flex items-center justify-between gap-3 text-left cursor-pointer active:bg-[var(--bg-subtle)]/50 transition-colors"
          >
            <div className="flex items-center gap-3 min-w-0">
              <LayoutGrid className="w-[20px] h-[20px] text-[var(--accent-text)] shrink-0" strokeWidth={1.85} aria-hidden="true" />
              <div className="min-w-0">
                <div className="text-[17px] leading-[22px] text-[var(--text-primary)]">
                  Bugün satırları
                </div>
                <div className="text-[13px] leading-[18px] text-[var(--text-secondary)]">
                  Su, bütçe, spor ve oruç satırlarını sırala veya gizle
                </div>
              </div>
            </div>
            <ChevronRight
              className="w-5 h-5 text-[var(--text-tertiary)] shrink-0"
              strokeWidth={1.9}
              aria-hidden="true"
            />
          </button>
        </div>
      </section>

      {/* SECTION 4: HESAP VE VERİ */}
      <section aria-label="Hesap ve veri" className="flex flex-col gap-2">
        <h2 className="ios-section-header">Hesap ve veri</h2>

        <div className="ios-card overflow-hidden">
          {/* Google Account & Cloud Sync */}
          <div className="p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-3 min-w-0">
                <Cloud className="w-[20px] h-[20px] text-[var(--accent-text)] shrink-0" strokeWidth={1.85} aria-hidden="true" />
                <div className="min-w-0">
                  <div className="text-[17px] leading-[22px] text-[var(--text-primary)] truncate">
                    {authUser
                      ? authUser.displayName || authUser.email || 'Kişisel Hesap'
                      : 'Google Hesabı ve Bulut'}
                  </div>
                  <div className="text-[13px] leading-[18px] text-[var(--text-secondary)] truncate">
                    {authUser
                      ? cloudSyncStatus === 'syncing'
                        ? 'Veriler eşitleniyor...'
                        : cloudSyncStatus === 'error'
                          ? 'Bulut eşitleme bekliyor'
                          : `${authUser.email ?? ''} · Bulutta güvende`
                      : 'Verilerini ve tercihlerini hesabında sakla'}
                  </div>
                </div>
              </div>
              {authUser && cloudSyncStatus === 'synced' ? (
                <span
                  className="px-2.5 py-1 rounded-full text-[13px] font-semibold inline-flex items-center gap-1 shrink-0"
                  style={{
                    backgroundColor: 'var(--color-budget-soft)',
                    color: 'var(--color-budget-text)',
                  }}
                >
                  <Check className="w-3.5 h-3.5" strokeWidth={2.2} />
                  <span>Aktif</span>
                </span>
              ) : null}
            </div>

            {authUser && aiAccessStatus ? (
              <div className="px-3 py-2.5 rounded-[12px] bg-[var(--bg-subtle)] flex items-center justify-between gap-2 text-[13px] leading-[18px]">
                <span className="inline-flex items-center gap-2 text-[var(--text-secondary)]">
                  <ShieldCheck
                    className="w-4 h-4 shrink-0"
                    style={{
                      color: aiAccessStatus.allowed ? 'var(--color-budget-text)' : 'var(--color-error)',
                    }}
                    strokeWidth={1.9}
                    aria-hidden="true"
                  />
                  <span>AI erişimi</span>
                </span>
                <span
                  className="font-semibold"
                  style={{
                    color: aiAccessStatus.allowed ? 'var(--color-budget-text)' : 'var(--color-error)',
                  }}
                >
                  {aiAccessStatus.role === 'owner'
                    ? 'Yönetici (Açık)'
                    : aiAccessStatus.allowed
                      ? 'İzinli (Açık)'
                      : 'İzin bekleniyor'}
                </span>
              </div>
            ) : null}

            {authUser ? (
              <button
                type="button"
                data-testid="settings-signout-btn"
                disabled={authBusy}
                onClick={onGoogleSignOut}
                className="btn-secondary-ios focus-ring min-h-[46px] px-4 rounded-[14px] flex items-center justify-center gap-2 text-[15px] font-semibold cursor-pointer disabled:opacity-50"
              >
                <LogOut className="w-4 h-4" strokeWidth={1.9} />
                <span>{authBusy ? 'Çıkış yapılıyor...' : 'Hesaptan çıkış yap'}</span>
              </button>
            ) : (
              <button
                type="button"
                data-testid="settings-signin-btn"
                disabled={authBusy}
                onClick={onGoogleSignIn}
                className="btn-primary-ios focus-ring min-h-[46px] px-4 rounded-[14px] flex items-center justify-center gap-2 text-[15px] font-semibold cursor-pointer"
              >
                <LogIn className="w-4 h-4" strokeWidth={1.9} />
                <span>{authBusy ? 'Bağlanıyor...' : 'Google ile giriş yap'}</span>
              </button>
            )}
          </div>

          {isAiOwner ? (
            <>
              <div className="inset-divider-full" />
              <div
                data-testid="ai-allowlist-manager"
                className="p-4 flex flex-col gap-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[17px] leading-[22px] font-semibold text-[var(--text-primary)]">
                      AI erişim yetkileri
                    </div>
                    <p className="text-[13px] leading-[18px] text-[var(--text-secondary)]">
                      Yalnızca sen ({AI_OWNER_EMAIL}) ve eklediğin Google hesapları AI kullanabilir
                    </p>
                  </div>
                </div>

                <div className="flex flex-col gap-2">
                  <input
                    type="email"
                    inputMode="email"
                    autoCapitalize="none"
                    autoCorrect="off"
                    value={allowEmailInput}
                    onChange={(e) => {
                      setAllowEmailInput(e.target.value);
                      if (allowError) setAllowError(null);
                    }}
                    placeholder="İzin verilecek Google e-postası"
                    data-testid="ai-allowlist-email-input"
                    className="focus-ring w-full min-h-[44px] px-3 rounded-[12px] bg-[var(--bg-subtle)] text-[15px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]"
                  />
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={allowNoteInput}
                      onChange={(e) => setAllowNoteInput(e.target.value)}
                      maxLength={80}
                      placeholder="Not (ör. Kardeşim, Eş)"
                      data-testid="ai-allowlist-note-input"
                      className="focus-ring flex-1 min-w-0 min-h-[44px] px-3 rounded-[12px] bg-[var(--bg-subtle)] text-[15px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]"
                    />
                    <button
                      type="button"
                      disabled={allowSubmitting || !allowEmailInput.trim()}
                      onClick={() => void handleGrantAiAccess()}
                      data-testid="ai-allowlist-add-btn"
                      className="btn-primary-ios focus-ring min-h-[44px] px-4 rounded-[12px] text-[15px] font-semibold shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      {allowSubmitting ? 'Ekleniyor...' : 'İzin ver'}
                    </button>
                  </div>
                </div>

                {allowError ? (
                  <p className="text-[13px] leading-[18px] text-[var(--color-error)]">
                    {allowError}
                  </p>
                ) : null}

                <div className="flex flex-col divide-y divide-[var(--border-subtle)] rounded-[14px] bg-[var(--bg-subtle)]/55 overflow-hidden">
                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-2 min-h-[44px]">
                    <div className="min-w-0">
                      <div className="text-[14px] font-medium text-[var(--text-primary)] truncate">
                        {AI_OWNER_EMAIL}
                      </div>
                      <div className="text-[12px] text-[var(--text-secondary)]">
                        Sahip · Kalıcı yetkili
                      </div>
                    </div>
                  </div>

                  {allowlistLoading ? (
                    <div className="px-3.5 py-3 text-[13px] text-[var(--text-secondary)]">
                      İzinli hesaplar yükleniyor...
                    </div>
                  ) : allowlist.length === 0 ? (
                    <div className="px-3.5 py-3 text-[13px] text-[var(--text-secondary)]">
                      Henüz başka bir kullanıcıya AI izni vermedin.
                    </div>
                  ) : (
                    allowlist.map((entry) => (
                      <div
                        key={entry.emailHash}
                        className="px-3.5 py-2 flex items-center justify-between gap-2 min-h-[48px]"
                      >
                        <div className="min-w-0">
                          <div className="text-[14px] font-medium text-[var(--text-primary)] truncate">
                            {entry.email}
                          </div>
                          {entry.note ? (
                            <div className="text-[12px] text-[var(--text-secondary)] truncate">
                              {entry.note}
                            </div>
                          ) : null}
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleRevokeAiAccess(entry.emailHash)}
                          aria-label={`${entry.email} AI iznini kaldır`}
                          className="focus-ring min-w-[44px] min-h-[44px] rounded-[10px] inline-flex items-center justify-center text-[var(--color-error)] cursor-pointer active:opacity-70 shrink-0"
                        >
                          <Trash2 className="w-4 h-4" strokeWidth={1.9} />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </>
          ) : null}

          <div className="inset-divider-full" />

          {/* Demo Data Row */}
          {isDemoActive ? (
            <button
              type="button"
              onClick={onClearDemo}
              className="focus-ring w-full min-h-[54px] px-4 py-3 flex items-center gap-3 text-left cursor-pointer active:bg-[var(--bg-subtle)]/50 transition-colors"
            >
              <Trash2 className="w-[20px] h-[20px] text-[var(--color-error)] shrink-0" strokeWidth={1.85} aria-hidden="true" />
              <span className="flex-1 text-[17px] leading-[22px] text-[var(--color-error)]">
                Demo verisini sil
              </span>
              <ChevronRight
                className="w-5 h-5 text-[var(--text-tertiary)] shrink-0"
                strokeWidth={1.9}
                aria-hidden="true"
              />
            </button>
          ) : (
            <button
              type="button"
              onClick={onLoadDemo}
              className="focus-ring w-full min-h-[54px] px-4 py-3 flex items-center gap-3 text-left cursor-pointer active:bg-[var(--bg-subtle)]/50 transition-colors"
            >
              <Database className="w-[20px] h-[20px] text-[var(--text-secondary)] shrink-0" strokeWidth={1.85} aria-hidden="true" />
              <span className="flex-1 text-[17px] leading-[22px] text-[var(--text-primary)]">
                Demo verisini yükle
              </span>
              <ChevronRight
                className="w-5 h-5 text-[var(--text-tertiary)] shrink-0"
                strokeWidth={1.9}
                aria-hidden="true"
              />
            </button>
          )}

          <div className="inset-divider" />

          {/* Restart Onboarding Row */}
          <button
            type="button"
            onClick={onRestartOnboarding}
            className="focus-ring w-full min-h-[54px] px-4 py-3 flex items-center gap-3 text-left cursor-pointer active:bg-[var(--bg-subtle)]/50 transition-colors"
          >
            <RotateCcw className="w-[20px] h-[20px] text-[var(--text-secondary)] shrink-0" strokeWidth={1.85} aria-hidden="true" />
            <span className="flex-1 text-[17px] leading-[22px] text-[var(--text-primary)]">
              İlk kurulumu tekrar aç
            </span>
            <ChevronRight
              className="w-5 h-5 text-[var(--text-tertiary)] shrink-0"
              strokeWidth={1.9}
              aria-hidden="true"
            />
          </button>
        </div>

        <p className="px-4 pt-1 text-[13px] leading-[18px] text-[var(--text-secondary)] flex items-start gap-2">
          <Info
            className="w-4 h-4 shrink-0 mt-0.5 text-[var(--text-tertiary)]"
            strokeWidth={1.9}
            aria-hidden="true"
          />
          <span>
            Kalori hedefleri ölçülerine göre tahmin edilir; tıbbi tavsiye yerine geçmez.
          </span>
        </p>
      </section>

      {/* 1-Level Full-Screen Detail Pages for Hedefler & Ölçüler */}
      <AnimatePresence>
        {activeDetail === 'goals' ? (
          <GoalsDetailPage
            key="goals-detail-page"
            profile={profile}
            approvedTargetOverride={approvedTargetOverride}
            onSaveProfile={onSaveProfile}
            onClearApprovedOverride={onClearApprovedOverride}
            onClose={() => setActiveDetail(null)}
          />
        ) : activeDetail === 'measurements' ? (
          <MeasurementsDetailPage
            key="measurements-detail-page"
            profile={profile}
            weights={weights}
            todayKey={todayKey}
            onSaveProfile={onSaveProfile}
            onAddWeight={onAddWeight}
            onClose={() => setActiveDetail(null)}
          />
        ) : null}
      </AnimatePresence>
    </div>
  );
}
