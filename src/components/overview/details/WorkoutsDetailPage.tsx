import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  Check,
  Dumbbell,
  Flame,
  Loader2,
  Plus,
  Timer,
  Trash2,
  Zap,
} from 'lucide-react';
import type {
  UserProfile,
  WorkoutCategory,
  WorkoutEntry,
  WorkoutIntensity,
} from '../../../types/app';
import { addDaysLocal } from '../../../utils/date';
import { authorizedAiFetch, readAiJsonOrThrow } from '../../../utils/aiClient';
import { formatInt } from '../../../utils/format';
import { FullScreenDetailShell } from './FullScreenDetailShell';

interface WorkoutsDetailPageProps {
  dateLabel: string;
  selectedDate: string;
  profile: UserProfile;
  dayWorkouts: WorkoutEntry[];
  allWorkouts: WorkoutEntry[];
  onAddWorkouts: (entries: Array<Omit<WorkoutEntry, 'id' | 'createdAt'>>) => void;
  onDeleteWorkout: (workoutId: string) => void;
  onClose?: () => void;
  inline?: boolean;
}

interface ParsedWorkoutDraft {
  id: string;
  name: string;
  durationMinutes: number;
  caloriesBurned: number;
  intensity: WorkoutIntensity;
  category: WorkoutCategory;
  note: string;
}

const INTENSITY_META: Record<
  WorkoutIntensity,
  { label: string; color: string; bg: string }
> = {
  hafif: {
    label: 'Hafif',
    color: 'var(--color-budget)',
    bg: 'var(--color-budget-soft)',
  },
  orta: {
    label: 'Orta',
    color: 'var(--color-carb-text)',
    bg: 'var(--color-carb-soft)',
  },
  yuksek: {
    label: 'Yüksek',
    color: 'var(--color-protein)',
    bg: 'var(--color-protein-soft)',
  },
};

const QUICK_PRESETS: Array<{
  label: string;
  name: string;
  minutes: number;
  met: number;
  intensity: WorkoutIntensity;
  category: WorkoutCategory;
}> = [
  {
    label: '30 dk yürüyüş',
    name: 'Tempolu yürüyüş',
    minutes: 30,
    met: 4.5,
    intensity: 'orta',
    category: 'kardiyo',
  },
  {
    label: '30 dk koşu',
    name: 'Orta tempo koşu',
    minutes: 30,
    met: 8.5,
    intensity: 'yuksek',
    category: 'kardiyo',
  },
  {
    label: '45 dk ağırlık',
    name: 'Ağırlık antrenmanı',
    minutes: 45,
    met: 5.2,
    intensity: 'orta',
    category: 'kuvvet',
  },
  {
    label: '30 dk bisiklet',
    name: 'Bisiklet sürüşü',
    minutes: 30,
    met: 6.8,
    intensity: 'orta',
    category: 'kardiyo',
  },
  {
    label: '30 dk yüzme',
    name: 'Yüzme',
    minutes: 30,
    met: 7.0,
    intensity: 'yuksek',
    category: 'kardiyo',
  },
  {
    label: '30 dk pilates',
    name: 'Pilates / esneme',
    minutes: 30,
    met: 3.2,
    intensity: 'hafif',
    category: 'esneklik',
  },
];

const SHORT_DAYS = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];

export function WorkoutsDetailPage({
  dateLabel,
  selectedDate,
  profile,
  dayWorkouts,
  allWorkouts,
  onAddWorkouts,
  onDeleteWorkout,
  onClose,
  inline = false,
}: WorkoutsDetailPageProps) {
  const [text, setText] = useState('');
  const [calculating, setCalculating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<ParsedWorkoutDraft[]>([]);
  const [justAddedPreset, setJustAddedPreset] = useState<string | null>(null);

  const safeWeightKg = Math.max(35, Math.min(200, profile.weightKg || 70));

  const todayBurned = useMemo(
    () => dayWorkouts.reduce((sum, w) => sum + (w.caloriesBurned || 0), 0),
    [dayWorkouts]
  );
  const todayMinutes = useMemo(
    () => dayWorkouts.reduce((sum, w) => sum + (w.durationMinutes || 0), 0),
    [dayWorkouts]
  );

  // Last 7 days burned calories chart
  const last7Days = useMemo(() => {
    const days = Array.from({ length: 7 }, (_, i) => addDaysLocal(selectedDate, i - 6));
    const byDate = new Map<string, number>();
    for (const w of allWorkouts) {
      byDate.set(w.date, (byDate.get(w.date) ?? 0) + (w.caloriesBurned || 0));
    }
    const rows = days.map((dk) => {
      const [y, m, d] = dk.split('-').map(Number);
      const dt = new Date(y, m - 1, d);
      return {
        date: dk,
        label: SHORT_DAYS[dt.getDay()],
        kcal: Math.round(byDate.get(dk) ?? 0),
        isSelected: dk === selectedDate,
      };
    });
    const maxKcal = Math.max(300, ...rows.map((r) => r.kcal));
    const totalWeekKcal = rows.reduce((s, r) => s + r.kcal, 0);
    return { rows, maxKcal, totalWeekKcal };
  }, [allWorkouts, selectedDate]);

  const handleCalculateWithAi = async () => {
    const trimmed = text.trim();
    if (!trimmed || calculating) return;

    setCalculating(true);
    setErrorMsg(null);
    setDrafts([]);
    try {
      const resp = await authorizedAiFetch('/api/ai/parse-workout', {
        method: 'POST',
        timeoutMs: 40_000,
        body: JSON.stringify({
          text: trimmed,
          weightKg: safeWeightKg,
          sex: profile.sex,
          age: profile.age,
          heightCm: profile.heightCm,
        }),
      });
      const json = await readAiJsonOrThrow<{
        items?: Array<{
          name: string;
          durationMinutes: number;
          caloriesBurned: number;
          intensity: WorkoutIntensity;
          category: WorkoutCategory;
          note?: string;
        }>;
      }>(resp, 'Kalori hesaplanamadı, tekrar dene.');
      if (!Array.isArray(json.items) || json.items.length === 0) {
        throw new Error('Kalori hesaplanamadı, tekrar dene.');
      }
      setDrafts(
        json.items.map((it, idx) => ({
          id: `draft-${Date.now()}-${idx}`,
          name: it.name,
          durationMinutes: it.durationMinutes,
          caloriesBurned: it.caloriesBurned,
          intensity: it.intensity,
          category: it.category,
          note: it.note ?? '',
        }))
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Hesaplama sırasında hata oluştu.');
    } finally {
      setCalculating(false);
    }
  };

  const handleUpdateDraft = (
    id: string,
    patch: Partial<Pick<ParsedWorkoutDraft, 'name' | 'durationMinutes' | 'caloriesBurned' | 'intensity'>>
  ) => {
    setDrafts((prev) =>
      prev.map((d) => (d.id === id ? { ...d, ...patch } : d))
    );
  };

  const handleConfirmDrafts = () => {
    if (drafts.length === 0) return;
    onAddWorkouts(
      drafts.map((d) => ({
        date: selectedDate,
        name: d.name.trim() || 'Spor',
        durationMinutes: Math.max(5, Math.round(d.durationMinutes || 30)),
        caloriesBurned: Math.max(10, Math.round(d.caloriesBurned || 100)),
        intensity: d.intensity,
        category: d.category,
        note: d.note || undefined,
      }))
    );
    setDrafts([]);
    setText('');
  };

  const handleAddPreset = (preset: (typeof QUICK_PRESETS)[number]) => {
    const kcal = Math.max(15, Math.round(preset.met * safeWeightKg * (preset.minutes / 60)));
    onAddWorkouts([
      {
        date: selectedDate,
        name: preset.name,
        durationMinutes: preset.minutes,
        caloriesBurned: kcal,
        intensity: preset.intensity,
        category: preset.category,
      },
    ]);
    setJustAddedPreset(preset.label);
    window.setTimeout(() => setJustAddedPreset(null), 900);
  };

  const content = (
    <>
      {/* Workout Calorie Calculator */}
      <section className="ios-card p-4 sm:p-5 flex flex-col gap-3.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-[16px] font-bold text-[var(--text-primary)]">
              Aktivite ekle &amp; kalori hesapla
            </h2>
            <p className="text-[12.5px] text-[var(--text-secondary)] mt-0.5">
              Ne yaptığını yaz, yakılan kalorin hesaplansın
            </p>
          </div>
          <Dumbbell className="w-5 h-5 text-[var(--text-secondary)] shrink-0" strokeWidth={1.9} aria-hidden="true" />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleCalculateWithAi();
          }}
          className="flex flex-col gap-2.5"
        >
          <textarea
            data-testid="workout-ai-input"
            rows={2}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setErrorMsg(null);
            }}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && text.trim()) {
                e.preventDefault();
                void handleCalculateWithAi();
              }
            }}
            placeholder="Ör. 45 dk tempolu yürüyüş, 1 saat ağırlık ve 15 dk koşu, 9000 adım..."
            className="w-full rounded-[14px] bg-[var(--bg-subtle)] p-3 text-[15px] leading-[21px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/70 resize-none focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/40"
          />

          {errorMsg ? (
            <p className="text-[12.5px] font-medium text-[var(--color-error)]">
              {errorMsg}
            </p>
          ) : null}

          <button
            type="submit"
            data-testid="workout-ai-submit"
            disabled={!text.trim() || calculating}
            className="btn-primary-ios focus-ring min-h-[48px] px-4 rounded-[16px] text-[15px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            {calculating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Hesaplanıyor...</span>
              </>
            ) : (
              <>
                <Zap className="w-4 h-4" strokeWidth={2.2} />
                <span>Yakılan kaloriyi hesapla</span>
              </>
            )}
          </button>
        </form>

        {/* Editable AI Calculation Preview */}
        <AnimatePresence>
          {drafts.length > 0 ? (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2 }}
              data-testid="workout-ai-preview"
              className="pt-3 border-t border-[var(--border-line)] flex flex-col gap-3"
            >
              <div className="flex items-center justify-between">
                <span className="text-[12.5px] font-bold text-[var(--color-budget-text)]">
                  Hesaplandı · Düzenleyip kaydedebilirsin
                </span>
                <span className="text-[13px] font-extrabold text-[var(--color-budget-text)] tabular-nums">
                  Toplam -{formatInt(drafts.reduce((s, d) => s + d.caloriesBurned, 0))} kcal
                </span>
              </div>

              <div className="flex flex-col gap-2.5">
                {drafts.map((d) => (
                  <div
                    key={d.id}
                    className="bg-[var(--bg-subtle)] rounded-[14px] p-3 flex flex-col gap-2.5"
                  >
                    <input
                      type="text"
                      value={d.name}
                      onChange={(e) => handleUpdateDraft(d.id, { name: e.target.value })}
                      aria-label="Spor adı"
                      className="bg-transparent text-[15px] font-bold text-[var(--text-primary)] focus:outline-none border-b border-transparent focus:border-[var(--accent)] pb-0.5"
                    />

                    <div className="grid grid-cols-2 gap-2.5 tabular-nums">
                      <label className="flex flex-col gap-1">
                        <span className="text-[12px] font-semibold text-[var(--text-secondary)]">
                          Süre (dk)
                        </span>
                        <input
                          type="number"
                          min={5}
                          max={480}
                          value={d.durationMinutes}
                          onChange={(e) =>
                            handleUpdateDraft(d.id, {
                              durationMinutes: Math.max(1, Number(e.target.value) || 0),
                            })
                          }
                          className="h-[44px] px-2.5 rounded-[10px] bg-[var(--bg-card)] text-[14px] font-bold text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/40"
                        />
                      </label>

                      <label className="flex flex-col gap-1">
                        <span className="text-[12px] font-semibold text-[var(--text-secondary)]">
                          Yakılan (kcal)
                        </span>
                        <input
                          type="number"
                          min={10}
                          max={4000}
                          value={d.caloriesBurned}
                          onChange={(e) =>
                            handleUpdateDraft(d.id, {
                              caloriesBurned: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="h-[44px] px-2.5 rounded-[10px] bg-[var(--bg-card)] text-[14px] font-extrabold text-[var(--color-budget-text)] focus:outline-none focus:ring-2 focus:ring-[var(--color-budget)]/40"
                        />
                      </label>
                    </div>

                    {d.note ? (
                      <p className="text-[12px] leading-[16px] text-[var(--text-secondary)]">
                        {d.note}
                      </p>
                    ) : null}
                  </div>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  data-testid="workout-ai-save"
                  onClick={handleConfirmDrafts}
                  className="btn-primary-ios focus-ring flex-1 min-h-[44px] px-4 rounded-[14px] text-[14px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-4 h-4" strokeWidth={2.4} />
                  <span>Güne ekle</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDrafts([])}
                  className="btn-secondary-ios focus-ring min-h-[44px] px-4 rounded-[14px] text-[13.5px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  Vazgeç
                </button>
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </section>

      {/* Quick 1-Tap Presets */}
      <section className="flex flex-col gap-2.5">
        <h3 className="text-[13px] font-bold text-[var(--text-secondary)] px-0.5">
          Hızlı ekle ({safeWeightKg} kg için)
        </h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {QUICK_PRESETS.map((preset) => {
            const kcal = Math.max(
              15,
              Math.round(preset.met * safeWeightKg * (preset.minutes / 60))
            );
            const added = justAddedPreset === preset.label;
            return (
              <button
                key={preset.label}
                type="button"
                onClick={() => handleAddPreset(preset)}
                className="pressable focus-ring ios-card px-3.5 py-3 flex items-center justify-between gap-2 text-left cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="text-[13px] font-bold text-[var(--text-primary)] truncate">
                    {preset.label}
                  </div>
                  <div className="text-[12px] font-semibold text-[var(--color-budget-text)] tabular-nums">
                    -{formatInt(kcal)} kcal
                  </div>
                </div>
                <span
                  className="w-7 h-7 rounded-full flex items-center justify-center shrink-0"
                  style={{
                    backgroundColor: added ? 'var(--color-budget-soft)' : 'var(--bg-subtle)',
                    color: added ? 'var(--color-budget-text)' : 'var(--text-primary)',
                  }}
                >
                  {added ? (
                    <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
                  ) : (
                    <Plus className="w-3.5 h-3.5" strokeWidth={2.3} />
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Today's Logged Workouts */}
      <section className="ios-card p-4 sm:p-5 flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h3 className="text-[15px] font-bold text-[var(--text-primary)] flex items-center gap-2">
            <Dumbbell className="w-4 h-4 text-[var(--color-budget)]" strokeWidth={2.1} />
            <span>Yapılan sporlar</span>
          </h3>
          {dayWorkouts.length > 0 ? (
            <span className="text-[12.5px] font-bold text-[var(--color-budget-text)] tabular-nums">
              -{formatInt(todayBurned)} kcal
            </span>
          ) : null}
        </div>

        {dayWorkouts.length === 0 ? (
          <div className="py-6 text-center flex flex-col items-center gap-1.5">
            <Activity className="w-6 h-6 text-[var(--text-secondary)]/55" strokeWidth={1.8} />
            <p className="text-[13.5px] font-medium text-[var(--text-secondary)]">
              Bu gün için spor kaydı yok
            </p>
          </div>
        ) : (
          <div className="flex flex-col divide-y divide-[var(--border-line)]">
            {dayWorkouts.map((w) => {
              const meta = INTENSITY_META[w.intensity] ?? INTENSITY_META.orta;
              return (
                <div
                  key={w.id}
                  data-testid="workout-log-item"
                  className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-[14.5px] font-bold text-[var(--text-primary)] truncate">
                        {w.name}
                      </span>
                      <span
                        className="px-2 py-0.5 rounded-[7px] text-[12px] font-bold shrink-0"
                        style={{ backgroundColor: meta.bg, color: meta.color }}
                      >
                        {meta.label}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-[12px] text-[var(--text-secondary)] tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <Timer className="w-3 h-3" />
                        {formatInt(w.durationMinutes)} dk
                      </span>
                      {w.note ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="truncate">{w.note}</span>
                        </>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="inline-flex items-center gap-1 text-[14px] font-extrabold text-[var(--color-budget-text)] tabular-nums">
                      <Flame className="w-3.5 h-3.5" />
                      -{formatInt(w.caloriesBurned)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onDeleteWorkout(w.id)}
                      aria-label={`${w.name} kaydını sil`}
                      className="pressable focus-ring w-[44px] h-[44px] rounded-[10px] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--color-error)] hover:bg-[var(--color-error-soft)] cursor-pointer transition-colors"
                    >
                      <Trash2 className="w-4 h-4" strokeWidth={2} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 7-Day Burned Calories Mini Chart */}
      <section className="ios-card p-4 sm:p-5 flex flex-col gap-3">
        <div className="flex items-center justify-between tabular-nums">
          <h3 className="text-[14px] font-bold text-[var(--text-primary)]">
            Son 7 gün
          </h3>
          <span className="text-[12.5px] font-bold text-[var(--color-budget-text)]">
            Toplam -{formatInt(last7Days.totalWeekKcal)} kcal
          </span>
        </div>

        <div className="grid grid-cols-7 gap-1.5 items-end h-[96px] pt-2 tabular-nums">
          {last7Days.rows.map((row) => {
            const ratio =
              row.kcal > 0
                ? Math.max(0.12, Math.min(1, row.kcal / last7Days.maxKcal))
                : 0.06;
            return (
              <div
                key={row.date}
                className="flex flex-col items-center justify-end gap-1.5 h-full"
              >
                <span className="text-[12px] font-bold text-[var(--text-secondary)]">
                  {row.kcal > 0 ? formatInt(row.kcal) : ''}
                </span>
                <div className="w-full flex-1 flex items-end justify-center">
                  <div className="w-full max-w-[26px] h-full rounded-[7px] bg-[var(--bg-subtle)] overflow-hidden flex items-end">
                    <div
                      className="w-full h-full rounded-t-[6px] origin-bottom transition-transform duration-300"
                      style={{
                        transform: `scaleY(${ratio})`,
                        backgroundColor:
                          row.kcal > 0
                            ? row.isSelected
                              ? 'var(--color-budget)'
                              : 'color-mix(in srgb, var(--color-budget) 55%, transparent)'
                            : 'transparent',
                      }}
                    />
                  </div>
                </div>
                <span
                  className={`text-[12px] font-semibold ${
                    row.isSelected
                      ? 'text-[var(--text-primary)] font-bold'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  {row.label}
                </span>
              </div>
            );
          })}
        </div>
      </section>
    </>
  );

  if (inline) {
    return (
      <div
        data-testid="spor-screen"
        className="max-w-[640px] mx-auto flex flex-col gap-5 pb-4"
      >
        <header className="flex items-end justify-between gap-3 pt-1">
          <div className="min-w-0">
            <p className="text-[12.5px] font-medium text-[var(--text-secondary)]">
              {dateLabel}
            </p>
            <h1 className="font-display text-[28px] leading-[32px] font-extrabold tracking-[-0.03em] text-[var(--text-primary)] mt-0.5">
              Spor &amp; Egzersiz
            </h1>
          </div>
          <div className="text-right tabular-nums shrink-0">
            <div
              className="font-display text-[26px] leading-[28px] font-extrabold tracking-[-0.03em]"
              style={{
                color: todayBurned > 0 ? 'var(--cobalt)' : 'var(--text-primary)',
              }}
            >
              {todayBurned > 0 ? `-${formatInt(todayBurned)}` : '0'}
              <span className="ml-1 text-[13px] font-semibold text-[var(--text-secondary)]">
                kcal
              </span>
            </div>
            <p className="text-[12px] text-[var(--text-secondary)] mt-0.5">
              {todayMinutes > 0
                ? `${dayWorkouts.length} aktivite · ${formatInt(todayMinutes)} dk`
                : 'Bugün kayıt yok'}
            </p>
          </div>
        </header>

        {content}
      </div>
    );
  }

  return (
    <FullScreenDetailShell
      pageId="workouts"
      title="Spor & Egzersiz"
      dateLabel={dateLabel}
      heroValue={
        <span className="inline-flex items-baseline gap-2">
          <span style={{ color: todayBurned > 0 ? 'var(--cobalt)' : 'var(--text-primary)' }}>
            {todayBurned > 0 ? `-${formatInt(todayBurned)}` : '0'}
          </span>
          <span className="text-[18px] font-bold text-[var(--text-secondary)]">
            kcal yakıldı
          </span>
        </span>
      }
      heroSubtitle={
        todayMinutes > 0
          ? `${dayWorkouts.length} aktivite · ${formatInt(todayMinutes)} dk hareket (${safeWeightKg} kg profiline göre)`
          : `Yaptığın sporu yaz, ${safeWeightKg} kg profiline göre yakılan kalori hesaplansın`
      }
      onClose={onClose ?? (() => undefined)}
    >
      {content}
    </FullScreenDetailShell>
  );
}
